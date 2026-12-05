# Play update: local results (build 3, push alerts)

Local session on the owner's Windows PC, 2026-12-05. Brief: `docs/audit/LOCAL-SESSION-PLAY-UPDATE-BRIEF.md`, on `staging` at `58526b8`. Work was done in the owner's Chrome: GitHub, Firebase, Cloudflare and Play Console, signed in as the owner.

No secret values are in this file. Secret names only.

**Not promoted again.** Nothing was pushed to `main` or `staging`. No code was changed.

## Where it stands

| Step | Status |
|---|---|
| 1. Pull | **Passed.** `staging` fast-forwarded to `58526b8`. The 2026-11-30 Play results were read from `origin/local/results`. |
| 2. Live is testing, minus the incubator | **Passed.** See below. |
| 3. New layout in the app on the phone | **Failed — blocks use; stopped here.** "No connection" page and a top bar wider than the screen. See "Problems on the phone". |
| 4. Push alerts | **Done**, with the owner's yes. Firebase project, GitHub secret and both Cloudflare secrets. See below. |
| 5. Build 3 | **Passed.** Build phone apps #4: `main`, server live, android, `1.1` / code `3`. Signed, push flag on. |
| 6. Upload to Internal testing | **Passed.** Release `1.1 (3)` is "Available to internal testers". It was released Dec 5, 11:31 AM. |
| 7. Update on the phone, push test | **Not done.** Stopped by step 3's problems. |
| 8. Left before the public Play Store | Listed below. Not started. |

## Step 2: live matches testing, with the incubator off

- **Commits:** `git rev-list --count origin/main..origin/staging` = **0**. `main` and `staging` are both `58526b8`.
- **Deploy run:** GitHub Actions **Deploy to Cloudflare #418** on `main` succeeded. Its commit `58526b8` is `main`'s head.
- **Checked in a desktop browser** at app.protectedcentral.com, 1536 wide, signed in as the owner (Azeem):
  - **Floating Protron:** none. The only bottom-fixed buttons are "Report a bug or request a feature" and "Start Live Chat". The dashboard's own "Chat with Protron" box is part of AI Autopilot, not the floating panel.
  - **`/video-studio`:** Media Library only. Screenshot: `play-update-2026-12/live-video-studio-media-library-only.jpg`.
  - **Menus:** Customers, Sales, Marketing, Content and Workspace show no Reviews, Reputation, Jobs & revenue, Online shop or Medical billing.
  - **"Shorts":** the only one on the dashboard is a business workspace *named* "Shorts" in the workspace switcher. It is not the feature.
- **Brief vs code (no change needed).** The brief says "no floating Protron". In `src/services/features.ts`, plain `protron` is *not* in `REHEARSING`; it was released to live on 2026-11-13. Only `protron-live`, `protron-hands` and `protron-acts` are held back. Live showed no floating button anyway. If the floating support Protron is meant to appear on live, the cloud session may want to check why it didn't render for the owner.

## Step 4: push alerts

The owner chose to set them up before build 3. Every save got the owner's yes. The owner pasted all key material; this session never typed or read it.

| What | Where | State |
|---|---|---|
| Firebase project | "Protected Central", ID `protected-central`, Spark (free). Gemini off, Google Analytics off. | Created |
| Android app | `com.protectedcentral.app`, nickname "Protected Central" | Registered. PC Support was not added; it was retired 2026-12-03. |
| `GOOGLE_SERVICES_JSON` | GitHub repo secret | Set |
| `FCM_SERVICE_ACCOUNT` | Cloudflare Worker secret on **crmpro** and **crmpro-staging** | Set, type **Secret**, "Value encrypted" on both |

- **No existing project.** No earlier Firebase project fitted. The account had 8 projects; `ghl-clone` and `ghl-clonee` have no apps, and none mentions protectedcentral.
- **Live accepts the key.** Platform services on live (`/api/platform.php` `status`) reports `push-android: unchecked — FCM_SERVICE_ACCOUNT is set on this Worker`. That means the value parsed as a service-account key. iPhone push is still off; there is no Apple key yet.
- **Incident, fixed the same session.** `FCM_SERVICE_ACCOUNT` was first saved on both Workers as a plain-text **Variable**, not a Secret. Cloudflare then showed "Update your Wrangler configuration…" with the value under `vars`.
  - Two problems followed. The key was readable in the dashboard. And `wrangler.jsonc` has its own `vars`, so the next GitHub deploy would have dropped it.
  - The owner deleted the Variable on both Workers and re-added it as a **Secret**, using the **same key** (owner's choice).
  - **Residual risk:** the plain-text copy is still in each Worker's earlier version history, visible to anyone with access to the Cloudflare account.
  - If that matters later: generate a new key in Firebase, save it as the Secret on both Workers, then delete the old key in Google Cloud → IAM → Service accounts → `firebase-adminsdk-…` → Keys.
  - Nothing was added to `wrangler.jsonc`.

## Steps 5 and 6: build 3 and the upload

- **The run:** Build phone apps **#4**, on `main` at `58526b8`. Inputs: app customer, server **live**, platforms **android**, version name `1.1`, version code `3`. Green in 2m 10s.
  - Note: the Run workflow form defaulted to branch `claude/gohighlevel-app-testing-5sNjJ`; it was switched to `main` by hand.
- **Push flag:** the log has "Push alerts: on". The `.aab`'s `capacitor.config.json` user agent ends `(customer; android; push)`.
- **Signed:** the upload-key step gave no warning. Gradle produced `app-release.apk`, not `-unsigned`. The `.aab` carries `META-INF/UPLOAD.SF` / `UPLOAD.RSA`.
- **Server:** the `.aab` opens `https://app.protectedcentral.com`, not testing.
- **Artifact:** `android-customer-live-1.1-3` (zip about 13.9 MB). The `.aab` is 7.1 MB.
- **Play Console:** Protected Central → Internal testing → Create new release.
  - Upload accepted as **3 (1.1)**; code 3 was free.
  - Release name `1.1 (3)`. Notes (en-US): "Phone layout: Home, Support, Contacts, Menu; light and dark; faster screens."
  - Play gave 2 warnings, no errors: no deobfuscation file, and no native debug symbols. Both are routine for this shell.
  - Supported devices unchanged: 12,694 phones, 6,934 tablets.
  - Saved and published. Screenshot: `play-update-2026-12/play-internal-testing-1.1-3.jpg`.
- **PC Support:** not touched. It still has its 2026-11-30 internal-testing release, as before.
- **Owner's instruction during the session:** after build 3 was green, the owner told this session to do the remaining steps on its own. That covered the download, the Play upload and Save and publish.

## Problems on the phone (for the cloud session — no code was changed)

The owner reported these from the Android app the same day, after release `1.1 (3)` was published. It is not yet known whether the phone was on build 2 or build 3.

### 1. "No connection" while the phone is online

**What the owner sees.**
- The app keeps showing its "No connection" page even though the phone has internet.
- It happens often, including after scrolling only a little.

**What that page is.**
- It is the shell's own `mobile/customer/www/offline.html`, wired in as `server.errorPath` in `mobile/customer/capacitor.config.json`.
- Nothing in `src/` draws a full-page offline screen.

**When Capacitor shows it.**
- In Capacitor Android **8.5.2**, `BridgeWebViewClient` loads `errorPath` whenever a **main-frame** request hits `onReceivedError` (any network-level failure).
- It does the same on **`onReceivedHttpError`**, which is *any* 4xx/5xx status.
- So the page says "No connection" for failures that are not about the connection at all.
- Once it is up, the app stays on it until "Try again".

**Ruled out from this PC.**
- Live returns **200 `text/html`** with the app's user agent for `/`, `/contacts`, `/deals`, `/support`, `/menu`, `/settings`, `/video-studio`, `/affiliate`, `/dashboard`, `/?x=1` and the static files.
- So a plain page request is not getting an error status.

**Owner's check: it happens only in the app.** The same site in the phone's Chrome at app.protectedcentral.com does not show it. The cause therefore lies with the shell, or with something that only happens inside the WebView.
- Reading `src/` for app-only behaviour: `NativeBridge` / `registerPush` make only `fetch` calls (`/api/push.php`) and plugin calls, no page loads. `inNativeApp()` otherwise only hides Google sign-in, plans and the affiliate program.
- So the likeliest difference is Capacitor itself. Its `errorPath` swaps in "No connection" on *any* main-frame failure, network error or HTTP status alike. Chrome shows nothing, or its own page, for the same events.
- Capacitor also proxies the main document for `server.url`, to inject its bridge. That is a second place a load can fail only inside the app.

**Not found.** What main-frame load fails on the phone. A scroll by itself makes no request, so something on the phone is starting a full page load: a reload, a navigation, or the WebView's own Back. That load then fails.
- Candidates (unconfirmed):
  - The chunk-reload in `src/App.tsx` (`RELOADED_FOR_CHUNK`).
  - An `<a href>` tapped while scrolling.
  - A full-page load on mobile data that Cloudflare answers with a non-200.
- This can't be seen from outside the device. Release builds don't allow WebView remote debugging.

**Suggested for the cloud session.**
- Make `offline.html` show *why* it appeared: the failing URL, and the error or HTTP status. The owner can then read it off the screen.
- Consider showing it only for real network errors (`onReceivedError` with no connection), not for HTTP errors.
- A debug build with `webContentsDebuggingEnabled` would let a local session watch it through `chrome://inspect` with the phone on USB.

### 2. Top bar wider than the screen (reproduced)

**What the owner sees.** Top-bar items sit off the right edge, and the page moves sideways.

**Reproduced on live, signed in as the owner.** The app was loaded in a same-origin frame at phone widths; `matchMedia('(max-width: 820px)')` was true, so the phone layout was showing.
- The top bar's right group, `.nav-corner`, always spans **x = 129 → 415 px**, whatever the screen width.
- At **360, 375, 390 and 412 px** the page is **416 px** wide, so it scrolls sideways. At 430 px it is 420 px.
- At 360 px, **"Notifications"** and **"Your account and security"** are entirely off screen.
- Screenshot: `play-update-2026-12/live-topbar-overflow-360.png` (kept on the owner's PC, not pushed).

**What the group holds.**
- New (+)
- Cloud live
- Light mode
- Go to a module
- Inbox
- Task count
- Calendar
- Customer Support
- Notifications
- Account

That is too many for a phone. Several of these are already in the bottom bar or the Menu.

**Suggested.**
- On the phone layout, keep only what isn't reachable elsewhere (for example Notifications and Account). Move the rest into Menu, or let the group shrink.
- Add a 360 px overflow check to the phone tests, so `scrollWidth` must not be greater than `innerWidth`.

## Still to check on the phone (owner, once the problems above are fixed)

1. **Update the app.** Play → Protected Central → **Update**. It can take up to an hour after 11:31 AM; the 2026-11-30 opt-in link still works. Testers still see the temporary name "com.protectedcentral.app (unreviewed)" until the app is reviewed.
2. **Walk the new layout (step 3):**
   - The bottom bar reads Home / Support / Contacts / Menu.
   - Menu → Appearance offers light, dark and match phone.
   - Open a contact, then press the phone's Back: it should close the contact, not the app.
   - Deals shows one stage at a time, with stage names above.
   - Support opens the desk.
   - If it looks like the old desktop page, close the app fully and reopen it.
3. **Push test:**
   - In the app, Settings → Platform services should show Android phone alerts as set.
   - Close the app, then start a chat from the website widget. The phone should ring or buzz.
4. **Note** whether Play showed any warning during the update.

None of these is checked yet. The screenshots named in this file are kept on the owner's PC, in the `calude` checkout under `docs/audit/play-update-2026-12/`. They were not pushed: the owner asked for only this file on `local/results`.

## Step 8: what is left before the public Play Store

Nothing here was done.

1. **App access:** the review account `review@protectedcentral.com` (it receives mail since 2026-11-30). The owner signs it up, then enters it under *App access* for the app.
2. **Store set-up:** Target audience (18+), then submit Data safety (saved as a draft), then check the content rating.
3. **Closed test:** 12+ testers for 14 days. This is the personal developer account rule.
4. **Trader status:** declare by February 2027. Play Console shows the banner.
5. **Earlier suggestions** from 2026-11-30, still open for the cloud session:
   - Block and report in chats.
   - A public account-deletion page.
