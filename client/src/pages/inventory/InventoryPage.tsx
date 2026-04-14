import { useState, useEffect, useCallback } from 'react';
import { Search } from 'lucide-react';
import api from '../../services/api';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import type { Inventory } from '../../types';

export default function InventoryPage() {
  const [inventories, setInventories] = useState<Inventory[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [adjustModal, setAdjustModal] = useState(false);
  const [selected, setSelected] = useState<Inventory | null>(null);
  const [adjustForm, setAdjustForm] = useState({ qtyOnHand: 0, safetyStock: 0, reorderPoint: 0 });

  const fetchData = useCallback(async () => {
    const params: any = { page, limit: 20 };
    if (search) params.search = search;
    const { data } = await api.get('/inventory', { params });
    setInventories(data.inventories);
    setTotal(data.total);
  }, [page, search]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const openAdjust = (inv: Inventory) => {
    setSelected(inv);
    setAdjustForm({ qtyOnHand: inv.qtyOnHand, safetyStock: inv.safetyStock, reorderPoint: inv.reorderPoint });
    setAdjustModal(true);
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    await api.put(`/inventory/${selected.itemId}`, adjustForm);
    setAdjustModal(false);
    fetchData();
  };

  const handleUse = async (inv: Inventory) => {
    const qty = prompt(`"${inv.item?.nameKo}" 출고 수량을 입력하세요:`);
    if (!qty || isNaN(Number(qty)) || Number(qty) <= 0) return;
    try {
      await api.post(`/inventory/${inv.itemId}/use`, { quantity: Number(qty) });
      fetchData();
    } catch (err: any) {
      alert(err.response?.data?.error || '출고 처리 실패');
    }
  };

  const columns = [
    { key: 'sku', label: 'SKU', render: (r: Inventory) => r.item?.sku },
    { key: 'nameKo', label: '품목명', render: (r: Inventory) => r.item?.nameKo },
    { key: 'qtyOnHand', label: '현재고', className: 'text-right' },
    { key: 'qtyReserved', label: '예약', className: 'text-right' },
    { key: 'available', label: '가용재고', className: 'text-right font-medium', render: (r: Inventory) => r.qtyOnHand - r.qtyReserved },
    { key: 'qtyOnOrder', label: '발주중', className: 'text-right' },
    { key: 'safetyStock', label: '안전재고', className: 'text-right' },
    { key: 'reorderPoint', label: '발주점', className: 'text-right' },
    {
      key: 'actions', label: '', render: (r: Inventory) => (
        <div className="flex gap-2">
          <button onClick={(e) => { e.stopPropagation(); openAdjust(r); }} className="text-blue-600 hover:underline text-xs">조정</button>
          <button onClick={(e) => { e.stopPropagation(); handleUse(r); }} className="text-orange-600 hover:underline text-xs">출고</button>
        </div>
      ),
    },
  ];

  const rowClassName = (r: Inventory) => {
    const available = r.qtyOnHand - r.qtyReserved;
    return available <= r.reorderPoint ? 'bg-red-50' : '';
  };

  return (
    <div className="p-6">
      <h1 className="text-xl font-bold mb-6">재고 현황</h1>
      <div className="flex gap-3 mb-4">
        <div className="relative flex-1 max-w-sm">
          <Search size={16} className="absolute left-3 top-2.5 text-gray-400" />
          <input placeholder="SKU, 품목명 검색..." value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} className="w-full border rounded-lg pl-9 pr-3 py-2 text-sm" />
        </div>
      </div>

      <DataTable columns={columns} data={inventories} total={total} page={page} limit={20} onPageChange={setPage} rowClassName={rowClassName} />

      <Modal open={adjustModal} onClose={() => setAdjustModal(false)} title={`재고 조정 — ${selected?.item?.nameKo || ''}`}>
        <form onSubmit={handleAdjust} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">현재고</label>
            <input type="number" value={adjustForm.qtyOnHand} onChange={e => setAdjustForm({ ...adjustForm, qtyOnHand: Number(e.target.value) })} className="w-full border rounded px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">안전재고</label>
            <input type="number" value={adjustForm.safetyStock} onChange={e => setAdjustForm({ ...adjustForm, safetyStock: Number(e.target.value) })} className="w-full border rounded px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">발주점</label>
            <input type="number" value={adjustForm.reorderPoint} onChange={e => setAdjustForm({ ...adjustForm, reorderPoint: Number(e.target.value) })} className="w-full border rounded px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAdjustModal(false)} className="px-4 py-2 text-sm border rounded-lg">취소</button>
            <button type="submit" className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">저장</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
