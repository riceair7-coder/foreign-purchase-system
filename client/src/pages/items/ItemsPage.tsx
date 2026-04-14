import { useState, useEffect, useCallback } from 'react';
import { Plus, Search, Star } from 'lucide-react';
import api from '../../services/api';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import type { Item, ItemSupplier, Supplier } from '../../types';

const categories = ['FASTENER', 'BEARING', 'SEAL', 'VALVE', 'MOTOR', 'SENSOR', 'FILTER', 'PUMP', 'ETC'];

export default function ItemsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [form, setForm] = useState({ sku: '', nameKo: '', nameEn: '', category: 'ETC', unit: 'EA', leadTimeDays: 30, moq: 1, hsCode: '', originCountry: '', remarks: '' });

  // Supplier mapping state
  const [detailModal, setDetailModal] = useState(false);
  const [detailItem, setDetailItem] = useState<Item | null>(null);
  const [itemSuppliers, setItemSuppliers] = useState<ItemSupplier[]>([]);
  const [allSuppliers, setAllSuppliers] = useState<Supplier[]>([]);
  const [supForm, setSupForm] = useState({ supplierId: '', unitPrice: 0, priceCurrency: 'USD', moqOverride: '', leadTimeOverride: '', isPreferred: false });
  const [tab, setTab] = useState<'info' | 'suppliers'>('info');

  const fetchItems = useCallback(async () => {
    const params: any = { page, limit: 20 };
    if (search) params.search = search;
    if (catFilter) params.category = catFilter;
    const { data } = await api.get('/items', { params });
    setItems(data.items);
    setTotal(data.total);
  }, [page, search, catFilter]);

  useEffect(() => { fetchItems(); }, [fetchItems]);

  const openCreate = () => {
    setEditing(null);
    setForm({ sku: '', nameKo: '', nameEn: '', category: 'ETC', unit: 'EA', leadTimeDays: 30, moq: 1, hsCode: '', originCountry: '', remarks: '' });
    setModalOpen(true);
  };

  const openEdit = (item: Item) => {
    setEditing(item);
    setForm({ sku: item.sku, nameKo: item.nameKo, nameEn: item.nameEn || '', category: item.category, unit: item.unit, leadTimeDays: item.leadTimeDays, moq: item.moq, hsCode: item.hsCode || '', originCountry: item.originCountry || '', remarks: item.remarks || '' });
    setModalOpen(true);
  };

  const openDetail = async (item: Item) => {
    const { data } = await api.get(`/items/${item.id}`);
    setDetailItem(data);
    setItemSuppliers(data.suppliers || []);
    setTab('info');
    setDetailModal(true);
    // Load all suppliers for mapping
    const sData = await api.get('/suppliers', { params: { limit: 200 } });
    setAllSuppliers(sData.data.suppliers);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = { ...form, leadTimeDays: Number(form.leadTimeDays), moq: Number(form.moq) };
    if (editing) {
      await api.put(`/items/${editing.id}`, payload);
    } else {
      await api.post('/items', payload);
    }
    setModalOpen(false);
    fetchItems();
  };

  const handleDelete = async (item: Item) => {
    if (!confirm(`"${item.nameKo}" 품목을 비활성화하시겠습니까?`)) return;
    await api.delete(`/items/${item.id}`);
    fetchItems();
  };

  const addSupplierMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailItem) return;
    await api.post(`/items/${detailItem.id}/suppliers`, {
      ...supForm,
      unitPrice: Number(supForm.unitPrice),
      moqOverride: supForm.moqOverride ? Number(supForm.moqOverride) : null,
      leadTimeOverride: supForm.leadTimeOverride ? Number(supForm.leadTimeOverride) : null,
    });
    // Refresh
    const { data } = await api.get(`/items/${detailItem.id}`);
    setItemSuppliers(data.suppliers || []);
    setSupForm({ supplierId: '', unitPrice: 0, priceCurrency: 'USD', moqOverride: '', leadTimeOverride: '', isPreferred: false });
  };

  const columns = [
    { key: 'sku', label: 'SKU' },
    { key: 'nameKo', label: '품목명(한)' },
    { key: 'nameEn', label: '품목명(영)', render: (r: Item) => r.nameEn || '-' },
    { key: 'category', label: '카테고리' },
    { key: 'unit', label: '단위' },
    { key: 'moq', label: 'MOQ' },
    { key: 'inventory', label: '현재고', render: (r: Item) => r.inventory?.qtyOnHand ?? '-' },
    {
      key: 'actions', label: '', render: (r: Item) => (
        <div className="flex gap-2">
          <button onClick={(e) => { e.stopPropagation(); openDetail(r); }} className="text-green-600 hover:underline text-xs">상세</button>
          <button onClick={(e) => { e.stopPropagation(); openEdit(r); }} className="text-blue-600 hover:underline text-xs">수정</button>
          <button onClick={(e) => { e.stopPropagation(); handleDelete(r); }} className="text-red-500 hover:underline text-xs">삭제</button>
        </div>
      ),
    },
  ];

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-bold">품목 관리</h1>
        <button onClick={openCreate} className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-blue-700">
          <Plus size={16} /> 품목 등록
        </button>
      </div>

      <div className="flex gap-3 mb-4">
        <div className="relative flex-1 max-w-sm">
          <Search size={16} className="absolute left-3 top-2.5 text-gray-400" />
          <input placeholder="SKU, 품목명 검색..." value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} className="w-full border rounded-lg pl-9 pr-3 py-2 text-sm" />
        </div>
        <select value={catFilter} onChange={e => { setCatFilter(e.target.value); setPage(1); }} className="border rounded-lg px-3 py-2 text-sm">
          <option value="">전체 카테고리</option>
          {categories.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      <DataTable columns={columns} data={items} total={total} page={page} limit={20} onPageChange={setPage} onRowClick={openDetail} />

      {/* Create/Edit Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? '품목 수정' : '품목 등록'}>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1">SKU *</label>
              <input value={form.sku} onChange={e => setForm({ ...form, sku: e.target.value })} required className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">카테고리 *</label>
              <select value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} className="w-full border rounded px-3 py-2 text-sm">
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">품목명(한) *</label>
              <input value={form.nameKo} onChange={e => setForm({ ...form, nameKo: e.target.value })} required className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">품목명(영)</label>
              <input value={form.nameEn} onChange={e => setForm({ ...form, nameEn: e.target.value })} className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">단위</label>
              <select value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} className="w-full border rounded px-3 py-2 text-sm">
                {['EA', 'KG', 'M', 'SET', 'BOX', 'L'].map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">MOQ</label>
              <input type="number" value={form.moq} onChange={e => setForm({ ...form, moq: Number(e.target.value) })} min={1} className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">리드타임(일)</label>
              <input type="number" value={form.leadTimeDays} onChange={e => setForm({ ...form, leadTimeDays: Number(e.target.value) })} className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">HS Code</label>
              <input value={form.hsCode} onChange={e => setForm({ ...form, hsCode: e.target.value })} className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">원산지</label>
              <input value={form.originCountry} onChange={e => setForm({ ...form, originCountry: e.target.value })} className="w-full border rounded px-3 py-2 text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">비고</label>
            <textarea value={form.remarks} onChange={e => setForm({ ...form, remarks: e.target.value })} rows={2} className="w-full border rounded px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm border rounded-lg hover:bg-gray-50">취소</button>
            <button type="submit" className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700">{editing ? '수정' : '등록'}</button>
          </div>
        </form>
      </Modal>

      {/* Detail Modal with Tabs */}
      <Modal open={detailModal} onClose={() => setDetailModal(false)} title={`품목 상세 — ${detailItem?.nameKo || ''}`} wide>
        {detailItem && (
          <div>
            {/* Tabs */}
            <div className="flex gap-1 mb-4 border-b">
              <button onClick={() => setTab('info')} className={`px-4 py-2 text-sm -mb-px ${tab === 'info' ? 'border-b-2 border-blue-600 text-blue-600 font-medium' : 'text-gray-500'}`}>기본 정보</button>
              <button onClick={() => setTab('suppliers')} className={`px-4 py-2 text-sm -mb-px ${tab === 'suppliers' ? 'border-b-2 border-blue-600 text-blue-600 font-medium' : 'text-gray-500'}`}>공급업체 ({itemSuppliers.length})</button>
            </div>

            {tab === 'info' && (
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><span className="text-gray-500">SKU:</span> {detailItem.sku}</div>
                <div><span className="text-gray-500">카테고리:</span> {detailItem.category}</div>
                <div><span className="text-gray-500">품목명(한):</span> {detailItem.nameKo}</div>
                <div><span className="text-gray-500">품목명(영):</span> {detailItem.nameEn || '-'}</div>
                <div><span className="text-gray-500">단위:</span> {detailItem.unit}</div>
                <div><span className="text-gray-500">MOQ:</span> {detailItem.moq}</div>
                <div><span className="text-gray-500">리드타임:</span> {detailItem.leadTimeDays}일</div>
                <div><span className="text-gray-500">HS Code:</span> {detailItem.hsCode || '-'}</div>
                <div><span className="text-gray-500">원산지:</span> {detailItem.originCountry || '-'}</div>
                {detailItem.inventory && (
                  <>
                    <div><span className="text-gray-500">현재고:</span> {detailItem.inventory.qtyOnHand}</div>
                    <div><span className="text-gray-500">발주점:</span> {detailItem.inventory.reorderPoint}</div>
                  </>
                )}
              </div>
            )}

            {tab === 'suppliers' && (
              <div className="space-y-4">
                {/* Existing mappings */}
                {itemSuppliers.length > 0 && (
                  <table className="w-full text-sm border">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-3 py-2 text-left">공급업체</th>
                        <th className="px-3 py-2 text-right">단가</th>
                        <th className="px-3 py-2 text-right">통화</th>
                        <th className="px-3 py-2 text-right">MOQ</th>
                        <th className="px-3 py-2 text-right">리드타임</th>
                        <th className="px-3 py-2 text-center">선호</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {itemSuppliers.map(is => (
                        <tr key={is.id} className={is.isPreferred ? 'bg-yellow-50' : ''}>
                          <td className="px-3 py-2">{is.supplier?.companyName}</td>
                          <td className="px-3 py-2 text-right">{Number(is.unitPrice).toLocaleString()}</td>
                          <td className="px-3 py-2 text-right">{is.priceCurrency}</td>
                          <td className="px-3 py-2 text-right">{is.moqOverride ?? '-'}</td>
                          <td className="px-3 py-2 text-right">{is.leadTimeOverride ? `${is.leadTimeOverride}일` : '-'}</td>
                          <td className="px-3 py-2 text-center">{is.isPreferred && <Star size={14} className="inline text-yellow-500 fill-yellow-500" />}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {/* Add mapping form */}
                <div className="border-t pt-4">
                  <h3 className="text-sm font-medium mb-3">공급업체 매핑 추가</h3>
                  <form onSubmit={addSupplierMapping} className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">공급업체 *</label>
                      <select value={supForm.supplierId} onChange={e => setSupForm({ ...supForm, supplierId: e.target.value })} required className="w-full border rounded px-2 py-1.5 text-sm">
                        <option value="">선택</option>
                        {allSuppliers.filter(s => !itemSuppliers.some(is => is.supplierId === s.id)).map(s => (
                          <option key={s.id} value={s.id}>{s.companyName}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">단가 *</label>
                      <input type="number" value={supForm.unitPrice} onChange={e => setSupForm({ ...supForm, unitPrice: Number(e.target.value) })} min={0} step={0.01} required className="w-full border rounded px-2 py-1.5 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">통화</label>
                      <select value={supForm.priceCurrency} onChange={e => setSupForm({ ...supForm, priceCurrency: e.target.value })} className="w-full border rounded px-2 py-1.5 text-sm">
                        {['USD', 'EUR', 'JPY', 'CNY'].map(c => <option key={c}>{c}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">MOQ (override)</label>
                      <input type="number" value={supForm.moqOverride} onChange={e => setSupForm({ ...supForm, moqOverride: e.target.value })} className="w-full border rounded px-2 py-1.5 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">리드타임 (override)</label>
                      <input type="number" value={supForm.leadTimeOverride} onChange={e => setSupForm({ ...supForm, leadTimeOverride: e.target.value })} className="w-full border rounded px-2 py-1.5 text-sm" />
                    </div>
                    <div className="flex items-end gap-3">
                      <label className="flex items-center gap-1.5 text-sm">
                        <input type="checkbox" checked={supForm.isPreferred} onChange={e => setSupForm({ ...supForm, isPreferred: e.target.checked })} />
                        선호 업체
                      </label>
                      <button type="submit" className="px-3 py-1.5 text-sm bg-green-600 text-white rounded hover:bg-green-700">추가</button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
