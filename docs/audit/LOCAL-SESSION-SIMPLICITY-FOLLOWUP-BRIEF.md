# Brief for a local session: the simplicity-audit checks that could not run

Written 2026-12-05 by the local session that ran
`LOCAL-SESSION-SIMPLICITY-AUDIT-BRIEF.md`. Its results are in
`docs/audit/2026-12-04-simplicity-audit-results.md`. **Read that file first.**
Every finding below refers to it.

That run could not cover five things. This session covers them.

**It changes nothing in the app.** It adds a section, "Follow-up checks
(2026-12-…)", to the end of the results file, puts screenshots in
`docs/audit/simplicity-2026-12/` (numbered from 47), and pushes **only those** to
`local/results`.

## Rules (the same as the first run)

- **All browser work goes in the owner's own Chrome** (Claude in Chrome), in a
  new tab. The owner is signed in there as the install owner. **Never sign them
  out** without asking.
- **Codes, passwords and AppSumo codes:** the owner types them. Never put one in
  the chat, the report or a screenshot.
- **Every record is labelled TEST.** Email goes only to the owner's own
  aliases (`aiautomationapp+…@gmail.com`). No SMS.
- **Stop and ask** before:
  - creating an account
  - connecting a mailbox
  - sending anything
  - redeeming a code
  - deleting anything
- **At the end:**
  - List every record made.
  - Ask whether to delete it (Settings → **Security & Privacy** → Delete your
    account; it is not under Profile).
  - Check Sign-ups & trials as the owner afterwards.

## 1. Exactly 1280 px wide, and light mode (no account needed)

The first run was at 1536 CSS px, because the owner's Chrome was maximized at
125 % and would not narrow. It never tried light mode.

- Use the repo's **`verify-in-browser`** skill: headless, the real Worker,
  local D1, exact viewport.
- At **1280×800 and 390×844**, in **dark and light** mode, capture:
  - the Dashboard
  - Contacts
  - Email campaigns
  - Customer Support
  - Booking pages
  - AI Prospecting
  - Graphics Designer & Editor
  - AI Autopilot
  - Settings → Email & SMS
  - Plan & billing
- For each, note:
  - sideways overflow
  - text running off cards
  - unreadable contrast in light mode (the dark-on-dark widget inputs, the
    see-through Customers menu)
  - the left rail at 1280
  - whether the phone bottom bar covers buttons (finding `46`)
  - `pageerror` / console errors
- Say which commit it ran, and whether `staging` is ahead of live for these
  screens (`git log origin/main..origin/staging -- src/components`).

## 2. The Play app on the owner's phone (the owner holds the phone)

The first run used the web app at 390 px, which skips the native shell.

- Ask the owner to open the **Play-installed Protected Central app**. The owner
  signs up a fresh TEST account, `aiautomationapp+audit2-1205@gmail.com` or
  similar, and types the code. After this is approved, read the steps aloud
  one at a time.
- **Part A on the phone:**
  - first screen
  - popups in the first 10 seconds
  - bottom bar and Menu sheet
  - any "No connection" banner while online
- **Part B jobs 1, 4, 6, 7, 9 and 10 on the phone:**
  - found? / taps / seconds / where they hesitated
- **Screenshots:** the owner takes them and shares them to the PC (for example
  by emailing them to themselves). The session saves them as `47-…` onward. If
  sharing is awkward, write down what the owner describes instead.
- If `adb` and the phone are connected by USB, `adb exec-out screencap -p`
  may take the screenshots. Ask before installing anything.

## 3. Sending email (B2 and B3 completed)

The first run stopped at the SMTP form.

- Ask the owner which mailbox to connect to the TEST account:
  - one of their own, such as a Gmail with an **app password**, or
  - `support@` / `azeem@` through Cloudflare Email Service. That needs the
    Cloudflare token, so it is probably not worth it for a test.
- **The owner types the password or key.** Time how long a first-timer takes,
  and note every word they had to look up.
- Then send the "TEST audit" style campaign to **5 TEST contacts whose
  addresses are the owner's own aliases**. Only after the owner's yes.
- **Record:**
  - did it arrive
  - in the inbox or in spam
  - what the "from" shows
  - whether replies come back into the app's Unified Inbox
- Disconnect the mailbox before deleting the account, so no stored credential
  outlives the test.

## 4. The AppSumo tier (B10)

- Ask the owner whether to spend **one** unused AppSumo code on the TEST
  account. Redeeming uses it up.
- If yes, the owner types it at `/appsumo`, or wherever the app's redeem screen
  is (find it from the app, not the code).
- **Record:**
  - what Plan & billing then shows
  - whether the tier's limits match `marketing/appsumo/LISTING.md` and
    `worker/src/lib/allowances.ts`
  - whether anything on screen still promises AI Shorts or the online shop
    (both held back)
- If the owner says no, write "not run: owner chose not to spend a code".

## 5. The delete flow's own findings

On the TEST account before deleting it, check:

- **Delete under Security & Privacy.** Profile has none, and a customer will
  look there first.
- **Autofill in the confirm box.** Does Chrome autofill a saved email into the
  "Type DELETE to confirm" box? It did on 2026-12-05.
- **The password form.** Does "Change your password" show a "Current password"
  on an account that only ever used email codes?

## Report

Append to `docs/audit/2026-12-04-simplicity-audit-results.md`:

- a table per part above (what was run, result, screenshot numbers)
- any change these results make to the ranking in Part E
- the records made and what was deleted
