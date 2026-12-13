import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { getErrorMessage, formatMoney, formatQty, firstDayOfCurrentMonthISO, todayISO } from '@/lib/format';
import {
  loadCoreData, computeFinancials, computeBalances, computeInventory, computeProductSales,
  type ProductSalesRow, type PeriodFinancials, type BalanceSheetTotals, type InventoryTotals,
} from '@/lib/analytics';
import type { PurchaseOrder, Supplier } from '@/lib/types';
import DateRangeFilter, { validateDateRange } from '@/components/DateRangeFilter';
import Notice from '@/components/Notice';
import EmptyState from '@/components/EmptyState';
import { BarChart3 } from 'lucide-react';

type Tab = 'sales' | 'purchases' | 'inventory' | 'financial';

interface PurchaseRow {
  invoice_number: string;
  supplier_name: string;
  invoice_date: string;
  net_amount: number;
  amount_paid: number;
}

export default function Reports() {
  const { hasRole } = useAuth();
  const canViewAll = hasRole(['admin', 'manager']);
  const [tab, setTab] = useState<Tab>('sales');
  const [startDate, setStartDate] = useState(firstDayOfCurrentMonthISO());
  const [endDate, setEndDate] = useState(todayISO());
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fin, setFin] = useState<PeriodFinancials | null>(null);
  const [bal, setBal] = useState<BalanceSheetTotals | null>(null);
  const [inv, setInv] = useState<InventoryTotals | null>(null);
  const [productRows, setProductRows] = useState<ProductSalesRow[]>([]);
  const [openOrders, setOpenOrders] = useState<PurchaseOrder[]>([]);
  const [purchaseRows, setPurchaseRows] = useState<PurchaseRow[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const core = await loadCoreData();
    setFin(computeFinancials(core.sales, core.lines, core.pInvs, core.expenses, startDate, endDate));
    setBal(computeBalances(core.sales, core.pInvs));
    setInv(computeInventory(core.products));
    setProductRows(computeProductSales(core.sales, core.lines, core.products, startDate, endDate));

    const [orders, pinvs, sups] = await Promise.all([
      supabase.from('purchase_orders').select('*').in('status', ['open', 'partially_received']).order('order_date', { ascending: false }),
      supabase.from('purchase_invoices').select('*').eq('status', 'posted').order('invoice_date', { ascending: false }).limit(300),
      supabase.from('suppliers').select('*').order('name'),
    ]);
    if (orders.error) setError(getErrorMessage(orders.error));
    setOpenOrders((orders.data as PurchaseOrder[]) ?? []);
    const sName = new Map(((sups.data as Supplier[]) ?? []).map((s) => [s.id, s.name]));
    setPurchaseRows((((pinvs.data as PurchaseInvoiceRow[]) ?? [])).map((p) => ({
      invoice_number: p.invoice_number,
      supplier_name: sName.get(p.supplier_id) ?? '—',
      invoice_date: p.invoice_date,
      net_amount: p.net_amount,
      amount_paid: p.amount_paid,
    })));
    setSuppliers((sups.data as Supplier[]) ?? []);
    setLoading(false);
  }, [startDate, endDate]);

  useEffect(() => { load(); }, [load]);

  const changeRange = (s: string, e: string) => {
    setStartDate(s); setEndDate(e);
    setRangeError(validateDateRange(s, e));
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: 'sales', label: 'Sales analytics' },
    { key: 'purchases', label: 'Purchase analytics' },
    { key: 'inventory', label: 'Inventory analytics' },
    { key: 'financial', label: 'Financial analytics' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <DateRangeFilter
          startDate={startDate} endDate={endDate}
          onStartChange={(v) => changeRange(v, endDate)}
          onEndChange={(v) => changeRange(startDate, v)}
        />
        {rangeError && <p className="text-sm text-red-600">{rangeError}</p>}
      </div>

      {error && <Notice message={error} kind="error" onDismiss={() => setError(null)} />}

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${tab === t.key ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Building report…</div>
      ) : tab === 'sales' ? (
        productRows.length === 0 ? (
          <EmptyState>No posted sales in the selected period (FR-RPT-01).</EmptyState>
        ) : (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                    <th className="px-4 py-3">SKU</th>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3 text-right">Quantity sold</th>
                    <th className="px-4 py-3 text-right">Revenue</th>
                    <th className="px-4 py-3 text-right">COGS</th>
                    <th className="px-4 py-3 text-right">Gross profit</th>
                  </tr>
                </thead>
                <tbody>
                  {productRows.map((r) => (
                    <tr key={r.product_id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">{r.sku}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{r.product_name}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{formatQty(r.quantity)}</td>
                      <td className="px-4 py-3 text-right text-slate-900">{formatMoney(r.revenue)}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{formatMoney(r.cogs)}</td>
                      <td className={`px-4 py-3 text-right font-medium ${r.profit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{formatMoney(r.profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {fin && (
              <p className="text-xs text-slate-500">
                Period revenue {formatMoney(fin.revenue)} reconciles with the sales totals on the Dashboard (FR-RPT-01).
              </p>
            )}
          </div>
        )
      ) : tab === 'purchases' ? (
        <div className="space-y-4">
          {fin && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Posted purchase invoices (period)</p>
                <p className="text-xl font-semibold text-slate-900 mt-1">{formatMoney(fin.totalPurchases)}</p>
                <p className="text-xs text-slate-500 mt-1">Receipts alone never create invoices (FR-DASH-02).</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Open orders</p>
                <p className="text-xl font-semibold text-slate-900 mt-1">{openOrders.length}</p>
                <p className="text-xs text-slate-500 mt-1">Awaiting full receipt (FR-RPT-02).</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Outstanding payables</p>
                <p className="text-xl font-semibold text-sky-600 mt-1">{bal ? formatMoney(bal.payables) : '—'}</p>
              </div>
            </div>
          )}
          {purchaseRows.length === 0 ? (
            <EmptyState>No posted supplier invoices yet (FR-RPT-02).</EmptyState>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                    <th className="px-4 py-3">Doc no.</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Net</th>
                    <th className="px-4 py-3 text-right">Paid</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {purchaseRows.map((r) => (
                    <tr key={r.invoice_number} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs text-slate-900">{r.invoice_number}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{r.supplier_name}</td>
                      <td className="px-4 py-3 text-slate-600">{r.invoice_date}</td>
                      <td className="px-4 py-3 text-right text-slate-900">{formatMoney(r.net_amount)}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{formatMoney(r.amount_paid)}</td>
                      <td className="px-4 py-3 text-right text-amber-600">{formatMoney(r.net_amount - r.amount_paid)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : tab === 'inventory' ? (
        !inv ? (
          <div className="text-sm text-slate-500">Loading…</div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Active products</p>
                <p className="text-xl font-semibold text-slate-900 mt-1">{inv.activeProducts}</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Total inventory value</p>
                <p className="text-xl font-semibold text-slate-900 mt-1">{formatMoney(inv.totalValue)}</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Reorder exceptions</p>
                <p className={`text-xl font-semibold mt-1 ${inv.lowStock.length > 0 ? 'text-red-600' : 'text-emerald-600'}`}>{inv.lowStock.length}</p>
                <p className="text-xs text-slate-500 mt-1">Products at or below reorder level (FR-RPT-03).</p>
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                    <th className="px-4 py-3">Unit</th>
                    <th className="px-4 py-3 text-right">Products</th>
                    <th className="px-4 py-3 text-right">On hand</th>
                    <th className="px-4 py-3 text-right">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {inv.byUnit.map((u) => (
                    <tr key={u.unit} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-3 text-slate-900 capitalize">{u.unit}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{u.products}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{formatQty(u.qty)}</td>
                      <td className="px-4 py-3 text-right text-slate-900">{formatMoney(u.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-slate-500">
              Per-unit breakdown avoids summing incompatible units (FR-DASH-05). Movement quantities are available in Inventory → Movement history.
            </p>
          </div>
        )
      ) : (
        !fin || !bal || !canViewAll ? (
          <EmptyState>Financial analytics are available to administrators and managers (FR-RPT-04).</EmptyState>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Revenue</p>
                <p className="text-xl font-semibold text-slate-900 mt-1">{formatMoney(fin.revenue)}</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">COGS</p>
                <p className="text-xl font-semibold text-slate-900 mt-1">{formatMoney(fin.cogs)}</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Expenses</p>
                <p className="text-xl font-semibold text-slate-900 mt-1">{formatMoney(fin.expenses)}</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Net profit</p>
                <p className={`text-xl font-semibold mt-1 ${fin.netProfit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{formatMoney(fin.netProfit)}</p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Receivables</p>
                <p className="text-xl font-semibold text-amber-600 mt-1">{formatMoney(bal.receivables)}</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-5">
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Payables</p>
                <p className="text-xl font-semibold text-sky-600 mt-1">{formatMoney(bal.payables)}</p>
              </div>
            </div>
            <p className="text-xs text-slate-500 flex items-center gap-2">
              <BarChart3 className="w-4 h-4" />
              These figures use the same calculation services as the Dashboard and Accounting screens, so all screens reconcile (FR-RPT-04).
            </p>
          </div>
        )
      )}
    </div>
  );
}

interface PurchaseInvoiceRow {
  invoice_number: string;
  supplier_id: string;
  invoice_date: string;
  net_amount: number;
  amount_paid: number;
}
