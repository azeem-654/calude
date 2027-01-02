-- ─────────────────────────────────────────────────────────────────────────────
-- People the supplier has already told us about, kept so that nobody is paid for
-- twice (docs/CLIENT-FINDER-PLAN.md §7 step 10, worker/src/lib/peopleKnown.ts).
--
-- One store for the whole installation, on purpose: the supplier's terms allow
-- it, and the same company is a fit for many customers. It holds no customer's
-- id, so nothing in it says who was looking for whom.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS crm_people_known (
  domain     TEXT NOT NULL,                -- the company's
  who        TEXT NOT NULL,                -- first and last name, plain: one row a person
  name       TEXT NOT NULL,
  role       TEXT NOT NULL DEFAULT '',
  profile    TEXT NOT NULL DEFAULT '',
  email      TEXT NOT NULL DEFAULT '',
  state      TEXT NOT NULL DEFAULT '',     -- '' never looked for | found | none | bounced
  seen_at    TEXT NOT NULL DEFAULT '',     -- when the supplier last said they work there
  looked_at  TEXT NOT NULL DEFAULT '',     -- when their address was last looked for
  PRIMARY KEY (domain, who)
);
CREATE INDEX IF NOT EXISTS idx_people_known_email ON crm_people_known (email) WHERE email <> '';

-- Which jobs were asked about at a company, so an empty answer is not paid for again either.
CREATE TABLE IF NOT EXISTS crm_people_asked (
  domain     TEXT NOT NULL,
  jobs       TEXT NOT NULL,
  at         TEXT NOT NULL,
  PRIMARY KEY (domain, jobs)
);
