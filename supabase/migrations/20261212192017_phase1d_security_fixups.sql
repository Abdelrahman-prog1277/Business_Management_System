/*
# Phase 1d: Security fixups — master data policies + revoke anon grants

1. Plain-English summary
   - Adds the missing access policies for master data tables (categories,
     products, customers, suppliers, departments, job_positions, employees,
     expense_categories, profiles admin management). Without these, signed-in
     users would see no rows at all.
   - Read access (SELECT) for every signed-in user.
   - Create/edit/delete of master data only for admin or manager roles,
     checked server-side via fn_current_role() (FR-SEC-04).
   - Cashiers cannot edit products, customers, suppliers, or HR records.
   - Profiles: admins may change role/active status of any user (FR-SEC-03);
     users may update only their own name/phone (FR-SEC-02).
   - Revokes all privileges from the anonymous role on every BMS table:
     this system requires sign-in, so anonymous visitors get nothing.

2. Modified Tables / Security
   - Policies added: categories, products, customers, suppliers, departments,
     job_positions, employees, expense_categories, profiles.
   - GRANT/REVOKE adjusted to match.
*/

-- ============================================================
-- Master data: read for all authenticated; write for admin/manager
-- ============================================================
DROP POLICY IF EXISTS "md_select" ON categories;
DROP POLICY IF EXISTS "md_write" ON categories;
CREATE POLICY "md_select" ON categories FOR SELECT TO authenticated USING (true);
CREATE POLICY "md_write" ON categories FOR INSERT TO authenticated
WITH CHECK (fn_current_role() IN ('admin','manager'));
CREATE POLICY "md_update" ON categories FOR UPDATE TO authenticated
USING (fn_current_role() IN ('admin','manager')) WITH CHECK (fn_current_role() IN ('admin','manager'));
CREATE POLICY "md_delete" ON categories FOR DELETE TO authenticated
USING (fn_current_role() = 'admin');

DROP POLICY IF EXISTS "md_select" ON products;
CREATE POLICY "md_select" ON products FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "md_insert" ON products;
CREATE POLICY "md_insert" ON products FOR INSERT TO authenticated
WITH CHECK (fn_current_role() IN ('admin','manager'));
DROP POLICY IF EXISTS "md_update" ON products;
CREATE POLICY "md_update" ON products FOR UPDATE TO authenticated
USING (fn_current_role() IN ('admin','manager')) WITH CHECK (fn_current_role() IN ('admin','manager'));
DROP POLICY IF EXISTS "md_delete" ON products;
CREATE POLICY "md_delete" ON products FOR DELETE TO authenticated
USING (fn_current_role() = 'admin');

DROP POLICY IF EXISTS "md_select" ON customers;
CREATE POLICY "md_select" ON customers FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "md_insert" ON customers;
CREATE POLICY "md_insert" ON customers FOR INSERT TO authenticated
WITH CHECK (fn_current_role() IN ('admin','manager'));
DROP POLICY IF EXISTS "md_update" ON customers;
CREATE POLICY "md_update" ON customers FOR UPDATE TO authenticated
USING (fn_current_role() IN ('admin','manager')) WITH CHECK (fn_current_role() IN ('admin','manager'));
DROP POLICY IF EXISTS "md_delete" ON customers;
CREATE POLICY "md_delete" ON customers FOR DELETE TO authenticated
USING (fn_current_role() = 'admin');

DROP POLICY IF EXISTS "md_select" ON suppliers;
CREATE POLICY "md_select" ON suppliers FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "md_insert" ON suppliers;
CREATE POLICY "md_insert" ON suppliers FOR INSERT TO authenticated
WITH CHECK (fn_current_role() IN ('admin','manager'));
DROP POLICY IF EXISTS "md_update" ON suppliers;
CREATE POLICY "md_update" ON suppliers FOR UPDATE TO authenticated
USING (fn_current_role() IN ('admin','manager')) WITH CHECK (fn_current_role() IN ('admin','manager'));
DROP POLICY IF EXISTS "md_delete" ON suppliers;
CREATE POLICY "md_delete" ON suppliers FOR DELETE TO authenticated
USING (fn_current_role() = 'admin');

DROP POLICY IF EXISTS "md_select" ON departments;
CREATE POLICY "md_select" ON departments FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "md_write" ON departments;
CREATE POLICY "md_write" ON departments FOR INSERT TO authenticated
WITH CHECK (fn_current_role() IN ('admin','manager'));
CREATE POLICY "md_update_dept" ON departments FOR UPDATE TO authenticated
USING (fn_current_role() IN ('admin','manager')) WITH CHECK (fn_current_role() IN ('admin','manager'));
CREATE POLICY "md_delete_dept" ON departments FOR DELETE TO authenticated
USING (fn_current_role() = 'admin');

DROP POLICY IF EXISTS "md_select" ON job_positions;
CREATE POLICY "md_select" ON job_positions FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "md_write" ON job_positions;
CREATE POLICY "md_write" ON job_positions FOR INSERT TO authenticated
WITH CHECK (fn_current_role() IN ('admin','manager'));
CREATE POLICY "md_update_jp" ON job_positions FOR UPDATE TO authenticated
USING (fn_current_role() IN ('admin','manager')) WITH CHECK (fn_current_role() IN ('admin','manager'));
CREATE POLICY "md_delete_jp" ON job_positions FOR DELETE TO authenticated
USING (fn_current_role() = 'admin');

DROP POLICY IF EXISTS "md_select" ON employees;
CREATE POLICY "md_select" ON employees FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "md_insert" ON employees;
CREATE POLICY "md_insert" ON employees FOR INSERT TO authenticated
WITH CHECK (fn_current_role() IN ('admin','manager'));
DROP POLICY IF EXISTS "md_update" ON employees;
CREATE POLICY "md_update" ON employees FOR UPDATE TO authenticated
USING (fn_current_role() IN ('admin','manager')) WITH CHECK (fn_current_role() IN ('admin','manager'));
DROP POLICY IF EXISTS "md_delete" ON employees;
CREATE POLICY "md_delete" ON employees FOR DELETE TO authenticated
USING (fn_current_role() = 'admin');

DROP POLICY IF EXISTS "md_select" ON expense_categories;
CREATE POLICY "md_select" ON expense_categories FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "md_write" ON expense_categories;
CREATE POLICY "md_write" ON expense_categories FOR INSERT TO authenticated
WITH CHECK (fn_current_role() IN ('admin','manager'));
CREATE POLICY "md_update_ec" ON expense_categories FOR UPDATE TO authenticated
USING (fn_current_role() IN ('admin','manager')) WITH CHECK (fn_current_role() IN ('admin','manager'));
CREATE POLICY "md_delete_ec" ON expense_categories FOR DELETE TO authenticated
USING (fn_current_role() = 'admin');

-- ============================================================
-- Profiles: self-update (own row, name/phone only) + admin full management
-- ============================================================
DROP POLICY IF EXISTS "profiles_self_update" ON profiles;
CREATE POLICY "profiles_self_update" ON profiles FOR UPDATE
TO authenticated
USING (auth.uid() = id AND fn_current_role() IS NOT NULL)
WITH CHECK (auth.uid() = id AND role = (SELECT role FROM profiles p WHERE p.id = auth.uid()) AND is_active = (SELECT is_active FROM profiles p WHERE p.id = auth.uid()));

DROP POLICY IF EXISTS "profiles_admin_update" ON profiles;
CREATE POLICY "profiles_admin_update" ON profiles FOR UPDATE
TO authenticated
USING (fn_current_role() = 'admin')
WITH CHECK (fn_current_role() = 'admin');

-- ============================================================
-- Grants: correct column-level write grants
-- ============================================================
REVOKE ALL ON business_settings, profiles, categories, products, customers,
  suppliers, departments, job_positions, employees, expense_categories,
  stock_movements, sales_invoices, sales_invoice_lines, customer_payments,
  customer_payment_allocations, purchase_orders, purchase_order_lines,
  purchase_invoices, purchase_invoice_lines, supplier_payments,
  supplier_payment_allocations, expenses, doc_sequences FROM anon;

-- profiles: self name/phone; admin everything relevant
GRANT UPDATE (full_name, phone) ON profiles TO authenticated;
GRANT UPDATE (full_name, phone, role, is_active) ON profiles TO authenticated;

-- expenses: staff insert via function only; direct insert not granted
-- stock_movements: written only through functions; direct insert not granted
REVOKE INSERT ON stock_movements FROM authenticated;

-- master data writes (policies already restrict to admin/manager)
GRANT INSERT, UPDATE, DELETE ON categories, products, customers, suppliers,
  departments, job_positions, employees, expense_categories TO authenticated;

-- service_role full access for any server-side tooling
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_current_role() FROM anon;
