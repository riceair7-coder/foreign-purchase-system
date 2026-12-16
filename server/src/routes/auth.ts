import { Router } from 'express';
import bcrypt from 'bcryptjs';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { generateToken, authenticate, authorize } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';

const router = Router();

// POST /api/auth/register — 관리자만 사용자 생성 가능 (공개 가입 차단)
const ROLES = ['ADMIN', 'MANAGER', 'USER'];
router.post('/register', authenticate, authorize('ADMIN'), asyncHandler(async (req, res) => {
  const { email, name, password, role = 'USER' } = req.body;
  if (!email || !password || String(password).length < 8) {
    throw new AppError(400, '이메일과 8자 이상 비밀번호가 필요합니다.');
  }
  if (!ROLES.includes(role)) throw new AppError(400, '잘못된 역할입니다.');

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new AppError(409, '이미 등록된 이메일입니다.');

  const hashed = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: { email, name, password: hashed, role },
    select: { id: true, email: true, name: true, role: true },
  });

  const token = generateToken({ userId: user.id, email: user.email, role: user.role });
  res.status(201).json({ user, token });
}));

// POST /api/auth/login
router.post('/login', asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.isActive) throw new AppError(401, '이메일 또는 비밀번호가 올바르지 않습니다.');

  const valid = await bcrypt.compare(password, user.password);
  if (!valid) throw new AppError(401, '이메일 또는 비밀번호가 올바르지 않습니다.');

  const token = generateToken({ userId: user.id, email: user.email, role: user.role });
  res.json({
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
    token,
  });
}));

export default router;
