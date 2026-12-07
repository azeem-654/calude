# Build 4 on Google Play, the phone, and the simplicity fixes on live — results

Run 2026-12-06/07 by a local session following
`docs/audit/LOCAL-SESSION-BUILD4-BRIEF.md`. Browser work was done in the owner's own
Chrome; the owner held the phone and typed every code and password. No app code was
changed, nothing was pushed to `main` or `staging`. Screenshots are in
`docs/audit/build4-2026-12/` (`01`–`21`).

## Summary

- **Build 4 (1.2, version code 4) is live on Play's Internal testing track**,
  released 6 Dec 10:43. The phone updated cleanly, the "No connection" problem is
  gone, and the account button fits.
- **Push alerts work with the app closed**: a TEST chat handed to a person rang the
  phone within a minute, and tapping the alert opened that chat.
- **Step 7, the simplicity fixes:** most pass. **Four fail:**
  - In light mode, the Graphics Designer's main buttons are invisible.
  - In dark mode, the Customers menu is still see-through.
  - The account menu shows the email twice and labels a single business
    "AGENCY".
  - Email setup is spread over three menu entries.
- **Play App content is all caught up.** Saved in Play:
  - Advertising ID: No.
  - Sign-in details: review account.
  - Target audience: 18+.
  - Data safety: submitted, with OAuth added.

  The changes wait in Publishing overview; nothing was sent for review.
- **Clean-up:** the TEST account was deleted. Sign-ups & trials no longer lists it,
  and `audit2-1205` never existed.

## Steps

| # | Step | Result | Screens |
|---|---|---|---|
| 1 | Pull and check | **Passed.** `cac2f545` and `2a3d1053` are both ancestors of `origin/main` (`d8a60a17`). | — |
| 2 | Get the `.aab` | **Passed.** Owner approved the download. Details below. | — |
| 3 | Upload to Internal testing | **Passed.** Upload, Next and Save and publish were each approved by the owner. Details below. | `01`–`04` |
| 4 | Update on the phone | **Passed** (owner: "Updated, all fine"). No screenshots: there is no `adb` on this PC, and the owner reported nothing wrong. | — |
| 5 | Push test, app closed | **Passed.** Details below. | `05` |
| 6 | Part 2 on the phone (TEST account) | **Ran.** Timings and findings below. | — |
| 7 | Simplicity fixes (phone, then PC dark and light) | **Mostly pass. Four fail.** Table below. | `06`–`19` |
| 8 | Email and the AppSumo tier | **Not run: owner chose not to.** The owner opened the mailbox step and skipped it. The only way in is still pasting settings or a server and password; there is no Google or Microsoft sign-in. AppSumo was not chosen. | — |
| 9 | Play listing forms | **Done**, each saved after the owner's yes. Details below. | `20` |
| 10 | Clean-up | **Done.** Details under "Records made and deleted". | `21` |

**Step 2 details**

- **Download:** Chrome, from Build phone apps #5: `android-customer-live-1.2-4.zip`
  (13.2 MB).
- **The `.aab`:** `bundle/release/app-release.aab`, 7,106,123 bytes, sha256
  `72cf070c…bc70`. It is signed with the upload key: `META-INF/UPLOAD.SF` and
  `UPLOAD.RSA` are present.
- **Inside the bundle:**
  - `server.url` is `https://app.protectedcentral.com`.
  - The user agent includes `push`.
  - There is no `errorPath`.
- **Run log:**
  - "Push alerts: on".
  - No "unsigned" warning; the only annotation is about Node 20.
  - The build ran `build.sh customer release 4 1.2 live`.

**Step 3 details**

- Release `1.2 (4)`, notes "Fixes the 'No connection' message while online; the
  account button fits on small phones."
- Play's check showed **0 errors and 2 warnings**, neither blocking:
  - no deobfuscation file;
  - no native debug symbols.
- Supported devices are unchanged: 12,697 phones and 6,940 tablets. New installs are
  5.33 MB.
- **Rolled out to internal testers.** The track now shows "Latest release: 1.2 (4)".

**Step 5 details**

- The app was swiped away. At 15:09:55 a TEST chat was started on the
  protectedcentral.com widget, asking for a person.
- Protron handed it over ("Handed to a colleague") at about 15:10:20.
- The phone rang within a minute, and tapping the alert opened the TEST chat. The
  owner replied "how can we help you" from the phone, and the reply showed in the
  owner's inbox.
- The chat was then closed from Customer Support.

## Step 6 — Part 2 on the phone

The account was `aiautomationapp+build4-1206@gmail.com`, created with the owner's
yes. The owner signed out of the owner account on the phone first.

| Check | Result |
|---|---|
| Sign-up email box jumps when "Sign up with Google" loads | **Pass.** It didn't move. |
| "Code sent" message | **Pass.** Green, and the label sits above the boxes with no overlap. The PC is the same (`06`). |
| First 10 seconds | **Pass.** A welcome toast under the top bar, which hid by itself. |
| Greeting | **Pass.** No name and no email ("Good evening" on the PC, `07`). |
| Menu: agency items | **Pass.** No Agency & clients, Agency dashboard or Affiliate program. |
| Menu: email setup | **Fail (owner's finding).** There are three entries: "Email & SMS", "Email deliverability" and "Domains & Email". The PC's Settings has the same three tabs. |
| Account button | **Fail.** It shows the email where the name goes, then the email again underneath (PC: `10`). |
| Bottom bar covers a button | **Pass** (owner). |
| Sign-up asks about the business | **Not there.** The owner expected the agreed sign-up questions (business type, then only matching features). Sign-up still asks nothing. |

**Jobs** (the owner's own words, shortened):

| Job | Found? / time | Where they hesitated |
|---|---|---|
| 1. Add a customer | Found, but slow: "it took me some time". The empty state ("No customers yet", Add one / Import a list) and the form fields (Address, Source "Added by hand", Health "—") are all present. | **Suggestion:** a quick "Add customer" with only name and email, and an "Advanced options" link for the stage, owner, address and so on. |
| 4. Get the chat widget code | **Over 90 s / not found.** They couldn't find Widgets. | On the PC, Widgets is the 11th of 13 tabs inside Customer Support (`13`). On the phone the tab row runs off the screen. |
| 6. Social post picture | **Problem.** Details below. | — |
| 7. Share the booking link | Found. Details below. | — |
| 9. Get help | Found, but "confusing". | **Suggestion:** first ask only for a one-line problem with a Submit button; show "Add more details / attach" only when wanted. |
| 10. Plan & billing | **Easy.** | — |

**Job 6 details**

- **In light mode, the button that starts editing a sample design is white, so only
  Cancel is visible.** Reproduced on the PC; see Failure 1.
- **On the phone, "Download" doesn't save the picture to the phone.** The Play app's
  WebView ignores the download.

**Job 7 details**

- The booking link is shown "in a weird way".
- **"Open booking link" stalled 1–2 minutes before opening.** On the PC, a new
  account's Booking pages still showed "Publishing booking page…" a few minutes after
  sign-up (`17`).
- **On the calendar preview, each date's dot overlaps the date number.** On the PC
  the dots touch the numbers (`19`). The page itself is a generic "30 Minute Meeting
  · Schedule a meeting with me." (`18`).

## Step 7 — the simplicity fixes

Phone first (the owner's report), then the same account in Chrome on the PC at
1536 px (the owner's Chrome is maximised at 125 %), in dark and light mode.

| Check | Result | Screens |
|---|---|---|
| Sign-up: green "code sent", label above the boxes, email box doesn't jump | **Pass** (phone and PC) | `06` |
| Welcome: a toast, shown once, hides by itself, never over Create Campaign | **Pass** (phone) | — |
| "Need a hand with…" offered once, not over the help panel or a menu | **Pass** on the PC: offered once on the dashboard, beside the menus | `08` |
| Greeting uses the business name or no name, never the email | **Pass** | `07` |
| Single business: no Agency & clients, Agency dashboard or Affiliate program | **Pass.** The Workspace menu is Settings and Plan & billing only. | — |
| …no branding step, no sub-account or login-address limits | **Partly.** Plan & billing was fine on the phone, but Settings still has a **Branding** tab, and the account menu says **"AGENCY"** | `10` |
| One "Email & SMS setup" entry; no seed-mailbox or sending-domain alerts before a mailbox exists | **Fail** on one entry: there are three. No such alerts were seen. | — |
| Contacts empty state and new-contact form | **Pass** (phone) | — |
| Email campaigns: "Write it with a short brief"; example about the customer's business, not TaskFlow | **Pass.** No TaskFlow. The example reads "A spring offer from **My workspace**", because sign-up never asks for a business name. | — |
| Dark mode: Customers and account menus solid | **Customers menu: Fail**, still see-through; "Good evening" and the Autopilot box show through it. **Account menu: Pass.** | `09`, `10` |
| Dark mode: form fields have visible outlines (Settings → Email & SMS number and time fields) | **Pass** | `11` |
| Light mode: grey labels readable | **Pass** | `13` |
| Escape closes the menus | **Pass** | — |
| Account menu shows the name first | **Fail.** It shows the email's first part, then the full email. | `10` |
| Security & Privacy: "Set a password" with no "Current password" | **Pass** | `12` |
| "Type DELETE" box not autofilled by Chrome | **Pass.** Empty, `autocomplete="off"`, `name="confirm-delete-word"`. | `12` |
| Graphics Designer: long headlines wrap; button says "Save to Media Library" | **Pass** (PC, light). A 46-character headline wraps onto 3 lines. | `16` |
| Graphics Designer in light mode | **Fail.** Main buttons are invisible; see Failure 1. | `14`, `15` |
| Phone: the bottom bar never covers a button | **Pass** | — |

## Failures for the cloud session

**Failure 1 — Graphics Designer: the main buttons are invisible in light mode**

- **Where:** Content → Graphics Designer & Editor.
- **Account:** a fresh single business.
- **Width:** phone (owner) and PC at 1536 px.
- **Theme:** light.
- **Expected:** "Use this template" in the preview, "Create design" in the "Use
  '…'" dialog, and the selected format chip are all visible.
- **What appears:** each has `color: #fff`, a transparent background and a white
  border, inside a white dialog. Only Cancel and the unselected chips show.
  - Computed styles: `Use this template` and `Create design` are
    `rgb(255,255,255)` on `rgba(0,0,0,0)`, with `background-image: none`. The
    selected `Portrait 4:5` chip is the same.
  - It looks like the gradient or accent background isn't set in light mode.
- **Screenshots:** `14`, `15`.

**Failure 2 — Customers menu is see-through in dark mode**

- **Where:** top bar → Customers.
- **Account:** single business.
- **Width:** 1536 px.
- **Theme:** dark.
- **Expected:** a solid menu.
- **What appears:** "Good evening" and the Autopilot box show through it. Still true
  on live `d8a60a17`.
- **Screenshot:** `09`.

**Failure 3 — Account menu and button show the email twice, and "AGENCY" for a single business**

- **Where:** the top-bar shield (desktop and phone).
- **Account:** a code-only sign-up, so no name was set.
- **Width:** phone and 1536 px.
- **Theme:** both.
- **Expected:** the name, or the business name, first; the email once.
- **What appears:**
  - the name line is `aiautomationapp+build4-1206` (the email's first part), and
    the next line is the full email;
  - a badge reads **AGENCY**.
- **Screenshot:** `10`.

**Failure 4 — Email setup is in three places**

- **Where:** the phone's Menu and Settings.
- **Account:** single business.
- **Width:** phone and PC.
- **Theme:** both.
- **Expected:** one "Email & SMS setup" entry.
- **What appears:** "Email & SMS", "Email Deliverability" and "Domains & Email" are
  separate entries and tabs.
- **Suggestion:** one Email & SMS area with tabs for Mailbox, Sending domain &
  deliverability, and SMS.

**Failure 5 — Phone (Play app 1.2): "Download PNG" doesn't save to the phone**

- **Where:** Graphics Designer, after a design is made.
- **Account:** single business.
- **Width:** Play app.
- **Theme:** light.
- **Expected:** the picture saved to the phone, or the share sheet opens.
- **What appears:** nothing is saved. The WebView needs a download handler, or the
  native share sheet.

**Failure 6 — Booking page on a new account**

- **Where:** Sales → Booking pages.
- **Account:** single business.
- **Width:** phone and PC.
- **Theme:** both.
- **Expected:** the link opens at once; the calendar's dots sit clear of the date
  numbers.
- **What appears:**
  - "Publishing booking page…" a few minutes after sign-up (`17`);
  - the owner waited 1–2 minutes when opening the link;
  - the dots touch the numbers at 1536 px and overlap them on the phone (`19`);
  - the link text is shown "in a weird way" on the phone.

**Failure 7 — Chat widget code can't be found on the phone**

- **Where:** Customers → Customer Support → Widgets (the 11th of 13 tabs).
- **Account:** single business.
- **Width:** phone.
- **Expected:** the owner could find the embed code.
- **What appears:** they gave up after more than 90 seconds.
- **Suggestion:** a "Put chat on your website" card on Customer Support's Overview.

**Smaller things seen**

- Closing a chat in Customer Support → Conversations shows no change. The thread
  stays open, with no "Closed" mark, although the status is set.
- After an account is deleted, the sign-in page still offers "Continue as
  \<deleted account\>" and says "Your session ended — sign in again to carry on".
- On the delete-account panel, "Delete permanently" looks clickable (pink) while it
  is disabled (`12`).
- Customer Support's "Getting this working" said "0 of 0" in dark mode on first
  load, and "0 of 8" a moment later.
- A brand-new account shows "Appointments, 1 new" in the top bar.
- Owner's Sign-ups & trials:
  - `review@protectedcentral.com`, signed up the same day, does not appear (perhaps
    the own domain is filtered out);
  - the funnel shows percentages over 100 % ("Opened sign-up … 560 %") (`21`).
- **For Play:** `https://protectedcentral.com/privacy` only says to email privacy@ to
  delete. Play asks for a page that shows the deletion steps and what is kept.
  **Suggestion:** a public `/delete-account` page (Settings → Security & Privacy →
  Delete your account, what is deleted, the retention periods). Then point Data
  safety's "Delete account URL" at it.

**From the owner, for the reshaping work (not bugs)**

- Sign-up questions about the business, then only matching features; others hidden
  but switchable. Recorded in the simplicity audit as E1.
- A quick "Add customer", with advanced options behind a link.
- Simpler help: a one-line problem and Submit first, with details and attachments
  optional.

## Step 9 — Play App content

Each item was saved after the owner's yes. Play keeps each saved change in
**Publishing overview** for sending to review. **Nothing was sent for review.**

| Declaration | Saved as |
|---|---|
| Advertising ID | **No.** The build 4 manifest has no `AD_ID` permission. Its permissions are INTERNET, network state, notifications, camera, record audio, vibrate, wake lock, C2DM. |
| Sign-in details | **Yes, restricted.** Set "Review account", `review@protectedcentral.com`, password typed by the owner, with the note "On the first screen of the app, enter this email and password and tap Sign in. No one-time code or second step is needed." "Full access" is ticked. |
| Target audience | **18 and over.** "Restrict users Google has determined to be minors" was left unticked. |
| Data safety | The 30 Nov draft, with **OAuth added** to the sign-up methods (Sign up with Google exists now). Collected, none shared, encrypted in transit; 14 data types. |
| Result | **App content: "You're all caught up"** (`20`). Already done before this run: content rating, ads, privacy policy, health, financial, government. |

The Data safety details:

- **Personal info:** name, email, user IDs, phone (optional).
- **Messages:** emails, other in-app messages.
- **Photos and videos:** photos, videos.
- **Audio:** 1.
- **Files and docs, Calendar, Contacts:** 1 each.
- **App activity:** 1.
- **Device or other IDs:** 1.
- **Delete account URL:** `/privacy`.

**Still left for Play (only the owner can do these):**

1. **Give `review@protectedcentral.com` a lasting plan.** It is on the 7-day trial,
   and Play says reviewers can't use free trials. The owner will comp it; it doesn't
   appear in Sign-ups & trials (see above).
2. Send the saved declarations for review: Publishing overview → Send for review.
3. A closed test with 12 or more testers for 14 days, needed because this is a
   personal developer account. Then apply for production.
4. Declare trader status by February 2027 (Play's banner).
5. Ideally, a proper delete-account page before production (see above).
6. The Affiliate program must stay hidden in the app. The content rating depends on
   it (`OWNER-CHECKLIST.md`).

## Records made and deleted

| Record | Fate |
|---|---|
| Play: Internal testing release `1.2 (4)` | **Kept** (the goal). |
| TEST widget chat on the owner's Customer Support (anonymous visitor, "TEST - push alert check…") | **Closed**, kept in the owner's history. |
| TEST account `aiautomationapp+build4-1206@gmail.com`, with "TEST Contact" (phone), one draft design ("How to approach your next project with clarity") and its auto-made booking page `/book/meet-5iy3` | **Deleted** at the owner's yes: Settings → Security & Privacy → Delete permanently. The session ended. **Not in Sign-ups & trials** afterwards (`21`). |
| `audit2-1205` (from the 5 Dec run) | **Never existed.** Not in Sign-ups & trials. |
| Review account `review@protectedcentral.com` | **Kept** (Play needs it). The owner set its password. No sample data was added. |
| Play declarations (Advertising ID, Sign-in details, Target audience, Data safety) | **Saved**, not sent for review. |

The owner's phone app was signed in to the TEST account when it was deleted. The
owner signs back in as themself there.

**Not done or not verified:**

- **Step 4:** only the owner's "all fine"; no screenshots and no airplane-mode codes
  were recorded.
- **PC checks:** run at 1536 px, not 1280.
- **Step 8:** email and AppSumo not run.
