import { Router } from 'express';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';
import { searchTerm } from '../utils/like';
import { RemittanceType, RemittanceStatus } from '@prisma/client';
import { calculateAndUpsert } from './costSummaries';

const router = Router();
router.use(authenticate);

// 송금 변경 후 원가 재계산. 실패해도 송금 처리 자체는 유지한다.
async function recalcCost(poId: string) {
  try {
    await calculateAndUpsert(poId);
  } catch (e) {
    console.error('[remittances] 원가 재계산 실패', poId, e);
  }
}

// RM-YYYYMMDD-NNN 채번.
// 날짜부는 '송금일(remittedAt)' 기준이다. 예전엔 등록일(now)로 채번해서 RM-20260714-001 의
// 실제 송금일이 2026-06-05(-39일)인 식으로 번호와 시계열이 어긋났다(FP-008).
async function generateRemittanceNo(remittedAt: Date): Promise<string> {
  const d = Number.isNaN(remittedAt.getTime()) ? new Date() : remittedAt;
  const datePart = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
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

// GET /api/remittances — 검색(송금번호/발주번호/업체명), 송금일 기간 필터 지원(FP-014)
router.get('/', asyncHandler(async (req, res) => {
  const search = searchTerm(req.query.search);
  const from = req.query.from ? new Date(String(req.query.from)) : null;
  const to = req.query.to ? new Date(String(req.query.to)) : null;

  const where: any = {};
  if (search) {
    where.OR = [
      { remittanceNo: { contains: search, mode: 'insensitive' } },
      { bankRef: { contains: search, mode: 'insensitive' } },
      { purchaseOrder: { poNumber: { contains: search, mode: 'insensitive' } } },
      { purchaseOrder: { supplier: { companyName: { contains: search, mode: 'insensitive' } } } },
    ];
  }
  if (from || to) {
    where.remittedAt = {};
    if (from && !Number.isNaN(from.getTime())) where.remittedAt.gte = from;
    // to 는 그 날짜까지 포함해야 하므로 다음날 00:00 미만으로 잡는다
    if (to && !Number.isNaN(to.getTime())) {
      const end = new Date(to);
      end.setDate(end.getDate() + 1);
      where.remittedAt.lt = end;
    }
  }

  const remittances = await prisma.remittance.findMany({
    where,
    include: {
      purchaseOrder: {
        select: {
          poNumber: true,
          supplier: { select: { companyName: true } },
          // 규격을 함께 내려 목록 요약을 '품목명(규격)' 으로 구분 가능하게 한다(FP-006)
          details: { select: { item: { select: { nameKo: true, specification: true } } } },
        },
      },
    },
    orderBy: { remittedAt: 'desc' },
  });
  res.json(remittances);
}));

// GET /api/remittances/by-po/:poId
// 주의: '/:id' 보다 먼저 선언해야 한다(Express는 위에서부터 매칭).
router.get('/by-po/:poId', asyncHandler(async (req, res) => {
  const poId = getParam(req, 'poId');
  const remittances = await prisma.remittance.findMany({
    where: { poId },
    orderBy: { remittedAt: 'asc' },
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
    remittanceFee,
    cableFee,
    overseasFee,
    otherFee,
  } = req.body;

  // 발주서 존재만 확인(선급금 등 발주확정 전 송금도 허용)
  const po = await prisma.purchaseOrder.findUnique({ where: { id: poId } });
  if (!po) throw new AppError(404, '발주서를 찾을 수 없습니다.');

  const krwAmount = Math.round(Number(amount) * Number(exchangeRate));
  const remittedDate = new Date(remittedAt);
  const remittanceNo = await generateRemittanceNo(remittedDate);

  const remittance = await prisma.remittance.create({
    data: {
      remittanceNo,
      poId,
      type: type as RemittanceType,
      currency,
      amount,
      exchangeRate,
      krwAmount,
      remittanceFee: Math.round(Number(remittanceFee) || 0),
      cableFee: Math.round(Number(cableFee) || 0),
      overseasFee: Math.round(Number(overseasFee) || 0),
      otherFee: Math.round(Number(otherFee) || 0),
      bankName: bankName || null,
      bankRef: bankRef || null,
      remittedAt: remittedDate,
      remarks: remarks || null,
      createdBy: req.user!.userId,
    },
  });

  await recalcCost(poId);
  res.status(201).json(remittance);
}));

// PUT /api/remittances/:id
router.put('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const existing = await prisma.remittance.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, '송금 정보를 찾을 수 없습니다.');
  // 상태와 무관하게 수정 허용(완료/확인 건도 정정 가능) — 사용자 요청

  const { type, currency, amount, exchangeRate, bankName, bankRef, remittedAt, remarks, remittanceFee, cableFee, overseasFee, otherFee } = req.body;
  const krwAmount = Math.round(Number(amount) * Number(exchangeRate));

  const updated = await prisma.remittance.update({
    where: { id },
    data: {
      type: type as RemittanceType,
      currency,
      amount,
      exchangeRate,
      krwAmount,
      remittanceFee: Math.round(Number(remittanceFee) || 0),
      cableFee: Math.round(Number(cableFee) || 0),
      overseasFee: Math.round(Number(overseasFee) || 0),
      otherFee: Math.round(Number(otherFee) || 0),
      bankName: bankName || null,
      bankRef: bankRef || null,
      remittedAt: new Date(remittedAt),
      remarks: remarks || null,
    },
  });
  await recalcCost(existing.poId);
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
  // PENDING 은 원가에서 제외되므로, COMPLETED 전환 시점에 실효환율이 바뀐다.
  await recalcCost(remittance.poId);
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
  await recalcCost(remittance.poId);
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
  await recalcCost(remittance.poId);
  res.json({ message: '송금 정보가 삭제되었습니다.' });
}));

export default router;
