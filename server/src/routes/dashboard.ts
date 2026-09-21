import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { lowStockItemWhere, isLowStock, lowStockSlack } from '../utils/lowStock';
import { ETA_OPEN_STATUSES, etaOverdueDays } from './clearances';

const router = Router();

router.use(authenticate);

// GET /api/dashboard/stats
router.get('/stats', asyncHandler(async (_req, res) => {
  const [
    alertCount,
    ordersByStatus,
    recentOrders,
    lowStockItems,
    remittancePending,
    clearanceInProgress,
    receiptInspecting,
    etaOpenClearances,
    costUncalculated,
  ] = await Promise.all([
    // 발주점 이하 품목 수 — 판정은 utils/lowStock 단일 출처(발주알림 페이지와 동일 기준)
    prisma.inventory.findMany({ where: { item: lowStockItemWhere } }).then(invs =>
      invs.filter(isLowStock).length
    ),
    // 상태별 PO 수
    prisma.purchaseOrder.groupBy({ by: ['status'], _count: { id: true } }),
    // 최근 발주 5건
    prisma.purchaseOrder.findMany({
      take: 5,
      orderBy: { createdAt: 'desc' },
      include: { supplier: true, remittances: { select: { status: true, amount: true } }, clearances: { select: { status: true } }, clearancePos: { select: { clearance: { select: { status: true } } } } },
    }),
    // 재고 부족 상위 5개 — 카운트와 같은 판정을 써야 배지(3건)와 목록(5건)이 어긋나지 않는다
    prisma.inventory.findMany({
      where: { item: lowStockItemWhere },
      include: { item: true },
    }).then(invs =>
      invs
        .filter(isLowStock)
        .map(i => ({ ...i, available: i.qtyOnHand - i.qtyReserved }))
        .sort((a, b) => lowStockSlack(a) - lowStockSlack(b))
        .slice(0, 5)
    ),
    // 송금 PENDING 건수
    prisma.remittance.count({ where: { status: 'PENDING' } }),
    // 통관 진행중 건수 (IN_TRANSIT / AT_PORT / IN_CUSTOMS)
    prisma.customsClearance.count({
      where: { status: { in: ['IN_TRANSIT', 'AT_PORT', 'IN_CUSTOMS'] } },
    }),
    // 입고 미확정 건수 (INSPECTING)
    prisma.goodsReceipt.count({ where: { status: 'INSPECTING' } }),
    // ETA 초과 통관 — 통관완료 전인데 도착예정일이 지난 건(FP-005).
    // 대금이 이미 나간 건(송금 COMPLETED/CONFIRMED)은 별도 리스크로 구분한다.
    prisma.customsClearance.findMany({
      where: { status: { in: ETA_OPEN_STATUSES as any }, etaDate: { not: null } },
      select: {
        id: true, clearanceNo: true, blNumber: true, etaDate: true, status: true,
        purchaseOrder: {
          select: {
            poNumber: true, currency: true, totalAmount: true,
            supplier: { select: { companyName: true } },
            remittances: { select: { status: true } },
          },
        },
      },
      orderBy: { etaDate: 'asc' },
    }),
    // 원가 미계산: RECEIVED/PARTIAL PO 중 CostSummary 없는 PO 수
    prisma.purchaseOrder.findMany({
      where: { status: { in: ['RECEIVED', 'PARTIAL'] } },
      select: { id: true },
    }).then(async (pos) => {
      const poIds = pos.map(p => p.id);
      if (poIds.length === 0) return 0;
      const calculated = await prisma.costSummary.findMany({
        where: { poId: { in: poIds } },
        select: { poId: true },
        distinct: ['poId'],
      });
      const calculatedIds = new Set(calculated.map(c => c.poId));
      return poIds.filter(id => !calculatedIds.has(id)).length;
    }),
  ]);

  const stats: Record<string, number> = {};
  ordersByStatus.forEach((g) => {
    stats[g.status.toLowerCase()] = g._count.id;
  });

  // ETA 초과 건 정리 — 경과일 내림차순. paid=대금 지급 완료된 지연 건(리스크 상위).
  const now = new Date();
  const etaOverdueList = etaOpenClearances
    .map(c => ({
      id: c.id,
      clearanceNo: c.clearanceNo,
      blNumber: c.blNumber,
      etaDate: c.etaDate,
      status: c.status,
      poNumber: c.purchaseOrder?.poNumber ?? null,
      supplierName: c.purchaseOrder?.supplier?.companyName ?? null,
      currency: c.purchaseOrder?.currency ?? null,
      amount: c.purchaseOrder?.totalAmount ?? null,
      paid: (c.purchaseOrder?.remittances || []).some(r => r.status === 'COMPLETED' || r.status === 'CONFIRMED'),
      overdueDays: etaOverdueDays(c.etaDate, c.status, now),
    }))
    .filter(c => c.overdueDays > 0)
    .sort((a, b) => b.overdueDays - a.overdueDays);

  const etaOverdue = {
    count: etaOverdueList.length,
    paidCount: etaOverdueList.filter(c => c.paid).length,
    items: etaOverdueList.slice(0, 5),
  };

  // 최근 갱신된 원가 8건 (입고확정 시 자동 재계산되므로 calculatedAt = 입고로 갱신된 시점).
  // CostSummary는 관계 필드가 없어 item/PO를 별도 조회해 매핑한다.
  const recentCostRows = await prisma.costSummary.findMany({
    take: 8,
    orderBy: { calculatedAt: 'desc' },
  });
  const rcItemIds = [...new Set(recentCostRows.map(r => r.itemId))];
  const rcPoIds = [...new Set(recentCostRows.map(r => r.poId))];
  const [rcItems, rcPos] = await Promise.all([
    prisma.item.findMany({ where: { id: { in: rcItemIds } }, select: { id: true, nameKo: true, sku: true, unit: true } }),
    prisma.purchaseOrder.findMany({ where: { id: { in: rcPoIds } }, select: { id: true, poNumber: true, currency: true, supplier: { select: { companyName: true } } } }),
  ]);
  const rcItemMap = new Map(rcItems.map(i => [i.id, i]));
  const rcPoMap = new Map(rcPos.map(p => [p.id, p]));
  const recentCosts = recentCostRows.map(r => ({
    id: r.id,
    calculatedAt: r.calculatedAt,
    unitCostKrw: r.unitCostKrw,
    totalCostKrw: r.totalCostKrw,
    qty: r.qty,
    item: rcItemMap.get(r.itemId) || null,
    po: rcPoMap.get(r.poId) || null,
  }));

  res.json({
    alertCount,
    orderStats: stats,
    recentOrders,
    lowStockItems,
    remittancePending,
    clearanceInProgress,
    receiptInspecting,
    etaOverdue,
    costUncalculated,
    recentCosts,
  });
}));

export default router;
