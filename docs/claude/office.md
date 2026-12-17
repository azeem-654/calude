<!-- Office mode and AI staff: read this before working on /office, AI staff, the office bill or its payments. -->

## Office mode and AI staff (since 2026-12-16, testing only)

The owner's brief is `docs/office-mode/SPEC.md` (prices are the owner's own);
the approved 3D preview is `docs/office-mode/office-mode-v5.html`. Incubated as
**`office-mode`** (`src/services/features.ts`, docs/INCUBATOR.md) and switched
on on the server only where `OFFICE_MODE=on` (staging's vars in
`wrangler.jsonc`): every action but `catalogue` answers `code: 'office_off'`
without it, so live takes no money for it even by a request that skips the menu.

### What it is

- **Office rental** by workspaces (3 / 10 / 15), **a salary per AI employee**
  (manager, receptionist, email marketer, social media manager, accounts,
  graphics designer, video editor — each with a monthly work allowance) and a
  separate **sales caller plan** (call minutes). All add-ons on any paid plan;
  no rental is a free one-workspace office. Prices, allowances and the trial's
  numbers are `OFFICE_PLANS`, `STAFF_ROLES`, `CALLER_PLANS`, `OFFICE_TRIAL` in
  `worker/src/lib/allowances.ts` — never anywhere else. USD cents and whole
  rupees side by side, both the owner's figures; rupees are never converted.
- **Who:** the subscriber (workspace owner's email), like plan allowances.
  `lib/office.ts` `modeOf`: `owner` (install owner: free, unlimited, no bill),
  `trial` (a free small office, 1 manager + 2 staff), `ended` (trial staff on
  leave), `paid` (the bill).
- **Screens:** `/office` (`src/components/Office/`): Office (3D, `OfficeView`)
  and Software (the Team page) switched top right, plus a Briefcase/Grid
  button in the top bar. Hire wizard (catalogue → details → interview → hire),
  staff page (drafts with Approve / Set aside, talk, allowance, pause, fire,
  swap role, manager), the bill card, and for the install owner the PayFast
  card for office bills.

### The money — the operator's pot, one bill

Office bills are the operator billing its own subscribers (the first pot in
`money.md`), on two rails:

- **USD by card** on the operator's processor (`billingProcessor`), as a
  **one-time checkout per bill** with reference `office-bill-<id>`. The billing
  webhook hands any `office-bill-` reference to `officeBillEvent` and returns
  before the subscription code, so a bill can never be read as a plan payment
  (and no add-on price equals a plan price — `test:allowances`). A bill is paid
  only by a `paid` event in USD for exactly its amount; anything else is told
  to the install owner. *Not yet recurring:* the spec asked for recurring
  add-on items; one bill whose amount changes with every hire does not map to
  a Creem product, so v1 invoices each period (see "Left").
- **PKR by PayFast** on the operator's **own** merchant account
  (`crm_install_providers` kind `payfast_platform`, Secured Key encrypted,
  never returned, any change un-checks it) — never a workspace's
  `crm_payfast_config`. `/api/office-payfast-webhook.php` counts a callback
  only when its SHA-256 hash verifies with that key, once per basket; a
  different amount is held for a person. PayFast stays out of `PROVIDERS`.
- **The bill** (`lib/officeBill.ts`, pure): monthly periods renew on the 1st;
  the first is prorated to the next 1st (or the one after when under 7 days
  are left); yearly is a full year at ten months' price. Changes inside a
  period (a hire, a bigger office or caller plan) are a `change` bill for the
  days left; smaller plans, firing and role swaps take effect at the period
  end, never refunded. Under 50 US cents / Rs 50 is not charged ("included").
- **`syncBills`** keeps the open bills equal to what the server computes now:
  a bill that no longer matches is voided and replaced, never edited. A
  payment that still arrives for a voided bill is applied — what it paid for
  is real. `applyBill` moves a bill to paid once (status in the WHERE).
- **Renewal:** the cron opens the renewal bill 3 days before the end and
  tells the owner (notice + email from the install mailbox, and **WhatsApp**
  when the customer gave a number on the bill card and the install owner chose
  a sending number and an approved *utility* template on the office page —
  `crm_install_providers` kind `office_whatsapp`, not a secret; values: amount,
  due date, link; through `sendWhatsApp`, so STOP and template rules hold; the
  outcome is kept in `crm_office_bills.wa_status`); it takes effect
  at the period start (`rollIfDue`), so a downsize still waits for the end.
  Three days after an unpaid end the staff go **on leave** — paused, nothing
  deleted — until it is paid.

### The staff's work

- Each task is one AI call (`staffAsk`: `aiBudget` with `planMeter: false`,
  then `askGemini`/`withFailover`) in the role's voice and the workspace's own
  brand (`businessFor`); the output is a **draft** that waits for the owner
  (`waiting` → `approved` / `rejected`). Staff never send, post, charge or
  call anything themselves. **Approving** records the OK and `placeApproved`
  saves it as a draft in its module, stamped `source.origin: 'ai-staff'`: an
  email marketer's emails as draft email campaigns (`crm_campaigns`, no
  audience — the owner chooses it there), a social media manager's posts and
  a designer's briefs as draft designs (`crm_social_posts` via
  `designFromPost`). Receptionist, accounts and video work stays on the
  staff page to copy (no module keeps those drafts; the reply needs a thread).
- **Working hours** (owner's decision, 16 Dec; hours, minutes and overtime prices confirmed 17 Dec): each salary includes
  `StaffRole.hours` a month; each AI call takes `STAFF_WORK_MINUTES` (task and
  goal 6, talk 1, weekly ideas 6), recorded as `crm_staff_work` unit
  `work_min` only after a call that answered. Staff work **does not spend the
  workspace's AI credits** (`ai_requests`); the trial and the owner's AI caps
  still apply. The interview, before hiring, still uses an AI credit. Out of
  hours: the task goes to status `overtime`, talk and goals refuse with
  `code: 'overtime'`, and the owner is asked **once a month**
  (`crm_staff.hours_asked`) by notice and email linking to
  `/office?staff=<id>&overtime=1`. The install owner's staff are unlimited
  (still counted).
- **Overtime** (`OVERTIME_PACKS`): the owner picks a pack on the staff page →
  `overtime` opens a one-off bill (kind `overtime`, one line with `hours`), paid
  like any bill (card or PayFast). `syncBills` never reconciles it, only voids
  one left open past its month; picking another pack replaces it. Paid,
  `applyBill` adds the hours once (`crm_staff_overtime`, keyed by bill) to the
  month it is paid in, puts `overtime` tasks back in the queue and clears
  `hours_asked`. The cron also re-queues held work whenever hours return (the
  1st). Trial: no overtime (hours start again on the 1st).
- **Allowances:** per staff member per calendar month in `crm_staff_work`
  (keyed by task, so a retry counts once), checked before and recorded after;
  where the plan has a meter for the same thing (`ai_emails`, `social_posts`)
  it is checked and recorded there too. Designs have no plan meter (drawn in
  the browser; their AI copy is already an AI credit). Each task also spends an
  AI credit (`ai_requests`) like every server AI call — the owner may want
  staff work exempt from AI credits; that is a pricing decision (see Left).
- **Managers** take a goal and hand out at most one task per team member
  (queued; the cron runs up to 4 queued tasks a tick), oversee up to 6, and
  write a **9 AM summary** in the owner's time zone (taken from the browser at
  the first hire) — built from the rows, not by the AI, so it costs nothing and
  invents nothing — as a message, an in-app notice that opens a talk with the
  manager, and an email.
- **Weekly growth ideas**: on Monday, after the 9 AM summary, the manager
  makes one AI call (6 minutes of their hours) from the business profile and
  last week's tasks — approved, set aside — and sends three ideas (message
  kind `ideas`, notice, email). Ideas only; the owner turns one into a goal.
- **Talk** is text (`talk`), answered from what is true about the staff
  member's tasks, allowance and hours; on the staff page it can also be
  **spoken** (the Autopilot `VoiceControl`, transcribed by the intake route; a
  doubtful transcript is put in the box to check, not sent) and replies **read
  aloud** with the browser's voice (a per-browser switch). Protron stays the
  company-wide assistant: in the 3D office, Protron opens the app's own
  Protron panel.

### The 3D office

`public/office/scene.js` is **generated**: `node scripts/build-office-scene.mjs`
takes the preview's `buildScene` and swaps every piece of demo content (names,
figures, dialogue, the "Visitors today" screen, the door plates, the cabins)
for the real data `src/components/Office/sceneData.ts` builds; each swap names
the preview text it replaces and the script stops if any demo name survives.
three.js r128 is served beside it (`public/office/three.min.js`, MIT) because
the app's CSP allows scripts from itself only — cdnjs would be refused. Both
load only when Office opens. Four desks, the manager's office, reception and
five doors (one per workspace). With more than four desk staff on a floor a
**Desks 1–4 of N ›** button pages through them four at a time
(`buildSceneData` `page`; page one keeps the desks people chose) — the scene
is rebuilt for each page, never a made-up fifth desk.
The background people (coffee, kitchen, lounge, games, meeting) are the
office's life and say nothing. Phones and weak devices get no shadows and one
pixel per pixel; without WebGL the page opens on Software and says why.
Credits line (Quaternius, Kenney, CC0) under the scene.

### Tests

- `npm run test:allowances` — the owner's prices, allowances, the trial, the
  ten-month year, and the bill arithmetic (proration, the 1st, upgrades,
  renewals, the minimum, notice and leave days).
- `npm run test:office` — wrangler :8879, AI mock :8878, fresh D1 in
  `.wrangler-office`: hiring and the trial's limits, refusals by box, no
  access to another subscriber's office, staff or tasks, the bill voided and
  replaced, PayFast signed / unsigned / held / once, the hire put to work,
  mid-period changes, firing at the period end, leave after an unpaid end and
  back on a late renewal, the install owner free.
  Since 0124 also: a task's 6 minutes and no AI credit, out of hours held
  with one notice, overtime refused in the trial, a pack by its box, the bill
  replaced and left alone by the monthly bills, paid once → hours added and
  work re-queued; approved emails and posts saved as drafts with their
  source; the WhatsApp number's box, the owner-only number and template
  (marketing refused); the cron (`--test-scheduled`) recording the renewal's
  WhatsApp outcome and re-queuing held work.
- `test:security` covers `/api/office.php` with a foreign staff id (and
  `overtime`), and `wa_get` for a non-owner.

### Left

- **Recurring card subscription** for the bill: one bill whose amount changes
  with every hire does not map to a Creem product; each period is invoiced.
- **Sending after approval**: approved emails and posts land as drafts in
  their modules; choosing the audience and pressing send or post stays the
  owner's. Receptionist replies are not threaded into the Inbox; Shorts are
  not rendered by the video editor; nothing dials with the caller plan's
  minutes (they raise the AI phone call allowance only).
- **Live voice** (a speech-to-speech session with a staff member) — talk is
  turn by turn. Calls to the owner's phone and app calls: out of v1 by the
  spec.
- The WhatsApp reminder's real send was not proved against Meta in tests
  (the cron run records Meta's refusal of the test's made-up number).
- The office's forms are not in `test:forms` yet; `test:office` checks each
  refusal names its box (`data-field` is on every one).
