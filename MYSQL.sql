-- ================================================================
-- DARYEEL ERP PostgreSQL Schema
-- This file is named MYSQL.sql for project compatibility, but the
-- backend uses PostgreSQL. The definitions below are merged with the
-- current live PostgreSQL tables listed by the user.
-- ================================================================

BEGIN;

-- ================================================================
-- Organization, Users, Permissions, and Audit
-- ================================================================

CREATE TABLE IF NOT EXISTS locations (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL DEFAULT 'store',
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  address TEXT
);

CREATE TABLE IF NOT EXISTS departments (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL DEFAULT 'selling',
  location_id INTEGER REFERENCES locations(id),
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS department_locations (
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  is_primary BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (department_id, location_id)
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff',
  is_active BOOLEAN DEFAULT TRUE,
  last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  department_id INTEGER REFERENCES departments(id)
);

CREATE TABLE IF NOT EXISTS user_permissions (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module TEXT NOT NULL,
  can_access BOOLEAN NOT NULL,
  PRIMARY KEY (user_id, module)
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role TEXT NOT NULL,
  module TEXT NOT NULL,
  can_access BOOLEAN NOT NULL,
  PRIMARY KEY (role, module)
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS department_serial_settings (
  id SERIAL PRIMARY KEY,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'auto',
  prefix TEXT NOT NULL,
  next_number INTEGER NOT NULL DEFAULT 1,
  padding INTEGER NOT NULL DEFAULT 4,
  include_year_month BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (department_id, document_type),
  CHECK (mode IN ('auto', 'book'))
);

CREATE TABLE IF NOT EXISTS activity_log (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT,
  full_name TEXT,
  action TEXT NOT NULL,
  module TEXT NOT NULL,
  reference TEXT,
  description TEXT,
  amount DECIMAL(15, 2),
  ip_address TEXT,
  department_id INTEGER REFERENCES departments(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id SERIAL PRIMARY KEY,
  table_name TEXT NOT NULL,
  record_id TEXT,
  operation TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  old_values JSONB,
  new_values JSONB,
  ip_address TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ================================================================
-- Inventory and Stock Control
-- ================================================================

CREATE TABLE IF NOT EXISTS inventory (
  id SERIAL PRIMARY KEY,
  serial_no TEXT,
  part_name TEXT NOT NULL,
  item_group TEXT,
  part_number TEXT,
  brand TEXT,
  unit TEXT DEFAULT 'pcs',
  quantity DECIMAL(15, 2) DEFAULT 0,
  cost_price DECIMAL(15, 2) DEFAULT 0,
  cost_two_price DECIMAL(15, 2) DEFAULT 0,
  selling_price DECIMAL(15, 2) DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_levels (
  part_id INTEGER NOT NULL REFERENCES inventory(id) ON DELETE CASCADE,
  location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  quantity DECIMAL(15, 2) DEFAULT 0,
  min_reorder_level DECIMAL(15, 2) DEFAULT 5,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (part_id, location_id)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id SERIAL PRIMARY KEY,
  part_id INTEGER NOT NULL REFERENCES inventory(id),
  location_id INTEGER REFERENCES locations(id),
  change_qty DECIMAL(15, 2) NOT NULL,
  reason TEXT NOT NULL,
  reference TEXT,
  performed_by TEXT,
  performed_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transfers (
  id SERIAL PRIMARY KEY,
  part_id INTEGER NOT NULL REFERENCES inventory(id),
  from_location_id INTEGER NOT NULL REFERENCES locations(id),
  to_location_id INTEGER NOT NULL REFERENCES locations(id),
  quantity DECIMAL(15, 2) NOT NULL,
  unit_cost DECIMAL(15, 2) NOT NULL DEFAULT 0,
  transfer_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  from_department_id INTEGER REFERENCES departments(id),
  to_department_id INTEGER REFERENCES departments(id),
  status TEXT NOT NULL DEFAULT 'in_transit',
  notes TEXT,
  created_by TEXT,
  confirmed_by TEXT,
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS internal_transfer_ledger (
  id SERIAL PRIMARY KEY,
  transfer_id INTEGER REFERENCES transfers(id) ON DELETE CASCADE,
  reference TEXT NOT NULL UNIQUE,
  from_department_id INTEGER REFERENCES departments(id),
  to_department_id INTEGER REFERENCES departments(id),
  part_id INTEGER REFERENCES inventory(id),
  quantity DECIMAL(15, 2) NOT NULL,
  unit_cost DECIMAL(15, 2) NOT NULL,
  amount DECIMAL(15, 2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_transit',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS inventory_change_messages (
  id SERIAL PRIMARY KEY,
  part_id INTEGER REFERENCES inventory(id) ON DELETE SET NULL,
  part_name TEXT,
  changed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  changed_by_username TEXT,
  changed_by_full_name TEXT,
  department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
  department_name TEXT,
  changes JSONB NOT NULL DEFAULT '[]'::jsonb,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ================================================================
-- Customers, Credit Sales, Returns, and Receipts
-- ================================================================

CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  credit_limit DECIMAL(15, 2) DEFAULT 1000,
  current_balance DECIMAL(15, 2) DEFAULT 0,
  department_id INTEGER REFERENCES departments(id),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS credit_invoices (
  id SERIAL PRIMARY KEY,
  serial_no TEXT NOT NULL UNIQUE,
  customer_id INTEGER REFERENCES customers(id),
  invoice_date DATE NOT NULL,
  due_date DATE NOT NULL,
  subtotal DECIMAL(15, 2) DEFAULT 0,
  discount_amount DECIMAL(15, 2) DEFAULT 0,
  tax_amount DECIMAL(15, 2) DEFAULT 0,
  total_amount DECIMAL(15, 2) NOT NULL,
  amount_paid DECIMAL(15, 2) DEFAULT 0,
  balance_due DECIMAL(15, 2) DEFAULT 0,
  returned_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  returned_cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  status TEXT DEFAULT 'current',
  notes TEXT,
  department_id INTEGER REFERENCES departments(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS credit_invoice_items (
  id SERIAL PRIMARY KEY,
  invoice_id INTEGER REFERENCES credit_invoices(id) ON DELETE CASCADE,
  part_id INTEGER REFERENCES inventory(id),
  part_name TEXT,
  quantity DECIMAL(15, 2) NOT NULL,
  returned_quantity DECIMAL(15, 2) NOT NULL DEFAULT 0,
  unit_price DECIMAL(15, 2) NOT NULL,
  cost_price DECIMAL(15, 2) DEFAULT 0,
  subtotal DECIMAL(15, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS credit_returns (
  id SERIAL PRIMARY KEY,
  return_no TEXT NOT NULL UNIQUE,
  invoice_id INTEGER NOT NULL REFERENCES credit_invoices(id),
  customer_id INTEGER REFERENCES customers(id),
  return_date DATE NOT NULL DEFAULT CURRENT_DATE,
  total_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  revenue_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  tax_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ar_reduction DECIMAL(15, 2) NOT NULL DEFAULT 0,
  refund_liability DECIMAL(15, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS credit_return_items (
  id SERIAL PRIMARY KEY,
  return_id INTEGER NOT NULL REFERENCES credit_returns(id) ON DELETE CASCADE,
  invoice_item_id INTEGER NOT NULL REFERENCES credit_invoice_items(id),
  part_id INTEGER REFERENCES inventory(id),
  part_name TEXT NOT NULL,
  quantity DECIMAL(15, 2) NOT NULL,
  unit_price DECIMAL(15, 2) NOT NULL,
  cost_price DECIMAL(15, 2) NOT NULL DEFAULT 0,
  subtotal DECIMAL(15, 2) NOT NULL,
  revenue_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  tax_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS credit_payments (
  id SERIAL PRIMARY KEY,
  invoice_id INTEGER REFERENCES credit_invoices(id),
  amount DECIMAL(15, 2) NOT NULL,
  payment_date DATE DEFAULT CURRENT_DATE,
  payment_method TEXT,
  reference TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Legacy/simple credit sale header retained because it exists in PostgreSQL.
-- The current application posts detailed AR documents to credit_invoices.
CREATE TABLE IF NOT EXISTS credit_sales (
  id SERIAL PRIMARY KEY,
  serial_no TEXT NOT NULL UNIQUE,
  customer_id INTEGER REFERENCES customers(id),
  sale_date TIMESTAMPTZ DEFAULT NOW(),
  due_date DATE,
  total_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  status TEXT DEFAULT 'current',
  department_id INTEGER REFERENCES departments(id)
);

CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER REFERENCES customers(id),
  amount DECIMAL(15, 2) NOT NULL,
  payment_date DATE DEFAULT CURRENT_DATE
);

CREATE TABLE IF NOT EXISTS payment_methods (
  id SERIAL PRIMARY KEY,
  method_key TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'cash',
  currency TEXT NOT NULL DEFAULT 'USD',
  account_name TEXT NOT NULL DEFAULT 'Cash on Hand',
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ================================================================
-- Cash Sales
-- ================================================================

CREATE TABLE IF NOT EXISTS cash_sales (
  id SERIAL PRIMARY KEY,
  serial_no TEXT NOT NULL UNIQUE,
  customer_name TEXT DEFAULT 'Cash Customer',
  cashier_name TEXT,
  subtotal DECIMAL(15, 2) DEFAULT 0,
  discount_amount DECIMAL(15, 2) DEFAULT 0,
  tax_amount DECIMAL(15, 2) DEFAULT 0,
  delivery_fee DECIMAL(15, 2) DEFAULT 0,
  total_amount DECIMAL(15, 2) DEFAULT 0,
  final_total DECIMAL(15, 2) DEFAULT 0,
  payment_method TEXT,
  payment_reference TEXT,
  cashier_approved_by INTEGER,
  cashier_approved_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'paid',
  draft_origin BOOLEAN NOT NULL DEFAULT false,
  returned_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  returned_cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  department_id INTEGER REFERENCES departments(id),
  sale_date TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cash_sale_items (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER REFERENCES cash_sales(id) ON DELETE CASCADE,
  part_id INTEGER REFERENCES inventory(id),
  quantity DECIMAL(15, 2) NOT NULL,
  unit_price DECIMAL(15, 2) NOT NULL,
  cost_price DECIMAL(15, 2) NOT NULL DEFAULT 0,
  returned_quantity DECIMAL(15, 2) NOT NULL DEFAULT 0,
  subtotal DECIMAL(15, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS cash_returns (
  id SERIAL PRIMARY KEY,
  return_no TEXT NOT NULL UNIQUE,
  sale_id INTEGER NOT NULL REFERENCES cash_sales(id),
  return_date DATE NOT NULL DEFAULT CURRENT_DATE,
  total_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  revenue_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  tax_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  refund_method TEXT DEFAULT 'cash',
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cash_return_items (
  id SERIAL PRIMARY KEY,
  return_id INTEGER NOT NULL REFERENCES cash_returns(id) ON DELETE CASCADE,
  sale_item_id INTEGER NOT NULL REFERENCES cash_sale_items(id),
  part_id INTEGER REFERENCES inventory(id),
  quantity DECIMAL(15, 2) NOT NULL,
  unit_price DECIMAL(15, 2) NOT NULL,
  cost_price DECIMAL(15, 2) NOT NULL DEFAULT 0,
  subtotal DECIMAL(15, 2) NOT NULL,
  revenue_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  tax_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0
);

-- ================================================================
-- Suppliers and Purchases
-- ================================================================

CREATE TABLE IF NOT EXISTS suppliers (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL UNIQUE,
  phone VARCHAR(80),
  email VARCHAR(255),
  address TEXT,
  contact_person VARCHAR(255),
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchases (
  id SERIAL PRIMARY KEY,
  purchase_number TEXT NOT NULL UNIQUE,
  supplier TEXT NOT NULL,
  location_id INTEGER REFERENCES locations(id),
  total_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  amount_paid DECIMAL(15, 2) NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'credit',
  payment_method TEXT,
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id SERIAL PRIMARY KEY,
  purchase_id INTEGER REFERENCES purchases(id) ON DELETE CASCADE,
  part_id INTEGER REFERENCES inventory(id),
  part_name TEXT NOT NULL,
  quantity DECIMAL(15, 2) NOT NULL,
  unit_cost DECIMAL(15, 2) NOT NULL,
  subtotal DECIMAL(15, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id SERIAL PRIMARY KEY,
  po_number TEXT NOT NULL UNIQUE,
  supplier TEXT NOT NULL,
  target_location_id INTEGER NOT NULL REFERENCES locations(id),
  status TEXT NOT NULL DEFAULT 'ordered',
  total_items DECIMAL(15, 2) NOT NULL DEFAULT 0,
  received_items DECIMAL(15, 2) NOT NULL DEFAULT 0,
  expected_date DATE,
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ================================================================
-- Accounting
-- ================================================================

CREATE TABLE IF NOT EXISTS chart_of_accounts (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  system_account BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id SERIAL PRIMARY KEY,
  entry_date DATE NOT NULL,
  reference TEXT NOT NULL,
  description TEXT NOT NULL,
  debit_account TEXT NOT NULL,
  credit_account TEXT NOT NULL,
  amount DECIMAL(15, 2) NOT NULL,
  entry_type TEXT NOT NULL,
  module TEXT NOT NULL DEFAULT 'credit',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS journal_lines (
  id SERIAL PRIMARY KEY,
  journal_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id INTEGER REFERENCES chart_of_accounts(id),
  debit DECIMAL(15, 2) DEFAULT 0,
  credit DECIMAL(15, 2) DEFAULT 0
);

-- ================================================================
-- Fixed Assets
-- ================================================================

CREATE TABLE IF NOT EXISTS assets (
  id SERIAL PRIMARY KEY,
  asset_name TEXT NOT NULL,
  serial_no TEXT,
  category TEXT DEFAULT 'Equipment',
  purchase_date DATE,
  purchase_price DECIMAL(15, 2) NOT NULL,
  current_value DECIMAL(15, 2),
  depreciation_rate DECIMAL(5, 2) DEFAULT 10,
  location TEXT,
  condition TEXT DEFAULT 'good',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ================================================================
-- Master Data: Units of Measurement, Stock Groups, Brands
-- ================================================================

CREATE TABLE IF NOT EXISTS units_of_measurement (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  abbreviation TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_groups (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS brands (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ================================================================
-- Schema reconciliation for existing PostgreSQL databases
-- ================================================================

ALTER TABLE locations
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS address TEXT;

ALTER TABLE departments
  ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'selling',
  ADD COLUMN IF NOT EXISTS location_id INTEGER REFERENCES locations(id),
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

CREATE TABLE IF NOT EXISTS department_locations (
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  is_primary BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (department_id, location_id)
);

CREATE INDEX IF NOT EXISTS idx_department_locations_location
ON department_locations(location_id);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id),
  ADD COLUMN IF NOT EXISTS last_login TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE activity_log
  ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id),
  ADD COLUMN IF NOT EXISTS ip_address TEXT,
  ADD COLUMN IF NOT EXISTS amount DECIMAL(15, 2),
  ADD COLUMN IF NOT EXISTS reference TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE app_settings
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE stock_levels
  ADD COLUMN IF NOT EXISTS min_reorder_level DECIMAL(15, 2) DEFAULT 5,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE stock_movements
  ADD COLUMN IF NOT EXISTS location_id INTEGER REFERENCES locations(id),
  ADD COLUMN IF NOT EXISTS performed_by TEXT,
  ADD COLUMN IF NOT EXISTS performed_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS reference TEXT;

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS credit_limit DECIMAL(15, 2) DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS current_balance DECIMAL(15, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id),
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_customers_department_id
ON customers(department_id);

UPDATE customers c
SET department_id = src.department_id
FROM (
  SELECT customer_id, MIN(department_id) AS department_id
  FROM credit_invoices
  WHERE department_id IS NOT NULL
  GROUP BY customer_id
) src
WHERE c.id = src.customer_id
  AND c.department_id IS NULL;

ALTER TABLE credit_invoices
  ADD COLUMN IF NOT EXISTS subtotal DECIMAL(15, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_amount DECIMAL(15, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(15, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS amount_paid DECIMAL(15, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS balance_due DECIMAL(15, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS returned_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS returned_cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id),
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE credit_invoice_items
  ADD COLUMN IF NOT EXISTS part_id INTEGER REFERENCES inventory(id),
  ADD COLUMN IF NOT EXISTS part_name TEXT,
  ADD COLUMN IF NOT EXISTS returned_quantity DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_price DECIMAL(15, 2) DEFAULT 0;

ALTER TABLE credit_payments
  ADD COLUMN IF NOT EXISTS payment_method TEXT,
  ADD COLUMN IF NOT EXISTS reference TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE credit_returns
  ADD COLUMN IF NOT EXISTS revenue_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ar_reduction DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS refund_liability DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS created_by TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE credit_return_items
  ADD COLUMN IF NOT EXISTS revenue_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS part_name TEXT;

ALTER TABLE payment_methods
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'cash',
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS account_name TEXT NOT NULL DEFAULT 'Cash on Hand',
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE cash_sales
  ADD COLUMN IF NOT EXISTS cashier_name TEXT,
  ADD COLUMN IF NOT EXISTS subtotal DECIMAL(15, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(15, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_amount DECIMAL(15, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_method TEXT,
  ADD COLUMN IF NOT EXISTS payment_reference TEXT,
  ADD COLUMN IF NOT EXISTS cashier_approved_by INTEGER,
  ADD COLUMN IF NOT EXISTS cashier_approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'paid',
  ADD COLUMN IF NOT EXISTS draft_origin BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS returned_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS returned_cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id);

UPDATE cash_sales
SET draft_origin = true
WHERE COALESCE(status, 'paid') IN ('draft', 'unpaid');

ALTER TABLE cash_sale_items
  ADD COLUMN IF NOT EXISTS cost_price DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS returned_quantity DECIMAL(15, 2) NOT NULL DEFAULT 0;

ALTER TABLE cash_returns
  ADD COLUMN IF NOT EXISTS revenue_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS refund_method TEXT DEFAULT 'cash',
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS created_by TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE cash_return_items
  ADD COLUMN IF NOT EXISTS revenue_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0;

ALTER TABLE suppliers
  ADD COLUMN IF NOT EXISTS phone VARCHAR(80),
  ADD COLUMN IF NOT EXISTS email VARCHAR(255),
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS contact_person VARCHAR(255),
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE purchases
  ADD COLUMN IF NOT EXISTS payment_method TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS created_by TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE purchase_orders
  ADD COLUMN IF NOT EXISTS created_by TEXT,
  ADD COLUMN IF NOT EXISTS received_items DECIMAL(15, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE transfers
  ADD COLUMN IF NOT EXISTS created_by TEXT,
  ADD COLUMN IF NOT EXISTS confirmed_by TEXT,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE journal_entries
  ADD COLUMN IF NOT EXISTS module TEXT NOT NULL DEFAULT 'credit',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE chart_of_accounts
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS system_account BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

DELETE FROM chart_of_accounts a
USING chart_of_accounts b
WHERE a.name = b.name
  AND a.id > b.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_chart_of_accounts_name_unique
ON chart_of_accounts (name);

ALTER TABLE assets
  ADD COLUMN IF NOT EXISTS serial_no TEXT,
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'Equipment',
  ADD COLUMN IF NOT EXISTS current_value DECIMAL(15, 2),
  ADD COLUMN IF NOT EXISTS depreciation_rate DECIMAL(5, 2) DEFAULT 10,
  ADD COLUMN IF NOT EXISTS location TEXT,
  ADD COLUMN IF NOT EXISTS condition TEXT DEFAULT 'good',
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

-- ================================================================
-- Constraints and indexes required by the backend
-- ================================================================

CREATE UNIQUE INDEX IF NOT EXISTS stock_levels_part_location_uidx
ON stock_levels(part_id, location_id);

CREATE INDEX IF NOT EXISTS idx_stock_movements_part_id
ON stock_movements(part_id);

CREATE INDEX IF NOT EXISTS idx_stock_movements_reference
ON stock_movements(reference);

CREATE INDEX IF NOT EXISTS idx_credit_invoices_customer_id
ON credit_invoices(customer_id);

CREATE INDEX IF NOT EXISTS idx_credit_invoice_items_invoice_id
ON credit_invoice_items(invoice_id);

CREATE INDEX IF NOT EXISTS idx_credit_returns_invoice_id
ON credit_returns(invoice_id);

CREATE INDEX IF NOT EXISTS idx_cash_returns_sale_id
ON cash_returns(sale_id);

CREATE INDEX IF NOT EXISTS idx_cash_sales_status
ON cash_sales(status);

CREATE INDEX IF NOT EXISTS idx_activity_log_department_id
ON activity_log(department_id);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'locations_type_check'
      AND conrelid = 'locations'::regclass
  ) THEN
    ALTER TABLE locations DROP CONSTRAINT locations_type_check;
  END IF;

  ALTER TABLE locations
  ADD CONSTRAINT locations_type_check
  CHECK (type IN ('store', 'selling', 'management', 'shop', 'warehouse'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'departments_type_check'
      AND conrelid = 'departments'::regclass
  ) THEN
    ALTER TABLE departments DROP CONSTRAINT departments_type_check;
  END IF;

  ALTER TABLE departments
  ADD CONSTRAINT departments_type_check
  CHECK (type IN ('selling', 'store', 'management'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'credit_invoices_status_check'
      AND conrelid = 'credit_invoices'::regclass
  ) THEN
    ALTER TABLE credit_invoices DROP CONSTRAINT credit_invoices_status_check;
  END IF;

  ALTER TABLE credit_invoices
  ADD CONSTRAINT credit_invoices_status_check
  CHECK (status IN ('current', 'partial', 'overdue', 'paid', 'written_off', 'returned'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'stock_movements_reason_check'
      AND conrelid = 'stock_movements'::regclass
  ) THEN
    ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_reason_check;
  END IF;

  ALTER TABLE stock_movements
  ADD CONSTRAINT stock_movements_reason_check
  CHECK (
    reason IN (
      'Sale', 'Return', 'Cash Return', 'Credit Return', 'Transfer In',
      'Transfer Out', 'PO Receipt', 'Adjustment', 'Damage', 'Opening Stock',
      'Purchase', 'Write-Off'
    )
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'cash_sales_status_check'
      AND conrelid = 'cash_sales'::regclass
  ) THEN
    ALTER TABLE cash_sales DROP CONSTRAINT cash_sales_status_check;
  END IF;

  ALTER TABLE cash_sales
  ADD CONSTRAINT cash_sales_status_check
  CHECK (status IN ('paid', 'draft', 'unpaid', 'returned', 'partially_returned'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'journal_entries_entry_type_check'
      AND conrelid = 'journal_entries'::regclass
  ) THEN
    ALTER TABLE journal_entries DROP CONSTRAINT journal_entries_entry_type_check;
  END IF;

  ALTER TABLE journal_entries
  ADD CONSTRAINT journal_entries_entry_type_check
  CHECK (
    entry_type IN (
      'sale', 'tax', 'cogs', 'receipt', 'writeoff', 'discount',
      'sales_return', 'tax_return', 'cogs_return', 'purchase',
      'manual', 'correction'
    )
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- ================================================================
-- Seed data
-- ================================================================

INSERT INTO locations (name, type, address)
SELECT 'Main Store', 'store', 'Main stock location'
WHERE NOT EXISTS (SELECT 1 FROM locations WHERE name = 'Main Store');

INSERT INTO locations (name, type, address)
SELECT 'Selling Department One Location', 'shop', 'Selling department one'
WHERE NOT EXISTS (
  SELECT 1 FROM locations WHERE name = 'Selling Department One Location'
);

INSERT INTO locations (name, type, address)
SELECT 'Selling Department Two Location', 'shop', 'Selling department two'
WHERE NOT EXISTS (
  SELECT 1 FROM locations WHERE name = 'Selling Department Two Location'
);

INSERT INTO departments (name, type, location_id)
SELECT 'Admin Department', 'management', NULL
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE name = 'Admin Department');

INSERT INTO departments (name, type, location_id)
SELECT 'Store Department', 'store', (SELECT id FROM locations WHERE name = 'Main Store' LIMIT 1)
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE name = 'Store Department');

INSERT INTO departments (name, type, location_id)
SELECT
  'Selling Department One',
  'selling',
  (SELECT id FROM locations WHERE name = 'Selling Department One Location' LIMIT 1)
WHERE NOT EXISTS (
  SELECT 1 FROM departments WHERE name = 'Selling Department One'
);

INSERT INTO departments (name, type, location_id)
SELECT
  'Selling Department Two',
  'selling',
  (SELECT id FROM locations WHERE name = 'Selling Department Two Location' LIMIT 1)
WHERE NOT EXISTS (
  SELECT 1 FROM departments WHERE name = 'Selling Department Two'
);

UPDATE departments
SET type = 'management', is_active = TRUE
WHERE name = 'Admin Department';

UPDATE departments
SET type = 'store',
    location_id = COALESCE(
      location_id,
      (SELECT id FROM locations WHERE name = 'Main Store' LIMIT 1)
    ),
    is_active = TRUE
WHERE name = 'Store Department';

UPDATE departments
SET type = 'selling',
    location_id = COALESCE(
      location_id,
      (SELECT id FROM locations WHERE name = 'Selling Department One Location' LIMIT 1)
    ),
    is_active = TRUE
WHERE name = 'Selling Department One';

UPDATE departments
SET type = 'selling',
    location_id = COALESCE(
      location_id,
      (SELECT id FROM locations WHERE name = 'Selling Department Two Location' LIMIT 1)
    ),
    is_active = TRUE
WHERE name = 'Selling Department Two';

INSERT INTO department_locations (department_id, location_id, is_primary)
SELECT id, location_id, TRUE
FROM departments
WHERE location_id IS NOT NULL
ON CONFLICT (department_id, location_id) DO NOTHING;

INSERT INTO payment_methods
  (method_key, display_name, kind, currency, account_name, sort_order)
VALUES
  ('zaad_slsh', 'Zaad SLSH', 'mobile_money', 'SLSH', 'Mobile Money - Zaad SLSH', 10),
  ('zaad_usd', 'Zaad Dollar', 'mobile_money', 'USD', 'Mobile Money - Zaad USD', 20),
  ('edahab_slsh', 'eDahab SLSH', 'mobile_money', 'SLSH', 'Mobile Money - eDahab SLSH', 30),
  ('edahab_usd', 'eDahab Dollar', 'mobile_money', 'USD', 'Mobile Money - eDahab USD', 40),
  ('cash_slsh', 'Cash SLSH', 'cash', 'SLSH', 'Cash on Hand - SLSH', 50),
  ('cash_usd', 'Cash USD', 'cash', 'USD', 'Cash on Hand - USD', 60),
  ('cheque', 'Cheque', 'cheque', 'USD', 'Cheques Receivable', 70)
ON CONFLICT (method_key) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  kind = EXCLUDED.kind,
  currency = EXCLUDED.currency,
  account_name = EXCLUDED.account_name,
  sort_order = EXCLUDED.sort_order,
  updated_at = NOW();

INSERT INTO chart_of_accounts (name, type, system_account)
VALUES
  ('Cash on Hand', 'assets', TRUE),
  ('Cash on Hand - USD', 'assets', TRUE),
  ('Cash on Hand - SLSH', 'assets', TRUE),
  ('Mobile Money - Zaad SLSH', 'assets', TRUE),
  ('Mobile Money - Zaad USD', 'assets', TRUE),
  ('Mobile Money - eDahab SLSH', 'assets', TRUE),
  ('Mobile Money - eDahab USD', 'assets', TRUE),
  ('Bank', 'assets', TRUE),
  ('Cheques Receivable', 'assets', TRUE),
  ('Accounts Receivable', 'assets', TRUE),
  ('Inventory', 'assets', TRUE),
  ('Fixed Assets', 'assets', TRUE),
  ('Accounts Payable', 'liabilities', TRUE),
  ('Tax Payable', 'liabilities', TRUE),
  ('Customer Refund Liability', 'liabilities', TRUE),
  ('Owner''s Equity', 'equity', TRUE),
  ('Retained Earnings', 'equity', TRUE),
  ('Sales Revenue', 'revenues', TRUE),
  ('Sales Returns and Allowances', 'revenues', TRUE),
  ('Cost of Goods Sold', 'expenses', TRUE),
  ('Discounts Allowed', 'expenses', TRUE),
  ('Operating Expenses', 'expenses', TRUE)
ON CONFLICT (name) DO UPDATE SET
  type = EXCLUDED.type,
  system_account = TRUE,
  updated_at = NOW();

INSERT INTO app_settings (key, value)
VALUES
  ('company_name', 'Daryeel Spare Parts'),
  (
    'permissions',
    '{"admin":{"dashboard":true,"cashier":true,"cash_sales":true,"credit_sales":true,"inventory":true,"accounting":true,"ledgers":true,"admin_panel":true,"settings":true,"stock_lookup":true,"transfers":true},"manager":{"dashboard":true,"cashier":true,"cash_sales":true,"credit_sales":true,"inventory":true,"accounting":true,"ledgers":true,"admin_panel":false,"settings":false,"stock_lookup":true,"transfers":true},"accountant":{"dashboard":true,"cashier":false,"cash_sales":false,"credit_sales":false,"inventory":false,"accounting":true,"ledgers":true,"admin_panel":false,"settings":false,"stock_lookup":true,"transfers":false},"cashier":{"dashboard":true,"cashier":true,"cash_sales":true,"credit_sales":true,"inventory":false,"accounting":false,"ledgers":false,"admin_panel":false,"settings":false,"stock_lookup":true,"transfers":false},"staff":{"dashboard":true,"cashier":false,"cash_sales":true,"credit_sales":true,"inventory":false,"accounting":false,"ledgers":false,"admin_panel":false,"settings":false,"stock_lookup":true,"transfers":false},"store":{"dashboard":true,"cashier":false,"cash_sales":false,"credit_sales":false,"inventory":true,"accounting":false,"ledgers":false,"admin_panel":false,"settings":false,"stock_lookup":true,"transfers":true}}'
  )
ON CONFLICT (key) DO NOTHING;

INSERT INTO role_permissions (role, module, can_access)
VALUES
  ('admin', 'dashboard', true),
  ('admin', 'cashier', true),
  ('admin', 'stock_lookup', true),
  ('admin', 'cash_sales', true),
  ('admin', 'credit_sales', true),
  ('admin', 'inventory', true),
  ('admin', 'accounting', true),
  ('admin', 'ledgers', true),
  ('admin', 'admin_panel', true),
  ('admin', 'settings', true),
  ('manager', 'cashier', true),
  ('cashier', 'cashier', true),
  ('staff', 'cashier', false),
  ('accountant', 'cashier', false),
  ('store', 'cashier', false)
ON CONFLICT (role, module) DO NOTHING;

COMMIT;
