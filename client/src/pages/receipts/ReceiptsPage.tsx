import { useState, useEffect, useCallback } from 'react';
import { Plus, Eye, Trash2, Upload, X, CheckCircle } from 'lucide-react';
import api from '../../services/api';

type ReceiptStatus = 'INSPECTING' | 'ACCEPTED' | 'PARTIAL' | 'REJECTED' | 'CONFIRMED';

interface ReceiptLine {
  id?: string;
  itemId: string;
  qtyExpected: number;
  qtyReceived: number;
  qtyDefective: number;
  lotNumber: string;
  expiryDate: string;
  // from PO detail join
  item?: { nameKo: string; sku: string; unit: string };
}

interface GoodsReceipt {
  id: string;
  receiptNo: string;
  poId: string;
  clearanceId: string | null;
  receivedDate: string;
  status: ReceiptStatus;
  inspectedBy: string | null;
  inspectionNote: string | null;
  confirmedAt: string | null;
  remarks: string | null;
  createdAt: string;
  purchaseOrder?: {
    poNumber: string;
    currency: string;
    supplier: { companyName: string };
    details?: PoDetail[];
  };
  clearance?: { clearanceNo: string } | null;
  lines: ReceiptLine[];
  documents?: DocItem[];
}

interface PoDetail {
  id: string;
  itemId: string;
  qtyOrdered: number;
  unit: string;
  item?: { nameKo: string; sku: string; unit: string };
}

interface PurchaseOrder {
  id: string;
  poNumber: string;
  currency: string;
  status: string;
  supplier?: { companyName: string };
  details?: PoDetail[];
}

interface DocItem {
  id: string;
  fileName: string;
  fileSize: number;
  docType: string;
}

const STATUS_LABELS: Record<ReceiptStatus, string> = {
  INSPECTING: '검수중',
  ACCEPTED: '전량합격',
  PARTIAL: '부분합격',
  REJECTED: '불합격',
  CONFIRMED: '확정',
};
const STATUS_COLORS: Record<ReceiptStatus, string> = {
  INSPECTING: 'bg-yellow-100 text-yellow-800',
  ACCEPTED: 'bg-green-100 text-green-800',
  PARTIAL: 'bg-blue-100 text-blue-800',
  REJECTED: 'bg-red-100 text-red-800',
  CONFIRMED: 'bg-gray-100 text-gray-700',
};

export default function ReceiptsPage() {
  const [receipts, setReceipts] = useState<GoodsReceipt[]>([]);
  const [orderedPOs, setOrderedPOs] = useState<PurchaseOrder[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [detail, setDetail] = useState<GoodsReceipt | null>(null);
  const [uploading, setUploading] = useState(false);

  // form state
  const [formPo, setFormPo] = useState('');
  const [formClearance, setFormClearance] = useState('');
  const [formReceivedDate, setFormReceivedDate] = useState(new Date().toISOString().slice(0, 10));
  const [formInspectedBy, setFormInspectedBy] = useState('');
  const [formInspectionNote, setFormInspectionNote] = useState('');
  const [formRemarks, setFormRemarks] = useState('');
  const [formLines, setFormLines] = useState<ReceiptLine[]>([]);
  const [clearanceOptions, setClearanceOptions] = useState<{ id: string; clearanceNo: string }[]>([]);

  const load = useCallback(async () => {
    const { data } = await api.get('/receipts');
    setReceipts(data);
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (showForm) {
      api.get('/orders').then(({ data }) => {
        const pos = data.orders.filter((po: PurchaseOrder) =>
          ['ORDERED', 'PARTIAL', 'RECEIVED'].includes(po.status)
        );
        setOrderedPOs(pos);
        if (pos.length > 0) handlePoSelect(pos[0].id);
      });
    }
  }, [showForm]);

  const handlePoSelect = async (poId: string) => {
    setFormPo(poId);
    setFormClearance('');
    setFormLines([]);

    // PO 상세 로드 (lines 구성)
    const { data: poDetail } = await api.get(`/orders/${poId}`);
    setFormLines(
      (poDetail.details || []).map((d: PoDetail) => ({
        itemId: d.itemId,
        qtyExpected: d.qtyOrdered,
        qtyReceived: d.qtyOrdered,
        qtyDefective: 0,
        lotNumber: '',
        expiryDate: '',
        item: d.item,
      }))
    );

    // 통관 목록 로드
    const { data: cls } = await api.get(`/clearances/by-po/${poId}`);
    setClearanceOptions(cls);
  };

  const updateLine = (idx: number, field: keyof ReceiptLine, value: string | number) => {
    setFormLines(prev => prev.map((l, i) => i === idx ? { ...l, [field]: value } : l));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/receipts', {
      poId: formPo,
      clearanceId: formClearance || null,
      receivedDate: formReceivedDate,
      inspectedBy: formInspectedBy,
      inspectionNote: formInspectionNote,
      remarks: formRemarks,
      lines: formLines,
    });
    setShowForm(false);
    load();
  };

  const loadDetail = async (id: string) => {
    const { data } = await api.get(`/receipts/${id}`);
    setDetail(data);
  };

  const handleConfirm = async (id: string) => {
    if (!confirm('입고를 확정하면 재고에 반영됩니다. 계속하시겠습니까?')) return;
    await api.post(`/receipts/${id}/confirm`);
    load();
    if (detail?.id === id) loadDetail(id);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('삭제하시겠습니까?')) return;
    await api.delete(`/receipts/${id}`);
    load();
    if (detail?.id === id) setDetail(null);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!detail || !e.target.files?.[0]) return;
    setUploading(true);
    const fd = new FormData();
    fd.append('file', e.target.files[0]);
    fd.append('docType', 'INSPECTION_REPORT');
    fd.append('receiptId', detail.id);
    await api.post('/documents/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    await loadDetail(detail.id);
    setUploading(false);
    e.target.value = '';
  };

  const handleDocDelete = async (docId: string) => {
    await api.delete(`/documents/${docId}`);
    if (detail) loadDetail(detail.id);
  };

  const totalLines = (r: GoodsReceipt) => ({
    expected: r.lines.reduce((s, l) => s + l.qtyExpected, 0),
    received: r.lines.reduce((s, l) => s + l.qtyReceived, 0),
    defective: r.lines.reduce((s, l) => s + l.qtyDefective, 0),
  });

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">입고 관리</h1>
        <button
          onClick={() => setShowForm(true)}
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 text-sm"
        >
          <Plus size={16} /> 입고 등록
        </button>
      </div>

      {/* 목록 */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {['입고번호', '발주서', '공급업체', '입고일', '품목수', '수량(예정/실제)', '불량', '상태', ''].map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {receipts.length === 0 && (
              <tr><td colSpan={9} className="px-4 py-8 text-center text-gray-400">등록된 입고 정보가 없습니다.</td></tr>
            )}
            {receipts.map(r => {
              const t = totalLines(r);
              return (
                <tr key={r.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-mono text-xs">{r.receiptNo}</td>
                  <td className="px-4 py-3 text-blue-600 font-medium">{r.purchaseOrder?.poNumber}</td>
                  <td className="px-4 py-3 text-gray-600">{r.purchaseOrder?.supplier?.companyName}</td>
                  <td className="px-4 py-3 text-gray-500">{r.receivedDate.slice(0, 10)}</td>
                  <td className="px-4 py-3 text-center">{r.lines.length}</td>
                  <td className="px-4 py-3 text-center">{t.expected} / {t.received}</td>
                  <td className="px-4 py-3 text-center">{t.defective > 0 ? <span className="text-red-600">{t.defective}</span> : '-'}</td>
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
                      {r.status !== 'CONFIRMED' && (
                        <button onClick={() => handleConfirm(r.id)} className="p-1 text-gray-400 hover:text-green-600" title="입고 확정">
                          <CheckCircle size={15} />
                        </button>
                      )}
                      {r.status !== 'CONFIRMED' && (
                        <button onClick={() => handleDelete(r.id)} className="p-1 text-gray-400 hover:text-red-600" title="삭제">
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 등록 모달 */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold">입고 등록</h2>
              <button onClick={() => setShowForm(false)}><X size={20} /></button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* PO 선택 */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">발주서 *</label>
                <select
                  required
                  value={formPo}
                  onChange={e => handlePoSelect(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">선택...</option>
                  {orderedPOs.map(po => (
                    <option key={po.id} value={po.id}>
                      {po.poNumber} — {po.supplier?.companyName} [{po.status}]
                    </option>
                  ))}
                </select>
              </div>

              {/* 통관 연결 */}
              {clearanceOptions.length > 0 && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">통관 연결 (선택)</label>
                  <select
                    value={formClearance}
                    onChange={e => setFormClearance(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="">연결 안함</option>
                    {clearanceOptions.map(c => (
                      <option key={c.id} value={c.id}>{c.clearanceNo}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">입고일 *</label>
                  <input
                    required
                    type="date"
                    value={formReceivedDate}
                    onChange={e => setFormReceivedDate(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">검수자</label>
                  <input
                    value={formInspectedBy}
                    onChange={e => setFormInspectedBy(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                    placeholder="홍길동"
                  />
                </div>
                <div className="col-span-1">
                  <label className="block text-sm font-medium text-gray-700 mb-1">검수 메모</label>
                  <input
                    value={formInspectionNote}
                    onChange={e => setFormInspectionNote(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                    placeholder="외관 이상 없음"
                  />
                </div>
              </div>

              {/* 라인 입력 */}
              {formLines.length > 0 && (
                <div>
                  <div className="text-sm font-medium text-gray-700 mb-2">입고 품목</div>
                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          {['품목', '단위', '발주수량', '입고수량', '불량수량', 'LOT번호', '유통기한'].map(h => (
                            <th key={h} className="px-3 py-2 text-left text-xs font-medium text-gray-500">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {formLines.map((line, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2">
                              <div className="font-medium text-gray-800">{line.item?.nameKo}</div>
                              <div className="text-xs text-gray-400">{line.item?.sku}</div>
                            </td>
                            <td className="px-3 py-2 text-gray-500">{line.item?.unit}</td>
                            <td className="px-3 py-2 text-gray-600">{line.qtyExpected}</td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min="0"
                                max={line.qtyExpected}
                                value={line.qtyReceived}
                                onChange={e => updateLine(idx, 'qtyReceived', Number(e.target.value))}
                                className="w-20 border border-gray-300 rounded px-2 py-1 text-sm"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min="0"
                                max={line.qtyReceived}
                                value={line.qtyDefective}
                                onChange={e => updateLine(idx, 'qtyDefective', Number(e.target.value))}
                                className="w-20 border border-gray-300 rounded px-2 py-1 text-sm"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                value={line.lotNumber}
                                onChange={e => updateLine(idx, 'lotNumber', e.target.value)}
                                className="w-24 border border-gray-300 rounded px-2 py-1 text-sm"
                                placeholder="LOT-001"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="date"
                                value={line.expiryDate}
                                onChange={e => updateLine(idx, 'expiryDate', e.target.value)}
                                className="border border-gray-300 rounded px-2 py-1 text-sm"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">비고</label>
                <textarea
                  rows={2}
                  value={formRemarks}
                  onChange={e => setFormRemarks(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">취소</button>
                <button
                  type="submit"
                  disabled={!formPo || formLines.length === 0}
                  className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  등록
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 상세 패널 */}
      {detail && (
        <div className="fixed inset-y-0 right-0 z-40 w-[480px] bg-white shadow-2xl border-l border-gray-200 flex flex-col">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
            <div>
              <div className="font-semibold text-gray-900">{detail.receiptNo}</div>
              <div className="text-xs text-gray-500 mt-0.5">
                {detail.purchaseOrder?.poNumber} — {detail.purchaseOrder?.supplier?.companyName}
                {detail.clearance && ` · ${detail.clearance.clearanceNo}`}
              </div>
            </div>
            <button onClick={() => setDetail(null)}><X size={20} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* 상태 + 확정 */}
            <div className="flex items-center gap-2">
              <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${STATUS_COLORS[detail.status]}`}>
                {STATUS_LABELS[detail.status]}
              </span>
              {detail.status !== 'CONFIRMED' && (
                <button
                  onClick={() => handleConfirm(detail.id)}
                  className="flex items-center gap-1 text-xs text-green-600 border border-green-300 px-2.5 py-1 rounded-full hover:bg-green-50"
                >
                  <CheckCircle size={12} /> 입고 확정 (재고 반영)
                </button>
              )}
              {detail.confirmedAt && (
                <span className="text-xs text-gray-400">확정일: {detail.confirmedAt.slice(0, 10)}</span>
              )}
            </div>

            {/* 기본 정보 */}
            <div className="grid grid-cols-2 gap-2">
              {[
                ['입고일', detail.receivedDate.slice(0, 10)],
                ['검수자', detail.inspectedBy || '-'],
                ['검수 메모', detail.inspectionNote || '-'],
              ].map(([label, value]) => (
                <div key={label} className="bg-gray-50 rounded-lg p-2.5">
                  <div className="text-xs text-gray-500 mb-0.5">{label}</div>
                  <div className="text-sm font-medium text-gray-900">{value}</div>
                </div>
              ))}
            </div>

            {/* 입고 라인 */}
            <div>
              <div className="text-sm font-medium text-gray-700 mb-2">입고 품목</div>
              <div className="border border-gray-200 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-gray-50">
                    <tr>
                      {['품목', '예정', '실제', '불량', '순입고'].map(h => (
                        <th key={h} className="px-3 py-2 text-left font-medium text-gray-500">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {detail.lines.map((l, i) => {
                      const detailItem = detail.purchaseOrder?.details?.find(d => d.itemId === l.itemId);
                      const net = l.qtyReceived - l.qtyDefective;
                      return (
                        <tr key={i}>
                          <td className="px-3 py-2">
                            <div className="font-medium text-gray-800">{detailItem?.item?.nameKo || l.itemId.slice(0, 8)}</div>
                            {l.lotNumber && <div className="text-gray-400">LOT: {l.lotNumber}</div>}
                          </td>
                          <td className="px-3 py-2">{l.qtyExpected}</td>
                          <td className="px-3 py-2">{l.qtyReceived}</td>
                          <td className="px-3 py-2">
                            {l.qtyDefective > 0 ? <span className="text-red-600">{l.qtyDefective}</span> : '-'}
                          </td>
                          <td className="px-3 py-2 font-semibold text-green-700">+{net}</td>
                        </tr>
                      );
                    })}
                    <tr className="bg-gray-50 font-medium">
                      <td className="px-3 py-2 text-gray-600">합계</td>
                      <td className="px-3 py-2">{detail.lines.reduce((s, l) => s + l.qtyExpected, 0)}</td>
                      <td className="px-3 py-2">{detail.lines.reduce((s, l) => s + l.qtyReceived, 0)}</td>
                      <td className="px-3 py-2 text-red-600">{detail.lines.reduce((s, l) => s + l.qtyDefective, 0) || '-'}</td>
                      <td className="px-3 py-2 text-green-700">+{detail.lines.reduce((s, l) => s + l.qtyReceived - l.qtyDefective, 0)}</td>
                    </tr>
                  </tbody>
                </table>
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

          {detail.status !== 'CONFIRMED' && (
            <div className="px-5 py-3 border-t border-gray-200 flex gap-2">
              <button onClick={() => handleConfirm(detail.id)} className="flex-1 text-sm text-green-600 border border-green-300 rounded-lg py-2 hover:bg-green-50">
                입고 확정
              </button>
              <button onClick={() => handleDelete(detail.id)} className="flex-1 text-sm text-red-600 border border-red-300 rounded-lg py-2 hover:bg-red-50">
                삭제
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
