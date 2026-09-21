import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';
import { searchTerm } from '../utils/like';
import { ReceiptStatus } from '@prisma/client';
import { calculateAndUpsert } from './costSummaries';

import https from 'https';

const MATERIALERP_RECEIPT_URL = 'https://xampp-web/materialerp/api/foreign_receipt.php?token=fp-materialerp-token-2026';
const MATERIALERP_WAREHOUSES_URL = 'https://xampp-web/materialerp/api/foreign_warehouses.php?token=fp-materialerp-token-2026';

function httpsGet(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    https.get(url, { rejectUnauthorized: false }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve(data));
    }).on('error', reject);
  });
}

function httpsPostJson(url: string, body: any): Promise<string> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = https.request(new URL(url), {
      method: 'POST',
      rejectUnauthorized: false,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve(data));
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

const router = Router();
router.use(authenticate);

// 검수 결과 검증 (FP-007).
// 등록된 입고 4건이 전부 예정=실제, 불량 0 이라 검수가 실제로 이뤄지는지 확인이 안 됐다.
// 실제수량이 예정과 다르거나 불량이 있으면 사유(inspectionNote)를 반드시 남기게 한다.
function assertInspection(lines: any[], inspectionNote?: string) {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new AppError(400, '입고 라인이 1개 이상 있어야 합니다.');
  }

  const diffs: string[] = [];
  for (const l of lines) {
    const expected = Number(l.qtyExpected);
    const received = Number(l.qtyReceived);
    const defective = Number(l.qtyDefective) || 0;

    if (l.qtyReceived == null || l.qtyReceived === '' || !Number.isFinite(received)) {
      throw new AppError(400, '실제 입고수량을 입력하세요. (검수 결과를 직접 확인해 입력해야 합니다)');
    }
    if (received < 0 || defective < 0) throw new AppError(400, '수량은 0 이상이어야 합니다.');
    if (defective > received) throw new AppError(400, '불량수량이 실제 입고수량보다 클 수 없습니다.');

    if (received !== expected) diffs.push(`예정 ${expected} → 실제 ${received}`);
    else if (defective > 0) diffs.push(`불량 ${defective}`);
  }

  if (diffs.length > 0 && !String(inspectionNote ?? '').trim()) {
    throw new AppError(400, `예정수량과 실제수량이 다르거나 불량이 있습니다(${diffs.join(', ')}). 검수 사유를 입력하세요.`);
  }
}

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

// GET /api/receipts — 검색(입고번호/발주번호/업체명), 입고일 기간 필터(FP-014)
router.get('/', asyncHandler(async (req, res) => {
  const search = searchTerm(req.query.search);
  const from = req.query.from ? new Date(String(req.query.from)) : null;
  const to = req.query.to ? new Date(String(req.query.to)) : null;

  const where: any = {};
  if (search) {
    where.OR = [
      { receiptNo: { contains: search, mode: 'insensitive' } },
      { purchaseOrder: { poNumber: { contains: search, mode: 'insensitive' } } },
      { purchaseOrder: { supplier: { companyName: { contains: search, mode: 'insensitive' } } } },
    ];
  }
  if (from || to) {
    where.receivedDate = {};
    if (from && !Number.isNaN(from.getTime())) where.receivedDate.gte = from;
    if (to && !Number.isNaN(to.getTime())) {
      const end = new Date(to);
      end.setDate(end.getDate() + 1);
      where.receivedDate.lt = end;
    }
  }

  const receipts = await prisma.goodsReceipt.findMany({
    where,
    include: {
      purchaseOrder: {
        select: { poNumber: true, supplier: { select: { companyName: true } }, details: { select: { itemId: true, item: { select: { nameKo: true, specification: true } } } } },
      },
      lines: true,
    },
    orderBy: { receivedDate: 'desc' },
  });
  res.json(receipts);
}));

// GET /api/receipts/warehouses — materialerp 창고 목록 (입고 창고 선택용)
router.get('/warehouses', asyncHandler(async (_req, res) => {
  try {
    const raw = await httpsGet(MATERIALERP_WAREHOUSES_URL);
    const data = JSON.parse(raw);
    res.json(data.success ? data.data : []);
  } catch (e) {
    throw new AppError(502, 'materialerp 창고 조회 실패: ' + (e as Error).message);
  }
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
          details: { include: { item: { select: { nameKo: true, sku: true, unit: true, specification: true } } } },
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
  const { poId, clearanceId, receivedDate, inspectedBy, inspectionNote, remarks, lines, materialerpWarehouseId } = req.body;

  const po = await prisma.purchaseOrder.findUnique({
    where: { id: poId },
    include: { details: true },
  });
  if (!po) throw new AppError(404, '발주서를 찾을 수 없습니다.');
  if (!['ORDERED', 'PARTIAL', 'RECEIVED'].includes(po.status)) {
    throw new AppError(400, '발주 확정(ORDERED) 이후에만 입고를 등록할 수 있습니다.');
  }

  if (materialerpWarehouseId == null || materialerpWarehouseId === '') {
    throw new AppError(400, '입고 창고를 선택해야 합니다.');
  }

  assertInspection(lines, inspectionNote);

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
      materialerpWarehouseId: materialerpWarehouseId != null ? Number(materialerpWarehouseId) : null,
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

  const { clearanceId, receivedDate, inspectedBy, inspectionNote, remarks, lines, status, materialerpWarehouseId } = req.body;

  if (materialerpWarehouseId == null || materialerpWarehouseId === '') {
    throw new AppError(400, '입고 창고를 선택해야 합니다.');
  }

  assertInspection(lines, inspectionNote);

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
      materialerpWarehouseId: materialerpWarehouseId != null ? Number(materialerpWarehouseId) : null,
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
      purchaseOrder: { include: { details: true, supplier: { select: { companyName: true } } } },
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

  // 입고 확정 후 해당 발주 원가 자동 재계산 (calculatedAt 갱신 → "입고로 갱신된 원가" 리스트에 반영).
  // 실패해도 입고확정 자체는 유지한다.
  try {
    await calculateAndUpsert(receipt.poId);
  } catch (e) {
    // 원가 계산 실패는 입고확정에 영향 주지 않음 (통관/송금 미완 등으로 계산 불가할 수 있음)
  }

  // materialerp 재고 반영 (외자 품목만 — is_foreign 가드는 materialerp 측). 실패해도 입고확정은 유지.
  let materialerpSync: any = null;
  if (receipt.materialerpWarehouseId) {
    try {
      const itemIds = [...new Set(receipt.lines.map(l => l.itemId))];
      const items = await prisma.item.findMany({ where: { id: { in: itemIds } }, select: { id: true, sku: true } });
      const skuMap = new Map(items.map(i => [i.id, i.sku]));
      const pushItems = receipt.lines
        .map(l => ({ code: skuMap.get(l.itemId) || '', qty: l.qtyReceived - l.qtyDefective }))
        .filter(x => x.code && x.qty > 0);
      if (pushItems.length) {
        const raw = await httpsPostJson(MATERIALERP_RECEIPT_URL, {
          warehouseId: receipt.materialerpWarehouseId,
          receiptNo: receipt.receiptNo,
          supplierName: receipt.purchaseOrder?.supplier?.companyName || '',
          inspectedBy: receipt.inspectedBy || '',  // materialerp 비고에 '검수자: XXX' 로 표기
          items: pushItems,
        });
        materialerpSync = JSON.parse(raw);
      }
    } catch (e) {
      materialerpSync = { success: false, error: (e as Error).message };
    }
  }

  res.json({ ...updated, materialerpSync });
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
