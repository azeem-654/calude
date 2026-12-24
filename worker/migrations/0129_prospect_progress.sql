-- What each prospect's progress is read from (lib/prospectProgress.ts).

-- The delivery log is kept for 30 days. A prospect's "emails sent" must not
-- shrink when a month is up, so what is about to be deleted is counted first
-- (lib/deliveryLog.ts dropSends). Only for addresses that are somebody's
-- prospect: this is their history, not a second log.
CREATE TABLE IF NOT EXISTS crm_email_totals (
  account_id TEXT NOT NULL,
  recipient  TEXT NOT NULL,
  source_id  TEXT NOT NULL DEFAULT '',   -- the workflow, campaign or sequence that wrote to them
  sent       INTEGER NOT NULL DEFAULT 0,
  first_at   TEXT NOT NULL DEFAULT '',
  last_at    TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (account_id, recipient, source_id)
);

-- The prospect a customer journey was started from, when it was started from
-- one. Others are matched by email or phone as they are read.
ALTER TABLE crm_journeys ADD COLUMN prospect_id TEXT NOT NULL DEFAULT '';

-- "Has this address written back?" asked for a whole workspace of prospects at once.
CREATE INDEX IF NOT EXISTS idx_hosted_messages_from ON crm_hosted_messages (account_id, lower(from_addr));
CREATE INDEX IF NOT EXISTS idx_reply_drafts_from ON crm_reply_drafts (account_id, lower(to_email));
CREATE INDEX IF NOT EXISTS idx_pp_account_email ON crm_project_prospects (account_id, email);
