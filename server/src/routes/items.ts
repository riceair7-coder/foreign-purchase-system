import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';

const router = Router();
router.use(authenticate);

// GET /api/items — 목록 (검색, 필터, 페이지네이션)
router.get('/', asyncHandler(async (req, res) => {
  const search = req.query.search ? String(req.query.search) : undefined;
  const category = req.query.category ? String(req.query.category) : undefined;
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 20;
  const skip = (page - 1) * limit;

  const where: any = {};
  if (search) {
    where.OR = [
      { nameKo: { contains: search, mode: 'insensitive' } },
      { nameEn: { contains: search, mode: 'insensitive' } },
      { sku: { contains: search, mode: 'insensitive' } },
    ];
  }
  if (category) where.category = category;
  if (req.query.isActive !== undefined) where.isActive = req.query.isActive === 'true';

  const [items, total] = await Promise.all([
    prisma.item.findMany({
      where, skip, take: limit,
      orderBy: { createdAt: 'desc' },
      include: { inventory: true },
    }),
    prisma.item.count({ where }),
  ]);

  res.json({ items, total, page, limit });
}));

// GET /api/items/:id — 상세
router.get('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const item = await prisma.item.findUnique({
    where: { id },
    include: { inventory: true, suppliers: { include: { supplier: true } } },
  });
  if (!item) throw new AppError(404, '품목을 찾을 수 없습니다.');
  res.json(item);
}));

// POST /api/items — 등록
router.post('/', asyncHandler(async (req, res) => {
  const { sku, nameKo, nameEn, category, unit, leadTimeDays, moq, hsCode, originCountry, remarks } = req.body;

  const item = await prisma.item.create({
    data: { sku, nameKo, nameEn, category, unit, leadTimeDays, moq, hsCode, originCountry, remarks },
  });

  // 재고 레코드 자동 생성
  await prisma.inventory.create({ data: { itemId: item.id } });

  res.status(201).json(item);
}));

// PUT /api/items/:id — 수정
router.put('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const { sku, nameKo, nameEn, category, unit, leadTimeDays, moq, hsCode, originCountry, remarks } = req.body;

  const item = await prisma.item.update({
    where: { id },
    data: { sku, nameKo, nameEn, category, unit, leadTimeDays, moq, hsCode, originCountry, remarks },
  });
  res.json(item);
}));

// DELETE /api/items/:id — 비활성화 (soft delete)
router.delete('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  await prisma.item.update({ where: { id }, data: { isActive: false } });
  res.json({ message: '품목이 비활성화되었습니다.' });
}));

// GET /api/items/:id/suppliers — 품목별 공급업체 목록
router.get('/:id/suppliers', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const itemSuppliers = await prisma.itemSupplier.findMany({
    where: { itemId: id },
    include: { supplier: true },
    orderBy: { isPreferred: 'desc' },
  });
  res.json(itemSuppliers);
}));

// POST /api/items/:id/suppliers — 공급업체 매핑 추가
router.post('/:id/suppliers', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const { supplierId, unitPrice, priceCurrency, moqOverride, leadTimeOverride, isPreferred } = req.body;

  const mapping = await prisma.itemSupplier.create({
    data: { itemId: id, supplierId, unitPrice, priceCurrency, moqOverride, leadTimeOverride, isPreferred },
    include: { supplier: true },
  });
  res.status(201).json(mapping);
}));

export default router;
