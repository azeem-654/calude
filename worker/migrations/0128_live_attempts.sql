-- Every press of Talk live (docs/claude/protron.md, "Talk live's line").
--
-- A socket that never opens reaches the page as a bare close 1006: no status,
-- no words. For a month nobody could tell which step lost it. So each attempt
-- has a row, written before the socket is tried, and each step it reaches is
-- stamped: opened, ready (Google answered, on `model`), ended (`why`), and
-- what the page saw when it failed (`page_said`). `id` is the SHA-256 of the
-- one-time ticket, never the ticket. Rows go after 30 days.
CREATE TABLE IF NOT EXISTS crm_live_attempts (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  mode        TEXT NOT NULL DEFAULT 'intake',
  via         TEXT NOT NULL DEFAULT 'worker',
  model       TEXT NOT NULL DEFAULT '',
  why         TEXT NOT NULL DEFAULT '',
  page_said   TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  opened_at   TEXT NOT NULL DEFAULT '',
  ready_at    TEXT NOT NULL DEFAULT '',
  ended_at    TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_live_attempts_at ON crm_live_attempts (created_at);
