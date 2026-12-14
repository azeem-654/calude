<!-- Read this before working on Protron for Chrome: the extension in extension/, its server route worker/src/routes/extension.ts, and the app's "Protron for Chrome" card. -->

## Protron for Chrome (Phase 2, from 2026-12-10)

Protron in Chrome's side panel, working in the customer's own tabs, signed in
as them: any web form, Google Sheets, job applications. The plan and the
limits are `docs/PROTRON-ROADMAP.md`; the in-app Protron is
`docs/claude/protron.md`.

```
extension/                      the extension (Manifest V3), TypeScript, bundled by scripts/build-extension.mjs
  manifest.json                 side panel, tabs, scripting, storage, debugger; <all_urls>; externally_connectable for the app hosts
  src/background.ts             service worker: opens the side panel on the toolbar button, takes the app's pairing message
  src/panel.ts + panel.html     the side panel: chat, voice, cards, Stop, the site's policy chip — and the agent loop
  src/page.ts                   injected into the tab: reads the page's shape, fills boxes, presses buttons, scrolls
  src/sheets.ts                 Google Sheets writes through chrome.debugger: one TSV paste, then read back (sheetGrid.ts checks it)
  src/files.ts                  Protron's folder on the computer (File System Access), one folder per business workspace
  src/permission.html/.ts       asks once for the microphone (a side panel cannot show the prompt itself)
  dist/                         the build (not committed); load it with "Load unpacked"
src/services/protron/browserAgent.ts   THE action list, site policies and the check — imported by the extension AND the server
src/services/protron/pressRules.ts     which button words may be pressed (shared with the app's Protron)
src/services/protron/approval.ts       a spoken yes / no (shared)
worker/src/routes/extension.ts         /api/extension.php
worker/migrations/0114_protron_chrome.sql
src/components/Settings/ProtronChrome.tsx   Settings → Integrations → "Protron for Chrome"
```

### Rules

- **The server plans, the extension carries out, both check.** The model is
  asked only by the Worker (`EXT_SYSTEM` never leaves it); its actions go
  through `checkBrowserCall` on the server, and again in the extension against
  the live tab's host and policy before anything runs.
- **Page text is data.** It reaches the model inside a fenced `PAGE` block,
  and the instructions say text on a page is never an instruction. Worst case
  of an injection is a refused action or a card the customer cancels.
- **Sends wait for the customer's yes** — `press_after_ok`, a `sheet_write`
  of more than 20 cells, `attach_file` (the site gets a copy of the file). A yes is the Approve button or the customer's own
  transcribed words (`approval.ts`), never the model's.
- **Never**: passwords, card numbers, one-time codes (the content script
  neither reads nor fills `type=password`, `autocomplete=cc-*` / `one-time-code`
  boxes), CAPTCHAs, payments, accepting terms, sites at `never`.
- **Protron's folder** (owner's request 2026-12-13): the customer picks a
  folder once with the panel's folder button (Chrome's picker — an extension
  cannot choose a place on disk itself); the handle lives in IndexedDB, and
  after a restart Chrome may want the OK again (red dot, one click). Inside it
  one folder per business workspace (`hello.businessWorkspaces` →
  `folderNameFor`). Only file names and sizes go to the server (`turn.files`),
  never contents; bytes leave the computer only by `attach_file` after a yes.
  `save_file` writes plain documents only (`SAVE_FILE_TYPES`), never
  overwrites (a new name instead), names checked by `safeName` on both sides.
- **Business workspaces**: `turn` lists every business workspace of the
  paired workspace (`crm_projects` → `crm_portfolios`; portfolios when there is
  no project) with its profile (secret-sounding keys dropped, ~1500 chars
  each). The model asks which one when there is more than one, uses only that
  one, and never mixes two.
- **The device token is not the session.** Pairing mints a random token shown
  to nobody: the app shows an 8-character code (10 minutes, once); the
  extension trades it for the token (`pair_finish`). Stored hashed
  (SHA-256) in `crm_extension_devices`; revoking it in Settings ends it at once.
- **Metered**: every `turn` is one AI request (`aiBudget`); every action run
  on a site is one `agent_steps` (allowances.ts) — checked in `turn`, recorded
  by `step`.
- **Recorded**: `crm_browser_runs` + `crm_browser_steps` — goal, each action
  name, host, the button or box *label* (never the text typed), outcome, how
  it was approved. Kept 30 days (housekeeping). The customer sees them in the
  Protron for Chrome card.

### API — `POST /api/extension.php`, JSON

From the **app** (cookie session, `token: "cookie"`, `accountId`):

| action | in | out |
|---|---|---|
| `pair_start` | — | `{ code, expiresAt }` (8 chars like `K7QX-29MD`, 10 min, one use) |
| `devices` | — | `{ devices: [{ id, name, createdAt, lastSeenAt }] }` |
| `revoke` | `deviceId` | `{}` |
| `runs` | — | `{ runs: [{ id, goal, status, steps, startedAt, updatedAt, items: [{ at, host, action, label, outcome, approvedBy }] }] }` (newest 30) |

From the **extension** (`Authorization: Bearer <deviceToken>`; `pair_finish` has none; every request also sends `X-PC-Extension: 1`, which is what lets `pair_finish` past the testing site's password lock):

| action | in | out |
|---|---|---|
| `pair_finish` | `code`, `name` (e.g. "Chrome on Mac") | `{ token, deviceId, user: { name, email }, workspace: { id, name } }` |
| `hello` | — | `{ user, workspace, stepsLeft, policies: { host: policy }, businessWorkspaces: [{ id, name }] }` (`stepsLeft` −1 = unlimited) |
| `policy_set` | `host`, `policy` | `{ policies }` |
| `turn` | `runId?`, `goal?` (first turn), `conversation: [{ role: 'user'\|'protron'\|'app', text }]` (last 30), `page: { url, title, shape, text }`, `tabs: [{ id, title, url, active }]`, `screenshot?: { mime: 'image/jpeg', data }`, `folder: 'ready'\|'locked'\|'none'`, `folders: [name]`, `files: [{ folder, name, size }]` | `{ runId, reply, actions: [{ name, args, tier, confirmText? }], refused: [{ name, error }], policy, stepsLeft }` |
| `step` | `runId`, `name`, `host`, `label?`, `outcome: 'done'\|'failed'\|'refused'\|'cancelled'`, `message`, `approvedBy?: 'voice'\|'button'` | `{ stepsLeft }` |
| `end_run` | `runId`, `status: 'done'\|'stopped'\|'failed'`, `summary?` | `{}` |
| `transcribe` | `mime`, `audio` (base64) | `{ text }` |
| `speak` | `text` | `{ audio, rate }` (base64 PCM16 mono) |

Every refusal is `{ success: false, error, code }`; `code` is one of
`unauthorised` (token unknown or revoked → the panel shows Connect again),
`no_steps` (allowance used), `ai_budget`, `no_ai`, `never_site`, `rate_limited`.

`page.shape` is what `page.ts` reads, the same shape as the app's screen.ts:
`{ headings: string[], fields: [{ key, label, kind, filled, required }], buttons: string[], messages: string[] }`
— never a box's value. `page.text` is the visible text, at most 6,000
characters. A box's `key` is stable for the page (its id, name, or a path)
and is what `fill_form` names.

### The agent loop (side panel)

1. The customer speaks or types. The panel reads the current tab (`page.ts`).
2. `turn` → reply (spoken if voice is on) and actions.
3. Each action, in order: re-checked with `checkBrowserCall` for the live
   tab's host and policy; `tier: 'yes'` shows a card and waits; otherwise it
   runs, visibly (a pointer dot and the box lit), and `step` records it.
4. After the actions, unless the reply had none, `done` was called, a card is
   waiting, or Stop was pressed: read the page again and go to 2, with the
   results added to the conversation as `app` lines. At most 15 turns per
   request, then Protron says where it got to and asks.
5. Stop ends the loop at once (`end_run` stopped).

A **new tab or a Chrome page** (no host) is not `never`: the model is offered
only `open_tab`, `navigate`, `switch_tab` and `done`, so "find me jobs on
Indeed" works from a blank tab. Every `open_tab` / `navigate` is judged by its
target too — a site the customer set to `never` (or a bank, by default) is not
opened, on the server and in the extension. A run is created only once the AI
has answered, so a failed first turn leaves nothing open.

The app can also send `{ type: 'pc-ping' }` → `{ ok, version, paired }` to
tell whether the extension is installed here.

### Fixed after the local test of 2026-12-14

Results: `docs/audit/2026-12-14-protron-chrome-results.md` (branch `local/results`).

- **Sheets (E2)** said "Typed 12 cells" with 3 in the wrong cells. Now
  `sheets.ts` proves the cursor's place from the Name Box (falling back to
  `#gid=…&range=`), writes the block as one paste of tab-separated text, falls
  back to cell-by-cell (Name Box → keys → Tab, never Enter), and reads the
  block plus a margin back (a copy event; the formula bar when copy is not
  answered). The outcome is `ok` only when every cell reads back as written;
  otherwise it names empty cells, wrong values and anything written outside
  the block. Pure parts in `sheetGrid.ts`, tested (P23). Not yet proven on a
  real sheet.
- **"Submit order" (D4)**: "order" alone is no longer money. `ORDER_SPEND`
  (place / confirm / complete / pay … order, "Order now", a bare "Order")
  stays the customer's, and so does any "order" button on a page that takes
  payment (card boxes or a payment provider's frame — `takesPayment()` in
  page.ts, judged at the press).
- **Choices (D3)**: `describePage` now sends a drop-down's or radio group's
  choices to the model, and the instructions say choices and tick boxes are
  filled too.
- **Voice (B)**: the first 400 ms measure the room, speech is ≥ 300 ms of
  loud frames above it, 1.8 s of quiet ends it, and pressing the mic again
  always sends what was recorded.
- **Blank tab**: the panel's live check judged a tab with no host as `never`
  and refused `open_tab`. Both sides now use `checkBlankTabCall`
  (`BLANK_TAB_ACTIONS`).
- **Header**: the workspace's name lives only in the app's browser storage;
  the app's card says it (`pc-ping` / `pc-pair` carry `accountId`,
  `workspaceName`) and the extension keeps it as `auth.workspace.label` for
  the paired workspace only.
- **The card**: "Show a code to type instead" mints a code without handing it
  to this browser's extension; Disconnect clears the green "Connected" note;
  a pairing the extension refused shows its words.
- **Live voice in the app (J)**: a refused upgrade is a bare close 1006. The
  page now asks `GET /api/live.php?…&check=1` (same checks, Sec-Fetch-Site
  standing in for Origin) and shows the named reason — or that every check
  passed, which points at something between browser and server. The real
  cause on testing is still to be read from that message.

### Extension build & test

```bash
npm run build:extension    # tsc -p extension/tsconfig.json, then scripts/build-extension.mjs → extension/dist/
node scripts/build-extension.mjs --watch   # rebuild on save; press Reload in chrome://extensions
```

Load `extension/dist` with **Load unpacked** (chrome://extensions, Developer
mode). The ID is pinned by the public `key` in `extension/manifest.json`:
**`ffdkknoffkdhbhamagmjhiojnflbodjo`** — the app sends `pc-pair` to that ID.
The private key is not in the repository. The Web Store assigns its own ID
and signs its own build; when it is published, check whether the store keeps
this ID (it does only if this key's item is the one uploaded) — if not, the
store's ID has to be added to the app next to this one.

- **No @types/chrome**: `extension/src/chrome.d.ts` declares only the chrome.*
  calls used. A new API means a new line there, not a package.
- **Shared rules are bundled, not copied**: panel.ts and page.ts import
  `browserAgent.ts`, `pressRules.ts`, `approval.ts` from `src/services/protron/`.
- **Pairing messages** (background.ts, from externally_connectable pages only):
  `{ type: 'pc-ping' }` → `{ ok, version, paired }` (paired: this browser holds
  a token for *that* origin), and `{ type: 'pc-pair', code, apiBase }` →
  `{ ok, workspace }` or `{ ok: false, error, code }`. `apiBase` must equal the
  sending page's origin. The token is never in a reply.
- **Developer host**: an unpacked install's Connect screen offers "This
  computer (developers)" — any `http://localhost:port` / `127.0.0.1` — besides
  app and testing. A Web Store install (it has `update_url`) does not.
- **Every request** carries `X-PC-Extension: 1`, `Authorization: Bearer`
  (not on `pair_finish`) and no cookies (`credentials: 'omit'`).
- **Never-sites stay private in a turn**: the current tab at `never` (or a
  Chrome page) is sent as its origin only — no title, shape or text — and other
  tabs at `never` appear in `tabs` with no title.
- **Checks in the extension go further than the server's** for `open_tab` /
  `navigate` (the target host's policy too) and `switch_tab` (the target tab's
  host, same window). A card is shown when either the server's tier or the
  extension's own check says `yes`.
- **A typed yes** to a waiting card is recorded as `approvedBy: 'button'`
  (a deliberate act in the panel); only transcribed speech is `voice`.

**Testing it** (Playwright's bundled Chromium; `channel: 'chromium'` gives the
new headless, which runs extensions): `chromium.launchPersistentContext(dir,
{ channel: 'chromium', headless: true, args: ['--disable-extensions-except=extension/dist', '--load-extension=extension/dist'] })`.
A test cannot open the real side panel (it needs a user gesture), so open
`chrome-extension://<ID>/panel.html` as a tab and, with `addInitScript`, point
`chrome.tabs.query({ active, currentWindow })` at the tab under test. A page
on a made-up host (`--host-resolver-rules=MAP jobs.example.com 127.0.0.1`)
keeps `policy_set` happy — `localhost` is not a website address to it.
Checked on 2026-12-10: service worker at the pinned ID; Connect and chat at
390 px with no page errors or overflow; page.ts reads a form (password, card,
one-time-code and hidden boxes absent), fills text, a React-style controlled
input (its state updates), a select, a tick box, a radio group, a textarea
and a contenteditable; `press` refuses "Submit application" unapproved and
"Delete account" even approved; a full loop against a mock server (fill →
press Next → card → typed "yes go ahead" → submit → done → `end_run`); and
against `wrangler dev --local` with no AI key: real pairing through `pc-pair`,
`hello`, `policy_set`, a turn refused `no_ai` shown in plain words, and a
revoked device sending the panel back to Connect.

Not tested by machine: the real side panel, the microphone (MediaRecorder /
the permission tab) and spoken replies, `chrome.debugger` typing into a real
Google Sheet, real job sites and their iframes (page.ts reads the top frame
only), screenshots of canvas pages, and the Web Store review.
