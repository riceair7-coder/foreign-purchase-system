import type { PurchaseOrder } from '../types';
import { remittanceProgress } from './remittance';
import { isCleared } from './costEligible';

// 발주 진행 단계 배지: 발주완료→부분송금→송금완료→통관완료(완료). 상태+송금+통관으로 도출.
export const stageBadge = (po: PurchaseOrder): { label: string; cls: string } => {
  const s = po.status;
  if (s === 'DRAFT') return { label: '작성중', cls: 'bg-gray-100 text-gray-600' };
  if (s === 'PENDING') return { label: '승인대기', cls: 'bg-yellow-100 text-yellow-700' };
  if (s === 'APPROVED') return { label: '승인완료', cls: 'bg-yellow-100 text-yellow-700' };
  if (s === 'CLOSED') return { label: '완료', cls: 'bg-green-600 text-white' };
  if (s === 'RECEIVED') return { label: '입고완료', cls: 'bg-green-100 text-green-700' };
  if (s === 'PARTIAL') return { label: '부분입고', cls: 'bg-yellow-100 text-yellow-700' };
  // ORDERED (발주확정): 통관완료 > 송금완료 > 발주완료
  // 대표 발주(clearances)뿐 아니라 묶음 통관에 하위 참여한 경우(clearancePos)도 통관완료로 반영
  if (isCleared(po)) return { label: '통관완료', cls: 'bg-green-100 text-green-700' };
  // 분할 송금(선금 30% → 잔금 70%)은 송금 레코드를 나눠 등록한다.
  // 합계가 송금 대상액에 못 미치면 잔금이 남은 것이므로 '송금완료'로 보지 않는다.
  const { remitted, payable, percent, isFull } = remittanceProgress(po, po.remittances);
  if (remitted > 0) {
    if (payable > 0 && !isFull) {
      // 99% 상한 — 반올림 그대로 두면 '부분송금 100%' 같은 모순된 표기가 나온다.
      // (내림을 쓰면 30% 선입금이 29% 로 보여서 반올림 + 상한 조합)
      const shown = Math.min(99, Math.max(1, Math.round(percent)));
      return { label: `부분송금 ${shown}%`, cls: 'bg-orange-100 text-orange-700' };
    }
    return { label: '송금완료', cls: 'bg-purple-100 text-purple-700' };
  }
  return { label: '발주완료', cls: 'bg-blue-100 text-blue-700' };
};
