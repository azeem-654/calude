-- ─────────────────────────────────────────────────────────────────────────────
-- The client finder's campaigns (docs/CLIENT-FINDER-PLAN.md §7 step 3,
-- worker/src/lib/clientCampaign.ts). One row says who to look for and how far
-- the search has got. The people are the business workspace's own prospects
-- (crm_project_prospects) with the campaign's id on them, never a second copy:
-- one business is in one campaign at most.
--
-- `brief` is written by the customer's presses (and by the two jobs that fill it
-- in, `draft` and `reword`, which show what they wrote), `work` by the
-- jobs. `run` goes up with every change, and a job started before it writes
-- nothing.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS crm_client_campaigns (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  project_id  TEXT NOT NULL,
  user_email  TEXT NOT NULL,                  -- who started it, and who is told when there are people to approve
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'find',   -- find | import (the customer's own list)
  status      TEXT NOT NULL DEFAULT 'on',     -- on | stopped, by the customer only
  brief       TEXT NOT NULL DEFAULT '{}',
  work        TEXT NOT NULL DEFAULT '{}',
  log         TEXT NOT NULL DEFAULT '[]',     -- what was said and changed, newest last
  want        INTEGER NOT NULL DEFAULT 50,    -- how many people to have before stopping to ask
  job         TEXT NOT NULL DEFAULT '',
  run         INTEGER NOT NULL DEFAULT 1,
  tries       INTEGER NOT NULL DEFAULT 0,
  failed      TEXT NOT NULL DEFAULT '',
  lease_until TEXT NOT NULL DEFAULT '',
  seen_at     TEXT NOT NULL,
  told_at     TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_client_campaigns_project ON crm_client_campaigns (account_id, project_id, created_at);
CREATE INDEX IF NOT EXISTS idx_client_campaigns_job ON crm_client_campaigns (job, seen_at) WHERE job <> '';

ALTER TABLE crm_project_prospects ADD COLUMN campaign_id TEXT NOT NULL DEFAULT '';
-- checking: not ready to be shown | waiting: for the customer's yes | approved | no: turned down by the customer
ALTER TABLE crm_project_prospects ADD COLUMN stage TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_project_prospects ADD COLUMN note TEXT NOT NULL DEFAULT '';        -- JSON: what their website says, and why they fit
ALTER TABLE crm_project_prospects ADD COLUMN decided_at TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_project_prospects ADD COLUMN decided_by TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_pp_campaign ON crm_project_prospects (account_id, campaign_id, stage) WHERE campaign_id <> '';
