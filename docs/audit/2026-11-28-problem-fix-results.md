# Report a problem → fixes by Claude Code: local session results

Local Claude Code session on the owner's Windows PC, 2026-11-25 to 2026-11-28,
working from `docs/audit/LOCAL-SESSION-PROBLEM-FIX-BRIEF.md`. Nothing was
promoted to live, and "put it live" was not chosen on any report.

## Part A: setup

| Step | Result |
|---|---|
| 0 · staging pulled, deploy green, Problem fixes says "not connected" | **Passed.** Deploy to testing failed twice (#282, #283) at `test:ai-keys`, because the Claude Code trigger files were not listed as AI callers. Fixed in `93c1557`; #284 was green. |
| 1 · scheduled task | **Done.** "Protected Central — Report a problem fixes" on `azeem-654/calude`, with the Problem fixes prompt and an API trigger. The form has no setting that limits pushes to `claude/…` branches, and none for GitHub Actions: Behavior only offers "Auto-fix pull requests" (left off). Whether a session can run **Promote testing to live** is unproved until the first Push it live. |
| 2 · cloud environment | **Done.** A new environment, "Protected Central fixes": Limited network, `app.protectedcentral.com` and `testing.protectedcentral.com` allowed, package managers allowed, no setup script. The owner's three "Default" environments were left unchanged. The connectors (Claude Docs, ClickUp, visualize) were removed from the task, because text in a customer report should not reach ClickUp. |
| 3 · API trigger and token on testing | **Done (2026-11-28).** The first token was exposed (a screenshot of mine captured it), so the owner generated a new one and pasted it on testing. I filled in the trigger address and digest hours (4, 12 UTC = 9 am and 5 pm Pakistan time); "look into" is unticked and "start by itself" is ticked. Page: "Saved. It is proved the first time a report starts." I also updated the task's instructions to the current prompt through the routines API. |
| 4 | Items 5, 6 and 7 passed (below). |
| 5 · promote, then connect live | **Live has the work; connection pending.** The owner said "push it live" (2026-11-28). INCUBATOR check: the 10 commits waiting were all Problem-fix work, and none touched `REHEARSING`. Before I pressed Push it live, another cloud session (branch `claude/gohighlevel-app-testing-5sNjJ`) had merged staging and put it on `main` (`a4bca01`, 18:22 UTC). Deploy to Cloudflare #415 passed at about 18:30. The new intro line shows on app.protectedcentral.com. Live's Problem fixes says "Not connected": I pre-filled the trigger address and hours there. **Connected on both sites (2026-11-28, about 19:00 UTC):** the owner generated a new token (18:50 UTC; it replaces the old one) and pasted it on live and on testing. Both pages say "Saved. It is proved the first time a report starts". Both have digest hours 4, 12 and "start by itself" on. The owner ticked "look into the waiting reports" on both (read-only, uses plan usage). The new token is proved by the next report on each site. |
| 6 | Row 71 updated. |

## Part B: tests

| # | Item | Result |
|---|---|---|
| 1 | Regression suites | **Passed except typecheck (Windows only).** Worker tsc passed. `test:gate` 23/23, `test:problemfix` 51/51 (before the 2026-11-28 change; re-run after it, see below), `test:security` 331/331, `test:supportwidget` 75/75, `test:chatlive` 74/74. `npm run typecheck` fails only on Windows: `src/components/Site/Changelog.tsx` and `changelog.ts` clash on a case-insensitive disk. CI on Linux passes it. |
| 2 | `test:forms` covers the new forms | **Passed.** Sections 2f (Problem fixes connection: `fix.url`, `fix.token`, `fix.hours`) and 2g (the report sheet: `report.kind`, `report.description`, `report.voice`, `report.pictures`) were added. Run locally: 18/18, covering 2f, 2g and the guard self-check. The mailbox rounds were skipped, because local workerd drops outbound provider/SMTP calls on Windows; CI runs the whole file. Commit `7ec5d8e`. |
| 3 | Button and sheet on real screens | **Fault found and fixed. Real phones not attempted.** On testing (Chrome desktop) the automatic screenshot froze the tab for about 20 s and gave up. Reproduced locally: the capture blocked the page for 3–8 s (single freezes up to 3.8 s), worst on the dashboard. **Fix (`bfe948c`):** elements wholly off screen are no longer copied, and the picture is drawn at 1× instead of the device's 2×. That halved the time on the dashboard in a side-by-side test. Locally, light and dark at 390 and 1280: 32/32. The button is on screen with nothing on top of it, the screenshot is taken, the sheet fits, no sideways scroll, no page errors. On testing after the fix the page no longer freezes (one 71 ms task in 33 s). But the screenshot did not finish in my automated Chrome tab: its timers ran about twice as slow as normal, so the owner should try it once with the tab on screen. **Not attempted:** a real Android phone and iPhone (they need the owner's phones). |
| 4 | Voice note with a real microphone | **Passed with Chrome's fake microphone (locally, 390 wide). A real microphone is not attempted.** Recording starts with a running clock; Stop gives a playable note; without an AI key here it says the note will be sent and asks for a line; Remove takes it away; at 2:00 it stops by itself; a report with only a voice note is accepted, and Problem fixes shows it with the voice note. A real microphone on Chrome, Android, iPhone Safari and the phone app needs the owner. |
| 5 | A real, harmless hand-off | **Passed, with one fault found and fixed.** Sent at 17:29:16 UTC from the owner's account on testing: "TEST — nothing is broken; this checks the fixing pipeline." No screenshot (see item 3) and no voice note (no microphone here). It started by itself (`autoStarted`), the session began 3 s later, fetched the report from testing (no "Host not allowed", no 401), made no commit and reported back at 17:30:17. **Fault:** with nothing to fix it reported `ready`, so the owner got "Ready to test" with Push it live, and the customer's button said "Being tested". Fixed: `ready` now needs a `commit`, and the payload says to report `failed` when nothing changed. The owner's emails (azeem@ and Gmail) still need the owner to confirm. |
| 6 | A real small fix on testing | **Passed.** A genuine wording fault, reported at 17:48:37 UTC from the button on Problem fixes: the intro line still said "Say yes and…" (out of date since reports start by themselves) and "The customer is kept told". It started by itself. The session reworded only that sentence, ran both typechecks, and pushed `8c97dad` to staging at 17:50. Deploy #290 passed and the new line shows on testing. At about 17:56 it reported `ready` with the write-up, test steps and commit, so the report reads "On testing — test it" and the owner gets "Ready to test". About 8 minutes in all. It ended its turn while waiting for the deploy, then came back to report on its own. **Not done:** Push it live and "It's live — tell the customer" (they need the owner's go-ahead). **Seen, not fixed:** the Platform services line for Claude Code (`worker/src/routes/platform.ts`) still says "when you say yes". |
| 7 | A refused token | **Passed, without touching the saved token.** On a local copy, a made-up token was saved against the real trigger address and a report was sent. It tried to start by itself, Anthropic's real API refused the token, and the report was kept as could-not-start. The customer was not told anybody was working on it. |
| 8 | The email reply | **Fault found and fixed; the fix is on testing, not yet live.** support@ does receive mail in the app on live (Platform services: "Receiving here", 11 messages). On live I sent two test reports with auto-start off, and the ask emails reached azeem@ about 3 min later (`[Fix E06B-8206]`, `[Fix D4BB-8BF2]`). Replying **YES TESTING** from azeem@ in the app's Unified Inbox reached support@ but **did nothing**: the app sends HTML only, and the reply reader read only the plain-text part. **Fix (`fc0f7f4`):** HTML replies are turned into lines, and the quoted email (which says "put it live") is dropped first. Local check with HTML-only replies, 6/6: a stranger's YES and a reply without YES/NO do nothing; your YES means the testing site; NO leaves it for a person; "yes live" means live. The live test reports were closed and auto-start switched back on. **Left:** repeat it on live after the next promotion. A reply from Gmail (which has a plain-text part) should already work, but it was not tried. |
| 9 | Twice a day | **Passed.** On testing: auto-start off, digest hour 20 UTC, and one genuine report (the screenshot freeze) left unanswered. At 20:00:20 a read-only session started. It changed no code, found the cause (the capture copies the whole page) and suggested the same fix I had already pushed, plus paging the Problem fixes list. Its finding is on the report. The owner's list email was not checked: testing mails the testing owner address and the Gmail copy. Settings restored: auto-start on, hours 4 and 12, "look into" ticked, as the owner set them. |
| 10 | "Put it live" | **Push it live passed, with a caveat. "Fix it and put it live" is held for the owner.** On the owner's go-ahead I pressed Push it live on the item 6 fix (18:40 UTC). A promote session started, read INCUBATOR, found the fix already on `main` and in the green live deploy, reported `fixed` in 24 s and changed no code. Because `main` already had the fix, whether a session can run Promote testing to live is still unproved. **"Fix it and put it live" was not run:** staging now also holds another session's unreleased "Incoming webhooks and a Google Sheets script" (`a56df9f`), and putting any fix live would release that too. I am waiting for the owner to say yes to that. |

## Changed on the owner's request (2026-11-28)

The owner described the flow they want. It is built on staging:
- **Kinds:** a bug, an improvement or a new feature. All three are told the same time: about half an hour, an hour or two at most (`FIX_ETA`). The owner changed this later the same day; the first version said 30 minutes, a few hours and 1–2 days.
- **The sheet's promise:** a green line on the report sheet says the team starts right away and is always live, and that this is not a wait of days or months. It promises an update in about half an hour, an hour or two at most. Checked at 390 and 1280 wide for all three kinds: 14/14, no overflow, no page errors.
- **Testing first:** the email leads with "Fix it and put it on the testing site".
- **Ready to test:** when a fix is on testing, the owner gets an email with what changed, what the customer will see, step-by-step test steps and a **Push it live** button. That button starts a promoting session.
- **The customer is told at each step:** by email, in the app and on their ticket.
- **One task for both sites:** the saved prompt no longer names a site.
- **Starts by itself (owner's choice, later the same day):** once Claude Code is connected, each report starts on the testing site without waiting for a yes, and the owner is emailed "Started on the testing site". It is capped at 3 a day per customer workspace and 20 a day in all; past that, switched off, or refused, the report waits for the owner's yes as before. A checkbox on Problem fixes turns it off. Live still needs the owner's Push it live (migration 0110).

- **Bugs live by themselves, features by the owner's yes (2026-11-29, `f5536de`, live with deploy #416):** a bug is fixed, proved in the session's cloud sandbox and put live with no owner in between. It stops on testing, with the reason emailed, when it cannot be proved, other unreleased work is on staging, or money, sign-in or the schema is touched. Features and improvements always wait for the owner's yes. Customers hear a chime, the tab flashes with a red dot, the button pulses with a pop-up, and the help menu shows "YOUR REPORT · T-…". Checked: `test:problemfix` 107/107 locally (the email-reply checks separately, 6/6), `test:supportwidget` 75/75, the customer side 30/30, the owner screen 11/11. The promotion also released the other session's incoming webhooks and Google Sheets work (`a56df9f`), on the owner's "push it to live".

Details are in `docs/claude/platform.md`; tests are `test:problemfix` and `test:security`.

Checked locally after the change:
- `test:problemfix` 83/83 (it was 51; the new checks cover the testing-first path, Push it live and ticket updates).
- Worker tsc passed; the app typecheck shows only the Windows Changelog clash.
- `test:ai-keys` 54/54 and `test:gate` 23/23.
- A browser run of the new screens: 37/37 at 390 and 1280 wide.
  - The button reads "Report a bug or request a feature" ("Bug or feature" on a phone).
  - The sheet's three types change its question and button.
  - Problem fixes lists both sites. Nothing overflows.
- `test:security` (with `promote` added to its owner-only checks) was not re-run on this machine; CI runs it.

After the first real hand-off (the `ready`-needs-a-commit fix): `test:problemfix` 93/93; Worker tsc passed.

Checked after the second round (2026-11-28 evening): Worker tsc passed; the app typecheck shows only the Windows Changelog clash; testing deploys #297 and #298 were started by `bfe948c` and `fc0f7f4`.

## Findings for the cloud session

- **The prompt named only testing.** One scheduled task could not serve reports filed on the live site. Fixed on 2026-11-28 (`savedPrompt()` names no site).
- **First cookie only.** `cookieToken()` reads only the first `pc_session` cookie, so a stale duplicate cookie makes sign-in loop. The owner hit this on testing; a restart cleared it.
- **Token format.** The token format check (`sk-ant-`) matches the real token prefix (`sk-ant-oat01-…`).
- **The "TEST — nothing is broken" report (item 5) stays "ready" on testing.** It predates the commit check and cannot be declined. Never press Push it live on it.
- **Problem fixes lists every report with its full write-up.** The diagnosing session suggested showing the latest 20 with "Show older". The screenshot no longer depends on the page's length, so this is optional.
- **Windows: touching the local D1 file while `wrangler dev` runs crashes the Worker** (ECONNRESET on the next request). Reads count too. This is why `test:problemfix` is flaky here; run it in a cloud session.
- **Windows portability:**
  - The Changelog name clash.
  - Playwright is hard-coded at `/opt/node22/...`.
  - `spawn('npx')` needs `shell: true`.
  - `URL.pathname` gives broken paths (fixed in `test/aiTools.test.mts`).
  - Git Bash rewrites `VITE_BASE=/`; build from PowerShell.
  - Local workerd crashes on outbound calls.
