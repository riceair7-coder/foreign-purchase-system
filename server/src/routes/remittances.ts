import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';
import { RemittanceType, RemittanceStatus } from '@prisma/client';

const router = Router();
router.use(authenticate);

// RM-YYYYMMDD-NNN 채번
async function generateRemittanceNo(): Promise<string> {
  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const prefix = `RM-${datePart}-`;

  const last = await prisma.remittance.findFirst({
    where: { remittanceNo: { startsWith: prefix } },
    orderBy: { remittanceNo: 'desc' },
  });

  const seq = last
    ? parseInt(last.remittanceNo.slice(-3), 10) + 1
    : 1;

  return `${prefix}${String(seq).padStart(3, '0')}`;
}

// GET /api/remittances
router.get('/', asyncHandler(async (_req, res) => {
  const remittances = await prisma.remittance.findMany({
    include: {
      purchaseOrder: {
        select: { poNumber: true, supplier: { select: { companyName: true } } },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json(remittances);
}));

// GET /api/remittances/:id
router.get('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const remittance = await prisma.remittance.findUnique({
    where: { id },
    include: {
      purchaseOrder: {
        select: {
          poNumber: true,
          totalAmount: true,
          currency: true,
          supplier: { select: { companyName: true, bankInfo: true } },
        },
      },
      documents: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!remittance) throw new AppError(404, '송금 정보를 찾을 수 없습니다.');
  res.json(remittance);
}));

// POST /api/remittances
router.post('/', asyncHandler(async (req, res) => {
  const {
    poId,
    type,
    currency,
    amount,
    exchangeRate,
    bankName,
    bankRef,
    remittedAt,
    remarks,
  } = req.body;

  // PO 상태 검증
  const po = await prisma.purchaseOrder.findUnique({ where: { id: poId } });
  if (!po) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  if (!['ORDERED', 'PARTIAL', 'RECEIVED', 'CLOSED'].includes(po.status)) {
    throw new AppError(400, '발주 확정(ORDERED) 이후에만 송금을 등록할 수 있습니다.');
  }

  const krwAmount = Math.round(Number(amount) * Number(exchangeRate));
  const remittanceNo = await generateRemittanceNo();

  const remittance = await prisma.remittance.create({
    data: {
      remittanceNo,
      poId,
      type: type as RemittanceType,
      currency,
      amount,
      exchangeRate,
      krwAmount,
      bankName: bankName || null,
      bankRef: bankRef || null,
      remittedAt: new Date(remittedAt),
      remarks: remarks || null,
      createdBy: req.user!.userId,
    },
  });

  res.status(201).json(remittance);
}));

// PUT /api/remittances/:id
router.put('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const existing = await prisma.remittance.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, '송금 정보를 찾을 수 없습니다.');
  if (existing.status !== RemittanceStatus.PENDING) {
    throw new AppError(400, 'PENDING 상태에서만 수정 가능합니다.');
  }

  const { type, currency, amount, exchangeRate, bankName, bankRef, remittedAt, remarks } = req.body;
  const krwAmount = Math.round(Number(amount) * Number(exchangeRate));

  const updated = await prisma.remittance.update({
    where: { id },
    data: {
      type: type as RemittanceType,
      currency,
      amount,
      exchangeRate,
      krwAmount,
      bankName: bankName || null,
      bankRef: bankRef || null,
      remittedAt: new Date(remittedAt),
      remarks: remarks || null,
    },
  });
  res.json(updated);
}));

// POST /api/remittances/:id/complete  (PENDING → COMPLETED)
router.post('/:id/complete', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const remittance = await prisma.remittance.findUnique({ where: { id } });
  if (!remittance) throw new AppError(404, '송금 정보를 찾을 수 없습니다.');
  if (remittance.status !== RemittanceStatus.PENDING) {
    throw new AppError(400, 'PENDING 상태에서만 완료 처리할 수 있습니다.');
  }

  const updated = await prisma.remittance.update({
    where: { id },
    data: { status: RemittanceStatus.COMPLETED },
  });
  res.json(updated);
}));

// POST /api/remittances/:id/confirm  (COMPLETED → CONFIRMED)
router.post('/:id/confirm', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const remittance = await prisma.remittance.findUnique({ where: { id } });
  if (!remittance) throw new AppError(404, '송금 정보를 찾을 수 없습니다.');
  if (remittance.status !== RemittanceStatus.COMPLETED) {
    throw new AppError(400, 'COMPLETED 상태에서만 확인 처리할 수 있습니다.');
  }

  const updated = await prisma.remittance.update({
    where: { id },
    data: { status: RemittanceStatus.CONFIRMED },
  });
  res.json(updated);
}));

// DELETE /api/remittances/:id
router.delete('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const remittance = await prisma.remittance.findUnique({ where: { id } });
  if (!remittance) throw new AppError(404, '송금 정보를 찾을 수 없습니다.');
  if (remittance.status !== RemittanceStatus.PENDING) {
    throw new AppError(400, 'PENDING 상태에서만 삭제 가능합니다.');
  }

  await prisma.remittance.delete({ where: { id } });
  res.json({ message: '송금 정보가 삭제되었습니다.' });
}));

// GET /api/remittances/by-po/:poId
router.get('/by-po/:poId', asyncHandler(async (req, res) => {
  const poId = getParam(req, 'poId');
  const remittances = await prisma.remittance.findMany({
    where: { poId },
    orderBy: { createdAt: 'desc' },
  });
  res.json(remittances);
}));

export default router;
