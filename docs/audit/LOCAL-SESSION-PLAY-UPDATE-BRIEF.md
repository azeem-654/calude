# Brief for a local session — the phone layout on the owner's Android phone, and build 3 on Google Play

Written 2026-12-04 by the cloud session. Follows `LOCAL-SESSION-PLAY-BRIEF.md`
(done 2026-11-30: `docs/audit/2026-11-30-play-results.md` on `local/results`).

## What is true before you start

- **The app is a shell around the live website.** Protected Central
  (`com.protectedcentral.app`) opens app.protectedcentral.com. Whatever is live
  is what the app shows — no upload needed for a website change.
- **Testing was promoted to live by the cloud session on 2026-12-04, at the
  owner's request** — everything on `staging` except the incubator
  (`docs/INCUBATOR.md`: Protron's live talk, screen driving and builder, Video
  Studio editing and Shorts, Reviews, Jobs & revenue, Online shop, the trade
  growth service, Medical billing). Those stay switched off on live by
  address (`src/services/features.ts`), not by holding code back. So live now
  has the phone layout: bottom bar Home / Support (owner) or Deals
  (customers) / Contacts / Menu, light/dark/"match phone", the 2026-12-03
  mobile-audit fixes, and the affiliate program hidden inside the app (needed
  before Play review).
- **The app's own shell has not changed since build 2** (1.0, uploaded
  2026-11-30), except that *Build phone apps* can now make a **testing**
  preview and no longer offers PC Support (retired 2026-12-03 — one app).
  Build 3 keeps Play on the latest shell, and it **matters** if push alerts
  are added first (step 4): only a build made with `GOOGLE_SERVICES_JSON`
  present can ring the phone when the app is closed.

## Rules

- **Do not change code.** If something must change, stop and describe it in
  the report; the cloud session makes it.
- **Before anything is saved, uploaded, published or paid for** — Play
  Console, GitHub (secrets, Actions runs), Firebase, Cloudflare — say what you
  are about to do and wait for the owner's yes.
- **Never put a password, keystore, key file, token or its contents** in the
  report, the chat, a commit or the repository. Names of secrets only.
- **Do not promote again** and never push to `main` or `staging`. If step 2
  finds live behind testing, stop and report it.
- **Never upload a `server: testing` build to Play.** It opens the testing
  site, whose data is wiped.
- When finished, write `docs/audit/2026-12-04-play-update-results.md` and push
  **only that file** to the branch `local/results`.

## Read first

`docs/MOBILE-APPS.md` (Part 2.3 internal testing release, Part 4.1 Firebase
push), `mobile/README.md` ("Signing"), and the 2026-11-30 Play results on
`local/results`.

## Steps — report each as passed, failed (with what was on screen) or waiting on the owner

1. **Pull.** `git fetch origin main staging local/results && git checkout staging && git pull`.
   Read `docs/audit/2026-11-30-play-results.md` from `local/results`
   (`git show origin/local/results:docs/audit/2026-11-30-play-results.md`).

2. **Live is testing, minus the incubator.**
   - `git rev-list --count origin/main..origin/staging` is **0** (anything
     more is only commits made after the promote — list them; if any is code,
     not docs, stop and report).
   - GitHub → Actions → the latest **Deploy to Cloudflare** run on `main` is
     green and its commit is `main`'s head.
   - In a desktop browser at app.protectedcentral.com, signed in as the owner,
     the incubator is **off**: no floating Protron, `/video-studio` is the
     Media Library only, no Reviews / Jobs & revenue / Online shop / Medical
     billing in the menus.

3. **The app on the phone shows the new layout — no upload needed for this.**
   Open **Protected Central** (from Play, build 2) and sign in with the
   **live** account. Walk the owner through: bottom bar Home / Support /
   Contacts / Menu; Menu → Appearance light / dark / match phone; open a
   contact and press the phone's Back (it closes the contact, not the app);
   Deals shows one stage at a time with stage names above; Support opens the
   desk. If it still looks like the old desktop page, close the app fully
   and reopen it (the web view can cache a page). Record anything wrong with a
   screenshot from the phone; if something blocks use, **stop** and report.

4. **Push alerts (ask the owner; recommended, otherwise skip).** Owner
   checklist Part 4 is still open, so today the phone only alerts while the
   app is open — Support chats and calls will not ring it. `docs/MOBILE-APPS.md`
   Part 4.1: one Firebase project (reuse if it exists), Android app
   `com.protectedcentral.app`, `google-services.json` → GitHub secret
   `GOOGLE_SERVICES_JSON`; service-account key → Cloudflare secret
   `FCM_SERVICE_ACCOUNT` on **crmpro** and **crmpro-staging**. Each save waits
   for the owner's yes. Skip if they say later.

5. **Build 3 for Play.** After the owner's yes: Actions → **Build phone apps**
   → branch **main**, server **live**, platforms **android**, version name
   `1.1`, version code **`3`** (one higher than build 2; if Play says 3 is
   used, take the next number it accepts). Wait for green; download the
   artifact. From the run log confirm: **signed** with the upload key, and
   whether the push flag was added (it is only when `GOOGLE_SERVICES_JSON` is
   set).

6. **Upload to Internal testing.** Play Console → Protected Central → Test and
   release → Testing → **Internal testing** → Create new release → upload the
   `.aab` → release name `1.1 (3)` → notes: "Phone layout: Home, Support,
   Contacts, Menu; light and dark; faster screens." Show the owner the summary
   before **Save and publish**. Do **not** touch PC Support except to leave it
   unpublished (or delete its draft if the owner asks).

7. **Update on the phone.** Play → Protected Central → **Update** (it can take
   a few minutes after publishing; the opt-in link from 2026-11-30 still
   works). Open it, sign in, and if step 4 was done: Settings → Platform
   services says push is on, and a chat started from the website widget makes
   the phone ring/buzz with the app closed.

8. **What is still left before the public Play Store** (do not do these
   unless the owner asks — list them in the report): the review account
   `review@protectedcentral.com` under *App access*, then Target audience,
   Data safety submit, content rating; a 12-tester closed test for 14 days
   (personal account rule); trader status by February 2027.

## Report

`docs/audit/2026-12-04-play-update-results.md`: each step's status; whether live
matched testing with the incubator off; what the phone showed and any
problems (with screenshots in `docs/audit/play-update-2026-12/`);
version name/code uploaded, signed or not, push flag or not; push secrets set
(names only); whether the phone updated from Play without warnings; what is
left (step 8).
