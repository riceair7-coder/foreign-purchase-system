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
  item?: { nameKo: string; sku: string; unit: string; specification?: string | null };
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
  materialerpWarehouseId?: number | null;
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
  item?: { nameKo: string; sku: string; unit: string; specification?: string | null };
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

// 첨부파일 다운로드는 인증 토큰이 필요하고 API가 /foreignpurchase/api 에 마운트돼 있어
// 평범한 링크로는 접근 불가(401·경로오류). axios(api) 로 blob 을 받아 처리한다.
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
  const [clearanceOptions, setClearanceOptions] = useState<{ id: string; clearanceNo: string; status?: string }[]>([]);
  const [warehouses, setWarehouses] = useState<{ id: number; name: string }[]>([]);
  const [formWarehouse, setFormWarehouse] = useState('');

  // 검색어·입고일 기간 필터 (FP-014)
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = useCallback(async () => {
    const params: any = {};
    if (search.trim()) params.search = search.trim();
    if (from) params.from = from;
    if (to) params.to = to;
    const { data } = await api.get('/receipts', { params });
    setReceipts(data);
  }, [search, from, to]);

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
      api.get('/receipts/warehouses').then(({ data }) => setWarehouses(data)).catch(() => setWarehouses([]));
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
        // 예정수량을 실제수량으로 자동 복사하지 않는다. 자동 복사 탓에 등록된 입고가
        // 전부 '예정=실제, 불량 0' 이 되어 검수 단계가 형해화돼 있었다(FP-007).
        qtyReceived: 0,
        qtyDefective: 0,
        lotNumber: '',
        expiryDate: '',
        item: d.item,
      }))
    );

    // 통관 목록 로드
    const { data: cls } = await api.get(`/clearances/by-po/${poId}`);
    setClearanceOptions(cls);
    const clearedCls = (cls as { id: string; status?: string }[]).find(c => c.status === 'CLEARED' || c.status === 'RELEASED');
    if (clearedCls) setFormClearance(clearedCls.id);
  };

  const updateLine = (idx: number, field: keyof ReceiptLine, value: string | number) => {
    setFormLines(prev => prev.map((l, i) => i === idx ? { ...l, [field]: value } : l));
  };

  // 예정 ≠ 실제 이거나 불량이 있으면 사유를 남기게 한다(서버에서도 동일 검증)
  const inspectionDiffs = formLines
    .filter(l => Number(l.qtyReceived) !== Number(l.qtyExpected) || Number(l.qtyDefective) > 0)
    .map(l => `${l.item?.nameKo ?? l.itemId}: 예정 ${l.qtyExpected} → 실제 ${l.qtyReceived}${Number(l.qtyDefective) > 0 ? `, 불량 ${l.qtyDefective}` : ''}`);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inspectionDiffs.length > 0 && !formInspectionNote.trim()) {
      window.alert('예정수량과 실제수량이 다르거나 불량이 있습니다. 검수 사유(검수 메모)를 입력하세요.');
      return;
    }
    try {
    await api.post('/receipts', {
      poId: formPo,
      clearanceId: formClearance || null,
      receivedDate: formReceivedDate,
      inspectedBy: formInspectedBy,
      inspectionNote: formInspectionNote,
      remarks: formRemarks,
      lines: formLines,
      materialerpWarehouseId: formWarehouse ? Number(formWarehouse) : null,
    });
    setShowForm(false);
    load();
    } catch (err: any) {
      window.alert(err?.response?.data?.error || '입고 등록에 실패했습니다.');
    }
  };

  const loadDetail = async (id: string) => {
    const { data } = await api.get(`/receipts/${id}`);
    setDetail(data);
  };

  // materialerp 반영 결과 중 누락분을 사람이 읽을 문구로 (없으면 '')
  const describeSyncProblem = (sync: any): string => {
    if (!sync) return '';
    if (sync.success === false) return `materialerp 재고 반영에 실패했습니다: ${sync.error || '알 수 없는 오류'}`;
    const skipped = (sync.skipped || []).filter((s: any) => s.reason === 'not_foreign_or_missing');
    if (!skipped.length) return '';
    return `다음 품목은 materialerp에 등록(외자 체크)되지 않아 재고에 반영되지 않았습니다.\n\n`
      + skipped.map((s: any) => `· ${s.nameKo || ''} (${s.code})`).join('\n')
      + `\n\n품목관리에서 'materialerp 등록' 후, 입고 상세의 'materialerp 재반영'을 누르세요.`;
  };

  const handleConfirm = async (id: string) => {
    // 확정 전 점검: materialerp 미등록 품목·창고 미지정이면 재고가 반영되지 않으므로 먼저 알린다
    let warning = '';
    try {
      const { data } = await api.get(`/receipts/${id}/materialerp-check`);
      if (data.warehouseMissing) {
        warning += '⚠ materialerp 입고 창고가 지정되지 않아 materialerp 재고에 반영되지 않습니다.\n\n';
      }
      if (data.unregistered?.length) {
        warning += '⚠ 다음 품목은 materialerp에 '
          + '등록(외자 체크)되지 않아 재고에 반영되지 않습니다.\n'
          + data.unregistered.map((u: any) => `· ${u.nameKo} (${u.code})${u.status === 'not_foreign' ? ' — 외자 체크 안 됨' : ' — 미등록'}`).join('\n')
          + '\n품목관리에서 먼저 \'materialerp 등록\'을 하는 것을 권장합니다.\n\n';
      }
    } catch {
      warning += '⚠ materialerp 연동 상태를 확인하지 못했습니다.\n\n';
    }
    if (!confirm(`${warning}입고를 확정하면 재고에 반영됩니다. ${warning ? '그래도 ' : ''}계속하시겠습니까?`)) return;
    const { data } = await api.post(`/receipts/${id}/confirm`);
    const problem = describeSyncProblem(data?.materialerpSync);
    if (problem) window.alert(problem);
    load();
    if (detail?.id === id) loadDetail(id);
  };

  // 확정 후 미등록으로 빠진 품목을 materialerp 에 등록한 뒤 다시 반영 (같은 입고번호는 중복 반영되지 않음)
  const handleResync = async (id: string) => {
    if (!confirm('이 입고를 materialerp 재고에 다시 반영합니다. 계속하시겠습니까?')) return;
    try {
      const { data } = await api.post(`/receipts/${id}/resync-materialerp`);
      const sync = data.materialerpSync;
      if (sync?.note === 'already_processed') {
        window.alert('이미 materialerp에 반영된 입고입니다. 일부 품목만 빠졌다면 관리자에게 수동 반영을 요청하세요.');
        return;
      }
      const problem = describeSyncProblem(sync);
      if (problem) { window.alert(problem); return; }
      const applied = (sync?.applied || []).map((a: any) => `· ${a.code}: +${a.qty} (재고 ${a.prevQty} → ${a.newQty})`).join('\n');
      window.alert(`materialerp 반영 완료\n\n${applied}`);
    } catch (err: any) {
      window.alert(err?.response?.data?.error || '재반영에 실패했습니다.');
    }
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

      {/* 검색 · 입고일 기간 필터 (FP-014) */}
      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <input
          value={search} onChange={e => setSearch(e.target.value)}
          placeholder="입고번호, 발주번호, 업체명 검색..."
          className="border rounded-lg px-3 py-2 text-sm w-72"
        />
        <span className="text-sm text-gray-400">입고일</span>
        <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="border rounded-lg px-3 py-2 text-sm" />
        <span className="text-gray-400">~</span>
        <input type="date" value={to} onChange={e => setTo(e.target.value)} className="border rounded-lg px-3 py-2 text-sm" />
        {(search || from || to) && (
          <button onClick={() => { setSearch(''); setFrom(''); setTo(''); }}
            className="text-sm text-gray-500 underline">초기화</button>
        )}
      </div>

      {/* 목록 */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {['입고번호', '발주서', '공급업체', '품목', '입고일', '품목수', '수량(예정/실제)', '불량', '상태', ''].map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {receipts.length === 0 && (
              <tr><td colSpan={10} className="px-4 py-8 text-center text-gray-400">등록된 입고 정보가 없습니다.</td></tr>
            )}
            {receipts.map(r => {
              const t = totalLines(r);
              const itemNames = (r.lines || []).map(l => r.purchaseOrder?.details?.find(d => d.itemId === l.itemId)?.item?.nameKo).filter(Boolean) as string[];
              const itemText = itemNames.length === 0 ? '-' : itemNames.length <= 5 ? itemNames.join(', ') : `${itemNames.slice(0, 5).join(', ')} 외 ${itemNames.length - 5}건`;
              return (
                <tr key={r.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-mono text-xs">{r.receiptNo}</td>
                  <td className="px-4 py-3 text-blue-600 font-medium">{r.purchaseOrder?.poNumber}</td>
                  <td className="px-4 py-3 text-gray-600"><div className="max-w-[100px] truncate" title={r.purchaseOrder?.supplier?.companyName}>{r.purchaseOrder?.supplier?.companyName}</div></td>
                  <td className="px-4 py-3 text-gray-600"><div className="max-w-[360px] whitespace-normal break-words" title={itemNames.join(', ')}>{itemText}</div></td>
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

              {/* materialerp 입고 창고 */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">입고 창고 (materialerp 반영) *</label>
                <select
                  required
                  value={formWarehouse}
                  onChange={e => setFormWarehouse(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">선택...</option>
                  {warehouses.map(w => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
                </select>
                <p className="text-xs text-gray-400 mt-1">입고 확정 시 외자 품목 재고가 이 창고로 materialerp에 반영됩니다.</p>
              </div>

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
                    className={`w-full border rounded-lg px-3 py-2 text-sm ${
                      inspectionDiffs.length > 0 && !formInspectionNote.trim()
                        ? 'border-amber-400 bg-amber-50' : 'border-gray-300'
                    }`}
                    placeholder="외관 이상 없음"
                  />
                </div>
              </div>

              {/* 예정 ≠ 실제 이거나 불량이 있으면 사유 필수 (FP-007) */}
              {inspectionDiffs.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5 text-sm text-amber-800">
                  <div className="font-medium mb-1">예정수량과 다른 라인이 있습니다 — 검수 메모에 사유를 남겨주세요.</div>
                  <ul className="text-xs list-disc pl-4 space-y-0.5">
                    {inspectionDiffs.map((d, i) => <li key={i}>{d}</li>)}
                  </ul>
                </div>
              )}

              {/* 라인 입력 */}
              {formLines.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="text-sm font-medium text-gray-700">
                      입고 품목
                      <span className="ml-2 text-xs font-normal text-gray-500">실제 검수한 수량을 직접 입력하세요</span>
                    </div>
                    {/* 전량 정상입고일 때만 쓰는 편의 버튼 — 자동 복사가 아니라 명시적 행위로 둔다(FP-007) */}
                    <button type="button"
                      onClick={() => setFormLines(prev => prev.map(l => ({ ...l, qtyReceived: l.qtyExpected })))}
                      className="text-xs text-blue-600 underline">
                      전량 정상입고로 채우기
                    </button>
                  </div>
                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          {['품목', '단위', '예정수량', '실제 입고수량', '불량수량', 'LOT번호', '유통기한'].map(h => (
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
                              {line.item?.specification && <div className="text-xs text-gray-500">규격: {line.item.specification}</div>}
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
                                className={`w-20 border rounded px-2 py-1 text-sm ${
                                  Number(line.qtyReceived) !== Number(line.qtyExpected)
                                    ? 'border-amber-400 bg-amber-50' : 'border-gray-300'
                                }`}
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
              {detail.status === 'CONFIRMED' && detail.materialerpWarehouseId && (
                <button
                  onClick={() => handleResync(detail.id)}
                  title="미등록으로 빠진 품목을 materialerp에 등록한 뒤 누르세요"
                  className="ml-auto text-xs text-blue-600 border border-blue-300 px-2.5 py-1 rounded-full hover:bg-blue-50"
                >
                  materialerp 재반영
                </button>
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
                            {detailItem?.item?.specification && <div className="text-xs text-gray-500">규격: {detailItem.item.specification}</div>}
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
                      <button type="button" onClick={() => downloadDoc(doc)} className="text-xs text-blue-600 hover:underline">다운</button>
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
