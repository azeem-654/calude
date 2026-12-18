<!-- Moved from CLAUDE.md, word for word: read this before working on security, multi-tenancy, secrets and form refusals. -->

## Security rules — read docs/SECURITY.md

The 2026-09-24 audit found that any signed-up account could reset the owner's
password, read another workspace's inbox, and overwrite other tenants' rows by
id. The rules that closed those holes:

- **Every workspace a request names is checked on the server.** Routes behind
  `requireSessionForSocket` also call `denyForeignWorkspace`; everything else
  uses `canAccess` / `workspaceAccess`. A session existing is not permission.
- **An upsert by id is scoped.** `ON CONFLICT(id) DO UPDATE … WHERE
  <table>.account_id = excluded.account_id`, and `foreignId()` refuses a
  foreign id. Ids are primary keys across all tenants.
- **User administration acts on the target, not the caller's role**
  (`manageable()` in routes/auth.ts). Every sign-up is an "agency".
- **Sessions are stored as `sessionKey(token)`**, never the raw token; delete
  and compare with `sessionKeys()`.
- **The browser never holds the session token.** It is an HttpOnly cookie;
  the page sends the placeholder `token: "cookie"` and `withCookieToken`
  (lib/session.ts) swaps it in for same-origin JSON requests before any route
  runs. Routes keep reading `d.token`. A browser may send **several**
  `pc_session` cookies (another path or the parent domain is a separate
  cookie, and the longer path is sent first): `cookieTokens` reads them all
  and `withCookieToken` takes the one that is still a session; any auth.php
  answer to such a request expires the stale kinds (`staleCopies`). Reading
  only the first copy made every sign-in "expire" at once on testing
  (2026-12-18). A refused `me` answers `why` (`no_cookie`, `bad_cookie`,
  `ended`), the sign-in screen says what to change, and it is logged as audit
  kind `session_refused` (no email) — read that first for a sign-out loop. A GET that needs a session uses
  `bearer()`, which understands the placeholder. Tests may still send real
  tokens. A session lasts 30 days **from last use** (`userFromToken` renews
  it); the cookie outlives it on purpose. `checkSession` on the client turns
  a 401 into the sign-in screen with a reason — never treat an offline or a
  500 as signed out. `npm run test:cookies` covers sign-up, reload, reopening
  the browser, renewal and an ended session. The sign-in screen offers
  **"Continue as …"** from `pc_last_signin` (name, address and method only —
  `pc_`, not `crm_`, so the tenant patch leaves it alone); for a Google account
  it passes the address to Google as `login_hint`, which the server accepts
  only if it looks like an address. `test:google` covers it.
- **Install mail (sign-in and sign-up codes) goes only through a mailbox in a
  workspace the install owner owns** (`installMailbox` in routes/auth.ts) —
  never a customer's, whose Sent folder would then hold other people's codes.
  Password sign-up proves the address with a code before the account exists.
  `npm run test:signup` (fresh local D1) covers both.
- Record security events with `recordAuthEvent` — never a secret in `detail`.
- **AI from the browser goes through `/api/ai.php`** (`aiFetch` in
  `src/lib/gemini.ts`), never to Google directly; every server route that
  spends the AI key calls `aiBudget()` first. Models are chosen by
  `modelsFor()` from what the key lists — never hard-code a model id.
  Every file that calls an AI provider is listed in `worker/src/lib/aiTools.ts`
  `AI_CALLERS` with its gate; `npm run test:ai-keys` (in CI) fails on an
  unlisted caller, one listed as `aiBudget` that never calls it, or an
  exemption with no reason (audit F-3).
- **Install secrets are wrapped** by `CREDENTIAL_WRAP_KEY` when it is set
  (`installSecret` in lib/db.ts). Never make it regenerate on a failed
  unwrap: that would orphan every stored credential.
- Customer-facing security wording must match docs/SECURITY.md §7, and never
  anything in §8. `npm run test:security` (needs `wrangler dev`) is the
  two-tenant attack suite; extend it with every new route that takes an id.

## Multi-tenancy — read this before touching storage

`installTenantStorage()` patches `localStorage` so every `crm_*` key is
transparently rewritten to `crm_acct_<id>_<key>` for the active workspace.

- Application code reads and writes the **plain** key (`crm_contacts`). The
  prefix is applied underneath.
- A test or script that writes a prefixed key by hand will double-prefix it.
- On the server, `workspaceAccess()` in `worker/src/lib/db.ts` decides who may
  touch a workspace. It also enforces the plan's sub-account allowance at the
  moment an unowned workspace is claimed — that is the only place a new
  workspace comes into existence server-side.

Client-side allowance checks are a courtesy. The server is the boundary.

**A browser holds one person's workspaces at a time.** `crm_subaccounts` and
`crm_active_account` are global keys, so a browser somebody signed out of kept
their workspaces in the switcher and their records on disk for whoever signed
in next — a new customer opened the app to another account's projects. Every
sign-in (`adoptSession` in services/auth.ts, which `login` now uses too) calls
`keepOnlyWorkspaces` with the ids the server says this person owns
(`workspaces` in every sign-in answer, plus `user.accountId`): every other
workspace's prefixed keys and registry entries go, and the per-person globals
too when `pc_data_owner` names somebody else. `logout` saves (`flushNow`, 3 s
at most) and then `forgetLocalWorkspaces`. On the server, an unowned workspace
that **already holds records** (`crm_data`, `crm_projects`, `crm_portfolios`)
is claimed only by the install owner or the account it was issued to
(`crm_users.account_id`) — never by whoever names it first.
The help button keeps its own per-browser memory (`pc_chat_*`, `pc_tickets_*`,
`pc_fix_*`) outside that scheme: `forgetSupportTraces()` clears it on sign-out,
on an ended session and on a sign-in by somebody else, and the widget's
`identify()` forgets the last person in a tab that was never reloaded
(2026-12-05: a customer saw the owner's own support chat — platform.md).
`npm run test:isolation` (self-contained: wrangler :8939, fresh D1) covers both,
the top bar, that AI Prospecting shows nobody from the owner's lead library,
and that the library is closed to customers.

**`__agency__` is refused unless a route opts in.** `workspaceAccess` (and
`canAccess`, `denyForeignWorkspace`) refuse the reserved name unless called
with `{ allowReserved: true }`, which only routes that store under
`storageWorkspace()` pass (data, deliverability, blog publishing; lead revenue
and RCM handle it before the check). Routes that queried the raw id made it one
bucket shared by every agency (audit T-1). `test:security`.

**A client login is an invitation** (`crm_invitations`, migration 0090).
`create_user` with role client stores an invitation and emails it; no password
is set. Proving the mailbox (code or Google) with an invitation waiting returns
`invitation: true` and a ticket good only for `invite_choice` (`join` or
`own`) — `InviteChoice.tsx`. A client row made before this and never proved is
turned back into an invitation the first time its mailbox is proved (audit
A-1). `test:signup`.

**An SMS number has one verified owner.** "Test" verifies a saved number only
if it is on that Twilio account (`numberOnAccount`) and no other workspace has
it verified. Inbound tries every workspace claiming the number, and the owner
is the one whose token signed it (`lib/smsInbound.ts`; audit T-2). There is no
unique index: existing duplicates on live were not inspected, and a failing
migration would stop the deploy. `test:smsinbound`, `test:security`.

**Only the number itself lifts a STOP** (audit S-1). The web opt-in
(`routes/smsOptin.ts`, `recordConsent`) records consent but never deletes an
opt-out; when the number has one, the page asks them to text START to the
workspace's number. An inbound START, YES or UNSTOP signed by the owner
(`isStartMessage`, `clearOptOut` in `lib/sms.ts`) is what lifts it — the same
words that lift Twilio's own carrier block. `test:security`.

**auth.php takes same-origin JSON only** (audit W-1): `apiCallFromHere` in
`index.ts` refuses a POST that is not `application/json` from this origin
(`Sec-Fetch-Site` same-origin/none, or a matching or absent `Origin`; `localhost`
ports allowed for Vite dev), so a foreign page cannot sign a visitor in to
its own account. Google's `state` is bound to the browser that started it: an
HttpOnly `pc_gstate` cookie (Path `/api/auth.php`, ten minutes) holding the
state's nonce, checked in `google_finish` (`stateBoundHere`). Other routes need
no such check: the cookie only stands in for the token on same-origin requests
(`withCookieToken`). **A request on the cookie never gets the token back**
(W-2): `withSessionCookie(…, scrub)` sets the cookie and answers `"token":
"cookie"` for placeholder requests and every `adopt_cookie`. `test:cookies`,
`test:google`.

**Tracked links are signed only for the sending workspace** (audit E-3):
`signTrackedLinks(env, html, accountId)` skips a link or pixel whose `a=` is
another workspace, so it gets the tracker's "leaving" page; no workspace, no
signing. **Every real send names its workspace** (E-4): `smtp-send.php` and
`provider-send.php` refuse a send with no `accountId` (only a sign-in check may
go without), so the content gate and a suspension always apply.

## Stored files — bounded going in, deleted going out

**A browser's upload link names its one file** (W-5): `sign(…, { m: 'put', n:
[names], b: bytes })` for media pictures, thumbnails, logos and music; such a
grant refuses another name, any multipart and anything over `b`. Engine grants
(no `n`) are unchanged. `lib/storageSweep.ts` runs on the cron: once a day,
paged, it deletes uncommitted Media Center uploads and deleted Video Studio
projects' folders older than a day and aborts open multipart uploads idle a
day (brand/, music/ and unknown folders are kept); and **closing a workspace
queues its `v/`, `booking/` and `mail/` prefixes** in `crm_storage_purges`
(T-3), deleted a bounded batch per tick until each lists empty (`done_at`).
`test:storage`.

**Two tabs cannot silently overwrite each other** (DATA-1): `bulk_set` takes a
`base` stamp per key (and `put` an `expectedUpdatedAt`); a stale save comes
back in `conflicts` with the current value, and `serverData.ts` merges its own
change in by record id (`mergeDoc.ts`) and re-sends. `test:merge`.

## Secrets

Customer credentials — mailbox passwords, registrar and DNS API keys, Stripe
and supplier tokens — are encrypted at rest with an install secret
(`installSecret` + `encryptSecret` / `decryptSecret`) and **never returned to a
browser**. Endpoints report whether a secret is set, never what it is. Not even
a masked tail: a secret key's last four characters are enough to confirm a
guess, and no screen needs them to say "connected".

A blank field on save means "keep the stored one", not "clear it" — the form
shows dots and cannot send back what it was never given. And **changing a
credential clears its verified stamp**; carrying a green tick across an edit
shows a state somebody would trust and only discover at the moment it matters.

Every third-party API call is made from the Worker, never from the bundle.

## Forms ask only for what they show

A refusal about a particular box names it — `fail(msg, 200, { field:
'smtp.host' })` — and the input carries `data-field="smtp.host"` (or lists it
among several, space-separated, when one input answers for more than one name —
AI Prospecting's sentence box answers for `prospects.trade` and
`prospects.place`; the guard matches with `~=`).
`services/fieldGuard.ts` checks, after any refused `/api/*.php` call, that the
named box is on screen; if not, it is a **dead end**: logged, kept on
`window.__deadEnds`, and reported to `/api/uireport.php`, which the install
owner sees under Settings → API Validation → **Screen checks**. It costs
nothing on success. `npm run test:forms` (fresh D1, like `test:google`) picks
every option of every choice on the mailbox form, validates empty and filled,
sweeps the validate buttons on the Settings tabs, and plants a dead end to
prove the guard catches one. **When you add a form or a refusal, tag both
ends, and add the form to that test.**

## Deleting an account leaves nothing in the browser (2026-12-11)

After **Delete permanently**, `signedOutAfterDelete()` (services/auth.ts)
clears the session, the local workspaces, support traces and the remembered
"Continue as …" sign-in, and the sign-in page says "Your account has been
deleted." — it used to offer the deleted account and say the session had
ended. The button is grey until DELETE is typed. The public steps, what is
deleted and what is kept are at `/delete-account` (`DELETE_ACCOUNT` in
`Site/legalText.ts`, written from `routes/security.ts` and
`lib/closeWorkspace.ts` — change one, change it); it is Google Play's "Delete
account URL", in the sitemap and `PUBLIC_HEADS`, and `/privacy` links to it.
