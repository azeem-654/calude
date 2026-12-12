# Construction: the build plan and ledger

The owner asked (2026-12-12, from another session, with the spec
**"Protected Central: Feature Spec for Al-Azeem Engineering"** —
claude.ai/artifact/496M6epQJ8Rs4hA7T3rPvU) for the features that run
**Al-Azeem Engineering Concern**: pre-engineered buildings, sheds, tanks and
fabrication across Pakistan, from first enquiry to handover, with the owner
touching nothing day to day. Two people stay in the loop by design: the
**registered engineer** (approves every design before a quote) and the **site
supervisor** (photos, stage done).

This file is the plan, the decisions, and the ledger of what is built. Update
the ledger in the same commit as the work.

## Decisions (made while planning — say so if any is wrong)

- **Everything construction is in the incubator first** (`docs/INCUBATOR.md`,
  `REHEARSING` in `src/services/features.ts`): on testing, off on live, until
  the owner tries it on testing and releases it. Nothing here changes what
  today's customers see on live.
- **Construction data gets its own tables**, not `crm_projects` (those are
  marketing projects — business workspaces). Every table carries
  `account_id`; every route checks the workspace with `workspaceAccess`; every
  upsert by id is scoped; `test:security` is extended per route.
- **The estimating engine is pure code** in `worker/src/lib/estimating.ts`,
  imported by the app for the live preview and by the Worker for anything
  saved or sent. Same inputs + same rates = same BOQ. A saved estimate keeps
  the rates it used, so changing a rate changes new estimates only, never a
  sent quote.
- **No invented figures.** The engine computes geometry (areas, frame count,
  member run lengths) and physics (steel at 7,850 kg/m³). Every *rate* and
  every *allowance* (kg of steel per m² of a PEB, purlin spacing, plate
  thickness) is the owner's or the engineer's number in the rate library. A
  line whose rate is not set says "needs your rate", not a guess. Every result
  is labelled **"Preliminary — needs engineer approval"**.
- **Installs stay the owner's.** Choosing *Construction* at sign-up records the
  industry on the workspace ("asked for construction" in Industry snapshots);
  the owner installs the **Steel construction** snapshot (pipeline + deal
  fields). The rule that only the owner installs a snapshot is unchanged.
- **Money stays in its pots.** Milestone invoices are the subscriber's *own*
  customers paying them — the storefront pot, never `routes/billing.ts`.
  Stripe does not serve Pakistan; bank transfer and Raast (manual, matched)
  come first, a Pakistani gateway adapter in `lib/payments` only after the
  owner picks a provider and its merchant terms are checked.
- **WhatsApp only through the official Cloud API**, per workspace, the token
  encrypted at rest and never returned to a browser; the inbound webhook
  refuses anything without a valid Meta signature. Until a workspace connects
  Meta it says "not connected" — nothing pretends to send.

## Releases (the spec's build order)

| # | Release | What | Blocked on |
|---|---|---|---|
| 1 | Capture and reply | Construction business type ✅, Steel construction snapshot ✅, WhatsApp channel ✅ (inbox, contacts, deals, templates, consent), Meta/Google lead presets, WhatsApp workflow node, saving WhatsApp media | Owner: a Meta app + WhatsApp Business number |
| 2 | Qualify | AI calling live with Urdu, inbound lead scoring, Site visit / video survey booking types | AI calls are testing-only; a Pakistani or local-presence number |
| 3 | Price | Estimating engine + rate library ✅, design jobs with engineer sign-off (name, PEC no., drawing version) | Owner/engineer: the rates and steel allowances |
| 4 | Sell | Quotation PDF (supply vs erection tax lines, validity, versions), approval rules, online acceptance + contract | Owner: margin/discount/value limits (the spec's are suggestions) |
| 5 | Deliver and collect | Project tracker, supervisor phone view, client portal, PKR milestone billing with bank/Raast matching | A Pakistani gateway, for card/wallet links only |
| 6 | Scale | Subcontractor work orders and retention, construction KPIs, Protron actions | — |

Order inside this session: **R1a → R3 (estimating; blocker-free and the core
of pricing) → R1b (WhatsApp) → R3 design jobs → R4 → R5 → R6.** Release 3
goes ahead of WhatsApp because WhatsApp cannot be proved end to end until the
owner connects Meta, while estimating can be.

## Ledger

| Date | Release | Built | Checked |
|---|---|---|---|
| 2026-12-12 | R1 (WhatsApp) | **WhatsApp Business channel** on Meta's official Cloud API, per workspace (`whatsapp` in the incubator; `docs/claude/platform.md` → WhatsApp): Settings card (encrypted token and app secret, Check with Meta, Sync templates, which pipeline stage new enquiries land on), signed webhook (contact + Inbox thread + deal; retries deduped), consent (STOP / "band karo" / بند کرو), sending with the 24-hour rule, approved templates only, marketing only with a recorded opt-in, and an Inbox reply box that offers templates outside 24 hours. **Not yet**: the workflow node, saving photos and documents, templates made in the app. | `test:whatsapp` 41/41 (plays Meta: signatures, two claimants, retries, STOP, every refusal, another workspace); `test:security`; typecheck |
| 2026-12-12 | R3 (estimating) | **Estimating** (`/estimating`, menu *Sales → Estimating*, `construction` in the incubator; hidden at start for every other business type). Engine `worker/src/lib/estimating.ts`: seven presets (portal frame PEB, truss shed, poultry shed, cantilever canopy, mezzanine, round and rectangular tanks); geometry → frames, rise, roof/wall sheeting, purlin and girt runs; steel = floor m² × the engineer's kg/m² (+ crane) + purlins/girts × kg/m, or tank plate areas × thickness × 7,850; BOQ lines for steel, fabrication, paint, consumables (%), erection, sheeting, deck, crane days, transport trips by city. **No built-in rates or allowances**: a missing one leaves its line unpriced and named. Rate library per workspace (`crm_estimate_rates`, every value dated by the server when it changes). Saved estimates (`crm_estimates`, migration 0115) keep the library they were priced with and are re-priced on the server on save; a client login reads only. Route `/api/estimates.php`. | `test:estimating` 29/29 (hand-worked PEB and tank, determinism, rate change, nothing invented); `test:security` 417/417 fresh D1 (B reaches none of A's rates or estimates; a sent total is ignored); `test:forms` (name and sizes refusals on their boxes); real app at 1280 and 390 |
| 2026-12-12 | R1a | *Construction* in the sign-up questions and Settings → Features (people are "clients", the quick Add form asks the site address, the booking page starts as a 60-minute **Site visit** at the client's site, menus start without funnels, blog, video and the shop); the answer records `construction` on the workspace. **Steel construction** snapshot v1: 12 stages from New to Handed over plus Nurture and Lost, 11 deal fields (building type, length, span, eave height, city, site address, timeline, budget band, land ready, decision maker, lead score). | `test:snapshots` |

## Open questions for the owner

- The approval thresholds (minimum margin, maximum discount, auto-send cap,
  blocked cities) — the spec's numbers are suggestions; the app will ask.
- Which Pakistani gateway (JazzCash, Easypaisa, PayFast, Safepay) — after
  checking which lets a sub-account use its own merchant account.
- The engineer's name and PEC number for sign-off, and who the reviewer is.
- Tender monitoring (PPRA, e-PADS) as a daily finder: later, if wanted.
