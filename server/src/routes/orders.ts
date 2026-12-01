import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate, authorize } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';
import { searchTerm } from '../utils/like';
import { calculateAndUpsert } from './costSummaries';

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
  // status 는 단일값 또는 콤마구분 다중값(예: "DRAFT,PENDING,ORDERED") 지원 → in 필터
  const statusList = req.query.status
    ? String(req.query.status).split(",").map(s => s.trim()).filter(Boolean)
    : [];
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 20;
  const skip = (page - 1) * limit;

  const where: any = {};
  if (statusList.length === 1) where.status = statusList[0];
  else if (statusList.length > 1) where.status = { in: statusList };

  // 검색(발주번호/업체명/품목명·SKU) + 생성일 기간 필터 (FP-014)
  const search = searchTerm(req.query.search);
  if (search) {
    where.OR = [
      { poNumber: { contains: search, mode: 'insensitive' } },
      { supplier: { companyName: { contains: search, mode: 'insensitive' } } },
      { details: { some: { item: { nameKo: { contains: search, mode: 'insensitive' } } } } },
      { details: { some: { item: { sku: { contains: search, mode: 'insensitive' } } } } },
    ];
  }
  const from = req.query.from ? new Date(String(req.query.from)) : null;
  const to = req.query.to ? new Date(String(req.query.to)) : null;
  if (from || to) {
    where.createdAt = {};
    if (from && !Number.isNaN(from.getTime())) where.createdAt.gte = from;
    if (to && !Number.isNaN(to.getTime())) {
      const end = new Date(to);
      end.setDate(end.getDate() + 1);
      where.createdAt.lt = end;
    }
  }

  const [orders, total] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where, skip, take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        supplier: true,
        details: { include: { item: { select: { nameKo: true, sku: true, specification: true } } } },
        remittances: { select: { status: true, amount: true } },
        clearances: { select: { status: true } },
        clearancePos: { select: { clearance: { select: { status: true } } } },
        _count: { select: { details: true } },
      },
    }),
    prisma.purchaseOrder.count({ where }),
  ]);

  res.json({ orders, total, page, limit });
}));

// GET /api/orders/item-qty — 품목×발주일 수량표 원자료 (임시저장 DRAFT 제외, 발주 라인 단위)
// '/:id' 보다 먼저 선언해야 함 (정적 경로)
router.get('/item-qty', asyncHandler(async (_req, res) => {
  const orders = await prisma.purchaseOrder.findMany({
    where: { status: { not: 'DRAFT' } },
    orderBy: { poNumber: 'asc' },
    select: {
      id: true, poNumber: true, status: true, orderDate: true, createdAt: true,
      supplier: { select: { id: true, companyName: true } },
      details: {
        select: {
          qtyOrdered: true, unit: true,
          item: { select: { id: true, sku: true, nameKo: true, specification: true, category: true } },
        },
      },
    },
  });
  res.json(orders.map(o => ({
    id: o.id,
    poNumber: o.poNumber,
    status: o.status,
    orderDate: (o.orderDate ?? o.createdAt).toISOString().slice(0, 10),
    supplierId: o.supplier.id,
    supplierName: o.supplier.companyName,
    lines: o.details.map(d => ({
      itemId: d.item.id, sku: d.item.sku, nameKo: d.item.nameKo,
      specification: d.item.specification ?? '', category: d.item.category,
      unit: d.unit, qty: d.qtyOrdered,
    })),
  })));
}));

// GET /api/orders/:id — 상세 (라인 포함)
router.get('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const order = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: { supplier: true, details: { include: { item: true } }, approval: true, remittances: { select: { status: true, amount: true } }, clearances: { select: { status: true } }, clearancePos: { select: { clearance: { select: { status: true } } } } },
  });
  if (!order) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  res.json(order);
}));

// POST /api/orders — PO 생성
router.post('/', asyncHandler(async (req, res) => {
  const { supplierId, currency, expectedDelivery, remarks, details, invoiceAmount } = req.body;
  const poNumber = await generatePoNumber();
  const invoice = invoiceAmount != null && invoiceAmount !== '' ? Number(invoiceAmount) : null;

  const order = await prisma.purchaseOrder.create({
    data: {
      poNumber,
      supplierId,
      currency,
      expectedDelivery: expectedDelivery ? new Date(expectedDelivery) : null,
      remarks,
      invoiceAmount: invoice,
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

  // totalAmount = 인보이스 실제금액(입력 시) 우선, 아니면 라인합계 자동
  const lineSum = order.details.reduce((sum: number, d) => sum + Number(d.lineTotal), 0);
  const totalAmount = invoice != null ? invoice : lineSum;
  if (order.details.length > 0 || invoice != null) {
    await prisma.purchaseOrder.update({ where: { id: order.id }, data: { totalAmount } });
  }

  res.status(201).json({ ...order, totalAmount });
}));

// PUT /api/orders/:id — PO 수정 (DRAFT만)
router.put('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const existing = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: { _count: { select: { remittances: true, clearances: true, clearancePos: true, goodsReceipts: true } } },
  });
  if (!existing) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  if (!['DRAFT', 'ORDERED'].includes(existing.status)) throw new AppError(400, '작성중(DRAFT) 또는 발주확정(ORDERED) 상태에서만 수정할 수 있습니다.');
  if (existing.status !== 'DRAFT' && (existing._count.remittances > 0 || existing._count.clearances > 0 || existing._count.clearancePos > 0 || existing._count.goodsReceipts > 0)) {
    throw new AppError(400, '송금·통관·입고 내역이 있어 수정할 수 없습니다.');
  }

  const { supplierId, currency, expectedDelivery, remarks, details, invoiceAmount } = req.body;
  const invoice = invoiceAmount !== undefined ? (invoiceAmount != null && invoiceAmount !== '' ? Number(invoiceAmount) : null) : existing.invoiceAmount;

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
      ...(invoiceAmount !== undefined && { invoiceAmount: invoice }),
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

  // totalAmount = 인보이스 실제금액(있으면) 우선, 아니면 라인합계
  const lineSum = order.details.reduce((sum: number, d) => sum + Number(d.lineTotal), 0);
  const totalAmount = invoice != null ? invoice : lineSum;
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

  // 확정환율은 발주(계약) 시점의 환율. 없으면 환율차이를 계산할 기준이 사라져
  // 실적환율 전액이 환차손으로 잡힌다(FP-001) → 필수값으로 받는다.
  const rate = Number(req.body.exchangeRate);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new AppError(400, '발주 확정에는 확정환율(발주 시점 환율)이 필요합니다.');
  }

  const updated = await prisma.purchaseOrder.update({
    where: { id },
    data: { status: 'ORDERED', exchangeRate: rate, orderDate: new Date() },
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

// PATCH /api/orders/:id/exchange-rate — 확정환율 정정/소급 입력 (FP-001)
// 발주확정 이전 코드에서 환율을 안 받고 확정한 발주가 남아 있어(exchange_rate NULL),
// PUT /orders/:id 로는 송금·통관 내역 때문에 고칠 수 없다. 환율만 따로 고치고 원가를 다시 계산한다.
router.patch('/:id/exchange-rate', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const order = await prisma.purchaseOrder.findUnique({ where: { id } });
  if (!order) throw new AppError(404, '발주서를 찾을 수 없습니다.');

  const rate = Number(req.body.exchangeRate);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new AppError(400, '확정환율은 0보다 큰 값이어야 합니다.');
  }

  const updated = await prisma.purchaseOrder.update({
    where: { id },
    data: { exchangeRate: rate },
    include: { supplier: true },
  });

  // 확정환율은 통관 부대비 배분 기준(원화가치)에도 쓰이므로 원가를 다시 계산한다.
  try {
    await calculateAndUpsert(id);
  } catch (e) {
    console.error('[orders] 확정환율 변경 후 원가 재계산 실패', id, e);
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

// DELETE /api/orders/:id — 발주서 삭제 (DRAFT만)
router.delete('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const existing = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: { _count: { select: { remittances: true, clearances: true, clearancePos: true, goodsReceipts: true } } },
  });
  if (!existing) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  if (!['DRAFT', 'ORDERED'].includes(existing.status)) {
    throw new AppError(400, '작성중(DRAFT) 또는 발주확정(ORDERED) 상태에서만 삭제할 수 있습니다.');
  }
  if (existing._count.remittances > 0 || existing._count.clearances > 0 || existing._count.clearancePos > 0 || existing._count.goodsReceipts > 0) {
    throw new AppError(400, '송금·통관·입고 내역이 있어 삭제할 수 없습니다.');
  }
  await prisma.poDetail.deleteMany({ where: { poId: id } });
  await prisma.approval.deleteMany({ where: { poId: id } });
  await prisma.purchaseOrder.delete({ where: { id } });
  res.json({ ok: true });
}));

export default router;
