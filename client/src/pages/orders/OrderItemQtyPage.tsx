import { useState, useEffect, useMemo, Fragment } from 'react';
import { Search, Download } from 'lucide-react';
import api from '../../services/api';

interface QtyLine {
  itemId: string;
  sku: string;
  nameKo: string;
  specification: string;
  category: string;
  unit: string;
  qty: number;
}

interface QtyOrder {
  id: string;
  poNumber: string;
  status: string;
  orderDate: string; // YYYY-MM-DD
  supplierId: string;
  supplierName: string;
  lines: QtyLine[];
}

// 처음 열 때 기본으로 제외할 업체 (사용자가 바꾸면 브라우저에 기억)
const DEFAULT_EXCLUDED_NAMES = ['KVL'];
const STORAGE_KEY = 'fp.itemQty.excludedSuppliers';
const DONE = ['RECEIVED', 'CLOSED'];

const fmt = (n: number) => n.toLocaleString();
const shortName = (s: string) => s.split(/\s+/).slice(0, 2).join(' ').replace(/,$/, '');

function loadExcluded(): string[] | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
}

export default function OrderItemQtyPage() {
  const [orders, setOrders] = useState<QtyOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [excluded, setExcluded] = useState<string[] | null>(loadExcluded); // 업체명 목록
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    api.get('/orders/item-qty')
      .then(({ data }) => setOrders(data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const suppliers = useMemo(() => {
    const m = new Map<string, number>();
    orders.forEach(o => m.set(o.supplierName, (m.get(o.supplierName) || 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
  }, [orders]);

  const excludedSet = useMemo(
    () => new Set(excluded ?? DEFAULT_EXCLUDED_NAMES),
    [excluded],
  );

  const toggleSupplier = (name: string) => {
    const next = new Set(excludedSet);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    const arr = [...next];
    setExcluded(arr);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(arr)); } catch { /* 저장 불가 환경 무시 */ }
  };

  const visibleOrders = useMemo(
    () => orders.filter(o =>
      !excludedSet.has(o.supplierName) &&
      (!from || o.orderDate >= from) &&
      (!to || o.orderDate <= to)),
    [orders, excludedSet, from, to],
  );

  // 발주일 열: 같은 날 여러 발주는 한 열로 합침
  const dates = useMemo(() => {
    const m = new Map<string, QtyOrder[]>();
    visibleOrders.forEach(o => m.set(o.orderDate, [...(m.get(o.orderDate) || []), o]));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, pos]) => ({
      date,
      pos,
      suppliers: [...new Set(pos.map(p => shortName(p.supplierName)))],
      pending: pos.some(p => !DONE.includes(p.status)),
    }));
  }, [visibleOrders]);

  // 품목 행: 품목분류(category) → 품목명 → 규격 순
  const groups = useMemo(() => {
    const items = new Map<string, QtyLine & { byDate: Map<string, number>; total: number; times: number; suppliers: Set<string> }>();
    visibleOrders.forEach(o => o.lines.forEach(l => {
      let it = items.get(l.itemId);
      if (!it) {
        it = { ...l, byDate: new Map(), total: 0, times: 0, suppliers: new Set() };
        items.set(l.itemId, it);
      }
      it.byDate.set(o.orderDate, (it.byDate.get(o.orderDate) || 0) + l.qty);
      it.total += l.qty;
      it.suppliers.add(shortName(o.supplierName));
    }));
    items.forEach(it => { it.times = it.byDate.size; });

    const kw = q.trim().toLowerCase();
    const rows = [...items.values()]
      .filter(it => !kw || [it.nameKo, it.specification, it.sku, it.category].some(v => (v || '').toLowerCase().includes(kw)))
      .sort((a, b) =>
        a.category.localeCompare(b.category, 'ko') ||
        a.nameKo.localeCompare(b.nameKo, 'ko') ||
        a.specification.localeCompare(b.specification, 'ko', { numeric: true }));

    const g = new Map<string, typeof rows>();
    rows.forEach(r => g.set(r.category, [...(g.get(r.category) || []), r]));
    return [...g.entries()];
  }, [visibleOrders, q]);

  const itemCount = groups.reduce((s, [, rows]) => s + rows.length, 0);

  const downloadCsv = () => {
    const head = ['분류', '품목', '규격', 'SKU', '단위', '업체', ...dates.map(d => d.date), '합계', '발주횟수'];
    const body = groups.flatMap(([cat, rows]) => rows.map(r => [
      cat, r.nameKo, r.specification, r.sku, r.unit, [...r.suppliers].join('/'),
      ...dates.map(d => r.byDate.get(d.date) ?? ''), r.total, r.times,
    ]));
    const esc = (v: unknown) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = '﻿' + [head, ...body].map(row => row.map(esc).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `품목별_발주수량_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const COLS = 5 + dates.length;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-4 gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">품목별 발주수량</h1>
          <p className="text-sm text-gray-500 mt-1">
            품목 × 발주일 발주수량 (임시저장 제외, 발주 등록 즉시 반영) · 발주 {visibleOrders.length}건 · 품목 {itemCount}개
          </p>
        </div>
        <button
          onClick={downloadCsv}
          disabled={itemCount === 0}
          className="flex items-center gap-2 px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white hover:bg-gray-50 disabled:opacity-40"
        >
          <Download size={16} /> 엑셀(CSV) 다운로드
        </button>
      </div>

      {/* 필터 */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-4 grid gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-500 w-14">업체</span>
          {suppliers.map(s => {
            const on = !excludedSet.has(s.name);
            return (
              <button
                key={s.name}
                onClick={() => toggleSupplier(s.name)}
                title={s.name}
                className={`px-3 py-1 rounded-full border text-xs transition-colors ${
                  on ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-gray-400 border-gray-300 line-through'
                }`}
              >
                {shortName(s.name)} <span className="opacity-70">{s.count}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-500 w-14">발주일</span>
          <input id="iq-from" type="date" value={from} onChange={e => setFrom(e.target.value)} className="px-2 py-1 border border-gray-300 rounded-lg" />
          <span className="text-gray-400">~</span>
          <input id="iq-to" type="date" value={to} onChange={e => setTo(e.target.value)} className="px-2 py-1 border border-gray-300 rounded-lg" />
          {(from || to) && (
            <button onClick={() => { setFrom(''); setTo(''); }} className="text-xs text-blue-600 hover:underline">기간 초기화</button>
          )}
          <div className="relative ml-auto w-full sm:w-72">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              id="iq-q"
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="품목명, 규격, SKU, 분류 검색"
              className="w-full pl-9 pr-3 py-1.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="text-sm min-w-full border-separate border-spacing-0">
          <thead>
            <tr className="bg-gray-50">
              <th className="sticky left-0 z-20 bg-gray-50 px-4 py-2 text-left text-xs font-medium text-gray-500 border-b border-gray-200 min-w-[180px]">품목 · 규격</th>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 border-b border-gray-200">단위</th>
              <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 border-b border-gray-200">업체</th>
              {dates.map(d => (
                <th
                  key={d.date}
                  title={d.pos.map(p => `${p.poNumber} (${p.supplierName})`).join('\n')}
                  className="px-3 py-2 text-right text-xs font-medium text-gray-500 border-b border-gray-200 align-bottom whitespace-nowrap"
                >
                  <div className="text-gray-900 tabular-nums">{d.date.slice(2).replace(/-/g, '.')}</div>
                  {d.suppliers.map(s => <div key={s} className="font-normal text-[10.5px] leading-tight">{s}</div>)}
                  {d.pending && <div className="mt-0.5 inline-block rounded bg-amber-100 text-amber-700 px-1 text-[10px]">입고전</div>}
                </th>
              ))}
              <th className="px-3 py-2 text-right text-xs font-medium text-gray-700 border-b border-l border-gray-200">합계</th>
              <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 border-b border-gray-200 whitespace-nowrap">횟수</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={COLS} className="p-8 text-center text-gray-400">불러오는 중…</td></tr>
            ) : itemCount === 0 ? (
              <tr><td colSpan={COLS} className="p-8 text-center text-gray-400">
                {orders.length === 0 ? '발주 내역이 없습니다.' : '조건에 맞는 발주가 없습니다. 업체·기간·검색어를 확인하세요.'}
              </td></tr>
            ) : groups.map(([cat, rows]) => (
              <Fragment key={cat}>
                <tr>
                  <th colSpan={COLS} className="sticky left-0 bg-slate-100 px-4 py-1.5 text-left text-xs font-semibold text-slate-700 border-b border-gray-200">
                    {cat} <span className="font-normal text-slate-500 ml-1">{rows.length}개 품목</span>
                  </th>
                </tr>
                {rows.map(r => (
                  <tr key={r.itemId} className="group">
                    <td className="sticky left-0 z-10 bg-white group-hover:bg-blue-50 px-4 py-1.5 border-b border-gray-100 whitespace-nowrap">
                      <span className="font-medium text-gray-900">{r.nameKo}</span>
                      {r.specification && <span className="ml-1.5 font-semibold text-blue-700">{r.specification}</span>}
                      <div className="text-[10.5px] text-gray-400">{r.sku}</div>
                    </td>
                    <td className="px-3 py-1.5 border-b border-gray-100 text-gray-500 text-xs group-hover:bg-blue-50">{r.unit}</td>
                    <td className="px-3 py-1.5 border-b border-gray-100 text-gray-500 text-xs whitespace-nowrap group-hover:bg-blue-50">{[...r.suppliers].join(', ')}</td>
                    {dates.map(d => {
                      const v = r.byDate.get(d.date);
                      return (
                        <td key={d.date} className={`px-3 py-1.5 border-b border-gray-100 text-right tabular-nums group-hover:bg-blue-50 ${v ? 'text-gray-900' : 'text-gray-300'}`}>
                          {v ? fmt(v) : '·'}
                        </td>
                      );
                    })}
                    <td className="px-3 py-1.5 border-b border-l border-gray-100 text-right tabular-nums font-semibold text-gray-900 group-hover:bg-blue-50">{fmt(r.total)}</td>
                    <td className="px-3 py-1.5 border-b border-gray-100 text-right tabular-nums text-gray-500 group-hover:bg-blue-50">{r.times}회</td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-400 mt-3">
        같은 날 발주가 여러 건이면 한 열에 합산합니다(열 제목에 마우스를 올리면 발주번호 표시). 업체 선택은 이 브라우저에 기억됩니다.
      </p>
    </div>
  );
}
