-- A sub-account's details (name, business, contact, plan, status, parent) on
-- the server, beside the row that already says who owns it and counts it.
--
-- They used to live only in the browser that created them (crm_subaccounts),
-- so a second browser, a phone or an incognito window showed an Agency
-- dashboard without them — while the server still counted them against the
-- plan, leaving a slot the customer could neither see nor free (AppSumo
-- review, 2026-11). JSON rather than columns: it is read and written whole,
-- by its owner only, and never queried by field.
ALTER TABLE crm_workspaces ADD COLUMN profile TEXT NOT NULL DEFAULT '';
