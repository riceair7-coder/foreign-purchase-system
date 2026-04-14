import { useState, useEffect, useCallback } from 'react';
import { Plus, X } from 'lucide-react';
import api from '../../services/api';
import DataTable from '../../components/DataTable';
import StatusBadge from '../../components/StatusBadge';
import Modal from '../../components/Modal';
import type { PurchaseOrder, Supplier, Item } from '../../types';
import { useAuth } from '../../hooks/useAuth';

const statusTabs = [
  { label: '전체', value: '' },
  { label: '진행중', value: 'active' },
  { label: '완료', value: 'done' },
];

const DETAIL_TABS = [
  { key: 'info', label: '기본정보' },
  { key: 'remittances', label: '송금' },
  { key: 'clearances', label: '통관' },
  { key: 'receipts', label: '입고' },
  { key: 'cost', label: '원가' },
];

type DetailTab = 'info' | 'remittances' | 'clearances' | 'receipts' | 'cost';

const fmt = (n: string | number) => Number(n).toLocaleString();

// --- 탭별 서브 컴포넌트 ---

function RemittancesTab({ poId }: { poId: string }) {
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api.get(`/remittances/by-po/${poId}`).then(({ data }) => setRows(data)); }, [poId]);
  const STATUS: Record<string, string> = { PENDING: '대기', COMPLETED: '완료', CONFIRMED: '확인' };
  const S_COLOR: Record<string, string> = { PENDING: 'text-yellow-700 bg-yellow-100', COMPLETED: 'text-blue-700 bg-blue-100', CONFIRMED: 'text-green-700 bg-green-100' };
  if (!rows.length) return <p className="text-sm text-gray-400 py-4 text-center">등록된 송금 정보가 없습니다.</p>;
  return (
    <table className="w-full text-sm">
      <thead className="bg-gray-50"><tr>{['송금번호','구분','통화','금액','원화금액','송금일','상태'].map(h=><th key={h} className="px-3 py-2 text-left text-xs text-gray-500">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-gray-100">
        {rows.map(r => (
          <tr key={r.id}>
            <td className="px-3 py-2 font-mono text-xs">{r.remittanceNo}</td>
            <td className="px-3 py-2">{r.type}</td>
            <td className="px-3 py-2">{r.currency}</td>
            <td className="px-3 py-2 text-right">{fmt(r.amount)}</td>
            <td className="px-3 py-2 text-right">₩{fmt(r.krwAmount)}</td>
            <td className="px-3 py-2 text-gray-500">{r.remittedAt?.slice(0,10)}</td>
            <td className="px-3 py-2"><span className={`px-2 py-0.5 rounded-full text-xs font-medium ${S_COLOR[r.status]}`}>{STATUS[r.status]}</span></td>
          </tr>
        ))}
        <tr className="bg-gray-50 font-medium text-sm">
          <td className="px-3 py-2 text-gray-600" colSpan={4}>합계</td>
          <td className="px-3 py-2 text-right">₩{fmt(rows.reduce((s,r)=>s+Number(r.krwAmount),0))}</td>
          <td colSpan={2} />
        </tr>
      </tbody>
    </table>
  );
}

function ClearancesTab({ poId }: { poId: string }) {
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api.get(`/clearances/by-po/${poId}`).then(({ data }) => setRows(data)); }, [poId]);
  const STATUS: Record<string, string> = { IN_TRANSIT:'운송중', AT_PORT:'항구도착', IN_CUSTOMS:'통관중', CLEARED:'통관완료', RELEASED:'반출완료' };
  const S_COLOR: Record<string, string> = { IN_TRANSIT:'bg-blue-100 text-blue-800', AT_PORT:'bg-yellow-100 text-yellow-800', IN_CUSTOMS:'bg-orange-100 text-orange-800', CLEARED:'bg-green-100 text-green-800', RELEASED:'bg-gray-100 text-gray-700' };
  const totalCost = (c: any) => ['dutyAmount','vatAmount','shippingCost','insuranceCost','handlingFee','otherCost'].reduce((s,k)=>s+Number(c[k]),0);
  if (!rows.length) return <p className="text-sm text-gray-400 py-4 text-center">등록된 통관 정보가 없습니다.</p>;
  return (
    <table className="w-full text-sm">
      <thead className="bg-gray-50"><tr>{['통관번호','B/L번호','인코텀즈','ETA','부대비합계','상태'].map(h=><th key={h} className="px-3 py-2 text-left text-xs text-gray-500">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-gray-100">
        {rows.map(c => (
          <tr key={c.id}>
            <td className="px-3 py-2 font-mono text-xs">{c.clearanceNo}</td>
            <td className="px-3 py-2 text-gray-500">{c.blNumber||'-'}</td>
            <td className="px-3 py-2">{c.incoterms||'-'}</td>
            <td className="px-3 py-2 text-gray-500">{c.etaDate?.slice(0,10)||'-'}</td>
            <td className="px-3 py-2 text-right">₩{fmt(totalCost(c))}</td>
            <td className="px-3 py-2"><span className={`px-2 py-0.5 rounded-full text-xs font-medium ${S_COLOR[c.status]}`}>{STATUS[c.status]}</span></td>
          </tr>
        ))}
        <tr className="bg-gray-50 font-medium">
          <td className="px-3 py-2 text-gray-600" colSpan={4}>부대비 합계</td>
          <td className="px-3 py-2 text-right">₩{fmt(rows.reduce((s,c)=>s+totalCost(c),0))}</td>
          <td />
        </tr>
      </tbody>
    </table>
  );
}

function ReceiptsTab({ poId }: { poId: string }) {
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api.get(`/receipts/by-po/${poId}`).then(({ data }) => setRows(data)); }, [poId]);
  const STATUS: Record<string, string> = { INSPECTING:'검수중', ACCEPTED:'전량합격', PARTIAL:'부분합격', REJECTED:'불합격', CONFIRMED:'확정' };
  const S_COLOR: Record<string, string> = { INSPECTING:'bg-yellow-100 text-yellow-800', ACCEPTED:'bg-green-100 text-green-800', PARTIAL:'bg-blue-100 text-blue-800', REJECTED:'bg-red-100 text-red-800', CONFIRMED:'bg-gray-100 text-gray-700' };
  if (!rows.length) return <p className="text-sm text-gray-400 py-4 text-center">등록된 입고 정보가 없습니다.</p>;
  return (
    <table className="w-full text-sm">
      <thead className="bg-gray-50"><tr>{['입고번호','입고일','검수자','예정수량','실입고수량','불량','상태'].map(h=><th key={h} className="px-3 py-2 text-left text-xs text-gray-500">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-gray-100">
        {rows.map(r => {
          const exp = r.lines.reduce((s:number,l:any)=>s+l.qtyExpected,0);
          const rec = r.lines.reduce((s:number,l:any)=>s+l.qtyReceived,0);
          const def = r.lines.reduce((s:number,l:any)=>s+l.qtyDefective,0);
          return (
            <tr key={r.id}>
              <td className="px-3 py-2 font-mono text-xs">{r.receiptNo}</td>
              <td className="px-3 py-2 text-gray-500">{r.receivedDate?.slice(0,10)}</td>
              <td className="px-3 py-2">{r.inspectedBy||'-'}</td>
              <td className="px-3 py-2 text-right">{exp}</td>
              <td className="px-3 py-2 text-right">{rec}</td>
              <td className="px-3 py-2 text-right">{def>0?<span className="text-red-600">{def}</span>:'-'}</td>
              <td className="px-3 py-2"><span className={`px-2 py-0.5 rounded-full text-xs font-medium ${S_COLOR[r.status]}`}>{STATUS[r.status]}</span></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function CostTab({ poId }: { poId: string }) {
  const [data, setData] = useState<any>(null);
  const [calculating, setCalculating] = useState(false);

  const load = () => api.get(`/cost-summaries/by-po/${poId}`).then(({ data }) => setData(data)).catch(() => setData(null));
  useEffect(() => { load(); }, [poId]);

  const handleCalc = async () => {
    setCalculating(true);
    try { await api.post(`/cost-summaries/calculate/${poId}`); await load(); }
    finally { setCalculating(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={handleCalc} disabled={calculating} className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
          {calculating ? '계산중...' : data?.summaries?.length ? '재계산' : '원가 계산'}
        </button>
      </div>
      {!data?.summaries?.length ? (
        <p className="text-sm text-gray-400 py-4 text-center">원가 계산 전입니다. 버튼을 눌러 계산하세요.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            {[
              ['확정 환율', `${data.meta.exchangeRate.toFixed(2)}원`],
              ['실적 환율', `${data.meta.actualExchangeRate.toFixed(2)}원`],
              ['환율 차이', `${data.meta.exchangeDiff > 0 ? '+' : ''}${data.meta.exchangeDiff.toFixed(2)}원`],
              ['통관 부대비', `₩${fmt(data.meta.totalClearanceCost)}`],
              ['총원가 (KRW)', `₩${fmt(data.meta.grandTotalKrw)}`],
              ['계산일시', data.summaries[0]?.calculatedAt?.slice(0,16).replace('T',' ')],
            ].map(([label, value]) => (
              <div key={label as string} className="bg-gray-50 rounded-lg p-2.5">
                <div className="text-xs text-gray-500 mb-0.5">{label}</div>
                <div className={`text-sm font-semibold ${label==='환율 차이' ? (data.meta.exchangeDiff>0?'text-red-600':'text-green-600') : label==='총원가 (KRW)'?'text-blue-700':'text-gray-900'}`}>{value}</div>
              </div>
            ))}
          </div>
          <table className="w-full text-sm border-t">
            <thead className="bg-gray-50"><tr>{['품목','수량','구매가(외화)','구매가(KRW)','부대비','총원가','단위원가'].map(h=><th key={h} className="px-3 py-2 text-left text-xs text-gray-500">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-gray-100">
              {data.summaries.map((s: any) => {
                const det = data.po.details?.find((d: any) => d.itemId === s.itemId);
                const totalAccessory = Number(s.dutyAmount)+Number(s.vatAmount||0)+Number(s.shippingCost)+Number(s.insuranceCost)+Number(s.handlingFee)+Number(s.otherCost);
                return (
                  <tr key={s.id}>
                    <td className="px-3 py-2">
                      <div className="font-medium">{det?.item?.nameKo||'-'}</div>
                      <div className="text-xs text-gray-400">{det?.item?.sku}</div>
                    </td>
                    <td className="px-3 py-2">{s.qty} {det?.item?.unit}</td>
                    <td className="px-3 py-2">{data.po.currency} {fmt(s.purchasePrice)}</td>
                    <td className="px-3 py-2">₩{fmt(s.purchasePriceKrw)}</td>
                    <td className="px-3 py-2">₩{fmt(totalAccessory)}</td>
                    <td className="px-3 py-2 font-semibold text-blue-700">₩{fmt(s.totalCostKrw)}</td>
                    <td className="px-3 py-2 font-semibold">₩{fmt(s.unitCostKrw)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

// --- 메인 페이지 ---

export default function OrdersPage() {
  const { isManager } = useAuth();
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [detailModal, setDetailModal] = useState(false);
  const [selected, setSelected] = useState<PurchaseOrder | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('info');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [items, setItems] = useState<Item[]>([]);

  const [form, setForm] = useState({ supplierId: '', currency: 'USD', expectedDelivery: '', remarks: '' });
  const [lines, setLines] = useState<{ itemId: string; qtyOrdered: number; unitPrice: number; unit: string }[]>([]);

  const fetchOrders = useCallback(async () => {
    const params: any = { page, limit: 20 };
    if (tab === 'active') params.status = 'DRAFT,PENDING,APPROVED,ORDERED,PARTIAL';
    if (tab === 'done') params.status = 'RECEIVED,CLOSED';
    const { data } = await api.get('/orders', { params });
    setOrders(data.orders);
    setTotal(data.total);
  }, [page, tab]);

  useEffect(() => { fetchOrders(); }, [fetchOrders]);

  const openCreate = async () => {
    const [sData, iData] = await Promise.all([
      api.get('/suppliers', { params: { limit: 100 } }),
      api.get('/items', { params: { limit: 200 } }),
    ]);
    setSuppliers(sData.data.suppliers);
    setItems(iData.data.items);
    setForm({ supplierId: '', currency: 'USD', expectedDelivery: '', remarks: '' });
    setLines([]);
    setModalOpen(true);
  };

  const addLine = () => setLines([...lines, { itemId: '', qtyOrdered: 1, unitPrice: 0, unit: 'EA' }]);
  const removeLine = (i: number) => setLines(lines.filter((_, idx) => idx !== i));
  const updateLine = (i: number, field: string, value: any) => {
    const updated = [...lines];
    (updated[i] as any)[field] = value;
    setLines(updated);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lines.length === 0) { alert('라인을 1개 이상 추가해주세요.'); return; }
    await api.post('/orders', { ...form, details: lines });
    setModalOpen(false);
    fetchOrders();
  };

  const openDetail = async (order: PurchaseOrder) => {
    const { data } = await api.get(`/orders/${order.id}`);
    setSelected(data);
    setDetailTab('info');
    setDetailModal(true);
  };

  const doAction = async (action: string, body?: any) => {
    if (!selected) return;
    try {
      await api.post(`/orders/${selected.id}/${action}`, body || {});
      const { data } = await api.get(`/orders/${selected.id}`);
      setSelected(data);
      fetchOrders();
    } catch (err: any) {
      alert(err.response?.data?.error || '처리 실패');
    }
  };

  const columns = [
    { key: 'poNumber', label: 'PO번호' },
    { key: 'supplier', label: '공급업체', render: (r: PurchaseOrder) => r.supplier?.companyName },
    { key: 'status', label: '상태', render: (r: PurchaseOrder) => <StatusBadge status={r.status} /> },
    { key: 'currency', label: '통화' },
    { key: 'totalAmount', label: '총액', className: 'text-right', render: (r: PurchaseOrder) => Number(r.totalAmount).toLocaleString() },
    { key: 'details', label: '품목수', className: 'text-right', render: (r: PurchaseOrder) => r._count?.details ?? 0 },
    { key: 'createdAt', label: '생성일', render: (r: PurchaseOrder) => new Date(r.createdAt).toLocaleDateString('ko-KR') },
  ];

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-bold">발주 관리</h1>
        <button onClick={openCreate} className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-blue-700">
          <Plus size={16} /> PO 생성
        </button>
      </div>

      <div className="flex gap-1 mb-4">
        {statusTabs.map(t => (
          <button key={t.value} onClick={() => { setTab(t.value); setPage(1); }}
            className={`px-4 py-2 text-sm rounded-lg ${tab === t.value ? 'bg-slate-900 text-white' : 'bg-white border hover:bg-gray-50'}`}>
            {t.label}
          </button>
        ))}
      </div>

      <DataTable columns={columns} data={orders} total={total} page={page} limit={20} onPageChange={setPage} onRowClick={openDetail} />

      {/* Create Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="PO 생성" wide>
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1">공급업체 *</label>
              <select value={form.supplierId} onChange={e => setForm({ ...form, supplierId: e.target.value })} required className="w-full border rounded px-3 py-2 text-sm">
                <option value="">선택</option>
                {suppliers.map(s => <option key={s.id} value={s.id}>{s.companyName}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">통화</label>
              <select value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })} className="w-full border rounded px-3 py-2 text-sm">
                {['USD', 'EUR', 'JPY', 'CNY'].map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">예상 납기일</label>
              <input type="date" value={form.expectedDelivery} onChange={e => setForm({ ...form, expectedDelivery: e.target.value })} className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">비고</label>
              <input value={form.remarks} onChange={e => setForm({ ...form, remarks: e.target.value })} className="w-full border rounded px-3 py-2 text-sm" />
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium">발주 라인</label>
              <button type="button" onClick={addLine} className="text-sm text-blue-600 hover:underline">+ 라인 추가</button>
            </div>
            {lines.length === 0 && <p className="text-sm text-gray-400">라인을 추가해주세요.</p>}
            {lines.map((line, i) => (
              <div key={i} className="flex gap-2 mb-2 items-end">
                <div className="flex-1">
                  <select value={line.itemId} onChange={e => updateLine(i, 'itemId', e.target.value)} required className="w-full border rounded px-2 py-1.5 text-sm">
                    <option value="">품목 선택</option>
                    {items.map(it => <option key={it.id} value={it.id}>{it.sku} - {it.nameKo}</option>)}
                  </select>
                </div>
                <input type="number" placeholder="수량" value={line.qtyOrdered} onChange={e => updateLine(i, 'qtyOrdered', Number(e.target.value))} min={1} className="w-20 border rounded px-2 py-1.5 text-sm" />
                <input type="number" placeholder="단가" value={line.unitPrice} onChange={e => updateLine(i, 'unitPrice', Number(e.target.value))} min={0} step={0.01} className="w-28 border rounded px-2 py-1.5 text-sm" />
                <span className="text-sm text-gray-500 w-24 text-right">{(line.qtyOrdered * line.unitPrice).toLocaleString()}</span>
                <button type="button" onClick={() => removeLine(i)} className="text-red-400 hover:text-red-600 text-sm">삭제</button>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm border rounded-lg">취소</button>
            <button type="submit" className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">생성</button>
          </div>
        </form>
      </Modal>

      {/* Detail Modal — 탭 통합 */}
      {detailModal && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col">
            {/* 헤더 */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
              <div>
                <div className="flex items-center gap-3">
                  <span className="text-lg font-bold">{selected.poNumber}</span>
                  <StatusBadge status={selected.status} />
                </div>
                <div className="text-sm text-gray-500 mt-0.5">{selected.supplier?.companyName} · {selected.currency} {fmt(selected.totalAmount)}</div>
              </div>
              <button onClick={() => setDetailModal(false)}><X size={20} className="text-gray-400 hover:text-gray-600" /></button>
            </div>

            {/* 탭 */}
            <div className="flex border-b border-gray-200 px-6">
              {DETAIL_TABS.map(t => (
                <button
                  key={t.key}
                  onClick={() => setDetailTab(t.key as DetailTab)}
                  className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                    detailTab === t.key
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* 탭 콘텐츠 */}
            <div className="flex-1 overflow-y-auto p-6">
              {detailTab === 'info' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-4 text-sm">
                    <div><span className="text-gray-500">공급업체:</span> {selected.supplier?.companyName}</div>
                    <div><span className="text-gray-500">통화:</span> {selected.currency}</div>
                    <div><span className="text-gray-500">총액:</span> {fmt(selected.totalAmount)}</div>
                    <div><span className="text-gray-500">생성일:</span> {new Date(selected.createdAt).toLocaleDateString('ko-KR')}</div>
                    {selected.orderDate && <div><span className="text-gray-500">발주일:</span> {new Date(selected.orderDate).toLocaleDateString('ko-KR')}</div>}
                    {selected.exchangeRate && <div><span className="text-gray-500">환율:</span> {Number(selected.exchangeRate).toFixed(4)}</div>}
                    {selected.expectedDelivery && <div><span className="text-gray-500">납기예정:</span> {new Date(selected.expectedDelivery).toLocaleDateString('ko-KR')}</div>}
                    {selected.remarks && <div className="col-span-3"><span className="text-gray-500">비고:</span> {selected.remarks}</div>}
                  </div>

                  {selected.details && selected.details.length > 0 && (
                    <table className="w-full text-sm border rounded-lg overflow-hidden">
                      <thead className="bg-gray-50">
                        <tr>{['품목','수량','단가','합계'].map(h=><th key={h} className="px-3 py-2 text-left text-xs text-gray-500">{h}</th>)}</tr>
                      </thead>
                      <tbody className="divide-y">
                        {selected.details.map(d => (
                          <tr key={d.id}>
                            <td className="px-3 py-2">{d.item?.nameKo} <span className="text-gray-400 text-xs">({d.item?.sku})</span></td>
                            <td className="px-3 py-2 text-right">{d.qtyOrdered} {d.unit}</td>
                            <td className="px-3 py-2 text-right">{fmt(d.unitPrice)}</td>
                            <td className="px-3 py-2 text-right font-medium">{fmt(d.lineTotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {selected.approval && selected.approval.decision !== 'PENDING' && (
                    <div className="bg-gray-50 rounded-lg p-3 text-sm">
                      <strong>승인 결과:</strong> {selected.approval.decision === 'APPROVED' ? '✅ 승인' : '❌ 반려'}
                      {selected.approval.comment && <span> — {selected.approval.comment}</span>}
                    </div>
                  )}

                  {/* 액션 버튼 */}
                  <div className="flex justify-end gap-2 pt-2">
                    {selected.status === 'DRAFT' && (
                      <button onClick={() => doAction('submit')} className="px-4 py-2 text-sm bg-yellow-500 text-white rounded-lg hover:bg-yellow-600">승인 요청</button>
                    )}
                    {selected.status === 'PENDING' && isManager && (
                      <>
                        <button onClick={() => { const c = prompt('반려 사유:'); if (c) doAction('reject', { comment: c }); }}
                          className="px-4 py-2 text-sm bg-red-500 text-white rounded-lg hover:bg-red-600">반려</button>
                        <button onClick={() => doAction('approve', { comment: '' })}
                          className="px-4 py-2 text-sm bg-green-600 text-white rounded-lg hover:bg-green-700">승인</button>
                      </>
                    )}
                    {selected.status === 'APPROVED' && (
                      <button onClick={() => { const rate = prompt('환율을 입력하세요 (선택):'); doAction('confirm', { exchangeRate: rate ? Number(rate) : null }); }}
                        className="px-4 py-2 text-sm bg-purple-600 text-white rounded-lg hover:bg-purple-700">발주 확정</button>
                    )}
                    {['RECEIVED', 'PARTIAL'].includes(selected.status) && (
                      <button onClick={() => doAction('close')}
                        className="px-4 py-2 text-sm bg-gray-600 text-white rounded-lg hover:bg-gray-700">마감</button>
                    )}
                  </div>
                </div>
              )}

              {detailTab === 'remittances' && <RemittancesTab poId={selected.id} />}
              {detailTab === 'clearances' && <ClearancesTab poId={selected.id} />}
              {detailTab === 'receipts' && <ReceiptsTab poId={selected.id} />}
              {detailTab === 'cost' && <CostTab poId={selected.id} />}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
