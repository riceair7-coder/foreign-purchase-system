import https from 'https';

// materialerp 품목 등록/연동 점검 API (컨테이너망, 토큰 인증)
// 외자앱에서 직접 만든 품목은 materialerp 에 같은 코드(SKU)로 외자 체크된 품목이 없으면
// 입고 확정 시 재고 반영이 조용히 스킵된다. 점검·수동 등록은 이 모듈을 통해서만 한다.
// 토큰은 환경변수(MATERIALERP_TOKEN)로만 받고 Authorization 헤더로 보낸다 (URL 노출 금지)
export const MATERIALERP_TOKEN = process.env.MATERIALERP_TOKEN || '';
export const materialerpAuthHeader = () => ({ Authorization: `Bearer ${MATERIALERP_TOKEN}` });
const REGISTER_URL = 'https://xampp-web/materialerp/api/foreign_material_register.php?';

export type MaterialerpStatus = 'ok' | 'not_foreign' | 'missing';
export interface MaterialerpCheck {
  code: string;
  status: MaterialerpStatus;
  id?: number;
  name?: string;
  department_id?: number | null;
}

function request(method: 'GET' | 'POST', url: string, body?: any): Promise<{ status: number; data: any }> {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : undefined;
    const req = https.request(new URL(url), {
      method,
      rejectUnauthorized: false,
      timeout: 15000,
      headers: { ...materialerpAuthHeader(), ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}) },
    }, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode || 0, data: JSON.parse(raw) }); }
        catch { reject(new Error('materialerp 응답 해석 실패')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('materialerp 응답 시간 초과')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

export async function checkMaterialerpCodes(codes: string[]): Promise<MaterialerpCheck[]> {
  const uniq = [...new Set(codes.map(c => c.trim()).filter(Boolean))];
  if (!uniq.length) return [];
  const { data } = await request('GET', `${REGISTER_URL}action=check&codes=${encodeURIComponent(uniq.join(','))}`);
  if (!data?.success) throw new Error(data?.error || 'materialerp 품목 점검 실패');
  return data.data;
}

export async function getMaterialerpDepartments(): Promise<Array<{ id: number; name: string }>> {
  const { data } = await request('GET', `${REGISTER_URL}action=departments`);
  if (!data?.success) throw new Error(data?.error || 'materialerp 부서 조회 실패');
  return data.data;
}

export async function registerMaterialerpItem(body: Record<string, any>): Promise<{ status: number; data: any }> {
  return request('POST', REGISTER_URL, body);
}
