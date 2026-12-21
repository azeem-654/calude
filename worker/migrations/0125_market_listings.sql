-- The Marketplace monitor (routes/marketplace.ts, lib/marketCheck.ts).
--
-- A customer's own listings on marketplaces (Amazon, eBay, Etsy, AutoTrader,
-- Daraz…), each read from its public page once a day: is it live, what price
-- does the page show, is it in stock. Only the public page is read, from a
-- fixed list of marketplace sites; nothing signs in anywhere, and a page that
-- refuses an automatic read is recorded as refused, never guessed.

CREATE TABLE IF NOT EXISTS crm_market_listings (
  id               TEXT PRIMARY KEY,
  account_id       TEXT NOT NULL,
  -- the business workspace it belongs to (crm_projects.id); '' = none chosen
  project_id       TEXT NOT NULL DEFAULT '',
  marketplace      TEXT NOT NULL,            -- 'amazon' | 'ebay' | 'etsy' | … (from the address)
  url              TEXT NOT NULL,
  label            TEXT NOT NULL DEFAULT '',  -- the customer's own name for it
  my_price_cents   INTEGER NOT NULL DEFAULT 0, -- the price they mean it to have; 0 = not said
  currency         TEXT NOT NULL DEFAULT '',
  -- unchecked | live | price_changed | out_of_stock | gone | refused | unreadable
  status           TEXT NOT NULL DEFAULT 'unchecked',
  seen_title       TEXT NOT NULL DEFAULT '',
  seen_price_cents INTEGER,                  -- null when the page did not show one
  seen_currency    TEXT NOT NULL DEFAULT '',
  availability     TEXT NOT NULL DEFAULT '',
  note             TEXT NOT NULL DEFAULT '',  -- the last check in words
  checked_at       TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_market_listings_acct ON crm_market_listings (account_id, project_id);
CREATE INDEX IF NOT EXISTS idx_market_listings_due ON crm_market_listings (checked_at);

-- Every check, for the price line and "what changed when". Trimmed to the
-- last 60 per listing on insert.
CREATE TABLE IF NOT EXISTS crm_market_checks (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  listing_id   TEXT NOT NULL,
  account_id   TEXT NOT NULL,
  at           TEXT NOT NULL,
  status       TEXT NOT NULL,
  price_cents  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_market_checks_listing ON crm_market_checks (listing_id, at);
