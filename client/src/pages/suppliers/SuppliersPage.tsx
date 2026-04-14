import { useState, useEffect, useCallback } from 'react';
import { Plus, Search } from 'lucide-react';
import api from '../../services/api';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import type { Supplier } from '../../types';

const currencies = ['USD', 'EUR', 'JPY', 'CNY', 'KRW'];
const paymentOptions = ['T/T', 'L/C', 'D/P', 'D/A', 'O/A'];

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [form, setForm] = useState({ companyName: '', country: '', currency: 'USD', paymentTerms: '', contactName: '', contactEmail: '', contactPhone: '', bankInfo: '', remarks: '' });

  const fetchData = useCallback(async () => {
    const params: any = { page, limit: 20 };
    if (search) params.search = search;
    const { data } = await api.get('/suppliers', { params });
    setSuppliers(data.suppliers);
    setTotal(data.total);
  }, [page, search]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const openCreate = () => {
    setEditing(null);
    setForm({ companyName: '', country: '', currency: 'USD', paymentTerms: '', contactName: '', contactEmail: '', contactPhone: '', bankInfo: '', remarks: '' });
    setModalOpen(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setForm({ companyName: s.companyName, country: s.country, currency: s.currency, paymentTerms: s.paymentTerms || '', contactName: s.contactName || '', contactEmail: s.contactEmail || '', contactPhone: s.contactPhone || '', bankInfo: s.bankInfo || '', remarks: s.remarks || '' });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editing) await api.put(`/suppliers/${editing.id}`, form);
    else await api.post('/suppliers', form);
    setModalOpen(false);
    fetchData();
  };

  const columns = [
    { key: 'companyName', label: '업체명' },
    { key: 'country', label: '국가' },
    { key: 'currency', label: '통화' },
    { key: 'paymentTerms', label: '결제조건', render: (r: Supplier) => r.paymentTerms || '-' },
    { key: 'contactName', label: '담당자', render: (r: Supplier) => r.contactName || '-' },
    { key: 'contactEmail', label: '이메일', render: (r: Supplier) => r.contactEmail || '-' },
    {
      key: 'actions', label: '', render: (r: Supplier) => (
        <button onClick={(e) => { e.stopPropagation(); openEdit(r); }} className="text-blue-600 hover:underline text-xs">수정</button>
      ),
    },
  ];

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-bold">공급업체 관리</h1>
        <button onClick={openCreate} className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-blue-700">
          <Plus size={16} /> 업체 등록
        </button>
      </div>

      <div className="flex gap-3 mb-4">
        <div className="relative flex-1 max-w-sm">
          <Search size={16} className="absolute left-3 top-2.5 text-gray-400" />
          <input placeholder="업체명 검색..." value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} className="w-full border rounded-lg pl-9 pr-3 py-2 text-sm" />
        </div>
      </div>

      <DataTable columns={columns} data={suppliers} total={total} page={page} limit={20} onPageChange={setPage} onRowClick={openEdit} />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? '업체 수정' : '업체 등록'}>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="block text-sm font-medium mb-1">업체명 *</label>
              <input value={form.companyName} onChange={e => setForm({ ...form, companyName: e.target.value })} required className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">국가 *</label>
              <input value={form.country} onChange={e => setForm({ ...form, country: e.target.value })} required className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">통화</label>
              <select value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })} className="w-full border rounded px-3 py-2 text-sm">
                {currencies.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">결제조건</label>
              <select value={form.paymentTerms} onChange={e => setForm({ ...form, paymentTerms: e.target.value })} className="w-full border rounded px-3 py-2 text-sm">
                <option value="">선택</option>
                {paymentOptions.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">담당자</label>
              <input value={form.contactName} onChange={e => setForm({ ...form, contactName: e.target.value })} className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">이메일</label>
              <input type="email" value={form.contactEmail} onChange={e => setForm({ ...form, contactEmail: e.target.value })} className="w-full border rounded px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">전화</label>
              <input value={form.contactPhone} onChange={e => setForm({ ...form, contactPhone: e.target.value })} className="w-full border rounded px-3 py-2 text-sm" />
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
    </div>
  );
}
