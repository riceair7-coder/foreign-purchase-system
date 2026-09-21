import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ShoppingCart, X } from 'lucide-react';
import api from '../../services/api';
import type { InventoryAlert } from '../../types';

interface PoForm {
  qty: number;
  unitPrice: number;
  currency: string;
  remarks: string;
}

export default function AlertsPage() {
  const [alerts, setAlerts] = useState<InventoryAlert[]>([]);
  const [modalAlert, setModalAlert] = useState<InventoryAlert | null>(null);
  const [poForm, setPoForm] = useState<PoForm>({ qty: 0, unitPrice: 0, currency: 'USD', remarks: '' });
  const [poLoading, setPoLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    api.get('/inventory/alerts').then(({ data }) => setAlerts(data));
  }, []);

  const openModal = (alert: InventoryAlert) => {
    if (!alert.preferredSupplier) {
      window.alert('선호 공급업체가 설정되지 않았습니다. 먼저 품목에 공급업체를 매핑해주세요.');
      return;
    }
    setPoForm({
      qty: alert.suggestedQty,
      unitPrice: alert.preferredPrice || 0,
      currency: alert.preferredCurrency || 'USD',
      remarks: '',
    });
    setModalAlert(alert);
  };

  const handlePoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalAlert?.preferredSupplier) return;
    setPoLoading(true);
    try {
      await api.post('/orders', {
        supplierId: modalAlert.preferredSupplier.id,
        currency: poForm.currency,
        remarks: poForm.remarks || null,
        details: [{
          itemId: modalAlert.itemId,
          qtyOrdered: poForm.qty,
          unitPrice: poForm.unitPrice,
          unit: modalAlert.item?.unit || 'EA',
        }],
      });
      setModalAlert(null);
      navigate('/orders');
    } catch (err: any) {
      window.alert(err.response?.data?.error || 'PO 생성 실패');
    } finally {
      setPoLoading(false);
    }
  };

  const lineTotal = poForm.qty > 0 && poForm.unitPrice > 0
    ? (poForm.qty * poForm.unitPrice).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : null;

  return (
    <div className="p-6">
      <div className="flex items-center gap-3 mb-6">
        <AlertTriangle className="text-red-500" size={24} />
        <h1 className="text-xl font-bold">발주 알림</h1>
        <span className="bg-red-100 text-red-700 px-2 py-0.5 rounded-full text-sm font-medium">{alerts.length}건</span>
      </div>

      {alerts.length === 0 ? (
        <div className="bg-white rounded-lg shadow p-12 text-center text-gray-400">
          발주점 이하 품목이 없습니다.
        </div>
      ) : (
        <div className="space-y-3">
          {alerts.map((a) => (
            <div key={a.id} className="bg-white rounded-lg shadow p-4 border-l-4 border-red-400">
              <div className="flex items-center justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-1">
                    <span className="font-medium">{a.item?.nameKo}</span>
                    <span className="text-sm text-gray-400">{a.item?.sku}</span>
                  </div>
                  <div className="flex gap-6 text-sm text-gray-600">
                    <span>가용: <strong className="text-red-600">{a.available}</strong></span>
                    <span>발주점: {a.reorderPoint}</span>
                    <span>안전재고: {a.safetyStock}</span>
                    <span>권장수량: <strong className="text-blue-600">{a.suggestedQty}</strong></span>
                  </div>
                  {a.preferredSupplier ? (
                    <div className="text-xs text-gray-400 mt-1">
                      선호업체: {a.preferredSupplier.companyName} | 단가: {a.preferredCurrency} {Number(a.preferredPrice).toLocaleString()}
                    </div>
                  ) : (
                    <div className="text-xs text-orange-400 mt-1">선호 공급업체 미설정</div>
                  )}
                </div>
                <button
                  onClick={() => openModal(a)}
                  className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-blue-700 shrink-0"
                >
                  <ShoppingCart size={16} /> 발주서 작성
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 발주서 작성 모달 */}
      {modalAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold">발주서 작성</h2>
              <button onClick={() => setModalAlert(null)}><X size={20} /></button>
            </div>

            {/* 품목 정보 (읽기 전용) */}
            <div className="bg-gray-50 rounded-lg p-3 mb-4 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">품목</span>
                <span className="font-medium">{modalAlert.item?.nameKo}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">SKU</span>
                <span className="font-mono text-xs text-gray-700">{modalAlert.item?.sku}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">공급업체</span>
                <span className="font-medium">{modalAlert.preferredSupplier?.companyName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">현재 가용재고</span>
                <span className="font-medium text-red-600">{modalAlert.available} {modalAlert.item?.unit}</span>
              </div>
            </div>

            <form onSubmit={handlePoSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">발주 수량 *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={poForm.qty}
                    onChange={e => setPoForm(f => ({ ...f, qty: Number(e.target.value) }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">단위</label>
                  <input
                    readOnly
                    value={modalAlert.item?.unit || 'EA'}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-gray-50 text-gray-500"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">단가 *</label>
                  <input
                    type="number"
                    min={0}
                    step="0.0001"
                    required
                    value={poForm.unitPrice}
                    onChange={e => setPoForm(f => ({ ...f, unitPrice: Number(e.target.value) }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">통화</label>
                  <select
                    value={poForm.currency}
                    onChange={e => setPoForm(f => ({ ...f, currency: e.target.value }))}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  >
                    {['USD', 'EUR', 'JPY', 'CNY'].map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>
              {lineTotal && (
                <div className="bg-blue-50 rounded-lg px-3 py-2 text-sm text-blue-700">
                  합계: <strong>{poForm.currency} {lineTotal}</strong>
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">비고</label>
                <textarea
                  rows={2}
                  value={poForm.remarks}
                  onChange={e => setPoForm(f => ({ ...f, remarks: e.target.value }))}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  placeholder="특이사항 입력..."
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalAlert(null)}
                  className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={poLoading}
                  className="flex items-center gap-2 px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  <ShoppingCart size={14} />
                  {poLoading ? '생성 중...' : '발주서 생성'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
