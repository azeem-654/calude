-- Office mode and AI staff (docs/claude/office.md; prices in lib/allowances.ts).
--
-- Everything is the subscriber's: the person who pays, a workspace owner's
-- email, as for plan allowances. Staff work *for* one of their workspaces
-- (account_id) but are hired, billed and fired by the subscriber.

-- One office per subscriber. `office_plan` / `caller_plan` are what is in
-- force (paid for, or the trial's); `wanted_*` is what the owner picked and
-- has not paid for yet; `next_*` is a downsize (or a switch between monthly
-- and yearly) that takes effect at the period end. '' means none (no rental is the free one-workspace office).
CREATE TABLE IF NOT EXISTS crm_office (
  subscriber      TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL,
  office_plan     TEXT NOT NULL DEFAULT '',
  caller_plan     TEXT NOT NULL DEFAULT '',
  wanted_office   TEXT NOT NULL DEFAULT '',
  wanted_caller   TEXT NOT NULL DEFAULT '',
  next_office     TEXT,
  next_caller     TEXT,
  next_interval   TEXT,
  currency        TEXT NOT NULL DEFAULT 'USD',
  interval        TEXT NOT NULL DEFAULT 'month',
  time_zone       TEXT NOT NULL DEFAULT '',
  period_start    TEXT,
  period_end      TEXT,
  summary_on      TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

-- Each AI employee. status: interview (a sample task, not hired) → unpaid
-- (hired, its bill not paid yet) → working; paused (the owner's Pause — the
-- salary continues), on_leave (its bill went unpaid: nothing deleted),
-- leaving (fired: works to leaves_at, the period end) → gone.
CREATE TABLE IF NOT EXISTS crm_staff (
  id            TEXT PRIMARY KEY,
  subscriber    TEXT NOT NULL,
  account_id    TEXT NOT NULL,
  role          TEXT NOT NULL,
  name          TEXT NOT NULL,
  look          INTEGER NOT NULL DEFAULT 0,
  desk          INTEGER NOT NULL DEFAULT 0,
  hours         TEXT NOT NULL DEFAULT '09:00-17:00',
  manager_id    TEXT,
  status        TEXT NOT NULL,
  trial         INTEGER NOT NULL DEFAULT 0,
  paid_through  TEXT,
  next_role     TEXT,
  leaves_at     TEXT,
  sample        TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_staff_subscriber ON crm_staff (subscriber, status);

-- A task given to a staff member, by the owner or by their manager. The
-- output is a draft: anything that would leave the app waits for the owner
-- (status 'waiting' → 'approved'), and the staff never send it themselves.
CREATE TABLE IF NOT EXISTS crm_staff_tasks (
  id           TEXT PRIMARY KEY,
  staff_id     TEXT NOT NULL,
  subscriber   TEXT NOT NULL,
  account_id   TEXT NOT NULL,
  title        TEXT NOT NULL,
  by_whom      TEXT NOT NULL DEFAULT 'owner',
  status       TEXT NOT NULL DEFAULT 'queued',
  output       TEXT NOT NULL DEFAULT '',
  units        INTEGER NOT NULL DEFAULT 0,
  error        TEXT NOT NULL DEFAULT '',
  tries        INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  started_at   TEXT,
  done_at      TEXT,
  decided_at   TEXT
);
CREATE INDEX IF NOT EXISTS idx_staff_tasks_staff ON crm_staff_tasks (staff_id, created_at);
CREATE INDEX IF NOT EXISTS idx_staff_tasks_queue ON crm_staff_tasks (status, created_at);

-- A staff member's work allowance, counted once per thing made (the task id
-- and unit), per calendar month (UTC) like the plan meters.
CREATE TABLE IF NOT EXISTS crm_staff_work (
  staff_id    TEXT NOT NULL,
  ref         TEXT NOT NULL,
  unit        TEXT NOT NULL,
  units       INTEGER NOT NULL DEFAULT 1,
  period      TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (staff_id, ref, unit)
);

-- Talk with a staff member, and what managers raise (summaries, alerts).
CREATE TABLE IF NOT EXISTS crm_staff_messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id    TEXT NOT NULL,
  subscriber  TEXT NOT NULL,
  who         TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'chat',
  body        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_staff_messages ON crm_staff_messages (staff_id, id);

-- The one monthly bill: rent, salaries and the caller plan together.
-- amount is in the currency's own unit — US cents, or whole rupees (PayFast
-- takes whole rupees) — computed on the server from the plan table, never
-- taken from a request. kind: first | change | renewal. A bill moves
-- open → paid once (status in the WHERE), however it is paid.
CREATE TABLE IF NOT EXISTS crm_office_bills (
  id            TEXT PRIMARY KEY,
  subscriber    TEXT NOT NULL,
  account_id    TEXT NOT NULL,
  kind          TEXT NOT NULL,
  currency      TEXT NOT NULL,
  interval      TEXT NOT NULL DEFAULT 'month',
  amount        INTEGER NOT NULL,
  lines         TEXT NOT NULL,
  period_start  TEXT NOT NULL,
  period_end    TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'open',
  due_at        TEXT NOT NULL,
  reminded_at   TEXT,
  paid_at       TEXT,
  paid_via      TEXT,
  pay_ref       TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_office_bills ON crm_office_bills (subscriber, status);

-- PayFast baskets for office bills, on the operator's own Protected Central
-- merchant account (crm_install_providers kind 'payfast_platform') — never a
-- workspace's crm_payfast_config, which is the construction invoices' own.
CREATE TABLE IF NOT EXISTS crm_office_baskets (
  id              TEXT PRIMARY KEY,
  bill_id         TEXT NOT NULL,
  amount          INTEGER NOT NULL,
  mode            TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending',
  transaction_id  TEXT NOT NULL DEFAULT '',
  err_code        TEXT NOT NULL DEFAULT '',
  err_msg         TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL,
  settled_at      TEXT
);
