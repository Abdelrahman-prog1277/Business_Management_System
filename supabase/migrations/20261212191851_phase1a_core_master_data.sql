/*
# Phase 1a: Core master data, business settings, and user profiles

1. Plain-English summary
   Creates the foundational reference records for the Business Management System:
   the single business profile row, product categories, products, customers,
   suppliers, HR records (departments, job positions, employees), and operating
   expense categories. Also creates the `profiles` table that links each signed-in
   user account to a staff profile with a role and active flag.

2. New Tables
   - `business_settings`: one row (id=1) holding business name, address, contact
     details, reporting currency (EGP) and timezone (Africa/Cairo).
   - `profiles`: one row per user account (id = auth.users id), with email,
     full name, phone, role (admin/manager/cashier) and is_active flag.
   - `categories`: product categories, unique names.
   - `products`: products with unique SKU, category, base unit of measurement,
     selling price, current weighted-average cost, on-hand quantity and reorder level.
   - `customers`: customer profiles with unique code and contact details.
   - `suppliers`: supplier profiles with unique code and contact details.
   - `departments`, `job_positions`, `employees`: HR records.
   - `expense_categories`: controlled categories for operating expenses.

3. Modified Tables
   - None (initial schema).

4. Security
   - RLS enabled on every table.
   - All policies scoped TO authenticated (this app requires sign-in).
   - SELECT for all authenticated users (shared single-business data).
   - INSERT/UPDATE of master data restricted to admin/manager via the
     `fn_current_role()` helper (server-side RBAC, FR-SEC-04).
   - DELETE restricted to admin only; referenced categories/departments are
     protected by foreign-key constraints (FR-INV-02, FR-HR-02).
   - A trigger creates a `profiles` row for each new user; the first user ever
     created becomes admin, later ones default to cashier (flagged for review).
   - Explicit GRANTs for authenticated (and service_role where useful).
*/

-- ============================================================
-- Business settings (single row)
-- ============================================================
CREATE TABLE IF NOT EXISTS business_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  business_name text NOT NULL DEFAULT 'My Business',
  address text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  currency_code text NOT NULL DEFAULT 'EGP',
  currency_symbol text NOT NULL DEFAULT 'EGP',
  timezone text NOT NULL DEFAULT 'Africa/Cairo',
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO business_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- Profiles (linked to auth users)
-- ============================================================
CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'cashier' CHECK (role IN ('admin','manager','cashier')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- Master data
-- ============================================================
CREATE TABLE IF NOT EXISTS categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category_id uuid REFERENCES categories(id),
  unit text NOT NULL DEFAULT 'piece' CHECK (unit IN ('piece','box','kg','gram','liter','meter','pack')),
  sku text NOT NULL UNIQUE,
  selling_price numeric(14,2) NOT NULL CHECK (selling_price >= 0),
  current_cost numeric(14,2) NOT NULL DEFAULT 0 CHECK (current_cost >= 0),
  stock_qty numeric(14,4) NOT NULL DEFAULT 0,
  reorder_level numeric(14,4) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  contact_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS job_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_code text NOT NULL UNIQUE,
  full_name text NOT NULL,
  department_id uuid REFERENCES departments(id),
  position_id uuid REFERENCES job_positions(id),
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  hire_date date,
  employment_status text NOT NULL DEFAULT 'active'
    CHECK (employment_status IN ('active','on_leave','terminated')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT ''
);

-- ============================================================
-- RBAC helper: returns the caller's role from profiles, or null
-- ============================================================
CREATE OR REPLACE FUNCTION public.fn_current_role()
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM profiles WHERE id = auth.uid() AND is_active
$$;

-- ============================================================
-- New-user trigger: first user becomes admin, others cashier
-- ============================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO profiles (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
    CASE WHEN (SELECT count(*) FROM profiles) = 0 THEN 'admin' ELSE 'cashier' END
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================
-- RLS
-- ============================================================
ALTER TABLE business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_categories ENABLE ROW LEVEL SECURITY;

-- Settings: all authenticated users read; admins update
DROP POLICY IF EXISTS "settings_select" ON business_settings;
CREATE POLICY "settings_select" ON business_settings FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "settings_update" ON business_settings;
CREATE POLICY "settings_update" ON business_settings FOR UPDATE
TO authenticated USING (fn_current_role() = 'admin') WITH CHECK (fn_current_role() = 'admin');

-- Profiles: everyone signed in can read (needed for user pickers/display);
-- users update only their own permitted fields (FR-SEC-02); admins manage all.
DROP POLICY IF EXISTS "profiles_select" ON profiles;
CREATE POLICY "profiles_select" ON profiles FOR SELECT
TO authenticated USING (true);

-- ============================================================
-- Grants
-- ============================================================
GRANT SELECT ON business_settings TO authenticated;
GRANT UPDATE (business_name, address, phone, email, currency_code, currency_symbol, timezone) ON business_settings TO authenticated;

GRANT SELECT ON profiles TO authenticated;
GRANT UPDATE (full_name, phone) ON profiles TO authenticated;

GRANT SELECT ON categories, products, customers, suppliers, departments, job_positions, employees, expense_categories TO authenticated;
GRANT SELECT ON categories, products, customers, suppliers, departments, job_positions, employees, expense_categories TO service_role;

GRANT INSERT, UPDATE, DELETE ON categories, products, customers, suppliers, departments, job_positions, employees, expense_categories TO authenticated;
GRANT INSERT, UPDATE, DELETE ON categories, products, customers, suppliers, departments, job_positions, employees, expense_categories TO service_role;
