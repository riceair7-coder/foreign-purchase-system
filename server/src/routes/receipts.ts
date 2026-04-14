import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';
import { ReceiptStatus } from '@prisma/client';

const router = Router();
router.use(authenticate);

// GR-YYYYMMDD-NNN 채번
async function generateReceiptNo(): Promise<string> {
  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const prefix = `GR-${datePart}-`;

  const last = await prisma.goodsReceipt.findFirst({
    where: { receiptNo: { startsWith: prefix } },
    orderBy: { receiptNo: 'desc' },
  });

  const seq = last ? parseInt(last.receiptNo.slice(-3), 10) + 1 : 1;
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

// GET /api/receipts
router.get('/', asyncHandler(async (_req, res) => {
  const receipts = await prisma.goodsReceipt.findMany({
    include: {
      purchaseOrder: {
        select: { poNumber: true, supplier: { select: { companyName: true } } },
      },
      lines: true,
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json(receipts);
}));

// GET /api/receipts/:id
router.get('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const receipt = await prisma.goodsReceipt.findUnique({
    where: { id },
    include: {
      purchaseOrder: {
        select: {
          poNumber: true,
          currency: true,
          supplier: { select: { companyName: true } },
          details: { include: { item: { select: { nameKo: true, sku: true, unit: true } } } },
        },
      },
      clearance: { select: { clearanceNo: true } },
      lines: true,
      documents: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!receipt) throw new AppError(404, '입고 정보를 찾을 수 없습니다.');
  res.json(receipt);
}));

// POST /api/receipts
router.post('/', asyncHandler(async (req, res) => {
  const { poId, clearanceId, receivedDate, inspectedBy, inspectionNote, remarks, lines } = req.body;

  const po = await prisma.purchaseOrder.findUnique({
    where: { id: poId },
    include: { details: true },
  });
  if (!po) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  if (!['ORDERED', 'PARTIAL', 'RECEIVED'].includes(po.status)) {
    throw new AppError(400, '발주 확정(ORDERED) 이후에만 입고를 등록할 수 있습니다.');
  }

  const receiptNo = await generateReceiptNo();

  const receipt = await prisma.goodsReceipt.create({
    data: {
      receiptNo,
      poId,
      clearanceId: clearanceId || null,
      receivedDate: new Date(receivedDate),
      inspectedBy: inspectedBy || null,
      inspectionNote: inspectionNote || null,
      remarks: remarks || null,
      createdBy: req.user!.userId,
      lines: {
        create: (lines as any[]).map((l: any) => ({
          itemId: l.itemId,
          qtyExpected: Number(l.qtyExpected),
          qtyReceived: Number(l.qtyReceived),
          qtyDefective: Number(l.qtyDefective) || 0,
          lotNumber: l.lotNumber || null,
          expiryDate: l.expiryDate ? new Date(l.expiryDate) : null,
        })),
      },
    },
    include: { lines: true },
  });

  res.status(201).json(receipt);
}));

// PUT /api/receipts/:id
router.put('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const existing = await prisma.goodsReceipt.findUnique({ where: { id }, include: { lines: true } });
  if (!existing) throw new AppError(404, '입고 정보를 찾을 수 없습니다.');
  if (['CONFIRMED'].includes(existing.status)) {
    throw new AppError(400, 'CONFIRMED 상태에서는 수정할 수 없습니다.');
  }

  const { clearanceId, receivedDate, inspectedBy, inspectionNote, remarks, lines, status } = req.body;

  // 라인 교체
  await prisma.goodsReceiptLine.deleteMany({ where: { receiptId: id } });

  const updated = await prisma.goodsReceipt.update({
    where: { id },
    data: {
      clearanceId: clearanceId || null,
      receivedDate: new Date(receivedDate),
      inspectedBy: inspectedBy || null,
      inspectionNote: inspectionNote || null,
      remarks: remarks || null,
      status: status || existing.status,
      lines: {
        create: (lines as any[]).map((l: any) => ({
          itemId: l.itemId,
          qtyExpected: Number(l.qtyExpected),
          qtyReceived: Number(l.qtyReceived),
          qtyDefective: Number(l.qtyDefective) || 0,
          lotNumber: l.lotNumber || null,
          expiryDate: l.expiryDate ? new Date(l.expiryDate) : null,
        })),
      },
    },
    include: { lines: true },
  });
  res.json(updated);
}));

// POST /api/receipts/:id/confirm — 검수 확정 + 재고 반영
router.post('/:id/confirm', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const receipt = await prisma.goodsReceipt.findUnique({
    where: { id },
    include: {
      lines: true,
      purchaseOrder: { include: { details: true } },
    },
  });
  if (!receipt) throw new AppError(404, '입고 정보를 찾을 수 없습니다.');
  if (receipt.status === ReceiptStatus.CONFIRMED) {
    throw new AppError(400, '이미 확정된 입고입니다.');
  }
  if (['REJECTED'].includes(receipt.status)) {
    throw new AppError(400, 'REJECTED 상태에서는 확정할 수 없습니다.');
  }

  // 재고 반영 + qtyOnOrder 감소 (트랜잭션)
  await prisma.$transaction(async (tx) => {
    // 1. 입고 확정
    const netReceived = receipt.lines.reduce((s, l) => s + (l.qtyReceived - l.qtyDefective), 0);
    const allReceived = receipt.lines.every(l => l.qtyReceived >= l.qtyExpected);
    const anyReceived = receipt.lines.some(l => l.qtyReceived > 0);
    const receiptStatus = allReceived ? ReceiptStatus.ACCEPTED : anyReceived ? ReceiptStatus.PARTIAL : ReceiptStatus.REJECTED;

    await tx.goodsReceipt.update({
      where: { id },
      data: {
        status: ReceiptStatus.CONFIRMED,
        confirmedAt: new Date(),
      },
    });

    // 2. 품목별 재고 반영
    for (const line of receipt.lines) {
      const net = line.qtyReceived - line.qtyDefective;
      if (net <= 0) continue;

      await tx.inventory.upsert({
        where: { itemId: line.itemId },
        create: {
          itemId: line.itemId,
          qtyOnHand: net,
          qtyOnOrder: 0,
        },
        update: {
          qtyOnHand: { increment: net },
        },
      });
    }

    // 3. qtyOnOrder 감소 (발주 라인 기준)
    for (const detail of receipt.purchaseOrder.details) {
      const line = receipt.lines.find(l => l.itemId === detail.itemId);
      if (!line) continue;
      const received = line.qtyReceived;
      await tx.inventory.update({
        where: { itemId: detail.itemId },
        data: { qtyOnOrder: { decrement: Math.min(received, detail.qtyOrdered) } },
      });
    }

    // 4. PO 상태 업데이트
    // 해당 PO의 모든 입고 확인
    const allReceipts = await tx.goodsReceipt.findMany({
      where: { poId: receipt.poId, status: ReceiptStatus.CONFIRMED },
      include: { lines: true },
    });
    const totalReceived = new Map<string, number>();
    for (const r of allReceipts) {
      for (const l of r.lines) {
        totalReceived.set(l.itemId, (totalReceived.get(l.itemId) || 0) + l.qtyReceived);
      }
    }
    const allPoLinesReceived = receipt.purchaseOrder.details.every(
      d => (totalReceived.get(d.itemId) || 0) >= d.qtyOrdered
    );

    await tx.purchaseOrder.update({
      where: { id: receipt.poId },
      data: { status: allPoLinesReceived ? 'RECEIVED' : 'PARTIAL' },
    });
  });

  const updated = await prisma.goodsReceipt.findUnique({
    where: { id },
    include: { lines: true },
  });
  res.json(updated);
}));

// DELETE /api/receipts/:id
router.delete('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const existing = await prisma.goodsReceipt.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, '입고 정보를 찾을 수 없습니다.');
  if (existing.status === ReceiptStatus.CONFIRMED) {
    throw new AppError(400, 'CONFIRMED 상태에서는 삭제할 수 없습니다.');
  }

  await prisma.goodsReceipt.delete({ where: { id } });
  res.json({ message: '입고 정보가 삭제되었습니다.' });
}));

// GET /api/receipts/by-po/:poId
router.get('/by-po/:poId', asyncHandler(async (req, res) => {
  const poId = getParam(req, 'poId');
  const receipts = await prisma.goodsReceipt.findMany({
    where: { poId },
    include: { lines: true },
    orderBy: { createdAt: 'desc' },
  });
  res.json(receipts);
}));

export default router;
