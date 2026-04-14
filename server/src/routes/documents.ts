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

  const doc = await prisma.document.create({
    data: {
      docType: docType as DocumentType,
      fileName: file.originalname,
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

// GET /api/documents/:id/download
router.get('/:id/download', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc) throw new AppError(404, '파일을 찾을 수 없습니다.');

  const absPath = path.resolve(doc.filePath);
  if (!fs.existsSync(absPath)) throw new AppError(404, '파일이 존재하지 않습니다.');

  res.download(absPath, doc.fileName);
}));

// DELETE /api/documents/:id
router.delete('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc) throw new AppError(404, '파일을 찾을 수 없습니다.');

  // 물리 파일 삭제
  const absPath = path.resolve(doc.filePath);
  if (fs.existsSync(absPath)) fs.unlinkSync(absPath);

  await prisma.document.delete({ where: { id } });
  res.json({ message: '파일이 삭제되었습니다.' });
}));

// GET /api/orders/:poId/documents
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
