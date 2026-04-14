import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ShoppingCart } from 'lucide-react';
import api from '../../services/api';
import type { InventoryAlert } from '../../types';

export default function AlertsPage() {
  const [alerts, setAlerts] = useState<InventoryAlert[]>([]);
  const navigate = useNavigate();

  useEffect(() => {
    api.get('/inventory/alerts').then(({ data }) => setAlerts(data));
  }, []);

  const createPo = async (alert: InventoryAlert) => {
    if (!alert.preferredSupplier) {
      window.alert('선호 공급업체가 설정되지 않았습니다. 먼저 품목에 공급업체를 매핑해주세요.');
      return;
    }
    try {
      await api.post('/orders', {
        supplierId: alert.preferredSupplier.id,
        currency: alert.preferredCurrency || 'USD',
        details: [{
          itemId: alert.itemId,
          qtyOrdered: alert.suggestedQty,
          unitPrice: alert.preferredPrice || 0,
          unit: alert.item?.unit || 'EA',
        }],
      });
      navigate(`/orders`);
    } catch (err: any) {
      window.alert(err.response?.data?.error || 'PO 생성 실패');
    }
  };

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
                  {a.preferredSupplier && (
                    <div className="text-xs text-gray-400 mt-1">
                      선호업체: {a.preferredSupplier.companyName} | 단가: {a.preferredCurrency} {Number(a.preferredPrice).toLocaleString()}
                    </div>
                  )}
                </div>
                <button
                  onClick={() => createPo(a)}
                  className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-blue-700 shrink-0"
                >
                  <ShoppingCart size={16} /> PO 생성
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
