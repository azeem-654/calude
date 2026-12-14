-- PayFast (Pakistan) for milestone invoices (lib/payments/payfast.ts, routes/payfast.ts).
--
-- The subscriber's own clients paying the subscriber: the storefront pot,
-- never the operator's billing. One merchant account per workspace; the
-- Secured Key is encrypted at rest and never returned to a browser, and
-- changing any credential clears `verified_at`.
CREATE TABLE IF NOT EXISTS crm_payfast_config (
  account_id    TEXT PRIMARY KEY,
  merchant_id   TEXT NOT NULL,
  merchant_name TEXT NOT NULL,
  secured_key   TEXT NOT NULL,
  mode          TEXT NOT NULL DEFAULT 'sandbox',
  verified_at   TEXT NOT NULL DEFAULT '',
  updated_at    TEXT NOT NULL,
  updated_by    TEXT NOT NULL DEFAULT ''
);

-- One row per attempt to pay. The amount is the invoice's outstanding balance
-- read from its row when the client pressed Pay — never from a request — and
-- the token PayFast issues is bound to it. `status` moves pending → paid (or
-- failed) once, with the old status in the WHERE: a callback delivered twice,
-- or by both the server call and the buyer's return, counts once.
CREATE TABLE IF NOT EXISTS crm_payfast_baskets (
  id             TEXT PRIMARY KEY,
  account_id     TEXT NOT NULL,
  project_id     TEXT NOT NULL,
  invoice_id     TEXT NOT NULL,
  amount         INTEGER NOT NULL,
  mode           TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending',
  transaction_id TEXT NOT NULL DEFAULT '',
  err_code       TEXT NOT NULL DEFAULT '',
  err_msg        TEXT NOT NULL DEFAULT '',
  payment_id     TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  settled_at     TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_payfast_baskets_invoice ON crm_payfast_baskets (account_id, invoice_id, created_at);
