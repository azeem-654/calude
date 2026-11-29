# Local session report for the cloud development session

From the local Claude Code session on the owner's Windows PC, 2026-11-25 to
2026-11-29. It worked from `docs/audit/LOCAL-SESSION-PROBLEM-FIX-BRIEF.md`,
then on the owner's further requests. Full item-by-item detail:
`docs/audit/2026-11-28-problem-fix-results.md`. The current design is in
`docs/claude/platform.md` (Report a problem / Problem fixes sections).

**Headline:** Report a problem → Claude Code now **ships bug fixes live by
itself**. New features and improvements **wait for the owner's yes** (email
buttons or a YES / YES LIVE reply). This is live since Deploy to Cloudflare
#416 (2026-11-29).

## How it works now

- **A bug** starts a cloud session at once. The session must prove the fix in
  its own sandbox: typecheck, the area's tests, then build, `wrangler dev`
  and Playwright at 390 and 1280. It commits with a `Fix-Id: fx_…` trailer,
  pushes to staging, runs **Promote testing to live** and reports `fixed`.
- **It stops at `ready`** (the owner gets Push it live and the reason) when
  any of these holds:
  - it could not prove the fix;
  - `origin/main..origin/staging` has a commit with no `Fix-Id:` that touches
    more than `docs/`;
  - INCUBATOR says no;
  - the change touches money, sign-in, secrets or `worker/migrations`.
- **A new feature or an improvement** never starts by itself (`FEATURE_WAITS`).
- **Server checks:** a fixing run must give a `commit` with both `ready` and
  `fixed`. A promoting run does not need one.
- **Caps:** 3 started-by-itself reports per customer workspace a day, 20 in
  all (migration 0110 `auto_started`).
- **What the customer gets:**
  - Email, an in-app notice and a ticket note at each step; when it is fixed
    they are told to refresh and check.
  - The app checks every 30 s while a report is open. On a change it plays a
    chime (Web Audio), flashes the tab title with a red-dot favicon, pulses
    the button and shows a pop-up.
  - The help widget's menu shows "YOUR REPORT · T-…" with its status.
- **What the owner gets:** "Fixing, goes live by itself" when a bug starts,
  and "Fixed and live" afterwards. A stop on testing sends "Ready to test",
  which begins with "It did not go live by itself: …".
- **Settings** (Problem fixes): "Start each bug report by itself" and "Put bug
  fixes live by themselves" (both default on); twice-a-day list hours; "look
  into the waiting reports".

## Part A: setup (done)

- **Scheduled task:** "Protected Central — Report a problem fixes",
  `trig_012NwqupcppFwcsJbo42y4Y8`, on `azeem-654/calude`. It uses the cloud
  environment "Protected Central fixes": Limited network, with
  app.protectedcentral.com and testing.protectedcentral.com allowed. No
  connectors. The instructions are the current `savedPrompt()`.
- **Token:** the first token was exposed in a screenshot. The owner generated
  a new one at 18:50 UTC on 2026-11-28 and saved it on **testing and live**.
  No token was ever written in a file, commit or chat.
- **Both sites:** list hours 4 and 12 UTC, "look into" ticked, both
  auto boxes on.
- **The sessions run entirely in Anthropic's cloud.** The run logs show a
  Linux sandbox, not the PC's bridge environment. Nothing depends on the PC.

## Part B: results

| # | Item | Result |
|---|---|---|
| 1 | Regression suites | Passed. The app typecheck fails only on Windows: `Changelog.tsx` and `changelog.ts` clash on a case-insensitive disk. |
| 2 | `test:forms` covers the new forms | Passed (`7ec5d8e`) |
| 3 | Button and sheet on screens | Screenshot freeze found and fixed (`bfe948c`). Light and dark at 390 and 1280: 32/32. Real phones not tried. |
| 4 | Voice note | Passed with Chrome's fake microphone (record, Remove, stop at 2:00, voice-only report accepted). A real microphone not tried. |
| 5 | A harmless hand-off | Passed. Fault fixed: `ready` with no change (`360b0e5`). |
| 6 | A real small fix on testing | Passed, about 8 minutes end to end |
| 7 | A refused token | Passed against the real API with a made-up token on a local copy |
| 8 | Email reply | Fault fixed: an HTML-only reply from the app's own inbox was ignored (`fc0f7f4`, `replyText`). **Re-test YES on live** now that it is live. |
| 9 | Twice-a-day list | Passed. The read-only session diagnosed a real report and changed no code. |
| 10 | Put it live | Passed. Push it live worked on 2026-11-28 (the fix was already on main). On 2026-11-29 a real bug went live by itself, the session running Promote itself (below). |

## Commits pushed to staging (in order)

| Commit | What |
|---|---|
| `93c1557` | List the Claude Code trigger files as exempt AI callers. This unblocked `test:ai-keys` in Deploy to testing. |
| `7ec5d8e` | `test:forms` covers the Problem fixes connection form and the report sheet |
| `466676c` | Testing first, Push it live, bug/improvement/feature kinds |
| `764b7cd` | The report sheet promises an update in about half an hour, for every kind |
| `2217ccf` | Auto-start, with caps and a switch (migration 0110) |
| `360b0e5` | `ready` needs a commit; with nothing to change, report `failed` |
| `bfe948c` | The screenshot copies only what is on screen, at 1× |
| `fc0f7f4` | HTML-only email replies are read (`replyText`); a quoted "put it live" is never read as YES LIVE |
| `f5536de` | Bugs go live by themselves and features wait for the owner; the customer's chime, tab flash, pulse, pop-up and widget card |

Docs only: `2828fc4`, `f44476b`, `e352b28`, `097ec48`, `4df928f` (the
results file and OWNER-CHECKLIST row 71).

## What is live now

- **Another cloud session** (branch `claude/gohighlevel-app-testing-5sNjJ`)
  merged staging into `main` as `a4bca01` at 18:22 UTC on 2026-11-28. That
  was Deploy #415.
- **This session ran Promote testing to live #71** from `main` on the owner's
  instruction, which became **Deploy #416**. It also released that other
  session's **incoming webhooks and Google Sheets** work (`a56df9f`); the
  owner said "push it to live".
- **The fix session for T-0006 promoted** `f5547b7` itself on 2026-11-29 (main at `f5547b7`).

## The automatic live path, tried on live (2026-11-29)

**Passed end to end, with no person involved: about 16½ minutes.** The owner's
account reported a real, harmless bug on app.protectedcentral.com. The Platform
services "Claude Code" entry still said fixing starts "when you say yes". It
became **T-0006** (`fx_8609eff20430d1a77e8c`), session
`cse_01FwbLg85ZbUUxbjEPX8eJQK`:

| Time (UTC) | What happened |
|---|---|
| 05:30:07 | Report sent from the button; it started by itself with ship LIVE (3 s to the session) |
| 05:30 | The session checked `origin/main..origin/staging` (only the docs commit `4df928f`) and INCUBATOR |
| 05:32 | It reworded `worker/src/routes/platform.ts` so the line follows the saved start/live choices; typecheck and Worker tsc passed |
| 05:35 | It built, ran `wrangler dev` and drove Settings → Platform services with Playwright at 390 and 1280: no overflow, no page errors |
| 05:36 | It committed `f5547b7` with `Fix-Id: fx_8609eff20430d1a77e8c` and pushed to staging |
| 05:41 | Deploy to testing #302 passed |
| 05:41 | The session ran **Promote testing to live** itself (GitHub tool, ref `main`, confirm PROMOTE); `main` was at `f5547b7` by 05:42 |
| 05:46:43 | Deploy to Cloudflare passed; it reported `fixed` with the commit; the customer was told at 05:46:45 |

The live page now reads: "Report a problem → bug reports are fixed and go live
by themselves; new features and improvements wait for your yes. The customer
hears how it is going at each step, by email and in the app."

**This proves a session can run Promote testing to live itself**, which was
unproved until now.

**Seen on the way:** the report sheet's automatic screenshot gave up again on
the long Settings page in the automated Chrome tab, so the report was sent
without a picture.

## Findings and open items

- **Not tried yet:** real phones (Android, iPhone) and a real microphone.
- **The screenshot** has not been tried in a tab that is actually on screen.
  In the automated Chrome tab it still gives up on long pages, though it no
  longer freezes the page.
- **Email reply:** re-test a YES on live from the app's inbox now that
  `fc0f7f4` is live.
- **Testing:** the "TEST — nothing is broken" report is stuck at `ready`.
  Never press Push it live on it.
- **The repository's default branch** is `claude/gohighlevel-app-testing-5sNjJ`,
  not `main`. The Run workflow form defaults to it.
- **Windows:**
  - Touching the local D1 file (even reading it) while `wrangler dev` runs
    crashes workerd.
  - The email section of `test:problemfix` (an outbound call from the email
    handler) needs a cloud run.
- **`test:problemfix` is not in CI** (staging.yml), nor is
  `test:supportwidget`.
- **Problem fixes lists every report with its full write-up.** The diagnosing
  session suggested paging it.
