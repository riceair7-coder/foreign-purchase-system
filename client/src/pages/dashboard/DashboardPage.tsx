import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ShoppingCart, Package, FileText, DollarSign, Ship, PackageCheck, Calculator, Clock } from 'lucide-react';
import api from '../../services/api';
import AlertCard from '../../components/AlertCard';
import { stageBadge } from '../../utils/stageBadge';
import type { PurchaseOrder, Inventory } from '../../types';

interface RecentCost {
  id: string;
  calculatedAt: string;
  unitCostKrw: number | string;
  totalCostKrw: number | string;
  qty: number;
  item: { id: string; nameKo: string; sku: string; unit: string } | null;
  po: { id: string; poNumber: string; currency: string; supplier: { companyName: string } | null } | null;
}

// ETA(도착예정일) 초과 통관 — 대금은 나갔는데 화물이 안 들어온 건을 별도 리스크로 본다(FP-005)
interface EtaOverdueItem {
  id: string;
  clearanceNo: string;
  blNumber: string | null;
  etaDate: string | null;
  poNumber: string | null;
  supplierName: string | null;
  currency: string | null;
  amount: string | null;
  paid: boolean;
  overdueDays: number;
}

interface DashboardData {
  alertCount: number;
  orderStats: Record<string, number>;
  recentOrders: PurchaseOrder[];
  lowStockItems: (Inventory & { available: number })[];
  remittancePending: number;
  clearanceInProgress: number;
  receiptInspecting: number;
  etaOverdue?: { count: number; paidCount: number; items: EtaOverdueItem[] };
  costUncalculated: number;
  recentCosts: RecentCost[];
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    api.get('/dashboard/stats').then(({ data }) => setData(data));
  }, []);

  if (!data) return <div className="p-6 text-gray-400">로딩 중...</div>;

  const { alertCount, orderStats, recentOrders, lowStockItems } = data;
  const recentCosts = data.recentCosts ?? [];
  const etaOverdue = data.etaOverdue ?? { count: 0, paidCount: 0, items: [] };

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
          title="초안 PO" value={orderStats.draft || 0}
          color="green" icon={<FileText size={32} />}
          onClick={() => navigate('/orders')}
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
          title="ETA 초과"
          value={etaOverdue.count}
          subtitle={etaOverdue.paidCount > 0 ? `송금완료 ${etaOverdue.paidCount}건 포함` : '도착예정일 경과'}
          color={etaOverdue.count > 0 ? 'red' : 'blue'} icon={<Clock size={32} />}
          onClick={() => navigate('/clearances')}
        />
        <AlertCard
          title="원가 미계산" value={data.costUncalculated} subtitle="입고완료 PO"
          color="green" icon={<Calculator size={32} />}
          onClick={() => navigate('/cost')}
        />
      </div>

      {/* ETA 초과 상세 — 대금이 이미 나간 건은 리스크가 더 크므로 '송금완료' 배지로 구분(FP-005) */}
      {etaOverdue.count > 0 && (
        <div className="bg-white rounded-lg shadow mb-8 border-l-4 border-red-400">
          <div className="px-4 py-3 border-b font-medium text-sm flex items-center gap-2">
            <Clock size={16} className="text-red-500" />
            ETA 초과 통관 ({etaOverdue.count}건)
            <span className="text-xs text-gray-400 font-normal">도착예정일이 지났으나 통관이 끝나지 않은 건</span>
          </div>
          <div className="divide-y">
            {etaOverdue.items.map(c => (
              <div key={c.id} className="px-4 py-3 flex items-center justify-between text-sm hover:bg-gray-50 cursor-pointer" onClick={() => navigate('/clearances')}>
                <div className="min-w-0">
                  <span className="font-medium">{c.clearanceNo}</span>
                  <span className="text-gray-400 ml-2">{c.poNumber} · {c.supplierName}</span>
                  {c.blNumber && <span className="text-gray-300 ml-2 text-xs">{c.blNumber}</span>}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {c.amount && <span className="text-gray-500">{c.currency} {Number(c.amount).toLocaleString()}</span>}
                  {c.paid && <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-800">송금완료</span>}
                  <span className="text-gray-400 text-xs">ETA {c.etaDate?.slice(0, 10)}</span>
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">+{c.overdueDays}일</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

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
                  {(() => { const b = stageBadge(o); return <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${b.cls}`}>{b.label}</span>; })()}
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

      {/* 최근 갱신된 원가 (입고 확정 시 자동 재계산) */}
      <div className="bg-white rounded-lg shadow mt-6">
        <div className="px-4 py-3 border-b font-medium text-sm flex items-center justify-between">
          <span>최근 갱신된 원가 (입고 반영, 최신 8건)</span>
          <span className="text-xs text-blue-600 cursor-pointer hover:underline" onClick={() => navigate('/cost')}>전체 보기 →</span>
        </div>
        <div className="divide-y">
          {recentCosts.length === 0 ? (
            <div className="p-6 text-center text-gray-400 text-sm">갱신된 원가가 없습니다.</div>
          ) : recentCosts.map(c => (
            <div key={c.id} className="px-4 py-3 flex items-center justify-between text-sm hover:bg-gray-50 cursor-pointer" onClick={() => navigate('/cost')}>
              <span className="font-medium">{c.item?.nameKo ?? '-'}</span>
              <span className="text-gray-900 font-medium">₩{Number(c.unitCostKrw).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
