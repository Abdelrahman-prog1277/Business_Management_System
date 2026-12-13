export type Role = 'admin' | 'manager' | 'cashier';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  role: Role;
  is_active: boolean;
  created_at: string;
}

export interface BusinessSettings {
  id: number;
  business_name: string;
  address: string;
  phone: string;
  email: string;
  currency_code: string;
  currency_symbol: string;
  timezone: string;
}

export interface Category {
  id: string;
  name: string;
  description: string;
}

export type ProductUnit = 'piece' | 'box' | 'kg' | 'gram' | 'liter' | 'meter' | 'pack';

export interface Product {
  id: string;
  name: string;
  category_id: string | null;
  unit: ProductUnit;
  sku: string;
  selling_price: number;
  current_cost: number;
  stock_qty: number;
  reorder_level: number;
  is_active: boolean;
}

export interface Customer {
  id: string;
  code: string;
  name: string;
  phone: string;
  email: string;
  notes: string;
  is_active: boolean;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  contact_name: string;
  phone: string;
  email: string;
  is_active: boolean;
}

export interface Department {
  id: string;
  name: string;
  description: string;
}

export interface JobPosition {
  id: string;
  title: string;
  description: string;
}

export interface Employee {
  id: string;
  employee_code: string;
  full_name: string;
  department_id: string | null;
  position_id: string | null;
  phone: string;
  email: string;
  hire_date: string | null;
  employment_status: 'active' | 'on_leave' | 'terminated';
}

export interface ExpenseCategory {
  id: string;
  name: string;
  description: string;
}

export interface StockMovement {
  id: string;
  product_id: string;
  movement_type: 'stock_in' | 'stock_out' | 'adjustment';
  quantity: number;
  unit_cost: number;
  reason: string;
  source_doc_type: string | null;
  source_doc_id: string | null;
  movement_date: string;
  created_by: string | null;
  created_at: string;
}

export interface SalesInvoice {
  id: string;
  invoice_number: string;
  customer_id: string | null;
  invoice_date: string;
  due_date: string | null;
  subtotal: number;
  discount_total: number;
  tax_total: number;
  net_amount: number;
  amount_paid: number;
  status: 'draft' | 'posted' | 'void';
  payment_status: 'unpaid' | 'partial' | 'paid';
  notes: string;
  created_by: string | null;
  created_at: string;
}

export interface SalesInvoiceLine {
  id: string;
  invoice_id: string;
  product_id: string;
  quantity: number;
  unit_price: number;
  discount_amount: number;
  line_total: number;
  frozen_unit_cost: number;
  line_number: number;
}

export interface CustomerPayment {
  id: string;
  payment_number: string;
  customer_id: string;
  payment_date: string;
  amount: number;
  payment_method: 'cash' | 'bank_transfer' | 'card' | 'cheque';
  reference: string;
  notes: string;
  created_by: string | null;
  created_at: string;
}

export interface PurchaseOrder {
  id: string;
  order_number: string;
  supplier_id: string;
  order_date: string;
  expected_date: string | null;
  status: 'open' | 'partially_received' | 'completed' | 'cancelled';
  notes: string;
  created_by: string | null;
  created_at: string;
}

export interface PurchaseOrderLine {
  id: string;
  order_id: string;
  product_id: string;
  quantity: number;
  received_qty: number;
  unit_cost: number;
  line_number: number;
}

export interface PurchaseInvoice {
  id: string;
  invoice_number: string;
  supplier_invoice_number: string;
  supplier_id: string;
  invoice_date: string;
  due_date: string | null;
  subtotal: number;
  tax_total: number;
  net_amount: number;
  amount_paid: number;
  status: 'posted' | 'void';
}

export interface SupplierPayment {
  id: string;
  payment_number: string;
  supplier_id: string;
  payment_date: string;
  amount: number;
  payment_method: 'cash' | 'bank_transfer' | 'card' | 'cheque';
  reference: string;
  notes: string;
  created_by: string | null;
  created_at: string;
}

export interface Expense {
  id: string;
  expense_date: string;
  category_id: string | null;
  amount: number;
  description: string;
  created_by: string | null;
  created_at: string;
}
