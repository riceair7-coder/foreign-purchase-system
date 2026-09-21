import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';

const router = Router();
router.use(authenticate);

// 이 발주에 배분된 통관 부대비용 합산.
// 한 통관이 여러 발주에 묶인 묶음 통관이면, 통관 총 부대비용을 연결된 발주들의
// 원화 가치(totalAmount×exchangeRate) 비율로 나눠 이 발주 몫만 합산한다.
async function allocatedClearanceCosts(poId: string, poKrwValue: number) {
  const links = await prisma.customsClearancePo.findMany({
    where: { poId },
    include: {
      clearance: {
        include: { pos: { include: { purchaseOrder: { select: { totalAmount: true, exchangeRate: true } } } } },
      },
    },
  });
  const acc = { duty: 0, vat: 0, shipping: 0, insurance: 0, handling: 0, other: 0 };
  for (const link of links) {
    const c = link.clearance;
    const sumW = c.pos.reduce((s, p) =>
      s + Number(p.purchaseOrder.totalAmount) * (Number(p.purchaseOrder.exchangeRate) || 1), 0);
    const share = sumW > 0 ? poKrwValue / sumW : (c.pos.length ? 1 / c.pos.length : 1);
    acc.duty += Number(c.dutyAmount) * share;
    acc.vat += Number(c.vatAmount) * share;
    acc.shipping += Number(c.shippingCost) * share;
    acc.insurance += Number(c.insuranceCost) * share;
    acc.handling += Number(c.handlingFee) * share;
    acc.other += Number(c.otherCost) * share;
  }
  return acc;
}

// 부대비 라인 안분 — 최대잔여법(largest remainder).
// 라인마다 따로 Math.round 하면 반올림 잔차가 쌓여 합계가 총액과 어긋나고,
// 같은 단가의 품목인데 단위원가가 1~2원씩 달라진다(FP-011: ap_pad25 812.98 vs ap_pad20 812.96).
// 내림으로 배분한 뒤 남은 1원 단위를 소수부가 큰 라인부터 얹어 합계를 총액과 정확히 일치시킨다.
// 안분 기준(weights)은 라인 금액(lineTotal) — 화면에도 '금액 기준 안분'으로 표기한다.
export function allocateByWeight(total: number, weights: number[]): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const target = Math.round(total);
  const sumW = weights.reduce((s, w) => s + w, 0);

  // 가중치가 없으면(전 라인 0원) 균등 배분
  const exact = sumW > 0
    ? weights.map(w => (target * w) / sumW)
    : weights.map(() => target / n);

  const out = exact.map(v => Math.floor(v));
  let rest = target - out.reduce((s, v) => s + v, 0);
  if (rest > 0) {
    const order = exact
      .map((v, i) => ({ i, frac: v - Math.floor(v) }))
      .sort((a, b) => b.frac - a.frac || a.i - b.i);
    for (let k = 0; rest > 0; k++, rest--) out[order[k % n].i]++;
  }
  return out;
}

// 재무/원가는 '통관 끝나고 입고까지 완료된' 확정 건만 반영한다.
// 통관 전에는 관세·운임이 안 잡혀 구매가+은행수수료뿐인 반쪽 숫자가 나오므로 아예 산출하지 않는다.
const CLEARED_STATUSES = ['CLEARED', 'RELEASED'];
const RECEIVED_STATUSES = ['RECEIVED', 'CLOSED'];

type EligibilityInput = {
  status: string;
  clearances: { status: string }[];
  clearancePos: { clearance: { status: string } }[];
};

// 대표 발주(clearances)로 걸린 통관과 묶음 통관(clearancePos) 둘 다 인정 — stageBadge 와 동일 기준.
export function costEligibility(po: EligibilityInput): { eligible: boolean; reason: string | null } {
  const cleared =
    po.clearances.some(c => CLEARED_STATUSES.includes(c.status)) ||
    po.clearancePos.some(cp => CLEARED_STATUSES.includes(cp.clearance.status));
  if (!cleared) return { eligible: false, reason: '통관완료 전' };
  if (!RECEIVED_STATUSES.includes(po.status)) return { eligible: false, reason: '입고완료 전' };
  return { eligible: true, reason: null };
}

// 원가 계산 핵심 로직
export async function calculateAndUpsert(poId: string) {
  const po = await prisma.purchaseOrder.findUnique({
    where: { id: poId },
    include: {
      details: true,
      remittances: { where: { status: { in: ['COMPLETED', 'CONFIRMED'] } } },
      clearances: { select: { status: true } },
      clearancePos: { select: { clearance: { select: { status: true } } } },
    },
  });
  if (!po) throw new AppError(404, '발주서를 찾을 수 없습니다.');

  // 조건 미충족이면 남아있던 원가행을 정리한다(통관·입고되면 트리거가 다시 만든다).
  const { eligible, reason } = costEligibility(po);
  if (!eligible) {
    const removed = await prisma.costSummary.deleteMany({ where: { poId } });
    return {
      summaries: [],
      eligible: false,
      reason,
      meta: { removedRows: removed.count },
    };
  }

  // 확정환율(발주 시점 계약환율). 입력 안 된 발주가 있어 null 을 그대로 구분해 둔다(FP-001).
  const contractRate = po.exchangeRate != null && Number(po.exchangeRate) > 0 ? Number(po.exchangeRate) : null;
  // 통관 부대비를 발주별로 나눌 때 쓰는 원화가치 환산 기준. allocatedClearanceCosts 내부의
  // sumW 계산과 같은 식(`exchangeRate || 1`)을 써야 발주별 배분 비율의 합이 1이 된다.
  const exchangeRate = contractRate ?? 1;
  const totalAmount = Number(po.totalAmount);

  // 통관 부대비용 합산(묶음 통관은 이 발주 몫만 배분)
  const alloc = await allocatedClearanceCosts(poId, totalAmount * exchangeRate);
  const totalDuty = alloc.duty;
  const totalVat = alloc.vat;
  const totalShipping = alloc.shipping;
  const totalInsurance = alloc.insurance;
  const totalHandling = alloc.handling;
  const totalOther = alloc.other;

  // 송금 실환율 (가중평균)
  let actualExchangeRate = exchangeRate;
  const totalRemittedKrw = po.remittances.reduce((s, r) => s + Number(r.krwAmount), 0);
  const totalRemittedFx = po.remittances.reduce((s, r) => s + Number(r.amount), 0);
  if (totalRemittedFx > 0) {
    actualExchangeRate = totalRemittedKrw / totalRemittedFx;
  }

  // 송금 은행수수료(원화) 합계 — 분할 송금이면 건별 수수료가 각각 붙으므로 전 건을 더한다.
  // 대상은 실환율과 동일하게 COMPLETED/CONFIRMED 송금만(위 include 에서 필터됨).
  const totalBankFee = po.remittances.reduce(
    (s, r) => s + Number(r.remittanceFee) + Number(r.cableFee) + Number(r.overseasFee) + Number(r.otherFee),
    0
  );

  const results = [];

  // 라인 금액 기준 안분(최대잔여법) — 라인별 개별 반올림이 만들던 단위원가 편차를 없앤다.
  const weights = po.details.map(d => Number(d.lineTotal));
  const dutyAlloc = allocateByWeight(totalDuty, weights);
  const shippingAlloc = allocateByWeight(totalShipping, weights);
  const insuranceAlloc = allocateByWeight(totalInsurance, weights);
  const handlingAlloc = allocateByWeight(totalHandling, weights);
  const otherAlloc = allocateByWeight(totalOther, weights);
  const bankFeeAlloc = allocateByWeight(totalBankFee, weights);
  // 수입 부가세는 매입세액으로 공제받으므로 취득원가에 넣지 않는다(총원가에서 제외).
  // 통관에 입력된 실제 부가세를 배분해 별도 표기만 한다. 부가세를 안 낸 건은 통관 vat_amount=0 이므로 0.
  const vatAlloc = allocateByWeight(totalVat, weights);

  for (let idx = 0; idx < po.details.length; idx++) {
    const detail = po.details[idx];
    const lineTotal = Number(detail.lineTotal);

    const purchasePriceKrw = Math.round(lineTotal * actualExchangeRate);
    const dutyAmount = dutyAlloc[idx];
    const shippingCost = shippingAlloc[idx];
    const insuranceCost = insuranceAlloc[idx];
    const handlingFee = handlingAlloc[idx];
    const otherCost = otherAlloc[idx];
    const bankFee = bankFeeAlloc[idx];
    const vatAmount = vatAlloc[idx];

    const totalCostKrw = purchasePriceKrw + dutyAmount + shippingCost + insuranceCost + handlingFee + otherCost + bankFee;
    const unitCostKrw = detail.qtyOrdered > 0 ? totalCostKrw / detail.qtyOrdered : 0;

    const summary = await prisma.costSummary.upsert({
      where: { poId_itemId: { poId, itemId: detail.itemId } },
      create: {
        poId,
        itemId: detail.itemId,
        purchasePrice: lineTotal,
        purchasePriceKrw,
        dutyAmount,
        shippingCost,
        insuranceCost,
        handlingFee,
        otherCost,
        bankFee,
        vatAmount,
        totalCostKrw,
        unitCostKrw: Math.round(unitCostKrw * 100) / 100,
        qty: detail.qtyOrdered,
        calculatedAt: new Date(),
      },
      update: {
        purchasePrice: lineTotal,
        purchasePriceKrw,
        dutyAmount,
        shippingCost,
        insuranceCost,
        handlingFee,
        otherCost,
        bankFee,
        vatAmount,
        totalCostKrw,
        unitCostKrw: Math.round(unitCostKrw * 100) / 100,
        qty: detail.qtyOrdered,
        calculatedAt: new Date(),
      },
    });
    results.push(summary);
  }

  return {
    summaries: results,
    eligible: true,
    reason: null,
    meta: {
      // 확정환율 미입력(NULL)이면 null 로 내려보낸다. 0 으로 계산하면 실적환율 전액이
      // 환차손으로 잡혀 모든 발주가 예외 없이 '환율차 손실'로 표기된다(FP-001).
      exchangeRate: contractRate,
      actualExchangeRate: Math.round(actualExchangeRate * 100) / 100,
      exchangeDiff: contractRate == null ? null : Math.round((actualExchangeRate - contractRate) * 100) / 100,
      totalRemittedKrw,
      totalRemittedFx,
      totalBankFee,
      // KRW 는 소수 단위가 없다 — 표시 계층에 소수점이 새지 않도록 여기서 반올림(FP-010)
      totalClearanceCost: Math.round(totalDuty + totalVat + totalShipping + totalInsurance + totalHandling + totalOther),
      allocationBasis: '금액(라인 합계) 기준 안분',
      grandTotalKrw: results.reduce((s, r) => s + Number(r.totalCostKrw), 0),
    },
  };
}

// POST /api/cost-summaries/calculate/:poId — 원가 계산 (트리거)
router.post('/calculate/:poId', asyncHandler(async (req, res) => {
  const poId = getParam(req, 'poId');
  const result = await calculateAndUpsert(poId);
  res.json(result);
}));

// GET /api/cost-summaries/by-po/:poId — PO별 원가 조회
router.get('/by-po/:poId', asyncHandler(async (req, res) => {
  const poId = getParam(req, 'poId');

  const [summaries, po] = await Promise.all([
    prisma.costSummary.findMany({
      where: { poId },
      orderBy: { calculatedAt: 'desc' },
    }),
    prisma.purchaseOrder.findUnique({
      where: { id: poId },
      include: {
        supplier: { select: { companyName: true } },
        details: { include: { item: { select: { nameKo: true, sku: true, unit: true } } } },
        remittances: { where: { status: { in: ['COMPLETED', 'CONFIRMED'] } } },
        clearances: { select: { status: true } },
        clearancePos: { select: { clearance: { select: { status: true } } } },
      },
    }),
  ]);

  if (!po) throw new AppError(404, '발주서를 찾을 수 없습니다.');

  const { eligible, reason } = costEligibility(po);

  // 메타 계산
  const contractRate = po.exchangeRate != null && Number(po.exchangeRate) > 0 ? Number(po.exchangeRate) : null;
  const totalRemittedFx = po.remittances.reduce((s, r) => s + Number(r.amount), 0);
  const totalRemittedKrw = po.remittances.reduce((s, r) => s + Number(r.krwAmount), 0);
  const actualExchangeRate = totalRemittedFx > 0 ? totalRemittedKrw / totalRemittedFx : (contractRate ?? 0);
  const alloc = await allocatedClearanceCosts(poId, Number(po.totalAmount) * (contractRate ?? 1));
  const totalClearanceCost = alloc.duty + alloc.vat + alloc.shipping + alloc.insurance + alloc.handling + alloc.other;
  const totalBankFee = po.remittances.reduce(
    (s, r) => s + Number(r.remittanceFee) + Number(r.cableFee) + Number(r.overseasFee) + Number(r.otherFee),
    0
  );

  res.json({
    po: {
      id: po.id,
      poNumber: po.poNumber,
      status: po.status,
      currency: po.currency,
      totalAmount: po.totalAmount,
      exchangeRate: po.exchangeRate,
      supplier: po.supplier,
      details: po.details,
    },
    summaries,
    eligible,
    reason,
    meta: {
      // 확정환율 미입력이면 null — 화면에서 '미입력'으로 표기하고 환율차이는 계산하지 않는다(FP-001)
      exchangeRate: contractRate,
      actualExchangeRate: Math.round(actualExchangeRate * 100) / 100,
      exchangeDiff: contractRate == null ? null : Math.round((actualExchangeRate - contractRate) * 100) / 100,
      totalRemittedKrw,
      totalRemittedFx,
      totalBankFee,
      totalClearanceCost: Math.round(totalClearanceCost),  // KRW 는 정수(FP-010)
      allocationBasis: '금액(라인 합계) 기준 안분',
      grandTotalKrw: summaries.reduce((s, r) => s + Number(r.totalCostKrw), 0),
    },
  });
}));

// GET /api/cost-summaries — 전체 원가 목록 (PO 기준)
router.get('/', asyncHandler(async (_req, res) => {
  const summaries = await prisma.costSummary.groupBy({
    by: ['poId'],
    _sum: { totalCostKrw: true, purchasePriceKrw: true },
    _count: { itemId: true },
    orderBy: { _sum: { totalCostKrw: 'desc' } },
  });

  const poIds = summaries.map(s => s.poId);
  const pos = await prisma.purchaseOrder.findMany({
    where: { id: { in: poIds } },
    select: {
      id: true,
      poNumber: true,
      status: true,
      currency: true,
      totalAmount: true,
      exchangeRate: true,
      orderDate: true,
      supplier: { select: { companyName: true } },
      details: { select: { item: { select: { nameKo: true, specification: true } } } },
    },
  });
  const poMap = new Map(pos.map(p => [p.id, p]));

  const result = summaries.map(s => {
    const po = poMap.get(s.poId) as any;
    // 품목명이 중복(트레싱지 12종)이거나 한 글자(S/D/Q)인 마스터가 많아 이름만으로는 구분이 안 된다.
    // 규격을 붙여 '품목명(규격)' 으로 요약한다(FP-006).
    const itemNames = (po?.details || [])
      .map((d: any) => d.item?.nameKo && (d.item.specification ? `${d.item.nameKo}(${d.item.specification})` : d.item.nameKo))
      .filter(Boolean);
    const poOut = po ? { id: po.id, poNumber: po.poNumber, status: po.status, currency: po.currency, totalAmount: po.totalAmount, exchangeRate: po.exchangeRate, orderDate: po.orderDate, supplier: po.supplier } : undefined;
    return {
      poId: s.poId,
      po: poOut,
      itemCount: s._count.itemId,
      itemNames,
      totalCostKrw: s._sum.totalCostKrw,
      purchasePriceKrw: s._sum.purchasePriceKrw,
    };
  });

  res.json(result);
}));

// GET /api/cost-summaries/items — 품목별 '최신 원가 1건' 목록 + 발주별 변동 이력.
// 한 품목이 여러 발주에 걸쳐 있으면 (poId,itemId)마다 별도 행이 쌓인다.
// 각 품목은 발주일(orderDate) 최신순으로 정렬해 맨 앞을 대표(최신) 원가로 쓰고,
// 나머지는 history 로 함께 내려 원가 변동 이력을 볼 수 있게 한다.
router.get('/items', asyncHandler(async (_req, res) => {
  const rows = await prisma.costSummary.findMany({
    orderBy: { calculatedAt: 'desc' },
  });
  const itemIds = [...new Set(rows.map(r => r.itemId))];
  const poIds = [...new Set(rows.map(r => r.poId))];
  const [items, pos] = await Promise.all([
    prisma.item.findMany({ where: { id: { in: itemIds } }, select: { id: true, nameKo: true, specification: true, sku: true, unit: true } }),
    prisma.purchaseOrder.findMany({ where: { id: { in: poIds } }, select: { id: true, poNumber: true, orderDate: true } }),
  ]);
  const itemMap = new Map(items.map(i => [i.id, i]));
  const poMap = new Map(pos.map(p => [p.id, p]));

  // 품목별로 원가행을 모은다.
  const byItem = new Map<string, any[]>();
  for (const r of rows) {
    const po = poMap.get(r.poId);
    const entry = {
      id: r.id,
      poNumber: po?.poNumber || '',
      orderDate: po?.orderDate ?? null,
      qty: r.qty,
      unitCostKrw: r.unitCostKrw,
      totalCostKrw: r.totalCostKrw,
      calculatedAt: r.calculatedAt,
    };
    const arr = byItem.get(r.itemId);
    if (arr) arr.push(entry);
    else byItem.set(r.itemId, [entry]);
  }

  const ts = (d: any) => (d ? new Date(d).getTime() : 0);

  const result = [...byItem.entries()].map(([itemId, entries]) => {
    // 발주일 최신순(동일하면 계산시각 최신순) → [0]이 최신 원가
    entries.sort((a, b) => (ts(b.orderDate) - ts(a.orderDate)) || (ts(b.calculatedAt) - ts(a.calculatedAt)));
    const it = itemMap.get(itemId);
    const latest = entries[0];
    const prev = entries[1] || null;
    return {
      itemId,
      id: latest.id,
      itemName: it?.nameKo || '-',
      specification: it?.specification || '',
      sku: it?.sku || '',
      unit: it?.unit || '',
      unitCostKrw: latest.unitCostKrw,
      totalCostKrw: latest.totalCostKrw,
      qty: latest.qty,
      poNumber: latest.poNumber,
      orderDate: latest.orderDate,
      calculatedAt: latest.calculatedAt,
      prevUnitCostKrw: prev ? prev.unitCostKrw : null,  // 직전 발주 대비 변동 계산용
      historyCount: entries.length,
      history: entries,  // 최신순 전체 이력(대표 포함)
    };
  });

  // 목록 자체는 최근 갱신된 품목이 위로 오도록
  result.sort((a, b) => ts(b.calculatedAt) - ts(a.calculatedAt));

  res.json(result);
}));

export default router;
