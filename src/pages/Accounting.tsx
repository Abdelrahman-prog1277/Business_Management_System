import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { getErrorMessage, formatMoney, formatDate, todayISO, firstDayOfCurrentMonthISO } from '@/lib/format';
import type { Expense, ExpenseCategory } from '@/lib/types';
import {
  loadCoreData, computeFinancials, computeBalances, type PeriodFinancials, type BalanceSheetTotals,
} from '@/lib/analytics';
import Button from '@/components/Button';
import Notice from '@/components/Notice';
import Modal from '@/components/Modal';
import EmptyState from '@/components/EmptyState';
import DateRangeFilter, { validateDateRange } from '@/components/DateRangeFilter';
import { Plus, Trash2 } from 'lucide-react';

type Tab = 'overview' | 'expenses' | 'categories';

interface ExpenseWithCategory extends Expense {
  category_name?: string;
}

export default function Accounting() {
  const { hasRole } = useAuth();
  const canManage = hasRole(['admin', 'manager']);
  const canDelete = hasRole(['admin']);

  const [tab, setTab] = useState<Tab>('overview');
  const [startDate, setStartDate] = useState(firstDayOfCurrentMonthISO());
  const [endDate, setEndDate] = useState(todayISO());
  const [rangeError, setRangeError] = useState<string | null>(null);

  const [fin, setFin] = useState<PeriodFinancials | null>(null);
  const [bal, setBal] = useState<BalanceSheetTotals | null>(null);
  const [expenses, setExpenses] = useState<ExpenseWithCategory[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [expModal, setExpModal] = useState(false);
  const [expDate, setExpDate] = useState(todayISO());
  const [expCategory, setExpCategory] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDesc, setExpDesc] = useState('');

  const [catModal, setCatModal] = useState(false);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const core = await loadCoreData();
    const { data: expData } = await supabase.from('expenses').select('*, expense_categories(name)').order('expense_date', { ascending: false }).limit(300);
    const { data: catData } = await supabase.from('expense_categories').select('*').order('name');
    if (!fin) setFin(computeFinancials(core.sales, core.lines, core.pInvs, core.expenses, startDate, endDate));
    setFin(computeFinancials(core.sales, core.lines, core.pInvs, core.expenses, startDate, endDate));
    setBal(computeBalances(core.sales, core.pInvs));
    const mapped = ((expData ?? []) as unknown as { id: string; expense_date: string; category_id: string | null; amount: number; description: string; created_by: string | null; created_at: string; expense_categories?: { name: string } | { name: string }[] }[]).map((e) => {
      const cat = e.expense_categories;
      const name = Array.isArray(cat) ? cat[0]?.name : cat?.name;
      return { ...e, category_name: name };
    });
    setExpenses(mapped as ExpenseWithCategory[]);
    setCategories((catData as ExpenseCategory[]) ?? []);
    setLoading(false);
  }, [startDate, endDate, fin]);

  useEffect(() => { load(); }, [load]);

  const changeRange = (s: string, e: string) => {
    setStartDate(s); setEndDate(e);
    setRangeError(validateDateRange(s, e));
  };

  const submitExpense = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    if (!expAmount || Number(expAmount) <= 0) {
      setError('Expense amount must be greater than zero (FR-FIN-02).');
      setBusy(false); return;
    }
    const { error: err } = await supabase.rpc('record_expense', {
      p_expense_date: expDate,
      p_category_id: expCategory || null,
      p_amount: Number(expAmount),
      p_description: expDesc,
    });
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setExpModal(false);
    setExpAmount(''); setExpDesc('');
    setNotice('Operating expense recorded. Stock purchases are never counted here (FR-FIN-02).');
    load();
  };

  const submitCategory = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    const { error: err } = await supabase.from('expense_categories').insert({ name: catName.trim(), description: catDesc.trim() });
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setCatModal(false);
    setCatName(''); setCatDesc('');
    setNotice('Expense category created (FR-FIN-03).');
    load();
  };

  const deleteExpense = async (exp: ExpenseWithCategory) => {
    setError(null); setNotice(null);
    const { error: err } = await supabase.from('expenses').delete().eq('id', exp.id);
    if (err) { setError(getErrorMessage(err)); return; }
    setNotice('Expense removed.');
    load();
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: 'overview', label: 'Financial overview' },
    { key: 'expenses', label: `Expenses (${expenses.length})` },
    { key: 'categories', label: `Categories (${categories.length})` },
  ];

  const periodExpenses = expenses.filter((e) => e.expense_date >= startDate && e.expense_date < (() => { const d = new Date(endDate + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })());
  const byCategory = new Map<string, number>();
  for (const e of periodExpenses) {
    const key = e.category_name ?? 'Uncategorized';
    byCategory.set(key, (byCategory.get(key) ?? 0) + e.amount);
  }

  return (
    <div className="space-y-5">
      {error && <Notice message={error} kind="error" onDismiss={() => setError(null)} />}
      {notice && <Notice message={notice} kind="success" onDismiss={() => setNotice(null)} />}
      {rangeError && <Notice message={rangeError} kind="error" />}

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${tab === t.key ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
            {t.label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-3">
          {tab === 'expenses' && canManage && (
            <Button onClick={() => setExpModal(true)}><Plus className="w-4 h-4" /> Record expense</Button>
          )}
          {tab === 'categories' && canManage && (
            <Button onClick={() => setCatModal(true)}><Plus className="w-4 h-4" /> New category</Button>
          )}
        </div>
      </div>

      {tab === 'overview' && (
        loading || !fin || !bal ? (
          <div className="text-sm text-slate-500">Loading financials…</div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-4">
              <DateRangeFilter
                startDate={startDate} endDate={endDate}
                onStartChange={(v) => changeRange(v, endDate)}
                onEndChange={(v) => changeRange(startDate, v)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Recognized revenue</p>
                <p className="text-xl font-semibold text-slate-900 mt-1">{formatMoney(fin.revenue)}</p>
                <p className="text-xs text-slate-500 mt-1">From posted sales invoices only — collecting a receivable is not new revenue (FR-FIN-01).</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">COGS</p>
                <p className="text-xl font-semibold text-slate-900 mt-1">{formatMoney(fin.cogs)}</p>
                <p className="text-xs text-slate-500 mt-1">Frozen costs of posted sales; current purchase prices never rewrite history (FR-FIN-06).</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Operating expenses</p>
                <p className="text-xl font-semibold text-slate-900 mt-1">{formatMoney(fin.expenses)}</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Net profit</p>
                <p className={`text-xl font-semibold mt-1 ${fin.netProfit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{formatMoney(fin.netProfit)}</p>
                <p className="text-xs text-slate-500 mt-1">Gross ({formatMoney(fin.grossProfit)}) less expenses (FR-FIN-07).</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Accounts receivable</p>
                <p className="text-xl font-semibold text-amber-600 mt-1">{formatMoney(bal.receivables)}</p>
                <p className="text-xs text-slate-500 mt-1">Due from customers, derived from invoices and payments (FR-FIN-04).</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Accounts payable</p>
                <p className="text-xl font-semibold text-sky-600 mt-1">{formatMoney(bal.payables)}</p>
                <p className="text-xs text-slate-500 mt-1">Due to suppliers, derived from invoices and payments (FR-FIN-05).</p>
              </div>
            </div>
          </div>
        )
      )}

      {tab === 'expenses' && (
        loading ? (
          <div className="text-sm text-slate-500">Loading expenses…</div>
        ) : expenses.length === 0 ? (
          <EmptyState>No operating expenses recorded yet. Stock purchases are tracked in Purchases, not here (FR-FIN-02).</EmptyState>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {expenses.map((e) => (
                  <tr key={e.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{formatDate(e.expense_date)}</td>
                    <td className="px-4 py-3 text-slate-600">{e.category_name ?? 'Uncategorized'}</td>
                    <td className="px-4 py-3 text-slate-900">{e.description || '—'}</td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900">{formatMoney(e.amount)}</td>
                    <td className="px-4 py-3 text-right">
                      {canDelete && (
                        <button onClick={() => deleteExpense(e)} className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50" title="Delete expense">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {tab === 'categories' && (
        loading ? (
          <div className="text-sm text-slate-500">Loading categories…</div>
        ) : categories.length === 0 ? (
          <EmptyState>No expense categories yet. Create controlled categories for financial analysis (FR-FIN-03).</EmptyState>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {categories.map((c) => (
                <div key={c.id} className="bg-white rounded-xl border border-slate-200 p-4">
                  <p className="text-sm font-semibold text-slate-900">{c.name}</p>
                  {c.description && <p className="text-xs text-slate-500 mt-0.5">{c.description}</p>}
                  <p className="text-xs text-slate-400 mt-2">
                    {periodExpenses.filter((e) => e.category_id === c.id).length} expense(s) this period · {formatMoney(byCategory.get(c.name) ?? 0)}
                  </p>
                </div>
              ))}
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <p className="text-sm font-semibold text-slate-900 mb-3">This period by category</p>
              {byCategory.size === 0 ? (
                <p className="text-sm text-slate-500">No expenses in the selected period.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {[...byCategory.entries()].sort((a, b) => b[1] - a[1]).map(([name, amt]) => (
                    <li key={name} className="py-2 flex items-center justify-between text-sm">
                      <span className="text-slate-900">{name}</span>
                      <span className="font-medium text-slate-900">{formatMoney(amt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )
      )}

      {/* Expense modal */}
      <Modal open={expModal} onClose={() => setExpModal(false)} title="Record operating expense (FR-FIN-02)">
        <form onSubmit={submitExpense} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="ex-date" className="block text-sm font-medium text-slate-700 mb-1">Date</label>
              <input id="ex-date" type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="ex-amount" className="block text-sm font-medium text-slate-700 mb-1">Amount</label>
              <input id="ex-amount" type="number" min="0.01" step="0.01" required value={expAmount} onChange={(e) => setExpAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>
          <div>
            <label htmlFor="ex-cat" className="block text-sm font-medium text-slate-700 mb-1">Category</label>
            <select id="ex-cat" value={expCategory} onChange={(e) => setExpCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
              <option value="">Uncategorized</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="ex-desc" className="block text-sm font-medium text-slate-700 mb-1">Description</label>
            <input id="ex-desc" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder="e.g. rent, utilities, salaries"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setExpModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>Record expense</Button>
          </div>
        </form>
      </Modal>

      {/* Category modal */}
      <Modal open={catModal} onClose={() => setCatModal(false)} title="New expense category (FR-FIN-03)">
        <form onSubmit={submitCategory} className="space-y-4">
          <div>
            <label htmlFor="ec-name" className="block text-sm font-medium text-slate-700 mb-1">Name</label>
            <input id="ec-name" required value={catName} onChange={(e) => setCatName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div>
            <label htmlFor="ec-desc" className="block text-sm font-medium text-slate-700 mb-1">Description</label>
            <input id="ec-desc" value={catDesc} onChange={(e) => setCatDesc(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setCatModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>Create</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
