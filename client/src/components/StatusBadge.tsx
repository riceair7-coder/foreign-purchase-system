import type { PoStatus } from '../types';

const statusConfig: Record<PoStatus, { label: string; color: string }> = {
  DRAFT: { label: '초안', color: 'bg-gray-100 text-gray-700' },
  PENDING: { label: '승인대기', color: 'bg-yellow-100 text-yellow-700' },
  APPROVED: { label: '승인완료', color: 'bg-blue-100 text-blue-700' },
  ORDERED: { label: '발주완료', color: 'bg-purple-100 text-purple-700' },
  PARTIAL: { label: '부분입고', color: 'bg-orange-100 text-orange-700' },
  RECEIVED: { label: '입고완료', color: 'bg-green-100 text-green-700' },
  CLOSED: { label: '마감', color: 'bg-slate-100 text-slate-700' },
};

export default function StatusBadge({ status }: { status: PoStatus }) {
  const config = statusConfig[status];
  return (
    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${config.color}`}>
      {config.label}
    </span>
  );
}
