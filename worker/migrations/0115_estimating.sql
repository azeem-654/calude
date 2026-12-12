-- Construction estimating (docs/CONSTRUCTION-PLAN.md, Release 3).
--
-- One rate library per workspace: the owner's and engineer's numbers (steel
-- allowances, plate thicknesses, PKR rates, transport by city), each dated.
-- Kept as one JSON document because it is read and saved whole, and
-- worker/src/lib/estimating.ts cleanLibrary() is its schema.
CREATE TABLE IF NOT EXISTS crm_estimate_rates (
  account_id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT ''
);

-- A saved estimate keeps the library it was priced with (`rates`), so a later
-- rate change reaches new estimates only — never one already saved or quoted.
-- `result` is the Worker's own arithmetic on save, never the browser's.
CREATE TABLE IF NOT EXISTS crm_estimates (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  client TEXT NOT NULL DEFAULT '',
  contact_id TEXT NOT NULL DEFAULT '',
  preset TEXT NOT NULL,
  inputs TEXT NOT NULL,
  rates TEXT NOT NULL,
  result TEXT NOT NULL,
  steel_kg INTEGER,
  subtotal INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'preliminary',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_estimates_account ON crm_estimates (account_id, updated_at);
