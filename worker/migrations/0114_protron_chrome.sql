-- Protron for Chrome (docs/claude/extension.md).
--
-- A browser paired to a person in a workspace. The token itself is never
-- stored: only its SHA-256, so a copy of this table opens nothing. Revoking
-- sets revoked_at and the token stops working on its next request.
CREATE TABLE IF NOT EXISTS crm_extension_devices (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ext_devices_account ON crm_extension_devices (account_id, user_email);

-- The 8-character code the app shows, traded once for a device token.
-- Stored hashed too; ten minutes; used_at stamps the one use.
CREATE TABLE IF NOT EXISTS crm_extension_pairings (
  code_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

-- The customer's choice per website: never / read / fill / submit
-- (src/services/protron/browserAgent.ts). Absent = the default for the host.
CREATE TABLE IF NOT EXISTS crm_extension_sites (
  account_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  host TEXT NOT NULL,
  policy TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_id, user_email, host)
);

-- One request to Protron in the browser ("fill this application"), and each
-- action it took. Labels only — never the text typed. Kept 30 days
-- (lib/housekeeping.ts).
CREATE TABLE IF NOT EXISTS crm_browser_runs (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  device_id TEXT NOT NULL,
  goal TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'running',
  summary TEXT NOT NULL DEFAULT '',
  steps INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_browser_runs_account ON crm_browser_runs (account_id, created_at);

CREATE TABLE IF NOT EXISTS crm_browser_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  at TEXT NOT NULL,
  host TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  approved_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_browser_steps_run ON crm_browser_steps (run_id, id);
CREATE INDEX IF NOT EXISTS idx_browser_steps_account ON crm_browser_steps (account_id, at);
