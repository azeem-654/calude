# Brief for a local session: build 4 on Google Play, then re-check the phone and the simplicity fixes on live

Written 2026-12-06 by the cloud session. Follows
`docs/audit/2026-12-05-phone-fixes-handoff.md` and the 2026-12-05 follow-up in
`docs/audit/2026-12-04-simplicity-audit-results.md` (on `local/results`), whose
Part 2 stopped because the Play app could not be used.

## What is true before you start

- **Live has everything.** Testing was promoted at `d8a60a17`; `main` contains
  `cac2f545` (the two phone fixes) and `2a3d1053` (the simplicity fixes below).
  `staging` is ahead of `main` by docs only.
- **Build 4 is built and signed** — Build phone apps #5, `main`, server
  **live**, android, version **1.2**, code **4**:
  https://github.com/azeem-654/calude/actions/runs/47567711477 → Artifacts →
  `android-customer-live-1.2-4`. Nothing has been uploaded to Play.
- **Push alerts are set up** (2026-12-04: `GOOGLE_SERVICES_JSON`,
  `FCM_SERVICE_ACCOUNT` on crmpro and crmpro-staging), and build 4 was made
  with them, so the phone should ring with the app closed.
- **What build 4 fixes in the shell:** "No connection" shows only for a real
  network loss (not for every 4xx/5xx or failed load); other failures retry
  once and show the error code. The top bar's account button fits at 360 px
  (the badges moved to Menu → At a glance) — that part is website-only and
  already live.

## Rules

- **All browser work in the owner's own Chrome** (Claude in Chrome), in a new
  tab. Never sign the owner out without asking.
- **Stop and wait for the owner's yes** before: Save and publish / rolling out
  in Play, any change in Play Console, creating an account, connecting a
  mailbox, sending anything, redeeming a code, deleting anything.
- **The owner types every code, password and key.** Never in the chat, the
  report or a screenshot. Secret names only.
- **Every record is labelled TEST.** Email only to the owner's own aliases
  (`aiautomationapp+…@gmail.com`). No SMS.
- **Do not change app code, and never push to `main` or `staging`.** What you
  can fix yourself is what is fixed by clicking — Play Console, the app's own
  settings. A bug in the app goes in the report, with the screen, account,
  width, theme and a screenshot, for the cloud session to fix.
- **Never upload a `server: testing` build to Play**, and do not run Build
  phone apps again unless step 2 makes you (and the owner says yes).
- When finished, write `docs/audit/2026-12-06-build4-results.md`, screenshots in
  `docs/audit/build4-2026-12/`, and push **only those** to `local/results`.

## Read first

`docs/MOBILE-APPS.md` Part 2.3 (internal testing release),
`docs/audit/2026-12-05-phone-fixes-handoff.md`, and the "Follow-up checks
(2026-12-05)" section of the simplicity results on `local/results`.

## Steps — report each as passed, failed (what was on screen) or waiting on the owner

1. **Pull and check.**
   `git fetch origin main staging local/results && git checkout staging && git pull`,
   then `git merge-base --is-ancestor cac2f545 origin/main && echo ok` (must
   print ok). If not, stop.

2. **Get the `.aab`.** Either `gh run download 47567711477 -n android-customer-live-1.2-4`
   (if `gh` is signed in on this PC), or in Chrome open the run page above →
   Artifacts → download, then unzip. Confirm the file is an `.aab` and the run
   log says it was **signed** and the push flag was added. If the artifact has
   expired, stop and ask the owner before re-running Build phone apps with the
   same inputs (main, live, android, 1.2, 4).

3. **Upload to Internal testing.** Play Console → Protected Central → Test and
   release → Testing → **Internal testing** → Create new release → upload the
   `.aab` → release name `1.2 (4)` → notes: "Fixes the 'No connection' message
   while online; the account button fits on small phones." Show the owner the
   summary (version code 4, no errors or blocking warnings) and wait for yes
   before **Save and publish** / **Start rollout**. If Play says code 4 is
   already used, stop and report it — it means a newer build is needed.

4. **Update on the phone and check the shell (owner holds the phone).** Play →
   Protected Central → **Update** (can take minutes; the 2026-11-30 opt-in link
   still works). Confirm Settings → Apps → Protected Central shows version 1.2.
   With the phone online, for 3 minutes of normal use:
   - no "No internet connection" banner, no connection message on taps;
   - the account button is fully on screen; tapping it shows who is signed in;
   - Menu → At a glance shows the cloud / tasks / appointments / support badges;
   - **Sign out works** (Menu → Sign out, and from the account button);
   - Back closes an open contact instead of the app;
   - airplane mode on → the real "no connection" message appears; off → it
     recovers by itself or on retry.
   Screenshots: the owner shares them to the PC, or use
   `adb exec-out screencap -p` if the phone is on USB (ask before installing
   anything). If the app is still unusable, stop here and report.

5. **Push test (app closed).** Swipe the app away. From another device or a
   Chrome tab, open the website support widget on live and start a chat as
   "TEST". Record whether the phone rings/buzzes, how fast, and whether tapping
   the alert opens the chat. Then close the TEST chat.

6. **Re-run Part 2 of the follow-up on the phone** (it never ran). After the
   owner's yes, they sign up a fresh TEST account in the app,
   `aiautomationapp+build4-1206@gmail.com`, and type the code. Read the steps
   aloud one at a time. Record first screen, popups in the first 10 s, bottom
   bar and Menu sheet, then Part B jobs 1, 4, 6, 7, 9 and 10 (found? / taps /
   seconds / where they hesitated).

7. **Check the simplicity fixes on that TEST account** (phone first, then the
   same account in Chrome on the PC, light and dark via Menu → Appearance).
   Each is pass / fail with a screenshot when it fails:
   - Sign-up: "code sent" is a **green** message; the code label sits above
     the boxes, no overlap; the email box does not jump when "Sign up with
     Google" loads.
   - Welcome: on the phone it is a toast under the top bar, shown once, goes
     by itself, never covers Create Campaign. Only one popup at a time; "Need a
     hand with…" is offered once, never over the help panel or a menu.
   - Greeting uses the business name (or no name), never the email address.
   - A single business sees **no** Agency & clients, Agency dashboard,
     Affiliate program in the menus, no branding step, no sub-account or
     login-address limits.
   - One "Email & SMS setup" menu entry; seed-mailbox and sending-domain alerts
     do not appear before a mailbox exists.
   - Contacts empty state says "No customers yet" with Add one / Import a list;
     new contact form has Address, Source "Added by hand", Health "—".
   - Email campaigns: "Write it with a short brief", example about the
     customer's business (not TaskFlow).
   - Dark mode: Customers and account menus are solid; form fields have
     visible outlines (Settings → Email & SMS number and time fields too).
     Light mode: grey labels readable.
   - Escape closes the menus; the account menu shows the name first.
   - Settings → Security & Privacy: "Set a password" with **no** "Current
     password" on this code-only account; "Type DELETE" box is **not**
     autofilled by Chrome.
   - Graphics Designer: long headlines wrap; button says "Save to Media
     Library".
   - Phone: the bottom bar never covers a button.

8. **Optional, ask the owner first: email and the AppSumo tier** (Parts 3 and 4
   of the follow-up brief, unchanged). Skip with "not run: owner chose not to"
   if they say later.

9. **Play items you can do in Chrome — only if the owner asks now.** Toward
   the public listing: App access (review account `review@protectedcentral.com`;
   the owner types its password), Target audience, Data safety, Content rating.
   Show each form's answers to the owner before saving. List what is left that
   only the owner can do: the 12-tester closed test for 14 days (personal
   account), trader status by February 2027.

10. **Clean up.** List every record made. Ask whether to delete the TEST
    account (Settings → Security & Privacy → Delete your account; disconnect
    any mailbox first). Afterwards, signed in as the owner, check Sign-ups &
    trials for `build4-1206` (and the old `audit2-1205`, which should not
    exist).

## Report

`docs/audit/2026-12-06-build4-results.md`: a table per step (result,
screenshot numbers); version uploaded and whether it is rolled out; whether
the phone updated cleanly; push result; Part 2 job timings; each step-7 check
pass/fail; for every failure, a short block the cloud session can act on
(screen, account type, width, theme, what was expected, what appeared);
records made and deleted; what is still left for Play.
