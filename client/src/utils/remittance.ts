// 발주/송금 화면이 각자 자체 타입을 쓰고 있어 구조적으로만 맞춘다.
type RemittanceLike = { status: string; amount: number | string };
type PayableLike = { totalAmount?: number | string | null; invoiceAmount?: number | string | null };

// 외화 금액은 소수 2자리(Decimal(14,2))라 비교 시 이 정도 오차는 같은 값으로 본다.
export const FX_EPSILON = 0.01;

// 전액 송금으로 볼 허용오차. 중계은행 차감·단수 절사로 발주액과 몇 센트씩 어긋나는 게 흔해서
// (예: 발주 3843.65 / 실송금 3843.53) 고정 0.01 로는 미납으로 오판한다. 0.5% 와 큰 쪽을 쓴다.
export const fullTolerance = (payable: number) => Math.max(FX_EPSILON, payable * 0.005);

// 원가에 반영되는 송금만 집계한다 — server/src/routes/costSummaries.ts 의 calculateAndUpsert 와 동일 기준(PENDING 제외).
export const isRemitted = (status: string) => status === 'COMPLETED' || status === 'CONFIRMED';

export const sumRemitted = (rows: RemittanceLike[] = []): number =>
  rows.filter(r => isRemitted(r.status)).reduce((s, r) => s + Number(r.amount || 0), 0);

// 송금해야 할 금액: 인보이스 금액이 확정됐으면 그 값, 아니면 발주 총액.
export const payableAmount = (po?: PayableLike | null): number => {
  if (!po) return 0;
  const invoice = Number(po.invoiceAmount ?? 0);
  return invoice > 0 ? invoice : Number(po.totalAmount ?? 0);
};

export type RemittanceProgress = {
  payable: number;
  remitted: number;
  remaining: number;
  percent: number;
  isFull: boolean;
  isOver: boolean;
};

// 분할 송금(선금/잔금) 진행률. payable 을 모르면 percent/isFull 판단 불가라 payable=0 으로 반환한다.
export const remittanceProgress = (po: PayableLike | null | undefined, rows: RemittanceLike[] = []): RemittanceProgress => {
  const payable = payableAmount(po);
  const remitted = sumRemitted(rows);
  const remaining = payable > 0 ? Math.max(payable - remitted, 0) : 0;
  const tol = fullTolerance(payable);
  return {
    payable,
    remitted,
    remaining,
    percent: payable > 0 ? (remitted / payable) * 100 : 0,
    isFull: payable > 0 && remitted >= payable - tol,
    isOver: payable > 0 && remitted > payable + tol,
  };
};
