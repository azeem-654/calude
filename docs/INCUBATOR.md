# The incubator

Things that are built, deployed to **both** sites, and switched on only on
**testing.protectedcentral.com** (and on a developer's machine). The live app,
app.protectedcentral.com, runs the same code with them switched off. Kept here
so that nobody — the owner, or a future session — promotes something believing
it is live, or switches one on without the testing it was held back for.

**"What do we have in the incubator?"** — the answer is the *In the incubator*
list below. Keep it current: a session that incubates or releases something
edits this file in the same commit.

## How the switch works

`src/services/features.ts`:

- `REHEARSING` — the incubator. A name in that list is on where
  `isRehearsal()` is true (the testing site, `localhost`, `*.workers.dev`
  previews — `src/services/hosts.ts`) and off on the live app. It is decided by
  the address in the browser, not at build time, so one build serves both.
- `PARKED` — off on **both** sites until the owner asks for it back.

`featureReady('<name>')` is the only check; nothing else decides it.

**To send one live:** take its name out of `REHEARSING`, delete its section
below (one line under *Released*), remove its card from the home page's
**Coming soon** section (`src/components/Site/UpcomingSection.tsx`, which
lists the incubator for visitors — "Coming soon" on live, "In testing now" on
testing) and, if it earns one, add it to What's new; push to `staging`, check
it on the testing site once more, then **Actions → Promote testing to live**.
A feature newly incubated gets a card there too, if the owner wants it shown.

## In the incubator (testing site only)

### `client-finder` — Protected Central as an AI client finder (since 2026-12-31)

The owner is moving the product to finding customers (`docs/CLIENT-FINDER-PLAN.md`)
and asked for every other feature to be hidden "for now". While it is on:

- a **left menu** (`components/Finder/FinderNav.tsx`) replaces the top bar and
  the icon rail: Dashboard, Campaigns, Approvals, Find people, Inbox, Contacts, Calendar,
  Booking pages, Settings, Plan & billing, and for the install owner the support
  desk, sign-ups, lead library and content review;
- `/` is one box, **Paste your website**, until there is a business workspace,
  then that business's dashboard (`components/Finder/FinderHome.tsx`), on a
  phone too;
- everything else is off the menus, search and Settings → Features. **Nothing is
  removed or stopped**: addresses open, records stay, scheduled work runs;
- the box opens the **set-up** (`components/Finder/FinderSetup.tsx`): four cards from
  the website to ten real businesses and an example email. It sends nothing.
  Its server half (`/api/client-setup.php`, the every-minute cron) is not behind the
  switch, but only these screens start one;
- **campaigns** (`/campaigns`, `/approvals`): find and check businesses, or take a CSV,
  and wait for the customer's yes, then write to the approved (`/sent`) through the
  owner's own mailboxes (`/sending-network`). Nothing can go out before the owner
  connects an outgoing mail server there. What people answer, with a draft for
  each, is the Inbox (`/replies`). Automatic management of them is off until the
  customer switches it on. Without the switch the
  addresses lead to AI Autopilot, which search still finds while it is on;
- the wizard offers only what finds and answers customers
  (`projectSolutions.ts` `FINDER_SOLUTIONS`, `protron/intake.ts` `START_CARDS`);
- the floating Protron and the sign-up questions are not drawn, and light is the
  look until dark is chosen;
- the **public home page and prices** are its own (`Site/FinderSite.tsx`,
  `Site/FinderPricing.tsx`), and sell nothing that is hidden.

Ask with `clientFinder()` (`services/clientFinder.ts`), not `featureReady`: it
also knows whether this browser asked for the old layout. The install owner does
that from the account menu, **Open the old layout** (and **Back to the client
finder** there); a browser test of the old layout or a hidden module sets `pc_classic_layout`
in every context it opens, as the ones in `test/` do.

Before release: the plan's other steps, and the decision about customers who
already have the hidden features (plan §6). With the release itself, two
lines change together: `client-finder` leaves `REHEARSING`, and `FINDER_RELEASED`
(`worker/src/lib/publicPages.ts`) turns on. The second moves what only the Worker writes
and is written already (2 January 2027): the titles, the words a search engine reads on
the home page and the prices, the guides' look and menu, and what the help assistant knows.
Testing shows the last two now. `npm run test:seo` fails when the two lines disagree.
Still to write or decide: the five `/features` pages and the comparison page, which
describe the old product (nothing on the new pages lists them, but some guides link to
them and search engines know them); and the terms, which say nothing about credit or the
index yet (`docs/LAWYER-QUESTIONS.md`). `client-finder` must not be released before
`payg`: its pages quote the price for an email.

### `payg` — pay as you go and credit (since 2026-12-26)

No monthly fee, $0.04 for each AI-written email sent, $30 of free credit, and
the two monthly plans offered to agencies as **Agency** ($97) and **Agency
Plus** ($297). Modelled on Explee at the owner's word. Rules:
`docs/claude/money.md`, *Credit*; costs: `docs/PRICING.md`, *Pay as you go*.
Two switches: this name, and `PAYG` on the Worker (staging's vars only).

To try it on testing: Workspace → Sign-ups & trials → **Pay as you go** →
*Make a test customer*, sign in with it in a private window, Plan & billing.
Credit can be given there too. Buying needs Creem's **test** key connected on
the testing site; a live key is refused there.

Before release: the list at the end of that PRICING.md section.

### `protron-live` — talking live with Protron (since 2026-11-14)

Real-time speech-to-speech (`services/protron/live.ts`, `/api/live.php`): the
wizard's **Talk live** button and the floating panel's live talk, plus the
hands-free turn-by-turn **Talk mode** and the Talk chip on the launcher.
Held back because "it keeps on failing" (the owner, 2026-11-14 — "The live
voice could not connect" on the wizard). On live, Protron is a chat: type, or
record a voice message (the microphone button — recorded, transcribed, sent).

Before release: a live session that opens first time on Chrome, Safari and a
phone; a drop recovering on its own; no "could not connect" with a working key.

Rebuilt 2026-12-24 (`docs/claude/protron.md`, "Talk live's line"): a one-time
ticket, a Durable Object on testing (`LIVE_LINES`, not bound on live), and a
record of every attempt in `crm_live_attempts`. Checked against a stand-in for
Google and, by the site itself, the real one; the owner talked from their own browser for four minutes on 2026-12-24 ("going very well").
On release, bind `LIVE_LINES` for live too, or live talks run in the Worker.

### `protron-hands` — Protron working the screen (since 2026-11-14)

Protron's coral pointer, `press_button`, `fill_form`, `draft_social_post`
(typing into a form), and an approved plan driving the wizard by pressing its
buttons (`autoDrive`). Also the public site's story of it: the home page's
Protron section, the platform film and What's new show the chat version on
live (`agent` in `SiteHome.tsx`). Held back because "that's making the thing
complex" and some of it still needs fixing; the owner does not want the
AppSumo review to meet it half-finished.

On live, Protron still answers, opens screens, creates contacts and pipelines
on Confirm, drafts workflows, and an approved plan opens the AI Autopilot
wizard with the plan in its box — the customer presses the buttons.

The dashboard film keeps its "Runs the app" chapter (owner, 2026-11-14:
"that's definitely gonna come in the app"); where this is off, the chapter is
labelled **Coming soon** with an "Upcoming feature" badge on the picture
(`HANDS` in `AutopilotFilm.tsx`) — both disappear on release with no edit.

Before release: the pointer and autodrive e2e (`protron-brief.e2e.mjs`,
`protron-live.e2e.mjs`) green at 390 and 1280 on the testing site, and the
film checked against what the app really does.

Since 2026-12-10 it also holds **`press_after_ok`** — Protron pressing a
send / launch / schedule / publish / save button after the customer's yes,
spoken or pressed (docs/claude/protron.md, the 2026-12-10 brief). With
`hands` off it is refused and never offered.

### `protron-acts` — the floating Protron as a builder (since 2026-11-14)

Since 2026-12-10 the floating Protron is **docked on the right** on a wide
screen (a quarter of the window, always open, a rail when minimised) — it
exists only where this flag mounts Protron, so live is unchanged.

Owner, 2026-11-14: "just keep the floating Protron for the customer support
and not for establishing and executing things … keep that executor in the
incubator." With it off (live), `Who.acts === false`: `checkCall` refuses and
`describeActions` hides every action in `EXECUTES` (`actions.ts` — create a
contact or pipeline, a prospect search, a workflow draft, a set-up plan,
starting a business workspace, the business profile, and the hands actions);
`brain.ts` gives the model a support job instead of the builder's
(`support`); the offline matcher never offers to build and points a fault at
**Report a problem**; starters are questions plus the report chip; the panel
says **Help & support** and greets as the support assistant. Opening a
screen, counts and listing business workspaces stay — that is how support
shows somebody where to go. The wizard's Protron (New business workspace) is
not the floating panel and is unchanged.

Since 2026-11-15 (owner: "remove only the floating Protron from the live
site") the floating Protron is not drawn at all where this is off — App.tsx
mounts it only with `protron-acts` on. On live, its support answers are the
help button's Live chat and its Report a problem is the help button's.

**Report a problem** is *not* incubated — it is on both sites, now on the help
button (see `docs/claude/platform.md`).

Before release: the owner decides Protron should build again on live; the
pure tests P14 (support) and P13 (hands) still pass.

### `video-studio` — AI Video Studio's editing and Shorts (since 2026-11-14)

Owner, 2026-11-14: "hide the features of video editing and creating shorts
from the live site and keep it in the incubator, because I saw several
problems there which needs to be fixed before it goes live." With it off
(live): `/video-studio` is the **Media Library** with only its pictures
(`PicturesOnly` — no recorder, recordings, projects, Quick Shorts, Repurpose,
Brand Kit, Exports, Publish or Templates tabs); the editor, `?new=1` and any
other tab show "Video editing and AI Shorts are coming soon"; the sidebar and
search say **Media Library**; the contact's AI Shorts tab, the business
workspace's Videos box, the dashboard's AI Shorts tile, the Usage card's Video
meters, the price cards' and comparison's video lines, the home page's "AI
Shorts", the trial FAQ's Shorts count, the 12-month plan's Shorts bullet and
the help button's mention of AI Video Studio (`houseKnowledge.ts`, by
`APP_ORIGIN`) are gone; Autopilot's Video Content solution offers only the
YouTube channel → articles and posts. The plan table and its meters are
unchanged (display only), the Worker's video routes and `VIDEO_CRON` still
run, and an existing video project keeps processing.

Before release: the owner's list of Video Studio problems fixed
(`docs/claude/video-studio-overhaul.md`), `test:studio` and the Video Studio
e2e green at 390 and 1280 on the testing site.

### `reviews`, `jobs-revenue`, `online-shop`, `trade-services`, `medical-billing` (since 2026-11-18)

Owner, 2026-11-18: move Reviews into the incubator, because reading Google
reviews needs the Google Maps (Places) key, which Google refuses until a $30
deposit is paid ("by the time I'll arrange this money, then we'll get that
module live"). In the same message, Jobs & revenue, the e-commerce set-up, the
plumbing/electrician (trade) contracts and medical billing are "not part of
our current structure now" and go with it.

With them off (live): no menu row, rail button, palette result or dashboard
tip (`navModel.ts` `HELD`, `Sidebar.tsx`, `TopNav.tsx`, `Dashboard.tsx`); the
addresses `/reputation`, `/jobs`, `/sell`, `/growth`, `/snapshots`, `/rcm`
show "… is coming soon" (`shared/Incubated.tsx`, `App.tsx`); AI Autopilot
neither offers nor accepts the Reputation Management or E-commerce Store
solutions (`isOffered` in `projectSolutions.ts` — the catalogue keeps them so
a business workspace saved on testing still reads) and Local Business Growth
drops "More reviews"; the market feed has no Reputation instrument; Protron's
screen notes and the help button's facts (`houseKnowledge.ts`) neither list
nor sell them. The Worker's routes are unchanged.

Before release (`reviews`): the Google Maps key accepted (Settings →
Platform services shows it Working), or SerpApi carrying review reads on its
own — a refused Maps key now hands over to SerpApi (`serpReviews.ts`); the
Reviews e2e at 390 and 1280 on testing. The others: the owner asks for them.

### `protron-chrome` — Protron for Chrome (since 2026-12-10)

Settings → Integrations → **Protron for Chrome** (`src/components/Settings/ProtronChrome.tsx`):
connecting a browser, the browsers connected, what Protron did in them. The
extension itself (`extension/`) is loaded by hand until it is in the Chrome
Web Store; its server route works on any host for a paired browser
(docs/claude/extension.md). On live the card is not shown.

Before release: the extension in the Chrome Web Store, tried by the owner on
a real Google Sheet, a real job application (stopping at Submit) and a
contact form; the plan steps approved (OWNER-CHECKLIST row 74).

### `phone-calls` — AI phone calls on the workspace's Twilio (since 2026-12-10)

Customer Support → Voice → **Phone calls** (`src/components/Engagement/PhoneCalls.tsx`):
choosing the Twilio number a voice agent answers, **Call me to test**, and the
call log with transcripts; the Usage card's *Phone* group. Server side:
`routes/voiceCalls.ts` (docs/claude/platform.md, *Telephony*). On live the
Voice tab says calls are not switched on yet.

Before release: one inbound and one outbound call on testing that the owner
has heard end to end (greeting, talking over it, transfer, hang-up, the
transcript in the log, minutes counted once), and the plan minutes approved
(OWNER-CHECKLIST row 72).

Since 2026-12-24 the same flag also holds back the **Customer journey**
(Customer Support → Voice → Customer journey,
`src/components/Engagement/CustomerJourney.tsx`; `docs/claude/platform.md` →
*The customer journey*): the AI rings a customer who agreed to it, books a
time, rings the owner two minutes before, joins both on one call, takes notes,
reads them back and sends a quotation with an advance to pay. The quotation
page `/sq/<token>` is public and has no flag; nothing makes such a link
without the screen. **Run a demo** exists only where the testing lock does.

Before that part is released: two full runs with real phones, one of them
showing that the owner's call goes on after the customer hangs up; a payment
in Stripe test mode; and the legal points in OWNER-CHECKLIST row 72 answered.

### `whatsapp` — WhatsApp Business on the official Cloud API (since 2026-12-12)

Settings → Integrations → **WhatsApp Business** (a workspace's own Meta app and
number) and the reply box on WhatsApp threads in the Inbox
(`routes/whatsapp.ts`, `docs/claude/platform.md` → WhatsApp). Messages in
become contacts, Inbox threads and, if chosen, deals. Held back until one real
number has been connected and a real message has gone both ways — the code has
only met a test that plays Meta (`npm run test:whatsapp`).

Before release: a real Meta app connected on testing, a message received and
answered, a template sent outside 24 hours, and STOP honoured.

Since 2026-12-14 the same card also switches on **WhatsApp calls answered by
the AI voice agent** (through the workspace's Twilio; `docs/claude/platform.md`
→ WhatsApp calls). Before that part is released: one real WhatsApp call
answered in Urdu and one in English, a hand-over to a person, and one business
call after the client tapped Allow.

### `construction` — the construction modules for Al-Azeem Engineering (since 2026-12-12)

The **Construction** business type (sign-up questions, Settings → Features),
**Estimating** (rate library, steel estimates, Settings), **Design reviews**
(the engineer's sign-off), **Quotations** (PDF, approval limits, the
client's link at `/q/<token>`) and the **Project tracker** (stages, site
photos, milestone invoices and payments; the client's project page at
`/c/<token>`), with each later release of
`docs/CONSTRUCTION-PLAN.md` (design sign-off, quotes and their follow-up
reminders, WhatsApp, PKR milestone billing and PayFast pay links) behind the
same name. The **Steel construction** industry snapshot
sits with the other snapshots under `trade-services`. Held back because it is
new and built for one business first; the plan's ledger says what is done.

Before release: the owner runs one real enquiry through it on testing — the
type chosen, the snapshot installed, rates entered, an estimate saved, the
engineer approving it with their own login, a quote sent and opened by a
client. On testing the whole site, the client's quote link included, is
behind the password lock, so a real client can open a quote only once it is
live (or with the testing password).

### `office-mode` — the AI office and AI staff (since 2026-12-16)

`/office` (**AI office** in the Workspace menu, and the briefcase button at the
top right): the 3D office from the owner's preview and the Team page, hiring
AI staff (interview, then hire), their drafts waiting for approval, managers'
goals and 9 AM summaries, and the one monthly bill for office rent, salaries
and the caller plan — card in dollars or PayFast in rupees on the operator's
own merchant account (`docs/claude/office.md`). Two switches: this name in
`REHEARSING`, and `OFFICE_MODE: "on"` in staging's vars in `wrangler.jsonc`,
without which the server refuses every action that could take money.

Before release: the owner confirms the prices and the two pricing decisions in
OWNER-CHECKLIST 78, connects PayFast for office bills and makes one sandbox
payment; set `OFFICE_MODE` on live in the same change that releases the name.

### `protron-sun` — Protron's sun as the dashboard (since 2026-12-20)

`/` on a computer (and `/?full=1` on a phone) is Protron's sun
(`components/ProtronSun`, `docs/protron-sun/README-INTEGRATION.md`): every
business workspace around Protron and the 24 services, each piece of work
opening its real screens on the map (the module pages in embed mode,
`?embed=1` inside a frame). The old dashboard is at `/reports` (**Classic
dashboard** in the Reports menu). While it is on, the Office toggle and the AI
office menu entry are hidden (`/office` still opens). Protron gets three read
actions (`sun_overview`, `sun_open_workspace`, `sun_show_service`) only where
the name is on. Server: `/api/network.php`, no switch of its own — it only
reads.

Before release: the owner tries it on testing. Every service now has its
counter and, where the data names a business workspace, its items (README
"Data"). Since 2026-12-21 **Protron at work** (toolbar, on by default per
viewer) opens up to three pieces of work that need it and works in every
screen of every open window at once (`ProtronSun/paneAgent.ts`): it reads,
types AI-proposed changes into the real forms without saving, and points at
the button that is the customer's. Each window has **Take control** /
**Hand to Protron**. It needs `protron-hands` (testing only) and spends the AI
allowance through `/api/ai.php` like any Protron turn — one pass per screen
each time a window is handed to it. Since 2026-12-24 the map is the whole
window with the menus over it, business workspaces can be moved and stay put,
and one workspace's open screens stand in a column in its own order.

### `marketplace-monitor` — the Marketplace monitor (since 2026-12-21)

`/marketplaces` (Sales → Marketplace monitor): the customer's own listings on
Amazon, eBay, Etsy, Walmart, AutoTrader, Gumtree, Daraz, OLX, PakWheels, noon,
AliExpress and Shop, each read from its **public page** daily by the cron
(`lib/marketCheck.ts` `runMarketChecks`, before the digests) and on Check now
(once in ten minutes): live, gone, out of stock, the price the page shows
against the price they set. Only those sites are fetched, each redirect hop
checked; a refused read says so and shows no price. Nothing signs in to a
seller account (that would need each marketplace's API and the customer's
keys — not built). Server: `/api/marketplace.php`, migration 0125; no switch
of its own, the page and menu are off on live. Tests: `npm run test:market`,
`test:security` (listings), `test:forms` (the listing form).

Before release: the owner watches a few real listings on testing for a week
and checks which marketplaces refuse a read from Cloudflare (Amazon is the
likely one) before saying it on the site.

### The public site's side of the 2026-11-18 five

On protectedcentral.com (`Site/siteFeatures.ts`): the service sites /hvac,
/roofing (`trade-services`), /medical-billing (`medical-billing`) and
/ecommerce-management-services (`online-shop`) are a real 404 on live
(`isKnownPublicPath(path, host)`; the Worker reads `servicesPublic`, the same
hosts) and their cards, prices, links, FAQ words, logo roles and changelog
lines are gone; Reviews leaves the cloud list and the logo strip; the module
recordings are made with the incubator off. **Coming soon** carries a small
card for Reviews, Jobs & revenue and Online shop — remove a card when its
switch is released. Since 2026-12-25 (owner) live says nothing of managed
services at all: their Coming soon card is gone, `/growth-service-terms` is a
404 there with the service sites, and the refund policy's *Done-for-you
services* section (`LegalSection.service`) and the enquiry box's hint show
only where the services do.

## Parked (off on both sites)

- **`protron-speaks-first`** — the panel opening by itself after 10 s idle,
  on an error, a frozen page or a dialog opened three times. Off since
  2026-11-14: "only turn on the floating bot whenever it's clicked on." Its
  idle menu is hidden with it.

## Released

When a feature leaves this list, note here when and why, in one line.

- **`protron`** — Protron's floating chat — released to live on 2026-11-13 at
  the owner's request ("switch it on for live"). Its live talk and screen
  driving went back into the incubator on 2026-11-14 (above).
- **`prospects`** — prospect search — released 2026-10-01 once it searched
  Google Maps on the owner's key.
