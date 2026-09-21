import { useState, useEffect, useCallback } from 'react';
import { Plus, X, Search } from 'lucide-react';
import api from '../../services/api';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import type { PurchaseOrder, Supplier, Item } from '../../types';
import { useAuth } from '../../hooks/useAuth';
import { stageBadge } from '../../utils/stageBadge';
import { summarizeItems, itemsTitle, type DetailLike } from '../../utils/itemLabel';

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
// 단가는 소수점 넷째자리까지 표시
const fmtPrice = (n: string | number) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 4 });

// 품목 요약은 utils/itemLabel 단일 출처 — 규격을 병기해 동명 품목을 구분한다(FP-006)
const itemSummary = (details?: DetailLike[]) => summarizeItems(details, 5);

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
      {/* 통관·입고 완료 전에는 관세·운임이 확정되지 않아 원가를 산출하지 않는다 */}
      {data && data.eligible === false ? (
        <p className="text-sm text-gray-400 py-4 text-center">
          {data.reason}이라 원가를 산출하지 않습니다.
          <br />
          <span className="text-xs">통관·입고가 모두 완료되면 자동으로 계산됩니다.</span>
        </p>
      ) : (
      <>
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
            {/* 확정환율 미입력(null)이면 '미입력'으로 표기하고 환율차이는 계산하지 않는다(FP-001) */}
            {[
              ['확정 환율', data.meta.exchangeRate == null ? '미입력' : `${data.meta.exchangeRate.toFixed(2)}원`],
              ['실적 환율', `${data.meta.actualExchangeRate.toFixed(2)}원`],
              ['환율 차이', data.meta.exchangeDiff == null ? '-' : `${data.meta.exchangeDiff > 0 ? '+' : ''}${data.meta.exchangeDiff.toFixed(2)}원`],
              ['통관 부대비', `₩${fmt(data.meta.totalClearanceCost)}`],
              ['총원가 (KRW)', `₩${fmt(data.meta.grandTotalKrw)}`],
              ['계산일시', data.summaries[0]?.calculatedAt?.slice(0,16).replace('T',' ')],
            ].map(([label, value]) => (
              <div key={label as string} className="bg-gray-50 rounded-lg p-2.5">
                <div className="text-xs text-gray-500 mb-0.5">{label}</div>
                <div className={`text-sm font-semibold ${
                  label==='환율 차이' && data.meta.exchangeDiff != null ? (data.meta.exchangeDiff>0?'text-red-600':'text-green-600')
                  : label==='총원가 (KRW)' ? 'text-blue-700'
                  : label==='확정 환율' && data.meta.exchangeRate == null ? 'text-orange-500'
                  : 'text-gray-900'}`}>{value}</div>
              </div>
            ))}
          </div>
          <table className="w-full text-sm border-t">
            <thead className="bg-gray-50"><tr>{['품목','수량','구매가(외화)','구매가(KRW)','부대비','총원가','단위원가(VAT별도)'].map(h=><th key={h} className="px-3 py-2 text-left text-xs text-gray-500">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-gray-100">
              {data.summaries.map((s: any) => {
                const det = data.po.details?.find((d: any) => d.itemId === s.itemId);
                // 은행수수료도 부대비에 포함해야 '구매가 + 부대비 = 총원가' 가 맞는다.
                const totalAccessory = Number(s.dutyAmount)+Number(s.shippingCost)+Number(s.insuranceCost)+Number(s.handlingFee)+Number(s.otherCost)+Number(s.bankFee||0);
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
  // 목록 검색·기간 필터 (FP-014)
  const [listSearch, setListSearch] = useState('');
  const [listFrom, setListFrom] = useState('');
  const [listTo, setListTo] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [detailModal, setDetailModal] = useState(false);
  const [selected, setSelected] = useState<PurchaseOrder | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('info');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [items, setItems] = useState<Item[]>([]);

  const [form, setForm] = useState({ supplierId: '', currency: 'USD', expectedDelivery: '', remarks: '', invoiceAmount: '' });
  const [lines, setLines] = useState<{ itemId: string; qtyOrdered: number; unitPrice: number; unit: string }[]>([]);

  // 품목 검색 모달
  const [itemSearchOpen, setItemSearchOpen] = useState(false);
  const [itemSearch, setItemSearch] = useState('');
  const [itemSearchSelected, setItemSearchSelected] = useState<Set<string>>(new Set());

  const fetchOrders = useCallback(async () => {
    const params: any = { page, limit: 20 };
    if (tab === 'active') params.status = 'DRAFT,PENDING,APPROVED,ORDERED,PARTIAL';
    if (tab === 'done') params.status = 'RECEIVED,CLOSED';
    // 검색어·생성일 기간 필터 (FP-014)
    if (listSearch.trim()) params.search = listSearch.trim();
    if (listFrom) params.from = listFrom;
    if (listTo) params.to = listTo;
    const { data } = await api.get('/orders', { params });
    setOrders(data.orders);
    setTotal(data.total);
  }, [page, tab, listSearch, listFrom, listTo]);

  useEffect(() => { fetchOrders(); }, [fetchOrders]);

  const loadFormRefs = async () => {
    const [sData, iData] = await Promise.all([
      api.get('/suppliers', { params: { limit: 100 } }),
      api.get('/items', { params: { limit: 1000 } }),
    ]);
    setSuppliers(sData.data.suppliers);
    setItems(iData.data.items);
  };

  const openCreate = async () => {
    await loadFormRefs();
    setEditingId(null);
    setForm({ supplierId: '', currency: 'USD', expectedDelivery: '', remarks: '', invoiceAmount: '' });
    setLines([]);
    setModalOpen(true);
  };

  const openEdit = async () => {
    if (!selected) return;
    await loadFormRefs();
    setEditingId(selected.id);
    setForm({
      supplierId: selected.supplierId,
      currency: selected.currency,
      expectedDelivery: selected.expectedDelivery ? selected.expectedDelivery.slice(0, 10) : '',
      remarks: selected.remarks || '',
      invoiceAmount: selected.invoiceAmount != null ? String(selected.invoiceAmount) : '',
    });
    setLines((selected.details || []).map(d => ({ itemId: d.itemId, qtyOrdered: d.qtyOrdered, unitPrice: Number(d.unitPrice), unit: d.unit })));
    setDetailModal(false);
    setModalOpen(true);
  };

  const handleDelete = async () => {
    if (!selected) return;
    if (!confirm(`발주서 ${selected.poNumber}를 삭제하시겠습니까?`)) return;
    try {
      await api.delete(`/orders/${selected.id}`);
      setDetailModal(false);
      fetchOrders();
    } catch (err: any) {
      alert(err.response?.data?.error || '삭제 실패');
    }
  };

  const priceOf = (it?: Item) => (it && it.unitPrice != null ? Number(it.unitPrice) : 0);

  const addLine = () => setLines([...lines, { itemId: '', qtyOrdered: 1, unitPrice: 0, unit: 'EA' }]);
  const removeLine = (i: number) => setLines(lines.filter((_, idx) => idx !== i));
  const updateLine = (i: number, field: string, value: any) => {
    const updated = [...lines];
    (updated[i] as any)[field] = value;
    // 품목을 선택하면 단가/단위를 품목 기준값으로 자동 채움
    if (field === 'itemId') {
      const it = items.find(x => x.id === value);
      if (it) {
        updated[i].unitPrice = priceOf(it);
        updated[i].unit = it.unit || 'EA';
      }
    }
    setLines(updated);
  };

  // 품목 검색 모달: 선택한 품목들을 단가 자동입력하여 라인에 일괄 추가
  const openItemSearch = () => {
    setItemSearch('');
    setItemSearchSelected(new Set());
    setItemSearchOpen(true);
  };
  const toggleItemSelect = (id: string) => {
    const next = new Set(itemSearchSelected);
    next.has(id) ? next.delete(id) : next.add(id);
    setItemSearchSelected(next);
  };
  const confirmItemSearch = () => {
    const existingIds = new Set(lines.map(l => l.itemId));
    const toAdd = items
      .filter(it => itemSearchSelected.has(it.id) && !existingIds.has(it.id))
      .map(it => ({ itemId: it.id, qtyOrdered: 1, unitPrice: priceOf(it), unit: it.unit || 'EA' }));
    if (toAdd.length) setLines([...lines, ...toAdd]);
    setItemSearchOpen(false);
  };
  const itemSearchFiltered = (() => {
    const kw = itemSearch.trim().toLowerCase();
    return items.filter(it =>
      !kw ||
      it.sku?.toLowerCase().includes(kw) ||
      it.nameKo?.toLowerCase().includes(kw) ||
      (it.specification || '').toLowerCase().includes(kw)
    );
  })();
  const allFilteredSelected = itemSearchFiltered.length > 0 && itemSearchFiltered.every(it => itemSearchSelected.has(it.id));
  const toggleSelectAllFiltered = () => {
    const next = new Set(itemSearchSelected);
    if (allFilteredSelected) itemSearchFiltered.forEach(it => next.delete(it.id));
    else itemSearchFiltered.forEach(it => next.add(it.id));
    setItemSearchSelected(next);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lines.length === 0) { alert('라인을 1개 이상 추가해주세요.'); return; }
    if (editingId) {
      await api.put(`/orders/${editingId}`, { ...form, details: lines });
    } else {
      await api.post('/orders', { ...form, details: lines });
    }
    setModalOpen(false);
    setEditingId(null);
    fetchOrders();
  };

  const openDetail = async (order: PurchaseOrder) => {
    const { data } = await api.get(`/orders/${order.id}`);
    setSelected(data);
    setDetailTab('info');
    setDetailModal(true);
  };

  // 확정환율 입력 모달 — 'confirm'(발주 확정과 함께) / 'edit'(이미 확정된 발주에 소급 입력·정정)
  const [rateModal, setRateModal] = useState<null | 'confirm' | 'edit'>(null);
  const [rateInput, setRateInput] = useState('');

  const openRateModal = (mode: 'confirm' | 'edit') => {
    setRateInput(selected?.exchangeRate ? String(Number(selected.exchangeRate)) : '');
    setRateModal(mode);
  };

  const submitRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const rate = Number(rateInput);
    if (!Number.isFinite(rate) || rate <= 0) { alert('확정환율은 0보다 큰 값이어야 합니다.'); return; }
    try {
      if (rateModal === 'confirm') await api.post(`/orders/${selected.id}/confirm`, { exchangeRate: rate });
      else await api.patch(`/orders/${selected.id}/exchange-rate`, { exchangeRate: rate });
      const { data } = await api.get(`/orders/${selected.id}`);
      setSelected(data);
      fetchOrders();
      setRateModal(null);
    } catch (err: any) {
      alert(err.response?.data?.error || '처리 실패');
    }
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
    { key: 'supplier', label: '공급업체', render: (r: PurchaseOrder) => <div className="max-w-[100px] truncate" title={r.supplier?.companyName}>{r.supplier?.companyName}</div> },
    { key: 'items', label: '품목', render: (r: PurchaseOrder) => <div className="max-w-[380px] whitespace-normal break-words text-gray-600" title={itemsTitle(r.details)}>{itemSummary(r.details)}</div> },
    { key: 'status', label: '진행단계', render: (r: PurchaseOrder) => { const b = stageBadge(r); return <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${b.cls}`}>{b.label}</span>; } },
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

      {/* 검색 · 생성일 기간 필터 (FP-014) */}
      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <input
          value={listSearch} onChange={e => { setListSearch(e.target.value); setPage(1); }}
          placeholder="발주번호, 업체명, 품목명, SKU 검색..."
          className="border rounded-lg px-3 py-2 text-sm w-80"
        />
        <span className="text-sm text-gray-400">생성일</span>
        <input type="date" value={listFrom} onChange={e => { setListFrom(e.target.value); setPage(1); }} className="border rounded-lg px-3 py-2 text-sm" />
        <span className="text-gray-400">~</span>
        <input type="date" value={listTo} onChange={e => { setListTo(e.target.value); setPage(1); }} className="border rounded-lg px-3 py-2 text-sm" />
        {(listSearch || listFrom || listTo) && (
          <button onClick={() => { setListSearch(''); setListFrom(''); setListTo(''); setPage(1); }}
            className="text-sm text-gray-500 underline">초기화</button>
        )}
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
      <Modal open={modalOpen} onClose={() => { setModalOpen(false); setEditingId(null); }} title={editingId ? 'PO 수정' : 'PO 생성'} wide>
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
              <div className="flex items-center gap-3">
                <button type="button" onClick={openItemSearch} className="flex items-center gap-1 text-sm text-blue-600 hover:underline">
                  <Search size={14} /> 품목 검색 추가
                </button>
                <button type="button" onClick={addLine} className="text-sm text-blue-600 hover:underline">+ 빈 라인 추가</button>
              </div>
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
                <input type="number" placeholder="단가" value={line.unitPrice} onChange={e => updateLine(i, 'unitPrice', Number(e.target.value))} min={0} step={0.0001} className="w-28 border rounded px-2 py-1.5 text-sm" />
                <span className="text-xs text-gray-400 w-10">{items.find(x => x.id === line.itemId)?.currency || ''}</span>
                <span className="text-sm text-gray-500 w-24 text-right">{(line.qtyOrdered * line.unitPrice).toLocaleString()}</span>
                <button type="button" onClick={() => removeLine(i)} className="text-red-400 hover:text-red-600 text-sm">삭제</button>
              </div>
            ))}
          </div>

          {/* 금액 합계 / 인보이스 실제금액(단수차 보정) */}
          {(() => {
            const lineSum = lines.reduce((s, l) => s + (Number(l.qtyOrdered) || 0) * (Number(l.unitPrice) || 0), 0);
            const hasInvoice = form.invoiceAmount !== '' && form.invoiceAmount != null;
            const invoice = hasInvoice ? Number(form.invoiceAmount) : null;
            const diff = invoice != null ? invoice - lineSum : 0;
            const rounded = Math.abs(diff) < 0.005;
            return (
              <div className="bg-gray-50 rounded-lg p-3 space-y-2 text-sm">
                <div className="flex justify-between items-center">
                  <span className="text-gray-500">라인 합계 (자동)</span>
                  <span className="font-medium">{fmtPrice(lineSum)} {form.currency}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-600">실제 발주금액 (인보이스)</span>
                  <div className="flex items-center gap-1">
                    <input type="number" min={0} step={0.0001} placeholder="미입력 시 라인합계 사용"
                      value={form.invoiceAmount}
                      onChange={e => setForm({ ...form, invoiceAmount: e.target.value })}
                      className="w-40 border rounded px-2 py-1.5 text-sm text-right" />
                    <span className="text-gray-500 w-10">{form.currency}</span>
                  </div>
                </div>
                {hasInvoice && (
                  <div className="flex justify-between items-center border-t pt-2">
                    <span className="text-gray-500">차액 (단수차)</span>
                    <span className={rounded ? 'text-gray-400' : (diff > 0 ? 'text-red-600 font-medium' : 'text-blue-600 font-medium')}>
                      {diff > 0 ? '+' : ''}{fmtPrice(diff)} {form.currency}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center border-t pt-2">
                  <span className="font-medium">발주 총액</span>
                  <span className="font-bold text-blue-700">{fmtPrice(invoice != null ? invoice : lineSum)} {form.currency}</span>
                </div>
              </div>
            );
          })()}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setModalOpen(false); setEditingId(null); }} className="px-4 py-2 text-sm border rounded-lg">취소</button>
            <button type="submit" className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">{editingId ? '수정' : '생성'}</button>
          </div>
        </form>
      </Modal>

      {/* 품목 검색 모달 */}
      <Modal open={itemSearchOpen} onClose={() => setItemSearchOpen(false)} title="품목 검색 및 선택" wide>
        <div className="space-y-3">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-2.5 text-gray-400" />
            <input
              autoFocus
              value={itemSearch}
              onChange={e => setItemSearch(e.target.value)}
              placeholder="품목코드, 품목명, 규격으로 검색"
              className="w-full border rounded-lg pl-9 pr-3 py-2 text-sm"
            />
          </div>
          <div className="max-h-96 overflow-y-auto border rounded-lg">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 sticky top-0">
                <tr>
                  <th className="px-3 py-2 w-8 text-center">
                    <input type="checkbox" checked={allFilteredSelected} onChange={toggleSelectAllFiltered}
                      title="전체 선택/해제" className="cursor-pointer" />
                  </th>
                  <th className="px-3 py-2 text-left text-xs text-gray-500">품목코드</th>
                  <th className="px-3 py-2 text-left text-xs text-gray-500">품목명</th>
                  <th className="px-3 py-2 text-left text-xs text-gray-500">규격</th>
                  <th className="px-3 py-2 text-left text-xs text-gray-500">단위</th>
                  <th className="px-3 py-2 text-right text-xs text-gray-500">단가</th>
                  <th className="px-3 py-2 text-right text-xs text-gray-500">재고</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {itemSearchFiltered.length === 0 && (
                  <tr><td colSpan={7} className="px-3 py-6 text-center text-gray-400">검색 결과가 없습니다.</td></tr>
                )}
                {itemSearchFiltered.map(it => (
                  <tr key={it.id} onClick={() => toggleItemSelect(it.id)}
                      className={`cursor-pointer hover:bg-blue-50 ${itemSearchSelected.has(it.id) ? 'bg-blue-50' : ''}`}>
                    <td className="px-3 py-2 text-center">
                      <input type="checkbox" readOnly checked={itemSearchSelected.has(it.id)} className="pointer-events-none" />
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{it.sku}</td>
                    <td className="px-3 py-2">{it.nameKo}</td>
                    <td className="px-3 py-2 text-gray-500">{it.specification || '-'}</td>
                    <td className="px-3 py-2">{it.unit}</td>
                    <td className="px-3 py-2 text-right">{it.unitPrice != null ? `${fmtPrice(it.unitPrice)} ${it.currency || ''}` : '-'}</td>
                    <td className="px-3 py-2 text-right text-gray-500">{it.inventory ? Number(it.inventory.qtyOnHand).toLocaleString() : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-between items-center pt-1">
            <div className="flex items-center gap-3">
              <button type="button" onClick={toggleSelectAllFiltered} className="text-sm text-blue-600 hover:underline">
                {allFilteredSelected ? '전체 해제' : '전체 선택'}
              </button>
              <span className="text-sm text-gray-500">{itemSearchSelected.size}개 선택됨</span>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setItemSearchOpen(false)} className="px-4 py-2 text-sm border rounded-lg hover:bg-gray-50">취소</button>
              <button type="button" onClick={confirmItemSearch} disabled={itemSearchSelected.size === 0}
                className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
                선택 완료 ({itemSearchSelected.size}개 추가)
              </button>
            </div>
          </div>
        </div>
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
                  {(() => { const b = stageBadge(selected); return <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${b.cls}`}>{b.label}</span>; })()}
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
                    {!['DRAFT', 'PENDING', 'APPROVED'].includes(selected.status) && (
                      <div><span className="text-gray-500">확정환율:</span>{' '}
                        {selected.exchangeRate
                          ? Number(selected.exchangeRate).toFixed(4)
                          : <span className="text-orange-500 font-medium">미입력</span>}
                      </div>
                    )}
                    {selected.expectedDelivery && <div><span className="text-gray-500">납기예정:</span> {new Date(selected.expectedDelivery).toLocaleDateString('ko-KR')}</div>}
                    {selected.remarks && <div className="col-span-3"><span className="text-gray-500">비고:</span> {selected.remarks}</div>}
                  </div>

                  {selected.details && selected.details.length > 0 && (
                    <table className="w-full text-sm border rounded-lg overflow-hidden">
                      <thead className="bg-gray-50">
                        <tr>{['품목','규격','수량','단가','합계'].map(h=><th key={h} className="px-3 py-2 text-left text-xs text-gray-500">{h}</th>)}</tr>
                      </thead>
                      <tbody className="divide-y">
                        {selected.details.map(d => (
                          <tr key={d.id}>
                            <td className="px-3 py-2">{d.item?.nameKo} <span className="text-gray-400 text-xs">({d.item?.sku})</span></td>
                            <td className="px-3 py-2 text-gray-500">{d.item?.specification || '-'}</td>
                            <td className="px-3 py-2 text-right">{d.qtyOrdered} {d.unit}</td>
                            <td className="px-3 py-2 text-right">{fmtPrice(d.unitPrice)}</td>
                            <td className="px-3 py-2 text-right font-medium">{fmt(d.lineTotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {selected.invoiceAmount != null && selected.details && selected.details.length > 0 && (() => {
                    const lineSum = selected.details.reduce((s, d) => s + Number(d.lineTotal), 0);
                    const diff = Number(selected.invoiceAmount) - lineSum;
                    return (
                      <div className="bg-gray-50 rounded-lg p-3 text-sm flex flex-wrap gap-x-6 gap-y-1">
                        <span><span className="text-gray-500">라인 합계:</span> {fmtPrice(lineSum)} {selected.currency}</span>
                        <span><span className="text-gray-500">인보이스 실제금액:</span> {fmtPrice(selected.invoiceAmount)} {selected.currency}</span>
                        <span className={Math.abs(diff) < 0.005 ? 'text-gray-400' : 'text-red-600'}>
                          <span className="text-gray-500">차액(단수차):</span> {diff > 0 ? '+' : ''}{fmtPrice(diff)} {selected.currency}
                        </span>
                      </div>
                    );
                  })()}

                  {selected.approval && selected.approval.decision !== 'PENDING' && (
                    <div className="bg-gray-50 rounded-lg p-3 text-sm">
                      <strong>승인 결과:</strong> {selected.approval.decision === 'APPROVED' ? '✅ 승인' : '❌ 반려'}
                      {selected.approval.comment && <span> — {selected.approval.comment}</span>}
                    </div>
                  )}

                  {/* 액션 버튼 */}
                  <div className="flex justify-end gap-2 pt-2">
                    {selected.status === 'DRAFT' && (
                      <>
                        <button onClick={handleDelete} className="px-4 py-2 text-sm bg-red-50 text-red-600 border border-red-200 rounded-lg hover:bg-red-100">삭제</button>
                        <button onClick={openEdit} className="px-4 py-2 text-sm border rounded-lg hover:bg-gray-50">수정</button>
                        <button onClick={() => doAction('submit')} className="px-4 py-2 text-sm bg-yellow-500 text-white rounded-lg hover:bg-yellow-600">승인 요청</button>
                      </>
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
                      <button onClick={() => openRateModal('confirm')}
                        className="px-4 py-2 text-sm bg-purple-600 text-white rounded-lg hover:bg-purple-700">발주 확정</button>
                    )}
                    {/* 확정환율 소급 입력·정정 — 이미 송금/통관이 걸려 PUT 으로는 못 고치는 발주용(FP-001) */}
                    {!['DRAFT', 'PENDING', 'APPROVED'].includes(selected.status) && (
                      <button onClick={() => openRateModal('edit')}
                        className={`px-4 py-2 text-sm rounded-lg border ${selected.exchangeRate
                          ? 'border-gray-300 hover:bg-gray-50'
                          : 'border-orange-300 bg-orange-50 text-orange-700 hover:bg-orange-100'}`}>
                        {selected.exchangeRate ? '확정환율 정정' : '확정환율 입력 필요'}
                      </button>
                    )}
                    {selected.status === 'ORDERED' && (
                      <>
                        <button onClick={handleDelete} className="px-4 py-2 text-sm bg-red-50 text-red-600 border border-red-200 rounded-lg hover:bg-red-100">삭제</button>
                        <button onClick={openEdit} className="px-4 py-2 text-sm border rounded-lg hover:bg-gray-50">수정</button>
                      </>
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

      {/* 확정환율 입력 (FP-001) — 발주 확정 시 필수, 이미 확정된 발주는 소급 입력·정정 */}
      <Modal open={rateModal !== null} onClose={() => setRateModal(null)}
        title={rateModal === 'confirm' ? '발주 확정 — 확정환율 입력' : '확정환율 입력·정정'}>
        <form onSubmit={submitRate} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">
              확정환율 ({selected?.currency || 'USD'} 1당 원) *
            </label>
            <input
              type="number" step="0.0001" min="0.0001" required autoFocus
              value={rateInput}
              onChange={e => setRateInput(e.target.value)}
              placeholder="예) 1385.5"
              className="w-full border rounded px-3 py-2 text-sm"
            />
            <p className="text-xs text-gray-500 mt-1.5">
              발주(계약) 시점의 환율입니다. 이 값이 있어야 실제 송금환율과 비교해 환차손익을 산출할 수 있습니다.
            </p>
          </div>
          {rateModal === 'edit' && (
            <div className="bg-blue-50 rounded-lg p-3 text-xs text-blue-700">
              저장하면 이 발주의 원가가 자동으로 다시 계산됩니다.
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRateModal(null)} className="px-4 py-2 text-sm border rounded-lg">취소</button>
            <button type="submit" className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">
              {rateModal === 'confirm' ? '발주 확정' : '저장'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
