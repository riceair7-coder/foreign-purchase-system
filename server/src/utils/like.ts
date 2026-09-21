// LIKE 와일드카드 이스케이프 (FP-002).
//
// Prisma 의 contains/startsWith/endsWith 는 값을 바인딩 파라미터로 넘기기만 할 뿐
// LIKE 와일드카드를 이스케이프하지 않는다. 그래서 검색어 "S_" 가 LIKE '%S_%' 로 조립돼
// _ 가 "임의의 한 글자"로 해석됐고, softglue·ap_parts_rub 같은 무관한 품목이 딸려왔다.
// 이 시스템 SKU 는 S_G4R / ap_pad25 / tr1010_16 처럼 대부분 _ 를 포함하므로 SKU 검색이 사실상 오작동했다.
//
// Postgres 의 LIKE/ILIKE 는 ESCAPE 절이 없으면 백슬래시를 기본 이스케이프 문자로 쓴다.
// 따라서 값 쪽에서 \ % _ 를 백슬래시로 막아주면 Prisma 쿼리를 그대로 두고도 리터럴 매칭이 된다.
export function likeEscape(s: string): string {
  return s.replace(/[\\%_]/g, (m) => '\\' + m);
}

// 검색어 정규화: 앞뒤 공백 제거 후 이스케이프. 빈 문자열이면 undefined 를 돌려
// 호출부에서 "검색 조건 없음"으로 처리하게 한다.
export function searchTerm(raw: unknown): string | undefined {
  if (raw == null) return undefined;
  const s = String(raw).trim();
  if (!s) return undefined;
  return likeEscape(s);
}
