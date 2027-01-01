-- ─────────────────────────────────────────────────────────────────────────────
-- Sending for the client finder (docs/CLIENT-FINDER-PLAN.md §7 step 4).
--
-- The sending network is the operator's own: domains on their Cloudflare
-- account, addresses on them, one outgoing mail server, and a warm-up
-- (worker/src/lib/sendNetwork.ts). It is shared by every customer, so none of
-- its four tables has an account, and only the install owner's route reads them.
--
-- What is written to people is the customer's (worker/src/lib/clientSending.ts):
-- one row an email, so no step can be sent to one person twice.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS crm_send_domains (
  id         TEXT PRIMARY KEY,
  domain     TEXT NOT NULL UNIQUE,
  zone_id    TEXT NOT NULL,
  ready      INTEGER NOT NULL DEFAULT 0,
  checks     TEXT NOT NULL DEFAULT '{}',   -- what each record said when it was last looked at
  dkim_key   TEXT NOT NULL,                -- the private half, encrypted
  dkim_pub   TEXT NOT NULL,
  rest_until TEXT NOT NULL DEFAULT '',
  rest_why   TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS crm_send_mailboxes (
  id         TEXT PRIMARY KEY,
  domain_id  TEXT NOT NULL,
  address    TEXT NOT NULL UNIQUE,
  off        INTEGER NOT NULL DEFAULT 0,
  warm_from  TEXT NOT NULL DEFAULT '',     -- when its first warm-up email went; moved on after a rest
  next_at    TEXT NOT NULL DEFAULT '',     -- not before this, so that emails are spread over the day
  problem    TEXT NOT NULL DEFAULT '',     -- why the last email did not leave, when that was on our side
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_send_mailboxes_domain ON crm_send_mailboxes (domain_id);
CREATE TABLE IF NOT EXISTS crm_send_days (
  mailbox_id TEXT NOT NULL,
  day        TEXT NOT NULL,
  sent       INTEGER NOT NULL DEFAULT 0,   -- to people
  warm       INTEGER NOT NULL DEFAULT 0,   -- between our own
  bad        INTEGER NOT NULL DEFAULT 0,   -- bounced, or refused as unwanted
  PRIMARY KEY (mailbox_id, day)
);
CREATE TABLE IF NOT EXISTS crm_send_warm (
  id          TEXT PRIMARY KEY,
  from_id     TEXT NOT NULL,
  to_id       TEXT NOT NULL DEFAULT '',    -- '' for one of the owner's own inboxes elsewhere, which we cannot read
  to_email    TEXT NOT NULL,
  message_id  TEXT NOT NULL,
  subject     TEXT NOT NULL,
  reply_of    TEXT NOT NULL DEFAULT '',
  sent_at     TEXT NOT NULL,
  arrived_at  TEXT NOT NULL DEFAULT '',
  auth        TEXT NOT NULL DEFAULT '',    -- pass | fail | '' not said, by the server that received it
  answer_at   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_send_warm_from ON crm_send_warm (from_id, sent_at);
CREATE INDEX IF NOT EXISTS idx_send_warm_answer ON crm_send_warm (answer_at) WHERE answer_at <> '';

CREATE TABLE IF NOT EXISTS crm_client_mails (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  project_id  TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  prospect_id TEXT NOT NULL,
  step        INTEGER NOT NULL,            -- 0 the first, then the follow-ups
  to_email    TEXT NOT NULL,
  to_name     TEXT NOT NULL,
  subject     TEXT NOT NULL DEFAULT '',
  body        TEXT NOT NULL DEFAULT '',
  known       TEXT NOT NULL DEFAULT '',
  key         TEXT NOT NULL DEFAULT '',    -- what it was written from: the offer, the name, the language
  style       TEXT NOT NULL DEFAULT '',    -- a | b: two ways to open, so that replies can be compared
  edited      INTEGER NOT NULL DEFAULT 0,
  -- later: a follow-up not written yet | read: waits for the customer's yes | ready | sending | sent | failed | unsure | stopped
  status      TEXT NOT NULL,
  due_at      TEXT NOT NULL,
  zone        TEXT NOT NULL DEFAULT '',
  mailbox_id  TEXT NOT NULL DEFAULT '',
  message_id  TEXT NOT NULL DEFAULT '',
  sent_at     TEXT NOT NULL DEFAULT '',
  bounced     INTEGER NOT NULL DEFAULT 0,
  error       TEXT NOT NULL DEFAULT '',
  tries       INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  UNIQUE (prospect_id, step)
);
CREATE INDEX IF NOT EXISTS idx_client_mails_campaign ON crm_client_mails (account_id, campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_client_mails_project ON crm_client_mails (account_id, project_id, sent_at);
CREATE INDEX IF NOT EXISTS idx_client_mails_due ON crm_client_mails (status, due_at);
CREATE INDEX IF NOT EXISTS idx_client_mails_ref ON crm_client_mails (message_id) WHERE message_id <> '';
CREATE INDEX IF NOT EXISTS idx_client_mails_to ON crm_client_mails (to_email);

CREATE TABLE IF NOT EXISTS crm_client_replies (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,               -- '' when nobody it answers could be found: the install owner's to read
  project_id  TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL DEFAULT '',
  prospect_id TEXT NOT NULL DEFAULT '',
  mail_id     TEXT NOT NULL DEFAULT '',
  mailbox_id  TEXT NOT NULL,
  kind        TEXT NOT NULL,               -- reply | stop | auto
  from_email  TEXT NOT NULL,
  from_name   TEXT NOT NULL DEFAULT '',
  subject     TEXT NOT NULL DEFAULT '',
  body        TEXT NOT NULL DEFAULT '',
  message_id  TEXT NOT NULL DEFAULT '',
  at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_client_replies_project ON crm_client_replies (account_id, project_id, at);
CREATE INDEX IF NOT EXISTS idx_client_replies_prospect ON crm_client_replies (prospect_id);

ALTER TABLE crm_client_campaigns ADD COLUMN sending TEXT NOT NULL DEFAULT '{}';   -- how it sends: signature, a day, follow-ups, hours
ALTER TABLE crm_client_campaigns ADD COLUMN send_on INTEGER NOT NULL DEFAULT 0;   -- by the customer's press only
ALTER TABLE crm_client_campaigns ADD COLUMN send_why TEXT NOT NULL DEFAULT '';    -- why nothing could be written or sent just now
ALTER TABLE crm_client_campaigns ADD COLUMN send_lease TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_client_campaigns_send ON crm_client_campaigns (send_on, send_lease) WHERE send_on = 1;
