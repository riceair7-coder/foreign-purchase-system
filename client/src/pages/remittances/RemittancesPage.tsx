import { useState, useEffect, useCallback, useMemo } from 'react';
import { Plus, CheckCircle, Eye, Trash2, Upload, X, Download, FileText, Pencil } from 'lucide-react';
import api from '../../services/api';
import { payableAmount, isRemitted, fullTolerance } from '../../utils/remittance';
import { summarizeItems, itemsTitle, type DetailLike } from '../../utils/itemLabel';

type RemittanceType = 'TT' | 'LC' | 'DP';
type RemittanceStatus = 'PENDING' | 'COMPLETED' | 'CONFIRMED';

interface Remittance {
  id: string;
  remittanceNo: string;
  poId: string;
  type: RemittanceType;
  currency: string;
  amount: string;
  exchangeRate: string;
  krwAmount: string;
  remittanceFee?: string;
  cableFee?: string;
  overseasFee?: string;
  otherFee?: string;
  bankName: string | null;
  bankRef: string | null;
  remittedAt: string;
  status: RemittanceStatus;
  remarks: string | null;
  createdAt: string;
  purchaseOrder?: {
    poNumber: string;
    supplier: { companyName: string };
    details?: DetailLike[];
  };
  documents?: DocItem[];
}

interface DocItem {
  id: string;
  fileName: string;
  fileSize: number;
  docType: string;
  mimeType: string;
  createdAt: string;
}

interface PurchaseOrder {
  id: string;
  poNumber: string;
  currency: string;
  totalAmount: string;
  invoiceAmount?: string | null;
  status?: string;
  supplier?: { companyName: string };
}

const PO_STATUS_LABELS: Record<string, string> = {
  DRAFT: '작성중', PENDING: '승인대기', APPROVED: '승인완료', ORDERED: '발주확정',
  PARTIAL: '부분입고', RECEIVED: '입고완료', CLOSED: '마감',
};

const TYPE_LABELS: Record<RemittanceType, string> = { TT: '전신환(T/T)', LC: '신용장(L/C)', DP: '추심결제(D/P)' };
const STATUS_COLORS: Record<RemittanceStatus, string> = {
  PENDING: 'bg-yellow-100 text-yellow-800',
  COMPLETED: 'bg-blue-100 text-blue-800',
  CONFIRMED: 'bg-green-100 text-green-800',
};
const STATUS_LABELS: Record<RemittanceStatus, string> = { PENDING: '대기', COMPLETED: '송금완료', CONFIRMED: '입금확인' };

// 각 상태의 업무적 정의 — '완료'와 '확인'의 차이가 화면에 드러나지 않아 혼선이 있었다(FP-009).
const STATUS_HINTS: Record<RemittanceStatus, string> = {
  PENDING: '송금 등록만 된 상태. 아직 은행 이체 전이며 원가(실효환율)에 반영되지 않습니다.',
  COMPLETED: '은행 이체가 실행된 상태. 이 시점부터 실효환율·은행수수료가 원가에 반영됩니다.',
  CONFIRMED: '거래처 입금까지 확인된 최종 상태.',
};

// 진행순서 탭 (대기 -> 송금완료 -> 입금확인)
const STATUS_TABS: { label: string; value: '' | RemittanceStatus; hint?: string }[] = [
  { label: '전체', value: '' },
  { label: STATUS_LABELS.PENDING, value: 'PENDING', hint: STATUS_HINTS.PENDING },
  { label: STATUS_LABELS.COMPLETED, value: 'COMPLETED', hint: STATUS_HINTS.COMPLETED },
  { label: STATUS_LABELS.CONFIRMED, value: 'CONFIRMED', hint: STATUS_HINTS.CONFIRMED },
];

const fmt = (n: string | number) => Number(n).toLocaleString();
// 적용환율 — 소수 둘째자리까지 (FP-012)
const fmtRate = (n?: string | number | null) =>
  n == null ? '-' : Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// 품목 요약은 utils/itemLabel 단일 출처 — 규격을 병기해 동명 품목을 구분한다(FP-006)
const itemSummary = (details?: DetailLike[]) => summarizeItems(details, 2);

// 송금 수수료 합계 / 총 송금비용(원화환산 + 수수료)
const remitFeeTotal = (r: { remittanceFee?: string; cableFee?: string; overseasFee?: string; otherFee?: string }) =>
  (Number(r.remittanceFee) || 0) + (Number(r.cableFee) || 0) + (Number(r.overseasFee) || 0) + (Number(r.otherFee) || 0);
const remitTotalCost = (r: { krwAmount?: string; remittanceFee?: string; cableFee?: string; overseasFee?: string; otherFee?: string }) =>
  (Number(r.krwAmount) || 0) + remitFeeTotal(r);

const isViewable = (mimeType: string) =>
  mimeType.startsWith('image/') || mimeType === 'application/pdf';

// 첨부파일 열기/다운로드는 인증 토큰이 필요하고 API가 /foreignpurchase/api 에 마운트돼 있어
// 평범한 <a href> 로는 접근 불가(401·경로오류). axios(api) 로 blob 을 받아 처리한다.
async function openDoc(doc: { id: string; fileName: string; mimeType: string }) {
  // 브라우저에서 미리보기 가능한 형식(PDF·이미지)만 새 탭으로 열고,
  // 엑셀·워드 등은 미리보기가 안 되므로 정상 파일명으로 다운로드한다.
  if (!isViewable(doc.mimeType)) {
    await downloadDoc(doc);
    return;
  }
  try {
    const res = await api.get(`/documents/${doc.id}/view`, { responseType: 'blob' });
    const url = URL.createObjectURL(new Blob([res.data], { type: doc.mimeType }));
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch {
    alert('파일을 열 수 없습니다.');
  }
}

async function downloadDoc(doc: { id: string; fileName: string }) {
  try {
    const res = await api.get(`/documents/${doc.id}/download`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch {
    alert('파일을 다운로드할 수 없습니다.');
  }
}

interface DocSectionProps {
  title: string;
  docType: string;
  docs: DocItem[];
  uploading: boolean;
  onUpload: (e: React.ChangeEvent<HTMLInputElement>, docType: string) => void;
  onDelete: (id: string) => void;
}

function DocSection({ title, docType, docs, uploading, onUpload, onDelete }: DocSectionProps) {
  return (
    <div className="border border-gray-200 rounded-lg overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2 bg-gray-50 border-b border-gray-200">
        <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">{title}</span>
        <label className="flex items-center gap-1 text-xs text-blue-600 cursor-pointer hover:text-blue-700">
          <Upload size={12} />
          {uploading ? '업로드 중...' : '업로드'}
          <input
            type="file"
            className="hidden"
            onChange={e => onUpload(e, docType)}
            disabled={uploading}
            accept=".pdf,.jpg,.jpeg,.png,.xlsx,.docx"
          />
        </label>
      </div>
      {docs.length === 0 ? (
        <p className="text-xs text-gray-400 px-3 py-3">파일 없음</p>
      ) : (
        <div className="divide-y divide-gray-100">
          {docs.map(doc => (
            <div key={doc.id} className="flex items-center gap-2 px-3 py-2">
              <FileText size={14} className="text-gray-400 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium text-gray-800 truncate">{doc.fileName}</div>
                <div className="text-xs text-gray-400">{(doc.fileSize / 1024).toFixed(1)} KB</div>
              </div>
              <button
                type="button"
                onClick={() => openDoc(doc)}
                className="text-xs text-green-600 hover:underline shrink-0"
              >
                열기
              </button>
              <button
                type="button"
                onClick={() => downloadDoc(doc)}
                className="text-xs text-blue-600 hover:underline shrink-0"
              >
                <Download size={13} />
              </button>
              <button onClick={() => onDelete(doc.id)} className="text-gray-400 hover:text-red-500 shrink-0">
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function RemittancesPage() {
  const [remittances, setRemittances] = useState<Remittance[]>([]);
  const [orderedPOs, setOrderedPOs] = useState<PurchaseOrder[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Remittance | null>(null);
  const [uploadingType, setUploadingType] = useState<string | null>(null);
  const [statusTab, setStatusTab] = useState<'' | RemittanceStatus>('');
  // 검색어·송금일 기간 필터 (FP-014)
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [form, setForm] = useState({
    poId: '',
    type: 'TT' as RemittanceType,
    currency: 'USD',
    amount: '',
    exchangeRate: '',
    remittanceFee: '',
    cableFee: '',
    overseasFee: '',
    otherFee: '',
    bankName: '',
    bankRef: '',
    remittedAt: new Date().toISOString().slice(0, 10),
    remarks: '',
  });

  const load = useCallback(async () => {
    const params: any = {};
    if (search.trim()) params.search = search.trim();
    if (from) params.from = from;
    if (to) params.to = to;
    const { data } = await api.get('/remittances', { params });
    setRemittances(data);
  }, [search, from, to]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (showForm) {
      // /orders 는 { orders, total } 페이지네이션 응답. 전체 발주서를 송금 대상으로 선택 가능.
      api.get('/orders', { params: { limit: 500 } }).then(({ data }) => {
        const list: (PurchaseOrder & { status: string })[] = Array.isArray(data) ? data : (data.orders || []);
        setOrderedPOs(list);
        if (list.length > 0 && !form.poId && !editingId) {
          const po = list[0];
          setForm(f => ({ ...f, poId: po.id, currency: (po as any).currency || 'USD' }));
        }
      });
    }
  }, [showForm]);

  const openCreate = () => {
    setEditingId(null);
    setForm({ poId: '', type: 'TT', currency: 'USD', amount: '', exchangeRate: '', remittanceFee: '', cableFee: '', overseasFee: '', otherFee: '', bankName: '', bankRef: '', remittedAt: new Date().toISOString().slice(0, 10), remarks: '' });
    setShowForm(true);
  };

  const openEdit = (r: Remittance) => {
    setEditingId(r.id);
    setForm({
      poId: r.poId,
      type: r.type,
      currency: r.currency,
      amount: String(r.amount ?? ''),
      exchangeRate: String(r.exchangeRate ?? ''),
      remittanceFee: r.remittanceFee && Number(r.remittanceFee) ? String(r.remittanceFee) : '',
      cableFee: r.cableFee && Number(r.cableFee) ? String(r.cableFee) : '',
      overseasFee: r.overseasFee && Number(r.overseasFee) ? String(r.overseasFee) : '',
      otherFee: r.otherFee && Number(r.otherFee) ? String(r.otherFee) : '',
      bankName: r.bankName || '',
      bankRef: r.bankRef || '',
      remittedAt: r.remittedAt.slice(0, 10),
      remarks: r.remarks || '',
    });
    setDetailId(null);
    setShowForm(true);
  };

  const closeForm = () => { setShowForm(false); setEditingId(null); };

  const handlePoChange = (poId: string) => {
    const po = orderedPOs.find(p => p.id === poId);
    setForm(f => ({ ...f, poId, currency: po?.currency || 'USD' }));
  };

  const krwPreview = form.amount && form.exchangeRate
    ? Math.round(Number(form.amount) * Number(form.exchangeRate))
    : null;

  // 분할 송금(선금 30% → 잔금 70%) 안내.
  // 잔여액은 '이미 등록된 송금'(PENDING 포함) 기준으로 계산한다 — 중복 입력을 막는 게 목적이라
  // 원가 반영 기준(COMPLETED/CONFIRMED)과 일부러 다르게 둔다.
  const selectedPo = orderedPOs.find(p => p.id === form.poId) || null;
  const splitInfo = useMemo(() => {
    if (!selectedPo) return null;
    const others = remittances.filter(r => r.poId === selectedPo.id && r.id !== editingId);
    const payable = payableAmount(selectedPo);
    const already = others.reduce((s, r) => s + Number(r.amount || 0), 0);
    const pendingCount = others.filter(r => !isRemitted(r.status)).length;
    const entered = Number(form.amount) || 0;
    const after = already + entered;
    return {
      payable,
      already,
      pendingCount,
      count: others.length,
      remaining: payable > 0 ? Math.max(payable - already, 0) : 0,
      after,
      isOver: payable > 0 && after > payable + fullTolerance(payable),
      percent: payable > 0 && entered > 0 ? (entered / payable) * 100 : 0,
    };
  }, [selectedPo, remittances, editingId, form.amount]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // 초과 송금은 막지 않고 확인만 받는다(환차·수수료로 실제 초과가 생길 수 있음).
    if (splitInfo?.isOver) {
      const ok = confirm(
        `송금 합계가 송금 대상액(${fmt(splitInfo.payable)})을 ${fmt(splitInfo.after - splitInfo.payable)} 초과합니다.\n계속 등록하시겠습니까?`
      );
      if (!ok) return;
    }
    if (editingId) {
      await api.put(`/remittances/${editingId}`, form);
    } else {
      await api.post('/remittances', form);
    }
    setShowForm(false);
    setEditingId(null);
    setForm({ poId: '', type: 'TT', currency: 'USD', amount: '', exchangeRate: '', remittanceFee: '', cableFee: '', overseasFee: '', otherFee: '', bankName: '', bankRef: '', remittedAt: new Date().toISOString().slice(0, 10), remarks: '' });
    load();
  };

  const loadDetail = async (id: string) => {
    setDetailId(id);
    const { data } = await api.get(`/remittances/${id}`);
    setDetail(data);
  };

  const handleComplete = async (id: string) => {
    await api.post(`/remittances/${id}/complete`);
    load();
    if (detailId === id) loadDetail(id);
  };

  const handleConfirm = async (id: string) => {
    await api.post(`/remittances/${id}/confirm`);
    load();
    if (detailId === id) loadDetail(id);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('삭제하시겠습니까?')) return;
    await api.delete(`/remittances/${id}`);
    load();
    if (detailId === id) { setDetailId(null); setDetail(null); }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, docType: string) => {
    if (!detailId || !e.target.files?.[0]) return;
    setUploadingType(docType);
    const fd = new FormData();
    fd.append('file', e.target.files[0]);
    fd.append('docType', docType);
    fd.append('remittanceId', detailId);
    await api.post('/documents/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    await loadDetail(detailId);
    setUploadingType(null);
    e.target.value = '';
  };

  const handleDocDelete = async (docId: string) => {
    await api.delete(`/documents/${docId}`);
    if (detailId) loadDetail(detailId);
  };

  const docsByType = (type: string) =>
    (detail?.documents || []).filter(d => d.docType === type);

  const otherDocs = (detail?.documents || []).filter(
    d => !['REMITTANCE_SLIP', 'INVOICE'].includes(d.docType)
  );

  const filtered = statusTab ? remittances.filter(r => r.status === statusTab) : remittances;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">송금 관리</h1>
        <button
          onClick={openCreate}
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 text-sm"
        >
          <Plus size={16} /> 송금 등록
        </button>
      </div>

      {/* 검색 · 송금일 기간 필터 (FP-014) */}
      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <input
          value={search} onChange={e => setSearch(e.target.value)}
          placeholder="송금번호, 발주번호, 업체명, 은행참조 검색..."
          className="border rounded-lg px-3 py-2 text-sm w-72"
        />
        <span className="text-sm text-gray-400">송금일</span>
        <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="border rounded-lg px-3 py-2 text-sm" />
        <span className="text-gray-400">~</span>
        <input type="date" value={to} onChange={e => setTo(e.target.value)} className="border rounded-lg px-3 py-2 text-sm" />
        {(search || from || to) && (
          <button onClick={() => { setSearch(''); setFrom(''); setTo(''); }}
            className="text-sm text-gray-500 underline">초기화</button>
        )}
      </div>

      {/* 진행순서 탭 */}
      <div className="flex gap-1 mb-4">
        {STATUS_TABS.map(t => {
          const count = t.value === '' ? remittances.length : remittances.filter(r => r.status === t.value).length;
          return (
            <button key={t.value} onClick={() => setStatusTab(t.value)}
              title={t.hint}
              className={`px-4 py-2 text-sm rounded-lg ${statusTab === t.value ? 'bg-slate-900 text-white' : 'bg-white border hover:bg-gray-50'}`}>
              {t.label} <span className={statusTab === t.value ? 'text-gray-300' : 'text-gray-400'}>{count}</span>
            </button>
          );
        })}
      </div>

      {/* 목록 */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {['송금번호', '발주서', '공급업체', '품목', '구분', '통화', '금액', '적용환율', '원화금액', '총 송금비용', '송금일', '상태', ''].map(h => (
                <th key={h} className="px-2.5 py-2 whitespace-nowrap text-left text-xs font-medium text-gray-500 uppercase">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filtered.length === 0 && (
              <tr><td colSpan={13} className="px-4 py-8 text-center text-gray-400">등록된 송금 정보가 없습니다.</td></tr>
            )}
            {filtered.map(r => (
              <tr key={r.id} className="hover:bg-gray-50">
                <td className="px-2.5 py-2 whitespace-nowrap font-mono text-xs">{r.remittanceNo}</td>
                <td className="px-2.5 py-2 whitespace-nowrap text-blue-600 font-medium">{r.purchaseOrder?.poNumber}</td>
                <td className="px-2.5 py-2 whitespace-nowrap text-gray-600">
                  <div className="max-w-[120px] truncate" title={r.purchaseOrder?.supplier?.companyName}>{r.purchaseOrder?.supplier?.companyName}</div>
                </td>
                <td className="px-2.5 py-2 whitespace-nowrap text-gray-600">
                  <div className="max-w-[200px] truncate" title={itemsTitle(r.purchaseOrder?.details)}>{itemSummary(r.purchaseOrder?.details)}</div>
                </td>
                <td className="px-2.5 py-2 whitespace-nowrap">{TYPE_LABELS[r.type]}</td>
                <td className="px-2.5 py-2 whitespace-nowrap text-gray-500">{r.currency}</td>
                <td className="px-2.5 py-2 whitespace-nowrap text-right">{fmt(r.amount)}</td>
                {/* 적용환율 — 원화금액 ÷ 외화금액을 수기 계산하지 않아도 되게 노출(FP-012) */}
                <td className="px-2.5 py-2 whitespace-nowrap text-right text-gray-700">{fmtRate(r.exchangeRate)}</td>
                <td className="px-2.5 py-2 whitespace-nowrap text-right">₩{fmt(r.krwAmount)}</td>
                <td className="px-2.5 py-2 whitespace-nowrap text-right font-medium">₩{fmt(remitTotalCost(r))}</td>
                <td className="px-2.5 py-2 whitespace-nowrap text-gray-500">{r.remittedAt.slice(0, 10)}</td>
                <td className="px-2.5 py-2 whitespace-nowrap">
                  <span title={STATUS_HINTS[r.status]} className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[r.status]}`}>
                    {STATUS_LABELS[r.status]}
                  </span>
                </td>
                <td className="px-2.5 py-2 whitespace-nowrap">
                  <div className="flex items-center gap-1">
                    <button onClick={() => loadDetail(r.id)} className="p-1 text-gray-400 hover:text-blue-600" title="상세">
                      <Eye size={15} />
                    </button>
                    <button onClick={() => openEdit(r)} className="p-1 text-gray-400 hover:text-blue-600" title="수정">
                      <Pencil size={15} />
                    </button>
                    {r.status === 'PENDING' && (
                      <button onClick={() => handleComplete(r.id)} className="p-1 text-gray-400 hover:text-green-600" title="완료 처리">
                        <CheckCircle size={15} />
                      </button>
                    )}
                    {r.status === 'COMPLETED' && (
                      <button onClick={() => handleConfirm(r.id)} className="p-1 text-gray-400 hover:text-green-600" title="확인 처리">
                        <CheckCircle size={15} />
                      </button>
                    )}
                    {r.status === 'PENDING' && (
                      <button onClick={() => handleDelete(r.id)} className="p-1 text-gray-400 hover:text-red-600" title="삭제">
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 등록 모달 */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold">{editingId ? '송금 수정' : '송금 등록'}</h2>
              <button onClick={closeForm}><X size={20} /></button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">발주서 *</label>
                <select
                  required
                  value={form.poId}
                  onChange={e => handlePoChange(e.target.value)}
                  disabled={!!editingId}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm disabled:bg-gray-100 disabled:text-gray-500"
                >
                  <option value="">선택...</option>
                  {orderedPOs.map(po => (
                    <option key={po.id} value={po.id}>
                      [{PO_STATUS_LABELS[po.status || ''] || po.status}] {po.poNumber} — {po.supplier?.companyName} ({po.currency} {fmt(po.totalAmount)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">구분 *</label>
                  <select
                    value={form.type}
                    onChange={e => setForm(f => ({ ...f, type: e.target.value as RemittanceType }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="TT">전신환 (T/T)</option>
                    <option value="LC">신용장 (L/C)</option>
                    <option value="DP">추심결제 (D/P)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">통화</label>
                  <select
                    value={form.currency}
                    onChange={e => setForm(f => ({ ...f, currency: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  >
                    {['USD', 'EUR', 'JPY', 'CNY'].map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">송금금액 *</label>
                  <input
                    required type="number" step="0.01" min="0"
                    value={form.amount}
                    onChange={e => setForm(f => ({ ...f, amount: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">환율 *</label>
                  <input
                    required type="number" step="0.0001" min="0"
                    value={form.exchangeRate}
                    onChange={e => setForm(f => ({ ...f, exchangeRate: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                    placeholder="1350.0000"
                  />
                </div>
              </div>
              {krwPreview !== null && (
                <div className="bg-blue-50 rounded-lg px-3 py-2 text-sm text-blue-700">
                  원화 환산: <strong>₩{fmt(krwPreview)}</strong>
                  {splitInfo && splitInfo.percent > 0 && (
                    <span className="ml-2 text-blue-500">(발주 대비 {splitInfo.percent.toFixed(1)}%)</span>
                  )}
                </div>
              )}

              {/* 분할 송금 잔여 안내 */}
              {splitInfo && splitInfo.payable > 0 && (
                <div className={`rounded-lg px-3 py-2 text-sm space-y-1 ${splitInfo.isOver ? 'bg-red-50 text-red-700' : 'bg-gray-50 text-gray-700'}`}>
                  <div className="flex justify-between">
                    <span>송금 대상액</span>
                    <strong>{selectedPo?.currency} {fmt(splitInfo.payable)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>기등록 송금 {splitInfo.count > 0 && `(${splitInfo.count}건${splitInfo.pendingCount > 0 ? `, 대기 ${splitInfo.pendingCount}건` : ''})`}</span>
                    <span>{selectedPo?.currency} {fmt(splitInfo.already)}</span>
                  </div>
                  <div className="flex justify-between border-t border-gray-200 pt-1">
                    <span>이번 입력 제외 잔여</span>
                    <strong>{selectedPo?.currency} {fmt(splitInfo.remaining)}</strong>
                  </div>
                  {splitInfo.isOver && (
                    <div className="pt-1 font-medium">
                      ⚠ 합계 {fmt(splitInfo.after)} 가 송금 대상액을 {fmt(splitInfo.after - splitInfo.payable)} 초과합니다.
                    </div>
                  )}
                </div>
              )}

              {/* 은행 수수료 (KRW) */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">은행 수수료 (원)</label>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="block text-xs text-gray-500 mb-1">송금수수료</span>
                    <input type="number" min="0" step="1" value={form.remittanceFee}
                      onChange={e => setForm(f => ({ ...f, remittanceFee: e.target.value }))}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-right" placeholder="0" />
                  </div>
                  <div>
                    <span className="block text-xs text-gray-500 mb-1">전신료</span>
                    <input type="number" min="0" step="1" value={form.cableFee}
                      onChange={e => setForm(f => ({ ...f, cableFee: e.target.value }))}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-right" placeholder="0" />
                  </div>
                  <div>
                    <span className="block text-xs text-gray-500 mb-1">해외/중계수수료</span>
                    <input type="number" min="0" step="1" value={form.overseasFee}
                      onChange={e => setForm(f => ({ ...f, overseasFee: e.target.value }))}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-right" placeholder="0" />
                  </div>
                  <div>
                    <span className="block text-xs text-gray-500 mb-1">기타수수료</span>
                    <input type="number" min="0" step="1" value={form.otherFee}
                      onChange={e => setForm(f => ({ ...f, otherFee: e.target.value }))}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-right" placeholder="0" />
                  </div>
                </div>
              </div>

              {(() => {
                const feeTotal = (Number(form.remittanceFee) || 0) + (Number(form.cableFee) || 0) + (Number(form.overseasFee) || 0) + (Number(form.otherFee) || 0);
                if (feeTotal === 0 && krwPreview === null) return null;
                return (
                  <div className="bg-gray-50 rounded-lg px-3 py-2 text-sm flex justify-between">
                    <span className="text-gray-600">수수료 합계 ₩{fmt(feeTotal)}</span>
                    <span className="font-semibold text-gray-900">총 송금비용 ₩{fmt((krwPreview || 0) + feeTotal)}</span>
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">은행명</label>
                  <input value={form.bankName} onChange={e => setForm(f => ({ ...f, bankName: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" placeholder="하나은행" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">은행 참조번호</label>
                  <input value={form.bankRef} onChange={e => setForm(f => ({ ...f, bankRef: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" placeholder="REF-12345" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">송금일 *</label>
                <input required type="date" value={form.remittedAt}
                  onChange={e => setForm(f => ({ ...f, remittedAt: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">비고</label>
                <textarea rows={2} value={form.remarks}
                  onChange={e => setForm(f => ({ ...f, remarks: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={closeForm}
                  className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">취소</button>
                <button type="submit"
                  className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">{editingId ? '수정' : '등록'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 상세 패널 */}
      {detailId && detail && (
        <div className="fixed inset-y-0 right-0 z-40 w-96 bg-white shadow-2xl border-l border-gray-200 flex flex-col">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
            <div>
              <div className="font-semibold text-gray-900">{detail.remittanceNo}</div>
              <div className="text-xs text-gray-500 mt-0.5">{detail.purchaseOrder?.poNumber} — {detail.purchaseOrder?.supplier?.companyName}</div>
            </div>
            <button onClick={() => { setDetailId(null); setDetail(null); }}><X size={20} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* 상태 */}
            <div className="flex items-center gap-2">
              <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${STATUS_COLORS[detail.status]}`}>
                {STATUS_LABELS[detail.status]}
              </span>
              <button onClick={() => openEdit(detail)}
                className="text-xs text-blue-600 border border-blue-300 px-2.5 py-1 rounded-full hover:bg-blue-50">수정</button>
              {detail.status === 'PENDING' && (
                <button onClick={() => handleComplete(detail.id)}
                  className="text-xs text-green-600 border border-green-300 px-2.5 py-1 rounded-full hover:bg-green-50">완료 처리</button>
              )}
              {detail.status === 'COMPLETED' && (
                <button onClick={() => handleConfirm(detail.id)}
                  className="text-xs text-blue-600 border border-blue-300 px-2.5 py-1 rounded-full hover:bg-blue-50">확인 처리</button>
              )}
            </div>

            {/* 정보 그리드 */}
            <div className="grid grid-cols-2 gap-3">
              {[
                ['구분', TYPE_LABELS[detail.type]],
                ['통화', detail.currency],
                ['송금금액', `${detail.currency} ${fmt(detail.amount)}`],
                ['환율', Number(detail.exchangeRate).toFixed(4)],
                ['원화금액', `₩${fmt(detail.krwAmount)}`],
                ['송금수수료', `₩${fmt(detail.remittanceFee || 0)}`],
                ['전신료', `₩${fmt(detail.cableFee || 0)}`],
                ['해외/중계수수료', `₩${fmt(detail.overseasFee || 0)}`],
                ['기타수수료', `₩${fmt(detail.otherFee || 0)}`],
                ['송금일', detail.remittedAt.slice(0, 10)],
                ['은행명', detail.bankName || '-'],
                ['참조번호', detail.bankRef || '-'],
              ].map(([label, value]) => (
                <div key={label} className="bg-gray-50 rounded-lg p-3">
                  <div className="text-xs text-gray-500 mb-0.5">{label}</div>
                  <div className="text-sm font-medium text-gray-900">{value}</div>
                </div>
              ))}
            </div>

            {(() => {
              const feeTotal = (Number(detail.remittanceFee) || 0) + (Number(detail.cableFee) || 0) + (Number(detail.overseasFee) || 0) + (Number(detail.otherFee) || 0);
              return (
                <div className="bg-blue-50 rounded-lg p-3 mt-3 flex justify-between text-sm">
                  <span className="text-gray-600">수수료 합계 ₩{fmt(feeTotal)}</span>
                  <span className="font-semibold text-blue-700">총 송금비용 ₩{fmt((Number(detail.krwAmount) || 0) + feeTotal)}</span>
                </div>
              );
            })()}

            {detail.remarks && (
              <div className="bg-gray-50 rounded-lg p-3">
                <div className="text-xs text-gray-500 mb-0.5">비고</div>
                <div className="text-sm text-gray-700">{detail.remarks}</div>
              </div>
            )}

            {/* 송금증 */}
            <div>
              <div className="text-sm font-semibold text-gray-700 mb-2">첨부 서류</div>
              <div className="space-y-2">
                <DocSection
                  title="송금증 (Remittance Slip)"
                  docType="REMITTANCE_SLIP"
                  docs={docsByType('REMITTANCE_SLIP')}
                  uploading={uploadingType === 'REMITTANCE_SLIP'}
                  onUpload={handleFileUpload}
                  onDelete={handleDocDelete}
                />
                <DocSection
                  title="인보이스 (Invoice)"
                  docType="INVOICE"
                  docs={docsByType('INVOICE')}
                  uploading={uploadingType === 'INVOICE'}
                  onUpload={handleFileUpload}
                  onDelete={handleDocDelete}
                />
                <DocSection
                  title="기타 문서"
                  docType="OTHER"
                  docs={otherDocs}
                  uploading={uploadingType === 'OTHER'}
                  onUpload={handleFileUpload}
                  onDelete={handleDocDelete}
                />
              </div>
            </div>
          </div>
          {detail.status === 'PENDING' && (
            <div className="px-5 py-3 border-t border-gray-200">
              <button onClick={() => handleDelete(detail.id)}
                className="w-full text-sm text-red-600 border border-red-300 rounded-lg py-2 hover:bg-red-50">삭제</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
