# Office mode and AI staff: build spec (16 Dec 2026)

Owner ask: put the 3D office into Protected Central, sold as office rental (by number of workspaces), a monthly salary per AI employee (managers, graphics designers and others), and a separate sales caller plan, with the whole hiring process. Build on **staging (testing) only**. Do not promote; the owner checks testing first.

Reference scene: `docs/office-mode/office-mode-v5.html` (self-contained preview; three.js r128 from cdnjs; Kenney furniture CC0 and Quaternius characters CC0 embedded as data; keep a credits line). Reuse its scene, walk mode, talk and screen views; swap the demo data for real data.

## Prices (owner's revision, 16 Dec; kept as low as the running cost allows; keep them in the one plan table, not in screens)

**A. Office rental** (the 3D office and its workspaces; staff are hired at the salaries in B)
| Office | Workspaces (companies) | USD/mo | PKR/mo |
|---|---|---|---|
| Small office | 3 | $9 | Rs 1,999 |
| Team floor | 10 | $19 | Rs 4,999 |
| Headquarters | 15 | $29 | Rs 6,999 |

**B. Salary per employee** (hired into any office; a customer with no rental gets one workspace's office free and pays only salaries)
| Role | Monthly work allowance (each) | USD/mo | PKR/mo |
|---|---|---|---|
| Manager | oversees up to 6 staff | $15 | Rs 2,999 |
| Receptionist (chat and inbox replies) | 500 replies | $5 | Rs 999 |
| Email marketer | 1,000 AI emails | $5 | Rs 999 |
| Social media manager | 60 posts | $5 | Rs 999 |
| Accounts and invoicing | 200 invoices and reminders | $5 | Rs 999 |
| Graphics designer | 100 designs | $20 | Rs 3,999 |
| Video editor | 30 AI Shorts, 120 render min | $25 | Rs 4,999 |

**C. Sales caller** (its own plan; phone carrier charges stay on the customer's own Twilio)
| Plan | Call minutes a month | USD/mo | PKR/mo |
|---|---|---|---|
| Caller 100 | 100 | $15 | Rs 2,999 |
| Caller 300 | 300 | $35 | Rs 6,999 |
| Caller 1,000 | 1,000 | $99 | Rs 19,999 |

- All are add-ons on any paid plan. A 7-day trial gets a free small office with 1 manager and 2 staff.
- One monthly bill per customer for rent, salaries and caller plan together, so card and PayFast fees are paid once, not per $5 employee.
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
4. Pay: the salary is added to the customer's one monthly bill (card, or PayFast in PKR), prorated for the first month.
5. Day one: the new hire appears at their desk, the manager suggests a first task.
6. Each staff page: current task, live screen (their real recent work in that module), allowance used, Pause (leave), Fire (period end), Swap role, Move to another manager.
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
