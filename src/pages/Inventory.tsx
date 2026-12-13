import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { getErrorMessage, formatMoney, formatQty, todayISO } from '@/lib/format';
import type { Category, Product, ProductUnit } from '@/lib/types';
import Button from '@/components/Button';
import Notice from '@/components/Notice';
import Modal from '@/components/Modal';
import EmptyState from '@/components/EmptyState';
import { Plus, Pencil, Search, AlertTriangle, Archive, ArchiveRestore } from 'lucide-react';

const UNITS: ProductUnit[] = ['piece', 'box', 'kg', 'gram', 'liter', 'meter', 'pack'];

interface Draft {
  id?: string;
  name: string;
  category_id: string;
  unit: ProductUnit;
  sku: string;
  selling_price: string;
  reorder_level: string;
  is_active: boolean;
}

const emptyDraft: Draft = {
  name: '', category_id: '', unit: 'piece', sku: '',
  selling_price: '', reorder_level: '0', is_active: true,
};

export default function Inventory() {
  const { hasRole } = useAuth();
  const canEdit = hasRole(['admin', 'manager']);
  const canDelete = hasRole(['admin']);

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);

  const [catModal, setCatModal] = useState(false);
  const [catDraft, setCatDraft] = useState({ name: '', description: '' });

  const [productModal, setProductModal] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [busy, setBusy] = useState(false);

  const [lowOnly, setLowOnly] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [prodRes, catRes] = await Promise.all([
      supabase.from('products').select('*').order('name'),
      supabase.from('categories').select('*').order('name'),
    ]);
    if (prodRes.error) setError(getErrorMessage(prodRes.error));
    if (catRes.error) setError(getErrorMessage(catRes.error));
    setProducts((prodRes.data as Product[]) ?? []);
    setCategories((catRes.data as Category[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = products.filter((p) => {
    if (!showInactive && !p.is_active) return false;
    if (lowOnly && p.stock_qty > p.reorder_level) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
  });

  const openCreate = () => { setDraft(emptyDraft); setProductModal(true); };
  const openEdit = (p: Product) => {
    setDraft({
      id: p.id, name: p.name, category_id: p.category_id ?? '', unit: p.unit,
      sku: p.sku, selling_price: String(p.selling_price),
      reorder_level: String(p.reorder_level), is_active: p.is_active,
    });
    setProductModal(true);
  };

  const saveProduct = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    const payload = {
      name: draft.name.trim(),
      category_id: draft.category_id || null,
      unit: draft.unit,
      sku: draft.sku.trim().toUpperCase(),
      selling_price: Number(draft.selling_price),
      reorder_level: Number(draft.reorder_level),
      is_active: draft.is_active,
    };
    if (!payload.name || !payload.sku || isNaN(payload.selling_price) || payload.selling_price < 0) {
      setError('Name, SKU and a non-negative selling price are required.');
      setBusy(false);
      return;
    }
    const { error: err } = draft.id
      ? await supabase.from('products').update(payload).eq('id', draft.id)
      : await supabase.from('products').insert(payload);
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setProductModal(false);
    setNotice(draft.id ? 'Product updated. Existing transaction history is preserved.' : 'Product created.');
    load();
  };

  const toggleActive = async (p: Product) => {
    setError(null); setNotice(null);
    const { error: err } = await supabase.from('products').update({ is_active: !p.is_active }).eq('id', p.id);
    if (err) { setError(getErrorMessage(err)); return; }
    setNotice(p.is_active ? `Product "${p.name}" deactivated. History preserved.` : `Product "${p.name}" reactivated.`);
    load();
  };

  const saveCategory = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    const { error: err } = await supabase.from('categories').insert({
      name: catDraft.name.trim(), description: catDraft.description.trim(),
    });
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setCatModal(false);
    setCatDraft({ name: '', description: '' });
    setNotice('Category created.');
    load();
  };

  const deleteCategory = async (c: Category) => {
    setError(null); setNotice(null);
    const { error: err } = await supabase.from('categories').delete().eq('id', c.id);
    if (err) {
      setError(getErrorMessage(err).includes('foreign key')
        ? `Category "${c.name}" is used by products and cannot be removed (FR-INV-02).`
        : getErrorMessage(err));
      return;
    }
    setNotice('Category removed.');
    load();
  };

  const lowStockCount = products.filter((p) => p.is_active && p.stock_qty <= p.reorder_level).length;

  return (
    <div className="space-y-5">
      {error && <Notice message={error} kind="error" onDismiss={() => setError(null)} />}
      {notice && <Notice message={notice} kind="success" onDismiss={() => setNotice(null)} />}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-56 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or SKU…"
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)}
            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
          Low stock only ({lowStockCount})
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)}
            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
          Show deactivated
        </label>
        {canEdit && (
          <>
            <Button variant="secondary" onClick={() => setCatModal(true)}>Categories</Button>
            <Button onClick={openCreate}><Plus className="w-4 h-4" /> New product</Button>
          </>
        )}
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading products…</div>
      ) : filtered.length === 0 ? (
        <EmptyState>No products match. Create your first product to start tracking stock.</EmptyState>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Unit</th>
                <th className="px-4 py-3 text-right">On hand</th>
                <th className="px-4 py-3 text-right">Reorder at</th>
                <th className="px-4 py-3 text-right">Cost</th>
                <th className="px-4 py-3 text-right">Price</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => {
                const low = p.stock_qty <= p.reorder_level;
                return (
                  <tr key={p.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{p.sku}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{p.name}</td>
                    <td className="px-4 py-3 text-slate-600">{categories.find((c) => c.id === p.category_id)?.name ?? '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{p.unit}</td>
                    <td className={`px-4 py-3 text-right font-medium ${low ? 'text-red-600' : 'text-slate-900'}`}>
                      {formatQty(p.stock_qty)}
                      {low && <AlertTriangle className="inline w-4 h-4 ml-1.5 text-red-500" aria-label="Low stock" />}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600">{formatQty(p.reorder_level)}</td>
                    <td className="px-4 py-3 text-right text-slate-600">{formatMoney(p.current_cost)}</td>
                    <td className="px-4 py-3 text-right text-slate-900">{formatMoney(p.selling_price)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${p.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                        {p.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {canEdit && (
                        <>
                          <button onClick={() => openEdit(p)} className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50" title="Edit">
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button onClick={() => toggleActive(p)} className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-amber-50" title={p.is_active ? 'Deactivate' : 'Activate'}>
                            {p.is_active ? <Archive className="w-4 h-4" /> : <ArchiveRestore className="w-4 h-4" />}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Product modal */}
      <Modal open={productModal} onClose={() => setProductModal(false)} title={draft.id ? 'Edit product' : 'New product'}>
        <form onSubmit={saveProduct} className="space-y-4">
          <div>
            <label htmlFor="p-name" className="block text-sm font-medium text-slate-700 mb-1">Name</label>
            <input id="p-name" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="p-sku" className="block text-sm font-medium text-slate-700 mb-1">SKU (unique)</label>
              <input id="p-sku" required value={draft.sku} onChange={(e) => setDraft({ ...draft, sku: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="p-unit" className="block text-sm font-medium text-slate-700 mb-1">Unit of measurement</label>
              <select id="p-unit" value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value as ProductUnit })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="p-cat" className="block text-sm font-medium text-slate-700 mb-1">Category</label>
            <select id="p-cat" value={draft.category_id} onChange={(e) => setDraft({ ...draft, category_id: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
              <option value="">— none —</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {categories.length === 0 && (
              <p className="mt-1 text-xs text-slate-500">No categories yet — use the Categories button to add one.</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="p-price" className="block text-sm font-medium text-slate-700 mb-1">Selling price</label>
              <input id="p-price" type="number" min="0" step="0.01" required value={draft.selling_price}
                onChange={(e) => setDraft({ ...draft, selling_price: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="p-reorder" className="block text-sm font-medium text-slate-700 mb-1">Reorder level</label>
              <input id="p-reorder" type="number" min="0" step="0.0001" value={draft.reorder_level}
                onChange={(e) => setDraft({ ...draft, reorder_level: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={draft.is_active} onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
            Active
          </label>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setProductModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>{draft.id ? 'Save changes' : 'Create product'}</Button>
          </div>
        </form>
      </Modal>

      {/* Categories modal */}
      <Modal open={catModal} onClose={() => setCatModal(false)} title="Product categories">
        <div className="space-y-4">
          <form onSubmit={saveCategory} className="flex items-end gap-3">
            <div className="flex-1">
              <label htmlFor="c-name" className="block text-sm font-medium text-slate-700 mb-1">New category name</label>
              <input id="c-name" required value={catDraft.name} onChange={(e) => setCatDraft({ ...catDraft, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div className="flex-1">
              <label htmlFor="c-desc" className="block text-sm font-medium text-slate-700 mb-1">Description</label>
              <input id="c-desc" value={catDraft.description} onChange={(e) => setCatDraft({ ...catDraft, description: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <Button type="submit" busy={busy}><Plus className="w-4 h-4" /> Add</Button>
          </form>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {categories.length === 0 ? (
              <p className="text-sm text-slate-500 p-4">No categories yet.</p>
            ) : categories.map((c) => (
              <div key={c.id} className="flex items-center justify-between px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{c.name}</p>
                  {c.description && <p className="text-xs text-slate-500">{c.description}</p>}
                </div>
                {canDelete && (
                  <Button variant="ghost" onClick={() => deleteCategory(c)}>Remove</Button>
                )}
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500">Categories used by products cannot be removed (FR-INV-02).</p>
        </div>
      </Modal>
    </div>
  );
}
