import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { getErrorMessage, formatMoney, formatDate } from '@/lib/format';
import type { Customer, SalesInvoice } from '@/lib/types';
import Button from '@/components/Button';
import Notice from '@/components/Notice';
import Modal from '@/components/Modal';
import EmptyState from '@/components/EmptyState';
import { Plus, Pencil, Search, Archive, ArchiveRestore, History } from 'lucide-react';

interface Draft {
  id?: string;
  code: string;
  name: string;
  phone: string;
  email: string;
  notes: string;
  is_active: boolean;
}

const emptyDraft: Draft = { code: '', name: '', phone: '', email: '', notes: '', is_active: true };

// Derived receivable, never an editable field (FR-CRM-04)
function useCustomerBalances() {
  const [balances, setBalances] = useState<Record<string, number>>({});
  const load = useCallback(async () => {
    const { data: invs } = await supabase.from('sales_invoices').select('customer_id, net_amount, amount_paid').eq('status', 'posted');
    const map: Record<string, number> = {};
    for (const inv of (invs ?? []) as { customer_id: string | null; net_amount: number; amount_paid: number }[]) {
      if (!inv.customer_id) continue;
      map[inv.customer_id] = (map[inv.customer_id] ?? 0) + (inv.net_amount - inv.amount_paid);
    }
    setBalances(map);
  }, []);
  return { balances, reloadBalances: load };
}

export default function Customers() {
  const { hasRole } = useAuth();
  const canEdit = hasRole(['admin', 'manager']);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);

  const [modal, setModal] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [busy, setBusy] = useState(false);

  const [historyFor, setHistoryFor] = useState<Customer | null>(null);
  const [historyInvoices, setHistoryInvoices] = useState<SalesInvoice[]>([]);
  const { balances, reloadBalances } = useCustomerBalances();

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase.from('customers').select('*').order('name');
    setLoading(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setCustomers((data as Customer[]) ?? []);
  }, []);

  useEffect(() => { load(); reloadBalances(); }, [load, reloadBalances]);

  const filtered = customers.filter((c) => {
    if (!showInactive && !c.is_active) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q) || c.phone.includes(q);
  });

  const openCreate = () => { setDraft(emptyDraft); setModal(true); };
  const openEdit = (c: Customer) => {
    setDraft({ id: c.id, code: c.code, name: c.name, phone: c.phone, email: c.email, notes: c.notes, is_active: c.is_active });
    setModal(true);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    const payload = {
      code: draft.code.trim().toUpperCase(),
      name: draft.name.trim(),
      phone: draft.phone.trim(),
      email: draft.email.trim(),
      notes: draft.notes.trim(),
      is_active: draft.is_active,
    };
    if (!payload.code || !payload.name) {
      setError('A unique identifier code and name are required (FR-CRM-01).');
      setBusy(false); return;
    }
    if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
      setError('Please enter a valid email address (FR-CRM-02).');
      setBusy(false); return;
    }
    const { error: err } = draft.id
      ? await supabase.from('customers').update(payload).eq('id', draft.id)
      : await supabase.from('customers').insert(payload);
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setModal(false);
    setNotice(draft.id ? 'Customer updated.' : 'Customer created.');
    load();
  };

  const toggleActive = async (c: Customer) => {
    setError(null); setNotice(null);
    const { error: err } = await supabase.from('customers').update({ is_active: !c.is_active }).eq('id', c.id);
    if (err) { setError(getErrorMessage(err)); return; }
    setNotice(c.is_active ? `Customer "${c.name}" deactivated.` : `Customer "${c.name}" reactivated.`);
    load();
  };

  const openHistory = async (c: Customer) => {
    setHistoryFor(c);
    const { data, error: err } = await supabase
      .from('sales_invoices').select('*')
      .eq('customer_id', c.id).eq('status', 'posted')
      .order('invoice_date', { ascending: false });
    if (err) setError(getErrorMessage(err));
    setHistoryInvoices((data as SalesInvoice[]) ?? []);
  };

  return (
    <div className="space-y-5">
      {error && <Notice message={error} kind="error" onDismiss={() => setError(null)} />}
      {notice && <Notice message={notice} kind="success" onDismiss={() => setNotice(null)} />}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-56 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customers…"
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)}
            className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
          Show deactivated
        </label>
        {canEdit && <Button onClick={openCreate}><Plus className="w-4 h-4" /> New customer</Button>}
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading customers…</div>
      ) : filtered.length === 0 ? (
        <EmptyState>No customers match. Add your first customer to enable credit sales.</EmptyState>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3 text-right">Balance due</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => {
                const bal = balances[c.id] ?? 0;
                return (
                  <tr key={c.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{c.code}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{c.name}</td>
                    <td className="px-4 py-3 text-slate-600">{c.phone || '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{c.email || '—'}</td>
                    <td className={`px-4 py-3 text-right font-medium ${bal > 0 ? 'text-amber-600' : 'text-slate-900'}`}>{formatMoney(bal)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${c.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                        {c.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button onClick={() => openHistory(c)} className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50" title="Purchase history">
                        <History className="w-4 h-4" />
                      </button>
                      {canEdit && (
                        <>
                          <button onClick={() => openEdit(c)} className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50" title="Edit">
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button onClick={() => toggleActive(c)} className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-amber-50" title={c.is_active ? 'Deactivate' : 'Activate'}>
                            {c.is_active ? <Archive className="w-4 h-4" /> : <ArchiveRestore className="w-4 h-4" />}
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

      {/* Customer modal */}
      <Modal open={modal} onClose={() => setModal(false)} title={draft.id ? 'Edit customer' : 'New customer'}>
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="cu-code" className="block text-sm font-medium text-slate-700 mb-1">Code (unique)</label>
              <input id="cu-code" required value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="cu-name" className="block text-sm font-medium text-slate-700 mb-1">Name</label>
              <input id="cu-name" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="cu-phone" className="block text-sm font-medium text-slate-700 mb-1">Phone</label>
              <input id="cu-phone" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="cu-email" className="block text-sm font-medium text-slate-700 mb-1">Email</label>
              <input id="cu-email" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>
          <div>
            <label htmlFor="cu-notes" className="block text-sm font-medium text-slate-700 mb-1">Notes</label>
            <textarea id="cu-notes" value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} rows={2}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={draft.is_active} onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
            Active
          </label>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>{draft.id ? 'Save changes' : 'Create customer'}</Button>
          </div>
        </form>
      </Modal>

      {/* Purchase history modal */}
      <Modal open={!!historyFor} onClose={() => setHistoryFor(null)} title={`Purchase history — ${historyFor?.name ?? ''}`} wide>
        {historyInvoices.length === 0 ? (
          <EmptyState>No posted sales invoices for this customer yet.</EmptyState>
        ) : (
          <div className="space-y-3">
            {historyInvoices.map((inv) => (
              <div key={inv.id} className="border border-slate-200 rounded-lg p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 font-mono">{inv.invoice_number}</p>
                    <p className="text-xs text-slate-500">{formatDate(inv.invoice_date)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-slate-900">{formatMoney(inv.net_amount)}</p>
                    <p className="text-xs text-slate-500">
                      Paid {formatMoney(inv.amount_paid)} · {inv.payment_status}
                    </p>
                  </div>
                </div>
              </div>
            ))}
            <p className="text-xs text-slate-500">
              Balances are derived from posted invoices and allocated payments — never typed in (FR-CRM-04).
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
