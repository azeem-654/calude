# "Is it easy to understand?" — first-time customer audit, results

Run on 2026-12-05 by a local Claude Code session, following
`docs/audit/LOCAL-SESSION-SIMPLICITY-AUDIT-BRIEF.md`, on **app.protectedcentral.com**
(live, after the Play update promoted testing to live). Nothing in the app was
changed. Screenshots are in `docs/audit/simplicity-2026-12/`, numbered and named
below.

## The customer's words

The owner gave the refund reason in their own words. These are not the customer's
exact words; the owner should paste them here if they have them:

> The platform looked very confusing. When they logged in, they didn't know what
> to do, when to do it, where to go, and what the main solution is.

The owner also asked:

- Could sign-up ask **what business you are in** (electrician, plumber,
  chiropractor, doctor or medical worker, agency or marketing agency owner)?
  Then each person would get a dashboard and menu for their own needs, with
  everything else hidden until they tick it on.
- How do competitors keep this simple?

Both are answered in Part E. The short answer is yes. The app already has most
of the parts needed:
- menu items that can be shown or hidden
- an industry field that `/signup?industry=` fills
- industry snapshots the owner installs
- industry filters in the graphics templates

The ordinary sign-up form asks nothing, and nothing changes what a new customer
sees.

## How it was run, and what could not be

- **Account:** a new trial, `aiautomationapp+audit1205@gmail.com`. It is a
  plus-alias of the owner's own Gmail, signed up with the email sign-in code,
  which the owner typed. No password was set. It shows in the owner's
  **Sign-ups & trials**.
- **Browser:** the owner's own Chrome, at the owner's request. The owner's
  account was signed out of that Chrome for the test, with the owner's yes, and
  needs signing back in.
- **Desktop width:** the Chrome window could not be narrowed, so it ran at
  **1536 CSS px wide**, not 1280. The screen is 1920 px at 125 % scaling.
  Layouts were checked at that width.
- **Phone:** the Play app could not be driven from this PC. Phone checks used
  the live web app at **390 px** wide, in a frame on the same signed-in page.
  This shows the phone layout, but not the native shell (for example its
  "No connection" banner).
- **Not tried:**
  - Sending any email. No mailbox was connected, because that needs a real
    mailbox password (B2/B3).
  - The AppSumo tier. That needs a code (B10).
  - Light mode.
- **Timings:** clicks and seconds were taken while a script drove the browser,
  so they show the *shortest* route. A first-time person would take 2–4 times
  longer.

---

## Part A — the first five minutes

### 1. The first screen, in the customer's words

**Before sign-up** (`01`, `02`, `03`):
- The form asks only for a work email.
- It asks no name, no business type and no goal, so nothing afterwards can be
  tailored.
- After **Get my instant sign-in code**, the success message is orange with a
  warning triangle. It reads like an error.
- The label "The code sent to …" sits on top of the empty code boxes.

**After sign-up** (`04`), the app lands on the Dashboard:
- "Good afternoon, **aiautomationapp+audit1205**". The greeting uses the part of
  the email before the @, because no name was asked.
- "What should AI Autopilot do for your business today?" sits above a big
  prompt box.
- Under it are four chips: New customers daily · Daily social posts · Follow up
  enquiries · Win back customers.

*Can a plumber say in one sentence what this app does?* Not from this screen.
It asks them to describe a result to an AI they have not met, before they know
what the app can do or have set anything up.

*What do the first 10 seconds ask of you?* Five things compete for attention:

- a trial banner ("7 days left in your free trial", **Choose a plan**)
- a **"Need a hand with Dashboard?"** popup in the lower right, offering Live
  chat or Report a problem. It appears again on the next screen ("Need a hand
  with AI Autopilot?").
- **Start Live Chat**, bottom right
- **Report a bug or request a feature**, bottom right
- an auto-playing film ("Example scenario — an illustration") with chapter
  buttons and a narration switch

A **"Set up your workspace" 0/6 checklist** is the right idea, but it is the
third block down (`10`). Its six steps:

1. Add your company portfolio
2. Configure your mailbox (*"Your own SMTP sends and your own IMAP reads the
   replies"*)
3. Set your sending domain (*"SPF, DKIM and DMARC"*)
4. **Put your name on it** (*"the product name, logo and colour your clients
   see when they log in"*). This is white-label, an agency task.
5. Bring in your contacts
6. Start your first business workspace (*"written from that client's
   portfolio"*)

Then come **19 headed sections**: AI Autopilot Business Workspaces, AI
Prospecting, This week, Today's schedule, What to do next, Pipeline, Pipeline by
stage, Expected Business Growth, Tips & Flaws, Build your 12-month plan,
Business progress, Recent activity, Suggested Actions, Deal Journey and more.
The page is **4,869 px tall**, about seven screens.

"What to do next" (`11`) ranks departments with "+3 pts" and "Set-up score
0/100". It asks a brand-new trial to "Add 25 more contacts", "Open 10 new deals",
"Book 8 more meetings" and "Build 2 more funnels".

**The bell already has 2 notifications** (`08`), both in technical language:
- "No seed mailboxes configured — Add a Gmail, an Outlook and a Yahoo address in
  Warmup & providers"
- "No sending domain configured — … Settings → Email Deliverability, then press
  Check records"

### 2. How many things to click

| Where | Count |
|---|---|
| Clickable things in the **first view** (no scrolling) | **43** |
| Clickable things on the whole dashboard | **101** |
| Top bar | 10 entries (Dashboard, AI Autopilot, AI Prospecting, Customers ▾, Sales ▾, Marketing ▾, Content ▾, Reports, Workspace ▾) + 7 icons on the right (+, cloud status, light/dark, search, inbox, notifications, account) + workspace switcher on the left |
| Inside the top-bar menus | Customers 3 · Sales 3 · Marketing 4 · Content 2 · Workspace 5 = **17** |
| **+** menu | 5 (New AI Autopilot business workspace, Find prospects, New email campaign, Contacts, Calendar) |
| Left icon rail | 9 (Back, Copy link, Contacts, Email campaigns, Calendar, Inbox, Reports, Settings, Light mode) |
| Settings tabs | **14** |
| Customer Support tabs | **13** |
| Phone bottom bar | 4 (Home, Contacts, Deals, Menu) |
| Phone Menu sheet | 2 help entries + **22** places + appearance + Settings + Sign out |

Counting top bar, menus, **+**, rail and account menu, a customer has about
**45 ways in** from the first screen, before any tabs inside a page.

On the left rail, the icons do not match their names:
- **Contacts** is a **+**
- **Inbox** is a **phone**
- **Reports** is a **warning triangle**

### 3. Words a plumber would not understand

All of these were seen on screen during the first ten minutes:

| Word or phrase | Where |
|---|---|
| **Business workspace** / **My workspace** / **Workspace** menu | Three different things share one word: the account ("My workspace"), a project in AI Autopilot ("business workspace") and the settings menu ("Workspace"). The plan page says "10 AI Autopilot business workspaces" on a plan for "One business". **This word is part of the problem** (see Part E). |
| AI Autopilot · Protron · "Speed to Lead" · "1 workflow · 1 AI agent · 1 schedule" · Inputs / Expected outputs / Output destinations | Autopilot (`37`) |
| SMTP, IMAP, STARTTLS, port 587/465, SPF, DKIM, DMARC, Resend, Brevo, SendGrid, Mailgun, Mailjet, Postmark | Setup checklist, mailbox form, campaign banners (`10`, `18`, `19`) |
| "Checks this server's PHP build and walks a real SMTP and IMAP…", "Tries every mail port and every HTTPS mail API from this host" | Settings → Email & SMS. These are developer diagnostics. |
| Seed mailboxes · Warmup · Deliverability · Mailbox Warmup | Notifications, Settings |
| Pipeline · Deals · Stage · Funnel · Sequence · Automations | Menus, dashboard |
| Sub-account · Agency dashboard · Client sub-accounts · Branded login addresses · White-label | Workspace menu, switcher (`07`), plan & usage (`39`) |
| Unified Inbox · Customer Engagement · Conversations · Live help | Customers menu, Support tabs |
| Snapshot · LUFS · engagement | **Not seen** by a customer in this run |
| "client" / "this client's voice" / "pick the client" | Dashboard step 6, Autopilot, campaign wizard. A plumber has customers, not clients they manage. |
| API Validation · Webhooks & Sheets · Infrastructure | Settings tabs |
| Health 34 · Subscriber vs Lead | Contacts (`14`) |

### 4. Things that look unfinished or wrong

- **Contacts empty state:** "No contacts found — Try adjusting your search or
  filters" on a brand-new account. Nothing is filtered (`12`).
- **The CSV import Email row** has its mapping box pushed off the right edge
  (`15`).
- **The Customers menu** is see-through. The headline text shows through the
  menu items (`05`).
- **The account menu** opens with a security blurb ("AES-256-GCM", "cookie page
  scripts cannot read") above the person's own name. **Escape does not close it**
  (`09`).
- **Workspace switcher:** the first entry is **"Agency dashboard — Manage all
  clients & billing"** (`07`).
- **The public booking page** shows "Loading your workspace…" to the visitor for
  about 3 s before the calendar.
- **The dashboard film** has a chapter called "Runs the app · Soon". "Coming
  soon" on the first screen tells a new buyer something is not ready.
- **Notifications** report problems (seed mailboxes, sending domain) with no
  button to fix them.

---

## Part B — ten jobs, first try, no help

"Found" means: **yes**, **with search**, or **no**. Clicks and seconds are the
shortest route the script took (see the note under "How it was run").

| # | Job | Desktop | Phone (390 px) |
|---|---|---|---|
| 1 | Add one customer, then import 5 TEST rows | **Found: yes.** Customers → Contacts → Add Contact. 4 clicks, 27 s. Import: 5 clicks, 32 s, all 5 rows in. **Hesitated:** the form is built for B2B (Job title "CEO", LinkedIn) and has **no address field**, which a plumber needs. Source defaults to "Website" for a hand-added person. Status "Lead" was chosen, but the row shows stage **"Subscriber"** and a red **Health 34**. (`12`–`16`) | Contacts show as cards with **Subscriber** and **Lead** tags side by side. The + button is clear. (`42`) |
| 2 | Send email from **my own** address | **Found: yes**, via Workspace → Email & SMS setup, or the dashboard checklist. 3 clicks, 22 s to the form. **Could not finish as a plumber.** There is **no "Sign in with Google / Microsoft"**. It asks for SMTP host, port, encryption, username, "Password or API key", then the same again for IMAP. The example business is "Wild West Corp". Expected: one Gmail button. Got: a server form. (`17`, `18`) | Same page; Settings is a list of 14 items (`43`). |
| 3 | Email the 5 contacts (owner's alias only) | **Found: yes.** Marketing → Email campaigns → Create Campaign. About 12 clicks, 84 s to Review. **Blocked, honestly:** "No mailbox can send yet", so it was **saved as a draft and nothing was sent**. **Hesitated:** "From scratch" promises "A blank email and nothing in your way" but opens an AI brief whose example is a SaaS launch ("TaskFlow… Summer Product Launch 2025"). The one thing to connect has **four names** on the way: *mailbox* (banner), *sender profile* (step 3), *email provider* (review), *SMTP* (settings). Good: the AI said honestly that "there is almost nothing on file about this business". (`19`–`24`) | The banner shows, but **Create Campaign sits under the bottom bar** (`46`). |
| 4 | Chat widget on my website | **Found: yes**, but only because the menu description says "widget for any website". Customers → Customer Support (13 tabs, an 8-step checklist) → Widgets → New → name → Save as draft → embed code. About 6 clicks, 17 s to the form. **Hesitated:** a website owner looks under Websites, not Customers. There are **13 fields** with nearly invisible inputs (dark on dark), no "how to paste this into WordPress / Wix" help, and an owner-only switch is shown: "Use as the help button inside Protected Central". (`25`–`27`) | Support tabs scroll sideways; the bottom bar covers checklist text (`44`). |
| 5 | Find new customers | **Found: yes, 1 click** (AI Prospecting on the top bar). "Property management companies in Leeds" → **59 businesses in about 10 s**. Clear and fast. **But** it finds *businesses*: for a plumber or salon whose customers are homeowners, it only helps with commercial work, and the screen does not say so. (`28`, `29`) | In the Menu sheet under AI Autopilot. |
| 6 | Make a social post picture | **Found: yes.** Content → Graphics Designer & Editor → template → Use this template → topic → Create design. About 6 clicks, 64 s to a finished picture. **Hesitated:** the headline was cut at 42 characters ("…check this"). The save button says **"Save to Media Center"** but the menu says **Media Library**. Picking "Service promotions" still showed an e-commerce "Shop now" card first. **Good:** templates already filter by industry (HVAC, Roofing, Beauty & salons, Health & clinics…). (`30`, `31`) | The editor works on the phone; the picture shows (`45`). |
| 7 | Let people book an appointment | **Found: yes**, Sales → Booking pages, 2 clicks. **A booking page is already live** at `/book/meet-…`, which is good. **But** the default is "30 Minute Meeting · Video Call · Schedule a meeting with me". A salon needs services ("Cut & colour, 90 min") and a plumber needs a home visit at the customer's address. A salon owner would not look under **Sales**. (`32`, `33`) | In the Menu sheet. |
| 8 | "Follow up every new lead the same day", and understand it first | **Found: yes** (the dashboard box). About 14 clicks, **131 s** to the plan. **Understood before it acted: yes.** It shows "Here's what I understood", then a **blueprint** before anything is built, and "Wait for me to review it" is the suggested choice. It was **cancelled before Build**; nothing was created. **Hesitated:** the request typed on the dashboard is asked **again** on the next screen (`34`). Only **here**, five screens deep, does the app first ask what the business is (`35`). "2 of 5 · Appointments" heads a "how should it contact people?" question. For a homeowner lead it suggests **"Researched for each business"** cold email (`36`). The blueprint speaks engineer ("Speed to Lead", "1 workflow · 1 AI agent · 1 schedule", Inputs / Outputs) (`37`). | Not repeated on the phone. |
| 9 | Get help from a human | **Found: yes, 1 click.** Start Live Chat opens "Get Live Help Now! · Online" with the CEO's photo, then says honestly "Our AI assistant answers now — a person follows up by email". There are 6 options: AI Live Business Manager, Live chat, Report a problem, Submit a ticket, Check ticket status, Book a strategy call. **Hesitated:** the "Need a hand with…" popup was open at the same time (`38`). **The chat's first message asks "What kind of business do you run?"**: the right question, asked in the wrong place, and the answer does not change the app. | "Help and live chat" is the first item in the Menu sheet (`41`). |
| 10 | What my plan includes and what I have used | **Found: yes**, Workspace → Plan & billing, 2 clicks. Usage loads in about 3 s and is clear (AI credits 3 of 300, posts 0 of 20…). **But** a trial for one plumber lists **client sub-accounts** and **branded login addresses**, and the $97 plan, described as "One business…", includes "10 business workspaces", "5 client sub-accounts" and "White-label" (`39`). **The AppSumo tier could not be checked without a code.** | In the Menu sheet. |

**What went well:**
- Contacts and import worked first time.
- Prospecting was fast.
- The booking page was live at once.
- The campaign and Autopilot both refuse to send without a mailbox or a yes, and
  say why.
- The AI was honest about having little to go on.
- **The phone Home** (`40`) is the clearest screen in the app: Tasks · Waiting
  for a reply · New customers this week · Open deals · two shortcuts. The desktop
  dashboard should learn from it.

---

## Part C — the map of the app

### Every place a customer can go (desktop)

"B#" means it was used in that Part B job.

| Shown as | A new customer thinks | It actually is | Used |
|---|---|---|---|
| Dashboard | My home page | AI prompt + film + 19 report blocks | A |
| AI Autopilot | ? ("autopilot" for what?) | Plans and runs automations per "business workspace" | B8 |
| AI Prospecting | Find customers | Finds *businesses* in directories and their published emails | B5 |
| Customers → Contacts | My customers | Contact list and CRM | B1 |
| Customers → Unified Inbox | Email? | Every mailbox plus SMS and chat | — |
| Customers → Customer Support | Help for *me*? | Chat widget, forms, tickets, AI agents, knowledge, meetings, voice (13 tabs) | B4 |
| Sales → Deals | ? | Sales pipeline | — |
| Sales → Calendar | Calendar | Calendar | — |
| Sales → Booking pages | Online booking | Booking pages and event types | B7 |
| Marketing → Email campaigns | Newsletters | Campaigns, sequences, automations, deliverability | B3 |
| Marketing → Funnels | ? | Landing pages that capture a lead | — |
| Marketing → Websites | My website | Site builder | — |
| Marketing → Blog & SEO | ? | Planned blog | — |
| Content → Media Library | Pictures | Picture store ("Media Center" on the save button) | — |
| Content → Graphics Designer & Editor | Make a picture | Social post designer | B6 |
| Reports | Reports | Analytics | — |
| Workspace → Settings | Settings | 14 tabs (below) | B2 |
| Workspace → Email & SMS setup | Connect email | **The same page** as Settings → Email & SMS | B2 |
| Workspace → Plan & billing | My plan | Plan, usage, invoices | B10 |
| Workspace → Affiliate program | ? | Refer-and-earn 40 % | — |
| Workspace → Agency & clients | Not me | Sub-accounts for agencies | — |
| Switcher → Agency dashboard | Not me | Manage clients' accounts and billing | — |
| **+** menu | Quick add | 5 shortcuts | — |
| Cloud icon | ? | "Running in the cloud — last run 3 min ago" | — |
| Search, Inbox, Bell, Account | As named | As named; the account menu opens on a security blurb | A |
| Left rail (9 icons) | ? (icons don't match names) | Shortcuts that repeat the top bar | — |
| Settings tabs | — | Profile · Email & SMS · Notifications · API Validation · Integrations · Webhooks & Sheets · Billing · Security & Privacy · Team & Permissions · Email Deliverability · Infrastructure · Domains & Email · Automation · Branding | B2 |
| Floating: Report a bug · Start Live Chat · "Need a hand" popup | Help | Three help entries, often on screen together | B9 |

**Phone:**
- Bottom bar: Home · Contacts · Deals · Menu.
- The Menu sheet lists every desktop place above (except owner-only ones),
  grouped the same way, plus Help, Report a problem, Appearance, Settings and
  Sign out (`41`).

### Same job, two (or more) places

| Job | Places |
|---|---|
| Reading and answering messages | Unified Inbox · Customer Support → Conversations · Customer Support → Live help · Customer Support → Tickets · top-bar mail icon · left-rail Inbox |
| Connecting email | Workspace → Email & SMS setup · Settings → Email & SMS · Settings → Domains & Email · Settings → Email Deliverability · dashboard checklist steps 2 and 3. One thing with four names: mailbox / sender profile / email provider / SMTP. |
| Paying and plan | Workspace → Plan & billing · Settings → Billing · trial banner |
| Pages people visit | Funnels · Websites · Booking pages · Blog & SEO · Customer Support → Forms |
| Pictures | Media Library · "Media Center" · Graphics Designer & Editor |
| Meetings | Sales → Calendar · Booking pages · Customer Support → Meetings · dashboard "Today's schedule" |
| Automations | AI Autopilot workflows · Email campaigns → Automations / Sequences · Settings → Automation · dashboard "Create a rule" |
| Reports | Reports · dashboard "Full analytics" · "Business progress" · "This week" |
| Help | "Need a hand" popup · Start Live Chat · Report a bug button · phone Menu → Help |
| "Workspace" | My workspace (account) · business workspace (Autopilot project) · Workspace (menu) |

### Not for this customer (a single business sees them today)

- **Agency & clients**, and the **Agency dashboard** at the top of the switcher.
  In `navModel.ts` this item is `agencyOnly`, which hides it only from *client
  logins*, so every customer who owns an account sees it.
- **Affiliate program** in the main Workspace menu.
- **"Put your name on it"** (white-label brand) as step 4 of 6 in the first-run
  checklist; Settings → **Branding**; "Branded login addresses" and "Client
  sub-accounts" in usage and on every plan card.
- **"Use as the help button inside Protected Central"** in the widget form. The
  form itself says it is for the install owner only.
- Developer diagnostics in Settings → Email & SMS (PHP build, every mail port);
  **API Validation**, **Webhooks & Sheets**, **Infrastructure** tabs.
- **Mailbox Warmup** and "seed mailboxes" notifications, shown before any
  mailbox exists.
- Owner-only modules (Medical billing, Industry snapshots, Growth service,
  Sign-ups & trials, Lead library, Content review) did **not** leak.

### Niche: hide until switched on

- **Blog & SEO**, **Funnels**, **Websites**, **Email sequences**, **Deals
  pipeline** (most salons and clinics), **Reports** (until there is data),
  **AI Prospecting** (for businesses whose customers are households), **Voice**
  and **Live help** tabs in Support.
- Already handled: Medical billing, Jobs & revenue, Online shop and Video Studio
  editing are in the incubator or owner-only and were not seen.

---

## Part D — does it look modern and consistent?

**Screens captured:**
- Desktop: `04`, `10`, `12`, `17`, `19`, `25`, `28`, `30`, `32`, `39`
- Phone: `40`–`46`

**Overall look:**
- It does look modern: dark glass, rounded cards, a strong accent colour.
- Pages are consistent with each other: same top bar, card style and
  orange-pill primary buttons.

**What makes it feel heavy:**

- **Too much on screen at once:**
  - The dashboard is 19 sections and 101 controls.
  - Customer Support has 13 tabs plus an 8-step checklist.
  - Settings has 14 tabs.
- **Long explanations at the top of screens:**
  - Customer Support opens with a three-line paragraph ("It is the same system
    Protected Central uses for its own customers").
  - Mailboxes opens with "Sending and receiving are validated on their own,
    because they fail on their own".
  - AI Autopilot opens with a six-card feature grid.
  - Most screens explain *how it works* before *what to do*.
- **Inconsistent buttons:**
  - Purple pill buttons (Autopilot, Prospecting) sit next to orange pills
    (everything else).
  - Coloured emoji in some buttons ("⚡ Send now", "💾 Save as Draft") but
    not others.
- **Hard to see:**
  - The widget form's inputs are almost invisible (dark field, no border, on a
    dark card).
  - The Customers menu is see-through.
- **Popups overlap:**
  - "Need a hand" and the account menu covered the dashboard at the same time.
  - The help popup returns on each new page until "Don't offer this again".
- **Phone:**
  - Home is excellent.
  - The floating bottom bar covers buttons and text at the bottom of pages
    (Create Campaign, checklist text).
  - Contacts are cards, not a dense table. Good.
  - On desktop, Contacts is a 13-column table that scrolls sideways at 1536 px.
- **Slow (> 3 s):**
  - "Loading your workspace…" before the dashboard: about 3–4 s on each full
    load.
  - The public booking page: about 3–5 s, with the same wording shown to
    visitors.
  - Plan & billing usage: about 3 s.
  - AI steps (campaign draft, design, Autopilot understanding) took 8–15 s,
    with progress shown, which is fine.
- **Dark mode** is the default and looked right. Light mode was not tested.

---

## Competitors — how they keep the first run simple

These sources are about **how** others onboard, not their look, which we do not
copy.

- **Industry choice at sign-up shapes the app.** Zoho Bigin: "sign up for Bigin
  and pick a template". Choosing a business type sets up the modules (renamed to
  fit) and the pipeline stages for that industry. The blog lists 14 business
  types, and everything stays editable.
  ([Zoho blog](https://www.zoho.com/blog/bigin/bigin-templates.html))
- **Trade packages.** Housecall Pro has industry packages for HVAC, electrical
  and plumbing, and a short account-setup "gameplan": company profile, service
  area, business hours, bank account.
  ([Housecall Pro gameplan](https://help.housecallpro.com/en/articles/2589356-housecall-pro-gameplan))
- **Few steps, each skippable.** Jobber's first steps are a short series done
  before a setup call.
  ([Jobber basic set-up](https://help.getjobber.com/en/articles/first-steps-basic-account-set-up/))
  Square Appointments' setup is: business details → location → online booking
  → first service, and you can skip any step already done. Its beauty page puts
  it as "add your services, business details, and staff".
  ([Square guide](https://squareup.com/help/ca/en/article/5354-square-appointments-guide),
  [Square for salons](https://squareup.com/us/en/beauty/salons))
- **Setup answers decide the first workspace.** In monday.com, what a new
  workspace shows "will depend on the choices you made during the setup
  process".
  ([TechRepublic](https://www.techrepublic.com/article/how-to-use-monday/))
- **Ask little first, more later.** "Progressive profiling" keeps the sign-up
  form to 1–2 fields and asks the rest once the person is using the product.
  ([UserGuiding](https://userguiding.com/blog/progressive-profiling))
- **The agency tool's lesson.** GoHighLevel sets up each business from an
  industry "snapshot", but its own help says integrations, phone numbers, email
  and branding still have to be connected per account afterwards. It added an
  in-app learning layer for first-time snapshot users in 2026.
  ([HighLevel help](https://help.gohighlevel.com/support/solutions/articles/155000005762),
  [snapshot setup guide](https://chat.skool.com/ghl-growth-garage/sub-account-setup-guide))
  Protected Central already has the same kind of thing: owner-only **Industry
  snapshots** for HVAC, roofing, medical billing and e-commerce
  (`worker/src/lib/snapshots.ts`). By the owner's rule, the owner installs them
  and customers never meet them.

The pattern across all of them:
1. Ask **what kind of business** (one tap) and **what you want first**.
2. Show **only that** with 3–5 setup steps.
3. Use the customer's words (jobs, appointments, patients).
4. Keep the rest one click away.

---

## Part E — what to change

Ranked by how much it helps a new customer know what to do.

### E1. Ask two questions at sign-up, and shape the app from the answers (the owner's idea)

**Problem:**
- The app asks nothing (A1), so a plumber and an agency get the same 45 entry
  points and 19-block dashboard.
- The first time it asks about the business is five screens deep in Autopilot
  (B8).
- The help chat asks "What kind of business do you run?" but the answer changes
  nothing (B9).

**Change:** after the code is accepted, one screen with two questions, each one
tap. There is a "Skip" link, but no free-text form.

1. **What kind of business is this?**
   - Home services: plumber, electrician, HVAC, roofing, cleaning
   - Health: doctor, dentist, chiropractor, clinic, therapist
   - Beauty & wellness: salon, spa, barber, fitness
   - Professional services: accountant, lawyer, consultant
   - Shop or restaurant
   - **Marketing agency, or I run this for clients**
   - Something else
2. **What do you want first?** Pick up to two:
   - More customers
   - Answer messages faster
   - Get booked online
   - Post on social media
   - Get more reviews (once Reviews is out of the incubator)

Also ask for **your name** and **business name** here (or on step 1 of the
first run), so the greeting is not an email address.

**What the answers change:**

| Business type | Menu shows | Home tiles | Words used | Booking default | Contact form |
|---|---|---|---|---|---|
| Home services | Home, Customers, Messages, Bookings, Marketing, AI assistant | Jobs booked this week, Messages waiting, New enquiries | customer, job, quote, home visit | "Home visit — 60 min, at the customer's address" | Name, phone, email, **address** |
| Health | same six | Appointments today, Messages waiting, New patients | patient, appointment | "First appointment — 30 min, in person" | Name, phone, email, date of birth (optional) |
| Beauty & wellness | same six | Today's bookings, Messages, Rebook reminders due | client, appointment, service | services list ("Cut & colour, 90 min") | Name, phone, email |
| Professional services | same six + Deals | Meetings, open proposals, enquiries | client, meeting, proposal | "30-minute call — video" | Name, email, company |
| Shop / restaurant | same six (Bookings off for shops) | Orders/enquiries, social posts, reviews | customer | off | Name, email |
| **Agency** | today's full menu **plus** Agency & clients, white-label, sub-accounts, Affiliate | client accounts, campaigns, usage | client, sub-account | as today | as today |

- **"Marketing agency" is the only answer that shows** Agency & clients, Agency
  dashboard, white-label branding, branded login addresses, client sub-accounts
  and the Affiliate program.
- Everyone else can turn them on in **Settings → Features**.
- The goal answer picks **which 3 first-run steps** show (E2) and which one
  AI Autopilot result is suggested.

**How it fits the code:**
- The menu is already one list with per-item flags (`navModel.ts`:
  `agencyOnly`, `ownerOnly`, incubator).
- Add an account-level `businessType` and a `shown modules` list, and filter
  `allModules()` by it.
- **The industry is already half there.** `/signup?industry=<slug>` (from the
  service sites) is kept and recorded on the new account's workspace
  (`crm_workspaces.industry`, `services/industrySetup.ts`). Nothing in the app
  uses it yet; the owner's workspace picker shows "asked for <industry>". The
  sign-up question would fill the same field for everyone, not only visitors
  from a service site.
- **Snapshots stay the owner's.** The owner decided on 2026-10-28 that only the
  install owner chooses and installs snapshots (`docs/claude/app-ui.md`). So
  the sign-up answer would change only what is **shown** (menu, home tiles,
  words, booking default, contact fields). It would not install a snapshot.
  - The owner's Sign-ups & trials and workspace picker already show the
    recorded industry, so the owner can install the matching snapshot by hand.
  - Installing it automatically would be a change to that business rule, and
    only the owner can make it.
- The graphics templates' industry list (`worker/src/lib/design/spec.ts`) and
  the Autopilot intake's "Type it in" answers can be pre-filled from the same
  answer.

**Cost:** a medium redesign. The questions screen and menu filter are small.
Per-type words, booking defaults and home tiles are a few days. Rule: nothing is
deleted or blocked, only shown or hidden, and a "Show everything" switch exists.

### E2. A first-run path of three steps, as the whole first screen

**Problem:**
- The first screen asks for an AI prompt before anything works.
- The real setup list (6 steps, two of them SMTP/DNS and one white-label) is
  third on the page (A1).

**Change:** for a new account, replace the dashboard with **"Let's get your
first result today"** and three big steps. Show the full dashboard only once
they are done or skipped.

1. **Connect your email**, with "Sign in with Google" and "Sign in with
   Microsoft". "Other email (advanced)" opens today's SMTP form. Say what it
   unlocks: "so replies come to you and emails go from your address".
2. **Add your customers**: Import a list / Add one by hand / Find new ones
   (AI Prospecting, for business-to-business types only).
3. **Turn on one thing for your goal**, chosen from the sign-up answer:
   - get booked → share your booking page
   - more customers → "Follow up every enquiry the same day"
   - social → "One post a day for a week"

   It goes straight to the Autopilot *blueprint*, with "Wait for me to review"
   on.

What the first screen should say: *"Protected Central finds customers, answers
them and books them in — for [business name]. Three steps to your first result:"*

**Cost:**
- Steps 2 and 3 reuse what exists, so they are a small redesign.
- "Sign in with Google/Microsoft" for sending means OAuth with the mail
  provider, which is the biggest single help for B2 and B3.
  - It is new work.
  - Google also has to verify the Gmail sending scope before customers can use
    it.
- Until it exists, step 1 should at least say "Gmail: you need an app password"
  with a link and a 3-picture guide, and pre-fill the server details. The paste
  box partly does this today.

### E3. Merge and hide to reach about six areas

**Problem:**
- About 45 ways in (A2).
- Ten jobs done in two or more places (C).
- One word ("workspace") with three meanings.

**Proposed menu for a single business:**

| # | Area (customer words) | Holds |
|---|---|---|
| 1 | **Home** | first-run steps, then today: messages waiting, bookings, new enquiries (like the phone Home) |
| 2 | **Customers** | Contacts, import, lists; Deals as a tab, shown only for types that use deals |
| 3 | **Messages** | *one* inbox: email, website chat, forms, tickets, SMS. Merges Unified Inbox, Support → Conversations, Live help and Tickets. |
| 4 | **Bookings** | Calendar + booking page + services/event types. Moved out of "Sales". |
| 5 | **Marketing** | Email campaigns, social posts (Graphics), find new customers (Prospecting), website/landing pages |
| 6 | **AI assistant** | today's AI Autopilot: one place to ask for a result and see what it is doing |

- **"More tools" page** (one link, with on/off switches): Funnels, Websites,
  Blog & SEO, Sequences, Reports, Media Library, Voice, Knowledge, AI agents
  (Support).
- **Account menu**, not the main bar: Settings, Plan & billing, Team, Help.
- **Remove from a single business's menu entirely:** Agency & clients, Agency
  dashboard, Affiliate program (put it in the account menu as "Refer a
  friend"), Branding, API Validation, Webhooks & Sheets, Infrastructure, Mailbox
  Warmup, the PHP/port diagnostics, and the widget's "help button inside
  Protected Central" switch.
- **The left rail:** remove it (it repeats the top bar), or fix its icons.
- **"Workspace":**
  - Rename the top-bar **Workspace** menu to **Settings**.
  - Call the account "your business" ("Acme Plumbing ▾").
  - Rename Autopilot's "business workspace" to **"AI plan"** or **"goal"**.
  - Keep "business workspace" only for agencies, where one account really does
    run several businesses.
  - This is a recommendation against the owner's current rule, so it is the
    owner's call.
- **Settings:** fold the 14 tabs into 6: Profile & business, Email & messages,
  Team, Plan & billing, Connected apps, Advanced (everything technical).

**Cost:** mostly hiding and renaming (small). Merging the inboxes into one
Messages screen is a redesign.

### E4. Words to replace

| Current | Plain word |
|---|---|
| Business workspace (customer) / My workspace / Workspace menu | Your business / AI plan / Settings |
| AI Autopilot | AI assistant (keep "Autopilot" as the feature name inside it) |
| Protron | keep as the assistant's name, but say what it is the first time: "Protron, your AI assistant" |
| Unified Inbox / Customer Support / Conversations / Live help | Messages |
| Mailbox / sender profile / email provider / SMTP | **Your email** (one name everywhere); "server settings (advanced)" |
| SPF, DKIM and DMARC / sending domain | "Make your emails land in the inbox (advanced)" |
| Seed mailboxes / Warmup | hidden until a mailbox is connected; then "Warm up your new address" |
| Pipeline / Deals / Stage | Jobs or Quotes (trades), Enquiries; "Deals" for agencies and professional services |
| Funnel | Landing page |
| Sequence | Follow-up emails |
| Lead / Subscriber / Status vs Stage | **one** label: New enquiry → Customer (+ "Not interested") |
| Health 34 | hide until checked; then "Email OK / Bounced / Not checked" |
| Speed to Lead | Reply to new enquiries fast |
| 1 workflow · 1 AI agent · 1 schedule / Inputs / Outputs / Destinations | "What it will do · When · Where results go" in a sentence |
| Client / client's portfolio (single business) | your business / your business details |
| Media Center | Media Library (one name) |
| Set-up score 0/100 · +3 pts | drop for new accounts; show "3 of 3 steps done" instead |
| Graphics Designer & Editor | Social posts |
| Sales (as the home of bookings) | Bookings |
| 30 Minute Meeting · Video Call | per type (E1), e.g. "Home visit" |
| "Get Live Help Now! · Online" with a person's photo | "Ask us — our AI answers now, a person follows up" (already said one line lower) |

### E5. The phone app

- **Keep Home as it is.** It is the model for desktop (`40`).
- **Bottom bar:**
  - Home · **Messages** · **Bookings** · Menu for appointment businesses.
  - Home · Messages · **Customers** · Menu for others.
  - Today's "Deals" means little to a salon or clinic.
  - Push notifications already land on messages and bookings.
- **Menu sheet:** show only the six areas and "More tools", the same as desktop
  E3, not 22 places.
- **Leave to the desktop:** connecting email server settings, website, funnel
  and blog building, CSV mapping, Settings beyond Profile/Notifications, Reports
  tables, Autopilot blueprint editing. On the phone, show "Open on a computer to
  set this up" with a link to email yourself.
- **Fix:** pad the bottom of every page by the bottom bar's height, so buttons
  like Create Campaign are not covered (`46`).

### E6. Quick wins (about an hour each)

1. Show **Agency & clients**, **Agency dashboard** and **Affiliate program**
   only when the account has clients or answered "agency". Owners keep them.
2. Remove **"Put your name on it"** from a single business's setup checklist.
   Hide "Branded login addresses" and "Client sub-accounts" from its usage
   list.
3. **Merge "Workspace → Email & SMS setup" into Settings** (it is the same
   page). Use **one name**, "Your email", in the banner, campaign step 3 and
   review.
4. **Don't notify before it matters:** no "seed mailboxes / sending domain"
   notifications until a mailbox exists. When one is shown, give it a Fix
   button.
5. **Ask for a name** (or use the business name) so the greeting is not
   "aiautomationapp+audit1205".
6. **The "code sent" message:** green tick, not an orange warning. Fix the
   label overlapping the code boxes.
7. **Contacts empty state:** "No customers yet — Add one · Import a list"
   instead of "Try adjusting your search or filters".
8. **Contact form:** add **Address**. Source defaults to "Added by hand". Show
   one status, not "Lead" plus "Subscriber". Hide Health until checked.
9. **"From scratch"** must open a blank email, or be renamed "Write it with a
   short brief". Replace the "TaskFlow / Summer 2025" example with one for the
   chosen business type.
10. **One help popup at a time:** don't show "Need a hand with…" while Start
    Live Chat and the account menu are open. Show it once per account, not on
    every page.
11. **Left rail icons:** Contacts ≠ "+", Inbox ≠ phone, Reports ≠ warning
    triangle. Or remove the rail.
12. **The Customers dropdown** must not be see-through. Account menu: Escape
    closes it, and the security blurb goes under "How we protect you" with the
    name first.
13. **Public booking page:** "Loading…" instead of "Loading your workspace…".
14. **The widget form:** visible input borders. Hide the owner-only "help button
    inside Protected Central" switch. Add "How to add this to WordPress / Wix /
    Squarespace" under the embed code.
15. **The Autopilot box on the dashboard:** carry the typed text into the
    wizard's step 1 instead of asking again. Fix the "2 of 5 · Appointments"
    heading.
16. **Phone:** bottom padding so the floating bar never covers a button.
17. **Graphics:** let the headline wrap instead of cutting at 42 characters.
    "Save to Media Library".

### E7. Bigger changes (days)

1. **Sign-up questions + menu and home shaped by business type** (E1).
2. **First-run "three steps to your first result" screen** (E2).
3. **Email connect with Google / Microsoft sign-in** (E2 step 1). It needs mail
   provider OAuth, and Google verification for Gmail sending.
4. **One "Messages" inbox** replacing Unified Inbox and Support's Conversations,
   Live help and Tickets (E3).
5. **Settings → Features** page: every module with an on/off switch and one
   line on what it is for ("Funnels — landing pages that collect enquiries").
   The niche modules start off for single businesses.
6. **Dashboard for returning users:** the phone Home's four blocks, plus at most
   "What the AI did since yesterday" and "Waiting for your yes". Move Pipeline by
   stage, Expected Business Growth, Business progress, Deal Journey etc. to
   Reports.
7. **AI Prospecting for household businesses:** for a plumber, salon or clinic,
   say plainly that it finds *businesses* (landlords, property managers,
   offices). Lead with the ways that bring in household customers instead:
   booking page, social posts, website chat, reviews.

The owner's rules were checked against each proposal:
- Nothing is removed from the app, only hidden or shown.
- No figure shown to a customer is invented. Home tiles count the account's own
  records; "Example scenario" films stay labelled as illustrations.
- The "business workspace" naming change in E3 is a recommendation for the
  owner to decide.

---

## Records made in this audit

| Record | Where | State |
|---|---|---|
| Trial account `aiautomationapp+audit1205@gmail.com`, workspace "My workspace" | Owner's Sign-ups & trials | active |
| Contact "TEST audit person" (`…+audit1205-c1@gmail.com`) | Contacts | active |
| Contacts "TEST audit person 2"–"6" (`…+audit1205-c2…c6@gmail.com`), from `TEST-audit-contacts.csv` | Contacts | active |
| Email campaign "TEST audit", 3 AI-written emails, **draft, never sent** (the Sequences tab also shows 1) | Email campaigns | draft |
| Chat widget "TEST audit widget" | Customer Support → Widgets | draft, not embedded anywhere |
| Design "TEST audit - free boiler safety check this" | Graphics Designer & Editor | draft |
| Prospecting search "Property management companies · Leeds" (59 results, none saved) | AI Prospecting → Recent searches | saved search |
| Default booking page `/book/meet-…` (made by the app at sign-up, not by the audit) | Booking pages | live |
| AI Autopilot wizard: cancelled at the blueprint | — | nothing created (0 of 2 business workspaces) |

**Emails sent:**
- Two sign-in-code emails to the owner's own alias.
- Any welcome email the app sends on sign-up.
- Nothing else: no SMS, and no email to any contact.

**Deleted (owner's yes, 2026-12-05):**
- The whole test account was deleted with **Settings → Security & Privacy →
  Delete your account → type DELETE → Delete permanently**. That removes the
  account and every workspace it owned: the 6 contacts, the draft campaign and
  its sequence, the widget, the design, the saved search and the default booking
  page.
- Afterwards the app's session check answered **401** and the tab returned to
  the sign-in page.
- **Checked from the owner side** after the owner signed back in. Sign-ups &
  trials shows "New this week 0 · On trial 0", and `audit1205` appears nowhere
  on the page. No screenshot was taken, because the page lists other customers.
- The scratch CSV (`TEST-audit-contacts.csv`) was only in the session's temp
  folder.

**Two more findings from the delete step:**
- **Wrong place in the brief.** The brief says "Settings → Profile → delete
  account". It is under **Security & Privacy**. Profile has no delete, so a
  customer looking there will not find it.
- **Browser autofill in the DELETE box.** Chrome autofilled the owner's saved
  email (`azeem@protect…`) into the "Type DELETE to confirm" box. The box should
  carry `autocomplete="off"` (and a `name` that is not email-like), so a
  browser's saved login never lands in a destructive confirmation.
- **The password form on a code-only account.** "Change your password" shows a
  filled "Current password" (••••••••) on an account that was made with an email
  code and never had a password. It should say "Set a password" instead.

**The owner's own sign-in:** the owner's account was signed out of this Chrome
for the test. Sign in again at app.protectedcentral.com.

---

## Follow-up checks (2026-12-05)

Run by a second local session, following
`docs/audit/LOCAL-SESSION-SIMPLICITY-FOLLOWUP-BRIEF.md`. The owner chose all five
parts. Part 1 ran in full. Part 2 was blocked by the Play app itself. The owner
stopped the run before parts 3–5, after the TEST sign-up code had been sent.
Nothing in the app was changed. Screenshots are `47`–`91` in
`docs/audit/simplicity-2026-12/`.

### Part 1 — exactly 1280 px and 390 px, dark and light

**What ran:**
- **Code:** live's own code, `origin/main` at **58526b83**, built locally.
- **Server:** the real Worker (`wrangler dev --local`) with a freshly migrated
  local D1.
- **Browser:** headless Chromium 1255 (Playwright).
- **Account:** a throwaway local account named "TEST", in the local D1 only.
- **Screens:** the 10 screens from the brief, at **1280×800** and **390×844**,
  in **dark** and **light**. Each screen was given 5 s to load, then measured
  and captured.
- **Data:** every list was empty. A Contacts table full of rows was not tested.

**Is staging ahead of live for these screens?** Yes, by one commit.
`git log origin/main..origin/staging -- src/components` shows only **`cac2f545`
"Phone fixes: no 'No connection' while online (Android shell), top bar fits
360px"**. It matters for Part 2.

| Check | 1280 dark | 1280 light | 390 dark | 390 light |
|---|---|---|---|---|
| Screenshots | `47`–`56` | `59`–`68` | `71`–`80` | `81`–`90` |
| Sideways overflow (`scrollWidth − clientWidth`) | 0 on all 10 | 0 on all 10 | 0 on all 10 | 0 on all 10 |
| Elements past the right edge (outside a scroller) | 0 | 0 | 0 | 0 |
| Text running out of its own box | 0 | 0 | 0 | 0 |
| `pageerror` | 0 | 0 | 0 | 0 |
| Console errors | 0 | 0 | 0 | 0 |
| Widget form inputs (`58`, `70`) | **almost invisible**: dark field, no visible border, on a dark card | clear borders, readable | — | — |
| Customers menu (`57`, `69`) | **still see-through**: "Good evening" shows through the menu | solid white, fine | — | — |
| Left rail | fits beside the content (rail ends at x≈64, content starts at x≈90). 9 icons, still Contacts = "+", Inbox = phone, Reports = triangle | same | not shown | not shown |
| Phone bottom bar covers a button (finding `46`) | — | — | **No**, once scrolled to the bottom of all 10 screens | **No** |

**What the screenshots show:**

- **Light mode works.** Every screen themes, and nothing is unreadable. The one
  dark block left in light mode is the dashboard's "Your business, on AI
  Autopilot" film card, which looks intentional (`59`).
- **Faint grey text in both themes.** Small grey labels measure about
  **2.2–3.0 : 1** contrast, below the 4.5 : 1 guideline for body text. The same
  labels fail in both themes:
  - the stat labels on Email campaigns ("TOTAL CAMPAIGNS", "TOTAL SENT", "AVG
    OPEN RATE", "ACTIVE")
  - "0 total contacts · 0 showing" and the email-health line on Contacts
  - the grey subtitles under page titles ("Campaigns · Sequences ·
    Automations", "Account · Email & SMS · Integrations")
  - the warm-up units on Settings → Email & SMS ("emails/day", "reaches
    50/day in 10 days")
  - the film's chapter labels on the dashboard

  The script also reported ratios near 1 : 1 on glass and gradient cards. Those
  were checked by eye and are the script misreading the background, not real
  problems.
- **The welcome card covers content.** The "Welcome — your 7-day trial has
  started" card sits over the page until it is closed:
  - at 1280 it covers the right-hand Autopilot feature cards on the dashboard
    (`47`)
  - **at 390 it covers Create Campaign** (`73`) and the dashboard's "New
    customers this week" tile (`81`)

  So finding `46` has moved. The bottom bar no longer covers buttons, but on the
  first visit this card does.
- **The dashboard is still about 4,890 px tall at 1280**, about six screens.
  It was 4,869 px in the first run.
- **Settings → Email & SMS** looks the same in both themes: the paste box, then
  the warm-up and port forms. Its 11 small number and time fields have very
  faint outlines in both themes.

### Part 2 — the Play app on the owner's phone

**Not completed. The installed Play app is not usable as it is.** The owner
reported this from the phone. No screenshots were taken.

| Check | Result |
|---|---|
| First screen | Opens, but the owner could not tell which account was signed in (see below). |
| Popups / banners in the first 10 s | **"No internet connection" appears about once a minute while the phone is online.** |
| Tapping things | **Almost every tap leads to a "check your internet connection" message.** |
| Account menu / Sign out | **The profile (account) button is pushed off the right edge of the top bar**, outside the phone's frame. So Sign out cannot be reached from there, and the owner could not see who was signed in. |
| Jobs 1, 4, 6, 7, 9, 10 | Not run: the app could not be used. |

**Both problems are already fixed on `staging`, but not in the Play build.**
Commit `cac2f545` (2026-12-05) does two things:
- **The banner:** it replaces the Android shell's error handling with
  `ShellWebViewClient`. Capacitor's `errorPath` showed "No connection" for
  *every* failed page load and every 4xx/5xx. Now it appears only for a real
  network loss, other failures retry once, and the page shows the error code.
- **The top bar:** it moves the cloud, deal-task, appointment and support
  badges from the phone top bar into Menu → At a glance. That leaves New,
  Notifications and Account in the corner, so Account fits at 360 px.

Its own note says it **needs Android build 4**. Until that build is in Play, every
Play user sees what the owner saw.

### Parts 3 and 4 — sending email, the AppSumo tier

**Not run. The owner stopped the run** after the TEST sign-up code was sent. No
mailbox was connected, nothing was sent, and no AppSumo code was used.

Seen on the way, on live:
- **New since the first run: sign-up now has "Sign up with Google"** above the
  email box. It loads about a second after the page, and pushes the email box
  down as it appears, so a quick first click lands in the wrong place.
- **The "code sent" message is still orange with a warning triangle, and "The
  code sent to …" still overlaps the code boxes** (`91`, E6 item 6).

### Part 5 — the delete flow's own findings

The TEST account was never created, so this was **checked in live's code
(58526b83), not in the browser**. `staging` has no changes to either file.

| Finding | Still true on live? | Where |
|---|---|---|
| Delete is under Security & Privacy, not Profile | **Yes** | `src/components/Settings/SecurityCenter.tsx` ("Delete your account") |
| Chrome autofills a saved email into "Type DELETE" | **Very likely.** The box has no `autoComplete="off"` and no `name`, so nothing stops autofill. | `SecurityCenter.tsx:410` |
| "Current password" shown on a code-only account | **Yes.** The change-password panel always asks for the current password. It never reads `passwordSet`, which the delete box already uses. | `src/components/Settings/SecurityPanel.tsx:83` |

### Changes to the ranking in Part E

- **New, above E1: ship Android build 4 (from `staging`) to Play.** Today a
  customer who installs the phone app sees "No internet connection" every
  minute and cannot reach Sign out. That is worse than any of the "confusing"
  findings, because the app looks broken, not just busy.
- **E6 item 10** ("one help popup at a time") now also covers the **welcome
  card**. It must not cover Create Campaign or dashboard tiles on the phone; let
  it sit above the bottom bar's space, or show it once as a toast.
- **E6 items 12 and 14** are confirmed as **dark-mode-only**. Light mode is
  fine; fix the dark-theme menu background and input borders.
- **Add to E6: faint grey labels.** Raise the muted grey text to at least
  4.5 : 1 in both themes.
- Nothing else in the ranking changes.

### For the cloud session: what to fix

Ready to paste. Most important first:

1. **Release Android build 4 from `staging`** (`cac2f545`) to the Play
   testing track, then promote it.
   - Done looks like: the Play app shows no "No connection" banner while online.
   - Tapping a screen opens it, with no connection message.
   - The Account button is fully visible at 360–390 px, and Sign out works.
   - Then the owner re-runs Part 2 of the follow-up brief.
2. **Phone: the welcome card** ("Welcome — your 7-day trial has started")
   covers Create Campaign and the dashboard tiles at 390 px. Keep it clear of
   page buttons, or show it as a one-time toast.
3. **Dark mode: the Customers dropdown** is see-through. Give it a solid
   background.
4. **Dark mode: the chat widget form's inputs** (Customer Support → Widgets →
   New) have no visible border. Use the same border as in light mode.
5. **Faint grey labels** (stat labels, page subtitles, Contacts counts, warm-up
   units) are 2.2–3.0 : 1. Raise them to at least 4.5 : 1 in both themes.
6. **The "Type DELETE" box** (`SecurityCenter.tsx:410`): add
   `autoComplete="off"` and a non-email `name`.
7. **The change-password panel** (`SecurityPanel.tsx`): when
   `passwordSet` is false, show "Set a password" with no "Current password"
   field.
8. **Sign-up:**
   - "We sent a six-digit code…" should be a green success message, not an
     orange warning.
   - "The code sent to …" must not overlap the code boxes.
   - Reserve the space for "Sign up with Google" so the email box does not jump
     when it loads.

### Records made in this follow-up

| Record | Where | State |
|---|---|---|
| A sign-in code requested for `aiautomationapp+audit2-1205@gmail.com` on live `/signup` | Owner's Gmail (one code email) | **Code never entered**, so no account should exist. To confirm: the owner signs back in and checks Sign-ups & trials for `audit2-1205`. |
| Local account `test-audit@test.dev` ("TEST") | A scratch local D1 on this PC only | Never on live. It goes when the scratch folder is cleared. |

- **Emails sent:** one sign-in code to the owner's own alias. No SMS. Nothing to
  any contact.
- **Deleted:** nothing, because no live record was made.
- **The owner's own sign-in:** the owner's account was signed out of this
  Chrome, with the owner's yes. Sign in again at app.protectedcentral.com.

### One prompt for the cloud session (everything above, plus the owner's support report)

The owner reported on 2026-12-05 that **a normal customer can see the owner's
support widget, and the tickets the owner's account received**, and asked for
the owner's chat support (and appointments) never to be shared with regular
customers.

This session read live's code (58526b83) for that report:
- **The server looked properly scoped.** Every query in `routes/engagement.ts`
  binds `account_id`, and `workspaceAccess` lets an account open only
  workspaces whose `owner_email` is its own.
- **The ticket lookup filters by the asker's own email.** That is
  `my_tickets`/`ticketsFor` in `routes/engage.ts`.
- **The in-app help button is the owner's widget by design.** It is
  `houseWidgetKey`, which picks the install owner's `in_app` widget.

So this session could not find the leak in the code. **It has not been
reproduced in a browser.** The prompt below asks the cloud session to reproduce
it first.

```text
Repo azeem-654/calude. Read CLAUDE.md, then docs/claude/security.md and docs/claude/platform.md.
Work on a branch from staging, land on staging as usual. Do not promote to live.
Full findings: docs/audit/2026-12-04-simplicity-audit-results.md on branch local/results,
section "Follow-up checks (2026-12-05)", screenshots docs/audit/simplicity-2026-12/47–91.

0. SECURITY FIRST — the owner's support must never be visible to customers.
   The owner saw, as a normal customer, the owner's own support widget and the tickets the
   owner's account received (and possibly appointments/meetings).
   Where I saw it (owner to fill in: phone app or web, which screen, which account):
   ______________________________________________
   A first look at live's code (58526b83) found no unscoped query:
   - routes/engagement.ts binds account_id everywhere.
   - workspaceAccess checks owner_email.
   - engage.ts my_tickets filters by the asker's email.
   So reproduce before fixing:
   a) On local D1, make the install owner (the one crm_users row with account_id NULL and
      role 'agency'). Give it a live in_app widget, a conversation, a ticket from a third
      address, and a booked meeting. Then make a fresh customer sign-up.
   b) As the customer, at 390 and 1280, open every support surface and list anything that
      belongs to the owner:
      - Customer Support: all 13 tabs, especially Widgets, Tickets, Conversations, Live help
        and Meetings
      - the top-bar support badge
      - the dashboard "waiting" card
      - phone Menu → Support (MobileSupport)
      - the help chat's "Check ticket status"
      - booking pages and Calendar
   c) Repeat in ONE browser tab: sign in as the owner, sign out without reloading, sign in
      as the customer. Check whether module-level caches carry the owner's lists across:
      services/supportPulse.ts, services/engagement.ts, the in-memory picture cache, and any
      crm_* localStorage key that is not tenant-prefixed.
   d) Do the same in the Android shell if you can. The owner could not tell which account the
      Play app was signed in as (item 1), so it may have been the owner's own account.
   Fix whatever leaks. Then make it explicit:
   - The only owner thing a customer may meet is the in-app help button itself.
   - Through it, a customer sees only their own conversation and the tickets raised from
     their own email.
   - A customer never sees the owner's widget list, inbox, tickets, live-help queue or
     meetings.
   - A customer's widget form must not show "Use as the help button inside Protected
     Central", which is owner-only.
   - Add each surface to npm run test:security (customer token → owner data must be refused
     or empty).
   - Clear support caches on sign-out.
   If nothing leaks, write down exactly what the owner most likely saw, and make the help
   chat say plainly "This is Protected Central's own support — your customers' chats are
   under Customer Support".

1. Android build 4 from staging (commit cac2f545) to Play testing, then ready to promote.
   The Play app today:
   - shows "No internet connection" about once a minute while online
   - shows a connection message on almost every tap
   - pushes the account button off the right edge of the top bar, so Sign out and
     "who am I signed in as" cannot be reached
   Done = none of the above at 360 and 390 px on a real phone, and Sign out works.

2. Phone: the "Welcome — your 7-day trial has started" card covers Create Campaign
   (Email campaigns) and the dashboard tiles at 390 px. Keep it clear of page buttons,
   or show it once as a toast.

3. Dark mode only:
   - the Customers top-bar dropdown is see-through ("Good evening" shows through it).
     Give it a solid background.
   - the chat-widget form's inputs (Customer Support → Widgets → New) have no visible
     border. Use the light-mode border.
   - the 11 small number/time fields on Settings → Email & SMS have very faint outlines in
     both themes.

4. Faint grey labels, 2.2–3.0:1 contrast in both themes. Raise them to at least 4.5:1:
   - the stat labels on Email campaigns
   - "0 total contacts · 0 showing"
   - page subtitles ("Campaigns · Sequences · Automations")
   - the warm-up units on Settings → Email & SMS
   - the dashboard film's chapter labels

5. Delete account (src/components/Settings/SecurityCenter.tsx:410): the "Type DELETE" input
   needs autoComplete="off" and a non-email name. Chrome put a saved email in it.

6. Change password (src/components/Settings/SecurityPanel.tsx): when the account has no
   password (passwordSet false, as the delete box already reads), show "Set a password"
   with no "Current password" field.

7. Sign-up (/signup):
   - "We sent a six-digit code…" should be a green success message, not an orange warning
     triangle.
   - "The code sent to …" must not overlap the code boxes.
   - Reserve the height of "Sign up with Google" so the email box does not jump when it
     loads.

Then the quick wins in Part E6 of the same results file, in order. Verify each change at
390 and 1280 in dark and light (verify-in-browser skill): no overflow, no pageerror.
Report what changed, what was tested, and what is left.
```
