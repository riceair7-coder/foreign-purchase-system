import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';
import { searchTerm } from '../utils/like';
import { lowStockItemWhere, isLowStock } from '../utils/lowStock';

const router = Router();
router.use(authenticate);

// GET /api/inventory — 재고 현황
router.get('/', asyncHandler(async (req, res) => {
  const search = searchTerm(req.query.search);
  const belowReorder = req.query.belowReorder === 'true';
  // 발주점 미설정(0) 품목만 — 마스터 정비 대상 추리기용(FP-004)
  const unsetReorder = req.query.unsetReorder === 'true';
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 20;
  const skip = (page - 1) * limit;

  const where: any = { item: { isActive: true } };
  if (search) {
    where.item = {
      ...where.item,
      OR: [
        { nameKo: { contains: search, mode: 'insensitive' } },
        { nameEn: { contains: search, mode: 'insensitive' } },
        { sku: { contains: search, mode: 'insensitive' } },
      ],
    };
  }
  if (unsetReorder) where.reorderPoint = 0;

  const [inventories, total] = await Promise.all([
    prisma.inventory.findMany({
      where, skip, take: limit,
      include: { item: true },
      orderBy: { item: { nameKo: 'asc' } },
    }),
    prisma.inventory.count({ where }),
  ]);

  let result = inventories;
  if (belowReorder) {
    // 판정은 utils/lowStock 단일 출처
    result = inventories.filter(isLowStock);
  }

  // 발주점 미설정 품목 수 — 화면 상단 안내 배너용
  const unsetReorderCount = await prisma.inventory.count({
    where: { item: lowStockItemWhere, reorderPoint: 0 },
  });

  res.json({ inventories: result, total, page, limit, unsetReorderCount });
}));

// GET /api/inventory/alerts — 발주점 이하 품목만
router.get('/alerts', asyncHandler(async (_req, res) => {
  const inventories = await prisma.inventory.findMany({
    where: { item: lowStockItemWhere },
    include: {
      item: {
        include: {
          suppliers: {
            where: { isPreferred: true },
            include: { supplier: true },
            take: 1,
          },
        },
      },
    },
  });

  const alerts = inventories
    .filter(isLowStock)
    .map(inv => {
      const preferred = inv.item.suppliers[0];
      const leadTime = preferred?.leadTimeOverride ?? inv.item.leadTimeDays;
      const suggestedQty = Math.max(
        (leadTime * 1) + inv.safetyStock - (inv.qtyOnHand - inv.qtyReserved),
        inv.item.moq
      );

      return {
        ...inv,
        available: inv.qtyOnHand - inv.qtyReserved,
        suggestedQty,
        preferredSupplier: preferred?.supplier ?? null,
        preferredPrice: preferred?.unitPrice ?? null,
        preferredCurrency: preferred?.priceCurrency ?? null,
      };
    });

  res.json(alerts);
}));

// PUT /api/inventory/:itemId — 재고 수량 조정
router.put('/:itemId', asyncHandler(async (req, res) => {
  const itemId = getParam(req, 'itemId');
  const { qtyOnHand, qtyReserved, safetyStock, reorderPoint } = req.body;

  const inventory = await prisma.inventory.update({
    where: { itemId },
    data: {
      ...(qtyOnHand !== undefined && { qtyOnHand }),
      ...(qtyReserved !== undefined && { qtyReserved }),
      ...(safetyStock !== undefined && { safetyStock }),
      ...(reorderPoint !== undefined && { reorderPoint }),
      lastCountedAt: new Date(),
    },
    include: { item: true },
  });
  res.json(inventory);
}));

// POST /api/inventory/:itemId/use — 사용/출고 처리
router.post('/:itemId/use', asyncHandler(async (req, res) => {
  const itemId = getParam(req, 'itemId');
  const { quantity } = req.body;
  if (!quantity || quantity <= 0) throw new AppError(400, '수량은 양수여야 합니다.');

  const inventory = await prisma.inventory.findUnique({ where: { itemId } });
  if (!inventory) throw new AppError(404, '재고 정보를 찾을 수 없습니다.');

  const available = inventory.qtyOnHand - inventory.qtyReserved;
  if (quantity > available) throw new AppError(400, `가용재고(${available})를 초과할 수 없습니다.`);

  const updated = await prisma.inventory.update({
    where: { itemId },
    data: { qtyOnHand: { decrement: quantity } },
    include: { item: true },
  });

  res.json(updated);
}));

export default router;
