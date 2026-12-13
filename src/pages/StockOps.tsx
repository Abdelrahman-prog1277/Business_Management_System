import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { getErrorMessage, formatMoney, formatQty, formatDate, todayISO } from '@/lib/format';
import type { Product, Profile, StockMovement } from '@/lib/types';
import Button from '@/components/Button';
import Notice from '@/components/Notice';
import Modal from '@/components/Modal';
import EmptyState from '@/components/EmptyState';
import DateRangeFilter, { validateDateRange } from '@/components/DateRangeFilter';
import { ArrowDownCircle, ArrowUpCircle, Scale, ArrowDownUp, User } from 'lucide-react';

type Tab = 'movements' | 'operations';

export default function StockOps() {
  const { hasRole } = useAuth();
  const canManage = hasRole(['admin', 'manager']);

  const [tab, setTab] = useState<Tab>('movements');
  const [products, setProducts] = useState<Product[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [productFilter, setProductFilter] = useState('');

  // stock in
  const [inModal, setInModal] = useState(false);
  const [inProduct, setInProduct] = useState('');
  const [inQty, setInQty] = useState('');
  const [inCost, setInCost] = useState('');
  const [inReason, setInReason] = useState('');
  const [inDate, setInDate] = useState(todayISO());

  // adjustment
  const [adjModal, setAdjModal] = useState(false);
  const [adjProduct, setAdjProduct] = useState('');
  const [adjQty, setAdjQty] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjDate, setAdjDate] = useState(todayISO());

  const loadProducts = useCallback(async () => {
    const [prodRes, movRes, profRes] = await Promise.all([
      supabase.from('products').select('*').order('name'),
      supabase.from('stock_movements').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('profiles').select('*'),
    ]);
    if (prodRes.error) { setError(getErrorMessage(prodRes.error)); return; }
    if (movRes.error) setError(getErrorMessage(movRes.error));
    setProducts((prodRes.data as Product[]) ?? []);
    setMovements((movRes.data as StockMovement[]) ?? []);
    const map: Record<string, Profile> = {};
    for (const p of (profRes.data as Profile[]) ?? []) map[p.id] = p;
    setProfiles(map);
    setLoading(false);
  }, []);

  useEffect(() => { loadProducts(); }, [loadProducts]);

  const productName = (id: string) => products.find((p) => p.id === id)?.name ?? '—';

  const filteredMovements = movements.filter((m) => {
    if (productFilter && m.product_id !== productFilter) return false;
    if (startDate && m.movement_date < startDate) return false;
    if (endDate && m.movement_date >= addDay(endDate)) return false;
    return true;
  });

  function addDay(d: string) {
    const dt = new Date(d + 'T00:00:00Z');
    dt.setUTCDate(dt.getUTCDate() + 1);
    return dt.toISOString().slice(0, 10);
  }

  const rangeError = startDate || endDate ? validateDateRange(startDate || '0000-01-01', endDate || '9999-12-31') : null;

  const submitStockIn = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error: err } = await supabase.rpc('stock_in', {
      p_product_id: inProduct,
      p_quantity: Number(inQty),
      p_unit_cost: Number(inCost) || 0,
      p_reason: inReason,
      p_movement_date: inDate,
    });
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setInModal(false);
    setInQty(''); setInCost(''); setInReason('');
    loadProducts();
  };

  const submitAdjust = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error: err } = await supabase.rpc('adjust_stock', {
      p_product_id: adjProduct,
      p_new_qty: Number(adjQty),
      p_reason: adjReason,
      p_movement_date: adjDate,
    });
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setAdjModal(false);
    setAdjQty(''); setAdjReason('');
    loadProducts();
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: 'movements', label: `Movement history (${movements.length})` },
    { key: 'operations', label: 'Stock operations' },
  ];

  return (
    <div className="space-y-5">
      {error && <Notice message={error} kind="error" onDismiss={() => setError(null)} />}
      {rangeError && <Notice message={rangeError} kind="error" />}

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${tab === t.key ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
            {t.label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-3">
          {canManage && tab === 'operations' && (
            <>
              <Button variant="secondary" onClick={() => setInModal(true)}><ArrowDownCircle className="w-4 h-4" /> Stock in</Button>
              <Button onClick={() => setAdjModal(true)}><Scale className="w-4 h-4" /> Adjustment</Button>
            </>
          )}
        </div>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading stock data…</div>
      ) : tab === 'movements' ? (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <DateRangeFilter startDate={startDate} endDate={endDate} onStartChange={setStartDate} onEndChange={setEndDate} />
            <div>
              <label htmlFor="mf-prod" className="block text-xs font-medium text-slate-500 mb-1">Product</label>
              <select id="mf-prod" value={productFilter} onChange={(e) => setProductFilter(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="">All products</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          </div>

          {filteredMovements.length === 0 ? (
            <EmptyState>No stock movements recorded yet. Movements appear when you receive goods, post sales, adjust stock, or record a manual stock-in (FR-INV-10).</EmptyState>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3 text-right">Qty</th>
                    <th className="px-4 py-3 text-right">Unit cost</th>
                    <th className="px-4 py-3">Source / reason</th>
                    <th className="px-4 py-3">By</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMovements.map((m) => (
                    <tr key={m.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{formatDate(m.movement_date)}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{productName(m.product_id)}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                          m.movement_type === 'stock_in' ? 'bg-emerald-50 text-emerald-700' :
                          m.movement_type === 'stock_out' ? 'bg-red-50 text-red-700' : 'bg-sky-50 text-sky-700'}`}>
                          {m.movement_type === 'stock_in' ? <ArrowDownCircle className="w-3 h-3" /> :
                           m.movement_type === 'stock_out' ? <ArrowUpCircle className="w-3 h-3" /> :
                           <Scale className="w-3 h-3" />}
                          {m.movement_type.replace('_', ' ')}
                        </span>
                      </td>
                      <td className={`px-4 py-3 text-right font-medium ${m.quantity >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                        {m.quantity >= 0 ? '+' : ''}{formatQty(m.quantity)}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600">{formatMoney(m.unit_cost)}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {m.source_doc_type === 'sales_invoice' ? 'Sales invoice' :
                         m.source_doc_type === 'purchase_order' ? 'Goods receipt' :
                         m.source_doc_type === 'manual' ? 'Manual stock-in' : 'Adjustment'}
                        {m.reason ? ` — ${m.reason}` : ''}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <User className="w-3 h-3" />
                          {m.created_by ? (profiles[m.created_by]?.full_name || profiles[m.created_by]?.email || '—') : '—'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 flex items-center justify-center">
                <ArrowDownUp className="w-5 h-5 text-emerald-600" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">How stock works here</h3>
                <p className="text-sm text-slate-600">
                  Every quantity change is a dated movement with a reason and a responsible user (FR-INV-05).
                  Corrections are reasoned adjustments, never overwrites (FR-INV-06). Stock rises when goods
                  are received and falls when sales are posted — use the Purchases and Sales screens for those.
                </p>
              </div>
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Unit</th>
                  <th className="px-4 py-3 text-right">On hand</th>
                  <th className="px-4 py-3 text-right">Reorder level</th>
                  <th className="px-4 py-3 text-right">Avg cost</th>
                  <th className="px-4 py-3 text-right">Stock value</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">{p.name}</td>
                    <td className="px-4 py-3 text-slate-600">{p.unit}</td>
                    <td className={`px-4 py-3 text-right ${p.stock_qty <= p.reorder_level ? 'text-red-600 font-medium' : 'text-slate-900'}`}>{formatQty(p.stock_qty)}</td>
                    <td className="px-4 py-3 text-right text-slate-600">{formatQty(p.reorder_level)}</td>
                    <td className="px-4 py-3 text-right text-slate-600">{formatMoney(p.current_cost)}</td>
                    <td className="px-4 py-3 text-right text-slate-900">{formatMoney(p.stock_qty * p.current_cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Stock-in modal */}
      <Modal open={inModal} onClose={() => setInModal(false)} title="Stock in (FR-INV-05)">
        <form onSubmit={submitStockIn} className="space-y-4">
          <div>
            <label htmlFor="si-prod" className="block text-sm font-medium text-slate-700 mb-1">Product</label>
            <select id="si-prod" required value={inProduct} onChange={(e) => setInProduct(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
              <option value="">— choose —</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label htmlFor="si-qty" className="block text-sm font-medium text-slate-700 mb-1">Quantity</label>
              <input id="si-qty" type="number" min="0.0001" step="0.0001" required value={inQty} onChange={(e) => setInQty(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="si-cost" className="block text-sm font-medium text-slate-700 mb-1">Unit cost</label>
              <input id="si-cost" type="number" min="0" step="0.01" required value={inCost} onChange={(e) => setInCost(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="si-date" className="block text-sm font-medium text-slate-700 mb-1">Date</label>
              <input id="si-date" type="date" value={inDate} onChange={(e) => setInDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>
          <div>
            <label htmlFor="si-reason" className="block text-sm font-medium text-slate-700 mb-1">Reason / reference</label>
            <input id="si-reason" required value={inReason} onChange={(e) => setInReason(e.target.value)} placeholder="e.g. opening balance, found stock"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setInModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>Record stock-in</Button>
          </div>
        </form>
      </Modal>

      {/* Adjustment modal */}
      <Modal open={adjModal} onClose={() => setAdjModal(false)} title="Stock adjustment (FR-INV-06)">
        <form onSubmit={submitAdjust} className="space-y-4">
          <div>
            <label htmlFor="ad-prod" className="block text-sm font-medium text-slate-700 mb-1">Product</label>
            <select id="ad-prod" required value={adjProduct}
              onChange={(e) => {
                setAdjProduct(e.target.value);
                const p = products.find((x) => x.id === e.target.value);
                setAdjQty(p ? String(p.stock_qty) : '');
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
              <option value="">— choose —</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} — on hand {formatQty(p.stock_qty)} {p.unit}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="ad-qty" className="block text-sm font-medium text-slate-700 mb-1">Counted (new) quantity</label>
              <input id="ad-qty" type="number" min="0" step="0.0001" required value={adjQty} onChange={(e) => setAdjQty(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="ad-date" className="block text-sm font-medium text-slate-700 mb-1">Date</label>
              <input id="ad-date" type="date" value={adjDate} onChange={(e) => setAdjDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>
          <div>
            <label htmlFor="ad-reason" className="block text-sm font-medium text-slate-700 mb-1">Reason (required)</label>
            <input id="ad-reason" required value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="e.g. cycle count correction, damage"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <p className="text-xs text-slate-500">
            The difference is recorded as a reasoned adjustment movement — stock history is never overwritten (FR-INV-06).
          </p>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setAdjModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>Adjust stock</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
