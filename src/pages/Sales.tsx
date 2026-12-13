import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { getErrorMessage, formatMoney, formatDate, formatQty, todayISO } from '@/lib/format';
import type { Customer, CustomerPayment, Product, SalesInvoice, SalesInvoiceLine } from '@/lib/types';
import Button from '@/components/Button';
import Notice from '@/components/Notice';
import Modal from '@/components/Modal';
import EmptyState from '@/components/EmptyState';
import { Plus, Eye, Search, Wallet } from 'lucide-react';

type Tab = 'invoices' | 'payments';

interface SaleLineDraft {
  product_id: string;
  quantity: string;
  unit_price: string;
  discount_amount: string;
}

export default function Sales() {
  const { hasRole } = useAuth();
  const canSell = hasRole(['admin', 'manager', 'cashier']);

  const [tab, setTab] = useState<Tab>('invoices');
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [payments, setPayments] = useState<CustomerPayment[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unpaid' | 'partial' | 'paid'>('all');
  const [busy, setBusy] = useState(false);

  // New sale
  const [saleModal, setSaleModal] = useState(false);
  const [saleCustomerId, setSaleCustomerId] = useState('');
  const [saleDate, setSaleDate] = useState(todayISO());
  const [saleTax, setSaleTax] = useState('0');
  const [saleNotes, setSaleNotes] = useState('');
  const [payNow, setPayNow] = useState(true);
  const [salePayMethod, setSalePayMethod] = useState('cash');
  const [saleLines, setSaleLines] = useState<SaleLineDraft[]>([{ product_id: '', quantity: '1', unit_price: '0', discount_amount: '0' }]);

  // Detail view
  const [detailInvoice, setDetailInvoice] = useState<SalesInvoice | null>(null);
  const [detailLines, setDetailLines] = useState<SalesInvoiceLine[]>([]);

  // Customer payment
  const [payModal, setPayModal] = useState(false);
  const [payCustomerId, setPayCustomerId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayISO());
  const [payMethod, setPayMethod] = useState('cash');
  const [payRef, setPayRef] = useState('');
  const [openCustomerInvoices, setOpenCustomerInvoices] = useState<SalesInvoice[]>([]);
  const [payAllocs, setPayAllocs] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const [inv, pay, cust, prod] = await Promise.all([
      supabase.from('sales_invoices').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('customer_payments').select('*').order('payment_date', { ascending: false }).limit(200),
      supabase.from('customers').select('*').order('name'),
      supabase.from('products').select('*').order('name'),
    ]);
    setLoading(false);
    if (inv.error) { setError(getErrorMessage(inv.error)); return; }
    if (pay.error) setError(getErrorMessage(pay.error));
    setInvoices((inv.data as SalesInvoice[]) ?? []);
    setPayments((pay.data as CustomerPayment[]) ?? []);
    setCustomers((cust.data as Customer[]) ?? []);
    setProducts((prod.data as Product[]) ?? []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const loadOpenCustomerInvoices = useCallback(async (customerId: string) => {
    const { data } = await supabase
      .from('sales_invoices').select('*')
      .eq('customer_id', customerId).eq('status', 'posted')
      .order('invoice_date', { ascending: false });
    const invs = ((data as SalesInvoice[]) ?? []).filter((i) => i.net_amount - i.amount_paid > 0);
    setOpenCustomerInvoices(invs);
    setPayAllocs({});
  }, []);

  const customerName = (id: string | null) => (id ? (customers.find((c) => c.id === id)?.name ?? '—') : 'Walk-in (cash)');

  const productById = (id: string) => products.find((p) => p.id === id);
  const stockOf = (id: string) => productById(id)?.stock_qty ?? 0;
  const priceOf = (id: string) => productById(id)?.selling_price ?? 0;

  const saleTotals = (() => {
    let subtotal = 0;
    let discount = 0;
    for (const l of saleLines) {
      const qty = Number(l.quantity) || 0;
      const price = Number(l.unit_price) || 0;
      const disc = Number(l.discount_amount) || 0;
      subtotal += qty * price;
      discount += disc;
    }
    const net = subtotal - discount + (Number(saleTax) || 0);
    return { subtotal, discount, net };
  })();

  const createSale = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    const lines = saleLines
      .filter((l) => l.product_id && Number(l.quantity) > 0)
      .map((l) => ({
        product_id: l.product_id,
        quantity: Number(l.quantity),
        unit_price: Number(l.unit_price) || 0,
        discount_amount: Number(l.discount_amount) || 0,
      }));
    if (lines.length === 0) {
      setError('Add at least one product line with a quantity greater than zero.');
      setBusy(false); return;
    }
    for (const l of lines) {
      if (Number(l.discount_amount) > Number(l.unit_price) * Number(l.quantity)) {
        setError('A line discount cannot exceed its subtotal (FR-SAL-02).');
        setBusy(false); return;
      }
      if (stockOf(l.product_id) < Number(l.quantity)) {
        const p = productById(l.product_id);
        setError(`Insufficient stock for "${p?.name}": available ${stockOf(l.product_id)}, needed ${l.quantity} (FR-SAL-01).`);
        setBusy(false); return;
      }
    }
    const { error: err } = await supabase.rpc('post_sales_invoice', {
      p_customer_id: saleCustomerId || null,
      p_invoice_date: saleDate,
      p_due_date: null,
      p_tax_total: Number(saleTax) || 0,
      p_notes: saleNotes,
      p_pay_now: payNow,
      p_pay_method: salePayMethod,
      p_lines: lines,
    });
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setSaleModal(false);
    setSaleLines([{ product_id: '', quantity: '1', unit_price: '0', discount_amount: '0' }]);
    setSaleNotes('');
    setSaleTax('0');
    setNotice(payNow
      ? 'Sale posted: stock deducted and costs frozen atomically; settled in full (FR-SAL-07).'
      : 'Credit sale posted: stock deducted, balance due from the customer (FR-SAL-07).');
    load();
  };

  const openDetail = async (inv: SalesInvoice) => {
    setDetailInvoice(inv);
    const { data, error: err } = await supabase.from('sales_invoice_lines').select('*').eq('invoice_id', inv.id).order('line_number');
    if (err) { setError(getErrorMessage(err)); return; }
    setDetailLines((data as SalesInvoiceLine[]) ?? []);
  };

  const submitPayment = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    const allocs = Object.entries(payAllocs)
      .filter(([, a]) => Number(a) > 0)
      .map(([invId, a]) => ({ invoice_id: invId, amount: Number(a) }));
    if (!payCustomerId || !payAmount || Number(payAmount) <= 0) {
      setError('Choose a customer and enter a payment amount.');
      setBusy(false); return;
    }
    const { error: err } = await supabase.rpc('create_customer_payment', {
      p_customer_id: payCustomerId,
      p_payment_date: payDate,
      p_amount: Number(payAmount),
      p_method: payMethod,
      p_reference: payRef,
      p_notes: '',
      p_allocations: allocs,
    });
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setPayModal(false);
    setPayAmount('');
    setNotice('Customer payment recorded and allocated; invoice balances updated (FR-SAL-05).');
    load();
    if (payCustomerId) loadOpenCustomerInvoices(payCustomerId);
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: 'invoices', label: `Invoices (${invoices.length})` },
    { key: 'payments', label: `Payments (${payments.length})` },
  ];

  const filteredInvoices = invoices.filter((inv) => {
    if (statusFilter !== 'all' && inv.payment_status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return inv.invoice_number.toLowerCase().includes(q) || customerName(inv.customer_id).toLowerCase().includes(q);
  });

  return (
    <div className="space-y-5">
      {error && <Notice message={error} kind="error" onDismiss={() => setError(null)} />}
      {notice && <Notice message={notice} kind="success" onDismiss={() => setNotice(null)} />}

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${tab === t.key ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
            {t.label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-3">
          {tab === 'invoices' && (
            <>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} aria-label="Payment status filter"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="all">All statuses</option>
                <option value="unpaid">Unpaid</option>
                <option value="partial">Partial</option>
                <option value="paid">Paid</option>
              </select>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search invoices…"
                  className="w-52 rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
              </div>
            </>
          )}
          {canSell && tab === 'invoices' && (
            <Button onClick={() => setSaleModal(true)}><Plus className="w-4 h-4" /> New sale</Button>
          )}
          {canSell && tab === 'payments' && (
            <Button onClick={() => { setPayModal(true); if (payCustomerId) loadOpenCustomerInvoices(payCustomerId); }}>
              <Wallet className="w-4 h-4" /> Record payment
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading sales records…</div>
      ) : tab === 'invoices' ? (
        filteredInvoices.length === 0 ? (
          <EmptyState>No sales invoices yet. Create your first sale — posting validates stock and deducts it automatically (FR-SAL-01).</EmptyState>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Net</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Payment status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {filteredInvoices.map((inv) => {
                  const bal = inv.net_amount - inv.amount_paid;
                  return (
                    <tr key={inv.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs text-slate-900">{inv.invoice_number}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{customerName(inv.customer_id)}</td>
                      <td className="px-4 py-3 text-slate-600">{formatDate(inv.invoice_date)}</td>
                      <td className="px-4 py-3 text-right text-slate-900">{formatMoney(inv.net_amount)}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{formatMoney(inv.amount_paid)}</td>
                      <td className={`px-4 py-3 text-right font-medium ${bal > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>{formatMoney(bal)}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ${
                          inv.payment_status === 'paid' ? 'bg-emerald-50 text-emerald-700' :
                          inv.payment_status === 'partial' ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700'}`}>
                          {inv.payment_status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button onClick={() => openDetail(inv)} className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50" title="View line details">
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : (
        payments.length === 0 ? (
          <EmptyState>No customer payments recorded yet.</EmptyState>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                  <th className="px-4 py-3">Receipt</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-900">{p.payment_number}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{customerName(p.customer_id)}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(p.payment_date)}</td>
                    <td className="px-4 py-3 text-slate-600 capitalize">{p.payment_method.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-3 text-slate-600">{p.reference || '—'}</td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900">{formatMoney(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {/* New sale modal */}
      <Modal open={saleModal} onClose={() => setSaleModal(false)} title="New sale (FR-SAL-01)" wide>
        <form onSubmit={createSale} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="s-cust" className="block text-sm font-medium text-slate-700 mb-1">Customer</label>
              <select id="s-cust" value={saleCustomerId} onChange={(e) => setSaleCustomerId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="">Walk-in (cash sale)</option>
                {customers.filter((c) => c.is_active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="s-date" className="block text-sm font-medium text-slate-700 mb-1">Invoice date</label>
              <input id="s-date" type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="s-tax" className="block text-sm font-medium text-slate-700 mb-1">Tax total</label>
              <input id="s-tax" type="number" min="0" step="0.01" value={saleTax} onChange={(e) => setSaleTax(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">Lines</p>
            {saleLines.map((line, idx) => {
              const qty = Number(line.quantity) || 0;
              const price = Number(line.unit_price) || 0;
              const disc = Number(line.discount_amount) || 0;
              const lineTotal = qty * price - disc;
              const stock = line.product_id ? stockOf(line.product_id) : null;
              const over = line.product_id && qty > (stock ?? 0);
              return (
                <div key={idx} className="border border-slate-200 rounded-lg p-3 space-y-2">
                  <div className="flex gap-2 items-center">
                    <select
                      aria-label="Product"
                      value={line.product_id}
                      onChange={(e) => {
                        const p = productById(e.target.value);
                        setSaleLines(saleLines.map((l, i) => i === idx ? { ...l, product_id: e.target.value, unit_price: p ? String(p.selling_price) : l.unit_price } : l));
                      }}
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="">— product —</option>
                      {products.filter((p) => p.is_active).map((p) => (
                        <option key={p.id} value={p.id}>{p.name} ({p.sku}) — {formatQty(p.stock_qty)} {p.unit} in stock</option>
                      ))}
                    </select>
                    {saleLines.length > 1 && (
                      <Button variant="ghost" onClick={() => setSaleLines(saleLines.filter((_, i) => i !== idx))}>✕</Button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2 items-center">
                    <input
                      aria-label="Quantity"
                      type="number" min="0" step="0.0001" placeholder="Qty"
                      value={line.quantity}
                      onChange={(e) => setSaleLines(saleLines.map((l, i) => i === idx ? { ...l, quantity: e.target.value } : l))}
                      className={`w-24 rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 ${over ? 'border-red-400' : 'border-slate-300'}`}
                    />
                    <input
                      aria-label="Unit price"
                      type="number" min="0" step="0.01" placeholder="Price"
                      value={line.unit_price}
                      onChange={(e) => setSaleLines(saleLines.map((l, i) => i === idx ? { ...l, unit_price: e.target.value } : l))}
                      className="w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <input
                      aria-label="Discount"
                      type="number" min="0" step="0.01" placeholder="Discount"
                      value={line.discount_amount}
                      onChange={(e) => setSaleLines(saleLines.map((l, i) => i === idx ? { ...l, discount_amount: e.target.value } : l))}
                      className="w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <span className={`text-sm font-medium ml-auto ${lineTotal < 0 ? 'text-red-600' : 'text-slate-900'}`}>{formatMoney(lineTotal)}</span>
                  </div>
                  {over && (
                    <p className="text-xs text-red-600">Quantity exceeds available stock ({formatQty(stock ?? 0)}).</p>
                  )}
                </div>
              );
            })}
            <Button variant="secondary" onClick={() => setSaleLines([...saleLines, { product_id: '', quantity: '1', unit_price: '0', discount_amount: '0' }])}>
              <Plus className="w-4 h-4" /> Add line
            </Button>
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-1 text-sm">
            <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{formatMoney(saleTotals.subtotal)}</span></div>
            <div className="flex justify-between text-slate-600"><span>Discounts</span><span>-{formatMoney(saleTotals.discount)}</span></div>
            <div className="flex justify-between text-slate-600"><span>Tax</span><span>{formatMoney(Number(saleTax) || 0)}</span></div>
            <div className="flex justify-between font-semibold text-slate-900 border-t border-slate-200 pt-1"><span>Net total</span><span>{formatMoney(saleTotals.net)}</span></div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={payNow} onChange={(e) => setPayNow(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
              Settled now (cash sale). Uncheck for a credit sale — a registered customer is required (FR-SAL-04).
            </label>
            {payNow && (
              <select aria-label="Payment method" value={salePayMethod} onChange={(e) => setSalePayMethod(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank transfer</option>
                <option value="card">Card</option>
                <option value="cheque">Cheque</option>
              </select>
            )}
          </div>

          <div>
            <label htmlFor="s-notes" className="block text-sm font-medium text-slate-700 mb-1">Notes</label>
            <input id="s-notes" value={saleNotes} onChange={(e) => setSaleNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setSaleModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>Post invoice</Button>
          </div>
        </form>
      </Modal>

      {/* Invoice detail modal */}
      <Modal open={!!detailInvoice} onClose={() => setDetailInvoice(null)} title={`Invoice ${detailInvoice?.invoice_number ?? ''}`} wide>
        {detailInvoice && (
          <div className="space-y-4">
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <p className="text-slate-600">Customer: <span className="font-medium text-slate-900">{customerName(detailInvoice.customer_id)}</span></p>
              <p className="text-slate-600">Date: <span className="font-medium text-slate-900">{formatDate(detailInvoice.invoice_date)}</span></p>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 uppercase border-b border-slate-200">
                  <th className="py-2">Product</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Unit price</th>
                  <th className="py-2 text-right">Discount</th>
                  <th className="py-2 text-right">Line total</th>
                  <th className="py-2 text-right">Frozen cost</th>
                </tr>
              </thead>
              <tbody>
                {detailLines.map((l) => (
                  <tr key={l.id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 text-slate-900">{productById(l.product_id)?.name ?? '—'}</td>
                    <td className="py-2 text-right text-slate-600">{formatQty(l.quantity)}</td>
                    <td className="py-2 text-right text-slate-600">{formatMoney(l.unit_price)}</td>
                    <td className="py-2 text-right text-slate-600">{formatMoney(l.discount_amount)}</td>
                    <td className="py-2 text-right text-slate-900">{formatMoney(l.line_total)}</td>
                    <td className="py-2 text-right text-slate-500">{formatMoney(l.frozen_unit_cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-1 text-sm">
              <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{formatMoney(detailInvoice.subtotal)}</span></div>
              <div className="flex justify-between text-slate-600"><span>Discounts</span><span>-{formatMoney(detailInvoice.discount_total)}</span></div>
              <div className="flex justify-between text-slate-600"><span>Tax</span><span>{formatMoney(detailInvoice.tax_total)}</span></div>
              <div className="flex justify-between font-semibold text-slate-900 border-t border-slate-200 pt-1"><span>Net</span><span>{formatMoney(detailInvoice.net_amount)}</span></div>
              <div className="flex justify-between text-slate-600"><span>Paid</span><span>{formatMoney(detailInvoice.amount_paid)}</span></div>
              <div className="flex justify-between font-medium text-amber-600"><span>Balance due</span><span>{formatMoney(detailInvoice.net_amount - detailInvoice.amount_paid)}</span></div>
            </div>
            <p className="text-xs text-slate-500">
              The frozen cost column preserves the product cost at the moment of sale so profit stays correct when purchase prices change later (FR-FIN-06).
            </p>
          </div>
        )}
      </Modal>

      {/* Customer payment modal */}
      <Modal open={payModal} onClose={() => setPayModal(false)} title="Record customer payment (FR-SAL-05)" wide>
        <form onSubmit={submitPayment} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cp-cust" className="block text-sm font-medium text-slate-700 mb-1">Customer</label>
              <select id="cp-cust" required value={payCustomerId}
                onChange={(e) => { setPayCustomerId(e.target.value); if (e.target.value) loadOpenCustomerInvoices(e.target.value); }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="">— choose —</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="cp-amount" className="block text-sm font-medium text-slate-700 mb-1">Payment amount</label>
              <input id="cp-amount" type="number" min="0.01" step="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="cp-date" className="block text-sm font-medium text-slate-700 mb-1">Date</label>
              <input id="cp-date" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="cp-method" className="block text-sm font-medium text-slate-700 mb-1">Method (FR-SAL-03)</label>
              <select id="cp-method" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank transfer</option>
                <option value="card">Card</option>
                <option value="cheque">Cheque</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="cp-ref" className="block text-sm font-medium text-slate-700 mb-1">Reference</label>
            <input id="cp-ref" value={payRef} onChange={(e) => setPayRef(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>

          {payCustomerId && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-slate-700">Allocate to invoices</p>
              {openCustomerInvoices.length === 0 ? (
                <p className="text-sm text-slate-500">No outstanding invoices for this customer.</p>
              ) : openCustomerInvoices.map((inv) => {
                const bal = inv.net_amount - inv.amount_paid;
                return (
                  <div key={inv.id} className="flex items-center gap-3 border border-slate-200 rounded-lg px-4 py-2.5">
                    <div className="flex-1">
                      <p className="text-sm font-mono text-slate-900">{inv.invoice_number}</p>
                      <p className="text-xs text-slate-500">Balance {formatMoney(bal)}</p>
                    </div>
                    <input
                      aria-label={`Allocation for ${inv.invoice_number}`}
                      type="number" min="0" max={bal} step="0.01" placeholder="0.00"
                      value={payAllocs[inv.id] ?? ''}
                      onChange={(e) => setPayAllocs({ ...payAllocs, [inv.id]: e.target.value })}
                      className="w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setPayModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>Record payment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
