import { useState, useEffect, useCallback } from 'react';
import { Plus, Eye, Trash2, Upload, X, ChevronRight, Download, FileText } from 'lucide-react';
import api from '../../services/api';
import { summarizeItems, summarizeNames, itemLabels, type DetailLike } from '../../utils/itemLabel';

type ClearanceStatus = 'IN_TRANSIT' | 'AT_PORT' | 'IN_CUSTOMS' | 'CLEARED' | 'RELEASED';

interface Clearance {
  id: string;
  clearanceNo: string;
  poId: string;
  blNumber: string | null;
  invoiceNumber: string | null;
  hsCode: string | null;
  incoterms: string | null;
  customsBroker: string | null;
  status: ClearanceStatus;
  dutyAmount: string;
  vatAmount: string;
  shippingCost: string;
  insuranceCost: string;
  handlingFee: string;
  otherCost: string;
  etaDate: string | null;
  // 서버 계산값 — 통관완료 전인데 ETA 가 지난 경과일수, 그리고 대금 지급 여부(FP-005)
  etaOverdueDays?: number;
  remittancePaid?: boolean;
  clearedAt: string | null;
  remarks: string | null;
  createdAt: string;
  purchaseOrder?: {
    poNumber: string;
    currency: string;
    totalAmount: string;
    supplier: { companyName: string };
    details?: DetailLike[];
  };
  pos?: LinkedPo[];
  documents?: DocItem[];
}

interface LinkedPo {
  poId: string;
  purchaseOrder?: {
    id: string;
    poNumber: string;
    currency: string;
    totalAmount: string;
    exchangeRate: string | number | null;
    supplier?: { companyName: string };
    details?: DetailLike[];
  };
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
  status: string;
  supplier?: { companyName: string };
  clearances?: { status: string }[];
  clearancePos?: { clearance: { status: string } }[];
}

const STATUS_FLOW: ClearanceStatus[] = ['IN_TRANSIT', 'IN_CUSTOMS', 'CLEARED', 'RELEASED'];
const STATUS_LABELS: Record<ClearanceStatus, string> = {
  IN_TRANSIT: '운송중', AT_PORT: '항구도착', IN_CUSTOMS: '통관중', CLEARED: '통관완료', RELEASED: '반출완료',
};
const STATUS_COLORS: Record<ClearanceStatus, string> = {
  IN_TRANSIT: 'bg-blue-100 text-blue-800', AT_PORT: 'bg-yellow-100 text-yellow-800',
  IN_CUSTOMS: 'bg-orange-100 text-orange-800', CLEARED: 'bg-green-100 text-green-800', RELEASED: 'bg-gray-100 text-gray-700',
};

// 진행순서 탭 (운송중 -> 항구도착 -> 통관중 -> 통관완료 -> 반출완료)
// 각 통관 상태의 업무적 정의 — 중간 단계를 건너뛰면 진행 추적이 안 되므로 화면에 정의를 노출한다(FP-009).
const STATUS_HINTS: Record<ClearanceStatus, string> = {
  IN_TRANSIT: '선적 후 운송 중. B/L·ETA 가 확정된 시점.',
  AT_PORT: '국내 항구 도착, 통관 신고 전.',
  IN_CUSTOMS: '세관 신고·심사 진행 중. 관세·부가세가 확정되는 단계.',
  CLEARED: '통관 완료(수입신고 수리). 이 시점부터 관세·운임이 원가에 반영됩니다.',
  RELEASED: '보세구역 반출 완료. 입고 처리 가능 상태.',
};

const STATUS_TABS: { label: string; value: '' | ClearanceStatus }[] = [
  { label: '전체', value: '' },
  ...STATUS_FLOW.map(st => ({ label: STATUS_LABELS[st], value: st })),
];

const fmt = (n: string | number) => Number(n).toLocaleString();

// 품목 요약은 utils/itemLabel 단일 출처 — 규격을 병기해 동명 품목을 구분한다(FP-006)
const itemSummary = (details?: DetailLike[]) => summarizeItems(details, 5);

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

const EMPTY_FORM = {
  poIds: [] as string[], blNumber: '', invoiceNumber: '', hsCode: '', incoterms: 'FOB',
  customsBroker: '', accessoryCost: '', vatOnly: '', etaDate: '', remarks: '',
  // 항목별 상세입력(토글). itemized=true 면 아래 6칸이 accessoryCost/vatOnly 를 대신한다.
  itemized: false,
  dutyAmount: '', vatAmount: '', shippingCost: '', insuranceCost: '', handlingFee: '', otherCost: '',
};

// 연결 발주 요약: 대표 발주번호 + 외 N건
const poSummary = (c: Clearance) => {
  const nums = (c.pos && c.pos.length ? c.pos.map(p => p.purchaseOrder?.poNumber) : [c.purchaseOrder?.poNumber])
    .filter(Boolean) as string[];
  if (!nums.length) return '-';
  return nums.length === 1 ? nums[0] : `${nums[0]} 외 ${nums.length - 1}건`;
};

// 여러 발주의 품목 요약
const itemSummaryMulti = (c: Clearance) => {
  if (c.pos && c.pos.length) {
    return summarizeNames(c.pos.flatMap(p => itemLabels(p.purchaseOrder?.details)), 5);
  }
  return itemSummary(c.purchaseOrder?.details);
};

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
                className="text-gray-400 hover:text-blue-600 shrink-0"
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

// 이미 통관이 끝난 발주인지 — 서버 clearances.ts assertNotClearedPos() 와 같은 기준.
// 입고완료(RECEIVED/CLOSED)이거나 통관완료(CLEARED/RELEASED) 이력이 있으면 완료, 분할입고 중(PARTIAL)은 예외.
const DONE_CLEARANCE = ['CLEARED', 'RELEASED'];
function isClearanceDone(po: PurchaseOrder): boolean {
  if (po.status === 'PARTIAL') return false;
  if (['RECEIVED', 'CLOSED'].includes(po.status)) return true;
  return (po.clearances || []).some(c => DONE_CLEARANCE.includes(c.status))
    || (po.clearancePos || []).some(cp => DONE_CLEARANCE.includes(cp.clearance.status));
}

export default function ClearancesPage() {
  const [clearances, setClearances] = useState<Clearance[]>([]);
  const [orderedPOs, setOrderedPOs] = useState<PurchaseOrder[]>([]);
  const [draftPOs, setDraftPOs] = useState<PurchaseOrder[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editTarget, setEditTarget] = useState<Clearance | null>(null);
  const [detail, setDetail] = useState<Clearance | null>(null);
  const [uploadingType, setUploadingType] = useState<string | null>(null);
  const [statusTab, setStatusTab] = useState<'' | ClearanceStatus>('');
  const [costFile, setCostFile] = useState<File | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });

  // 검색어·ETA 기간 필터 (FP-014)
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = useCallback(async () => {
    const params: any = {};
    if (search.trim()) params.search = search.trim();
    if (from) params.from = from;
    if (to) params.to = to;
    const { data } = await api.get('/clearances', { params });
    setClearances(data);
  }, [search, from, to]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (showForm) {
      api.get('/orders', { params: { limit: 500 } }).then(({ data }) => {
        // 수정 중인 통관에 이미 연결된 발주는 완료 여부와 무관하게 계속 보여야 체크를 유지할 수 있다
        const linked = new Set(editTarget ? (editTarget.pos?.length ? editTarget.pos.map(p => p.poId) : [editTarget.poId]) : []);
        const pos = data.orders.filter((po: PurchaseOrder) =>
          linked.has(po.id)
          || (['ORDERED', 'PARTIAL'].includes(po.status) && !isClearanceDone(po))
        );
        setOrderedPOs(pos);
        setDraftPOs(data.orders.filter((po: PurchaseOrder) => po.status === 'DRAFT'));
      });
    }
  }, [showForm, editTarget]);

  const togglePo = (id: string) =>
    setForm(f => ({ ...f, poIds: f.poIds.includes(id) ? f.poIds.filter(x => x !== id) : [...f.poIds, id] }));

  const openCreate = () => {
    setEditTarget(null);
    setCostFile(null);
    setForm({ ...EMPTY_FORM });
    setShowForm(true);
  };

  const openEdit = (c: Clearance) => {
    setEditTarget(c);
    setCostFile(null);
    const n = (v: any) => Number(v || 0);
    const duty = n(c.dutyAmount), vat = n(c.vatAmount), ship = n(c.shippingCost);
    const ins = n(c.insuranceCost), handle = n(c.handlingFee), other = n(c.otherCost);
    const sum6 = duty + vat + ship + ins + handle + other;
    // 기타·부가세 외 계정에 값이 있으면(=예전에 항목별로 입력했거나 정정한 건) 상세모드로 연다.
    const hasBreakdown = duty > 0 || ship > 0 || ins > 0 || handle > 0;
    setForm({
      ...EMPTY_FORM,
      poIds: c.pos && c.pos.length ? c.pos.map(p => p.poId) : [c.poId],
      blNumber: c.blNumber || '',
      invoiceNumber: c.invoiceNumber || '',
      hsCode: c.hsCode || '',
      incoterms: c.incoterms || 'FOB',
      customsBroker: c.customsBroker || '',
      accessoryCost: sum6 ? String(sum6) : '',
      vatOnly: vat ? String(vat) : '',
      itemized: hasBreakdown,
      dutyAmount: duty ? String(duty) : '',
      vatAmount: vat ? String(vat) : '',
      shippingCost: ship ? String(ship) : '',
      insuranceCost: ins ? String(ins) : '',
      handlingFee: handle ? String(handle) : '',
      otherCost: other ? String(other) : '',
      etaDate: c.etaDate ? c.etaDate.slice(0, 10) : '',
      remarks: c.remarks || '',
    });
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.poIds.length === 0) {
      alert('발주서를 1개 이상 선택하세요.');
      return;
    }
    const num = (v: any) => Number(v) || 0;
    // 부가세는 매입세액 공제 대상이라 원가에서 빠진다 → 반드시 vatAmount 로 분리 저장.
    let costFields;
    if (form.itemized) {
      // 항목별 상세: 6칸을 그대로 저장.
      costFields = {
        dutyAmount: num(form.dutyAmount),
        vatAmount: num(form.vatAmount),
        shippingCost: num(form.shippingCost),
        insuranceCost: num(form.insuranceCost),
        handlingFee: num(form.handlingFee),
        otherCost: num(form.otherCost),
      };
    } else {
      // 간편: 총액에서 부가세만 빼내고 나머지는 기타에 넣는다(관세·운임·수수료는 전부 원가라 뭉쳐도 무방).
      const total = num(form.accessoryCost);
      const vat = num(form.vatOnly);
      if (vat > total) {
        alert('부가세가 총액보다 클 수 없습니다.');
        return;
      }
      costFields = {
        dutyAmount: 0,
        vatAmount: vat,
        shippingCost: 0,
        insuranceCost: 0,
        handlingFee: 0,
        otherCost: total - vat,
      };
    }
    const payload = { ...form, ...costFields };
    let clearanceId = editTarget?.id;
    if (editTarget) {
      await api.put(`/clearances/${editTarget.id}`, payload);
    } else {
      const { data } = await api.post('/clearances', payload);
      clearanceId = data.id;
    }
    // 부대비용 증빙 파일 업로드(선택)
    if (costFile && clearanceId) {
      const fd = new FormData();
      fd.append('file', costFile);
      fd.append('docType', 'DUTY_RECEIPT');
      fd.append('clearanceId', clearanceId);
      await api.post('/documents/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    }
    setShowForm(false);
    setForm({ ...EMPTY_FORM });
    setCostFile(null);
    load();
    if (detail && editTarget?.id === detail.id) {
      const { data } = await api.get(`/clearances/${detail.id}`);
      setDetail(data);
    }
  };

  const loadDetail = async (id: string) => {
    const { data } = await api.get(`/clearances/${id}`);
    setDetail(data);
  };

  const handleStatusChange = async (id: string, status: ClearanceStatus) => {
    await api.patch(`/clearances/${id}/status`, { status });
    load();
    if (detail?.id === id) loadDetail(id);
  };

  const handleDelete = async (c: Clearance) => {
    const warn = c.status === 'CLEARED'
      ? '\n\n※ 통관완료 시 자동 완료 처리된 송금 상태는 되돌려지지 않습니다.'
      : '';
    if (!confirm(`${c.clearanceNo} 통관 정보를 삭제하시겠습니까?${warn}`)) return;
    try {
      await api.delete(`/clearances/${c.id}`);
    } catch (e: any) {
      alert(e?.response?.data?.message || e?.response?.data?.error || '삭제에 실패했습니다.');
      return;
    }
    load();
    if (detail?.id === c.id) setDetail(null);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, docType: string) => {
    if (!detail || !e.target.files?.[0]) return;
    setUploadingType(docType);
    const fd = new FormData();
    fd.append('file', e.target.files[0]);
    fd.append('docType', docType);
    fd.append('clearanceId', detail.id);
    await api.post('/documents/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    await loadDetail(detail.id);
    setUploadingType(null);
    e.target.value = '';
  };

  const handleDocDelete = async (docId: string) => {
    await api.delete(`/documents/${docId}`);
    if (detail) loadDetail(detail.id);
  };

  const docsByType = (type: string) =>
    (detail?.documents || []).filter(d => d.docType === type);

  const otherDocs = (detail?.documents || []).filter(
    d => !['INVOICE', 'PACKING_LIST', 'BL'].includes(d.docType)
  );

  const totalCost = (c: Clearance) =>
    [c.dutyAmount, c.vatAmount, c.shippingCost, c.insuranceCost, c.handlingFee, c.otherCost]
      .reduce((s, v) => s + Number(v), 0);

  const filtered = statusTab ? clearances.filter(c => c.status === statusTab) : clearances;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">통관 관리</h1>
        <button onClick={openCreate}
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 text-sm">
          <Plus size={16} /> 통관 등록
        </button>
      </div>

      {/* 검색 · ETA 기간 필터 (FP-014) */}
      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <input
          value={search} onChange={e => setSearch(e.target.value)}
          placeholder="통관번호, B/L, 발주번호, 업체명 검색..."
          className="border rounded-lg px-3 py-2 text-sm w-72"
        />
        <span className="text-sm text-gray-400">ETA</span>
        <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="border rounded-lg px-3 py-2 text-sm" />
        <span className="text-gray-400">~</span>
        <input type="date" value={to} onChange={e => setTo(e.target.value)} className="border rounded-lg px-3 py-2 text-sm" />
        {(search || from || to) && (
          <button onClick={() => { setSearch(''); setFrom(''); setTo(''); }}
            className="text-sm text-gray-500 underline">초기화</button>
        )}
      </div>

      {/* ETA 초과 요약 — 대금까지 나간 지연 건은 리스크가 크므로 별도 표기(FP-005) */}
      {(() => {
        const overdue = clearances.filter(c => (c.etaOverdueDays ?? 0) > 0);
        if (!overdue.length) return null;
        const paid = overdue.filter(c => c.remittancePaid).length;
        return (
          <div className="mb-4 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5 text-sm text-red-800">
            도착예정일(ETA)이 지난 통관이 <strong>{overdue.length}건</strong> 있습니다
            {paid > 0 && <> — 이 중 <strong>{paid}건</strong>은 이미 송금이 완료된 건입니다.</>}
          </div>
        );
      })()}

      {/* 진행순서 탭 */}
      <div className="flex gap-1 mb-4 flex-wrap">
        {STATUS_TABS.map(t => {
          const count = t.value === '' ? clearances.length : clearances.filter(c => c.status === t.value).length;
          return (
            <button key={t.value} onClick={() => setStatusTab(t.value)}
              title={t.value ? STATUS_HINTS[t.value] : '전체 통관 건'}
              className={`px-4 py-2 text-sm rounded-lg ${statusTab === t.value ? 'bg-slate-900 text-white' : 'bg-white border hover:bg-gray-50'}`}>
              {t.label} <span className={statusTab === t.value ? 'text-gray-300' : 'text-gray-400'}>{count}</span>
            </button>
          );
        })}
      </div>

      {/* 목록 */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {['통관번호', '발주서', '공급업체', '품목', 'B/L번호', 'ETA', '부대비합계', '상태', ''].map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filtered.length === 0 && (
              <tr><td colSpan={9} className="px-4 py-8 text-center text-gray-400">등록된 통관 정보가 없습니다.</td></tr>
            )}
            {filtered.map(c => (
              <tr key={c.id} className={(c.etaOverdueDays ?? 0) > 0 ? 'bg-red-50 hover:bg-red-100' : 'hover:bg-gray-50'}>
                <td className="px-4 py-3 font-mono text-xs">{c.clearanceNo}</td>
                <td className="px-4 py-3 text-blue-600 font-medium">{poSummary(c)}</td>
                <td className="px-4 py-3 text-gray-600"><div className="max-w-[100px] truncate" title={c.purchaseOrder?.supplier?.companyName}>{c.purchaseOrder?.supplier?.companyName}</div></td>
                <td className="px-4 py-3 text-gray-600"><div className="max-w-[360px] whitespace-normal break-words">{itemSummaryMulti(c)}</div></td>
                <td className="px-4 py-3 text-gray-500">{c.blNumber || '-'}</td>
                <td className="px-4 py-3">
                  {c.etaDate ? (
                    <div className="flex items-center gap-1.5">
                      <span className={(c.etaOverdueDays ?? 0) > 0 ? 'text-red-600 font-medium' : 'text-gray-500'}>
                        {c.etaDate.slice(0, 10)}
                      </span>
                      {(c.etaOverdueDays ?? 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded text-xs font-medium bg-red-100 text-red-700 whitespace-nowrap">
                          +{c.etaOverdueDays}일
                        </span>
                      )}
                    </div>
                  ) : <span className="text-gray-500">-</span>}
                </td>
                <td className="px-4 py-3 text-right">₩{fmt(totalCost(c))}</td>
                <td className="px-4 py-3">
                  <span title={STATUS_HINTS[c.status]} className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[c.status]}`}>
                    {STATUS_LABELS[c.status]}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-1">
                    <button onClick={() => loadDetail(c.id)} className="p-1 text-gray-400 hover:text-blue-600" title="상세">
                      <Eye size={15} />
                    </button>
                    {c.status !== 'RELEASED' && (
                      <button onClick={() => openEdit(c)} className="p-1 text-gray-400 hover:text-yellow-600" title="수정">
                        <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                      </button>
                    )}
                    {c.status !== 'RELEASED' && (
                      <button onClick={() => handleDelete(c)} className="p-1 text-gray-400 hover:text-red-600" title="삭제">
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

      {/* 등록/수정 모달 */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold">{editTarget ? '통관 수정' : '통관 등록'}</h2>
              <button onClick={() => setShowForm(false)}><X size={20} /></button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  발주서 * <span className="text-xs font-normal text-gray-400">(여러 발주가 한 번에 통관되면 함께 선택 — 부대비용은 발주금액 비율로 자동 배분)</span>
                </label>
                <div className="border border-gray-300 rounded-lg max-h-48 overflow-y-auto divide-y divide-gray-100">
                  {orderedPOs.length === 0 && (
                    <p className="text-xs text-gray-400 px-3 py-3">통관 가능한 발주서가 없습니다.</p>
                  )}
                  {orderedPOs.map(po => (
                    <label key={po.id} className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-gray-50">
                      <input type="checkbox" checked={form.poIds.includes(po.id)} onChange={() => togglePo(po.id)} />
                      <span className="font-medium text-gray-800">{po.poNumber}</span>
                      <span className="text-gray-500">— {po.supplier?.companyName}</span>
                      <span className="ml-auto text-xs text-gray-400">{po.currency} {Number(po.totalAmount).toLocaleString()}</span>
                    </label>
                  ))}
                </div>
                {form.poIds.length > 0 && (
                  <p className="text-xs text-gray-500 mt-1">{form.poIds.length}개 발주 선택됨</p>
                )}
                <p className="text-xs text-gray-400 mt-1">통관·입고가 끝난 발주는 목록에 나오지 않습니다.</p>
                {draftPOs.length > 0 && (
                  <p className="text-xs text-amber-600 mt-1">
                    발주확정 전이라 선택할 수 없는 발주: {draftPOs.map(po => po.poNumber).join(', ')} — 발주 관리에서 먼저 발주확정하세요.
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">B/L 번호</label>
                  <input value={form.blNumber} onChange={e => setForm(f => ({ ...f, blNumber: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" placeholder="MSKU1234567" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">인보이스 번호</label>
                  <input value={form.invoiceNumber} onChange={e => setForm(f => ({ ...f, invoiceNumber: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" placeholder="INV-2026-001" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">HS 코드</label>
                  <input value={form.hsCode} onChange={e => setForm(f => ({ ...f, hsCode: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" placeholder="8471.30" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">인코텀즈</label>
                  <select value={form.incoterms} onChange={e => setForm(f => ({ ...f, incoterms: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm">
                    {['FOB', 'CIF', 'EXW', 'DDP', 'DAP', 'CFR'].map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">관세사</label>
                  <input value={form.customsBroker} onChange={e => setForm(f => ({ ...f, customsBroker: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" placeholder="한국관세법인" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">예상 도착일 (ETA)</label>
                <input type="date" value={form.etaDate} onChange={e => setForm(f => ({ ...f, etaDate: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
              </div>
              {/* 부대비용 입력 — 부가세는 원가에서 빠지므로 반드시 분리 입력한다 */}
              <div className="border border-gray-200 rounded-lg p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium text-gray-700">부대비용 (KRW)</label>
                  <button type="button"
                    onClick={() => setForm(f => ({ ...f, itemized: !f.itemized }))}
                    className="text-xs text-blue-600 hover:underline">
                    {form.itemized ? '← 간편입력(총액+부가세)' : '＋ 항목별 상세입력'}
                  </button>
                </div>

                {!form.itemized ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <span className="block text-xs text-gray-500 mb-1">총액</span>
                        <input type="number" min="0" value={form.accessoryCost}
                          onChange={e => setForm(f => ({ ...f, accessoryCost: e.target.value }))}
                          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-right" placeholder="0" />
                      </div>
                      <div>
                        <span className="block text-xs text-gray-500 mb-1">그 중 부가세</span>
                        <input type="number" min="0" value={form.vatOnly}
                          onChange={e => setForm(f => ({ ...f, vatOnly: e.target.value }))}
                          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm text-right" placeholder="0" />
                      </div>
                    </div>
                    {Number(form.accessoryCost) > 0 && (
                      <div className="text-xs text-gray-500 text-right">
                        원가반영 <strong className="text-gray-700">₩{fmt(Math.max(Number(form.accessoryCost) - Number(form.vatOnly || 0), 0))}</strong>
                        {Number(form.vatOnly) > 0 && <> · 부가세 별도 ₩{fmt(Number(form.vatOnly))}</>}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      {([
                        ['dutyAmount', '관세'], ['vatAmount', '부가세'], ['shippingCost', '운임'],
                        ['insuranceCost', '보험'], ['handlingFee', '통관수수료'], ['otherCost', '기타'],
                      ] as const).map(([key, label]) => (
                        <div key={key}>
                          <span className="block text-xs text-gray-500 mb-1">{label}{key === 'vatAmount' && <span className="text-blue-500"> (원가제외)</span>}</span>
                          <input type="number" min="0" value={(form as any)[key]}
                            onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
                            className="w-full border border-gray-300 rounded-lg px-2 py-2 text-sm text-right" placeholder="0" />
                        </div>
                      ))}
                    </div>
                    <div className="text-xs text-gray-500 text-right">
                      합계 ₩{fmt(['dutyAmount','vatAmount','shippingCost','insuranceCost','handlingFee','otherCost'].reduce((s,k)=>s+Number((form as any)[k]||0),0))}
                      {' · '}원가반영 <strong className="text-gray-700">₩{fmt(['dutyAmount','shippingCost','insuranceCost','handlingFee','otherCost'].reduce((s,k)=>s+Number((form as any)[k]||0),0))}</strong>
                    </div>
                  </>
                )}

                <div>
                  <span className="block text-xs text-gray-500 mb-1">증빙 파일</span>
                  <input type="file" onChange={e => setCostFile(e.target.files?.[0] || null)}
                    className="w-full text-sm file:mr-2 file:rounded file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm" />
                  {editTarget && <p className="text-xs text-gray-400 mt-1">선택 시 새 파일이 추가 업로드됩니다.</p>}
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">비고</label>
                <textarea rows={2} value={form.remarks} onChange={e => setForm(f => ({ ...f, remarks: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowForm(false)}
                  className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">취소</button>
                <button type="submit"
                  className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">
                  {editTarget ? '수정' : '등록'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 상세 패널 */}
      {detail && (
        <div className="fixed inset-y-0 right-0 z-40 w-96 bg-white shadow-2xl border-l border-gray-200 flex flex-col">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
            <div>
              <div className="font-semibold text-gray-900">{detail.clearanceNo}</div>
              <div className="text-xs text-gray-500 mt-0.5">{poSummary(detail)} — {detail.purchaseOrder?.supplier?.companyName}</div>
            </div>
            <button onClick={() => setDetail(null)}><X size={20} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* 상태 진행 */}
            <div>
              <div className="text-xs text-gray-500 mb-2">진행 상태</div>
              <div className="flex items-center gap-1 flex-wrap">
                {STATUS_FLOW.map((s, i) => (
                  <div key={s} className="flex items-center gap-1">
                    <button
                      onClick={() => handleStatusChange(detail.id, s)}
                      disabled={detail.status === s}
                      className={`px-2 py-1 rounded text-xs font-medium transition-colors ${
                        detail.status === s
                          ? STATUS_COLORS[s] + ' cursor-default'
                          : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                      }`}
                    >
                      {STATUS_LABELS[s]}
                    </button>
                    {i < STATUS_FLOW.length - 1 && <ChevronRight size={12} className="text-gray-300" />}
                  </div>
                ))}
              </div>
            </div>

            {/* 정보 */}
            <div className="grid grid-cols-2 gap-2">
              {[
                ['B/L 번호', detail.blNumber || '-'],
                ['인보이스', detail.invoiceNumber || '-'],
                ['HS 코드', detail.hsCode || '-'],
                ['인코텀즈', detail.incoterms || '-'],
                ['관세사', detail.customsBroker || '-'],
                ['ETA', detail.etaDate ? detail.etaDate.slice(0, 10) : '-'],
                ['통관완료일', detail.clearedAt ? detail.clearedAt.slice(0, 10) : '-'],
              ].map(([label, value]) => (
                <div key={label} className="bg-gray-50 rounded-lg p-2.5">
                  <div className="text-xs text-gray-500 mb-0.5">{label}</div>
                  <div className="text-sm font-medium text-gray-900">{value}</div>
                </div>
              ))}
            </div>

            {/* 연결 발주 (묶음 통관) */}
            {detail.pos && detail.pos.length > 0 && (() => {
              const weights = detail.pos.map(p => Number(p.purchaseOrder?.totalAmount || 0) * (Number(p.purchaseOrder?.exchangeRate) || 1));
              const sumW = weights.reduce((s, w) => s + w, 0);
              return (
                <div className="bg-gray-50 rounded-lg p-3">
                  <div className="text-xs font-medium text-gray-700 mb-2">
                    연결 발주 ({detail.pos.length}건){detail.pos.length > 1 && ' · 부대비용 배분비율'}
                  </div>
                  <div className="space-y-1">
                    {detail.pos.map((p, i) => (
                      <div key={p.poId} className="flex justify-between text-sm">
                        <span className="text-blue-600 font-medium">
                          {p.purchaseOrder?.poNumber}
                          <span className="text-gray-400 font-normal"> — {p.purchaseOrder?.supplier?.companyName}</span>
                        </span>
                        {detail.pos!.length > 1 && (
                          <span className="text-gray-600">{sumW > 0 ? Math.round((weights[i] / sumW) * 100) : Math.round(100 / detail.pos!.length)}%</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* 부대비용 */}
            <div className="bg-gray-50 rounded-lg p-3">
              <div className="text-xs font-medium text-gray-700 mb-2">부대비용 (KRW, 통관 전체)</div>
              <div className="space-y-1">
                {[
                  ['관세', detail.dutyAmount], ['부가세', detail.vatAmount], ['운임', detail.shippingCost],
                  ['보험료', detail.insuranceCost], ['통관수수료', detail.handlingFee], ['기타', detail.otherCost],
                ].map(([label, value]) => (
                  Number(value) > 0 && (
                    <div key={label as string} className="flex justify-between text-sm">
                      <span className="text-gray-600">{label}</span>
                      <span className="font-medium">₩{fmt(value as string)}</span>
                    </div>
                  )
                ))}
                <div className="flex justify-between text-sm font-semibold border-t border-gray-200 pt-1 mt-1">
                  <span>합계</span>
                  <span className="text-blue-700">₩{fmt(totalCost(detail))}</span>
                </div>
              </div>
            </div>

            {detail.remarks && (
              <div className="bg-gray-50 rounded-lg p-3">
                <div className="text-xs text-gray-500 mb-0.5">비고</div>
                <div className="text-sm text-gray-700">{detail.remarks}</div>
              </div>
            )}

            {/* 첨부 서류 */}
            <div>
              <div className="text-sm font-semibold text-gray-700 mb-2">첨부 서류</div>
              <div className="space-y-2">
                <DocSection
                  title="인보이스 (Invoice)"
                  docType="INVOICE"
                  docs={docsByType('INVOICE')}
                  uploading={uploadingType === 'INVOICE'}
                  onUpload={handleFileUpload}
                  onDelete={handleDocDelete}
                />
                <DocSection
                  title="패킹리스트 (Packing List)"
                  docType="PACKING_LIST"
                  docs={docsByType('PACKING_LIST')}
                  uploading={uploadingType === 'PACKING_LIST'}
                  onUpload={handleFileUpload}
                  onDelete={handleDocDelete}
                />
                <DocSection
                  title="BL (Bill of Lading)"
                  docType="BL"
                  docs={docsByType('BL')}
                  uploading={uploadingType === 'BL'}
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

          {detail.status !== 'RELEASED' && (
            <div className="px-5 py-3 border-t border-gray-200 flex gap-2">
              <button onClick={() => openEdit(detail)}
                className="flex-1 text-sm text-blue-600 border border-blue-300 rounded-lg py-2 hover:bg-blue-50">수정</button>
              <button onClick={() => handleDelete(detail)}
                className="flex-1 text-sm text-red-600 border border-red-300 rounded-lg py-2 hover:bg-red-50">삭제</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
