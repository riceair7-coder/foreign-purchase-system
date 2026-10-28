import { useState, useEffect, useCallback } from 'react';
import { Plus, Search, Star, Download, Trash2, RefreshCw } from 'lucide-react';
import api from '../../services/api';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import type { Item, ItemSupplier, Supplier } from '../../types';

// 단가는 소수점 넷째자리까지 표시
const fmtPrice = (n: any) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 4 });

// 외자앱 단위 → materialerp 단위 표기(materialerp 는 소문자·한글 단위를 쓴다)
const ERP_UNITS = ['개', '롤', '장', 'kg', 'set', '박스', 'cartridge'];
const toErpUnit = (u: string) => ({ EA: '개', KG: 'kg', SET: 'set', BOX: '박스' } as Record<string, string>)[u] || u;

type ErpStatus = 'ok' | 'not_foreign' | 'missing';

export default function ItemsPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  // 서버 검증 실패(400 등)가 조용히 삼켜져 '저장 버튼이 안 눌린다'로 보이던 문제 → 모달에 사유 표시
  const [saveError, setSaveError] = useState('');
  const [importModal, setImportModal] = useState(false);
  const [importItems, setImportItems] = useState<any[]>([]);
  const [importSearch, setImportSearch] = useState('');
  const [importSelected, setImportSelected] = useState<Set<string>>(new Set());
  const [importLoading, setImportLoading] = useState(false);
  const [importMsg, setImportMsg] = useState('');
  const [syncLoading, setSyncLoading] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [editing, setEditing] = useState<Item | null>(null);
  const [form, setForm] = useState({ sku: '', nameKo: '', nameEn: '', category: 'ETC', specification: '', unit: 'EA', leadTimeDays: 30, moq: 1, hsCode: '', originCountry: '', remarks: '', unitPrice: '' as string | number, currency: 'USD' });

  // Supplier mapping state
  const [detailModal, setDetailModal] = useState(false);
  const [detailItem, setDetailItem] = useState<Item | null>(null);
  const [itemSuppliers, setItemSuppliers] = useState<ItemSupplier[]>([]);
  const [allSuppliers, setAllSuppliers] = useState<Supplier[]>([]);
  const [supForm, setSupForm] = useState({ supplierId: '', unitPrice: 0, priceCurrency: 'USD', moqOverride: '', leadTimeOverride: '', isPreferred: false });
  const [tab, setTab] = useState<'info' | 'suppliers'>('info');
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());

  // materialerp 연동 상태(SKU별) + 수동 등록 모달
  const [erpStatus, setErpStatus] = useState<Record<string, ErpStatus>>({});
  const [erpDepartments, setErpDepartments] = useState<{ id: number; name: string }[]>([]);
  const [erpItem, setErpItem] = useState<Item | null>(null);
  const [erpForm, setErpForm] = useState({ name: '', specification: '', category: '', unit: '', unitPrice: '' as string | number, currency: 'USD', departmentId: '', unitsPerBox: '' });
  const [erpSaving, setErpSaving] = useState(false);
  const [erpError, setErpError] = useState('');

  const fetchErpStatus = useCallback(async (list: Item[]) => {
    if (!list.length) { setErpStatus({}); return; }
    try {
      const { data } = await api.get('/items/materialerp-status', { params: { skus: list.map(i => i.sku).join(',') } });
      setErpStatus(Object.fromEntries((data as Array<{ code: string; status: ErpStatus }>).map(d => [d.code, d.status])));
    } catch {
      setErpStatus({});
    }
  }, []);

  const fetchItems = useCallback(async () => {
    const params: any = { page, limit: 20 };
    if (search) params.search = search;
    if (catFilter) params.category = catFilter;
    const [{ data }, catRes] = await Promise.all([
      api.get('/items', { params }),
      api.get('/items/categories'),
    ]);
    setItems(data.items);
    setTotal(data.total);
    setCategories(catRes.data);
    fetchErpStatus(data.items);
  }, [page, search, catFilter, fetchErpStatus]);

  const openErpRegister = async (item: Item) => {
    setErpError('');
    setErpItem(item);
    setErpForm({
      name: item.nameKo,
      specification: item.specification || '',
      category: item.category,
      unit: toErpUnit(item.unit),
      unitPrice: item.unitPrice != null ? Number(item.unitPrice) : '',
      currency: item.currency || 'USD',
      departmentId: '',
      unitsPerBox: '',
    });
    if (!erpDepartments.length) {
      try {
        const { data } = await api.get('/items/materialerp-departments');
        setErpDepartments(data);
      } catch {
        setErpError('materialerp 부서 목록을 불러오지 못했습니다.');
      }
    }
  };

  const submitErpRegister = async (e: React.FormEvent, markForeign = false) => {
    e.preventDefault();
    if (!erpItem) return;
    setErpSaving(true);
    setErpError('');
    try {
      await api.post(`/items/${erpItem.id}/register-materialerp`, {
        ...erpForm,
        unitPrice: erpForm.unitPrice === '' ? null : Number(erpForm.unitPrice),
        unitsPerBox: erpForm.unitsPerBox === '' ? null : Number(erpForm.unitsPerBox),
        departmentId: Number(erpForm.departmentId),
        markForeign,
      });
      setErpItem(null);
      fetchErpStatus(items);
    } catch (err: any) {
      const d = err?.response?.data;
      // 같은 코드가 외자 체크 없이 이미 있으면, 새로 만들지 않고 외자 체크로 전환할지 묻는다
      if (err?.response?.status === 409 && d?.status === 'not_foreign' && !markForeign) {
        if (confirm(`materialerp에 같은 코드(${erpItem.sku})의 품목 "${d.name}"이(가) 외자 체크 없이 이미 있습니다.\n이 품목을 외자 품목으로 체크할까요? (새로 만들지 않습니다)`)) {
          return submitErpRegister(e, true);
        }
      }
      setErpError(d?.error || 'materialerp 등록에 실패했습니다.');
    } finally {
      setErpSaving(false);
    }
  };

  useEffect(() => { fetchItems(); }, [fetchItems]);

  const fetchFromMaterialerp = async (search = '') => {
    setImportLoading(true);
    try {
      const params = new URLSearchParams({ token: 'fp-materialerp-token-2026' });
      if (search) params.set('search', search);
      const url = `/materialerp/api/foreign_materials.php?${params.toString()}`;
      const res = await fetch(url);
      const data = await res.json();
      setImportItems(data.data || []);
    } catch (e) {
      setImportItems([]);
    } finally {
      setImportLoading(false);
    }
  };

  const openImportModal = () => {
    setImportSelected(new Set());
    setImportSearch('');
    setImportMsg('');
    setImportModal(true);
    fetchFromMaterialerp();
  };

  const handleImport = async () => {
    const selected = importItems.filter(i => importSelected.has(i.code));
    if (!selected.length) return;
    setImportLoading(true);
    try {
      const { data } = await api.post('/items/import-from-materialerp', { items: selected });
      setImportMsg(`완료: ${data.created}개 신규 등록${data.reactivated ? ', ' + data.reactivated + '개 재활성화' : ''}${data.priceUpdated ? ', ' + data.priceUpdated + '개 단가 갱신' : ''}${data.skipped ? ', ' + data.skipped + '개 건너뜀' : ''}${data.errors.length ? ', ' + data.errors.length + '개 오류' : ''}`  );
      fetchItems();
    } finally {
      setImportLoading(false);
    }
  };

  const handleSyncInventory = async () => {
    setSyncLoading(true);
    setSyncMsg('');
    try {
      const { data } = await api.post('/items/sync-inventory');
      setSyncMsg(`동기화 완료: ${data.updated}개 업데이트, ${data.skipped}개 건너뜀 (전체 ${data.total}개)`);
      fetchItems();
    } catch (e: any) {
      setSyncMsg(`오류: ${e.response?.data?.message || e.message}`);
    } finally {
      setSyncLoading(false);
    }
  };

  const openCreate = () => {
    setSaveError('');
    setEditing(null);
    setForm({ sku: '', nameKo: '', nameEn: '', category: 'ETC', specification: '', unit: 'EA', leadTimeDays: 30, moq: 1, hsCode: '', originCountry: '', remarks: '', unitPrice: '', currency: 'USD' });
    setModalOpen(true);
  };

  const openEdit = (item: Item) => {
    setSaveError('');
    setEditing(item);
    setForm({ sku: item.sku, nameKo: item.nameKo, nameEn: item.nameEn || '', category: item.category, specification: item.specification || '', unit: item.unit, leadTimeDays: item.leadTimeDays, moq: item.moq, hsCode: item.hsCode || '', originCountry: item.originCountry || '', remarks: item.remarks || '', unitPrice: item.unitPrice != null ? Number(item.unitPrice) : '', currency: item.currency || 'USD' });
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
    setSaveError('');
    try {
      let created: Item | null = null;
      if (editing) {
        await api.put(`/items/${editing.id}`, payload);
      } else {
        created = (await api.post('/items', payload)).data;
      }
      setModalOpen(false);
      fetchItems();
      // 외자앱에서 새로 만든 품목은 materialerp 에 없으면 입고 재고가 반영되지 않는다 → 등록 여부를 묻는다(자동 등록 아님)
      if (created && confirm('materialerp 품목에도 등록하시겠습니까?\n(등록하지 않으면 입고 확정 시 materialerp 재고에 반영되지 않습니다)')) {
        openErpRegister(created);
      }
    } catch (err: any) {
      setSaveError(err?.response?.data?.error || '저장에 실패했습니다. 잠시 후 다시 시도하세요.');
    }
  };

  const handleBulkDelete = async () => {
    if (selectedItems.size === 0) return;
    if (!confirm(`선택한 ${selectedItems.size}개 품목을 비활성화하시겠습니까?`)) return;
    await api.delete('/items/bulk', { data: { ids: Array.from(selectedItems) } });
    setSelectedItems(new Set());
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

  const allSelected = items.length > 0 && items.every(i => selectedItems.has(i.id));
  const toggleAll = () => {
    if (allSelected) setSelectedItems(new Set());
    else setSelectedItems(new Set(items.map(i => i.id)));
  };

  const columns = [
    {
      key: '_select',
      label: (<input type="checkbox" checked={allSelected} onChange={toggleAll} className="cursor-pointer" />) as any,
      render: (r: Item) => (
        <input type="checkbox" checked={selectedItems.has(r.id)}
          onChange={e => {
            const next = new Set(selectedItems);
            e.target.checked ? next.add(r.id) : next.delete(r.id);
            setSelectedItems(next);
          }}
          onClick={e => e.stopPropagation()}
          className="cursor-pointer"
        />
      ),
    },
    { key: 'sku', label: 'SKU' },
    { key: 'nameKo', label: '품목명(한)' },
    { key: 'nameEn', label: '품목명(영)', render: (r: Item) => r.nameEn || '-' },
    { key: 'specification', label: '규격', render: (r: Item) => (r as any).specification || '-' },
    { key: 'category', label: '카테고리' },
    { key: 'unit', label: '단위' },
    { key: 'unitPrice', label: '단가', className: 'text-right', render: (r: Item) => r.unitPrice != null && Number(r.unitPrice) > 0 ? `${fmtPrice(r.unitPrice)} ${r.currency || ''}` : '-' },
    { key: 'moq', label: 'MOQ' },
    { key: 'inventory', label: '현재고', render: (r: Item) => r.inventory?.qtyOnHand ?? '-' },
    {
      key: '_erp', label: 'materialerp', render: (r: Item) => {
        const s = erpStatus[r.sku];
        if (!s) return <span className="text-xs text-gray-300">-</span>;
        if (s === 'ok') return <span className="text-xs px-2 py-0.5 rounded-full bg-green-50 text-green-700">연동됨</span>;
        return (
          <button
            onClick={(e) => { e.stopPropagation(); openErpRegister(r); }}
            title="materialerp에 없으면 입고 확정 시 재고가 반영되지 않습니다"
            className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-300 hover:bg-amber-100 whitespace-nowrap"
          >
            {s === 'not_foreign' ? '외자 미체크 · 등록' : '미등록 · 등록'}
          </button>
        );
      },
    },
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
        <div className="flex gap-2">
          {selectedItems.size > 0 && (
            <button onClick={handleBulkDelete} className="flex items-center gap-2 bg-red-500 text-white px-4 py-2 rounded-lg text-sm hover:bg-red-600">
              <Trash2 size={16} /> {selectedItems.size}개 삭제
            </button>
          )}
          <button onClick={handleSyncInventory} disabled={syncLoading} className="flex items-center gap-2 bg-teal-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-teal-700 disabled:opacity-50">
            <RefreshCw size={16} className={syncLoading ? 'animate-spin' : ''} /> 현재고 동기화
          </button>
          <button onClick={openImportModal} className="flex items-center gap-2 bg-green-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-green-700">
            <Download size={16} /> materialerp에서 가져오기
          </button>
          <button onClick={openCreate} className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-blue-700">
            <Plus size={16} /> 품목 등록
          </button>
        </div>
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

      {syncMsg && (
        <div className={`mb-3 text-sm px-3 py-2 rounded ${syncMsg.startsWith('오류') ? 'text-red-700 bg-red-50' : 'text-teal-700 bg-teal-50'}`}>
          {syncMsg}
        </div>
      )}

      <DataTable columns={columns} data={items} total={total} page={page} limit={20} onPageChange={setPage} onRowClick={openDetail} />

      {/* Create/Edit Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? '품목 수정' : '품목 등록'}>
        <form onSubmit={handleSave} className="space-y-4">
          {saveError && (
            <div className="rounded-lg border px-3 py-2 text-sm" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>
              {saveError}
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1">SKU *</label>
              <input value={form.sku} onChange={e => setForm({ ...form, sku: e.target.value })} required className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">카테고리 *</label>
              <input list="category-options" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} placeholder="선택 또는 새 카테고리 입력" className="w-full border rounded px-3 py-2 text-sm" />
              <datalist id="category-options">
                {categories.map(c => <option key={c} value={c} />)}
              </datalist>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">품목명(한) *</label>
              <input value={form.nameKo} onChange={e => setForm({ ...form, nameKo: e.target.value })} required className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">품목명(영)</label>
              <input value={form.nameEn} onChange={e => setForm({ ...form, nameEn: e.target.value })} className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div className="col-span-2">
              <label className="block text-sm font-medium mb-1">규격</label>
              <input value={form.specification} onChange={e => setForm({ ...form, specification: e.target.value })} placeholder="예: G4R, 44인치, 100x200mm" className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">단위</label>
              <select value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} className="w-full border rounded px-3 py-2 text-sm">
                {/* 기존 데이터에 있는 단위(롤/장/set 등)가 목록에 없으면 편집 시 빈칸으로 보이므로 현재 값을 항상 포함 */}
                {Array.from(new Set(['EA', '롤', 'KG', 'M', 'SET', 'BOX', 'L', ...(form.unit ? [form.unit] : [])])).map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">단가</label>
              <div className="flex gap-2">
                <input type="number" value={form.unitPrice} onChange={e => setForm({ ...form, unitPrice: e.target.value })} min={0} step={0.0001} placeholder="0" className="flex-1 border rounded px-3 py-2 text-sm" />
                <select value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })} className="w-24 border rounded px-2 py-2 text-sm">
                  {['KRW', 'USD', 'CNY', 'JPY', 'EUR'].map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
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
                <div><span className="text-gray-500">규격:</span> {(detailItem as any).specification || '-'}</div>
                <div><span className="text-gray-500">단위:</span> {detailItem.unit}</div>
                <div><span className="text-gray-500">단가:</span> {detailItem.unitPrice != null && Number(detailItem.unitPrice) > 0 ? `${fmtPrice(detailItem.unitPrice)} ${detailItem.currency || ''}` : '-'}</div>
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
                        <th className="px-3 py-2 text-right">최소재고(MOQ)</th>
                        <th className="px-3 py-2 text-right">리드타임</th>
                        <th className="px-3 py-2 text-center">선호</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {itemSuppliers.map(is => (
                        <tr key={is.id} className={is.isPreferred ? 'bg-yellow-50' : ''}>
                          <td className="px-3 py-2">{is.supplier?.companyName}</td>
                          <td className="px-3 py-2 text-right">{fmtPrice(is.unitPrice)}</td>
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
                      <input type="number" value={supForm.unitPrice} onChange={e => setSupForm({ ...supForm, unitPrice: Number(e.target.value) })} min={0} step={0.0001} required className="w-full border rounded px-2 py-1.5 text-sm" />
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

      {/* materialerp 수동 등록 modal */}
      <Modal open={!!erpItem} onClose={() => setErpItem(null)} title="materialerp 품목 등록">
        {erpItem && (
          <form onSubmit={submitErpRegister} className="space-y-4">
            <p className="text-xs text-gray-500">materialerp 품목관리에 외자 품목으로 등록합니다. 코드는 SKU와 같아야 입고 확정 시 재고가 반영됩니다.</p>
            {erpError && (
              <div className="rounded-lg border px-3 py-2 text-sm" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>
                {erpError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1">코드(SKU)</label>
                <input value={erpItem.sku} readOnly className="w-full border rounded px-3 py-2 text-sm bg-gray-50 font-mono" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">사용부서 *</label>
                <select value={erpForm.departmentId} onChange={e => setErpForm({ ...erpForm, departmentId: e.target.value })} required className="w-full border rounded px-3 py-2 text-sm">
                  <option value="">선택</option>
                  {erpDepartments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">품목명 *</label>
                <input value={erpForm.name} onChange={e => setErpForm({ ...erpForm, name: e.target.value })} required className="w-full border rounded px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">규격</label>
                <input value={erpForm.specification} onChange={e => setErpForm({ ...erpForm, specification: e.target.value })} className="w-full border rounded px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">카테고리</label>
                <input value={erpForm.category} onChange={e => setErpForm({ ...erpForm, category: e.target.value })} className="w-full border rounded px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">단위 *</label>
                <input list="erp-unit-options" value={erpForm.unit} onChange={e => setErpForm({ ...erpForm, unit: e.target.value })} required className="w-full border rounded px-3 py-2 text-sm" />
                <datalist id="erp-unit-options">
                  {ERP_UNITS.map(u => <option key={u} value={u} />)}
                </datalist>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">단가</label>
                <div className="flex gap-2">
                  <input type="number" value={erpForm.unitPrice} onChange={e => setErpForm({ ...erpForm, unitPrice: e.target.value })} min={0} step={0.0001} className="flex-1 border rounded px-3 py-2 text-sm" />
                  <select value={erpForm.currency} onChange={e => setErpForm({ ...erpForm, currency: e.target.value })} className="w-24 border rounded px-2 py-2 text-sm">
                    {['KRW', 'USD', 'CNY', 'JPY', 'EUR'].map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">박스당 수량</label>
                <input type="number" value={erpForm.unitsPerBox} onChange={e => setErpForm({ ...erpForm, unitsPerBox: e.target.value })} min={0} step={0.01} placeholder="예: 20 (kg/통)" className="w-full border rounded px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setErpItem(null)} className="px-4 py-2 text-sm border rounded-lg hover:bg-gray-50">취소</button>
              <button type="submit" disabled={erpSaving} className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">{erpSaving ? '등록 중...' : 'materialerp에 등록'}</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Import from materialerp modal */}
      <Modal open={importModal} onClose={() => setImportModal(false)} title="materialerp 외자 품목 가져오기" wide>
        <div className="space-y-3">
          <div className="flex gap-2">
            <input
              placeholder="품목명, 코드 검색..."
              value={importSearch}
              onChange={e => setImportSearch(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && fetchFromMaterialerp(importSearch)}
              className="flex-1 border rounded-lg px-3 py-2 text-sm"
            />
            <button onClick={() => fetchFromMaterialerp(importSearch)} className="px-4 py-2 text-sm bg-gray-100 rounded-lg hover:bg-gray-200">검색</button>
            <button
              onClick={() => {
                if (importSelected.size === importItems.length) {
                  setImportSelected(new Set());
                } else {
                  setImportSelected(new Set(importItems.map((i: any) => i.code)));
                }
              }}
              className="px-3 py-2 text-sm bg-gray-100 rounded-lg hover:bg-gray-200"
            >
              {importSelected.size === importItems.length && importItems.length > 0 ? '전체 해제' : '전체 선택'}
            </button>
          </div>
          {importLoading ? (
            <div className="text-center py-8 text-gray-500">불러오는 중...</div>
          ) : importItems.length === 0 ? (
            <div className="text-center py-8 text-gray-400">외자 품목이 없습니다.<br/>materialerp에서 품목에 외자 체크를 하세요.</div>
          ) : (
            <div className="max-h-80 overflow-y-auto border rounded">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 sticky top-0">
                  <tr>
                    <th className="px-3 py-2 w-8"></th>
                    <th className="px-3 py-2 text-left">코드(SKU)</th>
                    <th className="px-3 py-2 text-left">품목명</th>
                    <th className="px-3 py-2 text-left">규격</th>
                    <th className="px-3 py-2 text-left">카테고리</th>
                    <th className="px-3 py-2 text-left">단위</th>
                    <th className="px-3 py-2 text-right">단가</th>
                    <th className="px-3 py-2 text-right">현재고</th>
                    <th className="px-3 py-2 text-right">최소재고(MOQ)</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {importItems.map((item: any) => (
                    <tr key={item.code} className={`cursor-pointer hover:bg-blue-50 ${importSelected.has(item.code) ? 'bg-blue-50' : ''}`}
                        onClick={() => {
                          const next = new Set(importSelected);
                          next.has(item.code) ? next.delete(item.code) : next.add(item.code);
                          setImportSelected(next);
                        }}>
                      <td className="px-3 py-2 text-center">
                        <input type="checkbox" readOnly checked={importSelected.has(item.code)} className="pointer-events-none" />
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{item.code}</td>
                      <td className="px-3 py-2">{item.name}</td>
                      <td className="px-3 py-2 text-gray-500">{item.specification || '-'}</td>
                      <td className="px-3 py-2 text-gray-500">{item.category}</td>
                      <td className="px-3 py-2">{item.unit}</td>
                      <td className="px-3 py-2 text-right">{item.unit_price != null && Number(item.unit_price) > 0 ? `${fmtPrice(item.unit_price)} ${item.currency || ''}` : '-'}</td>
                      <td className="px-3 py-2 text-right font-medium">{Number(item.current_stock).toLocaleString()}</td>
                      <td className="px-3 py-2 text-right">{Math.ceil(Number(item.moq))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {importMsg && <div className="text-sm text-green-700 bg-green-50 px-3 py-2 rounded">{importMsg}</div>}
          <div className="flex justify-between items-center pt-2">
            <span className="text-sm text-gray-500">{importSelected.size}개 선택됨</span>
            <div className="flex gap-2">
              <button onClick={() => setImportModal(false)} className="px-4 py-2 text-sm border rounded-lg hover:bg-gray-50">닫기</button>
              <button
                onClick={handleImport}
                disabled={importSelected.size === 0 || importLoading}
                className="px-4 py-2 text-sm bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50"
              >
                {importLoading ? '등록 중...' : `${importSelected.size}개 등록`}
              </button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
