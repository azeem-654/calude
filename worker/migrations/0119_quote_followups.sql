-- Quote follow-ups (docs/CONSTRUCTION-PLAN.md, Release 4; routes/quoteFollowups.ts).
--
-- On the quote row rather than a table of their own: a version has one
-- schedule, counted from its own sent_at, and the cron claims the next step
-- with `followups = ?` in the WHERE so two overlapping runs send it once.
-- `followup_stop` says why reminders ended (accepted, replied, STOP, by hand)
-- and is shown on the quote; blank = still running or never started.
ALTER TABLE crm_quotes ADD COLUMN followups INTEGER NOT NULL DEFAULT 0;
ALTER TABLE crm_quotes ADD COLUMN followup_stop TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_quotes ADD COLUMN last_followup_at TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_quotes_followup ON crm_quotes (status, followup_stop, sent_at);
