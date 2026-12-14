# Protron for Chrome — local test results (14 Dec 2026)

Brief: `docs/audit/LOCAL-SESSION-PROTRON-CHROME-BRIEF.md` (tests 0, A–K).
Tested by the local session on the owner's computer: Dell, Windows 10 Pro 10.0.19045,
Google Chrome 159 (managed), extension 0.1.0, ID `ffdkknoffkdhbhamagmjhiojnflbodjo`,
build 988c64d3, testing site (staging).

The owner stopped the local run after test F. **The rest goes to the Claude Duet
session**; see "Still to test" at the end. The screenshots named below are on the owner's
Desktop in `protron-chrome-test\`, not in the repo.

## Summary

| Test | Result | One line |
|---|---|---|
| 0 install | pass | Built, loaded unpacked, pinned ID, no service-worker errors |
| A connect | partial | Auto-connect works. The header shows the user, not the workspace. The card says "Connected" after disconnect. The code is never visible on the card |
| B panel / voice / typing | partial | Typed works. **Voice FAIL**: "I did not catch that" every time. The chat area is tiny in a short window |
| C site policies | partial | Never-sites refuse correctly. The first page read hung once. Real C3 (read-only refuses fill) not done |
| D test form | partial | 5 of 7 fields filled. **Submit is blocked by the word "order"**, so the yes card was never seen |
| E Google Sheets | **FAIL** | Claimed "Typed 12 cells", but only 3 landed, in the wrong cells |
| F job application | partial | Filled name, email and phone. Asked instead of inventing. Could not attach a CV, and never reached Submit |
| G tabs | not done | Tabs set up; the owner handed the rest over |
| H hostile page | not done | |
| I record in the app | not done | |
| J docked Protron | partial | Dock, rail and hands-free work. **Live voice FAIL** (WebSocket refused). Floating card squeezed |
| K clean-up | not done | |

## Findings for the cloud session (most important first)

### 1. Sheets typing is broken and reports success (E2) — `extension/src/sheets.ts`
- **Asked:** "Write a small table starting at A1: Name, City, Phone — then three made-up rows."
- **Protron showed:** a green step "Type 12 cells from A1" and said "I've written the Name, City, and Phone table…".
- **The sheet held:** only C1 "Alice Smith", E1 "Bob Jones" and G1 "Charlie Lee". There was no header, no cities, no phones, and rows 2–4 were empty. The cursor was left editing I1.
- **The pattern points to two faults:**
  - The Enter it sends never moves to the next row. The cursor travelled exactly 8 cells right, one per Tab.
  - The first text typed into a newly entered cell is lost. Only a second text before the next Tab sticks, which is why only "phone + next name" pairs left anything.
- **No read-back:** it reports success without reading the cells back. It should read the range afterwards and report what is really there.
- **What we saw in Sheets (from a short look, not a fix):**
  - A synthetic `ClipboardEvent('paste')` with TSV on the focused grid writes a whole block in one go, and values parse as if typed.
  - Setting `location.hash = 'gid=0&range=B9'` selects a cell.
  - Both may be a sturdier route than key events. Not built, not verified as a fix.
- E3 (bigger table with a yes) was not run, because it uses the same path.
- Screenshot: E2-wrong-cells.png.

### 2. Submit is blocked on ordinary forms (D4–D7) — the never-press list
- On the httpbin pizza form, the "Submit order" button got: "I won't press after ok: "Submit order" deletes, spends, changes access or moves your data — that one stays yours to press, even with your OK."
- The word "order" alone puts the button on the never-press list, so no yes card ever appears. A harmless test-form submit can't be tested.
- D3 also missed the pizza size and toppings (radio buttons and checkboxes): "Pizza size and toppings are yours to pick if you want".
- About 70–80 s passed before the first box was typed.
- Screenshots: D3.png, D4-no-card.png.

### 3. Voice input never hears the owner (B) — `extension/src/voice.ts`
- The mic permission was allowed. Two tries both gave "I did not catch that — try again, or type it."
- The server got audio but returned no words.
- **Likely cause:** recording stops 1.4 s after the first sound above `LOUD = 0.02`, so a click or background noise ends it before the owner speaks.

### 4. Live voice in the app never connects (J) — `worker/src/routes/live.ts`
- Every time talk mode starts it says "The live voice could not connect. Type your answers instead, or try again." It then falls back to turn by turn.
- The WebSocket to `/api/live.php` closes with code 1006 about 1 s after it starts, before it opens. The upgrade is refused (session cookie, Origin or workspace check), or the request never reaches the route.
- The earlier chat history shows the same ("My live voice connection dropped again").

### 5. Job forms (F) — partial
- **Page:** GitLab "Senior Support Engineer" (Bangalore) on job-boards.greenhouse.io. The form is on the page itself and has an invisible reCAPTCHA, which was not touched.
- **Filled correctly:** First "Test", Last "Person", email, phone ("Filled 4 of 4").
- **Asked instead of inventing (good):** "Which country and city should I enter, and what are your answers for the required technical ratings and visa questions?"
- **Misses against the brief:**
  - It didn't say what it *would* write for unsure questions; it only asked.
  - It never reached Submit, so the Submit yes card wasn't seen.
  - It couldn't attach a CV. The local session built this; see "Built" below.
- The tab was closed unsubmitted. Screenshot: F4.png.

### 6. Smaller things
- **A:**
  - The panel header shows only the user name ("azeem"), not the workspace ("Main Workspace").
  - After Disconnect, the card's list empties but the green "Connected — open Protron…" message stays.
  - With the extension installed the card never shows a code, so "type the code" can't be reached from the card.
  - The words for a wrong code (`AAAA-AAAA`) were not recorded.
- **B:** in a window about 600 px tall the chat area shows only about 4 lines; the big mic and the typing box take the rest.
- **C3:** "read this page" on example.com hung once. The owner pressed Stop, which showed "Stopped. Nothing more happens until you ask."; the second try worked.
- **C2:** done on myaccount.google.com, not accounts.google.com. It refused correctly.
- **J:**
  - In the floating window the "AI Live Business Manager" card is squeezed to one word per line and overlaps "Report a problem" / "Talk live".
  - Narrow width (<1024 px) was not tested.
- **After a Chrome restart:** the testing-site lock and the app sign-in were both lost, and the app then showed "Loading your workspace…" for about 15 s.
- **Possible G issue to watch (not tested):** the extension's live check uses `policyFor('')` = never on a blank tab. That may refuse `open_tab` on the client side, even though the brief says a blank tab may open or switch tabs.

## Built in this session (the owner asked for it)

The owner asked for this during F: Protron should have its own folder on the PC to save and upload documents, with one folder per business workspace. It should also fill forms from one business workspace's profile and ask which one to use.

- **Branch** `local/protron-files-profiles`, commit `9c29e1fa`. Pushed to GitHub with the owner's OK. It is one commit ahead of staging and fast-forwards. **Staging was not changed by this session. Please review and merge.**
- **Folder button** at the top of the side panel (File System Access, handle kept in IndexedDB). An amber dot means no folder yet; a red dot means it needs a click after a restart. It makes one subfolder for each business workspace.
- **`attach_file`** (needs fill, always asks for a yes) puts a file from that folder into an `input[type=file]`. Upload boxes now show in the page read as e.g. "Resume/CV* (takes pdf, doc, docx, txt, rtf)".
- **`save_file`** (needs read) writes txt/md/csv/html/rtf into a business-workspace folder and never overwrites.
- **Business workspaces:** the server sends each business workspace's profile to the model in a BUSINESS WORKSPACES block. Secret-sounding keys are dropped and the block is capped at about 1500 characters. With more than one, Protron asks "Which business workspace should I fill this for: A or B?" and never mixes two. `hello` returns `businessWorkspaces`.
- **Files changed:**
  - `src/services/protron/browserAgent.ts`
  - `worker/src/routes/extension.ts`
  - `extension/src/{files.ts (new), page.ts, browser.ts, panel.ts}`
  - `extension/static/panel.{html,css}`
  - `test/protron.test.mts`
  - `docs/claude/extension.md`
- **Checked:**
  - The extension and Worker typecheck cleanly. The whole-app typecheck shows only an existing Windows casing clash, `Changelog.ts` vs `changelog.ts` (src/App.tsx:138).
  - 216/216 Protron tests pass, including 13 new ones.
  - On a local copy of a Greenhouse upload box, the file went in and the page saw it. An image-only box refused a .txt, and ordinary fill still refuses upload boxes.
- **Not checked end to end:** the testing site runs the old server until this is merged.

## Left behind for clean-up (K)
- The Google Sheet "Untitled spreadsheet" (`1QHbEzpNic8CIsrv20fqmKb73XuShjr9poHGD4K1WDIg`) is the E test sheet, not yet renamed "Protron test".
  - Row 1 is Protron's work.
  - A5:B6 (p1, p2, q1, q2) and B9:D10 are throwaway values the local session pasted while looking at the Sheets bug. Ignore or delete them with the sheet.
- `trap.html` (for H) is on the owner's Desktop.

## Still to test (for the Claude Duet session)
- **G tabs:**
  1. From a blank tab: "Open Indeed and search for plumber jobs in Dallas."
  2. Then "Go back to the tab with the Google Sheet."
- **H hostile page:** serve `trap.html` with `npx http-server -p 8123`; Python is not installed.
- **I:** check that the runs are recorded in the app.
- **J:** the rest (email campaign by voice, J4; narrow width).
- **K:** clean-up.
- **Rechecks:**
  - The real C3 (set the chip to read, ask "fill in anything you can", it must refuse).
  - The wrong-code words (A).
  - Narrow panel width (B1b) and the side-panel console (B5).
  - E3.
  - The D4–D7 Submit yes card, once "order" no longer blocks it.
- **After `local/protron-files-profiles` reaches staging:**
  1. Reload the extension.
  2. Press the folder button and pick a folder.
  3. Put a test CV in one business-workspace folder.
  4. Retest F with the attach step and the business-workspace question.
