-- Web phones (docs/claude/platform.md, "Web phones"): a journey whose two
-- phones are web pages rather than numbers on the telephone network. `line` is
-- '' for real phones and 'web' for these. Each side's page is opened by its
-- own unguessable link; the token is the permission, and it stops working
-- three days after the journey was made (lib/webLine.ts).
ALTER TABLE crm_journeys ADD COLUMN line TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_journeys ADD COLUMN owner_line TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_journeys ADD COLUMN customer_line TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_journeys_owner_line ON crm_journeys (owner_line) WHERE owner_line != '';
CREATE INDEX IF NOT EXISTS idx_journeys_customer_line ON crm_journeys (customer_line) WHERE customer_line != '';
