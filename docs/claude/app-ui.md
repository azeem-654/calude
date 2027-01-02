<!-- Moved from CLAUDE.md, word for word: read this before working on the top bar and the dashboard. -->

## Every screen is its own download (PERF-1)

`src/App.tsx` loads each route through `screen()` (React.lazy): the first load
is the shell plus the screen opened (main chunk ~130 kB gzip, was 1.25 MB).
A chunk a deploy removed reloads the page once (`pc_chunk_reload` in
sessionStorage stops a loop). **A lazy screen must import the CSS its class
names need** — one bundle hid that `PricingParts.tsx` used `site.css` without
importing it. Rail buttons carry `aria-label` = their tooltip, and the tooltip
shows on `:focus-visible` too (UX-1).

## The phone layout (`src/components/Mobile`, 2026-12-03)

At phone and small-tablet width (`services/phone.ts`, ≤820px — the same in a phone's browser and
in the Android app, which loads this site) `App.tsx` loads `MobileShell`, and
`/` shows `MobileHome` (`?full=1` gives the desktop dashboard), `/support`
shows `MobileSupport` (on a computer `/support` goes to the desk's inbox). All
three are their own downloads, fetched only on a phone. The look is the
owner's references: General Sans (self-hosted, `Mobile/fonts`, Fontshare free
licence), cream `#f6f7ed`, blush `#f7eded`, ink `#1f1f1f`, grey `#f4f4f4`;
Support in teal.
- `MobileShell` sets `html.pc-mobile`; `mobile.css` then folds the header into
  one row (module pills and the theme/inbox buttons hidden), hides the
  floating help launcher, its placeholder, the report button and Protron, and
  pads `.app-main` for the bottom bar. The bar: Home, Support (with the
  waiting count from `supportPulse`), Contacts, Menu. Menu = help & live chat,
  Report a problem, every module (TopNav's filters), Appearance
  Light/Dark/Match phone (`theme.ts` `setThemeChoice('system')` follows
  `prefers-color-scheme` live), Settings, Sign out.
- **Owner and customers differ** (owner, 2026-12-03; `Mobile/who.ts`): the
  install owner's bar is Home, Support, Contacts, Menu, Menu opens on
  "Supporting your customers" (Support, Problem fixes, Unified Inbox), and Home
  leads with the Support waiting card. Everyone else: Home, Contacts, Deals,
  Menu; Home shows the AI Autopilot card unless they run a support desk
  (`supportPulse.hasData`). Audit brief for every screen at phone size:
  `docs/audit/LOCAL-SESSION-MOBILE-AUDIT-BRIEF.md`.
- Phone pieces carry `data-noinvert` and real dark colours under
  `html[data-theme="dark"] .pm` rather than the page-wide inversion.
- `MobileHome`: tasks due today / overdue (`dealTasks`), people waiting in
  Support, new contacts per day this week, open deals and win rate — all from
  the workspace's own records, zero when empty. `MobileSupport`: chats and
  tickets in one list (engagement `conversations` + `tickets`), filters, search,
  each opening the desk (`?tab=inbox&c=` / `?tab=tickets&t=`).
- Other screens are still the desktop screens at phone width (no sideways
  scroll); redesigning them one by one is the next step.
- **Mobile audit fixes (2026-12-03, `docs/audit/2026-12-03-mobile-audit-results.md`
  on `local/results`).** The bar hides while any dialog, sheet or panel is
  open: MobileShell looks for a fixed, window-sized element under the middle
  of the screen and sets `html.pm-covered` (dialogs are written fifty ways, so
  it looks rather than asks; lowering the bar's z-index would bury it under
  screens' own sticky bars). `services/backClose.ts` `useBackClose` makes
  phone Back close a panel (one history entry at the same address, tagged
  with its depth; the panel's own close takes it back off) — the contact
  panel and an open Unified Inbox message use it. A contact is one scrolling
  page on a phone with a sticky Close / Edit bar and sticky tabs; Contacts is
  a card list (`data-testid="contacts-cards"`) with filters behind "Filters &
  tools"; Unified Inbox shows the list, then the message (`.ib-panes
  data-view`); deal cards get a ⋯ under `(hover: none)`; Calendar opens on Day.
  Desktop screens shown on a phone are adjusted from `mobile.css` by class
  names (`mkt-*`, `dl-stats`, `eg-tabs`, `cl-*`, `pg-head`, `cal-*`) with
  `!important`, because their styles are inline. Dark mode now counter-inverts
  `canvas` and inline `background-image: url(…)` as well as img/video/iframe.
  Menu: Help and live chat is always listed (it says when no help widget is
  live), AI Prospecting sits under AI Autopilot, Dashboard opens
  `/?full=1`, Settings opens Profile, and nothing is listed twice.
  Polish rows: Deals on a phone shows one stage at a time with a row of stage
  names above (`dl-stage-nav`, snapping `dl-board`); the deal panel's dead
  Share / More became Delete; the template gallery draws 8 (phone) or 24
  cards at a time with "Show more"; Live help says when it could not check
  instead of staying on "Loading…"; the testing banner is one line on a
  phone. Helpers for desktop screens: `pm-wrap` (title wraps), `pm-tap`
  (40px target), `pm-fade` (sideways row fades at its edge).
  Load speed (#43, #47): Video Studio's first screen is its own 29KB chunk;
  the editor, upload form and other tabs are `lazy` (the first screen went
  from ~620KB to ~230KB). Medical billing and Jobs & revenue were slow
  through database trips in a row, not size: their workspace check is one
  query, settings are read beside the access check, and each overview is
  one `DB.batch` (Medical billing's access log is in the same batch, as an
  insert-if-not-recent). Keep new reads in those batches.
- Measured (slow 4G, CPU ×4, 390px): Home ready in 4.6 s, 512 KB, vs 789 KB
  for the full dashboard.

## The client finder's shell (`src/components/Finder`, `client-finder`, 2026-12-31)

On testing this takes the place of the top bar, the icon rail and both home
screens described below; what it is and how to get the old layout back is in
`docs/INCUBATOR.md`, the plan in `docs/CLIENT-FINDER-PLAN.md`.

- **One list still decides every menu**: `navModel.ts` `finderGroups()` picks the
  screens out of the full list, so to bring one back add its address there. The
  left menu, the phone's Menu, search and Settings → Features all follow.
- `FinderNav` also does what screens relied on the top bar for (theme, ⌘K,
  `revealPath`, `CaptureMerger`, `--app-nav-h`/`--app-hdr-h`, which are 0 on a
  computer: nothing is above the page).
- Which business workspace is shown is `services/currentProject.ts`, per browser
  and account. Dashboard figures are `workspaceProgress`, the same reading as a
  business workspace's Overview; a failed reading says so and never shows a 0.
- Its colours are classes in `finder.css`, written light: dark mode's inversion
  does the rest, and the ember recolouring (which matches inline styles) does not
  touch them.
- `npm run test:clientfinder` drives it at 390 and 1280.

### Setting up a business (`FinderSetup.tsx`, `/api/client-setup.php`)

One row in `crm_client_setups` per business being set up, finished ones included.

- **`answers` is written only by the customer and `found` only by the jobs**, so a
  job finishing late can never put back an old word. `business()` in
  `lib/clientSetupPlan.ts` lays one over the other; the screen and the server use
  the same function.
- **One small job a request**: `read → understand → near`, then `groups → count`,
  then `find → check → write`. The browser asks for the next one (`step`); 45
  seconds after it stops asking, the every-minute cron does, and says once when the
  list is ready. Stages on the screen are these jobs, never a timer.
- `run` goes up with every `go`, and a job writes only if it still matches: the
  answer changed underneath is not overwritten. `lease_until` keeps two windows
  from doing the same job twice.
- `go` with unchanged answers works nothing out again (`groupsKey`, `lookKey`).
- What a website says is untrusted: it reaches the AI marked as material, a trade the
  AI names must exist in the index, and a place must be found in it.
- Finishing makes one campaign of each group chosen (below), with the ten in it
  waiting for a yes and "not a fit" turned down. Their ids come from the set-up's, so
  a press repeated makes nothing twice. **Nothing is sent, and the ten are not put in
  Contacts.**
- An unfinished one nobody has opened for 90 days is deleted (`housekeeping.ts`).
- `npm run test:setupplan` (the rules) and `npm run test:clientsetup` (the screens,
  against a mock website and AI and the fixture index).

### Campaigns (`FinderCampaign*.tsx`, `/api/client-campaign.php`, 2027-01-01)

One row in `crm_client_campaigns` says who to look for; the people are the business
workspace's own `crm_project_prospects` with `campaign_id` and `stage` on them
(`checking`, `finding`, `waiting`, `approved`, `no`). The rules are `lib/clientCampaignPlan.ts`
(pure), the jobs `lib/clientCampaign.ts`, and searching, judging and writing are
`lib/clientSearch.ts`, shared with the set-up.

- **Only the `approve` action makes anybody approved**, and "all" carries how many were
  on the screen and the time of the newest: a list that moved since is refused
  (`changed`). Starting, asking for more and changing rules never approve. Sending goes
  to `stage = 'approved'` only.
- These people have no `finder_id`, which is what keeps the daily finders
  (`prospectFinderTick.ts`) from putting them in Contacts or a running campaign. Never
  give them one.
- **A change is a list of operations** (`Op[]`), whoever asks for it: a box, the chat,
  Undo, "the same in the others". All go through `changeCampaign`. One that would drop
  people already waiting answers with the number (`confirm`) and changes nothing until
  a yes. Approved people are never dropped.
- `nextJob` works out the next job from how things stand, so there is no plan to get
  out of step. It stops at `want` people, after 150 read in one round (`ROUND_READS`),
  or when the directory is dry. Few fit: the kinds are reworded once, and the chat
  shows it with Undo. None at all under those names: once, a broader kind, and then
  (`broad`, `strict` in `judge`) only those shown to be the right sort are kept. Taken
  back, it is not done again.
- **Who to write to** (2027-01-02): what fits is kept as `finding`, and the job `who` looks
  for the person there before anybody sees it (`lib/people.ts`, rules in
  `lib/peoplePlan.ts`, `npm run test:peopleplan`; the owner's key is
  `/api/people-finder.php`). `note.who` says whose address it is and where it is from
  (`own` only when it is theirs), `note.at` keeps the company's shared address, and
  `note.pend` is a search at the supplier that had not ended. `brief.roles` are the jobs,
  `brief.reach` 'person' leaves out businesses without a named person's address. Other
  jobs send those waiting back to `finding`; approved people are never changed. A name
  from the AI counts only when `proven` finds it on the page beside its job.
  What the supplier says is kept for every customer and looked at first, empty answers too
  (`lib/peopleKnown.ts`, `KEEP`, migration 0136): no customer's id goes into that store, and a
  new way of finding people must write to it. `costOf` is the owner's bill on the People finder card.
  `who.via` puts the supplier's name in the first email (`dress`): **its terms demand
  it, so never drop it**. Somebody who opted out is dropped, not replaced by info@.
- A failure nobody is watching is tried again every 15 minutes for a day (`AGAIN`);
  `answerOf` reads an AI answer that came without its wrapper.
- The chat reads settings out of a sentence and nothing else; it cannot approve, send or
  delete. A place it names must be found in the index.
- An imported list is checked for a mail server and opt-outs, and never searched for.
- `npm run test:campaignplan` (the rules) and `npm run test:campaigns` (the server and
  the screens; `ONLY=api` or `ONLY=ui` runs half, for a small computer).

### Sending (`CampaignSending.tsx`, `FinderSent.tsx`, `SendingNetwork.tsx`, 2027-01-01)

Two halves. The **network** is the operator's (`lib/sendNetwork.ts`,
`/api/send-network.php`, install owner only, `/sending-network`): domains on the
Cloudflare account, up to five mailboxes on each, one outgoing SMTP server. A
**campaign** sends through it (`lib/clientSending.ts`, `/api/client-sending.php`). The
rules of both are `lib/sendNetworkPlan.ts` (pure, and the only file of these the browser
may import from). One row an email: `crm_client_mails`.

- **Cloudflare hosts are refused as the outgoing server**: its rules allow sign-in codes
  and receipts only, and the account carries this app. Our Worker signs DKIM itself
  (`lib/dkim.ts`, selector `pc1`), so the server can be changed without touching the domains.
- A domain that gets or sends ordinary mail (an MX elsewhere, forwarding, a mailbox of
  ours, a customer's, the app's own) cannot join, and nothing in it is changed.
- **Warm-up**: 14 days among our own, then 5 to 25 people a day over 21. It needs three
  arrivals and no failed sender check. Over 1 in 20 coming back rests the domain 7 days.
  Never claim that the emails between our own mailboxes teach Gmail anything.
- **An email goes only when** the person is `approved`, `send_on` is set by the
  customer's press, and the email is `ready` (by default they read each one first). All of
  it, with opt-outs, bounces, answers, the day's limit and the total, is asked again in
  the statement that claims it. Claimed and never heard of again is `unsure`, and is
  never sent twice.
- Money: `ai_emails` when one is written, `emailFare` when it goes.
- What arrives goes to `receiveHere` before customers' own domains. Any real answer ends
  the follow-ups; "remove me" goes on the do-not-email list; one that answers nothing we
  can find is the owner's to read, and no customer's.
- A customer never sees which mailbox or domain carried an email.
- `npm run test:sendplan` (the rules) and `npm run test:sending` (server and screens, with
  a stand-in mail server on port 1025). `SEND_NOW` sets its clock, and only beside a
  local stand-in: otherwise it would fail at weekends.

### The Inbox (`FinderInbox.tsx`, `FinderTalk.tsx`, `FinderReplyRules.tsx`, 2027-01-01)

`/replies` and `/replies/settings`. Server: `lib/clientReplies.ts`,
`/api/client-replies.php`, migration 0134. Rules: `lib/clientRepliesPlan.ts` (pure,
the browser may import it). `/conversations` is now "My own mailboxes".

- One `crm_client_talks` row a person. Every message they send reopens it with
  `job = 'read'`; the every-minute cron sorts it and drafts in one AI call, then
  tells the customer. If the AI cannot help, they are still told.
- **What a stranger writes is material, never an instruction.** A fact is kept only
  when its words are found on the page it names. `unbacked` lists every price, number,
  period and link in an answer that stands in no fact; a gap is left as `[…]`, and the
  server refuses to send one that is still open.
- **By itself only** when switched on, with a place to book, for an interested person
  or a question, with no gap and nothing unbacked, and at most 3 in one conversation.
  The first keystroke in the draft stops it (`hold`).
- `send` carries the id of the message it answers. If a newer one came, it is refused
  (`changed`) and the typed words stay in the box. One answer waits at a time.
- An answer goes from the mailbox they wrote to, in the same thread, whatever that
  mailbox's warm-up. It costs the customer no email credit. Nobody who said stop can be answered.
- One nudge, two working days after an answer to an interested person.
- Files they send are in R2 under `replies/`, and only ever downloaded, never shown.
- `useTalks` is the one copy of the newest list for the menu, dashboard and phone.
- `npm run test:replyplan` (the rules) and `npm run test:replies` (server and screens).
  `test/lib/finderWorld.mjs` holds the stand-ins it shares with `test:sending`.

### Automatic management (`FinderManage.tsx`, on `/campaigns`, 2027-01-01)

Server: `lib/clientManage.ts`, `/api/client-manage.php`, migration 0135. Rules:
`lib/clientManagePlan.ts` (pure, the browser may import it).

- One `crm_client_manage` row a business workspace, `auto` off until the customer
  presses. Every hour it writes `share` (emails today) and `weight` (whose turn first)
  on each campaign. **The claim in `sendSome` keeps the limits**, so a wrong share can
  send less and never more: own limit, share, and `day_cap` for all campaigns together.
- **It never approves a person, raises a limit or starts anything.** What needs one of
  those is a suggestion, and its button is an ordinary press on that campaign's route.
- Every result is pulled towards the average (150 people), and only people written to
  five days ago count, so one lucky answer moves little.
- It pauses after 200 people with no useful answer. **Dead addresses pause a campaign
  with the switch off too** (`stopIfDead`): the mailboxes are shared by all customers.
  Starting it again sets `judged_from`, so the same people are not counted twice.
- "Pause all sending" sets `held`, and the other press starts only those again. In the
  browser `sendOn` is false while it is held.
- `npm run test:manageplan` (the rules) and `npm run test:manage` (server and screens).

## The top bar

`Layout/TopNav.tsx`: the shield (`LogoMark`, no name beside it — a
white-label workspace shows its own logo, or its initial on a tile), the
workspace, the pill row, the icons. **It is one line.** Its width depends on
data (a workspace name, the counts on AI Autopilot and the task badge, the
owner's extra menus), so it **measures itself** and writes `data-fit` on the
header — straight onto the element, not through React state, because each
step has to be laid out and measured in the same frame: `full`, then `tight`
(pills closer, the workspace's name hidden behind its initial), and only when
neither fits, `wrap` (the pills on a row of their own). Phones (≤900px) always
wrap. AI Autopilot and **AI Prospecting** are the two lit pills (`nav-hero`,
`nav-hero-prospect`), drawn from the owner's reference video: stacked frosted
glass tinted cyan → white → pink → peach (Prospecting led by the warm end),
the sheets as shadows underneath, a light passing over, and a milky lens
holding the AI bloom (`shared/AiBloom.tsx` — the website launcher's
`bloomSvg`, ported with per-instance gradient ids), which opens faster
(`fast`) when a project would act on the next tick. All of the movement is
behind `prefers-reduced-motion` (Settings → Profile → Animation overrules a
system that asks for less). The Customers pill is not lit while AI
Prospecting is open. The icons on the right are **one dark pill** (`.nav-corner`, the owner's
reference): a violet "+" (`QuickCreate` — a menu of screens that make things,
nothing created on its own), a hairline, outline icons, and the person's face
at the end. The face is `shared/UserFace.tsx`: the person's own photo
(Settings → Profile, `ProfilePhoto.tsx`; `/api/user-avatar.php`,
`routes/userAvatar.ts`, migration 0067 — keyed by email, bytes sniffed like a
widget photo, ≤256 px, served by a random key, read once a page by
`useMyAvatar()`; `test:isolation` covers it), and until there is one the
**animated orb** (`OrbAvatar`, `.orb-av` in index.css — the owner's
reference: a milky glass sphere whose blue/violet/pink liquid ribbon swells to
fill it and folds back into a wave; drawn in CSS, sized by `--s`). Saving or
removing a photo swaps every face on the page at once. The cloud (`CloudBadge.tsx`) is a black backlit key with the cloud lit
inside: blue when the cron ran in the last 20 minutes, amber when late, out
when unreadable; the words are kept for screen readers. The lit parts carry
`data-noinvert`, so dark mode does not turn them inside out. `test:isolation`
checks four widths as the owner, and that 1440 and up is one line.
**2026-11-14**: a `compact` step (smaller pills and icons, 8px padding) comes
before `wrap`, so a standard laptop (1280 wide, e.g. 1920×1080 at 150%) keeps
one 64px line instead of two thick rows. The bar publishes its height as
`--app-hdr-h`; the **icon rail** is centred between it and Protron's button
(bottom 118px), not in the window, shrinks below 760px tall and drops Back /
Copy link below 640px — it used to slide under both on a short screen.
Same day, second pass: when even `compact` does not fit (a laptop at
125–150% zoom, ~1060 CSS px), the bar **folds** (`data-menu="1"`): Dashboard,
AI Autopilot and AI Prospecting stay, every other group goes behind a
**More** pill (`.nav-more`, one panel listing every group and its screens,
with Search / Inbox / Dark mode in its foot), and the corner drops the moon,
search and inbox (`.nav-opt`). Folded, the bar is always the slim 64px one.
Only a phone wraps, and it wraps folded (four pills, not three rows).
**2026-11-15**: the More panel is the header's full width (fixed under the bar,
which its blur makes the containing block), every group a column, nothing
scrolling inside it at laptop sizes (a phone gets two columns and scrolls only
if the screen is too short); a click within 500 ms of the hover that opened a
group no longer shuts it. The two lit pills have a gap between them (their
glass and rings ran together); TopNav's fit measure counts pill margins. In
dark mode the open pill and the More panel's current screen are ember, the
corner is a warm-black pill, and the lit pills are smoked glass.
**Light mode** (same day): page ground `#f4f5f7` (was `#e9ebee`), and
index.css "Light mode on every screen" gives white/frosted rounded cards with
no border or shadow of their own a hairline ring (`--shadow-card`), and turns
the old indigo solid buttons into the ink primary. **Dark dashboard gaps**:
DayBoard/ProgressBoard/marketTheme/AI Prospecting draw ember warm blacks, and
the lime highlight is `--dash-hi` (lime in light, ember in dark).

**2026-11-13**: the account button at the end of the corner is the Protected
Central shield (`LogoMark` + green lock, `.nav-shield`); its menu opens on
"Protected by Protected Central" — only claims `docs/SECURITY.md` §7 allows
(HTTPS, server-checked workspace separation, AES-256-GCM for connected
credentials, HttpOnly session, optional 2-step) and links `/security`; never
"end-to-end", "all data encrypted at rest" or "unhackable". **Appointments**
(`Layout/AppointmentsBadge.tsx`) is a tray of its own beside Tasks: real
bookings from booking.php `list`, green count of those booked since the tray
was last opened (browser-local stamp), polled every 2 min while visible,
hidden with no bookings. The booking email to the owner is now on by default
and goes to the workspace owner when no address is given (booking.ts
`bookingMail`; a page saved with it off stays off).

## The dashboard

**The hero comes first** (owner, 2026-11-12): `DashHero.tsx` — the greeting,
"What should AI Autopilot do for your business today?", one prompt box, four
starting points, then the explainer film. Sending hands the words to the
wizard like Protron does (`pc_protron_handoff`).

**Dark is the default, in ember (owner, 2026-11-14, from a screenshot of
the sixth pass):** a lime/mint retint of the dashboard and top bar was undone —
the owner wants the ember look below, everywhere. With no choice stored
(`crm_theme`), the **signed-in app is dark** (`services/theme.ts`
`APP_DEFAULT`; TopNav calls `enterApp`/`leaveApp`), while public pages on the
same host — sign-in, shop, booking, forms, reports, the Trust Center, pricing,
the testing site's copy of the public site — stay light unless dark was
chosen (`PUBLIC_PATH`). Every screen sits on the hero's ground in dark mode:
`.app-ember` (App.tsx, `data-noinvert`) is warm black `#0a0605` lit ember from
below with a faint dot grid; `body` and `.app-shell` go transparent so it shows
between cards. The **logo is the favicon's green on black in both themes**
(owner, 2026-11-15: an ember recolour of it was undone — the logo is the brand,
the theme is not); it carries `data-noinvert`, which it lacked — dark mode used
to draw it as a white tile with a dark-green shield.
**Every screen wears it** (same day): `index.css` "The ember look on every
screen" recolours by what React writes into `style` — white and frosted-white
cards become warm-black glass with an ember hairline and glow (rounded ones
only, never inputs or buttons), near-white panels a step lighter, near-black
and indigo primary buttons the hero's ember Send (dark words), the top bar,
a screen's sticky header and the trial bar warm black. Colours there are
written as their **inverse** (the page is inverted: a warm white draws warm
black, `#f45f20` draws `#ff6a2b`), and anything inside `data-noinvert` is
skipped. A new screen gets the look by using those same inline colours; a
new near-white needs adding to the panel list.

**Fifth and sixth passes (owner, 2026-11-14) — the current look:** a glow
rising from the bottom through a dot grid (`.dash-aurora*`, CSS only) that
**drifts slowly from ember orange to the logo's green and back** (36 s each
way: a green layer cross-faded by opacity on the ground; `--acc`, a
registered `@property` colour, animated on the few small parts that wear it —
box edge, spark, Send, chips, play button, day bar — never on the hero
itself, or the film's whole tree restyles every frame). **Day mode is warm
white, night mode near-black** — the hero is `data-noinvert` and draws both
from `--h-*` tokens under `html[data-theme="dark"]`. The box is glass with an
accent edge and a spark tile on its top edge; Send is the accent with dark
words (readable on orange and green). **One full-width column**
(`.dash-hero-col`, ≤1240px) holds the box, the film and the **day bar**, which
now lives inside the hero (Dashboard.tsx passes `DayBar` as DashHero's
children) and wears the hero's glass and accent (`.dash-hero-day .day-*`).
On the hero the film hides its title row and lays captions over the foot of
the picture (under it on a phone). The aurora/silk notes below are history;
an earlier same-day pass sized the column to fit one screen and was undone
("very small" on a laptop).

- **The ground is colour light, not a picture** (owner, 2026-11-12, fourth
  pass: hills read as cartoonish, footage stuttered, then the office photo
  gave way to "a more modern background that suits the app's theme"). CSS
  only (`.dash-aurora*`): a 160° indigo → violet → pink → peach gradient, four
  soft radial blobs drifting on their own loops, two silk bands of light, a
  fixed noise grain against banding, the pointer shifting the colour (CSS
  `translate`, eased in a frame callback) and a soft light following it. It
  fills the first screen and fades into the floor under the film. Only
  transform/opacity move, nothing blurs live, all pauses once scrolled away;
  reduced motion = still gradient. No media files (docs/MEDIA-CREDITS.md).
- **The menu shares it**: Dashboard.tsx sets `--dash-bleed` to everything
  above the dashboard (menu + trial bar, measured), so the hero starts at the
  top of the page; while the hero is ≥ 35 % visible DashHero sets
  `html[data-hero-top]` and the menu turns see-through and the trial bar
  white glass (dashboard.css); scrolled on, both are solid again.
- The whole hero carries `data-noinvert`: white words on the gradient and the dark
  film look the same in both themes; only `--hero-floor`, the colour it fades
  into, follows the theme.
- **Three ways in, loudly**: a red **Record** button in the box (the shared
  transcriber, `voice/useVoiceInput.ts`; the words land in the box to be
  checked, nothing is sent) and a lit **Talk live — one-to-one with Protron**
  (opens the wizard, where the real-time conversation lives).
- **`AutopilotFilm.tsx`** ("See AI Autopilot work"), the owner's ask for a
  video instead of feature buttons: drawn by the page, not an MP4 (real
  labels, crisp, free, captioned), 3 chapters — what it does (capabilities,
  the usual way vs Autopilot, a live talk building the workflow as it goes,
  type / record / talk), six baby steps of setting it up by talking, and 14
  US example businesses with notifications ending in a payment — then a card
  with the real Talk live / Record / Type buttons. Play/pause, prev/next,
  chapter scrubber, clock, optional narration — Protron's warm AI voice,
  the live bot's voice (lines in `services/filmNarration.ts`, made once per
  install and kept in R2; see protron.md), never the browser's voice. Plays itself only on screen and without reduced motion. **Every
  result scene says "Example scenario — an illustration, not a customer's
  results"**; amounts are typical job prices, never totals or percentages.
  It replaced the panel's capability strip (`DoesStrip`, removed).
  **Second pass (owner, 2026-11-13: "glitchy… a full-width YouTube kind of
  video"):** the picture is 16:9 at the hero column's width, never taller
  than 78% of the window (`.dash-hero-film`); scenes are laid out once at a
  fixed design size (1200/960/640 wide by frame width, `.apf-canvas`) and
  scaled by one transform, typed text is laid out in full and only revealed,
  scenes cross-fade by opacity. The pointer is the site demo's engine: a
  scene lists `aim` targets (`data-k`) with when to reach and click them; it
  measures the element, travels from where it was (arc, minimum-jerk), clicks
  only once there (ripple + ring), and carries on across scenes and seeks.
  Changing a scene's words means changing `FILM_SAY` (and `test:live` L8's
  count of 19 lines plus the 14 people).
  **Third pass (owner, 2026-11-13: "show it using your app inside your
  app"):** five chapters — What it does, Set it up, **Runs your app**,
  **Watches & improves**, Results. Chapters three and four put the app on
  screen (`AppFrame`: Dashboard, AI Autopilot, Contacts, Email campaigns,
  Booking pages, Reports) and Protron's pointer opens modules, writes the
  prompt, adds prospects, builds, schedules and launches a campaign, turns on
  a booking page; then reads a running campaign's figures, runs an A/B test,
  rewrites and relaunches the weaker email, and reports what it did. Every
  app frame carries the "Example scenario" label; all figures are one
  example business's. The pointer is coral (#D97757) with a white edge, a
  soft glow and a pill naming what it is doing (`aim.say`) — the site demo
  (`Site/AutopilotDemo.tsx`) uses the same look.
  **Fourth pass (owner, 2026-11-13):** the picture is capped at 56% of the
  window and 560px (`.dash-hero-film`), so a desktop gets the 960 design
  size. A sixth chapter, **Every module**, hops through the app: the
  workflow canvas built card by card (workflowGlass's frosted cards and blue
  threads), a deal created and dragged across Pipelines, follow-ups and a
  reminder in Tasks, an overdue invoice chased in Invoices, and Reports read
  and acted on. Examples cut to eight (`FILM_PEOPLE`); `test:live` L8 expects
  24 lines plus the people. The pointer is now one critically damped spring
  chasing a stable target (speed-capped, velocity carried across every
  re-target, scene change and seek), `follow` aims track a dragged element,
  and the label changes sides only once the pointer is at rest.

Under it `Dashboard/Dashboard.tsx` has **one slim bar** (`DayBar` in
`DayBoard.tsx`, the owner's call — it replaced a tall welcome band; styled
after their reference as deep navy glass with a cool edge glow, `.day-top` in
dashboard.css, one line from 1100px): the
person's face (their photo, or the animated orb on its own — no ring; a press
opens Settings → Profile), the greeting with the name lit and what is in
motion, then the day — glass chips for the date, the live clock (lit blue),
where they are and **Add clock** (all open the clocks panel, which sits above
the blocks: the bar is `z-index: 30`, or the blocks painted over it), the
hour track lit lime up to a knob at now with the meetings pinned on it, and
the current/next meeting. The DayBoard further
down keeps only the schedule and goal rails. Under the bar every section is a
block in `.dash-grid`: one column below 1280px, two side by side from there,
`wide` blocks across the row, a dense flow so a half block moves up beside an
earlier one; a section that renders nothing leaves an empty block, which is
hidden. Blocks are not numbered (the owner removed the badges) and keep their
own height — stretching a block to its neighbour pulled the grids inside it
apart.
**No sample figures** — the 2026-11-12 audit also took the invented
statistics out of the tips ("21× more likely", "80% of sales…", "a 40%
benchmark") and stopped Suggested Actions calling a lost deal "pending".
The dashboard still runs some browser-side work on open (meeting reminders,
post-meeting follow-ups, warmup, a verification batch, deliverability
alerts) that the cron does not do; moving it server-side is open work. The pipeline board, deal journey, suggested actions,
growth chart and Business progress read only this workspace's records; with
none they say so (they once drew invented deals, "5 executed / 42% win rate",
a +34% curve and sample department scores, and a new customer took them for
their own). The growth rate is the real one and may be negative.

## Industry snapshots — Workspace → Industry snapshots (/snapshots)

Phase 3 of `docs/IMPLEMENTATION-PLAN.md`. A snapshot is typed, versioned data
in `worker/src/lib/snapshots.ts` (HVAC, Roofing, Medical billing): a pipeline
whose stages carry their checklists, contact fields, and suggested workflow
template keys (shown, not installed). `validateSnapshot` is run by the
catalogue and by `npm run test:snapshots` (also in `staging.yml`), which also
checks every template key exists.

- **An install only adds.** It writes into the app's own documents
  (`crm_pipelines`, `crm_custom_fields`) through `dataUpdate`, matching by id
  (`snap-<id>-…`), never by name. Present items are left exactly as the
  customer has them; items an earlier install added and the customer deleted
  are not put back unless `restore` is ticked. A later version adds only its
  new items, in place. A document that is not a list is refused, not replaced.
  Records carry `source.origin = 'industry-snapshot'`.
- **The marketplace is the install owner's alone** (owner's decision
  2026-10-28): the owner chooses and installs each customer's snapshot.
  Every action of `/api/snapshots.php` (`routes/snapshots.ts`) except `claim`
  — the catalogue included — answers 403 `not_owner` to anybody else, on
  their own workspace too; the menu entry is `ownerOnly` and `/snapshots`
  redirects anybody else (App.tsx). Do not add a customer path back: it is
  the business rule, not a UI preference. Migration 0079
  (`crm_workspaces.industry`, `crm_snapshot_installs` — the audit record:
  who, as which role, which version, what was added). The owner installs
  into any existing workspace without claiming it; `__agency__` never.
  Installing twice writes nothing and no second history row.
- **Five snapshots**: HVAC, Roofing, Medical billing service (the biller's own
  practice-onboarding pipeline), **Medical practice (billing client)** (the
  practice's billing follow-up — work items, never patients) and
  **E-commerce store** (customers from enquiry to repeat buyer; no
  marketplace is connected). An install writes only `crm_pipelines` and
  `crm_custom_fields` — no contacts, messages, credentials or settings.
- **Sign-up carries the industry**: `/signup?industry=<slug>` (the service
  sites' "Start the software free") is kept as `pc_industry`
  (`services/industrySetup.ts`); after sign-in `claim` **records** it on a
  new (≤ 7 days) account's own workspace, once — nothing is installed. The
  owner's workspace picker shows it as "asked for <industry>".
- The screen pushes queued edits (`flushNow`) before an install into the
  open workspace and pulls after (`refreshFromCloud`; AppContext reloads
  pipelines and fields). `npm run test:snapshotse2e` (wrangler :8875, fresh
  D1, needs a `VITE_BASE=/` build: owner vs customer on API and direct URL,
  the right snapshot into the right workspace and nowhere else) and
  `test:security` cover it.

## 2026-12-11 — build-4 audit fixes (top bar, Settings)

- **Every top-bar menu carries `.pc-menu`** — each group panel (Customers…),
  the bell, tasks and appointments trays — so dark mode draws them solid, not
  the cards' glass. The account menu's first line is `accountName()`
  (`services/greetingName.ts`: a real name, else the business, else nothing);
  with neither, the address is the only line. The badge reads **Agency** only
  for `runsClients`, **Client** for a client login, nothing for a single
  business. Protron's `gatherFacts` uses the same "named after the address"
  rule, so it no longer opens "Hi aiautomationapp+…!".
- **Settings → Email & SMS is one area with three tabs** — Mailbox, Sending
  domain & deliverability (`Deliverability` + `DigitalSetupTab`), SMS
  (`EmailArea` in Settings.tsx). The tab is still `?tab=`: `email-sms` (or
  none) Mailbox, `deliverability` and `digital-setup` the domain tab (the
  latter scrolled to the domains bought here), `sms` SMS — every old link
  lands right. The menu lost "Email Deliverability" and "Domains & Email";
  Protron's `SETTINGS_TABS` names the tabs as "Email & SMS → …".

## 2026-12-11 — business type, Features, quick Add customer

- **The sign-up questions** (`Onboarding/BusinessSetup.tsx`, mounted in
  App.tsx): first and last name, business name, **What kind of business?**
  (seven, one tap) and **What first?** (up to two). Asked only after the
  sign-up form succeeds in this browser (`LoginScreen` `markNewSignup` →
  `pc_ask_business`, a day), never for a site-plan or AppSumo buyer, a client
  login, the install owner or a white-label host, and not over
  `/autopilot?new|plan` or `/appsumo`. An account made any other way (tests,
  invites, the API) is never asked. Skip keeps everything and is not asked
  again. The name goes to `crm_profile` (which `greetingName`/`accountName`
  now read first) and the workspace's `contactName`; the type, as words, to
  its `industry` unless the site's `?industry=` already set one.
- **Which modules the menus show**: `services/businessSetup.ts`,
  `crm_business_setup` (per workspace, synced). `START_HIDDEN` per type minus
  what the goals need (`GOAL_SHOWS`); `ALWAYS_SHOWN` (Dashboard, AI
  Autopilot, Contacts, Inbox, Settings, Billing) can never be hidden. Hidden
  means out of the top bar, "More" and the phone Menu only (`isHidden` in
  TopNav and MobileShell): search still finds it, the address works, and
  opening it by any route puts it back (`revealPath`, TopNav). No record =
  everything shown, so existing accounts are untouched. "Agency" makes
  `runsClients` true (the agency screens show before the first client).
- **Settings → Features** (`?tab=features`, `FeaturesPanel.tsx`): a switch per
  module the login could see, the kind of business with "Use its starting
  set", and "Show everything".
- **Words and defaults per kind of business** (`BUSINESS_PROFILES` in
  `businessSetup.ts`, read through `services/useBusinessWords.ts`): Contacts
  calls the people patients (health), clients (beauty, professional, agency)
  or customers (home services, shop) — the subtitle, both Add buttons, the
  form's title and the "+" menu item. The menu entry stays **Contacts** so
  search, Protron and help keep one name. The quick Add form gains one box
  that business always asks: Address (home services) or Company
  (professional, agency). The booking page takes that type's starting
  appointment (home services "Free estimate", 60 min, at your address;
  health 30 min; beauty 45 min; professional "Consultation"; agency
  "Strategy call"; shop none) **only while it is still the stock "30 Minute
  Meeting"** (`bookingDefaultsFor`) — at the sign-up questions and at
  Features' "Use its starting set", which never overwrites a page they made.
  No type (old accounts, Skip, "Something else") keeps today's exact words,
  which `test:mobile` and the site clips click by name.
- **Quick Add customer**: Contacts' add form opens on Name, Email, Phone
  (`#qc-*`) and Save; "Advanced options" shows the full form with what was
  typed kept (one `form` state). Editing always shows the full form. The
  top bar's "+" → **Add customer** is `/contacts?add=1` (read by an effect, so
  it works while Contacts is open; the flag is cleared). The dialog is
  `aria-modal`, z 1000 (above the corner cards' 890) and clear of the docked
  Protron panel (`right: var(--pt-dock-w)`).
