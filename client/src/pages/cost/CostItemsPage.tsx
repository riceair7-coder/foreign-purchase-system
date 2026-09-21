import { useState, useEffect, useMemo, Fragment } from 'react';
import { Search, ChevronRight, ChevronDown } from 'lucide-react';
import api from '../../services/api';

interface CostHistoryEntry {
  id: string;
  poNumber: string;
  orderDate: string | null;
  qty: number;
  unitCostKrw: string;
  totalCostKrw: string;
  calculatedAt: string;
}

interface ItemCostRow {
  itemId: string;
  id: string;
  itemName: string;
  specification: string;
  sku: string;
  unit: string;
  unitCostKrw: string;
  totalCostKrw: string;
  qty: number;
  poNumber: string;
  orderDate: string | null;
  calculatedAt: string;
  prevUnitCostKrw: string | null;
  historyCount: number;
  history: CostHistoryEntry[];
}

const fmt = (n: string | number) => Number(n).toLocaleString();
const day = (d: string | null) => (d ? String(d).slice(0, 10) : '-');

// 직전 대비 원가 변동 표시 (상승=빨강▲, 하락=파랑▼) — 한국식 색 관례
function Delta({ cur, prev }: { cur: string | number; prev: string | number | null }) {
  if (prev == null) return <span className="text-gray-300">신규</span>;
  const d = Number(cur) - Number(prev);
  if (d === 0) return <span className="text-gray-400">변동없음</span>;
  const up = d > 0;
  const pct = Number(prev) !== 0 ? (d / Number(prev)) * 100 : 0;
  return (
    <span style={{ color: up ? '#dc2626' : '#2563eb', fontWeight: 600 }}>
      {up ? '▲' : '▼'} ₩{fmt(Math.abs(d))} ({pct > 0 ? '+' : ''}{pct.toFixed(1)}%)
    </span>
  );
}

export default function CostItemsPage() {
  const [rows, setRows] = useState<ItemCostRow[]>([]);
  const [q, setQ] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    api.get('/cost-summaries/items').then(({ data }) => setRows(data)).catch(() => {});
  }, []);

  const toggle = (itemId: string) => {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    if (!kw) return rows;
    return rows.filter(r =>
      r.itemName.toLowerCase().includes(kw) ||
      (r.specification || '').toLowerCase().includes(kw) ||
      (r.sku || '').toLowerCase().includes(kw) ||
      r.history.some(h => (h.poNumber || '').toLowerCase().includes(kw))
    );
  }, [rows, q]);

  const COLS = 8;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">품목별 원가</h1>
        <div className="text-sm text-gray-500">품목별 최신 원가 (행 펼치면 발주별 변동 이력)</div>
      </div>

      {/* 검색 */}
      <div className="mb-4 relative max-w-md">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder="품목명, 규격, SKU, 발주번호로 검색"
          className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">품목</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">규격</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">최신 발주번호</th>
              <th className="px-4 py-2 text-right text-xs font-medium text-gray-500">수량</th>
              <th className="px-4 py-2 text-right text-xs font-medium text-gray-500">단위원가 (KRW)</th>
              <th className="px-4 py-2 text-right text-xs font-medium text-gray-500">직전 대비</th>
              <th className="px-4 py-2 text-right text-xs font-medium text-gray-500">총원가 (KRW)</th>
              <th className="px-4 py-2 text-center text-xs font-medium text-gray-500">이력</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={COLS} className="p-8 text-center text-gray-400">
                  {rows.length === 0 ? '계산된 원가가 없습니다.' : '검색 결과가 없습니다.'}
                </td>
              </tr>
            ) : filtered.map(r => {
              const isOpen = expanded.has(r.itemId);
              return (
                <Fragment key={r.itemId}>
                  <tr className="hover:bg-gray-50">
                    <td className="px-4 py-2">
                      <span className="font-medium text-gray-800">{r.itemName}</span>
                      {r.sku && <span className="text-xs text-gray-400 ml-2">{r.sku}</span>}
                    </td>
                    <td className="px-4 py-2 text-gray-600">{r.specification || '-'}</td>
                    <td className="px-4 py-2 text-gray-600">
                      {r.poNumber}
                      <span className="text-xs text-gray-400 ml-1">{day(r.orderDate)}</span>
                    </td>
                    <td className="px-4 py-2 text-right">{r.qty} {r.unit}</td>
                    <td className="px-4 py-2 text-right font-semibold text-blue-700">₩{fmt(r.unitCostKrw)}</td>
                    <td className="px-4 py-2 text-right text-xs">
                      <Delta cur={r.unitCostKrw} prev={r.prevUnitCostKrw} />
                    </td>
                    <td className="px-4 py-2 text-right text-gray-700">₩{fmt(r.totalCostKrw)}</td>
                    <td className="px-4 py-2 text-center">
                      {r.historyCount > 1 ? (
                        <button
                          onClick={() => toggle(r.itemId)}
                          className="inline-flex items-center gap-1 text-xs text-gray-600 hover:text-blue-700"
                        >
                          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          {r.historyCount}건
                        </button>
                      ) : (
                        <span className="text-xs text-gray-300">1건</span>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="bg-gray-50/60">
                      <td colSpan={COLS} className="px-4 py-3">
                        <div className="text-xs font-medium text-gray-500 mb-2">발주별 원가 변동 이력 (최신순)</div>
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-gray-400">
                              <th className="px-3 py-1 text-left font-normal">발주번호</th>
                              <th className="px-3 py-1 text-left font-normal">발주일</th>
                              <th className="px-3 py-1 text-right font-normal">수량</th>
                              <th className="px-3 py-1 text-right font-normal">단위원가</th>
                              <th className="px-3 py-1 text-right font-normal">직전 대비</th>
                              <th className="px-3 py-1 text-right font-normal">총원가</th>
                              <th className="px-3 py-1 text-right font-normal">계산일시</th>
                            </tr>
                          </thead>
                          <tbody>
                            {r.history.map((h, i) => {
                              const older = r.history[i + 1];
                              return (
                                <tr key={h.id} className="border-t border-gray-100">
                                  <td className="px-3 py-1 text-gray-700">
                                    {h.poNumber}
                                    {i === 0 && <span className="ml-1 text-[10px] text-blue-600">(최신)</span>}
                                  </td>
                                  <td className="px-3 py-1 text-gray-500">{day(h.orderDate)}</td>
                                  <td className="px-3 py-1 text-right text-gray-600">{h.qty} {r.unit}</td>
                                  <td className="px-3 py-1 text-right font-semibold text-gray-800">₩{fmt(h.unitCostKrw)}</td>
                                  <td className="px-3 py-1 text-right">
                                    <Delta cur={h.unitCostKrw} prev={older ? older.unitCostKrw : null} />
                                  </td>
                                  <td className="px-3 py-1 text-right text-gray-600">₩{fmt(h.totalCostKrw)}</td>
                                  <td className="px-3 py-1 text-right text-gray-400">{day(h.calculatedAt)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-2 text-xs text-gray-400">품목 {filtered.length}건</div>
    </div>
  );
}
