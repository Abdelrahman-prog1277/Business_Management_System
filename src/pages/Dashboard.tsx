import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { getErrorMessage, formatMoney, formatQty, firstDayOfCurrentMonthISO, todayISO } from '@/lib/format';
import {
  loadCoreData, computeFinancials, computeBalances, computeInventory,
  type PeriodFinancials, type BalanceSheetTotals, type InventoryTotals,
} from '@/lib/analytics';
import type { Customer, SalesInvoice, Supplier } from '@/lib/types';
import DateRangeFilter, { validateDateRange } from '@/components/DateRangeFilter';
import Notice from '@/components/Notice';
import EmptyState from '@/components/EmptyState';
import {
  ShoppingCart, Truck, TrendingUp, TrendingDown, Package, AlertTriangle,
  Users, Building2, Wallet,
} from 'lucide-react';

export default function Dashboard() {
  const { hasRole } = useAuth();
  const canViewAll = hasRole(['admin', 'manager']);
  const [startDate, setStartDate] = useState(firstDayOfCurrentMonthISO());
  const [endDate, setEndDate] = useState(todayISO());
  const [rangeError, setRangeError] = useState<string | null>(null);

  const [fin, setFin] = useState<PeriodFinancials | null>(null);
  const [bal, setBal] = useState<BalanceSheetTotals | null>(null);
  const [inv, setInv] = useState<InventoryTotals | null>(null);
  const [customerCount, setCustomerCount] = useState(0);
  const [supplierCount, setSupplierCount] = useState(0);
  const [topDebtors, setTopDebtors] = useState<{ customer: Customer; balance: number }[]>([]);
  const [topOwed, setTopOwed] = useState<{ supplier: Supplier; balance: number }[]>([]);
  const [recent, setRecent] = useState<SalesInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const core = await loadCoreData();
    const [cust, sup] = await Promise.all([
      supabase.from('customers').select('id, is_active'),
      supabase.from('suppliers').select('id, is_active'),
    ]);
    if (cust.error || sup.error) setError(getErrorMessage(cust.error ?? sup.error));

    setFin(computeFinancials(core.sales, core.lines, core.pInvs, core.expenses, startDate, endDate));
    setBal(computeBalances(core.sales, core.pInvs));
    setInv(computeInventory(core.products));

    setCustomerCount(((cust.data as { id: string; is_active: boolean }[]) ?? []).filter((c) => c.is_active).length);
    setSupplierCount(((sup.data as { id: string; is_active: boolean }[]) ?? []).filter((s) => s.is_active).length);

    // Derived top balances, never editable fields (FR-CRM-04 / FR-SUP-04)
    const debtMap = new Map<string, number>();
    for (const s of core.sales) {
      if (!s.customer_id) continue;
      debtMap.set(s.customer_id, (debtMap.get(s.customer_id) ?? 0) + (s.net_amount - s.amount_paid));
    }
    const custData = ((cust.data as { id: string }[]) ?? []);
    const { data: custRows } = await supabase.from('customers').select('*');
    const owedMap = new Map<string, number>();
    for (const p of core.pInvs) {
      owedMap.set(p.supplier_id, (owedMap.get(p.supplier_id) ?? 0) + (p.net_amount - p.amount_paid));
    }
    const { data: supRows } = await supabase.from('suppliers').select('*');
    setTopDebtors(
      [...debtMap.entries()]
        .filter(([, b]) => b > 0)
        .map(([id, balance]) => ({ customer: (custRows as Customer[])?.find((c) => c.id === id)! ?? custData[0], balance }))
        .filter((d) => d.customer)
        .sort((a, b) => b.balance - a.balance).slice(0, 5)
    );
    setTopOwed(
      [...owedMap.entries()]
        .filter(([, b]) => b > 0)
        .map(([id, balance]) => ({ supplier: (supRows as Supplier[])?.find((s) => s.id === id)!, balance }))
        .filter((d) => d.supplier)
        .sort((a, b) => b.balance - a.balance).slice(0, 5)
    );

    const { data: recentData } = await supabase
      .from('sales_invoices').select('*').eq('status', 'posted')
      .order('created_at', { ascending: false }).limit(5);
    setRecent((recentData as SalesInvoice[]) ?? []);
    setLoading(false);
  }, [startDate, endDate]);

  useEffect(() => { load(); }, [load]);

  const changeRange = (s: string, e: string) => {
    setStartDate(s); setEndDate(e);
    setRangeError(validateDateRange(s, e));
  };

  const cards = fin ? [
    { label: 'Total sales (period)', value: formatMoney(fin.totalSales), icon: ShoppingCart, tone: 'text-emerald-600 bg-emerald-50' },
    { label: 'Total purchases (period)', value: formatMoney(fin.totalPurchases), icon: Truck, tone: 'text-sky-600 bg-sky-50' },
    { label: 'Revenue (period)', value: formatMoney(fin.revenue), icon: TrendingUp, tone: 'text-emerald-600 bg-emerald-50' },
    { label: 'Operating expenses (period)', value: formatMoney(fin.expenses), icon: TrendingDown, tone: 'text-amber-600 bg-amber-50' },
  ] : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <DateRangeFilter
          startDate={startDate} endDate={endDate}
          onStartChange={(v) => changeRange(v, endDate)}
          onEndChange={(v) => changeRange(startDate, v)}
        />
        {rangeError && <p className="text-sm text-red-600">{rangeError}</p>}
      </div>

      {error && <Notice message={error} kind="error" onDismiss={() => setError(null)} />}

      {loading || !fin || !bal || !inv ? (
        <div className="text-sm text-slate-500">Loading dashboard…</div>
      ) : (
        <>
          {/* Period indicators (FR-DASH-01/02/03/04) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {cards.map((c) => (
              <div key={c.label} className="bg-white rounded-xl border border-slate-200 p-5">
                <div className={`w-10 h-10 rounded-lg ${c.tone} flex items-center justify-center mb-3`}>
                  <c.icon className="w-5 h-5" />
                </div>
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">{c.label}</p>
                <p className="text-xl font-semibold text-slate-900 mt-1">{c.value}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">COGS (period)</p>
              <p className="text-xl font-semibold text-slate-900 mt-1">{formatMoney(fin.cogs)}</p>
              <p className="text-xs text-slate-500 mt-1">Frozen costs of goods sold this period (FR-FIN-06).</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Gross profit (period)</p>
              <p className={`text-xl font-semibold mt-1 ${fin.grossProfit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{formatMoney(fin.grossProfit)}</p>
              <p className="text-xs text-slate-500 mt-1">Revenue less COGS (FR-FIN-07).</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Net profit (period)</p>
              <p className={`text-xl font-semibold mt-1 ${fin.netProfit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{formatMoney(fin.netProfit)}</p>
              <p className="text-xs text-slate-500 mt-1">Gross profit less operating expenses (FR-DASH-04).</p>
            </div>
          </div>

          {/* Inventory + balances (FR-DASH-05/06, FR-FIN-04/05) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center">
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Inventory summary</p>
                  <p className="text-xs text-slate-500">{inv.activeProducts} active products · total value {formatMoney(inv.totalValue)}</p>
                </div>
              </div>
              {inv.byUnit.length === 0 ? (
                <p className="text-sm text-slate-500">No active products yet.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs font-semibold text-slate-500 uppercase border-b border-slate-200">
                      <th className="py-1.5">Unit</th>
                      <th className="py-1.5 text-right">Products</th>
                      <th className="py-1.5 text-right">On hand</th>
                      <th className="py-1.5 text-right">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inv.byUnit.map((u) => (
                      <tr key={u.unit} className="border-b border-slate-100 last:border-0">
                        <td className="py-2 text-slate-900 capitalize">{u.unit}</td>
                        <td className="py-2 text-right text-slate-600">{u.products}</td>
                        <td className="py-2 text-right text-slate-600">{formatQty(u.qty)}</td>
                        <td className="py-2 text-right text-slate-900">{formatMoney(u.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="text-xs text-slate-500">Quantities are shown per unit and never summed across incompatible units (FR-DASH-05).</p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">Receivables & payables</p>
                  <p className="text-xs text-slate-500">Derived from posted documents (FR-FIN-04/05)</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="rounded-lg bg-amber-50 border border-amber-100 p-4">
                  <p className="text-xs font-medium text-amber-700 uppercase">Accounts receivable</p>
                  <p className="text-lg font-semibold text-amber-800">{formatMoney(bal.receivables)}</p>
                </div>
                <div className="rounded-lg bg-sky-50 border border-sky-100 p-4">
                  <p className="text-xs font-medium text-sky-700 uppercase">Accounts payable</p>
                  <p className="text-lg font-semibold text-sky-800">{formatMoney(bal.payables)}</p>
                </div>
              </div>
              <div className="flex gap-4 text-sm text-slate-600">
                <span className="inline-flex items-center gap-1.5"><Users className="w-4 h-4" /> {customerCount} active customers</span>
                <span className="inline-flex items-center gap-1.5"><Building2 className="w-4 h-4" /> {supplierCount} active suppliers</span>
              </div>
            </div>
          </div>

          {/* Low stock + top balances + recent sales */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <div className="flex items-center gap-2 mb-3">
                <AlertTriangle className="w-4 h-4 text-red-500" />
                <p className="text-sm font-semibold text-slate-900">Low stock alerts ({inv.lowStock.length})</p>
              </div>
              {inv.lowStock.length === 0 ? (
                <EmptyState>All products are above their reorder level (FR-DASH-06).</EmptyState>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {inv.lowStock.slice(0, 6).map((p) => (
                    <li key={p.id} className="py-2 flex items-center justify-between text-sm">
                      <span className="text-slate-900">{p.name}</span>
                      <span className="text-red-600 font-medium">{formatQty(p.stock_qty)} / {formatQty(p.reorder_level)} {p.unit}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {canViewAll && (
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-sm font-semibold text-slate-900 mb-3">Top customer balances</p>
                {topDebtors.length === 0 ? (
                  <p className="text-sm text-slate-500">No outstanding receivables.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {topDebtors.map((d) => (
                      <li key={d.customer.id} className="py-2 flex items-center justify-between text-sm">
                        <span className="text-slate-900">{d.customer.name}</span>
                        <span className="text-amber-600 font-medium">{formatMoney(d.balance)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {canViewAll && (
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-sm font-semibold text-slate-900 mb-3">Top supplier balances</p>
                {topOwed.length === 0 ? (
                  <p className="text-sm text-slate-500">No outstanding payables.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {topOwed.map((d) => (
                      <li key={d.supplier.id} className="py-2 flex items-center justify-between text-sm">
                        <span className="text-slate-900">{d.supplier.name}</span>
                        <span className="text-sky-600 font-medium">{formatMoney(d.balance)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <p className="text-sm font-semibold text-slate-900 mb-3">Latest sales invoices</p>
            {recent.length === 0 ? (
              <p className="text-sm text-slate-500">No sales posted yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {recent.map((s) => (
                  <li key={s.id} className="py-2 flex items-center justify-between text-sm">
                    <span className="font-mono text-xs text-slate-600">{s.invoice_number} · {s.customer_id ? '' : 'Walk-in'} {formatDateSafe(s.invoice_date)}</span>
                    <span className="font-medium text-slate-900">{formatMoney(s.net_amount)} <span className={`ml-2 text-xs font-normal ${s.payment_status === 'paid' ? 'text-emerald-600' : 'text-amber-600'}`}>{s.payment_status}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function formatDateSafe(d: string): string {
  return d ? d.slice(0, 10) : '';
}
