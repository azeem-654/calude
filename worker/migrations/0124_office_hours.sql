-- Office mode, part two (docs/claude/office.md): working hours and overtime,
-- approved drafts placed in their module, weekly growth ideas, and the
-- renewal invoice by WhatsApp.
--
-- Working hours used are rows of crm_staff_work with unit 'work_min' (one row
-- per AI call, keyed by its ref, so a retry counts once) — no new table.

-- Overtime bought for one staff member: added to their hours for the
-- calendar month (period, as crm_staff_work) it was paid in. One row per
-- paid bill, so a webhook delivered twice adds the hours once.
CREATE TABLE IF NOT EXISTS crm_staff_overtime (
  bill_id     TEXT PRIMARY KEY,
  staff_id    TEXT NOT NULL,
  subscriber  TEXT NOT NULL,
  period      TEXT NOT NULL,
  hours       INTEGER NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_staff_overtime ON crm_staff_overtime (staff_id, period);

-- The month (YYYY-MM) the owner was last asked to add overtime for this
-- staff member, so running out asks once, not on every task.
ALTER TABLE crm_staff ADD COLUMN hours_asked TEXT NOT NULL DEFAULT '';

-- Where an approved draft was put in the app ("Saved as a draft campaign"),
-- as JSON {label, route}; '' when it stays on the staff page.
ALTER TABLE crm_staff_tasks ADD COLUMN placed TEXT NOT NULL DEFAULT '';

-- The customer's own WhatsApp number for office bill reminders ('' = none),
-- and the Monday (local date) the manager last sent growth ideas.
ALTER TABLE crm_office ADD COLUMN whatsapp TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_office ADD COLUMN ideas_on TEXT NOT NULL DEFAULT '';

-- What happened to a renewal invoice's WhatsApp reminder: '' not tried,
-- 'sent', or the reason it was not sent.
ALTER TABLE crm_office_bills ADD COLUMN wa_status TEXT NOT NULL DEFAULT '';
