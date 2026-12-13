# Project memory

## Product intent & audience

- Business Management System (BMS): ERP-style product with 11 modules, 66 functional requirements (FR-*), 18 business rules, 10 non-functional requirements. Fixed scope — no modules added/merged/renamed; original proposal is the authoritative functional reference.
- Modules: Dashboard, Inventory, Sales, Purchases, Customers (CRM), Suppliers, Accounting & Finance, HR, Reports & Analytics, Users & Security, System Settings.
- Audience: internal business staff; admins manage users/roles; everyday users handle sales, purchases, payments.
- Core domain invariants: derived balances never editable; frozen cost per sale for COGS; atomic stock movement + invoice posting; weighted-average cost on receipts; no overpayments; deactivate (not delete) referenced master records; reporting currency EGP; timezone Africa/Cairo.

## Brand personality & voice

- Production-grade, trustworthy business software; precise, data-oriented tone.
- Validation messages state business rules (overpayment rejection, discount caps, stock exceedance warnings).

## Visual design & UX direction

- Vite + React, JSX, Tailwind CSS, lucide-react icons; `@/` path alias.
- Sidebar navigation covering all 11 modules; top bar with signed-in user.
- List/detail screens per entity (profiles with history tabs); shared DateRangeFilter for dashboard/reports; live stock display with per-line warnings; status filters (paid/unpaid/partial).
- User management screen (admins only): account creation with role, controlled password reset, deactivate. Self-service limited to name/phone.

## Decisions, constraints & rationale

- Stack: Vite + React frontend, Supabase backend (23 tables, RLS, atomic Postgres posting functions, admin edge function for account creation).
- All six build phases delivered: auth/layout/settings/DB, master data, purchasing + stock engine, sales + payments, accounting/dashboard/reports, users/security. Typecheck and production build pass; remaining security advisories accepted by design.
- Implemented and verified: atomic posting engine (frozen costs, weighted-average cost, overpayment rejection), concurrency-safe document numbering (INV-000001, PO-000001, …), business settings (EGP, Africa/Cairo), partial goods receiving, duplicate invoice-number rejection, payments with multi-invoice allocation, deletion protection on masters with derived balances, per-line discounts (capped at line subtotal), cash vs. credit sales, shared analytics module so dashboard/accounting/reports reconcile, expenses with controlled categories, COGS from frozen per-sale costs, admin-only user management via server-side function verifying active administrator, deactivation signs user out everywhere.
- Auth: salted/hashed passwords, RBAC enforced server-side via RLS policies and inside posting functions. Keep credentials only in secure storage — never in this memory or code.
- Maintain FR ID → implementation status mapping; never mark complete unless implemented and tested.

## Open questions & assumptions

- Whether to seed demo data or start empty — awaiting answer.
- Assumed acceptable: first-account-becomes-Administrator rule (flagged for review); subsequent accounts default to Cashier.
- Flag unclear requirements for review rather than inventing business rules; avoid irreversible assumptions.
- Prioritized fix list (pending approval): returns/credits feature set, currency-read runtime fix, grant tightening, completion of remaining audit sections.