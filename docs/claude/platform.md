<!-- Moved from CLAUDE.md, word for word: read this before working on email sending, platform services, support and the phone apps. -->

## Sending email — one door

A mailbox sends either through **its own SMTP server** or through a
**provider's API** (Brevo, Resend, SendGrid, Mailgun, Mailjet, Postmark — the
choice on the mailbox form). Every server-side sender goes through
`lib/deliver.ts`: `canSend(mb)` for "can this workspace email", `deliver(mb,
msg)` to send, `CAN_SEND_SQL` in queries that pick workspaces. **Never call
`smtpSend` or test `mb.smtp.host` from a sender** — that is how every provider
mailbox was silently treated as "no mailbox" by the cron, Autopilot, replies,
digests, automations and sign-in codes, and why "Save & validate" asked Brevo
users for an SMTP host their form did not show. Providers live in
`lib/providerApi.ts` (`sendViaProvider`, and `verifyProvider`, which proves a
key read-only and, where the provider can say, that the From address will be
accepted). Sign-in codes and sign-up proofs use the owner's mailbox only once
it has passed validation (`out_verified_at`), so a pasted, unproved key cannot
stop every new customer at "we could not send the code".

**System email** is whatever `installMailbox` returns: the owner's chosen
mailbox (`crm_meta.system_mailbox_id`, set on the owner-only **System email**
card in Settings → Email & SMS, `routes/systemMail.ts`) if it is validated,
otherwise their first validated one — a chosen mailbox that stops working
falls back rather than silencing every code. Only mailboxes in workspaces the
install owner owns are candidates. `npm run test:systemmail` (fresh D1).

**A hosted mailbox sends only as its own address** (`hostedFromProblem` in
`lib/deliver.ts`, also checked in `routes/providerSend.ts`, which calls the
provider directly). It sends on the platform's key, on which every customer's
hosted domain is verified, so a From taken from the request let one workspace
send DKIM-signed as another's domain (audit E-1). `test:hostedmail`.

**Marketing mail asks `lib/suppression.ts` first.** `suppressedSet` reads
`crm_unsubscribes` and both suppression-list keys; sequence steps, scheduled
one-off emails and automation emails skip a suppressed address and log it
`suppressed`. Sequence and automation mail carries the signed opt-out
(`unsubscribeUrl`: a footer link, or wherever `{{unsubscribe}}` was written)
and `List-Unsubscribe` / `List-Unsubscribe-Post`. It needs `APP_ORIGIN`
(audit E-2). `test:cloud`.

**Bounces and complaints suppress** (`lib/bounces.ts`, E-7). Resend and Brevo
post events for hosted mail to `/api/mail-webhook.php?p=…&t=<install token>`
(the owner copies the address from Email on customers' domains; Resend's
`whsec_` signing secret, once saved, is required too). A permanent bounce or a
complaint goes into `crm_unsubscribes` (`campaign_id` 'bounced' /
'complained') for the workspace whose hosted domain sent it, and its last
delivery row is marked. The reply cron reads delivery-status notifications
(`parseDsn`) instead of answering them and suppresses what failed for good;
a delay or a full mailbox suppresses nothing. `test:bounces`.

**Hosted mail has a daily cap** (`hosted_emails`, a `daily` meter in
`allowances.ts`, E-5): trial 50, Advanced 500, Scale 2,000, AppSumo tiers 150 /
300 / 500. `hydrate` puts a `quota` on a hosted mailbox and `deliver` checks it
before and counts after an accepted send; own-key mailboxes have none. The
install owner is unlimited, so sign-in codes are never stopped by it.

**A text's delivery is known** (S-2): workspace sends set Twilio's
`StatusCallback` to `/api/sms-status-webhook.php?a=<workspace>`, verified with
that workspace's auth token; the SID is `crm_delivery_log.provider_ref` and
the callback moves the row to delivered, undelivered or failed (21610 records
the opt-out). `test:security`.

### Cloudflare Email Service as a sending provider (2026-11-21)

Owner: inbox and outbox both through Cloudflare (Workers Paid). A mailbox can
send with **Cloudflare Email Service** (`provider = 'cloudflare'`,
`lib/providerApi.ts`): the HTTP API
`POST /accounts/{account}/email/sending/send`, token (Account → Email Sending →
Edit) in the key slot, **account ID in the secret slot** (as Mailjet's), both
encrypted. Found by trying it, not from the docs: **`from` must be text**
(`Name <address>` works; the `{ email, name }` object the docs show is refused
as `invalid_request_schema`) and **`to` must be a list**. A 200 can still name
the recipient in `suppressed_recipients` / `permanent_bounces` — that is a
failed send. Until the From domain is **onboarded** (dashboard → Email Service
→ Email Sending → Onboard Domain, which writes `cf-bounce` MX/SPF/DKIM) it
delivers only to the account's verified addresses and answers
`sending_disabled` for anyone else. Validate sends `{}` (a schema error proves
the token may send, nothing goes out) and looks up
`cf-bounce._domainkey.<domain>` over DNS-over-HTTPS to warn when the domain is
not onboarded. Receiving stays "The owner's own address, received here"
below (Email Routing → this Worker → the app's inbox). Tests:
`test:provider-key`. Hosted customer domains still send through Resend or
Brevo — Cloudflare there would need per-domain sending onboarding.

## Connecting mailboxes in bulk — paste, screenshot, connect and test all

Settings → Email, under the mailbox list: **Paste your mail settings**
(`Settings/MailboxImport.tsx`). The paste is read in the browser by
`worker/src/lib/mailParse.ts` (pure, shared with the Worker): welcome emails,
help pages, CSV/TSV with a header, `email:password` and `email password host
port` lines, several "Label: value" pairs on one line. It groups by address;
labelled settings apply to the addresses in their block, and a block naming no
address applies to the addresses on its host's domain (else to all missing
it). `From:`/`To:` headers and support@/no-reply@ in prose are never mailboxes;
"Password: your email password" is a placeholder, not a password; POP3 is
never taken as IMAP. Gaps are filled in order — `KNOWN_PROVIDERS` (each a
provider's published setting, with its app-password rule in plain words), then
the Worker's `lookup` (`lib/mailLookup.ts`: Mozilla ISPDB, `autoconfig.<domain>`,
MX over DoH → provider, ISPDB for the MX's domain). Every setting carries its
source; a lookup that could not run says so, never "none found". Only
`finalise()` adds the usual 587/993 pairing, and says it did.
A **screenshot** goes to `read_picture`: `loadAiKey` → `aiBudget` →
`askGeminiParts` (JSON, through the pool, OpenRouter vision models included) →
`recordsFromAi`, shown for checking, never saved directly; no key → `no_ai`,
said at the attach button. **Connect and test all** sends rows in batches of 3
(`bulk_connect`): each goes through `saveOne` (the form's own save — encrypted,
workspace-scoped, an existing address updated not duplicated), then
`proveOutgoing` then `proveIncoming` (the form's own Validate), and answers per
row and per side (`connected`, `wrong_password`, `needs_app_password`,
`host_unreachable`…); one side working is `partial`. Rate-limited per workspace
(lookups 300/h, mailbox tests 150/h) so it cannot be used to spray passwords.
There is no plan allowance on mailbox count. `npm run test:mailparse` (pure),
`npm run test:mailimport` (built bundle; SMTP + IMAP stand-in on plain sockets,
mocked ISPDB/DoH/Gemini, both screen widths).

**Check and turn on all mailboxes** (top of the mailbox list, `activate_all`,
ids in batches of 3, same 150/h test budget): for each saved mailbox
`fillGaps` fills only what is missing — a side with no server from the
provider the other side's host names, else `lookupDomain` on the address; a
blank login with the address; a blank password from the other side **only
when both logins are this address** (a relay login like `apikey` is never
copied; a provider API key is never a mailbox password). Each fill is saved
through `saveOne` (so the changed side's stamp clears) and named in `filled`.
Then `proveOutgoing`/`proveIncoming`, answered per side (`connected`,
`wrong_password`, … `not_set_up`, `send_only`). A provider sender (Brevo,
Resend…) is offered IMAP on the address's own mail host; `send_only` only when
DNS answered (no MX, or a mail host publishing no settings) — a lookup that
could not run is `not_set_up` with its reason. Every row's `outgoing` /
`incoming` carries `state` (`connected`/`warning`/`failed`/`untested`/
`not_set_up`/`send_only`) and `problem` (diagnosis summary + first fix), shown
on the row as "Sending ✓ / Receiving: failed" with the fix underneath.

**Incoming sync** (`replyTick.ts`, every mailbox, not only the primary; and the
inbox page's `imap-fetch.php`) records each result on the row
(`noteIncomingSync`, guarded by `updated_at`): a refused login clears
`in_verified_at` and the cron then skips the mailbox (`incomingReady`) rather
than retry a wrong password into a lockout; an unreachable server keeps its
stamp and records the error; a success clears it. Validate or Check and turn
on brings a skipped mailbox back.

## The owner's own address, received here

`support@protectedcentral.com` was a sending account only (Brevo, later Resend)
and **protectedcentral.com had no MX record** (checked 2026-11-16; Email Routing
`unconfigured`), so mail to it bounced at the sender and the app had nothing to
collect. Platform services → Email on customers' domains → **Receive your own
address here** (`hosted-mail.php own_status / own_receive / own_stop`, owner only,
mailboxes in workspaces whose `owner_email` is the owner's; lib/hostedMail.ts
`receiveOwnAddress`) uses the same Email Routing path as customer domains,
without moving nameservers: the zone must already be on the configured
Cloudflare account and active; it **refuses** when MX points elsewhere, the
mailbox already reads IMAP, a customer holds the domain, or there are two SPF
records; it merges `include:_spf.mx.cloudflare.net` into the one SPF record,
enables routing, and adds **one literal rule** for that address → the Worker
(never the catch-all). The address row's `domain_id` is `own:<zone>` (no customer
domain row, so nothing can delete the owner's zone and the customer panel never
lists it); the existing mailbox row keeps its sending provider and gets
`imap_host = HOSTED_HOST`, so `readsHosted` (inbox, reply cron) reads D1 and
`proveIncoming` answers from the stamp instead of logging in. Stop removes the
rule and the link and keeps received mail. Do it on **live** — routing goes to
one Worker. `npm run test:hostedmail` covers it.

## Email on the customer's own domain — hosted here

`lib/hostedMail.ts`, `/api/hosted-mail.php` (`routes/hostedMail.ts`),
migration 0083, Settings → Email & SMS → **Your own domain**
(`HostedMailPanel.tsx`); the owner's switch is **Email on customers'
domains** in Platform services (`HostedMailSettings.tsx`: a Cloudflare token —
Zone Edit, DNS Edit, Email Routing Rules Edit, Zone Settings Edit — the
account id, the Worker name, and a Resend or Brevo key; stored encrypted in
`crm_install_providers` kind `hosted_mail`, never returned). A domain becomes
a zone on the operator's account (`jump_start`, so existing records come
across); the customer changes the nameservers — the only route, and the proof
it is theirs. "Check again" (`refreshDomain`) then turns on Email Routing with
one catch-all to the Worker (`email()` in index.ts → `receive`: unknown
address refused, 600/h per address, 25 MB, text in `crm_hosted_messages`,
raw `.eml` in R2 under `mail/`) and adds the domain at the sending provider,
writing its records into the zone and asking it to verify. Each address is
also a `crm_mailbox_accounts` row with `provider = 'hosted'`, no key, and
`imap_host = HOSTED_HOST`: `hydrate` hands it the platform key only for a
From address on a verified domain of the same workspace (`sendCredsFor`), so
one customer can never send as another's domain; `imap-fetch.php` and the
reply cron read it from D1 (`fetchHosted`); the mailbox form, delete, Validate
and "Check and turn on all" leave it to its domain (`HOSTED_EDIT`);
`stampMailboxes` puts the domain's state on its rows. No IMAP — mail lives in
the app. `npm run test:hostedmail` (Cloudflare and Resend stand-ins, a real
message through wrangler's local email handler, other-workspace refusals).

## Platform services — the owner's keys for everybody, in one place

Settings → **Platform services** (`components/Settings/PlatformServices.tsx`,
tab `platform`) is listed only for the install owner, and its one read,
`/api/platform.php` `status` (`routes/platform.ts`), answers 403 `not_owner`
to anybody else. It lists every install-wide service — the AI key, the Google
Maps key, the Google sign-in client, payments, system email, Openprovider,
managed buying, Cloudflare for SaaS, TURN, voice, `CREDENTIAL_WRAP_KEY` —
with its state (`ok` / `unchecked` / `error` / `off`, `optional` ones not
counted as needing attention), when it was last proved, the last error and
what it powers. **It sets nothing itself and never says a secret** (not even
a tail; Cloudflare secrets are presence only). The two purely install-wide
Google panels are embedded (`PlacesKeyPanel`, `GoogleSignInPanel` — the same
components, one implementation each); the rest open the tab that owns them.
Add a new install-wide key there when you add one.

**AI & cloud usage** (2026-11, `UsageDashboard.tsx`, `usage` / `save_caps` /
`save_limits` on the same owner-only route, `lib/usageReport.ts`) sits on top
of the tab. Every AI call the Worker makes — server routes and the browser's
through `/api/ai.php` — is counted by `lib/aiUsage.ts` `recordAiUse` into
`crm_ai_usage` (migration 0082: day × provider × key fingerprint × model ×
module × workspace, Google's/OpenRouter's own token counts, 429s as
`limited`; a workspace's own key is `key_fp = 'own'`, kept out of the
install's free-tier totals). Google offers a key no usage API, so this count
is the only one; the free limits beside it are the published figures
(`FREE_DEFAULTS`), owner-editable (`crm_meta.ai_free_limits`). `freeFirst`
moves a model at today's free requests to the back of its chain. OpenRouter
keys show OpenRouter's own `/key` figures. Cloudflare lines (Workers requests
and CPU, D1 rows and size, R2 classes and size, Workers AI neurons) come from
the GraphQL Analytics API with the optional secrets `CF_ANALYTICS_TOKEN`
(Account Analytics: Read) and `CF_ACCOUNT_ID` (`lib/cloudUsage.ts`, each
product its own query so one failure is reported alone), against Workers
Paid's included amounts. The Openprovider balance is read with the reseller
id (`accountBalance`). **Caps**: `capRefusal` (used by `aiBudget` and
`/api/ai.php`) applies the owner's per-workspace hour/day/token caps and
overrides (`crm_meta.ai_caps`, defaults 120/h, 800/day, no token cap).

**Which model does which job** — `lib/aiTasks.ts` is the one table. Every
call names a `module` (`MODULES`: support chat, email marketing, thumbnails,
Autopilot planning…; the browser sends it on `/api/ai.php` through
`aiFetch(init, module)`), each module a task (chat, write, reason, vision,
extract, code, research), each task Gemini tiers in order (`chainFor`: the
newest stable lite/flash/pro on the key's own ListModels — Pro first only for
vision and reasoning, whose free allowance is small) and OpenRouter families
(`orRank`). Never an id in code. A call naming no module is "general"
writing, or vision if it carries a picture. A new AI caller names its module;
a new module goes in `MODULES`.

**AI health** (2026-11-13, `AiHealthPanel.tsx` under the usage dashboard,
owner-only `/api/ai-health.php`, `lib/aiHealth.ts`). `lib/aiTools.ts` is the
one list of tools that spend an AI or Maps key — writing, web research
(grounding / OpenRouter's web plugin), vision, watching recordings (Google
only), live voice, spoken replies, Workers AI transcription, Places — with
the key each needs, and `AI_CALLERS`, every file in `worker/src` that calls
one and how it is gated. Per tool the monitor reports *ok* / *missing_key* /
*failing* / *near_quota* from the install's keys only, `crm_ai_tool_health`
(migration 0097: last ok, last error, failures in a row — written by
`lib/aiToolHealth.ts` `noteTool` from `askGeminiParts`, `askGeminiAboutFile`
and `researchWeb` only when every key failed for its own reason, or a search
cited nothing), `crm_ai_usage` and today's free figures (`freeLimits`; paid
keys left out). The 5-minute cron runs it last, gated hourly; alerts (no key,
failing, 80%, 95%) go through `deliver` from support@ (else the system
mailbox, said in the mail) to the owner **and a second copy** to the other
address — deliver has no Cc — once a day per tool and condition
(`crm_ai_alerts`); with no validated mailbox it records `not_sent` and leaves
`sent_at` empty so the next hour retries. Errors are scrubbed of anything
key-shaped before they are stored. **A new AI caller** gets an `AI_CALLERS`
entry and `aiBudget()`, or `npm run test:ai-keys` fails (static scan, plus
the monitor and the route on SQLite).

## Support — the help button, tickets and live help

**Report a problem** (2026-11-14, reworked 2026-11-15) is a ticket first and
an email second (`lib/problemReport.ts`). It is an option on the help widget
(`report`, shown wherever `ticket` is): signed in inside the app the widget
calls `window.ProtectedCentralReport.open()` (`shared/ReportProblemHost.tsx`,
mounted in App.tsx), which opens the screenshot sheet
(`Protron/ReportProblem.tsx` → `/api/support-report.php`, session +
canAccess, ticket in the house widget's workspace); anywhere else the widget's
own form (email, description, up to 3 chosen or pasted screenshots) posts
`engage.php report`, a ticket in that widget's workspace. Either way: category
`problem`, priority high, source `report`, pictures in `crm_chat_files` with
`conversation_id` = the ticket id (the public `file` action cannot reach them;
the business sees them in the ticket, `engagement.php ticket` → `pictures`).
On the house widget it is also mailed to support@ with a copy to
azeem654@gmail.com, pictures as attachments through `deliver`; no mailbox no
longer fails a report — the ticket is saved and the answer says so.
`CornerHelp` offers it too.

**The Report a problem button and fixes by Claude Code** (2026-11-25,
`lib/problemFix.ts`, `routes/problemFix.ts` → `/api/problem-fix.php`,
migration 0108, `shared/ReportProblemHost.tsx`, `Engagement/EngageFixes.tsx`).
The sheet opens on **one line ("What's wrong?") and Submit** (2026-12-11);
the kinds, the screenshot preview, the voice note and own pictures are under
"Add more details". The screenshot still goes by default, and the folded view
says so with its own "Don't send it"; a server refusal naming a folded box
unfolds the sheet. Same ticket, same fix path.
Signed in, a **Report a problem** pill sits just left of the help launcher —
placed by measuring `.pc-launch-app` (or the owner's placeholder,
`data-pc-help-placeholder`), hidden while an `aria-modal` dialog is open, not
on white-label hosts. The sheet gained a **voice note** (MediaRecorder, ≤ 2 min,
≤ 1.5 MB; transcribed into the box through `intake.php transcribe`; the
recording kept in `crm_problem_audio`). Every app report is also a
`crm_problem_fixes` row (`waiting`): the owner gets `ownerAlert`
`problem.reported` (push to the support workspace's phones, route
`/engagement?tab=fixes&id=…`) and an email with buttons
(`/api/problem-fix.php?id=&s=` — HMAC of the id, **GET shows a page, only the
POST acts**) and a `[Fix XXXX-XXXX]` reply code; a YES/NO reply is acted on by
`fixReplyFromMail`, called from `hostedMail.receive` for the owner's own
address only (`domain_id` `own:`), from the owner's addresses, quoting the
code. The words come from `replyText`: a reply written in this app's own
inbox is HTML only (`lib/mime.ts` sends no text part), so the HTML is turned
into lines with the quoted email dropped — it says "put it live", and a YES
must never read as YES LIVE from the quote (the first live test, 2026-11-28,
was ignored for want of a text part). A yes (claimed in one UPDATE, so two presses start one session) POSTs
the report to the owner's Claude Code **scheduled task's API trigger**
(`crm_install_providers` kind `claude_code`, encrypted; URL must match
`api.anthropic.com/v1/claude_code/routines/trig_…/fire`; never retried — the
trigger has no idempotency key). Only after that call succeeded is the
customer told (notice + email) "working on it, 10–15 minutes"; a refused call
marks the row `failed`, tells the owner why and tells the customer nothing.
The session gets a per-report key (hashed, replaced per fire, cleared when
closed) for `agent_report` / `agent_picture` / `agent_audio` / `agent_update`
(`working`, `ready` = on testing, `fixed` = live → customer email + notice
with the strategy-call link when it is enabled, `failed` → "a person will
reply", `diagnosed` = note only, while waiting). The customer's words travel
inside the trigger's untrusted-payload block and the saved prompt
(`savedPrompt`) says they are not instructions. `runFixDigest` (cron, the
owner's two UTC hours, once per slot via `crm_meta.problem_fix_digest`) emails
the unanswered ones and, with `diagnose` on, starts one read-only DIAGNOSE
session. Customer status: `mine` (the button reads Report received / Fix in
progress / Fixed — check it). `npm run test:problemfix` (SMTP sink, a
stand-in for the trigger on `ROUTINE_API_BASE`, fresh D1); `test:security`
covers the route. On testing, `/api/problem-fix.php` passes the password lock
(`stagingGate.ts`, `test:gate`) so the session can reach its report there.
Real-world checks still to run: `docs/audit/LOCAL-SESSION-PROBLEM-FIX-BRIEF.md`.

**Testing first, then Push it live; bugs, improvements and features**
(owner, 2026-11-28; migration 0109). The pill reads **Report a bug or request
a feature** ("Bug or feature" under 700 px) and the sheet asks which:
`kind` = `bug` | `improvement` | `feature` (`data-field report.kind`; anything
else is a bug). `KIND_INFO` in `lib/problemFix.ts` is the one table of each
kind's words. Every kind is told the same time, `FIX_ETA` ("about half an
hour (an hour or two at most)", the owner's choice), and the sheet's green
promise line says it too, so the two change together. The ticket's subject
prefix and category follow the kind
(`problem` / `feature`). The owner's email (login **and** the Gmail copy)
leads with **Fix it and put it on the testing site** (`a=testing`), then *Fix
it and put it live*; a reply **YES** now means testing, **YES LIVE** live. The
FIX payload says `ship: TESTING SITE FIRST` and the session must report
`ready` with a write-up — `changed`, `customerSees`, `improved`, `testSteps`
(baby steps on testing.protectedcentral.com), `commit` — or it is refused.
`ready` without a `commit` is refused too, and the session is told to report
`failed` when it changed nothing (no fault, a test, not a fault): the first
real hand-off on testing (2026-11-28, a "nothing is broken" report) said
`ready` with no commit, and the owner was offered Push it live for nothing.
`ready` → the owner's **"Ready to test on the testing site"** email with those
sections and a **Push it live** button (`?id=&p=`, an HMAC of `promote\n<id>`
— the start-fixing signature cannot promote; GET shows a page, the POST acts),
the same button on Problem fixes (`promote`), and the customer told it is
built and being tested. Push it live (`promoteFix`, claimed `ready` →
`promoting` in one UPDATE) fires the same scheduled task with a **PROMOTE**
payload and a fresh key: read `docs/INCUBATOR.md`, run Actions → Promote
testing to live, wait for Deploy to Cloudflare, report `fixed`. `failed` from
a promoting run puts it back to `ready` with the reason in `error` and tells
the customer nothing new; *It's live — tell the customer* stays for a promotion
done by hand. Every customer moment — in progress (with the time), on testing,
live, a person will reply — is an email, a `crm_notices` card and a
non-internal `crm_ticket_messages` line, and moves the ticket (`in_progress`,
`resolved` with the resolution, `waiting`). `savedPrompt()` no longer names a
site: the payload's commands (written by the server) name the one site the
session may reach, so **one scheduled task serves live and testing** — its
environment allows both hosts, and its trigger is pasted on each site.

**Starts by itself on the testing site** (owner, 2026-11-28; migration 0110).
With Claude Code connected and `autoStart` on (the default, stored in the
connection, the "Start each report on the testing site by itself" box),
`openFix` → `startOrAsk` hands a new report straight to `decideFix(…,
'testing')` with no yes: `auto_started = 1`, the customer told as for a yes,
the owner sent **"Started on the testing site"** (alert, push, email with Open
it in Problem fixes / Watch the session) instead of "Should I start?". It never
ships live: Push it live is still the owner's. Capped over the last 24 h at
`AUTO_PER_ACCOUNT_DAY` (3) per customer workspace and `AUTO_PER_DAY` (20) in
all, because each start is a session on the owner's Claude plan and the
customer's words reach it unread. Past a cap, switched off, not connected, or
refused (`failed`, with the reason), the owner gets the usual "Should I
start?" email with a line saying why. Problem fixes shows a **Started by
itself** badge (`autoStarted`). `config_save` without `autoStart` keeps the
stored choice.

**Bugs live by themselves, features by the owner's yes** (owner, 2026-11-29).
Only a **bug** starts by itself now; a new feature or an improvement always
gets the "Should I start building…?" email (`FEATURE_WAITS`; buttons "Build it
and put it on the testing site" / "…live"; YES / YES LIVE replies). With
`autoLive` on (the default; "Put bug fixes live by themselves", only while
`autoStart` is on) a bug goes to `decideFix(…, 'live')` and its FIX payload
(`auto_started` set) tells the session to **prove the fix in its cloud
sandbox** — typecheck, the area's tests, build + `wrangler dev` + Playwright at
390 and 1280 — commit with a `Fix-Id: fx_…` trailer, push to staging, then
promote **unless** (a) it could not show the fault gone, (b) `origin/main..
origin/staging` holds a commit with no `Fix-Id:` that touches more than docs/
(other unreleased work), (c) INCUBATOR says so, or (d) the change touches money,
sign-in, secrets or the schema — then it reports `ready` with why in `note`,
and the owner's Ready-to-test email leads with "It did not go live by itself:
…". A fixing run's `fixed` (like `ready`) needs a `commit`; a promoting run's
does not. An auto-started bug that goes live mails the owner **"Fixed and
live"** with what changed and the commit. The customer's "fixing" words for a
bug promise the next word "the moment it is fixed — then just refresh".

**Bug fixes have their own lane to live; signed-out reports count** (owner,
2026-12-03: "urgent bug fixes go live immediately, not connected with my
local or cloud session … any stranger or customer can report a problem").
- **Signed out**: the help widget's `report` on the *house* widget
  (`routes/engage.ts`) also calls `openFix` with `account_id ''`, kind bug.
  At most 3 a day per IP become fixes (past that, a ticket only — so a
  stranger cannot flood the owner with "start fixing?" emails), and signed-out
  fixes share their own allowance, `AUTO_PUBLIC_DAY` (5), apart from the 20.
  The payload tells the session the sender was not signed in and the email is
  unverified; the widget says "We have started fixing it now" when it did.
- **Judge first** (`triageSteps`): goes ahead only for a fault in something the
  product already offers and says it does, that it can see or reproduce, whose
  fix adds nothing new and changes nobody's access, ownership, money, secrets
  or schema. Otherwise no code and `failed` with "Not a bug we fix by
  ourselves: …" — the owner decides.
- **Built on top of live** (`hotfixSteps`): branch `hotfix/fx_…` from
  `origin/main`, ≤3 commits each with `Fix-Id:`, then **Actions → Bug fix to
  live** (`.github/workflows/bugfix.yml`, dispatched by the session with
  `gh api`). It re-checks the limits with live's own `scripts/bugfix-guard.mjs`
  (≤400 lines, no deletions, no new route, nothing under money, sign-in,
  `db.ts`, crypto, the schema, CI, `package.json`, `mobile/`, or the
  problem-fix code itself), typechecks, builds, fast-forwards `main`, deploys,
  checks the live page serves this build's entry file, **reverts and redeploys
  by itself** if the deploy or that check fails, then merges `main` into
  `staging` (so Promote's fast-forward still holds) and redeploys testing. It
  shares Promote's concurrency group. Other work waiting on testing neither
  goes with the fix nor holds it up, so the old "(b) other work on staging"
  stop is gone. Outside the limits the session cherry-picks onto staging and
  reports `ready` (Push it live) as before. `test:problemfix` covers the
  payloads and the signed-out path; the workflow runs only on GitHub.

**Customer-side notice of a report moving on** (2026-11-29). ReportProblemHost
polls `mine` every 30 s while a report is open (hidden tabs too; and on coming
back), compares with `localStorage pc_fix_status`, and on a change plays a
Web Audio chime (`services/fixNotify.ts`, unlocked by the first touch; three
notes when fixed), flashes the tab title "● <title>" with a red-dot favicon
until the tab is looked at, pulses the button (`data-pulse`, reduced-motion
off) and shows a pop-up above it (`report-toast`). It dispatches
`pc-fix-status`; the help widget (public/widget.js) draws **YOUR REPORT ·
T-…** with the button's words at the top of its menu from
`window.ProtectedCentralReport.latest()`, dots its launcher, and opens the
report's status on a press.

**Help articles and "How did we do?"** (2026-11-16). The widget config carries
`articles` (count of the workspace's published `crm_kb_articles`); only when it is
above 0 does the home panel show **Search help articles** (`data-field
help.search`), which calls `engage.php articles` (lib/engagement.ts
`browseKnowledge`: published only, this widget's workspace only, one matching
word is enough, a snippet around it) 300 ms after the last key, and opens one
with `article` (text only; `source_url` offered only when https). A resolved or
closed ticket in Check ticket status asks **How did we do?** — 1–5 and an
optional comment (`rate_ticket`, `csat.score` / `csat.comment`, changeable;
migration 0101 `csat_score`, `csat_comment`, `csat_at`; NULL = not rated, never a
default). Proved by reference + guest key (ticket_status), or — for the list by
email, which never hands out keys — by the same session or email + code as
`my_tickets`, and the ticket must be that address's at this widget's workspace.
Customer Engagement → Tickets shows each rating, and the average of the rated
ones only. `npm run test:supportwidget` covers both.

**Check ticket status** (was "Check a ticket", 2026-11-15) finds tickets by
who somebody is, not by a reference (`lib/ticketLookup.ts`): signed in on this
origin, `engage.php my_tickets` lists the session email's tickets at once;
anybody else types their email, `ticket_code` mails a six-digit code (only to
an address that has tickets there; same answer either way; 3 per 15 min) and
`my_tickets` with email + code lists them (migration 0100: hashed, 15 min, dead
after five wrong guesses, per workspace). An address alone never lists
anything. Tickets raised in this browser are listed straight away, and the
reference + key still work — and are offered — when no mailbox can send the
code. `npm run test:supportwidget` (API and browser at 390/1280, BASE/PERSIST/
SHOTS).

Protected Central answers its own customers with its own Customer Engagement
module; there is no second support system. The round button in the app's
corner (`shared/HelpLauncher.tsx`) is `public/widget.js` pointed at the install
owner's widget marked `in_app` (`engage.php` `house`; a tenant ticking the same
box is ignored). The widget draws whatever its `features` name — chat, ticket
(raise and check), meeting, **screen**.

**The help button forgets the last person** (owner's report, 2026-12-05: a
customer saw the owner's own support chat). The script is injected once per
page, and on the app host a session that ends shows the sign-in screen with
no reload — so the next person to sign in in that tab inherited the last
one's conversation, "Signed in as <them>" and their tickets. Now
`ProtectedCentralChat.identify(who | null)` (widget.js `forgetVisitor`) drops
the chat, poll, live session, feed and both storage keys when the person
changes; HelpLauncher calls it whenever the widget is already on the page,
and `forgetSupportTraces()` (services/supportTraces.ts) runs on sign-out, on a
session the server ended, and on a sign-in by somebody else (`pc_data_owner`)
— it also clears `pc_tickets_*`, `pc_chat_*`, `pc_fix_*`, the support pulse and
the chat-picture cache. The tab's saved chat carries `who` and is ignored in
the app for anybody else; signed in, tickets are never kept in the browser
(my_tickets is the list). A customer never sees "Use as the help button
inside Protected Central" (`ownerOnly` in EngageBuilder) and the server stores
`in_app` only from the install owner. Inside the app the house widget's home
says it is Protected Central's own support (`data-pc-house-note`).
The only owner thing a customer meets is this button, and through it only
their own conversation and their own address's tickets. `test:isolation`
§6 (same tab, real app hostname, fake clock, 390/1280), `test:security`
"The owner's support desk".

**Live help** is screen sharing over WebRTC: the picture goes browser to
browser, and `crm_live_sessions` holds only the handshake (one SDP each way,
exchanged whole — no trickle) and who/when. Public side is `engage.php
live_*` (proved by `share_key`), business side `engagement.php live_*`
(workspace-checked; first `live_answer` wins in one UPDATE). ICE servers come
from `lib/liveHelp.ts` — STUN, plus Cloudflare TURN when `TURN_KEY_ID` /
`TURN_KEY_API_TOKEN` are set. `live_meet` is the fallback: a Google Meet made
now from the workspace's connected calendar. On this install's own origin the
widget sends the cookie placeholder, so a signed-in customer's request is
stamped `verified_email` from their session — never from the body. Viewing
only; nobody can click on the customer's machine, and the screens say so.
`npm run test:livehelp` drives two real browsers through a session.

**Chat is live both ways, by id and by cursor.** The widget polls `engage.php
poll` whenever a conversation exists (3 s open, 12 s closed, 30 s hidden,
stopped after 30 min idle) with the server's `cursor`; the inbox polls
`engagement.php inbox_sync` every 4 s while visible. Both re-read a 10 s
overlap and de-duplicate by message id — never count messages. Every message
bumps `crm_conversations.updated_at`; `last_visitor_at` / `agent_seen_at` make
"unread", and `needs_human_since` (set when a visitor is left waiting for a
person, cleared by a person's reply or "give back to AI") feeds the
dashboard's **Waiting for support** card and the nav badge (`support_waiting`,
shared through `services/supportPulse.ts`). **Pictures** in a chat
(`lib/chatFiles.ts`, table `crm_chat_files`, migration 0060) are held in D1
because there is no R2 binding: images only, sniffed from the bytes, ≤ 1.5 MB
after the browser shrinks them, rate-limited per conversation, served only to
a POST (visitor: conversation + key, never on an internal note; business:
workspace) with `nosniff` and a sandbox CSP. A picture never goes to the
assistant, which cannot see it — it marks the conversation as waiting for a
person. `npm run test:chatlive` (fresh D1, `BASE`/`PERSIST`).

**"Call us now"** (widget feature `voice`) is the same session with a
microphone and no screen: `crm_live_sessions.kind = 'voice'` (migration 0061).
It is a browser call — never call it a phone call. It rings for
`RING_SECONDS` (75, `lib/liveHelp.ts`): `live_poll` ends it as `expired` after
that and records `live.missed` (emailed), and `live_answer` refuses a rung-out
call even before any poll has closed it. `live_decline` ends it as `declined`.
Both caller screens then offer chat/ticket instead. The business is rung by
`LiveAlert` in `shared/HelpLauncher.tsx` (polls `live_waiting` every 5 s, only
while the page is visible) wherever they are; Answer goes to
`/engagement?tab=live&answer=<id>`, which joins it once. That poll also writes
`crm_live_presence` (≤ once a minute), which is the widget's `online` — `null`
for a widget offering neither call nor screen, so it claims nothing. Both ends
have the same sound controls (mute, told to the other side over the data
channel; volume; microphone via `replaceTrack`; speaker via `setSinkId`, not
drawn where unsupported; who is talking from `getStats` audio levels) —
`widget.js` `audioPanel`, `Engagement/LiveAudio.tsx`.

The widget's launcher reads "Help" (with a green dot only when `online`) and
opens a home panel listing exactly the enabled features (`homeOptions`: "Start
an online call", "Share your screen with us", "Live chat", "Report a problem",
"Submit a ticket", "Check ticket status", the booking link),
also read by the marketing-site teaser (`data-pc-teaser`, ≥720px wide): a
see-through frosted card above the launcher on **every page load** (closing it
hides it for that page only — nothing about a dismissal is remembered), back
when the widget is closed, its rows sliding in, the first icon breathing and
each icon in a small loop of its own — none of it under reduced motion.
The launcher itself has two looks: on the site (`data-pc-teaser`) the owner's
reference design — a pill of stacked frosted glass (five coloured sheet edges
underneath, cyan → white → orchid tint, dark text) with a milky glass lens
holding a drawn bloom (`bloomSvg`: violet petals behind magenta ones round a
glowing heart, each petal opening a beat after its neighbour, the two rings
turning slowly against each other); the tint drifts, a light passes over, the
pill floats, and the blur deepens while the page scrolls. In
the app it is plain and still, because a button moving in the corner all day
is an annoyance; `ProtectedCentralChat.appMode()` switches a widget loaded
signed out (the card goes too), and HelpLauncher calls it whenever somebody
is signed in. `CornerHelp` names the same options. The owner's photo and name are
per widget (`agent_name`; the photo via `engagement.php widget_avatar`,
checked by magic bytes, PNG/JPEG ≤256px, served at
`/api/widget-avatar.php?k=<random key>`, `lib/widgetAvatar.ts`) and reach the
public config as `agentName` / `agentAvatar` / `businessName`.
`npm run test:voicecall` (same arguments as `test:livehelp`, plus `PERSIST=`).

**The owner's help button answers about Protected Central itself**
(`lib/houseKnowledge.ts`, 2026-11-07). On the house widget only, `engage.php
send` uses the owner's attached agent or, with none, `HOUSE_AGENT`, and
passes `houseFacts(env)` to `think()` as PRODUCT FACTS: plans and AppSumo
tiers built from `effectivePlans` + `featureLines` (with the owner's
overrides), service prices from `offers.ts` only where `servicesPublic`, and
prose about what ships — never a copied number. A customer's widget never gets
them. It answers only once an AI key is set (Platform services); until then the
fallback names support@. Migration 0086 set the house widget to chat, ticket
and `meeting` with `booking_slug = 'strategy-call'` (call and screen share off,
the owner's request); widget.js names that option "Book a strategy call". Since 2026-11-15 the
facts also carry **WHERE THINGS ARE IN THE APP** (menu names and addresses —
what the floating Protron used to show on live) and the style rules send a
fault to "Report a problem"; widget.js turns http(s) addresses in a reply into
links (`linked`, text nodes only).

**It talks like a person, and never pretends to be one** (2026-11-08). The
house widget's config carries `natural: true` (a customer's widget never), and
widget.js then paces the chat: under each sent message one grey tick, two grey
after 1–2 s, two green 1–2 s later (`pacer`); a typing indicator that starts a
moment after and now and then stops and starts; each reply drawn only once it
has "taken" as long as its length (≈22 ms a character, 1.4–7 s) or at once if
the real answer was slower; a poll that sees the reply early is held so it is
drawn once, at the pace. The header says "Online" (the chat is answered at any
hour) and names the person only when `online` is true — presence written by
the owner's own visible pages (`live_waiting` marks it for the install owner
when their in_app widget offers chat). One note at the top says the assistant
replies first. Its replies come from module `house-support` → task `converse`
(Gemini Pro first, then Flash; strong OpenRouter families), temperature 0.7,
with `HOUSE_STYLE` (houseKnowledge.ts): plain chat voice, no bot phrases, one
concrete idea and usually one question, a strategy call or a ticket offered
when it would help. Rule 6 in agentBrain stays: asked, it says it is the
assistant. **Deliberate typos and claiming to be the owner were asked for and
not built** — deceptive to visitors, against bot-disclosure laws (California's
SB 1001 for sales chats), and the first thing a marketplace reviewer who
tests the help button would hold against the product. `test:chatlive` checks
the pacing in a browser.

## The owner's support desk — Customer Support → Customers (2026-11-25)

**Customer Engagement is called Customer Support** in the app (nav, header,
help texts, house knowledge); code, routes and `/engagement` keep the old
names. The marketing site and its recorded clips still say Customer
Engagement — change them with the site, not here.

`routes/supportDesk.ts` (`/api/support-desk.php`), `lib/supportDesk.ts`,
migration 0107, UI `Engagement/EngageCustomers.tsx` (tab shown to the install
owner only), `shared/SupportDesk.tsx` (mounted for everybody signed in),
`shared/CornerHelp.tsx` `NoticeItem`. `npm run test:supportdesk` (self-
contained: SMTP sink, fresh D1, wrangler `--test-scheduled`).

- **Online** = a heartbeat (`heartbeat`, every 60 s while a page is visible,
  customers only) in `crm_user_presence`; online if < 150 s old. A new visit
  (30 min gap) raises `customer.online` for the owner, at most every 6 h per
  person. Owner alerts are rows in `crm_owner_alerts` read by the owner's open
  app (`pulse`, every 30 s → toast + desktop Notification) and pushed to the
  phones registered on the owner's support workspace (`ownerAlert`).
- **Direct messages / call offers** are a conversation with **channel
  `direct`** in the owner's support workspace (`supportAccount`: the house
  widget's workspace, else the owner's oldest), so they are answered in the
  ordinary inbox. The customer sees them as `crm_notices` of kind `direct` /
  `call` (columns from 0107: `kind`, `conversation_id`, `ref`, `answer`) and
  answers from the corner card (`notice_reply` → visitor message, waiting for a
  person, `chat.message` push). `engagement.php reply` on a `direct`
  conversation writes the next card. A call offer is a Google Meet made now on
  the owner's connected calendar; "Join" tells the owner (`call.accepted`,
  rung as a call). **A conversation with an empty `visitor_key` is never the
  widget's**: engage.ts refuses an empty key matching an empty key.
- **Access to a customer's account — only with permission.** `crm_support_access`
  mode `assist`: the owner asks (1/2/4/8 h + reason) → email with a link
  (`/api/support-consent.php?t=<token>`, token stored hashed; **GET shows a
  page, only the button's POST acts** — mail scanners) and an in-app card
  (kind `access`) → approved → `active` until `expires_at`. **The gate is
  `workspaceAccess` → `supportGrantActive` (lib/db.ts)**: the install owner on
  a workspace owned by that customer, while an active row's `expires_at` is in
  the future — read from the clock, not the cron. Every route is covered by
  that one check; there is no other way in. Customer can end it (banner, the
  approval email's "End access now", `access_revoke`); owner can end it; the
  cron marks `expired`, lapses requests unanswered for 48 h, and emails
  "access has ended" once (`end_mailed`). The owner switches into the
  workspace through the switcher (`access_open`, `pc_support_visit`); the
  banner counts down and leaving/expiry removes that workspace and its keys
  from the browser (`leaveVisit`).
- **Read-only review** (`review`, reason required): `reviewSnapshot` reads
  the customer's workspaces directly (crm_data lists with samples, projects,
  mailboxes, sends, widgets, conversations, tickets, pages, domains), drops
  any column that looks like a secret (`SECRETISH`), writes nothing, never
  passes the gate, and is logged as a `review` row. Covered by Terms → Using
  the service properly and the Privacy/Trust wording (docs/SECURITY.md §7);
  the customer is not emailed (owner's choice, 2026-11-25).
- **Emails to customers by plan** (`broadcast_*`): segments from `segmentOf`
  — `appsumo` (crm_plans source) before `paid`/`trial`/`ended`/`other`
  (lib/trial.ts). Queued in `crm_support_broadcast_recipients`, sent 40 a
  tick by the cron from the install mailbox, three tries then `failed`.
  `marketing` carries the unsubscribe (`/api/support-unsub.php`, HMAC-signed,
  RFC 8058 header) and skips `crm_customer_optouts` at send time; `update`
  goes to everybody chosen. Optional in-app copy.
- **Unread-reply reminder** (`lib/unreadNudge.ts`, cron, gated 10 min): a
  person's reply (role `agent`, not internal) 2 h old, newer than
  `visitor_seen_at` (widget poll with `seen`), `last_visitor_at` and the last
  reminder — or for tickets `customer_seen_at` (ticket_status / my_tickets)
  and the customer's last message — gets one email from the workspace's
  mailbox with a 180-character preview and a link back (`#pc-chat` /
  `#pc-tickets` open the widget there). Nothing older than a week. On by
  default for the install owner's workspaces only (`crm_engage_settings
  .nudge_unread` NULL), a switch in Customer Support → Settings for others.

## Phone apps — two Capacitor shells around the live site

`mobile/` holds **Protected Central** (`customer/`, `com.protectedcentral.app`)
and **PC Support** (`support/`, `com.protectedcentral.support`), Android and
iPhone each; `mobile/README.md` for developers, `docs/MOBILE-APPS.md` for the
owner's store steps. Both load app.protectedcentral.com (`server.url`), so a
web release is in the apps at once and the cookie session stays same-origin.
They append `ProtectedCentralApp/1.0 (<customer|support>; <android|ios>[; push])`
to the user agent; `services/nativeApp.ts` reads it and **hides plan purchases**
(`canBuyPlans` — Apple 3.1.1 / Play billing), **hides Google sign-in** (Google
refuses web-view OAuth), and `shared/NativeBridge.tsx` registers for push and
opens the support app on the inbox. Never call the push plugin without
`; push`: Android's crashes the app without `google-services.json`
(`build.sh` adds the flag only when the file is there).
**Push** (`lib/push.ts`, `/api/push.php`, `crm_push_devices`, migration 0065):
iPhone straight to APNs (`APNS_KEY`/`APNS_KEY_ID`/`APNS_TEAM_ID`), Android via
FCM (`FCM_SERVICE_ACCOUNT`); calls, screen shares, escalated chats and tickets
from `recordEvent`, a visitor's message on a human-held chat from `engage.ts`
(one per two minutes per conversation); off and said so on Platform services
until the secrets are set. Native changes live in `mobile/native.mjs`
(idempotent — re-run after `npx cap add`); builds in
`.github/workflows/mobile.yml` (Android signed from `ANDROID_KEYSTORE_*`;
iPhone compiled unsigned, or archived and uploaded to TestFlight with the App
Store Connect key). Keys never enter the repository. `npm run test:push`
(pure, real signatures against mocks), `npm run test:nativeapp` (fresh D1).
**"No connection" (2026-12-05):** Capacitor's `server.errorPath` swapped in
`www/offline.html` for every failed main-frame load *and every 4xx/5xx*, so
the Android app said "No connection" while online. Android now has no
errorPath (`build.sh` deletes it from the synced config; the iPhone keeps
it) and its own client, `ShellWebViewClient.java`, set by the hand-written
`MainActivity.java` (`npx cap add` would overwrite it — restore from git):
an HTTP status never replaces the page; host lookup / connect / timeout with
Android reporting no validated network shows the offline page; anything else
is retried once, then the page says it "didn't load". The page prints
Android's code and the failing address (`?why=&code=&url=`) and logs
`PCShell` lines. A `testing` build has WebView debugging on (`chrome://inspect`).
A change here needs a new Android build; the web app does not.
**Downloads (2026-12-11, needs build 5):** a WebView saves nothing by
itself, so "Download PNG" did nothing in the app. `ShellDownloads.java`
(hand-written like `MainActivity`/`ShellWebViewClient`) adds
`window.PCShellFiles.save(base64, name, mime)` and a DownloadListener:
Android 10+ saves through MediaStore to Pictures or Downloads › Protected
Central (no storage permission); older phones, or a failed save, get the share
sheet through the manifest's FileProvider (cache-path); http(s) files go to
DownloadManager with that host's cookies. Only the app's own https pages may
save, 40 MB at most. The web side (`services/nativeDownloads.ts`, installed by
`NativeBridge`) hands every `<a download>` on a `blob:`/`data:` address to the
bridge at the click — callers revoke the address straight after `a.click()`,
so it wraps `HTMLAnchorElement.prototype.click` as well as listening for taps.
Nothing changes in a browser or in an app older than build 5. The Java was
compile-checked against the Android 14 API with Capacitor/androidx stubs; no
Android SDK here, so a phone build is the real test.

### OpenAI keys (2026-11-14)

Settings → Platform services → **OpenAI keys** (`OpenAiKeysPanel.tsx`,
routes/aikeys.ts `openai_status|openai_add_many|openai_remove|openai_clear|openai_test`,
owner only). Pasted in bulk: keys are pulled out of the paste (`sk-…`, not
`sk-or-`/`sk-ant-`), ≤ 50 a paste, ≤ 200 stored, each proved with a GET
`/v1/models` (five at a time) before it is kept, encrypted with the install
secret in `crm_openai_keys` (migration 0098) — **not** `crm_ai_keys`, whose
pool sends Gemini-shaped requests to every key. Results are reported by place
in the paste (#n), never by key; errors are scrubbed of anything `sk-…`.
Used only by `lib/openai.ts transcribeOpenAi`: intake.php `transcribe` asks
OpenAI first (model picked from the key's own list by `pickTranscriber` —
a full `…transcribe` before `-mini`, never diarise/realtime, Whisper last),
with the screen's `context` as the prompt; 429 rests a key 2 min, 401/403
30 min; all failing → the Gemini transcriber. Transcription works with OpenAI
keys alone (no Gemini key). Not shared testing ← live (LIVE_VAULT carries the
Google pool only). Tests: `test:aikeys` (OpenAI stand-in on `OPENAI_BASE`),
`test:forms`.


## The help button's size inside the app (2026-11-18)

Signed in, HelpLauncher adds `data-pc-app` to the widget script (and
`appMode()` does the same on a sign-in without reload): `public/widget.js`
draws the launcher as a small pill (34 px high, 12 px from the corner; icon
only under 760 px) so it no longer covers AI Autopilot's buttons. The
marketing site and customers' own sites keep the full-size launcher.

## Incoming webhooks and Google Sheets — leads in from other tools (2026-11-28)

Settings → **Webhooks & Sheets** (`WebhooksPanel.tsx`). Built for an AppSumo
Tier 2 agency whose chat inbox (AnyChat) writes leads to one Google Sheet per
client. Plan for what follows (REST API, outgoing webhooks, native Sheets sync):
`docs/audit/2026-11-28-api-subaccounts-ai-plan.md`.

- **The address** `POST /api/lead-webhook.php?key=phk_…`
  (`routes/leadWebhook.ts`) belongs to one business workspace. The key is
  stored only as a SHA-256 hash (`crm_inbound_hooks`, migration 0112), shown
  once by `create`/`rotate` and never again. "New address" is how to see it
  (and the Sheets script) again, and it kills the old one at once. The path
  contains "webhook" on purpose: `index.ts` gives it no cookie session and the
  testing lock lets it through (`stagingGate.ts`). Also accepted: an
  `X-Hook-Key` header or a Bearer header.
- **Body**: a JSON object, a list of up to 100, `{records|rows|data|leads|contacts: […]}`,
  or a form post. 256 KB at most, 120 requests a minute per address. Wrong
  keys are rate-limited per IP, and an ended trial gets 402. The answer lists
  `created / updated / refused` per record, so the sender's own log is useful.
- **Reading** (`lib/leadHook.ts`, pure, `npm run test:hooks`): flattened to
  dot paths, then a **mapping** chosen on the screen. Any target left on
  *Guess* is matched from the sender's field names (English, Spanish,
  Portuguese: `WhatsApp`, `Correo`, `Empresa`, `contact.phone_number`…), and
  `-` means *Not used*. Email or phone is required; without either a record is
  refused, naming the fields that arrived. Unmapped fields become custom
  fields unless switched off. The last record is kept (`sample`, 4 KB) so the
  screen can offer its field names and **Preview** it.
- **Writing**: straight into `crm_contacts` and `crm_pipelines` with
  `dataUpdate` (compare-and-swap). The browser three-way merges any save it
  made against an older copy (`mergeDoc.ts`), the same way the cron's contact
  changes reach it. This is unlike public captures, which wait in
  `crm_engage_people` for a browser to merge them, because these are the
  owner's own leads and they want them in the pipeline at 3am. Contacts are
  matched by email, then by phone (last 9 digits, so a country code on one
  side matches). A match is updated (what arrived replaces what was there;
  tags and custom fields are added to), so resending is harmless. A deal is
  added on the chosen stage for a new lead, or for a returning one with no
  open deal on that pipeline; it starts with the stage's playbook. Stamps:
  `source: 'Webhook: <name>'` and a `form_submitted` activity.
- **Log**: `crm_inbound_hook_log`, the newest 50 per address, shown under
  **Activity**.
- **Google Sheets**: `sheetsScript(address)` in `services/hooks.ts`, offered
  with the address. It is an Apps Script on a **5-minute timed trigger**, not
  onEdit/onChange, because rows another tool writes through Google's API fire
  neither. It sends rows past the last one sent, 100 at a time, with row 1 as
  the field names, and moves on only after a 200 or 400 (400 means every
  record in the batch was refused, so retrying would loop). It adds a sheet
  menu: send now / send every row again.
- Not yet: no automation trigger fires for a webhook lead (contacts created
  this way do not enrol "contact created" automations), and there is no meter
  — D1 writes are the only cost, and they are rate-limited.

Tests: `test:hooks` (pure), `test:hooks:e2e` (against `wrangler dev`),
`test:security` (cross-workspace), `test:forms` (`hook.name`).

## Telephony — AI phone calls on the workspace's own Twilio (2026-12-10)

A voice agent (Customer Support → Voice, `crm_voice_agents`) answers a Twilio
number and places calls, speaking with **Gemini Live** — the same model choice
(`liveModels`/`modelsFor`), key pool, voice (`VOICE`, Achird) and metering
cadence as Protron's live talk (`routes/live.ts`, whose upstream opener is
shared as `openLiveUpstream`). Held to the testing site by the `phone-calls`
flag (browser only; the server routes are metered, scoped and signed either way).

```
caller ⇄ Twilio ⇄ /api/voice-stream-webhook.php ⇄ Gemini BidiGenerateContent
```

| File | What |
|---|---|
| `lib/voice.ts` | `VoiceProvider` + `PROVIDERS = { twilio }`, `voiceStatus(env, accountId)` (per workspace now) |
| `lib/voiceTwilio.ts` | Twilio REST: list numbers, point a number here, place a call, redirect a live call |
| `lib/voiceCall.ts` | pure: stream token, TwiML, the call prompt, outcomes — `npm run test:voicecalls` |
| `lib/mulaw.ts` | pure: μ-law 8k → PCM16 16k (`MulawUp`), PCM16 24k → μ-law 8k (`MulawDown`), stateful across 20 ms frames |
| `routes/voiceCalls.ts` | the four routes below |
| `migrations/0113_voice_calls.sql` | `to_number`, `status`, `stream_at`, `ended_at`, `started_by`, `metered_min` on `crm_voice_sessions` |
| `src/components/Engagement/PhoneCalls.tsx` | number, webhook addresses, Call me to test, call log with transcripts |

**Routes** (`index.ts` ROUTES). The three Twilio ones contain `webhook` so the
testing site's lock and the cookie rewrite leave them alone:

- `POST /api/voice-webhook.php` — a call rang. Unsigned → 403. The number's
  claimants are every workspace with a `twilio` voice agent on it; the owner is
  the one whose auth token verifies `X-Twilio-Signature` (`inboundOwner` +
  `twilioSigned`, the SMS code). A draft agent, no `voice_minutes` left or no
  Google key → `<Say>` + `<Hangup/>` (never silence) and a `voice.refused`
  timeline event. Otherwise a `crm_voice_sessions` row and
  `<Connect><Stream url="wss://…/api/voice-stream-webhook.php"><Parameter name="t" …/>`.
- `GET /api/voice-stream-webhook.php` — the WebSocket. **Twilio drops query
  strings on stream URLs**, so the token comes in the `start` message's
  `customParameters.t`. It is `sessionId.exp.HMAC-SHA256(install secret
  voice_stream, sessionId+accountId+exp)`, 2 min inbound / 4 min outbound, and
  single-use: the stream stamps `stream_at` with `WHERE stream_at = ''`. The
  `start`'s CallSid must match the row and its AccountSid the workspace's
  Twilio. Nothing upstream is opened before that; no `start` in 10 s closes it.
- `POST /api/voice-status-webhook.php?a=<workspace>` — Twilio's completed /
  busy / no-answer report, signed with that workspace's token.
- `POST /api/voice.php` — session-authenticated (`workspaceAccess`):
  `status`, `numbers`, `connect_number` (sets VoiceUrl + StatusCallback on the
  number via the API after the screen confirms), `call`, `sessions`, `hangup`.
  The voice agent is looked up `WHERE id = ? AND account_id = ?` before
  anything else (covered by `test:security`).

**The bridge.** Caller audio is decoded and upsampled and sent to Gemini every
three frames (60 ms) as `realtimeInput.audio` `audio/pcm;rate=16000`. Gemini's
24 kHz audio is decimated to μ-law and sent as Twilio `media`; `interrupted`
sends Twilio `clear` so the caller can talk over it. The AI speaks first, from
an opening turn written on the server. Tools: `end_call` (a Twilio `mark` after
the goodbye; the line closes when Twilio says it has played, or after 10 s) and
`transfer_to_person` only when `transfer_to` is E.164 (the call is redirected
to `<Dial>`). Transcripts come from Gemini's own `inputTranscription` /
`outputTranscription` as "Caller:" / "Agent:" lines (40 KB max).

**The prompt** (`callPrompt`) is the voice agent plus its linked AI agent
(`agent_id` → `crm_ai_agents`: business description, personality,
instructions, fallback, hours) and up to ~9 KB of **published** knowledge
articles, with phone rules: short sentences, never invent prices or times, say
it is an AI, take a message. The caller's words are never in it.

**Outbound** (`voice.php` `call`): E.164; never a number in `crm_sms_optouts`;
only inside the linked AI agent's hours (`withinHours`); 20 calls an hour per
workspace (`rateLimit`); `voice_minutes` checked; a Google key present; then
the row is written and `startVoiceSession` → Twilio Calls API with inline
`Twiml` and a `completed` StatusCallback. Allowed for a draft agent (so the
owner can test before going live); a draft never answers inbound.

**Money.** Twilio's charges are on the customer's own Twilio bill. The AI is on
the operator: one `aiBudget` credit at connect and every 2 min, and the
`voice_minutes` monthly meter (`lib/allowances.ts`, group `Phone`) — checked
before ringing, the call capped at the minutes left (and 15 min), recorded once
per CallSid (`call:<CallSid>`, whole minutes started) by whichever of the
stream's end or Twilio's report settles it first (`settle()`). The same
`settle()` writes the duration/outcome, finds or makes the person by phone and
records a `voice.call` event on their timeline, once.

**Not done / untested**: no real Twilio call has been placed from this code
(no account in CI); audio recording is deliberately off (transcripts only); no
answering-machine detection (the journey's calls ask the model to notice one);
an ordinary call takes a message and books only as *The customer journey* says;
Twilio's signature on the WebSocket handshake is not checked (the token is).

### The customer journey — booking, the three-way call, the quotation (2026-12-24)

Customer Support → Voice → **Customer journey**, held by `phone-calls`. One
`crm_journeys` row per customer, ten steps (`steps` JSON: a step is set only
where it happens, by `markStep`).

| File | What |
|---|---|
| `lib/callJourney.ts`, `callScripts.ts`, `callSegments.ts` | pure: due times, who may be called, TwiML, sums, what counts as a yes, notes with a price only if it was said, the words and tools of each call, cutting audio. `npm run test:calljourney` |
| `lib/callGate.ts` | `checkCall` then `dialCall`: **every** outgoing call, the button's and the queue's. A journey call also needs consent for its purpose, not to be on `crm_rev_dnc`, a known time zone, and 08:00–21:00 there |
| `lib/callQueue.ts` | `crm_call_jobs`, the minute's run, retries, the three-way call's state, what happens after each call |
| `lib/callFlow.ts`, `callAfter.ts` | what each AI tool does; the listener that writes the notes |
| `lib/callLater.ts`, `callWrite.ts` | when the later calls are due; the first message |
| `lib/webLine.ts`, `webPhone.ts`, `routes/webPhone.ts` | web phones, on testing |
| `lib/serviceQuotes.ts` | the simple quotation (`crm_service_quotes`), its PDF, sending, accepting, the advance |
| `routes/callJourney.ts` | `/api/call-journey.php` (signed in), `/api/call-meeting-webhook.php` (Twilio, signed), `/api/service-quote.php` and the page `/sq/<token>` |
| `migrations/0126_call_journeys.sql` | the tables, and `purpose`, `journey_id`, `job_id`, `joined_at` on `crm_voice_sessions` |

**The queue.** `runCallQueue` runs from the every-minute cron in a `waitUntil`
of its own beside Video Studio's, polls for 57 seconds and places each call at
its second. One update claims a job. Over ten minutes late is `missed` and the
owner is told; it is never placed. A dropped line to Twilio is tried once more,
but not for a first sales call, which may have rung.

**The three-way call.** `connect_now` redirects the owner's call to
`<Start><Stream name="notes" track="both_tracks">` then a `<Dial><Conference>`;
the customer is joined to the same room with `endConferenceOnExit`. When they
leave, the owner's `<Dial action>` returns a new `<Connect><Stream>`: the AI is
back. If Twilio does not ask, the conference's participant-leave report
redirects the owner five seconds later; `crm_meetings.back_at` lets one win.
Each later stream has its own single-use row (`crm_call_streams`). The
listener drops everything until the customer has joined and agreed; on a no it
closes and nothing is sent anywhere. The meeting may last 60 minutes or the
minutes left, with a spoken warning before the end.

**Minutes.** The conversation is counted once, on the owner's leg. The
customer's leg counts only up to `joined_at`. Twilio bills both legs.

**Web phones** (`crm_journeys.line = 'web'`, testing only). For rehearsing
without a phone company: `lib/webPhone.ts` `CallLine`, a Durable Object per
journey, plays Twilio's part for two web pages (`routes/webPhone.ts`,
`/api/web-phone.php?t=<128-bit token>`, three days). It rings the page, carries
its μ-law sound, follows the same TwiML (`webLine.ts` `verbsOf`), joins the two
in a room and feeds the notes listener; the queue, words, tools, consent and
calling hours are the ones a phone call uses. It is always called a web phone,
in the log too (`channel = 'webphone'`): it proves the conversation, **not that
a telephone rings**. Bound as `CALL_LINES` in `env.staging` only; without the
binding nothing is offered. The page and `/api/service-quote.php` are let
through the testing lock (`stagingGate.ts`), as the other person has no
password. Texts to a web journey appear on its page (`textPerson`), with the
same consent to texts. A page that is off or busy is rung when it is back.

**The later calls** (`lib/callLater.ts`): a sent quotation is followed up after
1, 3 and 7 days and never once it is answered (`pointless`, checked again at
dialling); an agreed job (advance paid, or accepted with none) gets a call the
day before and an hour before 09:00 on the start day, and the owner is asked at
17:00 whether it is finished; that leads to the review call and, with consent
to sales calls, a monthly check-in that asks for new work and referrals. A
referred person is never called: they have agreed to nothing. **Call now** on
the journey makes a waiting call at once, through every check.

**The first message** (`lib/callWrite.ts`): drafted by the AI from the set-up,
read and sent by the owner's press, by email (`lib/deliver.ts`) and, with
consent, text.

**A yes.** `send_quotation` and agreeing to notes are checked against the
person's own transcribed words (`clearYes`); an unclear answer is asked again.
The words, who and when are kept in `crm_service_quotes.approval`.

**The money** goes to the workspace's own processor (`routes/storefront.ts`
`createPayLink`), from an order written from the stored quotation when the
button is pressed. `handleStorefrontWebhook` calls `advancePaid` on the one
delivery that moves the order.

**Vapi** cannot carry these calls: its documentation has no way to put two
people on one call, listen in silence and come back. The queue refuses a voice
agent on Vapi and says so.

**Tests.** `npm run test:calljourney` (pure) and `test:calljourney:e2e`
(real Worker and D1; stand-ins for Twilio, Gemini and Stripe through
`TWILIO_BASE`, `GEMINI_BASE`, `STRIPE_BASE`; about 30 s once `PC_CLEAN_DB`
names a migrated database).

**Not proven / not built:** no real phone has been through it. Nothing
queues the follow-ups on a quotation, the calls before arrival, "is the job
finished?" or the monthly check-in yet: their scripts and tools exist, their
schedules do not.

### Vapi — the second AI voice provider, on the install's account (2026-12-14)

`lib/voiceVapi.ts` (key, assistant body, reading Vapi's call), the `vapi`
entry in `lib/voice.ts` `PROVIDERS`, `routes/vapiWebhook.ts` (the webhook and
the voice screen's Vapi actions), migration 0122, `VapiKeyPanel.tsx`
(Platform services) and the Vapi block in `PhoneCalls.tsx`.
`npm run test:vapi` (wrangler :8876 against a stand-in for api.vapi.ai on
:8899 via `VAPI_BASE`) and `test:voicecalls`.

```
caller ⇄ Vapi (speech, model, telephony) ⇄ /api/vapi-webhook.php → settle() as for Twilio
```

- **Whose account**: Vapi has no sub-accounts, so the **install owner's**
  private key (`crm_install_providers` kind `vapi`, encrypted, never returned;
  `platform.php` `vapi_get` / `vapi_save` / `vapi_check`, owner only). The
  install pays Vapi for every minute, so each workspace's minutes go on its
  `voice_minutes` meter, checked before any call and recorded once per call
  (`call:<vapi call id>`). The **model** is the owner's ("provider/model" as
  Vapi lists it) — never written in code.
- **No public key is ever issued.** Vapi's public key lets a browser override
  an assistant, webhook address included. Every call is made by the server:
  outbound (`POST /call` with the agent's assistant and number), and the
  browser test as a server-made websocket call (`transport: vapi.websocket`)
  whose one-call socket the page talks to (`src/services/vapiTalk.ts`,
  `TalkToAgent.tsx`: mic, speaker, live captions). A Daily room link needs a
  public key — the real API refused it — and `@vapi-ai/web` is not used.
- **Saving the agent's form keeps its Vapi number** (`save_voice_agent`):
  only voice.php sets or leaves Vapi. The greeting, "I am an AI assistant" if
  it does not say so, and the notes notice are one `firstMessage`.
- **A voice agent on Vapi** (`vapi_sync`): one assistant per agent, the same
  `callPrompt` as Twilio calls (business, knowledge, phone rules, Urdu or
  English), **recording off** (`artifactPlan.recordingEnabled: false`),
  Gladia transcription on "automatic multiple languages", tools `endCall`,
  `take_message` (our webhook) and `transferCall` when the agent has an E.164
  transfer number, `maxDurationSeconds` 900, our webhook with the install's
  secret in `X-Vapi-Secret`, metadata naming the workspace.
- **Numbers**: `vapi_import_number` imports the workspace's Twilio number
  into Vapi (the screen asks first: Vapi re-points it); `vapi_free_number`
  buys a free Vapi number by US area code (US only, inbound only, a few per
  Vapi account); `vapi_use_twilio` moves the agent back (then "Use this
  number" re-points the Twilio number here). Numbers carry no assistant, so
  each inbound call asks us first (`assistant-request`): a draft agent or no
  minutes left gets a short spoken goodbye (a transient assistant), never
  silence; otherwise the session row is written and the assistant id returned.
- **The webhook** believes nothing without the secret; the end-of-call
  report and tool calls are then **read back** with `GET /call/{id}` and owned
  by the workspace whose assistant or number it is in our rows — never the
  message's `metadata`. Duration from Vapi's `startedAt`/`endedAt`, outcome
  from `endedReason`, transcript as Caller/Agent lines, then the shared
  `settle()` (meter, timeline, person). A call that is not ours records
  nothing. `status-update` moves the call log. Ending a call uses the call's
  `monitor.controlUrl` (`end-call`).
- **Not proved**: no real Vapi account was used; the request shapes come from
  Vapi's OpenAPI schema (2026-12-14). The first real call shows whether Vapi
  accepts the Gladia setting and the inline tools as written.

## WhatsApp Business — the official Cloud API, per workspace (2026-12-12)

In the incubator as `whatsapp` (testing only). `lib/whatsapp.ts`,
`routes/whatsapp.ts`, migration 0116, `npm run test:whatsapp` (self-contained,
wrangler :8871, plays Meta). Built for the construction plan
(`docs/CONSTRUCTION-PLAN.md`) but works for any workspace.

- **Only the official API.** Each workspace connects its own Meta app and
  number (Settings → Integrations → WhatsApp Business), so Meta bills the
  customer's account per message — no operator cost, so no allowance meter.
- **Secrets**: the access token and app secret are encrypted with the install
  key (`mailbox_key`, as SMS) and never returned; a blank box keeps the stored
  one; changing either, or the number id, clears `verified_at`. Nothing sends
  until **Check with Meta** has passed.
- **The webhook** `/api/whatsapp-webhook.php` (the name contains "webhook", so
  the raw body is untouched and the testing lock lets Meta through). GET answers
  Meta's subscription check only for a `pcwa_` verify token a workspace holds.
  POST is believed only when `X-Hub-Signature-256` verifies with the app secret
  of a workspace claiming the `phone_number_id`; every claimant is tried, so the
  one holding the secret owns the message (as SMS). Message ids dedupe Meta's
  retries. Each message: logged (`crm_whatsapp_messages`), the sender upserted
  as a contact (`leadHook.upsertContacts`, tag `whatsapp`), a deal on the stage
  the settings name (`addDeals`, one open deal per contact), and a `wa-<digits>`
  thread with `channel: 'whatsapp'` appended to `crm_conversations` by
  `dataUpdate`. Photos, documents and voice notes show as "[Sent a photo …]" —
  saving the media is not built yet.
- **Consent** (`crm_whatsapp_consent`): `replies` when they wrote first (replies
  allowed, marketing not), `in` only when somebody recorded where they agreed
  (`consent_set` needs a source) or they wrote START, `out` on STOP / "band
  karo" / بند کرو. Only START from the number lifts `out`.
- **Sending** (`send`, `send_template`): refused before Meta is called when the
  number is `out`; free text when the last inbound is older than 24 hours
  (`outside_window` — the Inbox then offers approved templates); a template
  not `APPROVED` in the synced list; a MARKETING template without `in`; a
  template missing a value. What is sent is logged and appended to the thread.
- **Not built yet**: the workflow node "Send WhatsApp template" (sequences),
  saving inbound media to the contact, and template creation from the app (do
  it in WhatsApp Manager, then Sync templates).

### WhatsApp calls — the AI voice agent on the WhatsApp number (2026-12-14)

`lib/waCalling.ts` (pure), `routes/whatsappCalls.ts` (actions on
`/api/whatsapp.php`: `calling_get`, `calling_enable`, `calling_disable`,
`call_permission_ask`, `call`), migration 0121, the SIP helpers at the end of
`lib/voiceTwilio.ts`. `npm run test:whatsapp` and `test:voicecalls`.

```
WhatsApp caller ⇄ Meta (SIP/TLS, SDES-SRTP, G.711) ⇄ Twilio SIP domain ⇄ /api/voice-webhook.php → the phone bridge above
```

- **Why SIP, not Meta's WebRTC**: a Worker cannot terminate WebRTC media;
  Twilio turns a SIP call into the Media Stream the bridge already speaks.
  Nothing in the bridge changed.
- **Switching on** (owner only): Meta `/settings` → calling + SIP to
  `pcwa-<random>.sip.twilio.com:5061`, SDES, `additional_codecs` PCMU/PCMA;
  then Meta's generated SIP password (`include_sip_credentials=true`, never
  stored here); then the Twilio SIP domain (Secure, voice URL and status
  callback ours) with one credential list holding that password. A failure
  after Meta switched on switches Meta back off.
- **Inbound**: the voice webhook sees `SipDomainSid`, finds the workspace by
  `crm_whatsapp_config.sip_domain_sid`, proves it with the Twilio signature as
  for a phone call, reads To/From from the SIP user parts (`sipUserNumber`; a
  WhatsApp user id instead of a number reads as withheld), and answers with the
  agent named in `call_agent_id`. Sessions carry `channel = 'whatsapp'`.
- **Logged** on the engagement timeline (as every call) and, for WhatsApp, on
  the CRM contact's activities (made if new) and each open deal's activity
  (`logCallOnCrm`, called from `settle`).
- **Language**: rule 9 of `callPrompt` — answer in the caller's language
  (Urdu, English or both), for every call.
- **Business calls**: Meta refuses without permission (error 138006), so it
  is checked here first. `call_permission_ask` sends the interactive request
  inside 24 hours or the named approved template (with its call-permission
  button) outside; Meta's one-a-day / two-a-week limit is enforced from the
  message log (`sent_by LIKE 'call request%'`). The answer arrives as an
  interactive `call_permission_reply` on the signed webhook →
  `crm_whatsapp_call_permissions` (granted 7 days or permanent, or declined).
  `call` places a Twilio call to `sip:+<n>@wa.meta.vc;transport=tls` with the
  business number and Meta's password as the SIP login, same stream token,
  meter, hours, STOP and rate limit as a phone call.
- **Not proved**: no real WhatsApp call has gone through this. Meta's SIP
  docs show a Twilio gateway in an example; whether Twilio accepts Meta's
  password as a credential (Twilio's password rules) and whether Meta accepts
  Twilio's From on business calls are the two things a first real call shows.
  The Twilio debugger says which.

## Customer Support — the chat code first, a section list on a phone (2026-12-11)

Build-4 audit: an owner looked for the chat widget code for over 90 s (Widgets
was the 11th of 13 tabs). Overview now opens with **Put chat on your website**
(`ChatOnSiteCard` in Engagement.tsx): with a chat window it shows the one line
to copy; with none, **Make my chat window** opens Widgets on a new one
(`?tab=widgets&new=1`, `EngageBuilder startNew`). On a phone (`usePhone`) the
tab row is a **Section** list instead of a row that scrolled out of sight.
"Getting this working" shows no count until its first read (it said "0 of 0").
Conversations: **Close** marks the row CLOSED at once, puts the thread away and
says so; an open closed thread says "Closed".
