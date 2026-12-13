import { supabase } from '@/lib/supabase';
import type { Expense, Product, PurchaseInvoice, SalesInvoice, SalesInvoiceLine } from '@/lib/types';

// Shared calculation services used by Dashboard, Accounting, and Reports
// (FR-RPT-04) so every screen reconciles with the same numbers.

export interface PeriodFinancials {
  totalSales: number;        // FR-DASH-01: net amounts of posted sales invoices
  totalPurchases: number;    // FR-DASH-02: net amounts of posted supplier invoices
  revenue: number;           // FR-FIN-01: recognized revenue from posted invoices
  expenses: number;          // FR-FIN-02: operating expenses in period
  cogs: number;              // FR-FIN-06: frozen costs of posted sales in period
  grossProfit: number;       // FR-FIN-07: revenue - COGS
  netProfit: number;         // FR-FIN-07: gross - operating expenses
}

export interface BalanceSheetTotals {
  receivables: number;       // FR-FIN-04: posted sales net - paid
  payables: number;          // FR-FIN-05: posted purchase net - paid
}

export interface InventoryTotals {
  activeProducts: number;
  totalUnits: number;
  totalValue: number;
  byUnit: { unit: string; qty: number; value: number; products: number }[];
  lowStock: Product[];
}

// Half-open interval [start, end) on date fields (FR-DASH-07, FR-RPT-05)
function inRange(dateStr: string, start: string, end: string): boolean {
  return dateStr >= start && dateStr < addDay(end);
}

function addDay(d: string): string {
  const dt = new Date(d + 'T00:00:00Z');
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

export async function loadCoreData() {
  const [sales, lines, pInvs, expenses, products] = await Promise.all([
    supabase.from('sales_invoices').select('*').eq('status', 'posted'),
    supabase.from('sales_invoice_lines').select('*'),
    supabase.from('purchase_invoices').select('*').eq('status', 'posted'),
    supabase.from('expenses').select('*'),
    supabase.from('products').select('*'),
  ]);
  return {
    sales: (sales.data as SalesInvoice[]) ?? [],
    lines: (lines.data as SalesInvoiceLine[]) ?? [],
    pInvs: (pInvs.data as PurchaseInvoice[]) ?? [],
    expenses: (expenses.data as Expense[]) ?? [],
    products: (products.data as Product[]) ?? [],
  };
}

export function computeFinancials(
  sales: SalesInvoice[],
  lines: SalesInvoiceLine[],
  pInvs: PurchaseInvoice[],
  expenses: Expense[],
  start: string,
  end: string
): PeriodFinancials {
  const periodSales = sales.filter((s) => inRange(s.invoice_date, start, end));
  const totalSales = periodSales.reduce((sum, s) => sum + s.net_amount, 0);

  const salesIds = new Set(periodSales.map((s) => s.id));
  const cogs = lines
    .filter((l) => salesIds.has(l.invoice_id))
    .reduce((sum, l) => sum + l.frozen_unit_cost * l.quantity, 0);

  const totalPurchases = pInvs
    .filter((p) => inRange(p.invoice_date, start, end))
    .reduce((sum, p) => sum + p.net_amount, 0);

  const periodExpenses = expenses
    .filter((e) => inRange(e.expense_date, start, end))
    .reduce((sum, e) => sum + e.amount, 0);

  return {
    totalSales,
    totalPurchases,
    revenue: totalSales,
    expenses: periodExpenses,
    cogs,
    grossProfit: totalSales - cogs,
    netProfit: totalSales - cogs - periodExpenses,
  };
}

export function computeBalances(sales: SalesInvoice[], pInvs: PurchaseInvoice[]): BalanceSheetTotals {
  const receivables = sales.reduce((sum, s) => sum + (s.net_amount - s.amount_paid), 0);
  const payables = pInvs.reduce((sum, p) => sum + (p.net_amount - p.amount_paid), 0);
  return { receivables, payables };
}

// Units differ (kg vs piece), so value is summed but quantities stay per-unit (FR-DASH-05)
export function computeInventory(products: Product[]): InventoryTotals {
  const active = products.filter((p) => p.is_active);
  const unitMap = new Map<string, { unit: string; qty: number; value: number; products: number }>();
  for (const p of active) {
    const entry = unitMap.get(p.unit) ?? { unit: p.unit, qty: 0, value: 0, products: 0 };
    entry.qty += p.stock_qty;
    entry.value += p.stock_qty * p.current_cost;
    entry.products += 1;
    unitMap.set(p.unit, entry);
  }
  return {
    activeProducts: active.length,
    totalUnits: active.reduce((sum, p) => sum + p.stock_qty, 0),
    totalValue: active.reduce((sum, p) => sum + p.stock_qty * p.current_cost, 0),
    byUnit: [...unitMap.values()].sort((a, b) => b.value - a.value),
    lowStock: active.filter((p) => p.stock_qty <= p.reorder_level),
  };
}

// Per-product sales aggregation for FR-RPT-01
export interface ProductSalesRow {
  product_id: string;
  product_name: string;
  sku: string;
  quantity: number;
  revenue: number;
  cogs: number;
  profit: number;
}

export function computeProductSales(
  sales: SalesInvoice[],
  lines: SalesInvoiceLine[],
  products: Product[],
  start: string,
  end: string
): ProductSalesRow[] {
  const periodSales = sales.filter((s) => inRange(s.invoice_date, start, end));
  const ids = new Set(periodSales.map((s) => s.id));
  const map = new Map<string, ProductSalesRow>();
  for (const l of lines) {
    if (!ids.has(l.invoice_id)) continue;
    const p = products.find((x) => x.id === l.product_id);
    const key = l.product_id;
    const row = map.get(key) ?? {
      product_id: key,
      product_name: p?.name ?? 'Unknown',
      sku: p?.sku ?? '—',
      quantity: 0, revenue: 0, cogs: 0, profit: 0,
    };
    row.quantity += l.quantity;
    row.revenue += l.line_total;
    row.cogs += l.frozen_unit_cost * l.quantity;
    row.profit = row.revenue - row.cogs;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue);
}
