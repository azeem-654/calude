-- ─────────────────────────────────────────────────────────────────────────────
-- Automatic management for the client finder (docs/CLIENT-FINDER-PLAN.md §7
-- step 6, worker/src/lib/clientManage.ts): one row a business workspace, made
-- when its customer first sets something.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS crm_client_manage (
  project_id  TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  auto        INTEGER NOT NULL DEFAULT 0,   -- by the customer's press only
  day_cap     INTEGER NOT NULL DEFAULT 0,   -- emails a day, all its campaigns together; 0: none set
  style_b     INTEGER NOT NULL DEFAULT 50,  -- of 100 new first emails, how many open the second way
  said        TEXT NOT NULL DEFAULT '{}',   -- each campaign's share when the log last told of it
  log         TEXT NOT NULL DEFAULT '[]',   -- what was done, and why, newest last
  due_at      TEXT NOT NULL DEFAULT '',     -- when it is looked at again
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_client_manage_due ON crm_client_manage (due_at) WHERE auto = 1;

ALTER TABLE crm_client_campaigns ADD COLUMN share INTEGER NOT NULL DEFAULT -1;     -- emails it may send today; -1: only its own limit counts
ALTER TABLE crm_client_campaigns ADD COLUMN weight REAL NOT NULL DEFAULT 1;        -- its turn among the others, when the mailboxes are the bottleneck
ALTER TABLE crm_client_campaigns ADD COLUMN held INTEGER NOT NULL DEFAULT 0;       -- by "Pause all sending": goes on with the others
ALTER TABLE crm_client_campaigns ADD COLUMN paused_why TEXT NOT NULL DEFAULT '';   -- why we paused it; '' when we did not
ALTER TABLE crm_client_campaigns ADD COLUMN judged_from TEXT NOT NULL DEFAULT '';  -- results before this no longer count against it
