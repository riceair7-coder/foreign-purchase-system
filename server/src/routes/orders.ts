import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate, authorize } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { PoStatus } from '@prisma/client';
import { getParam } from '../utils/params';

const router = Router();
router.use(authenticate);

// PO 번호 자동 채번: PO-YYYYMMDD-NNN
async function generatePoNumber(): Promise<string> {
  const today = new Date();
  const dateStr = today.toISOString().slice(0, 10).replace(/-/g, '');
  const prefix = `PO-${dateStr}-`;

  const lastPo = await prisma.purchaseOrder.findFirst({
    where: { poNumber: { startsWith: prefix } },
    orderBy: { poNumber: 'desc' },
  });

  const seq = lastPo ? parseInt(lastPo.poNumber.slice(-3)) + 1 : 1;
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

// GET /api/orders — 목록
router.get('/', asyncHandler(async (req, res) => {
  const status = req.query.status ? String(req.query.status) as PoStatus : undefined;
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 20;
  const skip = (page - 1) * limit;

  const where: any = {};
  if (status) where.status = status;

  const [orders, total] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where, skip, take: limit,
      orderBy: { createdAt: 'desc' },
      include: { supplier: true, _count: { select: { details: true } } },
    }),
    prisma.purchaseOrder.count({ where }),
  ]);

  res.json({ orders, total, page, limit });
}));

// GET /api/orders/:id — 상세 (라인 포함)
router.get('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const order = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: { supplier: true, details: { include: { item: true } }, approval: true },
  });
  if (!order) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  res.json(order);
}));

// POST /api/orders — PO 생성
router.post('/', asyncHandler(async (req, res) => {
  const { supplierId, currency, expectedDelivery, remarks, details } = req.body;
  const poNumber = await generatePoNumber();

  const order = await prisma.purchaseOrder.create({
    data: {
      poNumber,
      supplierId,
      currency,
      expectedDelivery: expectedDelivery ? new Date(expectedDelivery) : null,
      remarks,
      createdBy: req.user!.userId,
      details: details?.length ? {
        create: details.map((d: any) => ({
          itemId: d.itemId,
          qtyOrdered: d.qtyOrdered,
          unitPrice: d.unitPrice,
          lineTotal: d.qtyOrdered * d.unitPrice,
          unit: d.unit || 'EA',
        })),
      } : undefined,
    },
    include: { supplier: true, details: { include: { item: true } } },
  });

  // totalAmount 계산
  if (order.details.length > 0) {
    const totalAmount = order.details.reduce((sum: number, d) => sum + Number(d.lineTotal), 0);
    await prisma.purchaseOrder.update({ where: { id: order.id }, data: { totalAmount } });
  }

  res.status(201).json(order);
}));

// PUT /api/orders/:id — PO 수정 (DRAFT만)
router.put('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const existing = await prisma.purchaseOrder.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  if (existing.status !== 'DRAFT') throw new AppError(400, 'DRAFT 상태에서만 수정할 수 있습니다.');

  const { supplierId, currency, expectedDelivery, remarks, details } = req.body;

  if (details) {
    await prisma.poDetail.deleteMany({ where: { poId: id } });
  }

  const order = await prisma.purchaseOrder.update({
    where: { id },
    data: {
      ...(supplierId && { supplierId }),
      ...(currency && { currency }),
      ...(expectedDelivery && { expectedDelivery: new Date(expectedDelivery) }),
      ...(remarks !== undefined && { remarks }),
      ...(details && {
        details: {
          create: details.map((d: any) => ({
            itemId: d.itemId,
            qtyOrdered: d.qtyOrdered,
            unitPrice: d.unitPrice,
            lineTotal: d.qtyOrdered * d.unitPrice,
            unit: d.unit || 'EA',
          })),
        },
      }),
    },
    include: { supplier: true, details: { include: { item: true } } },
  });

  const totalAmount = order.details.reduce((sum: number, d) => sum + Number(d.lineTotal), 0);
  await prisma.purchaseOrder.update({ where: { id }, data: { totalAmount } });

  res.json({ ...order, totalAmount });
}));

// POST /api/orders/:id/submit — 승인 요청 (DRAFT → PENDING)
router.post('/:id/submit', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const order = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: { _count: { select: { details: true } } },
  });
  if (!order) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  if (order.status !== 'DRAFT') throw new AppError(400, 'DRAFT 상태에서만 승인 요청할 수 있습니다.');
  if (order._count.details === 0) throw new AppError(400, '라인이 1개 이상 있어야 합니다.');

  const updated = await prisma.purchaseOrder.update({
    where: { id },
    data: { status: 'PENDING' },
    include: { supplier: true, details: { include: { item: true } } },
  });

  await prisma.approval.create({
    data: { poId: id, approverId: '', decision: 'PENDING' },
  });

  res.json(updated);
}));

// POST /api/orders/:id/approve — 승인 (PENDING → APPROVED)
router.post('/:id/approve', authorize('MANAGER', 'ADMIN'), asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const order = await prisma.purchaseOrder.findUnique({ where: { id } });
  if (!order) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  if (order.status !== 'PENDING') throw new AppError(400, 'PENDING 상태에서만 승인할 수 있습니다.');

  const [updated] = await Promise.all([
    prisma.purchaseOrder.update({
      where: { id },
      data: { status: 'APPROVED' },
      include: { supplier: true, details: { include: { item: true } } },
    }),
    prisma.approval.update({
      where: { poId: id },
      data: { approverId: req.user!.userId, decision: 'APPROVED', comment: req.body.comment, decidedAt: new Date() },
    }),
  ]);

  res.json(updated);
}));

// POST /api/orders/:id/reject — 반려 (PENDING → DRAFT)
router.post('/:id/reject', authorize('MANAGER', 'ADMIN'), asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const order = await prisma.purchaseOrder.findUnique({ where: { id } });
  if (!order) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  if (order.status !== 'PENDING') throw new AppError(400, 'PENDING 상태에서만 반려할 수 있습니다.');
  if (!req.body.comment) throw new AppError(400, '반려 사유를 입력해주세요.');

  const [updated] = await Promise.all([
    prisma.purchaseOrder.update({
      where: { id },
      data: { status: 'DRAFT' },
      include: { supplier: true, details: { include: { item: true } } },
    }),
    prisma.approval.update({
      where: { poId: id },
      data: { approverId: req.user!.userId, decision: 'REJECTED', comment: req.body.comment, decidedAt: new Date() },
    }),
  ]);

  res.json(updated);
}));

// POST /api/orders/:id/confirm — 발주 확정 (APPROVED → ORDERED)
router.post('/:id/confirm', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const order = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: { details: true },
  });
  if (!order) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  if (order.status !== 'APPROVED') throw new AppError(400, 'APPROVED 상태에서만 발주 확정할 수 있습니다.');

  const { exchangeRate } = req.body;

  const updated = await prisma.purchaseOrder.update({
    where: { id },
    data: { status: 'ORDERED', exchangeRate: exchangeRate || null, orderDate: new Date() },
    include: { supplier: true, details: { include: { item: true } } },
  });

  // qty_on_order 증가
  for (const detail of order.details) {
    await prisma.inventory.update({
      where: { itemId: detail.itemId },
      data: { qtyOnOrder: { increment: detail.qtyOrdered } },
    });
  }

  res.json(updated);
}));

// POST /api/orders/:id/close — 마감 (RECEIVED/PARTIAL → CLOSED)
router.post('/:id/close', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const order = await prisma.purchaseOrder.findUnique({ where: { id } });
  if (!order) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  if (!['RECEIVED', 'PARTIAL'].includes(order.status)) {
    throw new AppError(400, 'RECEIVED 또는 PARTIAL 상태에서만 마감할 수 있습니다.');
  }
  const updated = await prisma.purchaseOrder.update({
    where: { id },
    data: { status: 'CLOSED' },
    include: { supplier: true },
  });
  res.json(updated);
}));

export default router;
