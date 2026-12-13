import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { getErrorMessage, formatMoney, formatDate } from '@/lib/format';
import type { Supplier, PurchaseOrder, PurchaseInvoice, SupplierPayment } from '@/lib/types';
import Button from '@/components/Button';
import Notice from '@/components/Notice';
import Modal from '@/components/Modal';
import EmptyState from '@/components/EmptyState';
import { Plus, Pencil, Search, Archive, ArchiveRestore, History } from 'lucide-react';

interface Draft {
  id?: string;
  code: string;
  name: string;
  contact_name: string;
  phone: string;
  email: string;
  is_active: boolean;
}

const emptyDraft: Draft = { code: '', name: '', contact_name: '', phone: '', email: '', is_active: true };

export default function Suppliers() {
  const { hasRole } = useAuth();
  const canEdit = hasRole(['admin', 'manager']);

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);

  const [modal, setModal] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [busy, setBusy] = useState(false);

  const [historyFor, setHistoryFor] = useState<Supplier | null>(null);
  const [histOrders, setHistOrders] = useState<PurchaseOrder[]>([]);
  const [histInvoices, setHistInvoices] = useState<PurchaseInvoice[]>([]);
  const [histPayments, setHistPayments] = useState<SupplierPayment[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase.from('suppliers').select('*').order('name');
    setLoading(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setSuppliers((data as Supplier[]) ?? []);
  }, []);

  const loadBalances = useCallback(async () => {
    const { data: invs } = await supabase.from('purchase_invoices').select('supplier_id, net_amount, amount_paid').eq('status', 'posted');
    const map: Record<string, number> = {};
    for (const inv of (invs ?? []) as { supplier_id: string; net_amount: number; amount_paid: number }[]) {
      map[inv.supplier_id] = (map[inv.supplier_id] ?? 0) + (inv.net_amount - inv.amount_paid);
    }
    setBalances(map);
  }, []);

  useEffect(() => { load(); loadBalances(); }, [load, loadBalances]);

  const filtered = suppliers.filter((s) => {
    if (!showInactive && !s.is_active) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q) || s.phone.includes(q);
  });

  const openCreate = () => { setDraft(emptyDraft); setModal(true); };
  const openEdit = (s: Supplier) => {
    setDraft({ id: s.id, code: s.code, name: s.name, contact_name: s.contact_name, phone: s.phone, email: s.email, is_active: s.is_active });
    setModal(true);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    const payload = {
      code: draft.code.trim().toUpperCase(),
      name: draft.name.trim(),
      contact_name: draft.contact_name.trim(),
      phone: draft.phone.trim(),
      email: draft.email.trim(),
      is_active: draft.is_active,
    };
    if (!payload.code || !payload.name) {
      setError('A unique identifier code and name are required (FR-SUP-01).');
      setBusy(false); return;
    }
    if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
      setError('Please enter a valid email address (FR-SUP-02).');
      setBusy(false); return;
    }
    const { error: err } = draft.id
      ? await supabase.from('suppliers').update(payload).eq('id', draft.id)
      : await supabase.from('suppliers').insert(payload);
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setModal(false);
    setNotice(draft.id ? 'Supplier updated.' : 'Supplier created.');
    load();
  };

  const toggleActive = async (s: Supplier) => {
    setError(null); setNotice(null);
    const { error: err } = await supabase.from('suppliers').update({ is_active: !s.is_active }).eq('id', s.id);
    if (err) { setError(getErrorMessage(err)); return; }
    setNotice(s.is_active ? `Supplier "${s.name}" deactivated.` : `Supplier "${s.name}" reactivated.`);
    load();
  };

  const openHistory = async (s: Supplier) => {
    setHistoryFor(s);
    const [orders, invoices, payments] = await Promise.all([
      supabase.from('purchase_orders').select('*').eq('supplier_id', s.id).order('order_date', { ascending: false }),
      supabase.from('purchase_invoices').select('*').eq('supplier_id', s.id).order('invoice_date', { ascending: false }),
      supabase.from('supplier_payments').select('*').eq('supplier_id', s.id).order('payment_date', { ascending: false }),
    ]);
    if (orders.error) setError(getErrorMessage(orders.error));
    setHistOrders((orders.data as PurchaseOrder[]) ?? []);
    setHistInvoices((invoices.data as PurchaseInvoice[]) ?? []);
    setHistPayments((payments.data as SupplierPayment[]) ?? []);
  };

  return (
    <div className="space-y-5">
      {error && <Notice message={error} kind="error" onDismiss={() => setError(null)} />}
      {notice && <Notice message={notice} kind="success" onDismiss={() => setNotice(null)} />}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-56 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search suppliers…"
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)}
            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
          Show deactivated
        </label>
        {canEdit && <Button onClick={openCreate}><Plus className="w-4 h-4" /> New supplier</Button>}
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading suppliers…</div>
      ) : filtered.length === 0 ? (
        <EmptyState>No suppliers match. Add your first supplier to start purchasing.</EmptyState>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3 text-right">Balance owed</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => {
                const bal = balances[s.id] ?? 0;
                return (
                  <tr key={s.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{s.code}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{s.name}</td>
                    <td className="px-4 py-3 text-slate-600">{s.contact_name || '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{s.phone || '—'}</td>
                    <td className={`px-4 py-3 text-right font-medium ${bal > 0 ? 'text-amber-600' : 'text-slate-900'}`}>{formatMoney(bal)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${s.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                        {s.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button onClick={() => openHistory(s)} className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50" title="Purchase history">
                        <History className="w-4 h-4" />
                      </button>
                      {canEdit && (
                        <>
                          <button onClick={() => openEdit(s)} className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50" title="Edit">
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button onClick={() => toggleActive(s)} className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-amber-50" title={s.is_active ? 'Deactivate' : 'Activate'}>
                            {s.is_active ? <Archive className="w-4 h-4" /> : <ArchiveRestore className="w-4 h-4" />}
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

      {/* Supplier modal */}
      <Modal open={modal} onClose={() => setModal(false)} title={draft.id ? 'Edit supplier' : 'New supplier'}>
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="su-code" className="block text-sm font-medium text-slate-700 mb-1">Code (unique)</label>
              <input id="su-code" required value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="su-name" className="block text-sm font-medium text-slate-700 mb-1">Name</label>
              <input id="su-name" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>
          <div>
            <label htmlFor="su-contact" className="block text-sm font-medium text-slate-700 mb-1">Contact name</label>
            <input id="su-contact" value={draft.contact_name} onChange={(e) => setDraft({ ...draft, contact_name: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="su-phone" className="block text-sm font-medium text-slate-700 mb-1">Phone</label>
              <input id="su-phone" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="su-email" className="block text-sm font-medium text-slate-700 mb-1">Email</label>
              <input id="su-email" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={draft.is_active} onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
            Active
          </label>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>{draft.id ? 'Save changes' : 'Create supplier'}</Button>
          </div>
        </form>
      </Modal>

      {/* History modal */}
      <Modal open={!!historyFor} onClose={() => setHistoryFor(null)} title={`Purchase history — ${historyFor?.name ?? ''}`} wide>
        <div className="space-y-6">
          <section>
            <h3 className="text-sm font-semibold text-slate-900 mb-2">Orders</h3>
            {histOrders.length === 0 ? <p className="text-sm text-slate-500">No orders.</p> : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {histOrders.map((o) => (
                  <li key={o.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <span className="font-mono text-xs text-slate-600">{o.order_number} · {formatDate(o.order_date)}</span>
                    <span className="rounded-full px-2 py-0.5 text-xs font-medium bg-slate-100 text-slate-600 capitalize">{o.status.replace(/_/g, ' ')}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h3 className="text-sm font-semibold text-slate-900 mb-2">Invoices</h3>
            {histInvoices.length === 0 ? <p className="text-sm text-slate-500">No invoices.</p> : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {histInvoices.map((i) => (
                  <li key={i.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <span className="font-mono text-xs text-slate-600">{i.invoice_number} · supplier #{i.supplier_invoice_number} · {formatDate(i.invoice_date)}</span>
                    <span className="font-medium text-slate-900">{formatMoney(i.net_amount)} <span className="text-xs font-normal text-slate-500">paid {formatMoney(i.amount_paid)}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h3 className="text-sm font-semibold text-slate-900 mb-2">Payments</h3>
            {histPayments.length === 0 ? <p className="text-sm text-slate-500">No payments.</p> : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {histPayments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <span className="font-mono text-xs text-slate-600">{p.payment_number} · {formatDate(p.payment_date)}</span>
                    <span className="font-medium text-slate-900">{formatMoney(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <p className="text-xs text-slate-500">
            Supplier balances are derived from posted invoices less allocated payments (FR-SUP-04).
          </p>
        </div>
      </Modal>
    </div>
  );
}
