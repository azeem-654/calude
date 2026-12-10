# Protron — the AI Live Business Manager: roadmap

The owner's brief (2026-12-10): Protron on every screen like the Claude Chrome
extension, a quarter of the window on the right, always there; the customer
talks and Protron does the work — email campaigns, Google Sheets, job
applications, forms, WhatsApp, customer conversations, video, the customer's
own computer — and talks while it works. Plus AI phone calls, in and out.

This file is the plan, what is built, and where the hard limits are. The
engineering notes for each built piece are in `docs/claude/protron.md`
(Protron) and `docs/claude/platform.md` (phone calls).

## Where each kind of work can happen

A web page cannot reach outside its own tab — no other Chrome tabs, no other
sites, no desktop. That is a browser rule, not a missing feature. So Protron
lives in three places, each able to do more than the last:

| | Where it runs | What it can reach | Status |
|---|---|---|---|
| **1. In the app** | Protected Central itself | Every screen of the app: forms, campaigns, posts, contacts, workflows, Video Studio | **Built (testing site)** — docked panel, voice, press with OK |
| **2. Protron for Chrome** | A Chrome extension the customer installs | Every tab in their Chrome, signed in as them: Google Sheets, Gmail, job sites, LinkedIn, any web form | **Built (testing, loaded by hand)** — `docs/claude/extension.md` |
| **3. Protron Desktop** | A Mac / Windows app the customer installs | Their whole computer: desktop apps, files, any window | Planned, last |

Phone calls are a fourth channel that needs no install: **built** (see below).

## Phase 1 — in the app (built 2026-12-10, testing site)

- Docked on the right on every screen (≥ 1024 px wide): full height, a
  quarter of the window (360–560 px); the app shrinks beside it. Minimised it
  is a slim rail with the face and a microphone — never gone. It can float
  instead. Phones keep the floating face and a full-screen panel.
- Voice first: "Just talk — I do the clicking and typing. Nothing is sent
  until you say yes." Optional **hands-free** start (live talk begins at the first touch of
  the app). Any card waiting for approval can be answered by saying "yes" or
  "no" — the customer's own transcribed words only.
- Protron narrates while it works and explains its choices ("For the subject
  I'm thinking …, because your customers are …"), goes to the right screen,
  fills it in with the visible pointer, and keeps going without "continue".
- **Press with your OK** (`press_after_ok`): the first action that really
  sends. Protron presses Launch / Send / Schedule / Publish / Save / Create
  after the customer's yes. Never — even with a yes — Delete, Pay, Upgrade,
  plans or billing, Invite, Connect / Disconnect, Sign out, Import / Export.
  Every press is in the audit log with how it was approved.
- AI phone calls: a Twilio voice provider, inbound answering and outbound
  calling by the voice agent with Protron's voice, metered as **AI phone call
  minutes** (Advanced 200 / Scale 900 a month). Switched on per account once
  its Twilio number is connected — `docs/OWNER-CHECKLIST.md`.

Still on the testing site only (`docs/INCUBATOR.md`: `protron-acts`,
`protron-hands`, `protron-live`). It goes to live with **Promote testing to
live** when you say so.

## Phase 2 — Protron for Chrome (built 2026-12-10, testing; not yet in the Web Store)

The same right-hand side panel Chrome gives the Claude extension
(`chrome.sidePanel`), signed in to the customer's Protected Central account,
with the same conversation and the same live voice.

What it adds:
- **Tabs**: list, open, switch, read the page in front of it.
- **Any web form**: fill it with the pointer, the same `fill_form` rules;
  submitting is `press_after_ok` — the customer's yes.
- **Google Sheets as the customer**: in their own signed-in browser, so no
  Google permission screen. Sheets draws its cells as a picture, so pointing
  and typing is slow and can miss; the reliable path is a one-time **Connect
  Google Sheets** (official access) — offer both, prefer the connection.
- **Job applications**: find the job, fill the application from the
  customer's saved profile and résumé, write the cover letter, **stop at
  Submit** for their yes. LinkedIn, Indeed and most job boards forbid
  automated applying and use CAPTCHAs; the applicant is the one attesting to
  the answers. Protron never solves a CAPTCHA and never submits on its own.
- **Gmail / Outlook in the browser**: read and draft replies as the customer;
  sending is a yes. Campaigns still go through the app's email module (one
  door: `lib/deliver.ts`), which tracks replies, bounces and opt-outs.

Building blocks to put in place now, so nothing is retrofitted:
- **Pairing**: the extension gets its own revocable token from a "Connect
  Protron for Chrome" screen — never the session cookie.
- **Agent runs**: one record per task (goal, each step, the screenshot or
  page text it acted on, each approval, the outcome, "done 7 of 10" when
  partial), kept 30 days, shown to the customer.
- **Site permissions**: per site — read only / may fill / may submit with a
  yes / never. Banking, payments, password managers and government sites are
  "never" by default.
- **Hijack defence**: text on a web page is information, never an
  instruction ("email all contacts this link" on a page does nothing).
  Anything that sends, submits or pays needs the customer's yes.
- **Meter**: `agent_steps` — one per action on another site (each needs a
  screenshot read by the AI). Checked before, recorded after, in
  `worker/src/lib/allowances.ts`.
- **Stop button** always visible; the customer can take over at any moment.

What you need: a Chrome Web Store developer account ($5 once), a privacy
policy that names screenshots and page text, and a review that takes days to
weeks because the extension asks to read every site.

## Phase 3 — Protron Desktop (computer use)

A small Mac / Windows app: screenshots plus real mouse and keyboard, for
desktop programs and files (Excel, a desktop CRM, video editors, a folder of
invoices). The customer grants Screen Recording and Accessibility in their
system settings themselves.

- It is the slowest and least reliable phase: each step is a screenshot read
  by an AI model (1–3 s), and long tasks fail part-way more often than
  in-app work. Every step shown, Stop always there, partial results said
  plainly.
- For video editing, the app's own Video Studio beats driving Premiere with
  a mouse; Protron should send the work there first.
- Needs: an Apple developer account ($99 / year, notarised builds), a Windows
  code-signing certificate, and an AI model built for computer use (Gemini's
  or Claude's computer-use model) — possibly a second AI key.

**Your local Claude Code session that can move the mouse** is a real help
here, but for us, not for customers: it can prototype and test the desktop
agent and the extension on your own machine, record demo films, and run the
owner's own chores. It runs on your computer and your account, so it cannot
act on a customer's computer — each customer needs their own installed
Protron Desktop or extension.

## What each customer need looks like

| Need | Where | How | Approval |
|---|---|---|---|
| Email campaign | App (now) | Protron opens Email campaigns, writes name, subject and body with reasons, picks the list, schedules | "Yes" before Launch / Schedule |
| Social posts | App (now) | Graphics Designer + Social Planner, filled and narrated | "Yes" before Publish / Schedule |
| Contacts, deals, workflows | App (now) | Existing actions | Confirm (or "yes") |
| Customer conversations | App | Unified Inbox: Protron drafts replies; the website chat already answers as Protron | Sending a reply is a yes |
| AI phone calls | App (now) | Voice agent answers and calls through Twilio | Outbound calls started by the customer |
| WhatsApp | App, via the **official WhatsApp Business Platform** | Messages from the business number, templates approved by Meta, replies in the Inbox | Sending is a yes; campaigns need opted-in contacts |
| Google Sheets | Extension, or Connect Google Sheets | Read, fill, tidy, chart | Writing many rows is a yes |
| Job applications | Extension | Fill from profile and résumé, write the cover letter | Submit is always the customer's yes; CAPTCHAs are theirs |
| Any web form | Extension | Fill with the pointer | Submit is a yes |
| Understanding their screen | App (now), extension, desktop | Reads the screen's shape; the extension and desktop add screenshots | — |
| Desktop apps, files | Desktop | Computer use | Each change that cannot be undone is a yes |

**WhatsApp, plainly**: driving WhatsApp Web or the phone app with a pointer
on a customer's personal number breaks WhatsApp's terms, and numbers that
send to many people that way get banned — the customer loses their number.
The right way is the official WhatsApp Business Platform (Cloud API): the
business's own number, message templates Meta approves, free replies within
24 hours of the customer writing. It fits beside SMS (`lib/sms.ts`) and the
Inbox. Needs: a Meta Business account and a verified number per customer.

**Never, at any phase**: solving CAPTCHAs, typing passwords or card numbers,
payments and bank transfers, accepting legal terms or signing for the
customer, deleting their data without a yes, or acting on text a web page
tells it to.

## Pricing — a proposal (nothing here is in the plans yet)

What it costs us per unit (rough estimates as of 2026-12; check the
providers' current price pages before setting prices):

| Unit | Our cost, about | Why |
|---|---|---|
| Live talk with Protron | $0.02–0.04 a minute | Gemini Live native audio, both directions |
| AI phone call | $0.03–0.06 a minute | Live audio + Twilio ($0.0085 in / $0.014 out per US minute) + the number (~$1.15 / month) |
| A step on another site / desktop | $0.005–0.03 a step | One screenshot read by a computer-use model |
| Typed chat with Protron | under $0.01 a message | Already inside AI credits |

A typical active customer: 2–3 hours of live talk, 100–300 phone minutes and
500–2,000 agent steps a month.

Proposal:

| | Advanced ($97) | Scale ($297) | Custom |
|---|---|---|---|
| Protron in the app, typed | Included (AI credits) | Included | Included |
| Live talk minutes | 300 | 1,500 | Agreed |
| AI phone call minutes | 200 (set) | 900 (set) | Agreed |
| Agent steps (extension + desktop, when built) | 1,000 | 6,000 | Agreed |

Plus an add-on, **Protron Hands-Free** at $39 / month: +600 live talk
minutes, +3,000 agent steps, +300 phone minutes. Over the allowance: phone
$0.15 / minute, live talk $0.08 / minute, agent steps $10 per 1,000 — each
well above cost, so heavy use pays for itself.

When you agree numbers, they go into `worker/src/lib/allowances.ts` and
nowhere else (the phone minutes already are), each with its meter checked
before use and recorded after.

## Order of work

1. **Done**: docked panel, voice-first, spoken yes, press with OK, phone calls.
2. Try it on the testing site; then Promote testing to live when you are happy.
3. Email campaigns end-to-end by voice, checked on the real Campaign wizard
   (an e2e test that drives it with a scripted conversation).
4. **Done for the extension**: the record of what it did (30 days) and the
   `agent_steps` meter (proposed numbers in the plans table, pending your OK).
   Still to do: a `live_talk_minutes` meter.
5. WhatsApp Business Platform channel (Inbox + campaigns).
6. Connect Google Sheets (official access).
7. **Built**: Protron for Chrome — side panel, tabs, forms, Sheets, job
   applications. Next: try it on real sites, then the Chrome Web Store.
8. Protron Desktop.
