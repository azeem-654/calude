# Brief for a local session — "is it easy to understand?" audit, as a brand-new customer

Written 2026-12-04 by the cloud session. **Run it after
`LOCAL-SESSION-PLAY-UPDATE-BRIEF.md` has promoted testing to live**, so the
live site has the phone layout.

## Why

An AppSumo buyer asked for a refund saying the app is **very difficult to
understand**. The owner wants Protected Central to look simple and modern:
somebody who signs in for the first time should know what the app is for,
what to do first, and find what they came for directly. This audit finds
where that fails and proposes what to merge, hide, rename or reorder. **It
changes nothing**; the cloud session makes the changes from your report.

Ask the owner at the start to paste the **refund reason exactly as the
customer wrote it**, and any other complaints they have had. Quote them at the
top of the report.

## Rules

- **Do not change code, settings or content.** Observe and report.
- **A real first-time account, on live.** The testing site has no sign-up at
  all, so the only honest first run is the one an AppSumo buyer has:
  app.protectedcentral.com sign-up. Ask the owner for a mailbox alias they
  control (for example a `+audit` address); never use a stranger's address.
  Show the owner the form before **Create account**. The account will appear
  in the owner's Sign-ups & trials — say so.
- **Everything you create is labelled TEST** (a contact "TEST audit person",
  a campaign "TEST audit") and nothing is sent to a real person: emails only to
  the owner's own alias, no SMS. Before a step that would send or publish
  anything, stop and ask.
- **At the end,** list every record you made and ask the owner whether to
  delete them and the test account (Settings → Profile → delete account, or
  the owner from Sign-ups & trials). Record what was deleted.
- **Never put a password or code** in the report or the chat.
- Write `docs/audit/2026-12-04-simplicity-audit-results.md`, screenshots in
  `docs/audit/simplicity-2026-12/` (numbered, named in the report), and push
  **only those** to `local/results`.

## Who you are pretending to be

A plumber or a salon owner who bought a lifetime deal on AppSumo. They have
used Gmail and maybe Mailchimp, never a CRM. English may be their second
language. They have ten minutes and want their first result today: more
customers, replies answered, a post out. **Do not read the docs or the code
before the first-run tasks** — you only get what is on the screen. Afterwards
you may read code to explain *why* something happened.

## Part A — the first five minutes (desktop 1280 wide, then the phone app)

From sign-up to the first screen. Write down, in the customer's words:

1. After signing up, what is the first screen, and can you say in one
   sentence what this app does and what to do first? What do the first 10
   seconds ask of you (popups, wizards, banners, tours)?
2. How many things are there to click on the first screen? How many menu
   items in total (top bar, its menus, "More", the Menu sheet on the phone)?
3. Which words would a plumber not understand? (Examples to check, not to
   assume: "business workspace", "Autopilot", "pipeline", "funnel",
   "snapshot", "sub-account", "agency", "LUFS", "SMTP", "Unified Inbox",
   "engagement".)
4. Anything that looks unfinished: empty pages with no next step, "coming
   soon", "test data", "not connected" with no button to fix it, errors.

## Part B — ten jobs, first try, no help

Do each on **desktop**, then each on the **phone app** (Play install, live).
For each record: **found it? (yes / with search / no)**, clicks, seconds,
where you hesitated or went wrong, the screen you expected vs the one you got,
and a screenshot of the moment of confusion.

1. Add one customer by hand, then import a small CSV (5 rows you make, TEST).
2. Send email from **my own** email address (connect a mailbox).
3. Send one email to those 5 contacts (to the owner's alias only).
4. Put a chat / help widget on my website.
5. Find new customers I could contact (prospecting).
6. Make a social media post picture.
7. Let people book an appointment with me.
8. Get the AI to do something for me ("follow up every new lead the same
   day") and understand what it will do before it does it.
9. Get help from a human (chat, call, report a problem).
10. See what my plan includes and what I have used (AppSumo tier).

## Part C — the map of the app

A table of **every place a customer can go** (menus, top bar, Settings tabs,
the phone's Menu sheet): name shown → what a new customer thinks it is → what
it actually is → used in Part B? Then mark:

- **Same job, two places** (for example Support vs Customer Support vs
  Unified Inbox vs Conversations; Media Library vs Video Studio; Funnels vs
  Websites vs Booking pages; Settings vs Email & SMS setup).
- **Not for this customer** — agency, reseller or owner things a single
  business sees (Agency & clients, Affiliate program, sub-accounts, industry
  snapshots, anything owner-only that leaks).
- **Niche** — useful to few (Medical billing, Jobs & revenue, Online shop,
  Blog & SEO, Video Studio editing): should it be hidden until switched on?

## Part D — does it look modern and consistent?

Screenshot the ten most-used screens at 1280 and on the phone. Note:
different button styles, fonts or spacing between screens; walls of text or
long explanations at the top of screens; screens that are dense tables on a
phone; dark mode problems; anything slow (> 3 s to show content, say which).
Compare what the screens feel like with each other — not with a named
competitor's look, which we do not copy.

## Part E — what to change (the point of the report)

Ranked by how much it helps a new customer know what to do. For each: the
problem (with Part A–D evidence), the change, and what it costs (hide / rename /
merge / redesign). Include:

1. **A proposed menu** — at most about six top-level areas a single business
   needs, in their words, with everything else either inside one of them,
   behind "More tools", or switched off until wanted. Mark what you would
   remove from a new customer's menu entirely.
2. **A first-run path** — the 3 steps a new customer should be walked through
   (for example: connect your email → add or import contacts → turn on one
   Autopilot result), and what the first screen should say.
3. **Words to replace**, as a table: current → plain word.
4. **The phone app** — what the bottom bar and Home should hold for a
   customer, and what to leave to the desktop.
5. **Quick wins** (an hour each) separately from bigger changes.

Keep the owner's rules in mind: nothing may pretend to work, no invented
figures or reviews on a customer screen, a project is called a "business
workspace" for customers (say if even that word is the problem).

## Report

`docs/audit/2026-12-04-simplicity-audit-results.md`: the refund words; Part A
answers; the Part B table (desktop and phone side by side); the Part C map;
Part D notes; Part E recommendations; the records made and what was deleted.
