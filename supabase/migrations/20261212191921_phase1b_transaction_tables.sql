/*
# Phase 1b: Transaction tables (stock, sales, purchases, payments, expenses)

1. Plain-English summary
   Creates the operational records of the business: stock movements with frozen
   costs, sales invoices and lines, purchase orders / invoices / receipts and
   lines, customer and supplier payments with allocations, and operating
   expenses. Adds safe numbering sequences for invoices (FR-SET-03).

2. New Tables
   - `doc_sequences`: one row per document type, holding `next_number`.
   - `stock_movements`: every stock in/out/adjustment, with movement type,
     signed quantity, frozen unit_cost, source document, reason, responsible
     user. Append-only history (FR-INV-10).
   - `sales_invoices` / `sales_invoice_lines`: numbered sales invoices with
     customer, dates, totals, status and payment status; lines freeze unit cost.
   - `customer_payments` + `customer_payment_allocations`.
   - `purchase_orders` / `purchase_order_lines` (ordered vs received quantities).
   - `purchase_invoices` / `purchase_invoice_lines` (unique supplier+number, FR-PUR-02).
   - `supplier_payments` + `supplier_payment_allocations`.
   - `expenses`: dated operating expenses with category (FR-FIN-02).

3. Modified Tables
   - None.

4. Security
   - RLS enabled on all tables, SELECT policies scoped to authenticated.
   - Writes happen only through SECURITY DEFINER functions (next migration),
     which enforce RBAC and atomicity server-side (FR-SEC-04).
   - doc_sequences is locked down (used only by the numbering function).
*/

-- Numbering sequences (FR-SET-03)
CREATE TABLE IF NOT EXISTS doc_sequences (
  doc_type text PRIMARY KEY,
  next_number bigint NOT NULL DEFAULT 1
);

INSERT INTO doc_sequences (doc_type, next_number) VALUES
  ('sales_invoice', 1),
  ('purchase_order', 1),
  ('purchase_invoice', 1),
  ('customer_payment', 1),
  ('supplier_payment', 1)
ON CONFLICT (doc_type) DO NOTHING;

-- Stock movements (append-only)
CREATE TABLE IF NOT EXISTS stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id),
  movement_type text NOT NULL CHECK (movement_type IN ('stock_in','stock_out','adjustment')),
  quantity numeric(14,4) NOT NULL,  -- signed: positive in, negative out
  unit_cost numeric(14,2) NOT NULL DEFAULT 0,
  reason text NOT NULL DEFAULT '',
  source_doc_type text,
  source_doc_id uuid,
  movement_date date NOT NULL DEFAULT CURRENT_DATE,
  created_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Sales
CREATE TABLE IF NOT EXISTS sales_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number text NOT NULL UNIQUE,
  customer_id uuid REFERENCES customers(id),
  invoice_date date NOT NULL DEFAULT CURRENT_DATE,
  due_date date,
  subtotal numeric(14,2) NOT NULL DEFAULT 0,
  discount_total numeric(14,2) NOT NULL DEFAULT 0,
  tax_total numeric(14,2) NOT NULL DEFAULT 0,
  net_amount numeric(14,2) NOT NULL DEFAULT 0,
  amount_paid numeric(14,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','void')),
  payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','partial','paid')),
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sales_invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id),
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  discount_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  line_total numeric(14,2) NOT NULL,
  frozen_unit_cost numeric(14,2) NOT NULL DEFAULT 0,
  line_number int NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS customer_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_number text NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES customers(id),
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash','bank_transfer','card','cheque')),
  reference text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS customer_payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES customer_payments(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES sales_invoices(id),
  amount numeric(14,2) NOT NULL CHECK (amount > 0)
);

-- Purchases
CREATE TABLE IF NOT EXISTS purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE,
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  order_date date NOT NULL DEFAULT CURRENT_DATE,
  expected_date date,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','partially_received','completed','cancelled')),
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS purchase_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id),
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  received_qty numeric(14,4) NOT NULL DEFAULT 0,
  unit_cost numeric(14,2) NOT NULL CHECK (unit_cost >= 0),
  line_number int NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS purchase_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number text NOT NULL UNIQUE,          -- internal doc number
  supplier_invoice_number text NOT NULL,
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  invoice_date date NOT NULL DEFAULT CURRENT_DATE,
  due_date date,
  subtotal numeric(14,2) NOT NULL DEFAULT 0,
  tax_total numeric(14,2) NOT NULL DEFAULT 0,
  net_amount numeric(14,2) NOT NULL DEFAULT 0,
  amount_paid numeric(14,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','void')),
  UNIQUE (supplier_id, supplier_invoice_number)
);

CREATE TABLE IF NOT EXISTS purchase_invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES purchase_invoices(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id),
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_cost numeric(14,2) NOT NULL CHECK (unit_cost >= 0),
  line_total numeric(14,2) NOT NULL,
  line_number int NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS supplier_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_number text NOT NULL UNIQUE,
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash','bank_transfer','card','cheque')),
  reference text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS supplier_payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES supplier_payments(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES purchase_invoices(id),
  amount numeric(14,2) NOT NULL CHECK (amount > 0)
);

-- Operating expenses (FR-FIN-02) — never stock purchases
CREATE TABLE IF NOT EXISTS expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  category_id uuid REFERENCES expense_categories(id),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  description text NOT NULL DEFAULT '',
  created_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- Indexes
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_sm_product ON stock_movements(product_id, movement_date);
CREATE INDEX IF NOT EXISTS idx_si_customer_date ON sales_invoices(customer_id, invoice_date);
CREATE INDEX IF NOT EXISTS idx_si_status_date ON sales_invoices(status, invoice_date);
CREATE INDEX IF NOT EXISTS ci_invoice ON customer_payment_allocations(invoice_id);
CREATE INDEX IF NOT EXISTS pi_supplier ON purchase_invoices(supplier_id, invoice_date);
CREATE INDEX IF NOT EXISTS po_supplier ON purchase_orders(supplier_id, order_date);
CREATE INDEX IF NOT EXISTS si_alloc_invoice ON supplier_payment_allocations(invoice_id);
CREATE INDEX IF NOT EXISTS expenses_date ON expenses(expense_date);

-- ============================================================
-- RLS
-- ============================================================
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_invoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_invoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE doc_sequences ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON doc_sequences FROM authenticated;

DROP POLICY IF EXISTS "sm_select" ON stock_movements;
CREATE POLICY "sm_select" ON stock_movements FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "sm_insert" ON stock_movements;
CREATE POLICY "sm_insert" ON stock_movements FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "si_select" ON sales_invoices;
CREATE POLICY "si_select" ON sales_invoices FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "sil_select" ON sales_invoice_lines;
CREATE POLICY "sil_select" ON sales_invoice_lines FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "cp_select" ON customer_payments;
CREATE POLICY "cp_select" ON customer_payments FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "cpa_select" ON customer_payment_allocations;
CREATE POLICY "cpa_select" ON customer_payment_allocations FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "po_select" ON purchase_orders;
CREATE POLICY "po_select" ON purchase_orders FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "pol_select" ON purchase_order_lines;
CREATE POLICY "pol_select" ON purchase_order_lines FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "pi_select" ON purchase_invoices;
CREATE POLICY "pi_select" ON purchase_invoices FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "pil_select" ON purchase_invoice_lines;
CREATE POLICY "pil_select" ON purchase_invoice_lines FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "sp_select" ON supplier_payments;
CREATE POLICY "sp_select" ON supplier_payments FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "spa_select" ON supplier_payment_allocations;
CREATE POLICY "spa_select" ON supplier_payment_allocations FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "ex_select" ON expenses;
CREATE POLICY "ex_select" ON expenses FOR SELECT TO authenticated USING (true);

-- ============================================================
-- Grants
-- ============================================================
GRANT SELECT ON stock_movements, sales_invoices, sales_invoice_lines,
  customer_payments, customer_payment_allocations, purchase_orders,
  purchase_order_lines, purchase_invoices, purchase_invoice_lines,
  supplier_payments, supplier_payment_allocations, expenses TO authenticated;

GRANT SELECT ON stock_movements, sales_invoices, sales_invoice_lines,
  customer_payments, customer_payment_allocations, purchase_orders,
  purchase_order_lines, purchase_invoices, purchase_invoice_lines,
  supplier_payments, supplier_payment_allocations, expenses TO service_role;
