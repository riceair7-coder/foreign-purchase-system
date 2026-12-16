import { Router } from 'express';
import https from 'https';
import prisma from '../utils/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate } from '../middleware/auth';
import { AppError } from '../middleware/errorHandler';
import { getParam } from '../utils/params';
import { searchTerm } from '../utils/like';
import { checkMaterialerpCodes, getMaterialerpDepartments, registerMaterialerpItem, materialerpAuthHeader } from '../utils/materialerp';

function httpsGet(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    https.get(url, { rejectUnauthorized: false, headers: materialerpAuthHeader() }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve(data));
    }).on('error', reject);
  });
}

const router = Router();
router.use(authenticate);

// GET /api/items/categories — 사용 중인 카테고리 목록
// 품목이 없어도 항상 선택 가능한 기본 카테고리
const BASE_CATEGORIES = ['포장'];

router.get('/categories', asyncHandler(async (req, res) => {
  const rows = await prisma.item.findMany({
    where: { isActive: true },
    select: { category: true },
    distinct: ['category'],
    orderBy: { category: 'asc' },
  });
  const set = new Set<string>([...rows.map(r => r.category), ...BASE_CATEGORIES]);
  res.json([...set].sort((a, b) => a.localeCompare(b, 'ko')));
}));

// GET /api/items — 목록 (검색, 필터, 페이지네이션)
router.get('/', asyncHandler(async (req, res) => {
  const search = searchTerm(req.query.search);
  const category = req.query.category ? String(req.query.category) : undefined;
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 20;
  const skip = (page - 1) * limit;

  const where: any = { isActive: true };
  if (search) {
    where.OR = [
      { nameKo: { contains: search, mode: 'insensitive' } },
      { nameEn: { contains: search, mode: 'insensitive' } },
      { sku: { contains: search, mode: 'insensitive' } },
    ];
  }
  if (category) where.category = category;
  if (req.query.isActive !== undefined) where.isActive = req.query.isActive === 'true';

  const [items, total] = await Promise.all([
    prisma.item.findMany({
      where, skip, take: limit,
      orderBy: { createdAt: 'desc' },
      include: { inventory: true },
    }),
    prisma.item.count({ where }),
  ]);

  res.json({ items, total, page, limit });
}));

// GET /api/items/materialerp-departments — materialerp 등록 시 사용부서 선택용
router.get('/materialerp-departments', asyncHandler(async (_req, res) => {
  try {
    res.json(await getMaterialerpDepartments());
  } catch (e) {
    throw new AppError(502, 'materialerp 부서 조회 실패: ' + (e as Error).message);
  }
}));

// GET /api/items/materialerp-status?skus=a,b — SKU별 materialerp 연동 상태(ok/not_foreign/missing)
router.get('/materialerp-status', asyncHandler(async (req, res) => {
  const skus = String(req.query.skus || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 200);
  try {
    res.json(await checkMaterialerpCodes(skus));
  } catch (e) {
    throw new AppError(502, 'materialerp 연동 점검 실패: ' + (e as Error).message);
  }
}));

// GET /api/items/:id — 상세
router.get('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const item = await prisma.item.findUnique({
    where: { id },
    include: { inventory: true, suppliers: { include: { supplier: true } } },
  });
  if (!item) throw new AppError(404, '품목을 찾을 수 없습니다.');
  res.json(item);
}));

const ALLOWED_CURRENCY = ['KRW', 'USD', 'CNY', 'JPY', 'EUR'];
const parsePrice = (v: any) => (v != null && v !== '' ? Number(v) : null);
const parseCurrency = (v: any) => (v && ALLOWED_CURRENCY.includes(v) ? v : null);

// 품목명이 'S' / 'D' / 'Q' 한 글자로 등록된 마스터가 다수 있어, 발주·송금·통관 목록이
// "S, S, S 외 4건" 으로 표시돼 어떤 건인지 식별이 불가능했다(FP-006).
// 신규 등록·수정 시점부터 최소 길이를 강제해 같은 데이터가 더 늘지 않게 막는다.
const MIN_NAME_LEN = 2;
function assertItemName(nameKo: any) {
  const s = String(nameKo ?? '').trim();
  if (s.length < MIN_NAME_LEN) {
    throw new AppError(400, `품목명(한)은 ${MIN_NAME_LEN}자 이상이어야 합니다. 식별 가능한 이름을 입력하세요.`);
  }
  return s;
}

// POST /api/items — 등록
router.post('/', asyncHandler(async (req, res) => {
  const { sku, nameKo, nameEn, category, specification, unit, leadTimeDays, moq, hsCode, originCountry, remarks, unitPrice, currency } = req.body;

  const item = await prisma.item.create({
    data: { sku, nameKo: assertItemName(nameKo), nameEn, category: (category ?? "").trim() || "ETC", specification, unit, leadTimeDays, moq, hsCode, originCountry, remarks, unitPrice: parsePrice(unitPrice), currency: parseCurrency(currency) },
  });

  // 재고 레코드 자동 생성
  await prisma.inventory.create({ data: { itemId: item.id } });

  res.status(201).json(item);
}));

// PUT /api/items/:id — 수정
router.put('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const { sku, nameKo, nameEn, category, specification, unit, leadTimeDays, moq, hsCode, originCountry, remarks, unitPrice, currency } = req.body;

  // 품목명 길이 가드(FP-006) 면제 규칙: 기존 이름을 그대로 다시 보낸 경우는 통과시킨다.
  // 가드의 목적은 "식별 불가한 새 이름을 만들지 않는다"인데, 수정 시에도 무조건 걸면
  // 레거시 1글자 마스터('S'/'D'/'Q' 32건)는 SKU·규격 등 다른 항목조차 영영 못 고친다.
  // 이름을 실제로 바꾸려는 경우에는 종전대로 2자 이상을 강제한다.
  const existing = await prisma.item.findUnique({ where: { id }, select: { nameKo: true } });
  if (!existing) throw new AppError(404, '품목을 찾을 수 없습니다.');
  const nextName = String(nameKo ?? '').trim();
  const finalName = nextName === existing.nameKo ? existing.nameKo : assertItemName(nameKo);

  const item = await prisma.item.update({
    where: { id },
    data: { sku, nameKo: finalName, nameEn, category: (category ?? "").trim() || "ETC", specification, unit, leadTimeDays, moq, hsCode, originCountry, remarks, unitPrice: parsePrice(unitPrice), currency: parseCurrency(currency) },
  });
  res.json(item);
}));


// DELETE /api/items/bulk — 일괄 비활성화
router.delete('/bulk', asyncHandler(async (req, res) => {
  const { ids } = req.body as { ids: string[] };
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new AppError(400, '삭제할 품목 ID가 없습니다.');
  }
  const result = await prisma.item.updateMany({
    where: { id: { in: ids } },
    data: { isActive: false },
  });
  res.json({ deleted: result.count });
}));

// DELETE /api/items/:id — 비활성화 (soft delete)
router.delete('/:id', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  await prisma.item.update({ where: { id }, data: { isActive: false } });
  res.json({ message: '품목이 비활성화되었습니다.' });
}));

// GET /api/items/:id/suppliers — 품목별 공급업체 목록
router.get('/:id/suppliers', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const itemSuppliers = await prisma.itemSupplier.findMany({
    where: { itemId: id },
    include: { supplier: true },
    orderBy: { isPreferred: 'desc' },
  });
  res.json(itemSuppliers);
}));

// POST /api/items/:id/suppliers — 공급업체 매핑 추가
router.post('/:id/suppliers', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const { supplierId, unitPrice, priceCurrency, moqOverride, leadTimeOverride, isPreferred } = req.body;

  const mapping = await prisma.itemSupplier.create({
    data: { itemId: id, supplierId, unitPrice, priceCurrency, moqOverride, leadTimeOverride, isPreferred },
    include: { supplier: true },
  });
  res.status(201).json(mapping);
}));


// POST /api/items/:id/register-materialerp — 외자앱 품목을 materialerp 품목(외자 체크)으로 수동 등록
// 코드는 항상 이 품목의 SKU 를 쓴다(입고 반영 매칭 키). 사용부서·단위 등은 사용자가 모달에서 확인한 값.
router.post('/:id/register-materialerp', asyncHandler(async (req, res) => {
  const id = getParam(req, 'id');
  const item = await prisma.item.findUnique({
    where: { id },
    include: { suppliers: { include: { supplier: { select: { companyName: true } } }, orderBy: { isPreferred: 'desc' } } },
  });
  if (!item) throw new AppError(404, '품목을 찾을 수 없습니다.');

  const { name, specification, category, unit, unitPrice, currency, departmentId, unitsPerBox, markForeign } = req.body;
  let result;
  try {
    result = await registerMaterialerpItem({
      code: item.sku,
      name: name || item.nameKo,
      specification: specification ?? item.specification ?? '',
      category: category ?? item.category,
      unit: unit || item.unit,
      unit_price: unitPrice ?? item.unitPrice,
      currency: currency || item.currency || 'KRW',
      department_id: Number(departmentId) || 0,
      units_per_box: unitsPerBox,
      supplier_name: item.suppliers[0]?.supplier?.companyName || '',
      mark_foreign: !!markForeign,
    });
  } catch (e) {
    throw new AppError(502, 'materialerp 연결 실패: ' + (e as Error).message);
  }
  if (!result.data?.success) {
    // 409(외자 미체크 기존 품목)는 상태를 그대로 넘겨 화면에서 '외자 체크로 전환' 확인을 받게 한다
    return res.status(result.status === 409 ? 409 : 400).json({
      error: result.data?.error || 'materialerp 등록 실패',
      status: result.data?.status,
      name: result.data?.name,
    });
  }
  res.json(result.data);
}));

// POST /api/items/sync-inventory — materialerp 현재고 동기화
router.post('/sync-inventory', asyncHandler(async (_req, res) => {
  const url = 'https://xampp-web/materialerp/api/foreign_materials.php';
  let materials: Array<{ code: string; current_stock: number }> = [];

  try {
    const raw = await httpsGet(url);
    const data = JSON.parse(raw) as { success: boolean; data: typeof materials };
    if (!data.success) throw new Error('materialerp API 응답 오류');
    materials = data.data;
  } catch (e: any) {
    throw new AppError(502, 'materialerp 연결 실패: ' + (e as Error).message);
  }

  let updated = 0, skipped = 0;
  for (const mat of materials) {
    const item = await prisma.item.findUnique({ where: { sku: mat.code } });
    if (!item || !item.isActive) { skipped++; continue; }

    await prisma.inventory.upsert({
      where: { itemId: item.id },
      create: { itemId: item.id, qtyOnHand: Number(mat.current_stock) },
      update: { qtyOnHand: Number(mat.current_stock), lastCountedAt: new Date() },
    });
    updated++;
  }

  res.json({ updated, skipped, total: materials.length });
}));

// POST /api/items/import-from-materialerp — materialerp 외자 품목 가져오기
router.post('/import-from-materialerp', asyncHandler(async (req, res) => {
  const items = req.body.items as Array<{
    code: string; name: string; category: string; unit: string;
    specification?: string; moq?: number; current_stock?: number;
    unit_price?: number | string; currency?: string;
  }>;

  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError(400, '가져올 품목 목록이 비어있습니다.');
  }

  const results = { created: 0, reactivated: 0, priceUpdated: 0, skipped: 0, errors: [] as string[] };
  const ALLOWED_CURRENCY = ['KRW', 'USD', 'CNY', 'JPY', 'EUR'];

  for (const item of items) {
    try {
      const unitPrice = item.unit_price != null && Number(item.unit_price) > 0 ? Number(item.unit_price) : null;
      const currency = item.currency && ALLOWED_CURRENCY.includes(item.currency) ? item.currency : null;
      const itemData = {
        nameKo: item.name,
        category: item.category || 'ETC',
        unit: item.unit || 'EA',
        specification: item.specification || null,
        moq: item.moq && Number(item.moq) > 0 ? Number(item.moq) : 1,
        unitPrice,
        currency,
        isActive: true,
      };

      const existing = await prisma.item.findUnique({ where: { sku: item.code } });

      if (existing) {
        if (existing.isActive) {
          // 이미 활성 품목이면 단가/통화만 최신값으로 갱신(재가져오기로 가격 동기화)
          await prisma.item.update({ where: { id: existing.id }, data: { unitPrice, currency } });
          results.priceUpdated++;
          continue;
        }
        // 비활성 상태면 재활성화 + 데이터 갱신
        await prisma.item.update({ where: { id: existing.id }, data: itemData });
        await prisma.inventory.upsert({
          where: { itemId: existing.id },
          create: { itemId: existing.id, qtyOnHand: item.current_stock ? Number(item.current_stock) : 0 },
          update: { qtyOnHand: item.current_stock ? Number(item.current_stock) : 0 },
        });
        results.reactivated++;
        continue;
      }

      const newItem = await prisma.item.create({ data: { sku: item.code, ...itemData } });
      await prisma.inventory.create({
        data: {
          itemId: newItem.id,
          qtyOnHand: item.current_stock ? Number(item.current_stock) : 0,
        },
      });
      results.created++;
    } catch (e: any) {
      results.errors.push(`${item.code}: ${e.message}`);
    }
  }

  res.json(results);
}));

export default router;
