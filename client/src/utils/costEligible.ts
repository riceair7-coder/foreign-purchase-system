// 재무/원가는 '통관 끝나고 입고까지 완료된' 확정 건만 반영한다.
// ⚠ server/src/routes/costSummaries.ts 의 costEligibility() 와 반드시 같은 기준을 유지할 것.
// (화면 필터와 서버 산출 기준이 어긋나면 '계산 버튼은 있는데 눌러도 안 나오는' 상태가 된다)

const CLEARED_STATUSES = ['CLEARED', 'RELEASED'];
const RECEIVED_STATUSES = ['RECEIVED', 'CLOSED'];

type PoLike = {
  status?: string;
  clearances?: { status: string }[];
  clearancePos?: { clearance: { status: string } }[];
};

// 대표 발주로 걸린 통관과 묶음 통관 둘 다 인정.
export const isCleared = (po: PoLike): boolean =>
  (po.clearances || []).some(c => CLEARED_STATUSES.includes(c.status)) ||
  (po.clearancePos || []).some(cp => CLEARED_STATUSES.includes(cp.clearance.status));

export const costEligibility = (po: PoLike): { eligible: boolean; reason: string | null } => {
  if (!isCleared(po)) return { eligible: false, reason: '통관완료 전' };
  if (!RECEIVED_STATUSES.includes(po.status || '')) return { eligible: false, reason: '입고완료 전' };
  return { eligible: true, reason: null };
};
