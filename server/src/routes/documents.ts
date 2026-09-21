import { Router } from 'express';
import path from 'path';
import fs from 'fs';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { upload } from '../middleware/upload';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';
import { DocumentType } from '@prisma/client';

const router = Router();
router.use(authenticate);

// POST /api/documents/upload
router.post('/upload', upload.single('file'), asyncHandler(async (req, res) => {
  const file = req.file;
  if (!file) throw new AppError(400, '파일이 필요합니다.');

  const { docType, description, remittanceId, clearanceId, receiptId, poId } = req.body;

  // multer(busboy)는 multipart 파일명을 latin1로 디코드 → 한글 깨짐. UTF-8로 복원.
  const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');

  const doc = await prisma.document.create({
    data: {
      docType: docType as DocumentType,
      fileName,
      filePath: file.path,
      fileSize: file.size,
      mimeType: file.mimetype,
      description,
      remittanceId: remittanceId || null,
      clearanceId: clearanceId || null,
      receiptId: receiptId || null,
      poId: poId || null,
      uploadedBy: req.user!.userId,
    },
  });

  res.status(201).json(doc);
}));

// GET /api/documents/:id/download — 파일 다운로드 (attachment)
router.get('/:id/download', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc) throw new AppError(404, '파일을 찾을 수 없습니다.');

  const absPath = path.resolve(doc.filePath);
  if (!fs.existsSync(absPath)) throw new AppError(404, '파일이 존재하지 않습니다.');

  res.download(absPath, doc.fileName);
}));

// GET /api/documents/:id/view — 파일 인라인 뷰 (PDF·이미지 브라우저 열기)
router.get('/:id/view', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc) throw new AppError(404, '파일을 찾을 수 없습니다.');

  const absPath = path.resolve(doc.filePath);
  if (!fs.existsSync(absPath)) throw new AppError(404, '파일이 존재하지 않습니다.');

  const encoded = encodeURIComponent(doc.fileName);
  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encoded}`);
  res.setHeader('Content-Length', doc.fileSize);
  fs.createReadStream(absPath).pipe(res);
}));

// DELETE /api/documents/:id
router.delete('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc) throw new AppError(404, '파일을 찾을 수 없습니다.');

  const absPath = path.resolve(doc.filePath);
  if (fs.existsSync(absPath)) fs.unlinkSync(absPath);

  await prisma.document.delete({ where: { id } });
  res.json({ message: '파일이 삭제되었습니다.' });
}));

// GET /api/documents/by-po/:poId
router.get('/by-po/:poId', asyncHandler(async (req, res) => {
  const poId = getParam(req, 'poId');
  const docs = await prisma.document.findMany({
    where: { poId },
    orderBy: { createdAt: 'desc' },
  });
  res.json(docs);
}));

// GET /api/documents/by-remittance/:id
router.get('/by-remittance/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const docs = await prisma.document.findMany({
    where: { remittanceId: id },
    orderBy: { createdAt: 'desc' },
  });
  res.json(docs);
}));

// GET /api/documents/by-clearance/:id
router.get('/by-clearance/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const docs = await prisma.document.findMany({
    where: { clearanceId: id },
    orderBy: { createdAt: 'desc' },
  });
  res.json(docs);
}));

// GET /api/documents/by-receipt/:id
router.get('/by-receipt/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const docs = await prisma.document.findMany({
    where: { receiptId: id },
    orderBy: { createdAt: 'desc' },
  });
  res.json(docs);
}));

export default router;
