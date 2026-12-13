import { useEffect, useState, useCallback, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { getErrorMessage, formatMoney, formatDate, formatQty, todayISO } from '@/lib/format';
import type { Product, PurchaseInvoice, PurchaseOrder, PurchaseOrderLine, Supplier, SupplierPayment } from '@/lib/types';
import Button from '@/components/Button';
import Notice from '@/components/Notice';
import Modal from '@/components/Modal';
import EmptyState from '@/components/EmptyState';
import { Plus, Eye, Search, Truck } from 'lucide-react';

type Tab = 'orders' | 'invoices' | 'payments';

interface OrderLineDraft {
  product_id: string;
  quantity: string;
  unit_cost: string;
}

export default function Purchases() {
  const { hasRole } = useAuth();
  const canManage = hasRole(['admin', 'manager']);

  const [tab, setTab] = useState<Tab>('orders');
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [invoices, setInvoices] = useState<PurchaseInvoice[]>([]);
  const [payments, setPayments] = useState<SupplierPayment[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  // Order creation
  const [orderModal, setOrderModal] = useState(false);
  const [orderSupplier, setOrderSupplier] = useState('');
  const [orderDate, setOrderDate] = useState(todayISO());
  const [expectedDate, setExpectedDate] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [orderLines, setOrderLines] = useState<OrderLineDraft[]>([{ product_id: '', quantity: '1', unit_cost: '0' }]);

  // Receiving
  const [receiveOrder, setReceiveOrder] = useState<PurchaseOrder | null>(null);
  const [receiveLines, setReceiveLines] = useState<PurchaseOrderLine[]>([]);
  const [receiveQty, setReceiveQty] = useState<Record<string, string>>({});

  // Detail view
  const [detailOrder, setDetailOrder] = useState<PurchaseOrder | null>(null);
  const [detailLines, setDetailLines] = useState<PurchaseOrderLine[]>([]);

  // Purchase invoice
  const [pinvModal, setPinvModal] = useState(false);
  const [pinvSupplier, setPinvSupplier] = useState('');
  const [pinvNumber, setPinvNumber] = useState('');
  const [pinvDate, setPinvDate] = useState(todayISO());
  const [pinvTax, setPinvTax] = useState('0');
  const [pinvLines, setPinvLines] = useState<OrderLineDraft[]>([{ product_id: '', quantity: '1', unit_cost: '0' }]);

  // Supplier payment
  const [payModal, setPayModal] = useState(false);
  const [paySupplier, setPaySupplier] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayISO());
  const [payMethod, setPayMethod] = useState('cash');
  const [payRef, setPayRef] = useState('');
  const [openSupplierInvoices, setOpenSupplierInvoices] = useState<PurchaseInvoice[]>([]);
  const [payAllocs, setPayAllocs] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const [o, i, p, s, pr] = await Promise.all([
      supabase.from('purchase_orders').select('*').order('order_date', { ascending: false }).limit(200),
      supabase.from('purchase_invoices').select('*').order('invoice_date', { ascending: false }).limit(200),
      supabase.from('supplier_payments').select('*').order('payment_date', { ascending: false }).limit(200),
      supabase.from('suppliers').select('*').order('name'),
      supabase.from('products').select('*').order('name'),
    ]);
    setLoading(false);
    if (o.error) { setError(getErrorMessage(o.error)); return; }
    if (i.error) setError(getErrorMessage(i.error));
    if (p.error) setError(getErrorMessage(p.error));
    setOrders((o.data as PurchaseOrder[]) ?? []);
    setInvoices((i.data as PurchaseInvoice[]) ?? []);
    setPayments((p.data as SupplierPayment[]) ?? []);
    setSuppliers((s.data as Supplier[]) ?? []);
    setProducts((pr.data as Product[]) ?? []);
  }, []);

  useEffect(() => { load(); }, [load]);

  const loadOpenInvoices = useCallback(async (supplierId: string) => {
    const { data } = await supabase
      .from('purchase_invoices').select('*')
      .eq('supplier_id', supplierId).eq('status', 'posted')
      .gt('net_amount', 0)
      .order('invoice_date', { ascending: false });
    const invs = ((data as PurchaseInvoice[]) ?? []).filter((i) => i.net_amount - i.amount_paid > 0);
    setOpenSupplierInvoices(invs);
    setPayAllocs({});
  }, []);

  const supplierName = (id: string) => suppliers.find((s) => s.id === id)?.name ?? '—';

  const createOrder = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    const lines = orderLines
      .filter((l) => l.product_id && Number(l.quantity) > 0)
      .map((l) => ({ product_id: l.product_id, quantity: Number(l.quantity), unit_cost: Number(l.unit_cost) || 0 }));
    if (!orderSupplier || lines.length === 0) {
      setError('Choose a supplier and add at least one product line with a quantity.');
      setBusy(false); return;
    }
    const { data, error: err } = await supabase.rpc('create_purchase_order', {
      p_supplier_id: orderSupplier,
      p_order_date: orderDate,
      p_expected_date: expectedDate || null,
      p_notes: orderNotes,
      p_lines: lines,
    });
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setOrderModal(false);
    setOrderLines([{ product_id: '', quantity: '1', unit_cost: '0' }]);
    setOrderNotes('');
    setNotice('Purchase order created (FR-PUR-01).');
    load();
  };

  const openReceive = async (o: PurchaseOrder) => {
    setReceiveOrder(o);
    const { data, error: err } = await supabase.from('purchase_order_lines').select('*').eq('order_id', o.id).order('line_number');
    if (err) { setError(getErrorMessage(err)); return; }
    const lines = (data as PurchaseOrderLine[]) ?? [];
    setReceiveLines(lines);
    const init: Record<string, string> = {};
    for (const l of lines) {
      const open = l.quantity - l.received_qty;
      if (open > 0) init[l.id] = String(open);
    }
    setReceiveQty(init);
  };

  const submitReceive = async () => {
    if (!receiveOrder) return;
    setBusy(true); setError(null); setNotice(null);
    const receipts = Object.entries(receiveQty)
      .filter(([, q]) => Number(q) > 0)
      .map(([lineId, q]) => ({ line_id: lineId, quantity: Number(q) }));
    if (receipts.length === 0) {
      setError('Enter a quantity to receive on at least one line.');
      setBusy(false); return;
    }
    const { error: err } = await supabase.rpc('receive_purchase_order', {
      p_order_id: receiveOrder.id,
      p_receipt_date: todayISO(),
      p_receipts: receipts,
    });
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setReceiveOrder(null);
    setNotice('Goods received: stock updated and weighted-average cost recalculated atomically (FR-PUR-07).');
    load();
  };

  const openDetail = async (o: PurchaseOrder) => {
    setDetailOrder(o);
    const { data, error: err } = await supabase.from('purchase_order_lines').select('*').eq('order_id', o.id).order('line_number');
    if (err) { setError(getErrorMessage(err)); return; }
    setDetailLines((data as PurchaseOrderLine[]) ?? []);
  };

  const createPurchaseInvoice = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    const lines = pinvLines
      .filter((l) => l.product_id && Number(l.quantity) > 0 && Number(l.unit_cost) >= 0)
      .map((l) => ({ product_id: l.product_id, quantity: Number(l.quantity), unit_cost: Number(l.unit_cost) }));
    if (!pinvSupplier || !pinvNumber.trim() || lines.length === 0) {
      setError('Supplier, supplier invoice number and at least one valid line are required (FR-PUR-02).');
      setBusy(false); return;
    }
    const { error: err } = await supabase.rpc('post_purchase_invoice', {
      p_supplier_id: pinvSupplier,
      p_supplier_invoice_number: pinvNumber.trim(),
      p_invoice_date: pinvDate,
      p_due_date: null,
      p_tax_total: Number(pinvTax) || 0,
      p_lines: lines,
    });
    setBusy(false);
    if (err) { setError(getErrorMessage(err)); return; }
    setPinvModal(false);
    setPinvNumber('');
    setPinvLines([{ product_id: '', quantity: '1', unit_cost: '0' }]);
    setNotice('Supplier invoice posted. Duplicate supplier invoice numbers are rejected automatically.');
    load();
  };

  const submitPayment = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    const allocs = Object.entries(payAllocs)
      .filter(([, a]) => Number(a) > 0)
      .map(([invId, a]) => ({ invoice_id: invId, amount: Number(a) }));
    if (!paySupplier || !payAmount || Number(payAmount) <= 0) {
      setError('Choose a supplier and enter a payment amount.');
      setBusy(false); return;
    }
    const { error: err } = await supabase.rpc('create_supplier_payment', {
      p_supplier_id: paySupplier,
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
    setNotice('Supplier payment recorded and allocated.');
    load();
    if (paySupplier) loadOpenInvoices(paySupplier);
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: 'orders', label: `Orders (${orders.length})` },
    { key: 'invoices', label: `Supplier invoices (${invoices.length})` },
    { key: 'payments', label: `Payments (${payments.length})` },
  ];

  const filteredOrders = orders.filter((o) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return o.order_number.toLowerCase().includes(q) || supplierName(o.supplier_id).toLowerCase().includes(q);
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
          {tab === 'orders' && (
            <>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search orders…"
                  className="w-52 rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
              </div>
              {canManage && <Button onClick={() => setOrderModal(true)}><Plus className="w-4 h-4" /> New order</Button>}
            </>
          )}
          {tab === 'invoices' && canManage && (
            <Button onClick={() => setPinvModal(true)}><Plus className="w-4 h-4" /> Post supplier invoice</Button>
          )}
          {tab === 'payments' && canManage && (
            <Button onClick={() => { setPayModal(true); if (paySupplier) loadOpenInvoices(paySupplier); }}>
              <Plus className="w-4 h-4" /> Record payment
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading purchase records…</div>
      ) : tab === 'orders' ? (
        filteredOrders.length === 0 ? (
          <EmptyState>No purchase orders yet. Create one to start buying stock (receipts alone never create invoices, FR-DASH-02).</EmptyState>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Order date</th>
                  <th className="px-4 py-3">Expected</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map((o) => (
                  <tr key={o.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-900">{o.order_number}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{supplierName(o.supplier_id)}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(o.order_date)}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(o.expected_date)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ${
                        o.status === 'completed' ? 'bg-emerald-50 text-emerald-700' :
                        o.status === 'cancelled' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'}`}>
                        {o.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button onClick={() => openDetail(o)} className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50" title="View lines">
                        <Eye className="w-4 h-4" />
                      </button>
                      {canManage && o.status !== 'completed' && o.status !== 'cancelled' && (
                        <button onClick={() => openReceive(o)} className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50" title="Receive goods">
                          <Truck className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : tab === 'invoices' ? (
        invoices.length === 0 ? (
          <EmptyState>No supplier invoices posted yet.</EmptyState>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                  <th className="px-4 py-3">Doc no.</th>
                  <th className="px-4 py-3">Supplier ref</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Net</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((i) => (
                  <tr key={i.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-900">{i.invoice_number}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">#{i.supplier_invoice_number}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{supplierName(i.supplier_id)}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(i.invoice_date)}</td>
                    <td className="px-4 py-3 text-right text-slate-900">{formatMoney(i.net_amount)}</td>
                    <td className="px-4 py-3 text-right text-slate-600">{formatMoney(i.amount_paid)}</td>
                    <td className={`px-4 py-3 text-right font-medium ${i.net_amount - i.amount_paid > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                      {formatMoney(i.net_amount - i.amount_paid)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        payments.length === 0 ? (
          <EmptyState>No supplier payments recorded yet.</EmptyState>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200">
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">Supplier</th>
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
                    <td className="px-4 py-3 font-medium text-slate-900">{supplierName(p.supplier_id)}</td>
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

      {/* New order modal */}
      <Modal open={orderModal} onClose={() => setOrderModal(false)} title="New purchase order (FR-PUR-01)" wide>
        <form onSubmit={createOrder} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="o-sup" className="block text-sm font-medium text-slate-700 mb-1">Supplier</label>
              <select id="o-sup" required value={orderSupplier} onChange={(e) => setOrderSupplier(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="">— choose —</option>
                {suppliers.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="o-date" className="block text-sm font-medium text-slate-700 mb-1">Order date</label>
              <input id="o-date" type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="o-exp" className="block text-sm font-medium text-slate-700 mb-1">Expected date</label>
              <input id="o-exp" type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">Lines</p>
            {orderLines.map((line, idx) => (
              <div key={idx} className="flex gap-2 items-center">
                <select
                  aria-label="Product"
                  value={line.product_id}
                  onChange={(e) => setOrderLines(orderLines.map((l, i) => i === idx ? { ...l, product_id: e.target.value } : l))}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">— product —</option>
                  {products.filter((p) => p.is_active).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                </select>
                <input
                  aria-label="Quantity"
                  type="number" min="0" step="0.0001" placeholder="Qty"
                  value={line.quantity}
                  onChange={(e) => setOrderLines(orderLines.map((l, i) => i === idx ? { ...l, quantity: e.target.value } : l))}
                  className="w-24 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <input
                  aria-label="Unit cost"
                  type="number" min="0" step="0.01" placeholder="Cost"
                  value={line.unit_cost}
                  onChange={(e) => setOrderLines(orderLines.map((l, i) => i === idx ? { ...l, unit_cost: e.target.value } : l))}
                  className="w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                {orderLines.length > 1 && (
                  <Button variant="ghost" onClick={() => setOrderLines(orderLines.filter((_, i) => i !== idx))}>✕</Button>
                )}
              </div>
            ))}
            <Button variant="secondary" onClick={() => setOrderLines([...orderLines, { product_id: '', quantity: '1', unit_cost: '0' }])}>
              <Plus className="w-4 h-4" /> Add line
            </Button>
          </div>

          <div>
            <label htmlFor="o-notes" className="block text-sm font-medium text-slate-700 mb-1">Notes</label>
            <input id="o-notes" value={orderNotes} onChange={(e) => setOrderNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setOrderModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>Create order</Button>
          </div>
        </form>
      </Modal>

      {/* Receive modal */}
      <Modal open={!!receiveOrder} onClose={() => setReceiveOrder(null)} title={`Receive goods — ${receiveOrder?.order_number ?? ''}`} wide>
        <div className="space-y-3">
          {receiveLines.map((l) => {
            const open = l.quantity - l.received_qty;
            const product = products.find((p) => p.id === l.product_id);
            return (
              <div key={l.id} className="flex items-center gap-3 border border-slate-200 rounded-lg px-4 py-3">
                <div className="flex-1">
                  <p className="text-sm font-medium text-slate-900">{product?.name ?? 'Product'}</p>
                  <p className="text-xs text-slate-500">Ordered {formatQty(l.quantity)} · received {formatQty(l.received_qty)} · open {formatQty(open)} · cost {formatMoney(l.unit_cost)}</p>
                </div>
                {open > 0 ? (
                  <input
                    aria-label={`Receive quantity for ${product?.name ?? 'line'}`}
                    type="number" min="0" max={open} step="0.0001"
                    value={receiveQty[l.id] ?? ''}
                    onChange={(e) => setReceiveQty({ ...receiveQty, [l.id]: e.target.value })}
                    className="w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                ) : (
                  <span className="text-xs text-emerald-600 font-medium">Complete</span>
                )}
              </div>
            );
          })}
          <p className="text-xs text-slate-500">
            Partial receipts are allowed; receiving more than the open quantity is rejected (FR-PUR-03). Receipts increase stock and recalculate the weighted-average cost atomically (FR-PUR-07).
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={() => setReceiveOrder(null)}>Cancel</Button>
            <Button onClick={submitReceive} busy={busy}>Receive</Button>
          </div>
        </div>
      </Modal>

      {/* Order detail modal */}
      <Modal open={!!detailOrder} onClose={() => setDetailOrder(null)} title={`Order ${detailOrder?.order_number ?? ''}`} wide>
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Supplier: <span className="font-medium text-slate-900">{detailOrder ? supplierName(detailOrder.supplier_id) : ''}</span> · {detailOrder && formatDate(detailOrder.order_date)}</p>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold text-slate-500 uppercase border-b border-slate-200">
                <th className="py-2">Product</th>
                <th className="py-2 text-right">Ordered</th>
                <th className="py-2 text-right">Received</th>
                <th className="py-2 text-right">Unit cost</th>
              </tr>
            </thead>
            <tbody>
              {detailLines.map((l) => (
                <tr key={l.id} className="border-b border-slate-100 last:border-0">
                  <td className="py-2 text-slate-900">{products.find((p) => p.id === l.product_id)?.name ?? '—'}</td>
                  <td className="py-2 text-right text-slate-600">{formatQty(l.quantity)}</td>
                  <td className="py-2 text-right text-slate-600">{formatQty(l.received_qty)}</td>
                  <td className="py-2 text-right text-slate-600">{formatMoney(l.unit_cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>

      {/* Purchase invoice modal */}
      <Modal open={pinvModal} onClose={() => setPinvModal(false)} title="Post supplier invoice (FR-PUR-02)" wide>
        <form onSubmit={createPurchaseInvoice} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label htmlFor="pi-sup" className="block text-sm font-medium text-slate-700 mb-1">Supplier</label>
              <select id="pi-sup" required value={pinvSupplier} onChange={(e) => setPinvSupplier(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="">— choose —</option>
                {suppliers.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="pi-num" className="block text-sm font-medium text-slate-700 mb-1">Supplier invoice no.</label>
              <input id="pi-num" required value={pinvNumber} onChange={(e) => setPinvNumber(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="pi-date" className="block text-sm font-medium text-slate-700 mb-1">Date</label>
              <input id="pi-date" type="date" value={pinvDate} onChange={(e) => setPinvDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="pi-tax" className="block text-sm font-medium text-slate-700 mb-1">Tax total</label>
              <input id="pi-tax" type="number" min="0" step="0.01" value={pinvTax} onChange={(e) => setPinvTax(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">Lines</p>
            {pinvLines.map((line, idx) => (
              <div key={idx} className="flex gap-2 items-center">
                <select
                  aria-label="Product"
                  value={line.product_id}
                  onChange={(e) => setPinvLines(pinvLines.map((l, i) => i === idx ? { ...l, product_id: e.target.value } : l))}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">— product —</option>
                  {products.filter((p) => p.is_active).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                </select>
                <input
                  aria-label="Quantity"
                  type="number" min="0" step="0.0001" placeholder="Qty"
                  value={line.quantity}
                  onChange={(e) => setPinvLines(pinvLines.map((l, i) => i === idx ? { ...l, quantity: e.target.value } : l))}
                  className="w-24 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <input
                  aria-label="Unit cost"
                  type="number" min="0" step="0.01" placeholder="Cost"
                  value={line.unit_cost}
                  onChange={(e) => setPinvLines(pinvLines.map((l, i) => i === idx ? { ...l, unit_cost: e.target.value } : l))}
                  className="w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                {pinvLines.length > 1 && (
                  <Button variant="ghost" onClick={() => setPinvLines(pinvLines.filter((_, i) => i !== idx))}>✕</Button>
                )}
              </div>
            ))}
            <Button variant="secondary" onClick={() => setPinvLines([...pinvLines, { product_id: '', quantity: '1', unit_cost: '0' }])}>
              <Plus className="w-4 h-4" /> Add line
            </Button>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setPinvModal(false)}>Cancel</Button>
            <Button type="submit" busy={busy}>Post invoice</Button>
          </div>
        </form>
      </Modal>

      {/* Supplier payment modal */}
      <Modal open={payModal} onClose={() => setPayModal(false)} title="Record supplier payment (FR-PUR-05)" wide>
        <form onSubmit={submitPayment} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="sp-sup" className="block text-sm font-medium text-slate-700 mb-1">Supplier</label>
              <select id="sp-sup" required value={paySupplier}
                onChange={(e) => { setPaySupplier(e.target.value); if (e.target.value) loadOpenInvoices(e.target.value); }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="">— choose —</option>
                {suppliers.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="sp-amount" className="block text-sm font-medium text-slate-700 mb-1">Payment amount</label>
              <input id="sp-amount" type="number" min="0.01" step="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="sp-date" className="block text-sm font-medium text-slate-700 mb-1">Date</label>
              <input id="sp-date" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div>
              <label htmlFor="sp-method" className="block text-sm font-medium text-slate-700 mb-1">Method</label>
              <select id="sp-method" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500">
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank transfer</option>
                <option value="card">Card</option>
                <option value="cheque">Cheque</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="sp-ref" className="block text-sm font-medium text-slate-700 mb-1">Reference</label>
            <input id="sp-ref" value={payRef} onChange={(e) => setPayRef(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
          </div>

          {paySupplier && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-slate-700">Allocate to invoices (optional — leave blank for unallocated advance)</p>
              {openSupplierInvoices.length === 0 ? (
                <p className="text-sm text-slate-500">No outstanding invoices for this supplier.</p>
              ) : openSupplierInvoices.map((inv) => {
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
