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
  tells the owner (notice + email from the install mailbox); it takes effect
  at the period start (`rollIfDue`), so a downsize still waits for the end.
  Three days after an unpaid end the staff go **on leave** — paused, nothing
  deleted — until it is paid.

### The staff's work

- Each task is one AI call (`aiBudget` first, `withFailover` underneath via
  `askGemini`) in the role's voice and the workspace's own brand
  (`businessFor`); the output is a **draft** that waits for the owner
  (`waiting` → `approved` / `rejected`). Staff never send, post, charge or
  call anything themselves in v1; approving records the OK and the page
  offers the module to finish it in.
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
- **Talk** is text (`talk`), answered from what is true about the staff
  member's tasks and allowance. Protron stays the company-wide assistant: in
  the 3D office, Protron opens the app's own Protron panel.

### The 3D office

`public/office/scene.js` is **generated**: `node scripts/build-office-scene.mjs`
takes the preview's `buildScene` and swaps every piece of demo content (names,
figures, dialogue, the "Visitors today" screen, the door plates, the cabins)
for the real data `src/components/Office/sceneData.ts` builds; each swap names
the preview text it replaces and the script stops if any demo name survives.
three.js r128 is served beside it (`public/office/three.min.js`, MIT) because
the app's CSP allows scripts from itself only — cdnjs would be refused. Both
load only when Office opens. Four desks, the manager's office, reception and
five doors (one per workspace); staff beyond four desks are on the Team page.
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
- `test:security` covers `/api/office.php` with a foreign staff id.

### Left (not in v1)

Recurring card subscription for the bill; WhatsApp for the renewal invoice;
staff doing the work inside the modules (sending after approval, rendering
Shorts, making calls with the caller plan's minutes — the caller plan is sold
and billed but nothing consumes its minutes yet); weekly growth ideas from the
manager; voice talk; staff beyond four desks in 3D; calls to the owner's phone
and app calls (out of v1 by the spec).
