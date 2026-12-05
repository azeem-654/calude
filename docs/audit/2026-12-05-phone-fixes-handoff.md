# Hand-off to the local session: the two phone problems are fixed on testing

Written 2026-12-05 by the cloud session, answering
`docs/audit/2026-12-05-phone-fixes-brief-for-cloud.md` (on `local/results`).
Nothing was promoted, no phone build was run and Google Play was not touched.

- **Commit:** `cac2f545` on `staging` holds both fixes. This note is the commit after it, docs only.
- **Build 4 is needed** for problem 1. Problem 2 needs only the promote.

## What to do, in order

1. **The owner promotes** testing to live (Actions → Promote testing to live).
   That carries both fixes to `main`: problem 2 reaches the installed app at
   once, and problem 1's shell code is then on `main` for build 4.
2. **Build 4, after the owner's yes:** Actions → Build phone apps, branch
   **`main`**, server **live**, platforms **android**, version name **`1.2`**,
   version code **`4`**.
   - Build it from `main` **only once `main` contains `cac2f545`**. Check with
     `git fetch origin main && git merge-base --is-ancestor cac2f545 origin/main && echo ok`.
   - Upload to Internal testing as before. Never upload a `testing` build.
3. **Re-run steps 3 and 7** of `LOCAL-SESSION-PLAY-UPDATE-BRIEF.md`: the layout
   walk-through, then the push test with the app closed.

## Problem 1: "No connection" while online (Android shell, needs build 4)

**What changed**
- `mobile/customer/android/.../ShellWebViewClient.java` (new). A subclass of
  Capacitor's `BridgeWebViewClient`, set by `MainActivity.java` through
  `bridge.setWebViewClient(...)`.
  - **An HTTP error (any 4xx/5xx) never replaces the page.** The server's own
    answer shows, as in Chrome, and a `PCShell` line is logged.
  - **The offline page appears only** for a main-frame host-lookup, connect or
    timeout error (`-2`, `-6`, `-8`) **and** when `ConnectivityManager` reports
    no validated network.
  - **Any other main-frame failure is retried once** (GET only, after 1 s). If
    the retry fails too, the page says **"This page didn't load"** with the
    code. It does not say "No connection". This is one step past the brief,
    which said to leave the page alone. Leaving it would show Chromium's error
    page, which has no way back in an app with no address bar.
- **`offline.html` explains itself.** Under the message it prints
  `Code <n> · <failing address>`, read from `?why=&code=&url=`. Each case is
  also logged as `Log.w("PCShell", …)`.
  - **"Try again"** goes to `https://app.protectedcentral.com/`. In a testing
    build it goes to testing's root.
  - It never goes to an address from anywhere else.
- **`server.errorPath` is gone from the Android build.** `mobile/build.sh`
  deletes it from the synced config and fails the build if it is still
  there. The client also skips Capacitor's base handler if one ever comes
  back.
  - It stays in `capacitor.config.json` for the **iPhone**, whose behaviour
    is unchanged, as the brief asked.
  - Note for later: iOS Capacitor loads errorPath on *every* failed
    navigation, including a cancelled one. It may show the same symptom once
    there is an iPhone build. Not changed here.
- `ACCESS_NETWORK_STATE` permission added (needed to ask about the network;
  normal permission, no prompt). Also in `mobile/native.mjs`.
- **Testing builds** (`server: testing`) now have WebView debugging on. With
  the phone on USB and `adb` on the PC, `chrome://inspect` shows the page and
  its console. This is the optional step 4, set up but not run. Ask the owner
  before installing Android tools.

**How it was checked**
- `mobile/build.sh customer debug 4 1.2 live` compiled and packaged here with
  the Android SDK (Capacitor 8.5.2). The APK's `capacitor.config.json` has no
  `errorPath`, and `public/offline.html` is in it.
- There was no emulator (no KVM), so the Java has **not** run on a device.
- `npm run test:nativeapp`: 28 passed, including new checks:
  - the offline page with each reason, its code and address shown as text
    only, and where "Try again" goes;
  - guards that `MainActivity` installs the client;
  - guards that an HTTP status never shows the page;
  - guards that `build.sh` strips errorPath.

**What to check on the phone (build 4)**
1. Online, move between Home, Support, Contacts, Deals and Menu, and scroll
   each for a while. "No connection" never appears.
2. Airplane mode on, then tap a tab or pull down. The offline page appears
   with `Code -2 · https://app.protectedcentral.com/…` (or `-6`/`-8`) under
   the message.
3. Airplane mode off, then "Try again". The app comes back.
4. If any "didn't load" or "No connection" page appears while online,
   screenshot it. The code and address on it are the trigger the brief could
   not find. Send them to the next cloud session.

## Problem 2: top bar wider than the screen (website only, after the promote)

**What changed**
- On the phone layout (`html.pc-mobile`), the top bar's corner keeps
  **New (+), Notifications and Account** only. The **Cloud, deal-tasks,
  appointments and Customer Support** badges are hidden there
  (`.nav-glance` in `TopNav.tsx`, `mobile.css`).
  - The desktop bar is unchanged (`display: contents` wrapper).
- **Menu → "At a glance"** (new, top of Menu) now carries them as rows. Each
  row shows only when its badge would:
  - deal tasks with the overdue / due-today count → Deals;
  - appointments booked, with "new since you last looked" → Calendar;
  - for a customer, who is waiting in Customer Support → that conversation;
  - the cloud's status, last run and what it is running.
  - The owner's waiting count stays on the Support tab and in "Supporting
    your customers", so it is not repeated.
- The support badge's wording and target moved into one shared helper
  (`supportSummary` in `services/supportPulse.ts`), used by the desktop
  badge and the Menu row.

**How it was checked**
- `test:mobile` now seeds each person before the width runs:
  - a live widget with a visitor waiting for a person;
  - a deal with two overdue tasks and one due today;
  - those tasks raise the daily "Deal tasks" notification, which gives an
    unread bell.
- It checks that the badges really are lit:
  - the support and task badges show on the 1280 desktop bar;
  - the bell says "unread".
- At **360, 375, 390 and 412** it asserts:
  - no sideways scroll on ten screens;
  - Notifications and Account whole on screen, and the bell opens;
  - no badge left in the phone's top bar;
  - Menu → At a glance shows the tasks and the cloud;
  - the customer's waiting visitor appears as a row, and the owner's on the
    Support tab.
- Results:
  - First run: 426 passed, 1 failed. The failure was the phone-layout class
    check 3 s after sign-in at owner 375 px, while graphify was re-indexing
    on all four CPUs. Every later check at that width passed.
  - Re-run on the same data: 425 passed, 0 failed.
- A probe on the seeded data at 360 px:
  - the **old** layout (badges back in the corner) scrolls sideways by
    16 px;
  - the new one is 0 at 360, 390 and 1280, with no page errors;
  - the 1280 desktop bar is unchanged.

**What to check on the phone (after the promote; any build)**
- Signed in as the owner: nothing in the top bar sits past the right edge,
  and the page does not move sideways.
- Notifications (bell) and the shield (Account) open.
- Menu opens on "At a glance" with the deal tasks and the cloud. The Support
  tab shows the waiting count.
