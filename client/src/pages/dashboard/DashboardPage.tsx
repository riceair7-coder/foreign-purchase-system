import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ShoppingCart, Package, FileText, DollarSign, Ship, PackageCheck, Calculator } from 'lucide-react';
import api from '../../services/api';
import AlertCard from '../../components/AlertCard';
import StatusBadge from '../../components/StatusBadge';
import type { PurchaseOrder, Inventory } from '../../types';

interface DashboardData {
  alertCount: number;
  orderStats: Record<string, number>;
  recentOrders: PurchaseOrder[];
  lowStockItems: (Inventory & { available: number })[];
  remittancePending: number;
  clearanceInProgress: number;
  receiptInspecting: number;
  costUncalculated: number;
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    api.get('/dashboard/stats').then(({ data }) => setData(data));
  }, []);

  if (!data) return <div className="p-6 text-gray-400">로딩 중...</div>;

  const { alertCount, orderStats, recentOrders, lowStockItems } = data;

  return (
    <div className="p-6">
      <h1 className="text-xl font-bold mb-6">대시보드</h1>

      {/* Phase 1 카드 */}
      <div className="grid grid-cols-4 gap-4 mb-4">
        <AlertCard
          title="재고 부족 품목" value={alertCount} subtitle="발주점 이하"
          color="red" icon={<AlertTriangle size={32} />}
          onClick={() => navigate('/inventory/alerts')}
        />
        <AlertCard
          title="승인 대기" value={orderStats.pending || 0}
          color="yellow" icon={<ShoppingCart size={32} />}
          onClick={() => navigate('/orders')}
        />
        <AlertCard
          title="발주 진행중" value={orderStats.ordered || 0}
          color="blue" icon={<Package size={32} />}
          onClick={() => navigate('/orders')}
        />
        <AlertCard
          title="초안 PO" value={orderStats.draft || 0}
          color="green" icon={<FileText size={32} />}
          onClick={() => navigate('/orders')}
        />
      </div>

      {/* Phase 2 카드 */}
      <div className="grid grid-cols-4 gap-4 mb-8">
        <AlertCard
          title="송금 대기" value={data.remittancePending} subtitle="PENDING"
          color="yellow" icon={<DollarSign size={32} />}
          onClick={() => navigate('/remittances')}
        />
        <AlertCard
          title="통관 진행중" value={data.clearanceInProgress} subtitle="IN_TRANSIT ~ IN_CUSTOMS"
          color="blue" icon={<Ship size={32} />}
          onClick={() => navigate('/clearances')}
        />
        <AlertCard
          title="입고 미확정" value={data.receiptInspecting} subtitle="검수중"
          color="red" icon={<PackageCheck size={32} />}
          onClick={() => navigate('/receipts')}
        />
        <AlertCard
          title="원가 미계산" value={data.costUncalculated} subtitle="입고완료 PO"
          color="green" icon={<Calculator size={32} />}
          onClick={() => navigate('/cost')}
        />
      </div>

      <div className="grid grid-cols-2 gap-6">
        {/* 최근 발주 */}
        <div className="bg-white rounded-lg shadow">
          <div className="px-4 py-3 border-b font-medium text-sm">최근 발주 (최신 5건)</div>
          <div className="divide-y">
            {recentOrders.length === 0 ? (
              <div className="p-6 text-center text-gray-400 text-sm">발주 내역이 없습니다.</div>
            ) : recentOrders.map(o => (
              <div key={o.id} className="px-4 py-3 flex items-center justify-between text-sm hover:bg-gray-50 cursor-pointer" onClick={() => navigate('/orders')}>
                <div>
                  <span className="font-medium">{o.poNumber}</span>
                  <span className="text-gray-400 ml-2">{o.supplier?.companyName}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span>{o.currency} {Number(o.totalAmount).toLocaleString()}</span>
                  <StatusBadge status={o.status} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 재고 부족 */}
        <div className="bg-white rounded-lg shadow">
          <div className="px-4 py-3 border-b font-medium text-sm">재고 부족 품목 (상위 5개)</div>
          <div className="divide-y">
            {lowStockItems.length === 0 ? (
              <div className="p-6 text-center text-gray-400 text-sm">재고 부족 품목이 없습니다.</div>
            ) : lowStockItems.map(a => (
              <div key={a.id} className="px-4 py-3 flex items-center justify-between text-sm">
                <div>
                  <span className="font-medium">{a.item?.nameKo}</span>
                  <span className="text-gray-400 ml-2">{a.item?.sku}</span>
                </div>
                <div className="flex items-center gap-4">
                  <span className="text-red-600 font-medium">가용: {a.available}</span>
                  <span className="text-gray-400">발주점: {a.reorderPoint}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
