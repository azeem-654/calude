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
| 3 | Price | Estimating engine + rate library ✅, design jobs with engineer sign-off (name, PEC no., drawing version) ✅ | Owner/engineer: the rates and steel allowances |
| 4 | Sell | Quotation PDF (supply vs erection tax lines, validity, versions) ✅, approval rules ✅, online acceptance ✅ + contract, follow-up reminders | Owner: margin/discount/value limits (the spec's are suggestions) |
| 5 | Deliver and collect | Project tracker ✅, supervisor phone view ✅, client portal ✅, PKR milestone billing with bank/Raast matching ✅; completion certificate and handover extras | A Pakistani gateway, for card/wallet links only |
| 6 | Scale | Subcontractor work orders and retention, construction KPIs, Protron actions | — |

Order inside this session: **R1a → R3 (estimating; blocker-free and the core
of pricing) → R1b (WhatsApp) → R3 design jobs → R4 → R5 → R6.** Release 3
goes ahead of WhatsApp because WhatsApp cannot be proved end to end until the
owner connects Meta, while estimating can be.

## Ledger

| Date | Release | Built | Checked |
|---|---|---|---|
| 2026-12-12 | R5 | **Project tracker** (`/project-tracker`, menu *Sales*, `construction` in the incubator; migration 0118; `routes/siteProjects.ts`, `lib/sitework.ts`, `lib/sitePdf.ts`). The client's **acceptance starts the project** (once per quote; a failure never undoes the acceptance, and accepted quotes with no project can be started by hand): stages from Settings or the spec's eight, one invoice per quote milestone **to the rupee** (supply, services and both taxes split in the quote's proportions, the last taking the rounding, so every part adds up to the quote). **Invoices** numbered INV-YYYY-NNNN, raised at the start, when a chosen stage is done, or by hand; **never issued without a way to pay** (bank account with title, or Raast ID — Settings → *Payments*, IBAN checked); due after the owner's days (blank = on issue); PDF on the letterhead titled "Invoice", not "Sales Tax Invoice" (FBR rules not claimed); sent by email (PDF) and WhatsApp; cancel = void + a fresh unissued copy. **Payment gate** (spec, on by default): an unpaid invoice holds the stage after the one that raised it and every later stage. **Payments**: recorded by hand; a **CSV bank statement** (header found below the bank's preamble, credits only, day-first dates, re-uploads deduplicated by line hash) where a line naming the invoice AND paying exactly what is owed counts by itself and anything less certain waits; a **client's receipt** from the portal is a claim a person confirms; counting is once only (status in the WHERE); each payment sends a receipt PDF. **Supervisor** (the login in Settings, or per project): stages and photos only, no money anywhere (stage says "waiting for a payment"; activity filtered); photos shrunk to 1600 px JPEG in the browser (HEIC becomes JPEG), stamped with the server's time and the phone's location (± metres) or "no location". **Client updates**: stage done → email + WhatsApp text + up to 5 photos inside 24 h, else the owner's update template with the portal link, else "not sent" with why; photos uploaded mid-stage go within five minutes (cron); reminders on the due date, +3, +7 (once each, a missed run sends only the latest); a weekly note when nothing was sent for 7 days. **Client portal** `/c/<token>` (`/api/site-portal.php`): progress, photos with time and map link, accepted quotation PDF, approved drawing, issued invoices and receipts, how to pay, receipt upload (JPEG/PNG/PDF by bytes, 10 MB, rate-limited); no cost or margin. WhatsApp picture messages added to the one sender (`sendWhatsApp`, same window and STOP rules). **Not yet**: completion certificate, review request, referral offer and the 6-month maintenance reminder at handover; the contract document (the portal offers the accepted quotation); a Pakistani gateway for card/wallet links; reading amounts from receipt photos (a person reads them). **On testing**: Meta cannot fetch photo links through the password lock, so pictures do not reach WhatsApp there — exempting `/api/site-portal.php?photo=` from the lock is the owner's call. | `test:sitework` 35/35 (splits to the rupee, gate, statement parsing, matching, PDFs); `test:projects` 82/82 (real Worker: acceptance → project, no invoice without a way to pay, supervisor sees no money, gate holds and every later stage, statement auto-count and dedupe, receipt claim → confirm once, photos with location, Dispatch raises the next invoice, cron sends queued photos and reminders once, void, another workspace); `test:security` 464/464 fresh D1 (+20); `test:forms` all passed (IBAN, account title, supervisor email, statement); `test:construction` 88/88, `test:whatsapp` 41/41, `test:quotes` 48/48, `test:estimating` 29/29; real app at 390 and 1280 as owner, supervisor and client (no overflow, no page errors) |
| 2026-12-12 | R3 + R4 | **Design reviews** (`/design-reviews`) and **Quotations** (`/quotations`), menu *Sales*, `construction` in the incubator; migration 0117. **Construction settings** (Estimating → Settings; `lib/construction.ts` cleanSettings): letterhead with NTN/STRN, the engineer (name, PEC no., login email), the reviewer, sales tax on goods and on services (blank stops quotes — never assumed), validity (spec default 10 days), default margin, milestones (must total 100%), scope/exclusions/terms, the owner's own Urdu summary, a WhatsApp quote template, automatic quotes, and the approval limits. **Design jobs** (`routes/designJobs.ts`): a saved estimate goes to the engineer and is locked; drawings (PDF, DWG, DXF, IFC, STAAD, ZIP, PNG/JPEG by their bytes, 25 MB, R2 under `construction/`) by version; only the engineer's login approves (final weight required, a drawing in the current version required) or sends back (note required); approval stores name, PEC, login, time, drawing version, and the BOQ re-priced on the final weight from the estimate's stored rates (`estimate(…, { steelKg })`). **Quotations** (`routes/quotes.ts`): only from an approved design; margin is a share of the price, discount off the price, supply (goods tax) and erection/crane (services tax) split, milestones to the rupee; numbered Q-YYYY-NNNN with versions as rows; Send runs the limits (none set = held), a held quote is released only by the reviewer or the owner; delivery by email with the PDF attached (lib/deliver) and WhatsApp (24-hour text, else the chosen template, via the shared `sendWhatsApp`, so STOP holds); no channel = "approved, not delivered" with the link to share. **PDF** (`lib/pdf.ts`, `lib/quotePdf.ts`): written by the Worker with the built-in Helvetica, a few KB, Urdu stays on the web page. **Client's link** `/q/<token>` (`/api/quote-view.php`): newest sent version only, no cost or margin, PDF and approved drawing (PDF/picture only) downloads, accept (name + tick; time, IP, browser recorded; refused when expired, superseded or twice), ask a question, ask for a call — each tells the business by email. Automatic quote on approval when switched on. **Not yet**: the contract document, follow-up reminders (days 1, 3, 7, 14, 30), moving the deal's pipeline stage, a WhatsApp alert to the reviewer outside 24 hours (needs a template). | `test:quotes` 48/48 (hand-worked price, rules, PDF structure and contents); `test:construction` 88/88 (real Worker: every role, every refusal, held → released → link → accept, expiry, versions, auto-quote, another workspace); `test:security` 444/444 fresh D1; `test:forms`; `test:whatsapp` 41/41 after the send refactor; real app at 1280 and 390 (no overflow, no page errors) |
| 2026-12-12 | R1 (WhatsApp) | **WhatsApp Business channel** on Meta's official Cloud API, per workspace (`whatsapp` in the incubator; `docs/claude/platform.md` → WhatsApp): Settings card (encrypted token and app secret, Check with Meta, Sync templates, which pipeline stage new enquiries land on), signed webhook (contact + Inbox thread + deal; retries deduped), consent (STOP / "band karo" / بند کرو), sending with the 24-hour rule, approved templates only, marketing only with a recorded opt-in, and an Inbox reply box that offers templates outside 24 hours. **Not yet**: the workflow node, saving photos and documents, templates made in the app. | `test:whatsapp` 41/41 (plays Meta: signatures, two claimants, retries, STOP, every refusal, another workspace); `test:security`; typecheck |
| 2026-12-12 | R3 (estimating) | **Estimating** (`/estimating`, menu *Sales → Estimating*, `construction` in the incubator; hidden at start for every other business type). Engine `worker/src/lib/estimating.ts`: seven presets (portal frame PEB, truss shed, poultry shed, cantilever canopy, mezzanine, round and rectangular tanks); geometry → frames, rise, roof/wall sheeting, purlin and girt runs; steel = floor m² × the engineer's kg/m² (+ crane) + purlins/girts × kg/m, or tank plate areas × thickness × 7,850; BOQ lines for steel, fabrication, paint, consumables (%), erection, sheeting, deck, crane days, transport trips by city. **No built-in rates or allowances**: a missing one leaves its line unpriced and named. Rate library per workspace (`crm_estimate_rates`, every value dated by the server when it changes). Saved estimates (`crm_estimates`, migration 0115) keep the library they were priced with and are re-priced on the server on save; a client login reads only. Route `/api/estimates.php`. | `test:estimating` 29/29 (hand-worked PEB and tank, determinism, rate change, nothing invented); `test:security` 417/417 fresh D1 (B reaches none of A's rates or estimates; a sent total is ignored); `test:forms` (name and sizes refusals on their boxes); real app at 1280 and 390 |
| 2026-12-12 | R1a | *Construction* in the sign-up questions and Settings → Features (people are "clients", the quick Add form asks the site address, the booking page starts as a 60-minute **Site visit** at the client's site, menus start without funnels, blog, video and the shop); the answer records `construction` on the workspace. **Steel construction** snapshot v1: 12 stages from New to Handed over plus Nurture and Lost, 11 deal fields (building type, length, span, eave height, city, site address, timeline, budget band, land ready, decision maker, lead score). | `test:snapshots` |

## Open questions for the owner

- The approval thresholds (minimum margin, maximum discount, auto-send cap,
  blocked cities) — Estimating → Settings asks; until set, every quote waits
  for a person.
- The two sales tax rates (goods; services and its province) — quotes stay
  off until both are entered.
- Which Pakistani gateway (JazzCash, Easypaisa, PayFast, Safepay) — after
  checking which lets a sub-account use its own merchant account.
- Bank account / Raast ID and days to pay for milestone invoices; the site
  supervisor's login; whether to keep the stop-work rule on.
- Whether Meta may fetch site photos through the testing password lock
  (an exemption for `/api/site-portal.php?photo=` only), or wait for live.
- The engineer's name and PEC number for sign-off, and who the reviewer is.
- Tender monitoring (PPRA, e-PADS) as a daily finder: later, if wanted.
