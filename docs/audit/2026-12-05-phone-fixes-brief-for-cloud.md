# Brief for the cloud session: two phone problems

Written 2026-12-05 by the local session, at the owner's request. The evidence is in `docs/audit/2026-12-04-play-update-results.md` on `local/results`, under "Problems on the phone". Screenshots are on the owner's PC only.

The owner found both problems on their Android phone in **Protected Central** right after the 2026-12-04 promote and the Play release `1.1 (3)`. Problem 1 blocks use of the app.

## Where things stand

- **Live = testing:** `main` = `staging` = `58526b8`. The incubator is off on live.
- **Play:** `1.1 (3)` is on Internal testing for `com.protectedcentral.app`. It was built from `main` with the live server, signed, with push.
- **Push is set up:**
  - Firebase project `protected-central`.
  - GitHub secret `GOOGLE_SERVICES_JSON`.
  - Cloudflare secret `FCM_SERVICE_ACCOUNT` on crmpro and crmpro-staging.
  - Live's Platform services reports "FCM_SERVICE_ACCOUNT is set on this Worker".
  - Push on the phone is **not yet tested**, because problem 1 stopped the walk-through.

## Problem 1: "No connection" while the phone is online (app only)

### What the owner sees

- The app keeps replacing the screen with **"No connection"**, often after scrolling only a little.
- The phone is online.
- The same site in the phone's **Chrome does not do it** (the owner checked).

### What is known

- **The page:** it is `mobile/customer/www/offline.html`, set as `server.errorPath` in `mobile/customer/capacitor.config.json`. Nothing in `src/` draws a full-page offline screen.
- **When it appears:** in Capacitor Android **8.5.2**, `BridgeWebViewClient` calls `view.loadUrl(errorPath)` for **any main-frame** `onReceivedError` *and* for **any main-frame** `onReceivedHttpError` (every 4xx/5xx). So the page says "No connection" for failures that have nothing to do with the connection, and the app stays on it until "Try again".
- **The server is fine:** live returns **200** with the app's user agent for `/`, `/contacts`, `/deals`, `/support`, `/menu`, `/settings`, `/video-studio`, `/affiliate`, `/dashboard` and the static files.
- **The site makes no page loads inside the app:** app-only code (`NativeBridge.tsx`, `registerPush`) makes only `fetch` and plugin calls.
- **Capacitor's proxy:** for `server.url`, Capacitor fetches the main document itself to inject its bridge. That is a second place a load can fail only inside the app.
- **Not found:** *which* main-frame load fails. Something starts a full load (a reload, a tapped link, the WebView's own Back, or the chunk-reload in `src/App.tsx` `RELOADED_FOR_CHUNK`), and it fails.
- **Why it can't be traced:** release builds don't allow WebView remote debugging, and this PC has no Android tools.

### What to change (shell; needs build 4)

1. **Stop the blanket swap.**
   - Remove `server.errorPath`.
   - Give the shell its own WebView client: `MainActivity` sets a subclass of `BridgeWebViewClient` through `bridge.setWebViewClient(...)`.
   - For a main-frame `onReceivedError`, show the offline page **only** for real network failures (host lookup, connect or timeout) **and** when Android's `ConnectivityManager` says there is no network.
   - For anything else, including every `onReceivedHttpError`, don't replace the page. Let it load, or retry once.
2. **Make the offline page explain itself.**
   - When it is shown, pass the failing URL and the error code or status, for example `offline.html?code=-2&url=…`, and print them small under the message. The owner can then read them off a screenshot.
   - Add a `Log.w` line with the same details.
3. **Keep "Try again"** going to `https://app.protectedcentral.com/`. Keep the iOS behaviour unless you find the same issue there.
4. **Optional, to find the real trigger:**
   - Make a `server: testing` debug build with WebView debugging on, so a local session can watch it through `chrome://inspect` with the phone on USB.
   - This needs `adb` on the owner's PC; ask the owner first.
   - Never upload a testing build to Play.

### Done when

- Inside the app, scrolling and moving between Home, Support, Contacts, Deals and Menu never shows "No connection" while online.
- In airplane mode, the offline page appears and shows a code. "Try again" recovers once the phone is back online.
- `test:nativeapp` still passes. Add a check if the shell change can be tested headlessly.

## Problem 2: top bar wider than the screen (reproduced)

### What the owner sees

Top-bar items sit off the right edge, and the page moves sideways.

### Reproduced on live

The app was loaded signed in as the owner, in a same-origin frame at phone widths. `html.pc-mobile` was set, and `matchMedia('(max-width: 820px)')` was true.

- **Overflow:** `document.documentElement.scrollWidth` is **416** at 360, 375, 390 and 412 px wide, and 420 at 430 px.
- **Off screen:** at 360 px, **Notifications** and **Account** are entirely off screen.
- **The header** (`.app-header`, 350 px inside 12 px padding) holds:

  | Part | Position |
  |---|---|
  | `nav-logo` | 12–52 |
  | Workspace switcher | 60–121 |
  | `nav-corner` | 129–**415** |

- **Inside `.nav-corner`,** the `.nav-opt` buttons (Light mode, Go to a module, Inbox) are hidden as `mobile.css` intends. Still visible are **seven** buttons:

  | Button | Width |
  |---|---|
  | QuickCreate (+) | 40 |
  | CloudBadge | 40 |
  | Tasks | 40 |
  | Calendar | 40 |
  | Customer Support ("1 waiting") | 40 |
  | Notifications | 40 |
  | Account | 42 |

  With gaps that is about 286 px, where a 360 px screen has about 219 px.
- **Why it doesn't wrap:**
  - `mobile.css` sets `.app-header { flex-wrap: nowrap }` and `.nav-corner { flex-shrink: 0 }`.
  - The header's fit logic still sets `data-fit="wrap"`, so its tight and compact sizes (`index.css` ~504–516) never apply.
  - Wrapping is blocked, and shrinking is never chosen.
- **Why `test:mobile` missed it:** it already checks `scrollWidth - clientWidth` at 360–412 (`test/mobile.e2e.mjs`). Most likely its install owner has no Support badge or task count. The live owner has 71 tasks, a waiting Support visitor and 60 unread notifications, and those badges make the buttons appear or widen.

### What to change (website only; reaches the app on the next promote, with no new build)

1. **Fit the top bar into 360 px on the phone layout.**
   - Keep Notifications and Account. Keep New (+) if it fits.
   - Move Cloud, Tasks, Calendar and Support into **Menu**. Support already has its own tab in the bottom bar for the owner.
   - Or let the header's fit logic choose `compact` under `pc-mobile` instead of `wrap`.
   - Either way, nothing may overflow at **360 px**.
2. **Make the test see it.** In `test:mobile`, seed the owner with a waiting Support visitor, overdue tasks and unread notifications. Assert `overflow === 0` at every phone width.

### Done when

At 360, 375, 390 and 412 px, signed in as the owner with those badges showing:
- `scrollWidth <= clientWidth`.
- Notifications and Account are fully on screen and work.
- Nothing that was in the top bar becomes unreachable.

## Rules

- **Code:** work lands on `staging` as usual.
- **Live:** promoting to live is the **owner's** call. Problem 2's fix only reaches the app after a promote.
- **Problem 1's shell change needs build 4.**
  - Version name `1.2`, version code **`4`**, from `main`, server **live**, android.
  - The local session uploads it to Internal testing after the owner's yes.
  - Say in your hand-off which commit build 4 must be made from.
- **Testing builds:** never upload a `server: testing` build to Play.
- **Secrets:** no secret values in any file, commit or chat. Names only.
- **Hand-off:** when done, write a short note in `docs/audit/` on `staging` for the local session. Give the commit, what changed, whether build 4 is needed, and what to check on the phone. The local session then re-runs steps 3 and 7 of `LOCAL-SESSION-PLAY-UPDATE-BRIEF.md`: the layout walk-through, then the push test with the app closed.
