import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';
import { ClearanceStatus } from '@prisma/client';

const router = Router();
router.use(authenticate);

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

// GET /api/clearances
router.get('/', asyncHandler(async (_req, res) => {
  const clearances = await prisma.customsClearance.findMany({
    include: {
      purchaseOrder: {
        select: { poNumber: true, supplier: { select: { companyName: true } } },
      },
    },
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
      documents: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!clearance) throw new AppError(404, '통관 정보를 찾을 수 없습니다.');
  res.json(clearance);
}));

// POST /api/clearances
router.post('/', asyncHandler(async (req, res) => {
  const {
    poId, blNumber, invoiceNumber, hsCode, incoterms, customsBroker,
    dutyAmount, vatAmount, shippingCost, insuranceCost, handlingFee, otherCost,
    etaDate, remarks,
  } = req.body;

  const po = await prisma.purchaseOrder.findUnique({ where: { id: poId } });
  if (!po) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  if (!['ORDERED', 'PARTIAL', 'RECEIVED', 'CLOSED'].includes(po.status)) {
    throw new AppError(400, '발주 확정(ORDERED) 이후에만 통관을 등록할 수 있습니다.');
  }

  const clearanceNo = await generateClearanceNo();

  const clearance = await prisma.customsClearance.create({
    data: {
      clearanceNo,
      poId,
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
    },
  });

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

  const updated = await prisma.customsClearance.update({
    where: { id },
    data: {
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
    },
  });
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

  const existing = await prisma.customsClearance.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, '통관 정보를 찾을 수 없습니다.');

  const data: any = { status };
  if (status === ClearanceStatus.CLEARED || status === ClearanceStatus.RELEASED) {
    data.clearedAt = new Date();
  }

  const updated = await prisma.customsClearance.update({ where: { id }, data });
  res.json(updated);
}));

// DELETE /api/clearances/:id
router.delete('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const existing = await prisma.customsClearance.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, '통관 정보를 찾을 수 없습니다.');
  if (!['IN_TRANSIT', 'AT_PORT'].includes(existing.status)) {
    throw new AppError(400, 'IN_TRANSIT 또는 AT_PORT 상태에서만 삭제 가능합니다.');
  }

  await prisma.customsClearance.delete({ where: { id } });
  res.json({ message: '통관 정보가 삭제되었습니다.' });
}));

// GET /api/clearances/by-po/:poId
router.get('/by-po/:poId', asyncHandler(async (req, res) => {
  const poId = getParam(req, 'poId');
  const clearances = await prisma.customsClearance.findMany({
    where: { poId },
    orderBy: { createdAt: 'desc' },
  });
  res.json(clearances);
}));

export default router;
