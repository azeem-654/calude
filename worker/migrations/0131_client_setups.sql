-- ─────────────────────────────────────────────────────────────────────────────
-- The client finder's set-up, saved as it is answered (docs/CLIENT-FINDER-PLAN.md
-- §5a, worker/src/lib/clientSetup.ts). One row is one business being set up; it
-- becomes a business workspace (`project_id`) when it is finished.
--
-- `answers` is written only by the customer and `found` only by the jobs, so a
-- job finishing while somebody types cannot undo what they typed. `run` goes up
-- each time work is asked for: a job that was started for an older question
-- writes nothing.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS crm_client_setups (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  user_email  TEXT NOT NULL,                  -- who started it, and who is told when the list is ready
  status      TEXT NOT NULL DEFAULT 'open',   -- open | done
  screen      INTEGER NOT NULL DEFAULT 2,     -- the card to open (2 to 6)
  source      TEXT NOT NULL DEFAULT '{}',     -- JSON: {website} or {name, town, words}
  answers     TEXT NOT NULL DEFAULT '{}',
  found       TEXT NOT NULL DEFAULT '{}',
  job         TEXT NOT NULL DEFAULT '',       -- the next piece of work; '' when nothing is waiting
  run         INTEGER NOT NULL DEFAULT 1,
  tries       INTEGER NOT NULL DEFAULT 0,
  failed      TEXT NOT NULL DEFAULT '',       -- why the job stopped, in words the customer reads
  lease_until TEXT NOT NULL DEFAULT '',       -- somebody is on it until then
  seen_at     TEXT NOT NULL,                  -- when its browser last asked; the cron takes over after
  told_at     TEXT NOT NULL DEFAULT '',       -- when "your list is ready" was sent, once
  project_id  TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_client_setups_account ON crm_client_setups (account_id, status, updated_at);
CREATE INDEX IF NOT EXISTS idx_client_setups_job ON crm_client_setups (job, seen_at) WHERE job <> '';
