import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';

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
    costUncalculated,
  ] = await Promise.all([
    // 발주점 이하 품목 수
    prisma.inventory.findMany({ where: { item: { isActive: true } } }).then(invs =>
      invs.filter(i => (i.qtyOnHand - i.qtyReserved) <= i.reorderPoint && i.qtyOnOrder === 0).length
    ),
    // 상태별 PO 수
    prisma.purchaseOrder.groupBy({ by: ['status'], _count: { id: true } }),
    // 최근 발주 5건
    prisma.purchaseOrder.findMany({
      take: 5,
      orderBy: { createdAt: 'desc' },
      include: { supplier: true },
    }),
    // 재고 부족 상위 5개
    prisma.inventory.findMany({
      where: { item: { isActive: true } },
      include: { item: true },
    }).then(invs =>
      invs
        .map(i => ({ ...i, available: i.qtyOnHand - i.qtyReserved }))
        .filter(i => i.available <= i.reorderPoint)
        .sort((a, b) => (a.available - a.reorderPoint) - (b.available - b.reorderPoint))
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

  res.json({
    alertCount,
    orderStats: stats,
    recentOrders,
    lowStockItems,
    remittancePending,
    clearanceInProgress,
    receiptInspecting,
    costUncalculated,
  });
}));

export default router;
