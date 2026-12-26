-- ─────────────────────────────────────────────────────────────────────────────
-- Credit: pay as you go, and AI emails past a monthly plan (docs/claude/money.md,
-- "Credit"). One credit is one US cent. Prices, packs and limits are in
-- worker/src/lib/allowances.ts; the reads and writes in worker/src/lib/credit.ts.
--
-- Additive only. Nothing reads or writes these unless the Worker's PAYG
-- variable is "on" (testing only until the owner releases it).
--
-- `subscriber` is written as in crm_usage: the workspace owner's email, or
-- `ws:<id>`. A wallet's balance is moved only by the trigger below, one ledger
-- row at a time, so the two cannot disagree.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS crm_credit_wallets (
  subscriber    TEXT PRIMARY KEY,
  balance       INTEGER NOT NULL DEFAULT 0,
  -- credits a UTC day may spend; the customer's own number
  daily_budget  INTEGER NOT NULL,
  -- until when free credit may be spent by somebody who has never paid
  free_until    TEXT,
  -- the first purchase that arrived
  paid_at       TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- Every movement, append-only. (kind, ref) names the thing it was for, so a
-- retry or a redelivered webhook writes nothing new.
--   free | gift | purchase        credit in
--   spend                         credit out (delta < 0); a delta of 0 is a
--                                 free unit counted (a reply draft)
--   back                          a spend given back: the email was not sent
--   reversal                      a purchase refunded or disputed
CREATE TABLE IF NOT EXISTS crm_credit_ledger (
  kind        TEXT NOT NULL,
  ref         TEXT NOT NULL,
  subscriber  TEXT NOT NULL,
  workspace   TEXT NOT NULL DEFAULT '',
  delta       INTEGER NOT NULL,
  what        TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  day         TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (kind, ref)
);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_subscriber ON crm_credit_ledger (subscriber, day);

CREATE TRIGGER IF NOT EXISTS trg_credit_balance AFTER INSERT ON crm_credit_ledger
BEGIN
  UPDATE crm_credit_wallets SET balance = balance + NEW.delta, updated_at = NEW.created_at WHERE subscriber = NEW.subscriber;
END;

-- Who has had the free credit: one row per thing that identifies a person or a
-- business (their address, their mailbox, their company's domain), kept only as
-- a SHA-256 hash. The primary key is the rule: a second claim on any one of them fails as a whole.
CREATE TABLE IF NOT EXISTS crm_credit_claims (
  identity    TEXT PRIMARY KEY,
  subscriber  TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS crm_credit_orders (
  id            TEXT PRIMARY KEY,
  subscriber    TEXT NOT NULL,
  workspace     TEXT NOT NULL,
  credits       INTEGER NOT NULL,
  amount_cents  INTEGER NOT NULL,
  currency      TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending',  -- pending | paid | held | reversed
  session_id    TEXT NOT NULL DEFAULT '',
  payment_ref   TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL,
  paid_at       TEXT
);
CREATE INDEX IF NOT EXISTS idx_credit_orders_payment ON crm_credit_orders (payment_ref);
CREATE INDEX IF NOT EXISTS idx_credit_orders_subscriber ON crm_credit_orders (subscriber, created_at);
