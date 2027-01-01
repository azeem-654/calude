-- ─────────────────────────────────────────────────────────────────────────────
-- Answers for the client finder (docs/CLIENT-FINDER-PLAN.md §7 step 5,
-- worker/src/lib/clientReplies.ts): one conversation a person, what we answered,
-- and how a business workspace wants its answers written.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS crm_client_talks (
  prospect_id TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  project_id  TEXT NOT NULL,
  campaign_id TEXT NOT NULL DEFAULT '',
  user_email  TEXT NOT NULL DEFAULT '',     -- who is told
  -- '' not read yet | hot | question | later | person | no | other | stop | auto
  sort        TEXT NOT NULL DEFAULT '',
  why         TEXT NOT NULL DEFAULT '',
  open        INTEGER NOT NULL DEFAULT 1,   -- waits for an answer
  seen_at     TEXT NOT NULL DEFAULT '',
  last_id     TEXT NOT NULL,                -- their last message (crm_client_replies)
  last_at     TEXT NOT NULL,
  draft       TEXT NOT NULL DEFAULT '',
  draft_kind  TEXT NOT NULL DEFAULT '',     -- answer | nudge
  used        TEXT NOT NULL DEFAULT '[]',   -- the facts it uses, as they were then
  gap         TEXT NOT NULL DEFAULT '',     -- what they ask that no fact answers
  wait_why    TEXT NOT NULL DEFAULT '',     -- why it does not go by itself, when it could have
  auto_at     TEXT NOT NULL DEFAULT '',     -- when the draft goes by itself; '' never
  nudge_at    TEXT NOT NULL DEFAULT '',
  nudged      INTEGER NOT NULL DEFAULT 0,
  job         TEXT NOT NULL DEFAULT '',     -- read: to be sorted and answered in draft
  lease       TEXT NOT NULL DEFAULT '',
  tries       INTEGER NOT NULL DEFAULT 0,
  error       TEXT NOT NULL DEFAULT '',
  told        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_client_talks_list ON crm_client_talks (account_id, project_id, open, last_at);
CREATE INDEX IF NOT EXISTS idx_client_talks_job ON crm_client_talks (lease) WHERE job <> '';
CREATE INDEX IF NOT EXISTS idx_client_talks_auto ON crm_client_talks (auto_at) WHERE auto_at <> '';
CREATE INDEX IF NOT EXISTS idx_client_talks_nudge ON crm_client_talks (nudge_at) WHERE nudge_at <> '';

CREATE TABLE IF NOT EXISTS crm_client_answers (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  project_id  TEXT NOT NULL,
  campaign_id TEXT NOT NULL DEFAULT '',
  prospect_id TEXT NOT NULL,
  reply_id    TEXT NOT NULL,                -- the message it answers
  kind        TEXT NOT NULL,                -- you | auto | nudge
  to_email    TEXT NOT NULL,
  subject     TEXT NOT NULL,
  body        TEXT NOT NULL,
  files       TEXT NOT NULL DEFAULT '[]',   -- names only: they went with the email and are not kept
  status      TEXT NOT NULL,                -- ready | sending | sent | unsure | failed | stopped
  error       TEXT NOT NULL DEFAULT '',
  due_at      TEXT NOT NULL,
  tries       INTEGER NOT NULL DEFAULT 0,
  mailbox_id  TEXT NOT NULL,
  message_id  TEXT NOT NULL DEFAULT '',
  sent_at     TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
-- What goes by itself goes once, whatever two runs do at the same moment.
CREATE UNIQUE INDEX IF NOT EXISTS idx_client_answers_once ON crm_client_answers (reply_id, kind) WHERE kind <> 'you';
CREATE INDEX IF NOT EXISTS idx_client_answers_person ON crm_client_answers (account_id, prospect_id, created_at);
CREATE INDEX IF NOT EXISTS idx_client_answers_due ON crm_client_answers (status, due_at);
CREATE INDEX IF NOT EXISTS idx_client_answers_ref ON crm_client_answers (message_id) WHERE message_id <> '';

CREATE TABLE IF NOT EXISTS crm_client_reply_rules (
  project_id  TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  rules       TEXT NOT NULL DEFAULT '{}',   -- instructions, booking link, automatic, delay, nudge, copies
  facts       TEXT NOT NULL DEFAULT '[]',
  facts_at    TEXT NOT NULL DEFAULT '',     -- when the website was last read for them
  updated_at  TEXT NOT NULL
);

ALTER TABLE crm_client_replies ADD COLUMN files TEXT NOT NULL DEFAULT '[]';
