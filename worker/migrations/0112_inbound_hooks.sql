-- Incoming webhooks (routes/leadWebhook.ts, routes/hooks.ts): an address per
-- business workspace that another tool — a chat inbox, a Google Sheet, a form
-- builder — posts leads to, turned into contacts and deals.
--
-- The address's secret is stored only as a SHA-256 hash: it is shown once when
-- it is made and never again (a new one can be made at any time), the same as
-- every other credential here.
CREATE TABLE IF NOT EXISTS crm_inbound_hooks (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  name        TEXT NOT NULL,
  key_hash    TEXT NOT NULL UNIQUE,
  mapping     TEXT NOT NULL DEFAULT '{}',
  settings    TEXT NOT NULL DEFAULT '{}',
  enabled     INTEGER NOT NULL DEFAULT 1,
  -- The last record received, cut short, so the screen can offer its field
  -- names for mapping. The workspace's own lead, shown only to the workspace.
  sample      TEXT NOT NULL DEFAULT '',
  sample_at   TEXT,
  received    INTEGER NOT NULL DEFAULT 0,
  last_at     TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inbound_hooks_account ON crm_inbound_hooks (account_id);

-- What each delivery did, newest kept (the route trims to 50 per address).
CREATE TABLE IF NOT EXISTS crm_inbound_hook_log (
  id          TEXT PRIMARY KEY,
  hook_id     TEXT NOT NULL,
  account_id  TEXT NOT NULL,
  at          TEXT NOT NULL,
  status      TEXT NOT NULL,   -- created | updated | refused | failed
  contact_id  TEXT NOT NULL DEFAULT '',
  detail      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_inbound_hook_log ON crm_inbound_hook_log (hook_id, at);
