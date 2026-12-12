-- Construction: design jobs with engineer sign-off, and quotations
-- (docs/CONSTRUCTION-PLAN.md, Releases 3 and 4).

-- One settings document per workspace: letterhead, the engineer who signs,
-- the reviewer of held quotes, tax rates, quote defaults and the approval
-- limits. Read and saved whole; worker/src/lib/construction.ts
-- cleanSettings() is its schema.
CREATE TABLE IF NOT EXISTS crm_construction_settings (
  account_id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT ''
);

-- A design job puts one estimate in front of the engineer. While it is open
-- the estimate is locked (crm_estimates.status = 'in_review'). Approval
-- stores who signed (name, PEC number, login), when, the drawing version and
-- the final steel weight, and `approved` is the BOQ re-priced with that
-- weight from the estimate's own stored rates — what a quote is built from.
CREATE TABLE IF NOT EXISTS crm_design_jobs (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  estimate_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  client_name TEXT NOT NULL DEFAULT '',
  client_phone TEXT NOT NULL DEFAULT '',
  client_email TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  due_at TEXT NOT NULL DEFAULT '',
  brief TEXT NOT NULL DEFAULT '',
  prelim_steel_kg INTEGER,
  final_steel_kg INTEGER,
  drawing_version INTEGER NOT NULL DEFAULT 0,
  approved TEXT NOT NULL DEFAULT '',
  engineer_name TEXT NOT NULL DEFAULT '',
  engineer_pec TEXT NOT NULL DEFAULT '',
  decided_by TEXT NOT NULL DEFAULT '',
  decided_at TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_design_jobs_account ON crm_design_jobs (account_id, status, updated_at);
CREATE INDEX IF NOT EXISTS idx_design_jobs_estimate ON crm_design_jobs (account_id, estimate_id);

-- Drawings and model exports, kept in R2 (the VIDEO bucket, under
-- construction/<account>/), numbered by drawing version.
CREATE TABLE IF NOT EXISTS crm_design_files (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  r2_key TEXT NOT NULL,
  uploaded_by TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_design_files_job ON crm_design_files (account_id, job_id, version);

-- A quotation. Every version is its own row; versions of one quote share
-- `number` and `link_token`, and the client's link shows only the newest one
-- that was sent. `internal` (cost, margin, discount) never leaves the app;
-- `client` is the only thing the public link and the PDF read. Both are the
-- Worker's arithmetic (lib/construction.ts priceQuote), never the browser's.
CREATE TABLE IF NOT EXISTS crm_quotes (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  number TEXT NOT NULL,
  version INTEGER NOT NULL,
  link_token TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  client_name TEXT NOT NULL DEFAULT '',
  client_phone TEXT NOT NULL DEFAULT '',
  client_email TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  margin_pct REAL NOT NULL,
  discount_pct REAL NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  internal TEXT NOT NULL,
  client TEXT NOT NULL,
  terms TEXT NOT NULL,
  held_reasons TEXT NOT NULL DEFAULT '[]',
  approved_by TEXT NOT NULL DEFAULT '',
  sent_at TEXT NOT NULL DEFAULT '',
  sent_via TEXT NOT NULL DEFAULT '',
  valid_until TEXT NOT NULL DEFAULT '',
  accepted_at TEXT NOT NULL DEFAULT '',
  accepted_name TEXT NOT NULL DEFAULT '',
  accepted_ip TEXT NOT NULL DEFAULT '',
  accepted_ua TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_quotes_account ON crm_quotes (account_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_quotes_link ON crm_quotes (link_token, version);
CREATE UNIQUE INDEX IF NOT EXISTS idx_quotes_number ON crm_quotes (account_id, number, version);

-- What happened to a quote: held and why, approved, sent and by which
-- channel, opened, accepted, a question, a call asked for.
CREATE TABLE IF NOT EXISTS crm_quote_events (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  quote_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  by_who TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_quote_events ON crm_quote_events (account_id, quote_id, at);
