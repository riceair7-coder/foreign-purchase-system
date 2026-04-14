import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';

const router = Router();
router.use(authenticate);

// GET /api/suppliers
router.get('/', asyncHandler(async (req, res) => {
  const search = req.query.search ? String(req.query.search) : undefined;
  const country = req.query.country ? String(req.query.country) : undefined;
  const currency = req.query.currency ? String(req.query.currency) : undefined;
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 20;
  const skip = (page - 1) * limit;

  const where: any = { isActive: true };
  if (search) where.companyName = { contains: search, mode: 'insensitive' };
  if (country) where.country = country;
  if (currency) where.currency = currency;

  const [suppliers, total] = await Promise.all([
    prisma.supplier.findMany({ where, skip, take: limit, orderBy: { companyName: 'asc' } }),
    prisma.supplier.count({ where }),
  ]);

  res.json({ suppliers, total, page, limit });
}));

// GET /api/suppliers/:id
router.get('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const supplier = await prisma.supplier.findUnique({
    where: { id },
    include: { items: { include: { item: true } } },
  });
  if (!supplier) throw new AppError(404, '공급업체를 찾을 수 없습니다.');
  res.json(supplier);
}));

// POST /api/suppliers
router.post('/', asyncHandler(async (req, res) => {
  const supplier = await prisma.supplier.create({ data: req.body });
  res.status(201).json(supplier);
}));

// PUT /api/suppliers/:id
router.put('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const supplier = await prisma.supplier.update({ where: { id }, data: req.body });
  res.json(supplier);
}));

// DELETE /api/suppliers/:id — soft delete
router.delete('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  await prisma.supplier.update({ where: { id }, data: { isActive: false } });
  res.json({ message: '공급업체가 비활성화되었습니다.' });
}));

export default router;
