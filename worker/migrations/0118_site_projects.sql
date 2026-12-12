-- Construction, Release 5: the project tracker, site photos, the client's
-- portal and PKR milestone billing (docs/CONSTRUCTION-PLAN.md).
--
-- A site project is made when a client accepts a quote. These are not
-- crm_projects (those are business workspaces); every table carries
-- account_id and every route checks the workspace.

CREATE TABLE IF NOT EXISTS crm_site_projects (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  number TEXT NOT NULL,
  quote_id TEXT NOT NULL,
  quote_number TEXT NOT NULL,
  job_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  client_name TEXT NOT NULL DEFAULT '',
  client_phone TEXT NOT NULL DEFAULT '',
  client_email TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  site_address TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  -- The client's portal link (/c/<token>): the token is the permission.
  portal_token TEXT NOT NULL,
  supervisor_email TEXT NOT NULL DEFAULT '',
  contract_total INTEGER NOT NULL,
  last_client_update_at TEXT NOT NULL DEFAULT '',
  handed_over_at TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_site_projects_account ON crm_site_projects (account_id, status, updated_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_site_projects_quote ON crm_site_projects (account_id, quote_number);
CREATE UNIQUE INDEX IF NOT EXISTS idx_site_projects_number ON crm_site_projects (account_id, number);
CREATE INDEX IF NOT EXISTS idx_site_projects_token ON crm_site_projects (portal_token);

CREATE TABLE IF NOT EXISTS crm_site_stages (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  started_at TEXT NOT NULL DEFAULT '',
  done_at TEXT NOT NULL DEFAULT '',
  done_by TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_site_stages_project ON crm_site_stages (account_id, project_id, position);

-- Site photos in R2 (the VIDEO bucket, construction/<account>/site/...).
-- `at` is the server's clock; lat/lng/accuracy_m are where the phone said it
-- was when it uploaded (null when it would not say). `notify` is the
-- client's WhatsApp/email update: queued until the cron sends it.
CREATE TABLE IF NOT EXISTS crm_site_photos (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  stage_id TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  lat REAL,
  lng REAL,
  accuracy_m REAL,
  note TEXT NOT NULL DEFAULT '',
  uploaded_by TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL,
  notify TEXT NOT NULL DEFAULT 'queued',
  notify_detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_site_photos_project ON crm_site_photos (account_id, project_id, stage_id, at);
CREATE INDEX IF NOT EXISTS idx_site_photos_notify ON crm_site_photos (notify, at);

-- One row per payment milestone of the accepted quote, made with the
-- project. `trigger_on` is when it is raised: 'start', a stage id (raised
-- when that stage is done), or '' (the owner has not said yet). Issuing
-- gives it a number and a due date; `gate_stage_id` is the stage that may
-- not proceed until it is paid. Amounts are the quote's, to the rupee.
CREATE TABLE IF NOT EXISTS crm_site_invoices (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  number TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL,
  pct REAL NOT NULL,
  amount INTEGER NOT NULL,
  supply INTEGER NOT NULL,
  service INTEGER NOT NULL,
  supply_tax INTEGER NOT NULL,
  service_tax INTEGER NOT NULL,
  supply_tax_pct REAL NOT NULL,
  service_tax_pct REAL NOT NULL,
  service_province TEXT NOT NULL DEFAULT '',
  trigger_on TEXT NOT NULL DEFAULT '',
  gate_stage_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'scheduled',
  issued_at TEXT NOT NULL DEFAULT '',
  due_on TEXT NOT NULL DEFAULT '',
  paid_amount INTEGER NOT NULL DEFAULT 0,
  paid_at TEXT NOT NULL DEFAULT '',
  reminders INTEGER NOT NULL DEFAULT 0,
  last_reminder_at TEXT NOT NULL DEFAULT '',
  sent_via TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_site_invoices_project ON crm_site_invoices (account_id, project_id, seq);
CREATE INDEX IF NOT EXISTS idx_site_invoices_due ON crm_site_invoices (status, due_on);
CREATE UNIQUE INDEX IF NOT EXISTS idx_site_invoices_number ON crm_site_invoices (account_id, number) WHERE number != '';

-- Money that arrived, or that somebody says arrived. 'matched' counts
-- towards an invoice; 'suggested' waits for a person (a receipt photo is a
-- claim, an amount-only match is a guess); 'unmatched' is a statement line
-- nobody has placed. `line_hash` stops an uploaded statement being counted
-- twice when it is uploaded again.
CREATE TABLE IF NOT EXISTS crm_site_payments (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  project_id TEXT NOT NULL DEFAULT '',
  invoice_id TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL,
  received_on TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  status TEXT NOT NULL,
  why TEXT NOT NULL DEFAULT '',
  line_hash TEXT NOT NULL DEFAULT '',
  raw TEXT NOT NULL DEFAULT '',
  r2_key TEXT NOT NULL DEFAULT '',
  mime TEXT NOT NULL DEFAULT '',
  payer_name TEXT NOT NULL DEFAULT '',
  confirmed_by TEXT NOT NULL DEFAULT '',
  confirmed_at TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_site_payments_account ON crm_site_payments (account_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_site_payments_invoice ON crm_site_payments (account_id, invoice_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_site_payments_line ON crm_site_payments (account_id, line_hash) WHERE line_hash != '';

CREATE TABLE IF NOT EXISTS crm_site_events (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  by_who TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_site_events ON crm_site_events (account_id, project_id, at);
