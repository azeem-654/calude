# Office mode and AI staff: build spec (16 Dec 2026)

Owner ask: put the 3D office into Protected Central, sold two ways: office rental, and a monthly salary per AI employee (managers, graphics designers and others), with the whole hiring process. Build on **staging (testing) only**. Do not promote; the owner checks testing first.

Reference scene: `docs/office-mode/office-mode-v5.html` (self-contained preview; three.js r128 from cdnjs; Kenney furniture CC0 and Quaternius characters CC0 embedded as data; keep a credits line). Reuse its scene, walk mode, talk and screen views; swap the demo data for real data.

## Prices (owner to confirm on testing; keep them in the one plan table, not in screens)

**A. Office rental** (flat monthly rent, team included, roles swappable any time)
| Office | Team | USD/mo | PKR/mo |
|---|---|---|---|
| Small office | 1 manager + 4 staff | $79 | Rs 14,999 |
| Team floor | 2 managers + 10 staff | $199 | Rs 34,999 |
| Headquarters | 5 managers + 25 staff | $449 | Rs 79,999 |

**B. Salary per employee** (hire one at a time; office shows only your hires)
| Role | Monthly work allowance (each) | USD/mo | PKR/mo |
|---|---|---|---|
| Manager | oversees up to 6 staff | $29 | Rs 4,999 |
| Receptionist (chat and inbox replies) | 1,000 replies | $29 | Rs 4,999 |
| Email marketer | 1,000 AI emails | $39 | Rs 6,999 |
| Social media manager | 60 posts | $39 | Rs 6,999 |
| Accounts and invoicing | 200 invoices and reminders | $39 | Rs 6,999 |
| Graphics designer | 150 designs | $49 | Rs 8,999 |
| Video editor | 30 AI Shorts, 120 render min | $69 | Rs 12,999 |
| Sales caller (voice) | 300 call minutes | $99 | Rs 17,999 |

- Both are add-ons on any paid plan. A 7-day trial gets a free small office with 1 manager and 2 staff.
- In a rented office each desk gets its role's allowance from table B.
- Yearly at ten months' price, as the existing plans.
- First month prorated; firing or downsizing takes effect at the period end.
- Work is metered with the existing meters (`ai_emails`, `social_posts`, `ai_shorts`, `render_minutes`, `voice_minutes`, `ai_requests`) plus a `designs` meter if none counts designs. Allowance per staff member, checked before work, recorded after.

## Billing
- USD: the operator's existing processor (`routes/billing.ts`) as recurring add-on items (Creem: one product per add-on and price, the `ensurePlan` way).
- PKR: **PayFast**, on the operator's own Protected Central merchant account, never a workspace's `crm_payfast_config`. PayFast has no subscriptions, so: invoice with a pay link 3 days before renewal (email, plus WhatsApp where connected); paid callback (hash verified) extends the month once per basket; unpaid 3 days after renewal puts staff "on leave" (paused, nothing deleted). Keep PayFast out of `PROVIDERS`.
- Owner settings: PayFast merchant details for platform billing, sandbox first; PKR price column editable only in the plan table.

## Hiring flow
1. Office (3D) or Team page (software mode): "Hire" opens the staff catalogue: each role's card shows what they do, salary, allowance and a sample of work.
2. Pick a role, then name, look (character), desk, which workspace they work for, working hours and which manager they report to.
3. Short "interview": the staff member does one sample task using the workspace's own brand, before paying.
4. Pay: rental desks need no payment while desks are free; salary roles go to checkout (card, or PayFast in PKR).
5. Day one: the new hire appears at their desk, the manager suggests a first task.
6. Each staff page: current task, live screen (their real recent work in that module), allowance used, Pause (leave), Fire (period end), Swap role (rental only), Move to another manager.
- Anything that leaves the app (send, post, publish, invoice, call) still waits for the owner's approval, as everywhere in the app.

## Manager role
- Turns the owner's goals into tasks for their staff; one manager handles up to 6 staff.
- Morning summary at 9 AM in the owner's time zone: done yesterday, planned today, what waits for approval.
- Raises problems (allowance running out, a failed send) and weekly ideas to grow; can call the owner inside the office (in-app notice that opens a talk in the manager's cabin).
- Protron stays the company-wide assistant above all managers.

## Office mode in the app
- Toggle top right: Office / Software. Load three.js and the scene only when Office opens, so the normal app stays fast.
- Phones and weak devices: lighter scene, or the Team page if WebGL fails.
- Talk to anyone: text chat in v1 (Protron's chat engine with the staff member's role); voice later.
- Not in v1: calls to the owner's phone and app calls.

## Done means
- Built on staging with migrations, tests (`test:allowances` updated), and an OWNER-CHECKLIST row: prices to confirm, PayFast platform account, one sandbox payment.
- Report back: what was built, what was checked and at which widths, what is left. Do not promote to live.
