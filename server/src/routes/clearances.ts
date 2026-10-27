import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';
import { searchTerm } from '../utils/like';
import { ClearanceStatus } from '@prisma/client';
import { calculateAndUpsert } from './costSummaries';

const router = Router();
router.use(authenticate);

// 통관 비용·상태가 바뀌면 연결된 발주의 원가를 다시 계산한다.
// 원가는 '통관완료 + 입고완료' 건만 산출하므로, 통관 상태 전환이 곧 산출 조건 변화다.
// 실패해도 통관 처리 자체는 유지한다(receipts.ts 와 동일 패턴).
async function recalcLinkedPos(clearanceId: string) {
  try {
    const [links, clearance] = await Promise.all([
      prisma.customsClearancePo.findMany({ where: { clearanceId }, select: { poId: true } }),
      prisma.customsClearance.findUnique({ where: { id: clearanceId }, select: { poId: true } }),
    ]);
    const poIds = new Set(links.map(l => l.poId));
    if (clearance?.poId) poIds.add(clearance.poId);
    for (const poId of poIds) {
      try {
        await calculateAndUpsert(poId);
      } catch (e) {
        console.error('[clearances] 원가 재계산 실패', poId, e);
      }
    }
  } catch (e) {
    console.error('[clearances] 연결 발주 조회 실패', clearanceId, e);
  }
}

// CL-YYYYMMDD-NNN 채번
async function generateClearanceNo(): Promise<string> {
  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const prefix = `CL-${datePart}-`;

  const last = await prisma.customsClearance.findFirst({
    where: { clearanceNo: { startsWith: prefix } },
    orderBy: { clearanceNo: 'desc' },
  });

  const seq = last ? parseInt(last.clearanceNo.slice(-3), 10) + 1 : 1;
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

// ETA(도착 예정일) 초과 판정 (FP-005).
// 통관완료(CLEARED)·반출완료(RELEASED) 전인데 ETA 가 지난 건은 화물 지연이다.
// 대금은 이미 송금됐는데 물건이 안 들어오는 상황이라 별도 경보가 필요하다.
export const ETA_OPEN_STATUSES: string[] = ['IN_TRANSIT', 'AT_PORT', 'IN_CUSTOMS'];

export function etaOverdueDays(etaDate: Date | null, status: string, now = new Date()): number {
  if (!etaDate || !ETA_OPEN_STATUSES.includes(status)) return 0;
  // 날짜 단위 비교(시분초 무시)
  const eta = Date.UTC(etaDate.getUTCFullYear(), etaDate.getUTCMonth(), etaDate.getUTCDate());
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const days = Math.floor((today - eta) / 86400000);
  return days > 0 ? days : 0;
}

// 연결 발주(브릿지) include 공통
const POS_INCLUDE = {
  pos: {
    include: {
      purchaseOrder: {
        select: {
          id: true,
          poNumber: true,
          currency: true,
          totalAmount: true,
          exchangeRate: true,
          supplier: { select: { companyName: true } },
          details: { select: { item: { select: { nameKo: true } } } },
        },
      },
    },
  },
} as const;

// GET /api/clearances — 검색(통관번호/B/L/발주번호/업체명), ETA 기간 필터(FP-014)
router.get('/', asyncHandler(async (req, res) => {
  const search = searchTerm(req.query.search);
  const from = req.query.from ? new Date(String(req.query.from)) : null;
  const to = req.query.to ? new Date(String(req.query.to)) : null;

  const where: any = {};
  if (search) {
    where.OR = [
      { clearanceNo: { contains: search, mode: 'insensitive' } },
      { blNumber: { contains: search, mode: 'insensitive' } },
      { invoiceNumber: { contains: search, mode: 'insensitive' } },
      { purchaseOrder: { poNumber: { contains: search, mode: 'insensitive' } } },
      // 묶음통관은 대표 발주만 purchaseOrder 로 걸리므로 하위 발주번호도 브릿지로 찾는다
      { pos: { some: { purchaseOrder: { poNumber: { contains: search, mode: 'insensitive' } } } } },
      { purchaseOrder: { supplier: { companyName: { contains: search, mode: 'insensitive' } } } },
    ];
  }
  if (from || to) {
    where.etaDate = {};
    if (from && !Number.isNaN(from.getTime())) where.etaDate.gte = from;
    if (to && !Number.isNaN(to.getTime())) {
      const end = new Date(to);
      end.setDate(end.getDate() + 1);
      where.etaDate.lt = end;
    }
  }

  const clearances = await prisma.customsClearance.findMany({
    where,
    include: {
      purchaseOrder: {
        select: {
          poNumber: true,
          supplier: { select: { companyName: true } },
          details: { select: { item: { select: { nameKo: true, specification: true } } } },
          // ETA 초과 건이 이미 대금까지 나간 건인지 구분하기 위해 송금 상태를 함께 내린다(FP-005)
          remittances: { select: { status: true } },
        },
      },
      ...POS_INCLUDE,
    },
    orderBy: { createdAt: 'desc' },
  });

  const now = new Date();
  res.json(clearances.map(c => {
    const overdueDays = etaOverdueDays(c.etaDate, c.status, now);
    const remittancePaid = (c.purchaseOrder?.remittances || [])
      .some(r => r.status === 'COMPLETED' || r.status === 'CONFIRMED');
    return { ...c, etaOverdueDays: overdueDays, remittancePaid };
  }));
}));

// GET /api/clearances/by-po/:poId — 대표/하위 참여 무관하게 이 발주가 연결된 모든 통관
// (/:id 보다 먼저 선언해야 한다 — 뒤에 두면 'by-po' 가 id 로 잡혀 404)
router.get('/by-po/:poId', asyncHandler(async (req, res) => {
  const poId = getParam(req, 'poId');
  const clearances = await prisma.customsClearance.findMany({
    where: { OR: [{ poId }, { pos: { some: { poId } } }] },
    include: POS_INCLUDE,
    orderBy: { createdAt: 'desc' },
  });
  res.json(clearances);
}));

// GET /api/clearances/:id
router.get('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const clearance = await prisma.customsClearance.findUnique({
    where: { id },
    include: {
      purchaseOrder: {
        select: {
          poNumber: true,
          currency: true,
          totalAmount: true,
          supplier: { select: { companyName: true } },
        },
      },
      ...POS_INCLUDE,
      documents: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!clearance) throw new AppError(404, '통관 정보를 찾을 수 없습니다.');
  res.json(clearance);
}));

// 요청에서 발주서 id 목록을 정규화(poIds 배열 우선, 단일 poId 하위호환). 중복 제거, 순서 유지.
function resolvePoIds(body: any): string[] {
  const raw = Array.isArray(body.poIds) && body.poIds.length ? body.poIds : (body.poId ? [body.poId] : []);
  const ids = raw.map((v: any) => String(v)).filter(Boolean);
  return Array.from(new Set(ids));
}

// 발주서들이 존재하고 통관 등록 가능(ORDERED 이후) 상태인지 검증
async function assertClearablePos(poIds: string[]) {
  if (poIds.length === 0) throw new AppError(400, '발주서를 1개 이상 선택하세요.');
  const pos = await prisma.purchaseOrder.findMany({ where: { id: { in: poIds } } });
  if (pos.length !== poIds.length) throw new AppError(404, '일부 발주서를 찾을 수 없습니다.');
  for (const po of pos) {
    if (!['ORDERED', 'PARTIAL', 'RECEIVED', 'CLOSED'].includes(po.status)) {
      throw new AppError(400, `발주 확정(ORDERED) 이후에만 통관을 등록할 수 있습니다. (${po.poNumber})`);
    }
  }
}

// 이미 통관이 끝난 발주인지. 입고완료(RECEIVED/CLOSED)이거나 통관완료(CLEARED/RELEASED) 이력이 있으면 완료로 본다.
// 단 분할입고 진행 중(PARTIAL)인 발주는 다음 선적분 통관이 남았으므로 허용한다.
// 클라이언트 ClearancesPage 의 isClearanceDone() 과 같은 기준을 유지할 것.
const DONE_CLEARANCE_STATUSES: ClearanceStatus[] = [ClearanceStatus.CLEARED, ClearanceStatus.RELEASED];

async function assertNotClearedPos(poIds: string[]) {
  if (poIds.length === 0) return;
  const pos = await prisma.purchaseOrder.findMany({
    where: { id: { in: poIds } },
    select: {
      poNumber: true,
      status: true,
      clearances: { select: { status: true } },
      clearancePos: { select: { clearance: { select: { status: true } } } },
    },
  });
  for (const po of pos) {
    if (po.status === 'PARTIAL') continue;
    const cleared = po.clearances.some(c => DONE_CLEARANCE_STATUSES.includes(c.status))
      || po.clearancePos.some(cp => DONE_CLEARANCE_STATUSES.includes(cp.clearance.status));
    if (['RECEIVED', 'CLOSED'].includes(po.status) || cleared) {
      throw new AppError(400, `이미 통관·입고가 완료된 발주입니다. (${po.poNumber})`);
    }
  }
}

// POST /api/clearances
router.post('/', asyncHandler(async (req, res) => {
  const {
    blNumber, invoiceNumber, hsCode, incoterms, customsBroker,
    dutyAmount, vatAmount, shippingCost, insuranceCost, handlingFee, otherCost,
    etaDate, remarks,
  } = req.body;

  const poIds = resolvePoIds(req.body);
  await assertClearablePos(poIds);
  await assertNotClearedPos(poIds);

  const clearanceNo = await generateClearanceNo();

  const clearance = await prisma.customsClearance.create({
    data: {
      clearanceNo,
      poId: poIds[0], // 대표 발주서
      blNumber: blNumber || null,
      invoiceNumber: invoiceNumber || null,
      hsCode: hsCode || null,
      incoterms: incoterms || null,
      customsBroker: customsBroker || null,
      dutyAmount: dutyAmount || 0,
      vatAmount: vatAmount || 0,
      shippingCost: shippingCost || 0,
      insuranceCost: insuranceCost || 0,
      handlingFee: handlingFee || 0,
      otherCost: otherCost || 0,
      etaDate: etaDate ? new Date(etaDate) : null,
      remarks: remarks || null,
      createdBy: req.user!.userId,
      pos: { create: poIds.map(id => ({ poId: id })) },
    },
    include: POS_INCLUDE,
  });

  await recalcLinkedPos(clearance.id);
  res.status(201).json(clearance);
}));

// PUT /api/clearances/:id
router.put('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const existing = await prisma.customsClearance.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, '통관 정보를 찾을 수 없습니다.');
  if (existing.status === ClearanceStatus.RELEASED) {
    throw new AppError(400, 'RELEASED 상태에서는 수정할 수 없습니다.');
  }

  const {
    blNumber, invoiceNumber, hsCode, incoterms, customsBroker,
    dutyAmount, vatAmount, shippingCost, insuranceCost, handlingFee, otherCost,
    etaDate, remarks,
  } = req.body;

  const data: any = {
    blNumber: blNumber || null,
    invoiceNumber: invoiceNumber || null,
    hsCode: hsCode || null,
    incoterms: incoterms || null,
    customsBroker: customsBroker || null,
    dutyAmount: dutyAmount || 0,
    vatAmount: vatAmount || 0,
    shippingCost: shippingCost || 0,
    insuranceCost: insuranceCost || 0,
    handlingFee: handlingFee || 0,
    otherCost: otherCost || 0,
    etaDate: etaDate ? new Date(etaDate) : null,
    remarks: remarks || null,
  };

  // 연결 발주 목록이 넘어오면 브릿지 재구성(추가/삭제) + 대표 poId 갱신
  const hasPoIds = Array.isArray(req.body.poIds) || req.body.poId !== undefined;
  if (hasPoIds) {
    const poIds = resolvePoIds(req.body);
    await assertClearablePos(poIds);
    // 기존 연결은 그대로 두고, 새로 추가되는 발주만 완료 여부를 본다
    const linked = await prisma.customsClearancePo.findMany({ where: { clearanceId: id }, select: { poId: true } });
    const linkedIds = new Set([existing.poId, ...linked.map(l => l.poId)]);
    await assertNotClearedPos(poIds.filter(pid => !linkedIds.has(pid)));
    data.poId = poIds[0];
    data.pos = {
      deleteMany: { poId: { notIn: poIds } },
      upsert: poIds.map(pid => ({
        where: { clearanceId_poId: { clearanceId: id, poId: pid } },
        create: { poId: pid },
        update: {},
      })),
    };
  }

  const updated = await prisma.customsClearance.update({
    where: { id },
    data,
    include: POS_INCLUDE,
  });
  // 관세·부가세·운임이 바뀌면 원가가 통째로 달라진다.
  await recalcLinkedPos(id);
  res.json(updated);
}));

// PATCH /api/clearances/:id/status  — 상태 전진
router.patch('/:id/status', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const { status } = req.body;

  const VALID: ClearanceStatus[] = [
    ClearanceStatus.IN_TRANSIT,
    ClearanceStatus.AT_PORT,
    ClearanceStatus.IN_CUSTOMS,
    ClearanceStatus.CLEARED,
    ClearanceStatus.RELEASED,
  ];

  if (!VALID.includes(status)) throw new AppError(400, '유효하지 않은 상태입니다.');

  const existing = await prisma.customsClearance.findUnique({
    where: { id },
    include: { pos: { select: { poId: true } } },
  });
  if (!existing) throw new AppError(404, '통관 정보를 찾을 수 없습니다.');

  const data: any = { status };
  if (status === ClearanceStatus.CLEARED || status === ClearanceStatus.RELEASED) {
    data.clearedAt = new Date();
  }

  const updated = await prisma.customsClearance.update({ where: { id }, data });

  // 통관완료(CLEARED)·반출완료(RELEASED) 시 연결된 모든 발주서의 대기 송금을 자동 완료 처리
  if (status === ClearanceStatus.CLEARED || status === ClearanceStatus.RELEASED) {
    const linkedPoIds = existing.pos.length ? existing.pos.map(p => p.poId) : [existing.poId];
    await prisma.remittance.updateMany({
      where: { poId: { in: linkedPoIds }, status: 'PENDING' },
      data: { status: 'COMPLETED' },
    });
  }

  // CLEARED/RELEASED 전환은 원가 산출 조건 자체를 바꾼다(입고까지 끝났다면 이 시점에 원가가 생긴다).
  // 반대로 통관이 되돌려지면 조건 미충족이 되어 원가행이 정리된다.
  await recalcLinkedPos(id);
  res.json(updated);
}));

// DELETE /api/clearances/:id
router.delete('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const existing = await prisma.customsClearance.findUnique({
    where: { id },
    include: { pos: { select: { poId: true } }, _count: { select: { goodsReceipts: true } } },
  });
  if (!existing) throw new AppError(404, '통관 정보를 찾을 수 없습니다.');
  // 잘못 입력한 건은 반출완료 전까지 지울 수 있다. 반출완료·입고 연결 건은 원가·재고 근거라 막는다.
  if (existing.status === ClearanceStatus.RELEASED) {
    throw new AppError(400, '반출완료(RELEASED) 상태에서는 삭제할 수 없습니다.');
  }
  if (existing._count.goodsReceipts > 0) {
    throw new AppError(400, '입고 내역이 연결된 통관은 삭제할 수 없습니다.');
  }

  const poIds = new Set([existing.poId, ...existing.pos.map(p => p.poId)]);
  await prisma.customsClearance.delete({ where: { id } });
  // 통관 부대비가 빠지므로 연결 발주 원가를 다시 계산한다
  for (const poId of poIds) {
    try {
      await calculateAndUpsert(poId);
    } catch (e) {
      console.error('[clearances] 원가 재계산 실패', poId, e);
    }
  }
  res.json({ message: '통관 정보가 삭제되었습니다.' });
}));

export default router;
