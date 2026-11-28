# API, webhooks, Google Sheets, sub-account usage and AI — audit and plan

2026-11-28, after the AppSumo Tier 2 review (saga8700). Findings are from the
code as it stands on `staging`; competitor notes are from public help pages.

## 1. What sub-accounts get today (audit)

**Sub-accounts do not get their own allowance. They share the buyer's.**
Every meter (AI credits, social posts, articles, AI emails, prospects, hosted
emails, video) is counted across *every workspace the buyer owns*
(`IN_WORKSPACES` in `worker/src/lib/allowanceStore.ts`). The tier only changes
the size of the pool and how many sub-accounts can be opened.

| Per month, shared by the buyer + all sub-accounts | Tier 1 | Tier 2 | Tier 3 |
|---|---|---|---|
| Sub-accounts | 1 | 5 | 15 |
| AI credits (`ai_requests`) | 1,000 | 2,500 | 5,000 |
| Social posts | 100 | 250 | 500 |
| Blog articles | 10 | 25 | 50 |
| AI emails | 300 | 750 | 1,500 |
| Prospects found | 300 | 750 | 1,500 |
| Hosted emails | 150 | 300 | 500 |
| Business workspaces (Autopilot) | 3 | 10 | 25 |
| Login addresses (custom domains) | 1 | 5 | 15 |

Source: `PLAN_DEFS` in `worker/src/lib/allowances.ts`; the owner can change
any number on Plans & allowances without a release.

Gaps found:

1. **Shared pool, not stated.** Tier 2's 2,500 AI credits are about 415 per
   workspace if all 5 sub-accounts plus the agency's own are used evenly. One
   busy client can use the pool up for everyone else, and nothing on the
   listing or in the app says the pool is shared. This is the next review
   waiting to happen.
2. **The agency can't split the pool.** Only the platform owner can cap a
   workspace (`capRefusal`, `lib/aiUsage.ts`: blocked / per hour / per day /
   tokens per day). An agency cannot say "Client A gets 500 credits".
3. **No per-client usage view for the agency.** The Agency dashboard counts
   contacts/deals from the browser's copy (`accountUsage`), not server meters.
4. **Own AI key still uses up credits.** A workspace can bring its own key
   (`crm_ai_config`, tried first), but `aiBudget()` takes an `ai_requests`
   unit on every call regardless. The operator pays nothing for those calls,
   yet the customer's credits go down.

## 2. How competitors do it

- **GoHighLevel**: usage is billed per sub-account through wallets. The agency
  wallet is charged first, then it can *rebill* each sub-account (pass-through
  or with a markup, or a fixed rate per AI unit), configured per AI product,
  with a Sub-Account AI Usage page. Rebilling with markup needs their top
  plan. ([rebilling & wallets](https://help.gohighlevel.com/support/solutions/articles/155000002095-rebilling-reselling-and-wallets-explained),
  [fixed-rate AI rebilling](https://help.gohighlevel.com/support/solutions/articles/155000008422-fixed-rate-rebilling-for-ai-products),
  [sub-account AI usage page](https://help.gohighlevel.com/support/solutions/articles/155000009644-sub-account-ai-usage-page))
- **GoHighLevel API**: each sub-account creates a *Private Integration* token
  (scoped to that one location, shown once) for API v2. There are outbound
  webhooks per sub-account and an inbound-webhook workflow trigger. Google
  Sheets goes through Zapier/Make/n8n or Apps Script, not a native sync.
  ([private integrations](https://ideas.gohighlevel.com/changelog/private-integrations-for-sub-accounts),
  [token docs](https://marketplace.gohighlevel.com/docs/Authorization/PrivateIntegrationsToken/))
- **AppSumo deals generally**: credit bundles per tier, often with "bring your
  own API key" for heavier use; buyers react badly when credits are cut after
  purchase. ([AppSumo AI credits](https://help.appsumo.com/article/799-understanding-ai-credits-on-appsumo))

## 3. Recommended structure

### Usage: keep one pool, let the agency divide it

Keep the pooled model. It is what the lifetime deal can afford, since the
operator pays every unit every month for good. Make it visible and controllable:

1. **Say it**: "Allowances are shared across your account and all its
   sub-accounts" on the AppSumo listing, Plan & billing and the Agency
   dashboard.
2. **Per-sub-account caps set by the agency** (optional, per meter):
   a `crm_sub_caps (account_id, meter, monthly_cap)` table, checked in
   `takeAllowance` *after* the pool check. Same door, so nothing can go
   around it.
3. **Per-client usage on the Agency dashboard** from server meters (AI credits,
   posts, emails, prospects this month), replacing the browser counts.
4. **Own key = free AI**: when the call is served by the workspace's own key,
   refund or skip the `ai_requests` unit. This is the honest pressure valve
   for heavy users, and it costs the operator nothing.
5. Later (monthly plans only, not AppSumo): GHL-style rebilling, meaning the
   agency charges a client per AI unit through its own processor
   (`routes/resell.ts` — the reseller's pot, never the operator's).

### API, webhooks and Google Sheets: one design, three doors

All of it hangs off **per-workspace API keys**, which is the GHL
Private-Integration model and fits our tenancy:

- **API keys** (Settings → API & webhooks, per business workspace): created,
  shown once, stored hashed, scoped to one workspace, revocable, with a
  `source: 'api'` stamp on everything they create. Each key carries
  read/write scopes per object (contacts, deals).
- **Public REST API** `/api/v1/contacts`, `/api/v1/deals`: create, update
  (upsert by email/phone) and get, plus list with cursor paging. Auth by
  `Authorization: Bearer`. Rate limit per key, and metered (`api_calls`) so
  it is counted before and recorded after like every other cost. A real REST
  shape rather than `.php`, because external tools expect it; it still routes
  through `ROUTES` in `worker/src/index.ts`.
- **Incoming webhook**: one secret URL per workspace (+ pipeline/stage) that
  accepts any JSON. A field-mapping screen ("AnyChat `phone` → Phone") turns it
  into a contact/deal upsert. This alone solves the reviewer's AnyChat case
  without them writing code.
- **Outgoing webhooks**: subscribe a URL to events (contact created/updated,
  deal stage changed, booking made, form submitted), signed with HMAC,
  retried with backoff from the 5-minute cron, with a delivery log.
- **Google Sheets**: start with an Apps Script template that posts new rows
  to the incoming webhook (no Google review needed, works today once the
  webhook exists). A native Google Sheets sync (OAuth, reading a sheet on the
  cron) is the second step. It needs Google's sensitive-scope verification,
  which is an owner task.
- **Zapier / Make / n8n**: once the API and webhooks exist, a Make/n8n
  template is documentation only; a Zapier app is a later listing.

Rules this must keep: every request is scoped to the key's workspace on the
server (`test:security` gets a cross-workspace case per endpoint); keys are
never returned after creation; refusals name the field; no plan numbers
outside `allowances.ts` (add `api_calls` / `webhook_deliveries` meters there,
with an AppSumo number per tier).

### Payments (PayPal, Mercado Pago)

They fit as new processors in `lib/payments` beside Stripe and Creem, one pot
at a time. A subscriber's own shop and bookings come first (most asked for),
then reseller billing. Never the operator's billing for AppSumo users, who
pay nothing monthly.

## 4. Suggested order

1. ~~Incoming webhook + field mapping + Apps Script Sheets template~~ — built
   2026-11-28 (Settings → Webhooks & Sheets; `docs/claude/platform.md`).
2. API keys + REST contacts/deals + outgoing webhooks — one session.
3. Pool wording, per-client usage view, agency caps, own-key-is-free — one
   session (touches `allowanceStore.ts`; read `docs/claude/money.md` first).
4. Native Google Sheets sync (after the owner starts Google verification).
5. PayPal for subscribers' shops/bookings.

Each is a fresh Claude Code session; paste the numbered item and this file's
path.
