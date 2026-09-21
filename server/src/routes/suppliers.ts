import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';
import { searchTerm } from '../utils/like';

const router = Router();
router.use(authenticate);

// 입력 화이트리스트 — req.body 를 그대로 넘기면 isActive·createdAt 같은 필드까지 덮어쓸 수 있다.
const SUPPLIER_FIELDS = [
  'companyName', 'country', 'currency', 'paymentTerms', 'incoterms',
  'contactName', 'contactEmail', 'contactPhone', 'bankInfo', 'leadTimeDays', 'remarks',
] as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// 담당자·연락처가 비면 발주 사고 시 연락할 곳이 없다. KVL(USD 24만) 처럼 금액 큰 거래처가
// 담당자 공란인 채로 운영되던 문제라 등록·수정 시 필수값으로 막는다(FP-013).
function pickSupplierData(body: any, { partial = false } = {}) {
  const data: any = {};
  for (const f of SUPPLIER_FIELDS) {
    if (body[f] === undefined) continue;
    data[f] = typeof body[f] === 'string' ? body[f].trim() || null : body[f];
  }
  if (data.leadTimeDays != null && data.leadTimeDays !== '') {
    const n = Number(data.leadTimeDays);
    data.leadTimeDays = Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  }

  if (!partial || body.companyName !== undefined) {
    if (!data.companyName) throw new AppError(400, '업체명은 필수입니다.');
  }
  if (!partial || body.contactName !== undefined) {
    if (!data.contactName) throw new AppError(400, '담당자명은 필수입니다.');
  }
  if (!partial || body.contactEmail !== undefined) {
    if (!data.contactEmail) throw new AppError(400, '담당자 이메일은 필수입니다.');
    if (!EMAIL_RE.test(data.contactEmail)) throw new AppError(400, '담당자 이메일 형식이 올바르지 않습니다.');
  }
  return data;
}

// GET /api/suppliers
router.get('/', asyncHandler(async (req, res) => {
  const search = searchTerm(req.query.search);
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
  const supplier = await prisma.supplier.create({ data: pickSupplierData(req.body) });
  res.status(201).json(supplier);
}));

// PUT /api/suppliers/:id
router.put('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const supplier = await prisma.supplier.update({
    where: { id },
    data: pickSupplierData(req.body, { partial: true }),
  });
  res.json(supplier);
}));

// DELETE /api/suppliers/:id — soft delete
router.delete('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  await prisma.supplier.update({ where: { id }, data: { isActive: false } });
  res.json({ message: '공급업체가 비활성화되었습니다.' });
}));

export default router;
