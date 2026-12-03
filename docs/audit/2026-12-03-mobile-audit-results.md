# Mobile audit results: phone and small tablet, testing site

Run 2026-12-03 by the local session, in the owner's Chrome on testing.protectedcentral.com,
following `docs/audit/LOCAL-SESSION-MOBILE-AUDIT-BRIEF.md` (staging `2ce8bd1`).
Signed in as the install owner. No code was changed.

**How it was measured.** Chrome DevTools device mode, switched on by the owner,
with the page driven through the DOM. Every screen was checked with the same
in-page measurements: page sideways overflow (`scrollWidth - clientWidth`),
elements past the right edge and whether their container scrolls (`auto`) or
clips (`hidden`), table columns visible of total, truncated text, controls under
32 px, the bottom bar's rectangle against dialog buttons, and time until the
screen's content replaced the old one. Screenshots are in
`docs/audit/mobile-audit-2026-12/`. Contact names and addresses in the list are
blurred. The only readable contact is the TEST one.

| Device as emulated | Measured CSS viewport | Notes |
|---|---|---|
| Pixel 7 | 412 × 915, dpr 2.625, Android UA, touch | every screen, light, then dark |
| iPhone SE | 375 × 667, iOS UA | worst screens |
| Samsung Galaxy S8+ | **360 × 874** as this Chrome reported it (the brief says 740) | worst screens |
| iPad Mini portrait | 768 × 1024 | worst screens |
| "Landscape" | 1024 × 768 via Responsive (this Chrome's device bar had no rotate for iPad Mini) | desktop switch |

Clicks were DOM clicks, not touch gestures. Swipe and drag-and-drop by finger
were **not** tested (see "Not checked").

---

## 1. Top 10: what most stops someone using the app on a phone

1. **A contact cannot be closed, and its actions are under the bottom bar** (Contacts → tap a name).
   The panel's ✕ sits at x = 421–451 on a 412 px screen. Its container is
   `overflow: hidden` (451/412), so it can't be reached, and it has no
   `aria-label`. Phone Back doesn't close it, and neither does the bottom bar's
   Contacts tab. Only leaving the screen (Home) does. The footer **Delete Contact /
   Email / Task / Note** row (y 852–904) is drawn under the bottom bar
   (833–901): Email and Task are fully covered. Same on iPhone SE and S8+. On
   iPad portrait the ✕ is visible. Screens 07, 30.
2. **A contact's information is almost invisible: the owner's example.** The
   panel's fixed top (name, score ring, Edit, stage chips, three stat cards,
   tab strip) takes ~535 of 915 px. The actual details (phone, company, address,
   tags) scroll in a **303 px window** on Pixel 7, **262 px** on S8+ and **48 px**
   on iPhone SE, and the bottom bar covers part of that window. The name wraps
   one word per line in a ~110 px column ("TEST / mobile / audit / contact").
   Contact Information and Social & Web are two 170 px columns side by side.
   Screens 07, 08, 30.
3. **The Contacts list shows only the name.** The table is 2,291 px wide in a
   382 px box: 1 of 15 columns visible (Contact/email/phone, Health, Stage,
   Deals, Pipeline, Email, Owner, Status, Company, Tags, Value, Last active,
   Actions are all off to the right). There is no hint that it scrolls. The
   per-row View/Delete icons (27×27) are in the off-screen Actions column.
   On iPad portrait 3 of 15 show. Screen 04.
4. **Every page wobbles sideways by 65 px at 360 px wide (Galaxy S8+).** At 360
   the workspace pill expands to the full "Main Workspace" label (at 412 it
   shows only "M"). That pushes the header's right group (`.nav-corner`: cloud,
   tasks 99+, bell, account) to x 235–425, so the **bell and the account button
   are off-screen** and the whole page scrolls sideways. Screen 31.
5. **The bottom bar is drawn over every dialog.** `.pm-tabs` has `z-index:
   2147482000` and dialogs use 100–1000. On **iPhone SE the Add Contact
   dialog's Add Contact button is covered** (button bottom 606, bar top 585).
   On Pixel 7 the bar overlaps the Add Contact and New Deal button rows by a few
   px. The Report a problem sheet does hide the bar, so that pattern exists
   already. Screens 06, 14.
6. **Email campaigns hides part of its controls.** The content wrapper is
   `overflow: hidden` (591/412). On every phone size the Automations tab is cut,
   **Import a list cannot be reached**, two of four stat cards (Avg open rate,
   Active) are off-screen, and **Create Campaign** is cut at the right edge. It
   can't be swiped. It is fine at 768. Screens 19, 20.
7. **Deal card quick actions are invisible on a phone.** Mark Won, Mark Lost,
   Edit and Delete are 22×22 with `opacity: 0` until hover, which doesn't exist
   on touch. The board starts ~1,150 px down, below four stacked stat cards
   (1,142 on SE). A deal **can** be moved: open it, ✕ → card → Edit → stage
   select (moving New lead → Contacted worked). Screens 13, 15.
8. **Dark mode inverts pictures.** Dark mode is `html { filter: invert(1)
   hue-rotate(180deg) }`. The logo is counter-inverted, but the Graphics
   Designer design previews (canvas) are not: a dark night-photo design with
   lime text shows as a white house with black text. Expect the same for any
   photo, video thumbnail or canvas that is not counter-inverted. Screens 28
   (dark) and 29 (light, the real design).
9. **No way to reach Help / live chat, and AI Prospecting is missing from Menu.**
   Menu's Help section has only "Report a problem". There is no "Help and live
   chat" item and no visible help launcher on the phone. AI Prospecting is in
   the desktop top bar but not in Menu. The only phone route is header **+** →
   "Find prospects". Screen 02.
10. **Unified Inbox is the desktop three-pane layout squeezed.** The mailbox
    column is ~125 px with addresses truncated, the message list ~200 px, and
    the reading pane ("Select a message to read") sits off-screen to the right.
    No messages existed, so opening one was not possible. Screen 12.

---

## 2. Owner vs customer

| Check | Result | What was seen |
|---|---|---|
| Owner bottom bar is Home, Support, Contacts, Menu | **Passed** | `.pm-tabs` items: Home, Support, Contacts, "Menu — every part of the app" (Pixel 7, SE, S8+, iPad portrait) |
| Support shows a red count when somebody is waiting | **Not checked** | Nobody was waiting (0). No badge, which is correct for 0 |
| Menu starts with "Supporting your customers": Support, Problem fixes, Unified Inbox | **Passed** | Screen 02 |
| Owner Home shows the dark "Waiting for a reply in Support" card | **Passed** | Screen 01 (shows "—" and "Checking…" for a moment, then 0 people) |
| Owner-only screens present for owner | **Passed** | Sign-ups & trials, Lead library, Industry snapshots, Growth service, Content review, Medical billing all open. **"Platform services" is not in Menu** under that name |
| Customer bottom bar is Home, Contacts, Deals, Menu | **Passed** | `.pm-tabs`: Home, Contacts, Deals, Menu. No Support tab. Screen 35 |
| Customer Menu has no Supporting block / Problem fixes / Signups / Moderation / Lead directory / Snapshots / Platform services | **Passed** | Menu starts with Report a problem, then Dashboard. None of the owner-only items, and no Medical billing. Screen 36 |
| Customer Home shows AI Autopilot card instead of Support | **Passed** | Dark "AI Autopilot: Tell it the result you want…" card where the owner has the Support card. Screen 35 |
| Customer's own Customer Support reachable from Menu | **Passed** | Menu → Customer Support opens `/engagement` with 13 tabs: **no Customers and no Problem fixes tab** (the owner has 15) |
| Customer can't open owner-only screens by address | **Passed** | `/signups` and `/moderation` → "Not your screen"; `/growth` → "The growth service is run by the install owner…"; `/lead-directory` → Contacts; `/snapshots` → Home; `/engagement?tab=fixes` → Customer Support without the Problem fixes tab |
| Anything owner-only visible to the customer | **None found** | |
| Customer layout | Same as owner | Email campaigns clips the same way (Import a list, Avg open rate, Active, Create Campaign). The Contacts table and Deals board scroll sideways the same way. Home, Customer Support, Plan & billing and Agency & clients had no overflow |

**How the customer was tested.** testing has sign-ups shut
(`SELF_SERVE_SIGNUP: "off"`), so a customer login came from the owner's own tool,
**AppSumo → "Logins for AppSumo's reviewers"** (`/api/appsumo.php`, action
`reviewers`, count 1). It made one non-owner account (role `agency`, its own
workspace, the top AppSumo tier, given by hand), and no email was sent. It
was deleted afterwards through the account's own **Delete account**
(`/api/security.php` `delete_account`, which closes its workspaces). A login
attempt after that is refused. The owner's AppSumo page may still list
`appsumo-review-1` in its reviewer list (`meta.appsumo_reviewers`), because that
list isn't trimmed when an account is deleted.

**One thing to look at: the session cookie did not stick for the new account.**
`login` answered 200 with a valid session, and `me` with that token in the body
answered 200. But the next request with `"token":"cookie"` got 401, because no
`pc_session` cookie came back from the browser. Signing in through the form
therefore went straight back to the sign-in screen with "Your session ended —
sign in again". Page cookies worked in the same tab (a script-set probe cookie
was stored), and the owner's cookie session had worked minutes earlier. The
audit carried on by putting the real token in the page's own
`localStorage.crm_session`, the way the dev server does. Because of that,
screens that read the cookie directly (Settings, Medical billing, Support's
list) said "Sign in again" for the customer and weren't judged. This could be
this browser (DevTools device mode plus the extension), but **try a fresh
sign-in on a real phone** to rule out a bug where a new password sign-in never
gets its cookie.

---

## 3. Every finding

Severity: **blocks use**, **hidden information**, **looks broken**, **polish**.
Size P7 = Pixel 7, SE = iPhone SE, S8 = Galaxy S8+, iPad = iPad Mini portrait.

| # | Screen and place | Size | Theme | What is wrong | What should happen | Severity | Screenshot |
|---|---|---|---|---|---|---|---|
| 1 | Contacts → contact panel, ✕ | P7, SE, S8 | light | ✕ at x 421–451, clipped by `overflow:hidden` (451/412); no aria-label; Back and the Contacts tab don't close it | ✕ inside the screen with a label; Back closes the panel | blocks use | 07, 30 |
| 2 | Contacts → contact panel, footer | P7, SE, S8 | light | Delete Contact / Email / Task / Note under the bottom bar (Email, Task fully covered) | Footer above the bar, or bar hidden while the panel is open | blocks use | 07, 30 |
| 3 | Contacts → contact panel, body | P7 303 px, S8 262 px, SE 48 px | light | Fixed header ~535 px; details scroll in a small window | Whole panel scrolls as one page; header compact on phones | hidden information | 07, 08, 30 |
| 4 | Contacts → contact panel, name block | P7, SE | light | Name in ~110 px column, one word per line; company and email wrap in the same column; Edit cut at right on SE | Name full-width above score/Edit | looks broken | 07, 30 |
| 5 | Contacts → contact panel, lifecycle chips | P7, SE, S8 | light | Seven 49 px chips at 10 px text: "Subs…", "Oppo…", "Custo…", "Evang…" | Wrap, scroll, or a select | hidden information | 07 |
| 6 | Contacts → contact panel, tab strip | P7 | light | 888 px strip in 412: Email, Deals, Meetings, AI Shorts off-screen; picking Email does not scroll the strip, so the active tab is invisible | Scroll the active tab into view; fade hint at edge | hidden information | 09 |
| 7 | Contacts → contact panel, Contact Information | P7 | light | Contact Information and Social & Web as two 170 px columns | One column on phones | polish | 08 |
| 8 | Contacts → list table | P7 1/15, SE 1/15, S8 1/15, iPad 3/15 | light | 2,291 px table in 382 px; only checkbox + name; no scroll hint | Card list on phones showing name, email/phone, stage, status | hidden information | 04 |
| 9 | Contacts → list rows, Actions | P7 | light | View profile / unlabeled button / Delete 27×27, in off-screen column | Reachable, ≥40 px, labelled | blocks use | 04 |
| 10 | Contacts → row Delete | P7 | light | One tap on the 27 px trash icon deleted the TEST contact immediately: no confirm, no undo seen | Confirm or undo | looks broken | — |
| 11 | Contacts → top of page | P7 | light | 11 controls + email-health card + Lists before the first row; first row at y 640 (P7), 803 (SE, below the fold), 841 (S8) | Collapse filters/actions into one Filter + one ⋯ menu | polish | 05 |
| 12 | Contacts → header | P7 | light | Two add buttons ("+" 36 px and "Add Contact"); blank indent left of the "Contacts" title | One add button; no indent | polish | 05 |
| 13 | Contacts → Lists panel | P7 | light | AI Prospecting list names truncated; "Make a list" link under the bottom bar | Wrap; leave room for the bar | hidden information | 10 |
| 14 | Contacts → Team feed dialog | P7 | light | Fits, but Escape doesn't close it (✕ does) | — | polish | 10 |
| 15 | Contacts → Export | P7 | light | Pressing Export gave no visible response: no dialog, no message, and no file appeared in Downloads | Show that a CSV is downloading or what happened | looks broken | — |
| 16 | Add contact dialog, bottom | SE | light | Add Contact button (bottom 606) under bar (top 585) | Bar hidden while a dialog is open, or dialog padding for it | blocks use | 06 (P7) |
| 17 | Add contact dialog, bottom | P7 | light | Bar overlaps the dialog's bottom ~36 px; buttons end 9 px under the bar's top edge | Same | looks broken | 06 |
| 18 | All dialogs and sheets | all phones | both | Bottom bar `z-index 2147482000` is above dialogs (`100`–`1000`) and the dim overlay | Hide or lower the bar under any dialog, as Report a problem already does | looks broken | 06, 10, 14 |
| 19 | Header (every page) | S8 (360) | light | Workspace pill expands to "Main Workspace", pushing bell + account off-screen; page overflows 65 px sideways | Keep the pill to the initial below ~400 px | blocks use | 31 |
| 20 | Header "+" Create menu | P7 | light | Popover at left = −8 px (cut at left edge), opens on the left though + is on the right | Anchor under + and inside the screen | looks broken | 23 |
| 21 | Header icons | P7 | light | Cloud, tasks, bell, account are icons with no text; logo 36×30; "Go to the live app" 18 px tall | Labels in a menu or long-press hints; ≥40 px targets | polish | 01 |
| 22 | Home, Tasks card | P7 | light | Overdue card shows a pink "On track" pill while 102 are overdue | Pill reflects the overdue state | polish | 01 |
| 23 | Home, Support card | P7 | light | Shows "—people" and "Checking…" before 0 | — | polish | — |
| 24 | Menu | P7 | both | No "AI Prospecting" (desktop top bar has it; only + → Find prospects reaches it) | Add to Menu | hidden information | 02 |
| 25 | Menu → Help | P7 | light | No "Help and live chat" item; no visible help launcher on the phone | Add the item | blocks use | 02 |
| 26 | Menu | P7 | light | "Unified Inbox" listed twice; "Settings" twice; items are `<button>` without href (no open-in-new-tab) | De-duplicate | polish | 02 |
| 27 | Menu → Dashboard | P7 | light | Goes to `/` = same as the Home tab, not the full dashboard | Point to `/?full=1` or drop | polish | — |
| 28 | Menu → Settings | P7 | light | Opens the Email & SMS section, same as "Email & SMS setup", not Profile | Open Profile (or first section) | polish | — |
| 29 | Support | P7 | light | Sliders icon beside search looks like a filter but is the link to the full support desk; search input 21 px tall inside a 39 px pill | Icon that reads as "desk" or a label | polish | 03 |
| 30 | Customer Support → tab bar | P7 | light | 15 tabs wrap into 5 rows (~200 px) under a 5-line intro; content starts ~470 px down | Scrollable single row or a select | polish | 11 |
| 31 | Customer Support → Live help | P7 | light | "Loading" still showing after 2 s | — | polish | — |
| 32 | Customer Support → Forms/AI agents/Knowledge/Voice "New", Widgets Copy/Edit | P7 | light | 65×31, 137×31, 45×31 targets | ≥40 px | polish | — |
| 33 | Unified Inbox | P7 | light | Three panes squeezed; reading pane off-screen right; mailbox names truncated | Single-pane list → message on phones | hidden information | 12 |
| 34 | Email campaigns | P7, SE, S8 | light | Wrapper `overflow:hidden` 591/412: Automations tab cut, Import a list unreachable, 2 of 4 stat cards hidden, Create Campaign cut | Wrap or make the row scrollable | blocks use | 19, 20 |
| 35 | Deals → top | P7, SE, S8 | light | Four stat cards stacked full width; board starts ~1,150 px down; pipeline select partly under bottom bar | 2×2 stat grid or collapse; board higher | hidden information | 13 |
| 36 | Deals → board | P7 | light | 280 px columns, ~1.3 visible, sideways scroll | Expected for a board; add a stage switcher on phones | polish | 15 |
| 37 | Deals → card quick actions | P7 | light | Mark Won/Lost/Edit/Delete 22×22, `opacity:0` until hover | Visible ⋯ menu on touch | blocks use | 15 |
| 38 | Deals → New Deal dialog | P7 | light | Bar overlaps the Cancel / Create Deal row (buttons 815–854, bar from 833) | See #18 | looks broken | 14 |
| 39 | Deals → deal detail | P7 | light | Fits well; ✕ 24×24 unlabeled; Edit/Share/More 31 px | ≥40 px, label ✕ | polish | 16 |
| 40 | Calendar | P7 | light | Opens in Week: only Mon 30 + Tue 1 visible, today (Thu 3) off-screen right; Prev/Next 27×27 | Default to Day on phones; scroll to today | hidden information | 18 |
| 41 | Calendar → Quick Connects | P7 | light | Card doesn't span the width (gap on right) | Full width | looks broken | 17 |
| 42 | Blog & SEO | P7 | light | Post titles truncated (9); Copy/Delete per post 28×28 | Wrap titles; larger targets | polish | — |
| 43 | AI Video Studio | P7 | light | 6.1 s to content; tab row (Media Library, Brand Kit, Exports, Ready to Publish, Templates) scrolls sideways, no hint | Faster first paint; edge fade | polish | — |
| 44 | Graphics Designer & Editor | P7 | light | Page 25,814 px tall; category chips scroll off-screen; 24 truncated texts | Paginate or "show more" | polish | — |
| 45 | Graphics Designer previews | P7 | **dark** | Design canvases inverted by the dark filter | Counter-invert `img, video, canvas, picture, [style*=background-image]` | looks broken | 28, 29 |
| 46 | Sign-ups & trials | P7 | light | Plans table 4 of 11 columns, sideways scroll, no hint | Hint or cards | hidden information | — |
| 47 | Jobs & revenue; Medical billing | P7 | light | ~4.0 s and ~3.9 s to content on first visit (1.5–2 s after) | Under 3 s | polish | — |
| 48 | Full dashboard (`/?full=1`) | P7 | light | 9,690 px tall; 43 controls under 32 px; activity table 4 of 5 columns | — | polish | 24 |
| 49 | Testing banner | all | light | ~95 px purple banner on every screen (testing only) | — | polish | 01 |
| 50 | Sign-in page | P7 | light | No sign-up link (deliberate on testing per `OWNER-CHECKLIST.md`); "Forgot password?" 16 px, "Not you?" 18 px, legal links 14 px tall | ≥40 px tap areas | polish | 34 |
| 51 | Menu sheet | iPad | light | Sheet is the full 768 px wide | Cap the width | polish | — |
| 52 | Contact panel footer | iPad | light | Bottom bar floats in the middle of the footer row (between Delete and Email/Task/Note); not covering, but crowded | — | polish | 32 |

---

## 4. Screens checked with no problems found

No sideways overflow, nothing clipped, no console errors, content in under 3 s,
at Pixel 7 light:

Reviews, Booking pages, Online shop, Funnels, Websites, Reports, AI Autopilot,
Agency & clients, Affiliate program, Plan & billing, Industry snapshots, Growth
service, Lead library, Content review, Problem fixes; Customer Support tabs
Overview, Customers, Problem fixes, Conversations, Tickets, Forms, Submissions,
AI agents, Knowledge, Widgets, Meetings, Delivery log, Voice, Settings; all
eight Settings sections (Profile, Email & SMS, Notifications, API Validation,
Integrations, Webhooks & Sheets, Billing, Security & Privacy); dialogs Dedupe,
Import (upload step), Find businesses, Team activity; Notifications and account
popovers; Report a problem sheet (fits, bar hidden, Send reachable); deal
detail dialog and sub-task add; Menu sheet.

Dark mode at Pixel 7: Menu, Contacts, Customer Support look properly dark. Apart
from the inverted pictures (#45), no unreadable text was seen.

Other sizes: Home, Menu and Customer Support had no new problems at SE, S8+
(apart from the 65 px header overflow on every page) and iPad. Email campaigns
is fine at 768.

**iPad landscape (1024 × 768):** switches to the desktop layout (no
`pc-mobile`, no bottom bar, desktop top bar), with no overflow. **Passed.**
Screen 33.

No red console errors were caught on any screen (errors were hooked in-page).

---

## 5. Not checked, and why

- **Customer screens that need the cookie session** (Settings, Medical billing,
  Support list): see the cookie note in §2.
- **Opening a Support chat or ticket, replying.** None exist on testing, and
  Customer Support has no "new ticket" control to make a TEST one.
- **Opening an Unified Inbox message.** No messages.
- **Support red count.** Nobody waiting.
- **Finger gestures:** swiping tables, dragging a deal card between columns,
  the on-screen keyboard covering fields. The emulation was driven with DOM
  clicks; these need a real phone or manual touch in DevTools.
- **Sending anything** (contact Email tab Send, Report a problem Send, campaigns):
  stopped before sending by rule.
- **Import** stopped at the upload step. **Export** was pressed once by mistake
  (no file appeared and nothing was emailed, see #15).
- **"Platform services"** is not in Menu under that name, so it wasn't opened.
- **Sign-up page at phone size:** on testing it turns into the sign-in page.
- **Dark mode** was checked on Pixel 7 only; other sizes were light.

---

## 6. TEST records

| Record | Where | Deleted |
|---|---|---|
| Contact "TEST mobile audit contact" (`test-mobile-audit@example.com`, long TEST company) | Contacts | Yes: contacts back to 65 |
| Deal "TEST mobile audit deal" (pipeline "lawn mower", moved New lead → Contacted) | Deals | Yes, via its Delete deal dialog |
| Sub-task "TEST mobile audit task" on that deal | Deal | Gone with the deal |
| Customer test login `appsumo-review-1@…` (owner's AppSumo reviewer tool, owner asked for it) | testing database | Yes: its own Delete account; login refused afterwards. The reviewer list on the AppSumo page may still name it |

Side effects left behind: two "Deal …" notifications in the owner's bell from
creating/updating the TEST deal. Appearance was switched to Dark and back to
**Light** (as before). The owner was signed out on testing for the sign-in page
check.
