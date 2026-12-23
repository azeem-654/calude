-- The AI calling agent's journey (docs/claude/platform.md, "Customer journey
-- calls"): from a first call, through a booking, the three-way call and its
-- notes, to a quotation and the advance paid. Behind the flag `phone-calls`.

-- What the AI is told about one business and its owner: company, services,
-- prices it may say, the owner's phone and time zone, terms, currency. One
-- document per workspace; worker/src/lib/callJourney.ts cleanCallSettings()
-- is its schema. Nothing here is specific to one trade.
CREATE TABLE IF NOT EXISTS crm_call_settings (
  account_id TEXT PRIMARY KEY,
  data       TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT ''
);

-- Who agreed to be called by an AI, for what. One row per number and purpose:
-- 'marketing' (a sales call) and 'service' (about their own booking, quote or
-- job) are separate yeses. `wording` is what they agreed to, `method` and
-- `place` how and where, `recorded_by` who wrote it down. No row, or one with
-- revoked_at, means no call (lib/callGate.ts).
CREATE TABLE IF NOT EXISTS crm_call_consents (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  phone       TEXT NOT NULL,
  purpose     TEXT NOT NULL,
  wording     TEXT NOT NULL,
  method      TEXT NOT NULL DEFAULT '',
  place       TEXT NOT NULL DEFAULT '',
  recorded_by TEXT NOT NULL DEFAULT '',
  at          TEXT NOT NULL,
  revoked_at  TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_call_consents ON crm_call_consents (account_id, phone, purpose);

-- One customer's way through. `steps` is JSON: step name to the time it
-- happened, written once each. `demo` marks a rehearsal's records.
CREATE TABLE IF NOT EXISTS crm_journeys (
  id             TEXT PRIMARY KEY,
  account_id     TEXT NOT NULL,
  voice_agent_id TEXT NOT NULL DEFAULT '',
  person_id      TEXT NOT NULL DEFAULT '',
  name           TEXT NOT NULL DEFAULT '',
  phone          TEXT NOT NULL,
  email          TEXT NOT NULL DEFAULT '',
  timezone       TEXT NOT NULL DEFAULT '',
  need           TEXT NOT NULL DEFAULT '',
  source         TEXT NOT NULL DEFAULT '',
  demo           INTEGER NOT NULL DEFAULT 0,
  owner_phone    TEXT NOT NULL DEFAULT '',
  owner_tz       TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'active',
  booking_id     TEXT NOT NULL DEFAULT '',
  booking_at     TEXT NOT NULL DEFAULT '',
  quote_id       TEXT NOT NULL DEFAULT '',
  steps          TEXT NOT NULL DEFAULT '{}',
  stopped_at     TEXT NOT NULL DEFAULT '',
  stopped_by     TEXT NOT NULL DEFAULT '',
  created_by     TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_journeys_account ON crm_journeys (account_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_journeys_phone ON crm_journeys (account_id, phone);
CREATE INDEX IF NOT EXISTS idx_journeys_booking ON crm_journeys (account_id, booking_id);

-- Calls to be placed at a time. The every-minute cron claims a due row by
-- moving `waiting` to `calling` in one UPDATE, so two runs never both dial.
-- `unique_key` (purpose and booking) is what makes one call per booking.
-- `due_at` is the time promised; `try_at` when to look at it next (a busy line,
-- an owner who has not said go ahead), so lateness is counted from the promise.
-- status: waiting | calling | done | failed | missed | cancelled
CREATE TABLE IF NOT EXISTS crm_call_jobs (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  journey_id  TEXT NOT NULL DEFAULT '',
  purpose     TEXT NOT NULL,
  person_id   TEXT NOT NULL DEFAULT '',
  booking_id  TEXT NOT NULL DEFAULT '',
  quote_id    TEXT NOT NULL DEFAULT '',
  to_number   TEXT NOT NULL,
  due_at      TEXT NOT NULL,
  try_at      TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'waiting',
  attempts    INTEGER NOT NULL DEFAULT 0,
  last_error  TEXT NOT NULL DEFAULT '',
  session_id  TEXT NOT NULL DEFAULT '',
  unique_key  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_call_jobs_once ON crm_call_jobs (account_id, unique_key);
CREATE INDEX IF NOT EXISTS idx_call_jobs_due ON crm_call_jobs (status, try_at);
CREATE INDEX IF NOT EXISTS idx_call_jobs_journey ON crm_call_jobs (account_id, journey_id, due_at);

-- One three-way call: the owner and the customer in a Twilio conference with
-- a random room name, the AI listening on the owner's leg. `notes_ok` is the
-- customer's answer to "may I take notes": -1 not asked, 0 no, 1 yes; nothing
-- is written down unless it is 1. `notes` is JSON made from the transcript.
CREATE TABLE IF NOT EXISTS crm_meetings (
  id                  TEXT PRIMARY KEY,
  account_id          TEXT NOT NULL,
  journey_id          TEXT NOT NULL,
  booking_id          TEXT NOT NULL DEFAULT '',
  room                TEXT NOT NULL,
  max_seconds         INTEGER NOT NULL DEFAULT 3600,
  warned_at           TEXT NOT NULL DEFAULT '',
  owner_session_id    TEXT NOT NULL DEFAULT '',
  owner_sid           TEXT NOT NULL DEFAULT '',
  customer_session_id TEXT NOT NULL DEFAULT '',
  customer_sid        TEXT NOT NULL DEFAULT '',
  conference_sid      TEXT NOT NULL DEFAULT '',
  owner_joined_at     TEXT NOT NULL DEFAULT '',
  customer_joined_at  TEXT NOT NULL DEFAULT '',
  notes_ok            INTEGER NOT NULL DEFAULT -1,
  ended_at            TEXT NOT NULL DEFAULT '',
  ended_by            TEXT NOT NULL DEFAULT '',
  back_at             TEXT NOT NULL DEFAULT '',
  transcript          TEXT NOT NULL DEFAULT '',
  notes               TEXT NOT NULL DEFAULT '',
  notes_state         TEXT NOT NULL DEFAULT '',
  notes_error         TEXT NOT NULL DEFAULT '',
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_meetings_journey ON crm_meetings (account_id, journey_id, created_at);
CREATE INDEX IF NOT EXISTS idx_meetings_open ON crm_meetings (ended_at, customer_joined_at);

-- A call that carries more than one media stream (the owner's: the alert, the
-- notes, the read-back) gets a row, and so a single-use token, for each after
-- the first. The first stream's token is the call-log row's own.
CREATE TABLE IF NOT EXISTS crm_call_streams (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  meeting_id TEXT NOT NULL DEFAULT '',
  kind       TEXT NOT NULL,
  used_at    TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- A simple quotation any service business can send. Not crm_quotes: those are
-- built from an engineer's approved design and must stay so. Money is in the
-- currency's minor unit and is the Worker's own arithmetic. `approval` is JSON:
-- who said yes to sending it, when, on which call, and their words.
CREATE TABLE IF NOT EXISTS crm_service_quotes (
  id              TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL,
  journey_id      TEXT NOT NULL DEFAULT '',
  number          TEXT NOT NULL,
  version         INTEGER NOT NULL DEFAULT 1,
  link_token      TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'draft',
  customer_name   TEXT NOT NULL DEFAULT '',
  customer_phone  TEXT NOT NULL DEFAULT '',
  customer_email  TEXT NOT NULL DEFAULT '',
  title           TEXT NOT NULL DEFAULT '',
  currency        TEXT NOT NULL,
  lines           TEXT NOT NULL,
  total_cents     INTEGER NOT NULL,
  advance_pct     REAL NOT NULL DEFAULT 0,
  advance_cents   INTEGER NOT NULL DEFAULT 0,
  start_date      TEXT NOT NULL DEFAULT '',
  valid_days      INTEGER NOT NULL DEFAULT 14,
  valid_until     TEXT NOT NULL DEFAULT '',
  terms           TEXT NOT NULL DEFAULT '',
  company         TEXT NOT NULL DEFAULT '{}',
  approval        TEXT NOT NULL DEFAULT '',
  sent_at         TEXT NOT NULL DEFAULT '',
  sent_via        TEXT NOT NULL DEFAULT '',
  send_note       TEXT NOT NULL DEFAULT '',
  accepted_at     TEXT NOT NULL DEFAULT '',
  accepted_name   TEXT NOT NULL DEFAULT '',
  accepted_ip     TEXT NOT NULL DEFAULT '',
  order_id        TEXT NOT NULL DEFAULT '',
  advance_paid_at TEXT NOT NULL DEFAULT '',
  demo            INTEGER NOT NULL DEFAULT 0,
  created_by      TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_service_quotes_number ON crm_service_quotes (account_id, number, version);
CREATE INDEX IF NOT EXISTS idx_service_quotes_link ON crm_service_quotes (link_token, version);
CREATE INDEX IF NOT EXISTS idx_service_quotes_journey ON crm_service_quotes (account_id, journey_id);
CREATE INDEX IF NOT EXISTS idx_service_quotes_order ON crm_service_quotes (account_id, order_id);

-- Which journey and job a call belongs to, and when a customer was put into a
-- three-way call: from then their leg is not counted again (the owner's is).
ALTER TABLE crm_voice_sessions ADD COLUMN purpose TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_voice_sessions ADD COLUMN journey_id TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_voice_sessions ADD COLUMN job_id TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_voice_sessions ADD COLUMN joined_at TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_voice_sessions_journey ON crm_voice_sessions (account_id, journey_id);
