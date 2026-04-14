import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';

const router = Router();
router.use(authenticate);

// 원가 계산 핵심 로직
async function calculateAndUpsert(poId: string) {
  const po = await prisma.purchaseOrder.findUnique({
    where: { id: poId },
    include: {
      details: true,
      clearances: true,
      remittances: { where: { status: { in: ['COMPLETED', 'CONFIRMED'] } } },
    },
  });
  if (!po) throw new AppError(404, '발주서를 찾을 수 없습니다.');

  const exchangeRate = Number(po.exchangeRate) || 1;
  const totalAmount = Number(po.totalAmount);

  // 통관 부대비용 합산
  const totalDuty = po.clearances.reduce((s, c) => s + Number(c.dutyAmount), 0);
  const totalVat = po.clearances.reduce((s, c) => s + Number(c.vatAmount), 0);
  const totalShipping = po.clearances.reduce((s, c) => s + Number(c.shippingCost), 0);
  const totalInsurance = po.clearances.reduce((s, c) => s + Number(c.insuranceCost), 0);
  const totalHandling = po.clearances.reduce((s, c) => s + Number(c.handlingFee), 0);
  const totalOther = po.clearances.reduce((s, c) => s + Number(c.otherCost), 0);

  // 송금 실환율 (가중평균)
  let actualExchangeRate = exchangeRate;
  const totalRemittedKrw = po.remittances.reduce((s, r) => s + Number(r.krwAmount), 0);
  const totalRemittedFx = po.remittances.reduce((s, r) => s + Number(r.amount), 0);
  if (totalRemittedFx > 0) {
    actualExchangeRate = totalRemittedKrw / totalRemittedFx;
  }

  const results = [];

  for (const detail of po.details) {
    const lineTotal = Number(detail.lineTotal);
    const ratio = totalAmount > 0 ? lineTotal / totalAmount : 1 / po.details.length;

    const purchasePriceKrw = Math.round(lineTotal * actualExchangeRate);
    const dutyAmount = Math.round(totalDuty * ratio);
    const shippingCost = Math.round(totalShipping * ratio);
    const insuranceCost = Math.round(totalInsurance * ratio);
    const handlingFee = Math.round(totalHandling * ratio);
    const otherCost = Math.round(totalOther * ratio + totalVat * ratio);

    const totalCostKrw = purchasePriceKrw + dutyAmount + shippingCost + insuranceCost + handlingFee + otherCost;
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
    meta: {
      exchangeRate,
      actualExchangeRate: Math.round(actualExchangeRate * 100) / 100,
      exchangeDiff: Math.round((actualExchangeRate - exchangeRate) * 100) / 100,
      totalRemittedKrw,
      totalRemittedFx,
      totalClearanceCost: totalDuty + totalVat + totalShipping + totalInsurance + totalHandling + totalOther,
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
        clearances: true,
      },
    }),
  ]);

  if (!po) throw new AppError(404, '발주서를 찾을 수 없습니다.');

  // 메타 계산
  const totalRemittedFx = po.remittances.reduce((s, r) => s + Number(r.amount), 0);
  const totalRemittedKrw = po.remittances.reduce((s, r) => s + Number(r.krwAmount), 0);
  const actualExchangeRate = totalRemittedFx > 0 ? totalRemittedKrw / totalRemittedFx : Number(po.exchangeRate);
  const totalClearanceCost = po.clearances.reduce((s, c) =>
    s + Number(c.dutyAmount) + Number(c.vatAmount) + Number(c.shippingCost) +
    Number(c.insuranceCost) + Number(c.handlingFee) + Number(c.otherCost), 0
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
    meta: {
      exchangeRate: Number(po.exchangeRate),
      actualExchangeRate: Math.round(actualExchangeRate * 100) / 100,
      exchangeDiff: Math.round((actualExchangeRate - Number(po.exchangeRate)) * 100) / 100,
      totalRemittedKrw,
      totalRemittedFx,
      totalClearanceCost,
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
    },
  });
  const poMap = new Map(pos.map(p => [p.id, p]));

  const result = summaries.map(s => ({
    poId: s.poId,
    po: poMap.get(s.poId),
    itemCount: s._count.itemId,
    totalCostKrw: s._sum.totalCostKrw,
    purchasePriceKrw: s._sum.purchasePriceKrw,
  }));

  res.json(result);
}));

export default router;
