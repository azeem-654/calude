-- WhatsApp Business Platform, per workspace (docs/CONSTRUCTION-PLAN.md,
-- Release 1; lib/whatsapp.ts).
--
-- The access token and app secret are encrypted with the install key and
-- never returned to a browser. `verified_at` is cleared whenever either
-- changes, so "Connected" always means the current pair was checked with Meta.
CREATE TABLE IF NOT EXISTS crm_whatsapp_config (
  account_id TEXT PRIMARY KEY,
  phone_number_id TEXT NOT NULL,
  waba_id TEXT NOT NULL DEFAULT '',
  display_number TEXT NOT NULL DEFAULT '',
  verify_token TEXT NOT NULL,
  access_token TEXT NOT NULL DEFAULT '',
  app_secret TEXT NOT NULL DEFAULT '',
  verified_at TEXT,
  pipeline_id TEXT NOT NULL DEFAULT '',
  stage_id TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_number ON crm_whatsapp_config (phone_number_id);
CREATE INDEX IF NOT EXISTS idx_whatsapp_verify ON crm_whatsapp_config (verify_token);

-- Every message in and out, by Meta's message id: the 24-hour window is read
-- from the last inbound here, and delivery statuses land on the outbound row.
CREATE TABLE IF NOT EXISTS crm_whatsapp_messages (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  direction TEXT NOT NULL,          -- 'in' | 'out'
  kind TEXT NOT NULL DEFAULT 'text',
  body TEXT NOT NULL DEFAULT '',
  template TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  sent_by TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_msgs ON crm_whatsapp_messages (account_id, phone, at);

-- Consent per number: 'in' with where it came from, or 'out' after STOP /
-- "band karo". Only the number itself writing START lifts an 'out'.
CREATE TABLE IF NOT EXISTS crm_whatsapp_consent (
  account_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  status TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL,
  PRIMARY KEY (account_id, phone)
);

-- The workspace's templates as Meta last reported them (name, language,
-- category, status, body). A template is sent only if it is APPROVED here.
CREATE TABLE IF NOT EXISTS crm_whatsapp_templates (
  account_id TEXT NOT NULL,
  name TEXT NOT NULL,
  language TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  params INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT NOT NULL,
  PRIMARY KEY (account_id, name, language)
);
