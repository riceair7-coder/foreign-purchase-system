// 목록의 품목 요약 표시 (FP-006).
//
// 품목명(한)이 'S' / 'D' / 'Q' 한 글자인 마스터가 다수이고, 트레싱지 12종은 이름이 전부 같아
// 규격(A4_16p, B5_32p …)으로만 구분된다. 이름만 이어붙이면 발주·송금·통관 목록이
// "S, S, S, S, S 외 4건" 이 되어 담당자가 어떤 건인지 식별할 수 없었다.
// 규격이 있으면 '품목명(규격)' 으로 붙여 구분 가능하게 한다.

export type ItemLike = { nameKo?: string; specification?: string | null };
export type DetailLike = { item?: ItemLike };

export function itemLabel(item?: ItemLike): string {
  const name = item?.nameKo?.trim();
  if (!name) return '';
  const spec = item?.specification?.trim();
  return spec ? `${name}(${spec})` : name;
}

export function itemLabels(details?: DetailLike[]): string[] {
  return (details || []).map(d => itemLabel(d.item)).filter(Boolean);
}

// 앞 max 개만 노출하고 나머지는 '외 N건' 으로 접는다.
export function summarizeItems(details?: DetailLike[], max = 5): string {
  return summarizeNames(itemLabels(details), max);
}

export function summarizeNames(names: string[], max = 5): string {
  if (!names.length) return '-';
  return names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} 외 ${names.length - max}건`;
}

// title(툴팁)용 — 전체 목록을 그대로 이어붙인다.
export function itemsTitle(details?: DetailLike[]): string {
  return itemLabels(details).join(', ');
}
