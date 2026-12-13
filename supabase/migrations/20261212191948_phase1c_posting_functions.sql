/*
# Phase 1c: Atomic posting functions (server-enforced business rules)

1. Plain-English summary
   All document-posting operations run here as SECURITY DEFINER functions so
   their business rules and multi-table writes are atomic — they succeed or
   roll back together (FR-SAL-07, FR-PUR-07). Each function first checks the
   caller's role from `profiles` (server-side RBAC, FR-SEC-04).

2. Functions
   - `next_doc_number(doc_type)`: safe numbering under concurrency (FR-SET-03).
   - `post_sales_invoice(...)`: validates stock (FR-SAL-01), creates stock-out
     movements, freezes cost per line (FR-SAL-07, FR-FIN-06). Cashier+.
   - `pay_customer_payment(...)`: records payment + allocations, rejects
     overpayment (FR-SAL-05), updates payment status. Cashier+.
   - `create_purchase_order(...)`: numbered order + lines. Manager+ (FR-PUR-01).
   - `receive_purchase_order(...)`: partial receipts (FR-PUR-03), rejects
     excess, creates stock-in movements and updates weighted-average cost and
     stock atomically (FR-PUR-07). Manager+.
   - `post_purchase_invoice(...)`: supplier invoice + lines; duplicates rejected
     by unique constraint (FR-PUR-02). Manager+.
   - `pay_supplier_payment(...)`: rejects overpayment (FR-PUR-05). Manager+.
   - `record_expense(...)`: operating expense. Manager+ (FR-FIN-02).
   - `adjust_stock(...)`: reasoned adjustment movement (FR-INV-06). Manager+.
   - `stock_in(...)`: manual stock-in movement. Manager+ (FR-INV-05).

3. Security
   - Every function checks fn_current_role(); raises exception if unauthorized.
   - EXECUTE granted to authenticated; revoked from PUBLIC/anon.
   - All checks re-verified inside the transaction; functions raise exceptions
     to roll back the whole operation on any rule violation.
*/

-- ============================================================
-- Document numbering (FR-SET-03): atomic, concurrency-safe
-- ============================================================
CREATE OR REPLACE FUNCTION public.next_doc_number(p_doc_type text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_num bigint;
  v_prefix text;
BEGIN
  UPDATE doc_sequences SET next_number = next_number + 1
  WHERE doc_type = p_doc_type
  RETURNING next_number - 1 INTO v_num;

  IF v_num IS NULL THEN
    RAISE EXCEPTION 'Unknown document type %', p_doc_type;
  END IF;

  v_prefix := CASE p_doc_type
    WHEN 'sales_invoice' THEN 'INV'
    WHEN 'purchase_order' THEN 'PO'
    WHEN 'purchase_invoice' THEN 'PINV'
    WHEN 'customer_payment' THEN 'RCP'
    WHEN 'supplier_payment' THEN 'PAY'
    ELSE upper(left(p_doc_type, 3))
  END;

  RETURN v_prefix || '-' || lpad(v_num::text, 6, '0');
END;
$$;

-- ============================================================
-- RBAC helper
-- ============================================================
CREATE OR REPLACE FUNCTION public.fn_assert_role(allowed text[])
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
BEGIN
  SELECT role INTO v_role FROM profiles WHERE id = auth.uid() AND is_active;
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'ACCESS DENIED: no active user profile found';
  END IF;
  IF NOT (v_role = ANY (allowed)) THEN
    RAISE EXCEPTION 'ACCESS DENIED: role "%" is not permitted for this operation', v_role;
  END IF;
END;
$$;

-- ============================================================
-- Post sales invoice (FR-SAL-01/02/04/05 partial; FR-SAL-07)
-- p_lines: json array of { product_id, quantity, unit_price, discount_amount }
-- ============================================================
CREATE OR REPLACE FUNCTION public.post_sales_invoice(
  p_customer_id uuid,
  p_invoice_date date,
  p_due_date date,
  p_tax_total numeric,
  p_notes text,
  p_pay_now boolean,
  p_pay_method text,
  p_lines json
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_inv_id uuid;
  v_inv_no text;
  v_line json;
  v_subtotal numeric := 0;
  v_disc_total numeric := 0;
  v_line_total numeric;
  v_qty numeric;
  v_available numeric;
  v_cost numeric;
  v_product uuid;
  v_is_credit boolean := p_customer_id IS NOT NULL;
BEGIN
  PERFORM fn_assert_role(ARRAY['admin','manager','cashier']);
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'ACCESS DENIED: must be signed in';
  END IF;

  -- Credit sales require a registered customer (FR-SAL-04)
  IF p_pay_now AND v_is_credit THEN
    RAISE EXCEPTION 'A cash-settled sale cannot be assigned to a credit customer; use immediate settlement or create a credit invoice';
  END IF;

  IF NOT p_pay_now AND NOT v_is_credit THEN
    RAISE EXCEPTION 'Credit sales require a registered customer (FR-SAL-04)';
  END IF;

  v_inv_no := next_doc_number('sales_invoice');

  INSERT INTO sales_invoices (invoice_number, customer_id, invoice_date, due_date,
      tax_total, notes, created_by, status)
  VALUES (v_inv_no, p_customer_id, p_invoice_date, p_due_date, p_tax_total, p_notes, v_user, 'draft')
  RETURNING id INTO v_inv_id;

  FOR v_line IN SELECT * FROM json_array_elements(p_lines) LOOP
    v_product := (v_line->>'product_id')::uuid;
    v_qty := (v_line->>'quantity')::numeric;

    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Line quantity must be greater than zero (FR-SAL-02)';
    END IF;

    SELECT stock_qty, current_cost INTO v_available, v_cost FROM products WHERE id = v_product;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;

    -- line discount validation happens on insert constraint + explicit check
    v_line_total := (v_line->>'unit_price')::numeric * v_qty - COALESCE((v_line->>'discount_amount')::numeric, 0);
    IF (v_line->>'unit_price')::numeric < 0 OR COALESCE((v_line->>'discount_amount')::numeric,0) < 0 THEN
      RAISE EXCEPTION 'Negative amounts are not allowed (FR-SAL-02)';
    END IF;
    IF COALESCE((v_line->>'discount_amount')::numeric,0) > (v_line->>'unit_price')::numeric * v_qty THEN
      RAISE EXCEPTION 'Discount cannot exceed the line subtotal (FR-SAL-02)';
    END IF;

    -- Stock validation for every posted line (FR-SAL-01)
    IF v_available < v_qty THEN
      RAISE EXCEPTION 'Insufficient stock for product SKU check: available %, needed %', v_available, v_qty;
    END IF;

    INSERT INTO sales_invoice_lines (invoice_id, product_id, quantity, unit_price,
        discount_amount, line_total, frozen_unit_cost, line_number)
    VALUES (v_inv_id, v_product, v_qty, (v_line->>'unit_price')::numeric,
        COALESCE((v_line->>'discount_amount')::numeric, 0), v_line_total, v_cost,
        COALESCE((v_line->>'line_number')::int, 1));

    v_subtotal := v_subtotal + (v_line->>'unit_price')::numeric * v_qty;
    v_disc_total := v_disc_total + COALESCE((v_line->>'discount_amount')::numeric, 0);
  END LOOP;

  UPDATE sales_invoices
  SET subtotal = v_subtotal,
      discount_total = v_disc_total,
      net_amount = v_subtotal - v_disc_total + p_tax_total
  WHERE id = v_inv_id;

  -- Stock-out movements with frozen cost (FR-SAL-07)
  FOR v_line IN SELECT * FROM json_array_elements(p_lines) LOOP
    v_product := (v_line->>'product_id')::uuid;
    v_qty := (v_line->>'quantity')::numeric;

    INSERT INTO stock_movements (product_id, movement_type, quantity, unit_cost,
        reason, source_doc_type, source_doc_id, movement_date, created_by)
    VALUES (v_product, 'stock_out', -v_qty,
        (SELECT frozen_unit_cost FROM sales_invoice_lines
         WHERE invoice_id = v_inv_id AND product_id = v_product LIMIT 1),
        'Sales invoice ' || v_inv_no, 'sales_invoice', v_inv_id, p_invoice_date, v_user);

    UPDATE products SET stock_qty = stock_qty - v_qty WHERE id = v_product;
  END LOOP;

  -- Payment handling
  IF p_pay_now THEN
    UPDATE sales_invoices SET amount_paid = net_amount, payment_status = 'paid' WHERE id = v_inv_id;
  ELSE
    -- credit invoice: nothing paid now
    NULL;
  END IF;

  UPDATE sales_invoices SET status = 'posted' WHERE id = v_inv_id;
  RETURN v_inv_id;
END;
$$;

-- ============================================================
-- Customer payment (FR-SAL-05, FR-CRM-05): rejects overpayment
-- p_allocations: json array of { invoice_id, amount }
-- ============================================================
CREATE OR REPLACE FUNCTION public.create_customer_payment(
  p_customer_id uuid,
  p_payment_date date,
  p_amount numeric,
  p_method text,
  p_reference text,
  p_notes text,
  p_allocations json
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_pay_id uuid;
  v_alloc json;
  v_allocated numeric := 0;
  v_invoice_balance numeric;
  v_inv_customer uuid;
  v_total_alloc numeric := 0;
BEGIN
  PERFORM fn_assert_role(ARRAY['admin','manager','cashier']);
  IF v_user IS NULL THEN RAISE EXCEPTION 'ACCESS DENIED: must be signed in'; END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  -- sum allocations
  FOR v_alloc IN SELECT * FROM json_array_elements(p_allocations) LOOP
    v_total_alloc := v_total_alloc + (v_alloc->>'amount')::numeric;
  END LOOP;

  IF v_total_alloc > p_amount THEN
    RAISE EXCEPTION 'Allocated amounts exceed the payment amount';
  END IF;

  -- Validate each allocation: invoice must belong to customer, no overpay
  FOR v_alloc IN SELECT * FROM json_array_elements(p_allocations) LOOP
    SELECT customer_id, net_amount - amount_paid INTO v_inv_customer, v_invoice_balance
    FROM sales_invoices WHERE id = (v_alloc->>'invoice_id')::uuid AND status = 'posted';

    IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found or not posted'; END IF;
    IF v_inv_customer <> p_customer_id THEN
      RAISE EXCEPTION 'Invoice does not belong to this customer';
    END IF;
    IF (v_alloc->>'amount')::numeric > v_invoice_balance THEN
      RAISE EXCEPTION 'Overpayment rejected: allocation exceeds invoice balance (FR-SAL-05)';
    END IF;
  END LOOP;

  INSERT INTO customer_payments (payment_number, customer_id, payment_date, amount,
      payment_method, reference, notes, created_by)
  VALUES (next_doc_number('customer_payment'), p_customer_id, p_payment_date, p_amount,
      p_method, p_reference, p_notes, v_user)
  RETURNING id INTO v_pay_id;

  FOR v_alloc IN SELECT * FROM json_array_elements(p_allocations) LOOP
    INSERT INTO customer_payment_allocations (payment_id, invoice_id, amount)
    VALUES (v_pay_id, (v_alloc->>'invoice_id')::uuid, (v_alloc->>'amount')::numeric);

    UPDATE sales_invoices
    SET amount_paid = amount_paid + (v_alloc->>'amount')::numeric,
        payment_status = CASE
          WHEN amount_paid + (v_alloc->>'amount')::numeric >= net_amount THEN 'paid'
          ELSE 'partial' END
    WHERE id = (v_alloc->>'invoice_id')::uuid;
  END LOOP;

  RETURN v_pay_id;
END;
$$;

-- ============================================================
-- Purchase order (FR-PUR-01): manager+
-- ============================================================
CREATE OR REPLACE FUNCTION public.create_purchase_order(
  p_supplier_id uuid,
  p_order_date date,
  p_expected_date date,
  p_notes text,
  p_lines json
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_order_id uuid;
  v_line json;
  v_n int := 1;
BEGIN
  PERFORM fn_assert_role(ARRAY['admin','manager']);
  IF v_user IS NULL THEN RAISE EXCEPTION 'ACCESS DENIED: must be signed in'; END IF;

  INSERT INTO purchase_orders (order_number, supplier_id, order_date, expected_date, notes, created_by)
  VALUES (next_doc_number('purchase_order'), p_supplier_id, p_order_date, p_expected_date, p_notes, v_user)
  RETURNING id INTO v_order_id;

  FOR v_line IN SELECT * FROM json_array_elements(p_lines) LOOP
    INSERT INTO purchase_order_lines (order_id, product_id, quantity, unit_cost, line_number)
    VALUES (v_order_id, (v_line->>'product_id')::uuid, (v_line->>'quantity')::numeric,
        (v_line->>'unit_cost')::numeric, v_n);
    v_n := v_n + 1;
  END LOOP;

  RETURN v_order_id;
END;
$$;

-- ============================================================
-- Receive goods (FR-PUR-03, FR-PUR-04, FR-PUR-07): partial receipts,
-- weighted-average cost update, atomic with stock-in movements
-- p_receipts: json array of { line_id, quantity }
-- ============================================================
CREATE OR REPLACE FUNCTION public.receive_purchase_order(
  p_order_id uuid,
  p_receipt_date date,
  p_receipts json
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_receipt json;
  v_line record;
  v_qty numeric;
  v_open numeric;
  v_new_wac numeric;
  v_old_qty numeric;
  v_old_cost numeric;
  v_line_cost numeric;
BEGIN
  PERFORM fn_assert_role(ARRAY['admin','manager']);
  IF v_user IS NULL THEN RAISE EXCEPTION 'ACCESS DENIED: must be signed in'; END IF;

  FOR v_receipt IN SELECT * FROM json_array_elements(p_receipts) LOOP
    SELECT * INTO v_line FROM purchase_order_lines
    WHERE id = (v_receipt->>'line_id')::uuid AND order_id = p_order_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Order line not found'; END IF;

    v_qty := (v_receipt->>'quantity')::numeric;
    v_open := v_line.quantity - v_line.received_qty;

    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Received quantity must be greater than zero';
    END IF;
    IF v_qty > v_open THEN
      RAISE EXCEPTION 'Cannot receive more than the open ordered quantity (FR-PUR-03). Open: %, requested: %', v_open, v_qty;
    END IF;

    -- Weighted-average cost update (FR-PUR-07)
    SELECT stock_qty, current_cost INTO v_old_qty, v_old_cost FROM products WHERE id = v_line.product_id;
    v_new_wac := ((v_old_qty * v_old_cost) + (v_qty * v_line.unit_cost)) / (v_old_qty + v_qty);

    UPDATE products
    SET stock_qty = stock_qty + v_qty,
        current_cost = ROUND(v_new_wac, 2)
    WHERE id = v_line.product_id;

    UPDATE purchase_order_lines
    SET received_qty = received_qty + v_qty
    WHERE id = v_line.id;

    INSERT INTO stock_movements (product_id, movement_type, quantity, unit_cost,
        reason, source_doc_type, source_doc_id, movement_date, created_by)
    VALUES (v_line.product_id, 'stock_in', v_qty, v_line.unit_cost,
        'Goods receipt against purchase order', 'purchase_order', p_order_id, p_receipt_date, v_user);
  END LOOP;

  -- Update order status
  UPDATE purchase_orders po SET status = CASE
    WHEN NOT EXISTS (SELECT 1 FROM purchase_order_lines l WHERE l.order_id = po.id AND l.received_qty < l.quantity) THEN 'completed'
    WHEN EXISTS (SELECT 1 FROM purchase_order_lines l WHERE l.order_id = po.id AND l.received_qty > 0) THEN 'partially_received'
    ELSE 'open' END
  WHERE id = p_order_id;
END;
$$;

-- ============================================================
-- Post purchase invoice (FR-PUR-02): manager+
-- ============================================================
CREATE OR REPLACE FUNCTION public.post_purchase_invoice(
  p_supplier_id uuid,
  p_supplier_invoice_number text,
  p_invoice_date date,
  p_due_date date,
  p_tax_total numeric,
  p_lines json
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_inv_id uuid;
  v_line json;
  v_subtotal numeric := 0;
  v_n int := 1;
BEGIN
  PERFORM fn_assert_role(ARRAY['admin','manager']);
  IF v_user IS NULL THEN RAISE EXCEPTION 'ACCESS DENIED: must be signed in'; END IF;

  IF COALESCE(trim(p_supplier_invoice_number), '') = '' THEN
    RAISE EXCEPTION 'Supplier invoice number is required (FR-PUR-02)';
  END IF;

  INSERT INTO purchase_invoices (invoice_number, supplier_invoice_number, supplier_id,
      invoice_date, due_date, tax_total, created_by_dummy_col)
  VALUES (next_doc_number('purchase_invoice'), p_supplier_invoice_number, p_supplier_id,
      p_invoice_date, p_due_date, p_tax_total, NULL)
  RETURNING id INTO v_inv_id;

  FOR v_line IN SELECT * FROM json_array_elements(p_lines) LOOP
    INSERT INTO purchase_invoice_lines (invoice_id, product_id, quantity, unit_cost, line_total, line_number)
    VALUES (v_inv_id, (v_line->>'product_id')::uuid, (v_line->>'quantity')::numeric,
        (v_line->>'unit_cost')::numeric,
        (v_line->>'quantity')::numeric * (v_line->>'unit_cost')::numeric, v_n);
    v_subtotal := v_subtotal + (v_line->>'quantity')::numeric * (v_line->>'unit_cost')::numeric;
    v_n := v_n + 1;
  END LOOP;

  UPDATE purchase_invoices
  SET subtotal = v_subtotal, net_amount = v_subtotal + p_tax_total
  WHERE id = v_inv_id;

  RETURN v_inv_id;
END;
$$;

-- ============================================================
-- Supplier payment (FR-PUR-05)
-- ============================================================
CREATE OR REPLACE FUNCTION public.create_supplier_payment(
  p_supplier_id uuid,
  p_payment_date date,
  p_amount numeric,
  p_method text,
  p_reference text,
  p_notes text,
  p_allocations json
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_pay_id uuid;
  v_alloc json;
  v_total_alloc numeric := 0;
  v_balance numeric;
  v_inv_supplier uuid;
BEGIN
  PERFORM fn_assert_role(ARRAY['admin','manager']);
  IF v_user IS NULL THEN RAISE EXCEPTION 'ACCESS DENIED: must be signed in'; END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  FOR v_alloc IN SELECT * FROM json_array_elements(p_allocations) LOOP
    v_total_alloc := v_total_alloc + (v_alloc->>'amount')::numeric;
  END LOOP;

  IF v_total_alloc > p_amount THEN
    RAISE EXCEPTION 'Allocated amounts exceed the payment amount';
  END IF;

  FOR v_alloc IN SELECT * FROM json_array_elements(p_allocations) LOOP
    SELECT supplier_id, net_amount - amount_paid INTO v_inv_supplier, v_balance
    FROM purchase_invoices WHERE id = (v_alloc->>'invoice_id')::uuid AND status = 'posted';
    IF NOT FOUND THEN RAISE EXCEPTION 'Supplier invoice not found or not posted'; END IF;
    IF v_inv_supplier <> p_supplier_id THEN
      RAISE EXCEPTION 'Invoice does not belong to this supplier';
    END IF;
    IF (v_alloc->>'amount')::numeric > v_balance THEN
      RAISE EXCEPTION 'Overpayment rejected: allocation exceeds invoice balance (FR-PUR-05)';
    END IF;
  END LOOP;

  INSERT INTO supplier_payments (payment_number, supplier_id, payment_date, amount,
      payment_method, reference, notes, created_by)
  VALUES (next_doc_number('supplier_payment'), p_supplier_id, p_payment_date, p_amount,
      p_method, p_reference, p_notes, v_user)
  RETURNING id INTO v_pay_id;

  FOR v_alloc IN SELECT * FROM json_array_elements(p_allocations) LOOP
    INSERT INTO supplier_payment_allocations (payment_id, invoice_id, amount)
    VALUES (v_pay_id, (v_alloc->>'invoice_id')::uuid, (v_alloc->>'amount')::numeric);

    UPDATE purchase_invoices
    SET amount_paid = amount_paid + (v_alloc->>'amount')::numeric
    WHERE id = (v_alloc->>'invoice_id')::uuid;
  END LOOP;

  RETURN v_pay_id;
END;
$$;

-- ============================================================
-- Operating expense (FR-FIN-02): manager+
-- ============================================================
CREATE OR REPLACE FUNCTION public.record_expense(
  p_expense_date date,
  p_category_id uuid,
  p_amount numeric,
  p_description text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_id uuid;
BEGIN
  PERFORM fn_assert_role(ARRAY['admin','manager']);
  IF v_user IS NULL THEN RAISE EXCEPTION 'ACCESS DENIED: must be signed in'; END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Expense amount must be greater than zero';
  END IF;

  INSERT INTO expenses (expense_date, category_id, amount, description, created_by)
  VALUES (p_expense_date, p_category_id, p_amount, p_description, v_user)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- ============================================================
-- Stock adjustment (FR-INV-06): manager+, reasoned movement
-- ============================================================
CREATE OR REPLACE FUNCTION public.adjust_stock(
  p_product_id uuid,
  p_new_qty numeric,
  p_reason text,
  p_movement_date date
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_old numeric;
  v_diff numeric;
BEGIN
  PERFORM fn_assert_role(ARRAY['admin','manager']);
  IF v_user IS NULL THEN RAISE EXCEPTION 'ACCESS DENIED: must be signed in'; END IF;

  SELECT stock_qty INTO v_old FROM products WHERE id = p_product_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;

  v_diff := p_new_qty - v_old;
  IF v_diff = 0 THEN RAISE EXCEPTION 'No adjustment needed'; END IF;

  UPDATE products SET stock_qty = p_new_qty WHERE id = p_product_id;

  INSERT INTO stock_movements (product_id, movement_type, quantity, unit_cost, reason,
      source_doc_type, source_doc_id, movement_date, created_by)
  VALUES (p_product_id, 'adjustment', v_diff,
      (SELECT current_cost FROM products WHERE id = p_product_id),
      p_reason, 'adjustment', NULL, p_movement_date, v_user);
END;
$$;

-- ============================================================
-- Manual stock-in (FR-INV-05): manager+
-- ============================================================
CREATE OR REPLACE FUNCTION public.stock_in(
  p_product_id uuid,
  p_quantity numeric,
  p_unit_cost numeric,
  p_reason text,
  p_movement_date date
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  PERFORM fn_assert_role(ARRAY['admin','manager']);
  IF v_user IS NULL THEN RAISE EXCEPTION 'ACCESS DENIED: must be signed in'; END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero';
  END IF;
  IF p_unit_cost IS NULL OR p_unit_cost < 0 THEN
    RAISE EXCEPTION 'Unit cost must be zero or greater';
  END IF;

  UPDATE products
  SET stock_qty = stock_qty + p_quantity,
      current_cost = CASE WHEN stock_qty + p_quantity > 0
        THEN ROUND(((stock_qty * current_cost) + (p_quantity * p_unit_cost)) / (stock_qty + p_quantity), 2)
        ELSE current_cost END
  WHERE id = p_product_id;

  INSERT INTO stock_movements (product_id, movement_type, quantity, unit_cost, reason,
      source_doc_type, source_doc_id, movement_date, created_by)
  VALUES (p_product_id, 'stock_in', p_quantity, p_unit_cost, p_reason, 'manual', NULL, p_movement_date, v_user);
END;
$$;

-- ============================================================
-- Grants: authenticated can call, PUBLIC/anon cannot
-- ============================================================
REVOKE EXECUTE ON FUNCTION public.next_doc_number(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.fn_assert_role(text[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.post_sales_invoice FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_customer_payment FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_purchase_order FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.receive_purchase_order FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.post_purchase_invoice FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_supplier_payment FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.record_expense FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.adjust_stock FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.stock_in FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.next_doc_number(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_assert_role(text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.post_sales_invoice TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_customer_payment TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_purchase_order TO authenticated;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order TO authenticated;
GRANT EXECUTE ON FUNCTION public.post_purchase_invoice TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_supplier_payment TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_expense TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_stock TO authenticated;
GRANT EXECUTE ON FUNCTION public.stock_in TO authenticated;
