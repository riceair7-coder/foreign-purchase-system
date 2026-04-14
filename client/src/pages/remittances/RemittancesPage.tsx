import { useState, useEffect, useCallback } from 'react';
import { Plus, CheckCircle, Eye, Trash2, Upload, X } from 'lucide-react';
import api from '../../services/api';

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
  bankName: string | null;
  bankRef: string | null;
  remittedAt: string;
  status: RemittanceStatus;
  remarks: string | null;
  createdAt: string;
  purchaseOrder?: {
    poNumber: string;
    supplier: { companyName: string };
  };
  documents?: Document[];
}

interface Document {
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
  supplier?: { companyName: string };
}

const TYPE_LABELS: Record<RemittanceType, string> = { TT: '전신환(T/T)', LC: '신용장(L/C)', DP: '추심결제(D/P)' };
const STATUS_COLORS: Record<RemittanceStatus, string> = {
  PENDING: 'bg-yellow-100 text-yellow-800',
  COMPLETED: 'bg-blue-100 text-blue-800',
  CONFIRMED: 'bg-green-100 text-green-800',
};
const STATUS_LABELS: Record<RemittanceStatus, string> = {
  PENDING: '대기',
  COMPLETED: '완료',
  CONFIRMED: '확인',
};

const fmt = (n: string | number) => Number(n).toLocaleString();

export default function RemittancesPage() {
  const [remittances, setRemittances] = useState<Remittance[]>([]);
  const [orderedPOs, setOrderedPOs] = useState<PurchaseOrder[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Remittance | null>(null);
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState({
    poId: '',
    type: 'TT' as RemittanceType,
    currency: 'USD',
    amount: '',
    exchangeRate: '',
    bankName: '',
    bankRef: '',
    remittedAt: new Date().toISOString().slice(0, 10),
    remarks: '',
  });

  const load = useCallback(async () => {
    const { data } = await api.get('/remittances');
    setRemittances(data);
  }, []);

  useEffect(() => { load(); }, [load]);

  // ORDERED+ 상태 PO 목록
  useEffect(() => {
    if (showForm) {
      api.get('/orders').then(({ data }) => {
        const pos = data.filter((po: PurchaseOrder & { status: string }) =>
          ['ORDERED', 'PARTIAL', 'RECEIVED', 'CLOSED'].includes(po.status)
        );
        setOrderedPOs(pos);
        if (pos.length > 0 && !form.poId) {
          const po = pos[0];
          setForm(f => ({ ...f, poId: po.id, currency: (po as any).currency || 'USD' }));
        }
      });
    }
  }, [showForm]);

  const handlePoChange = (poId: string) => {
    const po = orderedPOs.find(p => p.id === poId);
    setForm(f => ({ ...f, poId, currency: po?.currency || 'USD' }));
  };

  const krwPreview = form.amount && form.exchangeRate
    ? Math.round(Number(form.amount) * Number(form.exchangeRate))
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/remittances', form);
    setShowForm(false);
    setForm({ poId: '', type: 'TT', currency: 'USD', amount: '', exchangeRate: '', bankName: '', bankRef: '', remittedAt: new Date().toISOString().slice(0, 10), remarks: '' });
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

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!detailId || !e.target.files?.[0]) return;
    setUploading(true);
    const fd = new FormData();
    fd.append('file', e.target.files[0]);
    fd.append('docType', 'REMITTANCE_SLIP');
    fd.append('remittanceId', detailId);
    await api.post('/documents/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    await loadDetail(detailId);
    setUploading(false);
    e.target.value = '';
  };

  const handleDocDelete = async (docId: string) => {
    await api.delete(`/documents/${docId}`);
    if (detailId) loadDetail(detailId);
  };

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">송금 관리</h1>
        <button
          onClick={() => setShowForm(true)}
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 text-sm"
        >
          <Plus size={16} /> 송금 등록
        </button>
      </div>

      {/* 목록 */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {['송금번호', '발주서', '공급업체', '구분', '통화', '금액', '원화금액', '송금일', '상태', ''].map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {remittances.length === 0 && (
              <tr><td colSpan={10} className="px-4 py-8 text-center text-gray-400">등록된 송금 정보가 없습니다.</td></tr>
            )}
            {remittances.map(r => (
              <tr key={r.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 font-mono text-xs">{r.remittanceNo}</td>
                <td className="px-4 py-3 text-blue-600 font-medium">{r.purchaseOrder?.poNumber}</td>
                <td className="px-4 py-3 text-gray-600">{r.purchaseOrder?.supplier?.companyName}</td>
                <td className="px-4 py-3">{TYPE_LABELS[r.type]}</td>
                <td className="px-4 py-3 text-gray-500">{r.currency}</td>
                <td className="px-4 py-3 text-right">{fmt(r.amount)}</td>
                <td className="px-4 py-3 text-right">₩{fmt(r.krwAmount)}</td>
                <td className="px-4 py-3 text-gray-500">{r.remittedAt.slice(0, 10)}</td>
                <td className="px-4 py-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[r.status]}`}>
                    {STATUS_LABELS[r.status]}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-1">
                    <button onClick={() => loadDetail(r.id)} className="p-1 text-gray-400 hover:text-blue-600" title="상세">
                      <Eye size={15} />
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
              <h2 className="text-lg font-semibold">송금 등록</h2>
              <button onClick={() => setShowForm(false)}><X size={20} /></button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">발주서 *</label>
                <select
                  required
                  value={form.poId}
                  onChange={e => handlePoChange(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">선택...</option>
                  {orderedPOs.map(po => (
                    <option key={po.id} value={po.id}>
                      {po.poNumber} — {po.supplier?.companyName} ({po.currency} {fmt(po.totalAmount)})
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
                    required
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.amount}
                    onChange={e => setForm(f => ({ ...f, amount: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">환율 *</label>
                  <input
                    required
                    type="number"
                    step="0.0001"
                    min="0"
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
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">은행명</label>
                  <input
                    value={form.bankName}
                    onChange={e => setForm(f => ({ ...f, bankName: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                    placeholder="하나은행"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">은행 참조번호</label>
                  <input
                    value={form.bankRef}
                    onChange={e => setForm(f => ({ ...f, bankRef: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                    placeholder="REF-12345"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">송금일 *</label>
                <input
                  required
                  type="date"
                  value={form.remittedAt}
                  onChange={e => setForm(f => ({ ...f, remittedAt: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">비고</label>
                <textarea
                  rows={2}
                  value={form.remarks}
                  onChange={e => setForm(f => ({ ...f, remarks: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">
                  취소
                </button>
                <button type="submit" className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">
                  등록
                </button>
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
              {detail.status === 'PENDING' && (
                <button
                  onClick={() => handleComplete(detail.id)}
                  className="text-xs text-green-600 border border-green-300 px-2.5 py-1 rounded-full hover:bg-green-50"
                >
                  완료 처리
                </button>
              )}
              {detail.status === 'COMPLETED' && (
                <button
                  onClick={() => handleConfirm(detail.id)}
                  className="text-xs text-blue-600 border border-blue-300 px-2.5 py-1 rounded-full hover:bg-blue-50"
                >
                  확인 처리
                </button>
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
                      <button
                        onClick={() => window.open(`/api/documents/${doc.id}/download`)}
                        className="text-xs text-blue-600 hover:underline"
                      >
                        다운
                      </button>
                      <button onClick={() => handleDocDelete(doc.id)} className="text-gray-400 hover:text-red-500">
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          {detail.status === 'PENDING' && (
            <div className="px-5 py-3 border-t border-gray-200">
              <button
                onClick={() => handleDelete(detail.id)}
                className="w-full text-sm text-red-600 border border-red-300 rounded-lg py-2 hover:bg-red-50"
              >
                삭제
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
