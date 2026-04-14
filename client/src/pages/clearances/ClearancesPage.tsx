import { useState, useEffect, useCallback } from 'react';
import { Plus, Eye, Trash2, Upload, X, ChevronRight } from 'lucide-react';
import api from '../../services/api';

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
  clearedAt: string | null;
  remarks: string | null;
  createdAt: string;
  purchaseOrder?: {
    poNumber: string;
    currency: string;
    totalAmount: string;
    supplier: { companyName: string };
  };
  documents?: DocItem[];
}

interface DocItem {
  id: string;
  fileName: string;
  fileSize: number;
  docType: string;
  createdAt: string;
}

interface PurchaseOrder {
  id: string;
  poNumber: string;
  currency: string;
  totalAmount: string;
  status: string;
  supplier?: { companyName: string };
}

const STATUS_FLOW: ClearanceStatus[] = ['IN_TRANSIT', 'AT_PORT', 'IN_CUSTOMS', 'CLEARED', 'RELEASED'];
const STATUS_LABELS: Record<ClearanceStatus, string> = {
  IN_TRANSIT: '운송중',
  AT_PORT: '항구도착',
  IN_CUSTOMS: '통관중',
  CLEARED: '통관완료',
  RELEASED: '반출완료',
};
const STATUS_COLORS: Record<ClearanceStatus, string> = {
  IN_TRANSIT: 'bg-blue-100 text-blue-800',
  AT_PORT: 'bg-yellow-100 text-yellow-800',
  IN_CUSTOMS: 'bg-orange-100 text-orange-800',
  CLEARED: 'bg-green-100 text-green-800',
  RELEASED: 'bg-gray-100 text-gray-700',
};

const fmt = (n: string | number) => Number(n).toLocaleString();

const EMPTY_FORM = {
  poId: '',
  blNumber: '',
  invoiceNumber: '',
  hsCode: '',
  incoterms: 'FOB',
  customsBroker: '',
  dutyAmount: '',
  vatAmount: '',
  shippingCost: '',
  insuranceCost: '',
  handlingFee: '',
  otherCost: '',
  etaDate: '',
  remarks: '',
};

export default function ClearancesPage() {
  const [clearances, setClearances] = useState<Clearance[]>([]);
  const [orderedPOs, setOrderedPOs] = useState<PurchaseOrder[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editTarget, setEditTarget] = useState<Clearance | null>(null);
  const [detail, setDetail] = useState<Clearance | null>(null);
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM });

  const load = useCallback(async () => {
    const { data } = await api.get('/clearances');
    setClearances(data);
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (showForm) {
      api.get('/orders').then(({ data }) => {
        const pos = data.orders.filter((po: PurchaseOrder) =>
          ['ORDERED', 'PARTIAL', 'RECEIVED', 'CLOSED'].includes(po.status)
        );
        setOrderedPOs(pos);
        if (pos.length > 0 && !form.poId) {
          setForm(f => ({ ...f, poId: pos[0].id }));
        }
      });
    }
  }, [showForm]);

  const openCreate = () => {
    setEditTarget(null);
    setForm({ ...EMPTY_FORM });
    setShowForm(true);
  };

  const openEdit = (c: Clearance) => {
    setEditTarget(c);
    setForm({
      poId: c.poId,
      blNumber: c.blNumber || '',
      invoiceNumber: c.invoiceNumber || '',
      hsCode: c.hsCode || '',
      incoterms: c.incoterms || 'FOB',
      customsBroker: c.customsBroker || '',
      dutyAmount: c.dutyAmount ? String(Number(c.dutyAmount)) : '',
      vatAmount: c.vatAmount ? String(Number(c.vatAmount)) : '',
      shippingCost: c.shippingCost ? String(Number(c.shippingCost)) : '',
      insuranceCost: c.insuranceCost ? String(Number(c.insuranceCost)) : '',
      handlingFee: c.handlingFee ? String(Number(c.handlingFee)) : '',
      otherCost: c.otherCost ? String(Number(c.otherCost)) : '',
      etaDate: c.etaDate ? c.etaDate.slice(0, 10) : '',
      remarks: c.remarks || '',
    });
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      ...form,
      dutyAmount: Number(form.dutyAmount) || 0,
      vatAmount: Number(form.vatAmount) || 0,
      shippingCost: Number(form.shippingCost) || 0,
      insuranceCost: Number(form.insuranceCost) || 0,
      handlingFee: Number(form.handlingFee) || 0,
      otherCost: Number(form.otherCost) || 0,
    };
    if (editTarget) {
      await api.put(`/clearances/${editTarget.id}`, payload);
    } else {
      await api.post('/clearances', payload);
    }
    setShowForm(false);
    setForm({ ...EMPTY_FORM });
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

  const handleDelete = async (id: string) => {
    if (!confirm('삭제하시겠습니까?')) return;
    await api.delete(`/clearances/${id}`);
    load();
    if (detail?.id === id) setDetail(null);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!detail || !e.target.files?.[0]) return;
    setUploading(true);
    const fd = new FormData();
    fd.append('file', e.target.files[0]);
    fd.append('docType', 'CUSTOMS_FORM');
    fd.append('clearanceId', detail.id);
    await api.post('/documents/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    await loadDetail(detail.id);
    setUploading(false);
    e.target.value = '';
  };

  const handleDocDelete = async (docId: string) => {
    await api.delete(`/documents/${docId}`);
    if (detail) loadDetail(detail.id);
  };

  const totalCost = (c: Clearance) =>
    [c.dutyAmount, c.vatAmount, c.shippingCost, c.insuranceCost, c.handlingFee, c.otherCost]
      .reduce((s, v) => s + Number(v), 0);

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">통관 관리</h1>
        <button
          onClick={openCreate}
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 text-sm"
        >
          <Plus size={16} /> 통관 등록
        </button>
      </div>

      {/* 목록 */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {['통관번호', '발주서', '공급업체', 'B/L번호', 'ETA', '부대비합계', '상태', ''].map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {clearances.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-400">등록된 통관 정보가 없습니다.</td></tr>
            )}
            {clearances.map(c => (
              <tr key={c.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 font-mono text-xs">{c.clearanceNo}</td>
                <td className="px-4 py-3 text-blue-600 font-medium">{c.purchaseOrder?.poNumber}</td>
                <td className="px-4 py-3 text-gray-600">{c.purchaseOrder?.supplier?.companyName}</td>
                <td className="px-4 py-3 text-gray-500">{c.blNumber || '-'}</td>
                <td className="px-4 py-3 text-gray-500">{c.etaDate ? c.etaDate.slice(0, 10) : '-'}</td>
                <td className="px-4 py-3 text-right">₩{fmt(totalCost(c))}</td>
                <td className="px-4 py-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[c.status]}`}>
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
                    {['IN_TRANSIT', 'AT_PORT'].includes(c.status) && (
                      <button onClick={() => handleDelete(c.id)} className="p-1 text-gray-400 hover:text-red-600" title="삭제">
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
              {/* PO 선택 (신규만) */}
              {!editTarget && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">발주서 *</label>
                  <select
                    required
                    value={form.poId}
                    onChange={e => setForm(f => ({ ...f, poId: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="">선택...</option>
                    {orderedPOs.map(po => (
                      <option key={po.id} value={po.id}>
                        {po.poNumber} — {po.supplier?.companyName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* 선하증권/인보이스 */}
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

              {/* HS코드/인코텀즈/관세사 */}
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

              {/* ETA */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">예상 도착일 (ETA)</label>
                <input type="date" value={form.etaDate} onChange={e => setForm(f => ({ ...f, etaDate: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
              </div>

              {/* 부대비용 */}
              <div>
                <div className="text-sm font-medium text-gray-700 mb-2">부대비용 (KRW)</div>
                <div className="grid grid-cols-3 gap-3">
                  {[
                    ['관세', 'dutyAmount'],
                    ['부가세', 'vatAmount'],
                    ['운임', 'shippingCost'],
                    ['보험료', 'insuranceCost'],
                    ['통관수수료', 'handlingFee'],
                    ['기타', 'otherCost'],
                  ].map(([label, key]) => (
                    <div key={key}>
                      <label className="block text-xs text-gray-500 mb-1">{label}</label>
                      <input
                        type="number"
                        min="0"
                        value={(form as any)[key]}
                        onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                        placeholder="0"
                      />
                    </div>
                  ))}
                </div>
                {/* 합계 미리보기 */}
                {['dutyAmount','vatAmount','shippingCost','insuranceCost','handlingFee','otherCost'].some(k => Number((form as any)[k]) > 0) && (
                  <div className="mt-2 text-sm text-right text-blue-700 bg-blue-50 rounded-lg px-3 py-2">
                    부대비 합계: <strong>₩{fmt(['dutyAmount','vatAmount','shippingCost','insuranceCost','handlingFee','otherCost'].reduce((s, k) => s + Number((form as any)[k] || 0), 0))}</strong>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">비고</label>
                <textarea rows={2} value={form.remarks} onChange={e => setForm(f => ({ ...f, remarks: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">취소</button>
                <button type="submit" className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">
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
              <div className="text-xs text-gray-500 mt-0.5">{detail.purchaseOrder?.poNumber} — {detail.purchaseOrder?.supplier?.companyName}</div>
            </div>
            <button onClick={() => setDetail(null)}><X size={20} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* 상태 진행 */}
            <div>
              <div className="text-xs text-gray-500 mb-2">진행 상태</div>
              <div className="flex items-center gap-1">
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

            {/* 부대비용 */}
            <div className="bg-gray-50 rounded-lg p-3">
              <div className="text-xs font-medium text-gray-700 mb-2">부대비용 (KRW)</div>
              <div className="space-y-1">
                {[
                  ['관세', detail.dutyAmount],
                  ['부가세', detail.vatAmount],
                  ['운임', detail.shippingCost],
                  ['보험료', detail.insuranceCost],
                  ['통관수수료', detail.handlingFee],
                  ['기타', detail.otherCost],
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

            {/* 첨부 문서 */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-gray-700">첨부 문서</span>
                <label className="flex items-center gap-1 text-xs text-blue-600 cursor-pointer hover:text-blue-700">
                  <Upload size={14} />
                  {uploading ? '업로드 중...' : '파일 첨부'}
                  <input type="file" className="hidden" onChange={handleFileUpload} disabled={uploading}
                    accept=".pdf,.jpg,.jpeg,.png,.xlsx,.docx" />
                </label>
              </div>
              {!detail.documents?.length ? (
                <p className="text-xs text-gray-400 py-2">첨부된 문서가 없습니다.</p>
              ) : (
                <div className="space-y-1">
                  {detail.documents.map(doc => (
                    <div key={doc.id} className="flex items-center gap-2 p-2 border border-gray-200 rounded-lg">
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-medium text-gray-800 truncate">{doc.fileName}</div>
                        <div className="text-xs text-gray-400">{(doc.fileSize / 1024).toFixed(1)} KB</div>
                      </div>
                      <button onClick={() => window.open(`/api/documents/${doc.id}/download`)} className="text-xs text-blue-600 hover:underline">다운</button>
                      <button onClick={() => handleDocDelete(doc.id)} className="text-gray-400 hover:text-red-500"><X size={14} /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {detail.status !== 'RELEASED' && (
            <div className="px-5 py-3 border-t border-gray-200 flex gap-2">
              <button onClick={() => openEdit(detail)} className="flex-1 text-sm text-blue-600 border border-blue-300 rounded-lg py-2 hover:bg-blue-50">수정</button>
              {['IN_TRANSIT', 'AT_PORT'].includes(detail.status) && (
                <button onClick={() => handleDelete(detail.id)} className="flex-1 text-sm text-red-600 border border-red-300 rounded-lg py-2 hover:bg-red-50">삭제</button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
