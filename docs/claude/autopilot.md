<!-- Moved from CLAUDE.md, word for word: read this before working on ai autopilot: the execution layer, workflows, and the new business workspace wizard. -->

## Autopilot — the execution layer

`worker/src/autopilotTick.ts` drives the modules; `lib/autopilotPlan.ts` decides
what to drive. The planner is pure and takes a `Workspace` snapshot, which is
why it can be tested without a database — keep it that way.

**Customers call a project a "business workspace"** (the owner's word: each
project is a business). In user-facing text — labels, toasts, refusals,
emails — it is "business workspace" mid-sentence, "Business Workspace(s)" in
titles, tabs and buttons, and the collection is **AI Autopilot Business
Workspaces**. Never a bare "workspace": that already means the customer's
account (the switcher, sub-accounts), so a sentence naming both is reworded
("That business workspace is not one of yours."). Code, types, routes
(`/autopilot?project=`), API actions (`save_project`), tables and test ids
keep "project"; so does a video project in AI Video Studio, and the nav's
`aka` keeps "project(s)" so search still finds it.

- **`effect` is its own column, not `detail`.** `detail` is what happened,
  written at the end. They were once the same column, and approving an action
  erased what it was supposed to do; the tick then did nothing and marked it
  **Done**.
- **An `observe` action has nothing to carry out.** Sending one through the
  execution pass marks it Done, which reads as though Autopilot fixed the thing
  it was warning about.
- **Dedupe is "is there an open action with this summary".** That is right for a
  standing condition and wrong for a one-off act against one record — an order
  is still unpaid tomorrow. Those markers live on the record (`chased_at`,
  `thanked_at` on `crm_orders`), stamped only after the act succeeds.
- Guardrails (`'off' | 'approval' | 'on'`) decide whether an action waits for a
  person. `'approval'` is the default for anything that sends. The wizard sets
  them from the capabilities somebody picked (`guardrailsFor` in
  `src/services/projects.ts`) and sets everything unpicked to `'off'` — a
  project must not hold a permission its owner never saw. `kind` is derived the
  same way rather than asked, because it is the server's contract, not a
  question a customer can answer.
- **Projects keep the order the customer set.** `crm_projects.position`
  (migration 0071; 1 is the top): `save_project` gives a new one the
  workspace's lowest − 1, so it lands **on top**, and an edit never moves
  it; `reorder_projects` takes the whole order and refuses any id not this
  workspace's. Every list of projects (`listProjects`, revenue, the client
  portal) reads `ORDER BY position, created_at, id`. The board's divider line
  over each project carries Move up / Move down (optimistic, put back with the
  reason on refusal, then `refreshPulse`).
- **`autopilotPulse.ts` is the one reader of the board on the client.** The
  dashboard panel and the nav diagram both want it at once; without the shared
  cache each mounts its own fetch and the same question is asked four times a
  minute for an answer that changes every five. It keeps `unreadable` as its own
  state — "no projects" and "could not ask" look identical in a zero, and only
  one of them means the customer has nothing set up.

- **An action is claimed before it is carried out** (audit F-1): `UPDATE …
  SET status='running' WHERE id=? AND status='pending'`, and only the tick
  whose update changed the row acts. A row left `running` for 20 minutes (a
  tick that died) is closed as `failed`, never put back to pending — it may
  already have sent.
- **Every server AI path asks `aiBudget()` first** (audit F-3): Autopilot's
  writes (`carryOutWrite`), scheduled agents and Repurpose (`projectAgents.ts`),
  the board's starter tasks (`projectPipeline.ts`), the wizard (`intake.ts`),
  inbox replies (per drafted message, not per tick), form triage
  (`engageDispatch.ts`, a held workspace skipped for the tick) and the public
  chat (`agentBrain.ts`, whose visitor sees the human fallback, never the
  budget sentence). Refused work is skipped or held with the reason recorded.
- **Sequence steps are saved after each send** (audit E-6): `runAccount` in
  `scheduled.ts` writes the enrolments as soon as a step advances, so a throw
  later in the run cannot send the same step again next tick.

## AI when the keys run out (2026-11, after AppSumo's review)

- **`withFailover` (lib/aiPool.ts)** skips resting keys while a live key is
  left (resting ones only when every live key could not do the work, two at
  most), stops starting keys after ~100 s, and with every key failed answers
  the caller's `exhausted` value — `AI_BUSY` (lib/ai.ts): "on our side, not
  yours", never a provider or "add a key". It used to return the *last* key's
  sentence, so OpenRouter-last showed "Searching the web needs a Google AI
  key" to a customer whose Google keys were out of quota. The owner is mailed
  (lib/aiAlert.ts, every 6 h at most) and Platform services' AI row reads live
  key health.
- **Switching before the limit**: `nearDailyLimit` (lib/aiUsage.ts) puts a key
  at 90% of its free day behind the keys with room (Google ↔ OpenRouter); a key
  that answered past the free figure is paid and never demoted.
- **No charge for nothing**: `aiRefund` gives back the unit `aiBudget` took when
  the call failed (agents, Autopilot writes, triage, replies, the wizard).
  **A job finishes past the allowance**: `aiJob` (src/lib/gemini.ts) /
  `job` on ai.php and intake.php (lib/aiJobs.ts, 45 min, 80 calls) — the screen
  says the credits ran out afterwards (`creditsOut`).
- **Models by what the key answers** (`freeFirst`, lib/aiUsage.ts): the live
  free key was refused (429, "limit: 0") on every newest Flash and answered
  only on Flash-Lite; chains now put models proven on that key this week
  first, never-tried next, a proven model from outside the task's chain as a
  last resort, and refused ones last. `researchOnce` walks on past a 429.
- **Every free model on the key** (AI Studio's table, 2026-11-11: Flash 20 a
  day, Flash-Lite 500 per version, Gemma 4 14,400, Pro none, search
  grounding only on Gemini 2/2.5): `chainFor` takes each tier's newest, then
  two older versions, then Gemma (`isGemma`/`forGemma`/`jsonOnly` in lib/ai.ts
  — no JSON mode or system instruction; a Gemma 400 moves on). Research tries
  Gemini 2.x first (`researchModels`). The voice rotates over every TTS model
  (`speechModels`, routes/protron.ts). Free figures per model in `FREE_DEFAULTS`
  (an owner's saved `ai_free_limits` overrides them).
- Web research: OpenRouter's `web` plugin when Google cannot; with no key able
  to search, a blog step writes from the profile around the question and says
  so (`fallbackNote`).
- Inbox replies run for every running project's workspace, not only those
  with their own key (replyTick.ts).

## Blog posts: structure, free photos, WordPress (2026-11-15)

- **Structure** (`blogPostPrompt` in lib/autopilotWrite.ts; the browser writer
  in services/blogWriter.ts carries the same rules): title under 60 characters
  with the main phrase, `metaDescription` 140-160, an opening that answers the
  search in two or three sentences, `##`/`###` sections, short paragraphs and
  lists, `## Key takeaways`, `## Frequently asked questions` (3-4 `###`
  questions; omitted for the `qa` shape), a closing next step. **No figures**:
  statistics, percentages, studies, quotes, prices only when the brand block has
  them — the owner's complaint. `AI_TELLS` names the banned phrases.
- **Pictures, zero AI calls** (lib/blogPictures.ts): the writer returns 2-3
  `imageQueries`; `illustratePost` searches Openverse (lib/freePhotos.ts, the
  same CC0/PDM rule and `OPENVERSE_BASE` as media.ts `photo_search`), keeps a
  cover and up to two inline photos (stored on the post as `images`, served at
  `${APP_ORIGIN}/api/media.php?photo=<id>`), and puts the inline ones after the
  first paragraph under an H2 — never under takeaways or the FAQ — with a credit
  line. Openverse down or empty: the post is saved without pictures and the
  run's detail says why. /blog-automation's draft preview shows them.
- **WordPress** (`sendPicturesToWordPress`, lib/publishTarget.ts, used by both
  `publishPost` and blog-publish.php): each picture of ours (data URL or
  media.php photo) is uploaded to `/wp/v2/media` with its alt text, the cover
  becomes `featured_media`, the post's `src` points at WordPress's copy. A
  re-publish finds the copy by a hash in the filename. A refused upload never
  fails the post — it is reported as partial. The export bundle already writes
  images as files. Tests: `test:blogimages`, `test:blogpublish`.

## The 12-Month Marketing Plan

The dashboard's **Start AI setup** opens `/autopilot?new=1&solution=marketing-plan`
(the old dashboard OnboardingWizard is no longer mounted). The solution builds
social, blog and a monthly four-email campaign agent. The build's `year` step
calls intake.php `plan_year` (one bounded call): a plan written for the
business, or **`UNIVERSAL_YEAR`** (lib/marketingYear.ts, the ready-made plan
any business fits, re-exported as services/marketingYear.ts) **labelled with
the reason** — never passed off as AI. The plan is stored on the brief
(`brief.year`, shown by `YearPlan` on the Overview with **Write my plan**) and
on each agent step as `monthPlan`; `monthThemeOf` gives the agents this
month's theme. `save_year` (projects.php) replaces both at once and is in
`test:security`. **The dashboard card reads plans from the business
workspaces** (`fetchBoard`, `brief.year`), one row each with its own Open —
it used to read one browser slot (`crm_year_plan`, now removed on load) that
outlived a deleted workspace and was overwritten by a second company's plan.
With none it is the ready-made prompt "Build a 12-month marketing plan for any
of your businesses"; the wizard asks which company. A `?project=` link to a
deleted workspace says so on the board (ProjectBoard `gone`). Template content from the legacy monthly pipeline
(contentGen.ts) carries `templateNote` and is never auto-approved.

## A project's workflows

**No Workflows tab (2026-11-13).** The Overview carries the workflows in full
— Create workflow, Build from scratch, Connect Prospect Search and each
workflow drawn as its canvas (`workflowsPanel` in ProjectCard.tsx, passed to
ProjectOverview as `workflows`). `?tab=workflows` and every old
`setTab('workflows')` land on the Overview. **Board and wizard keys are
`board-N` / `wizard-N`**: both were plain counters from 0 on sibling
elements, and the duplicate key "0" left stale boards on the page after a
build (the owner's screenshot); keep keyed siblings in distinct namespaces.

**Each prospect's progress on the Overview (2026-12-24, owner's brief).**
`WorkspaceProgress.tsx` + `worker/src/lib/prospectProgress.ts`
(`finders.php` actions `progress`, `progress_live`, `progress_one`): calls
going on now, totals, how many reached each of the ten journey steps, and under
every workflow's diagram its prospects, booked ones first. Rules worth keeping:
- **Nothing keeps a score.** Every number is read from the rows that made it
  (delivery log, hosted mail, reply drafts, calls, quotations); a step nobody
  recorded is not ticked. Rehearsals (`demo`) never count.
- **The delivery log lives 30 days**, so `dropSends` (`lib/deliveryLog.ts`)
  counts a prospect's sends into `crm_email_totals` in the same batch as it
  deletes them. Delete from that log any other way and "emails sent" falls.
- **A journey finds its prospect** by `crm_journeys.prospect_id` ("They agreed
  to a call" on the Overview), else by email or phone at read time. It is not
  written back: two business workspaces may both have found the same business.
- **One person, one place**: the workflow that wrote to them last, else the one
  they wait in, else the one that found them. People given to a workflow from a
  list show as `run:<contact id>`.
- "Reply needs you" is a reply draft waiting for a yes, not an unread message:
  nothing marks a hosted message read.
- The whole reading runs every 3 minutes and looks at 600 prospects; only
  `progress_live` (one small query) runs every 10 seconds. D1 bills by row.
`npm run test:progress`, `npm run test:progress:e2e`.


**The AI auto-optimisation strip (2026-11-20).** Above each workflow's canvas
and above the Prospects tab's sources, `AutoOptimiseAgent.tsx` shows Protron
watching, with only real numbers: per workflow, `workflows` returns `watch`
(14-day sends/failures from `crm_delivery_log` by `source_id`, and the last
`crm_protron_alerts` flag) beside `runCounts`; the Prospects strip reads the
finder overview (today's searches/reads/additions against limits, rotation,
last step). Its sentences restate `protronJudge.ts`'s `WATCH` thresholds —
change both together. Off or paused, it says it is not watching. "Review it
with Protron" opens the chat with the request written; nothing changes until
approved.

`Autopilot/WorkflowCanvas.tsx` draws each workflow as fixed-size boxes and an
SVG layer of links, in the owner's reference video's look
(`workflowGlass.css`): cards of stacked frosted glass (the sheets are stepped
shadows, so the size the connectors are computed from never changes) with a
title tab naming the step's kind and holding its pen, on a dotted, softly lit
ground, joined by thin blue threads with a soft glow — a soft S inside the
gap when a link changes row, a rounded corner on a No branch (pink), branch
labels as small glass chips. The gallery's compact previews keep their plain
cards. Positions come from `layout()` in `workflowNodes.ts`: Yes carries the
spine, every No gets a row of its own, and a row's forks are laid out from the
right, each with all its own branches first — so a No line dropping down its
condition's column never passes behind another step (`test:nodes` checks it
for every template).

## What a new project decides, and where

The wizard is `src/components/Autopilot/NewProject.tsx`. Since 2026-11-11 it
opens on **Protron's screens** (company name → ready-made solutions, several at
once → a short interview → an instruction the customer approves), which then
feed the same box and Understand step — see `docs/claude/protron.md`. After
that: **describe → understand
→ only the questions still missing → blueprint (editable by sentence or voice)
→ connections → review → build**. `docs/AUTOPILOT-NEW-PROJECT.md` has the audit
of the fixed six-step wizard it replaced and why that one asked every project
about mailboxes. The judgement lives in pure modules:

- **`services/projectSolutions.ts`** — the solution catalogue (Social Media
  Growth, E-commerce Store, …), one shared **question bank**, and a `build` per
  solution that turns answers into workflows. **Every workflow it draws must be
  one the engine runs today** — agent graphs (`projectAgents.ts`) or contact
  graphs (`automationEngine.ts`). Anything asked for beyond that goes in
  `manual` or `limits`, never into a workflow that quietly does nothing.
- **`services/projectIntake.ts`** — matching a sentence to solutions,
  extracting what the prompt/files/workspace already answer, choosing the open
  questions, building the blueprint, and `parseEdit` for the commonest blueprint
  edits. The blueprint is a pure function of `IntakeState`; an edit — by the AI
  (`/api/intake.php` `refine`) or by `parseEdit` — changes the *answers* and the
  blueprint is rebuilt. Never let an edit write workflows directly.
  `npm run test:intake` covers the seven specified requests.
- **`worker/src/routes/intake.ts`** — `understand` (prompt + inline images/PDFs
  + up to three pages, on the operator's Gemini key), `refine`, `transcribe`.
  With no AI it answers `code: 'no_ai'` and the wizard says it matched words
  instead. Everything the model returns is checked against the catalogue the
  client sent.
- **`services/sendingPlan.ts`** — how much infrastructure a target needs, and
  what it might return. **`listKind` is the distinction everything turns on:**
  writing to people who asked to hear from you is one address on the domain they
  recognise, and writing to strangers is a pool of lookalikes. Recommending a
  pool to a shop would be selling it twenty-odd domains it does not need.
  Outcomes are ranges, always, and labelled as assumptions.
- **`services/launchPlan.ts`** — the build order per trade, still used where a
  trade is known; the new wizard's set-up steps become `launchSteps` the same way.

**Which business, and what trade (audit H2/H7, 2026-11-17).** A profile on
file is reused only when the request points at it (`reusablePortfolio`: its
website, its name, or no name and no different trade) — "the only profile
there is" gave an agency's second business the first one's name, voice and
logo. Otherwise the business question is asked with the profiles offered and
the named business ready in "Type it in"; only a reused profile is sent to
`understand`. Beside a trade (`tradeIn`), "homeowners / property managers /
landlords" are its customers: the keyword match strips them, `tradeSafeKeys`
turns the AI's `real-estate` into `lead-generation`, and `businessTypesFor`
keeps people out of the finder's kinds of business (property management
companies instead). A realtor still says "realtor"/"estate agent".
The pipeline's setup card sits in its own "Setting up" stage, its sub-tasks
carry the stage beside the title, and account-level chores (mailbox, sending
domain, payments, calendar, texting number) are listed once per account
(`projectPipeline.ts`).

**`crm_projects.brief`** holds the approved blueprint and is shown on the
project's Overview. The server reads two fields of it. **`plannerChannels`**,
which `planNext` uses to drop plays in other channels — every play carries
`channels`. `null` (every project older than the brief) plans exactly as
before; `[]` means the project's own workflows do all the work. A project built
from the wizard is `general` far more often now, so without this a social-only
project would be planned email sequences and a "no mailbox" error. And
**`design.page`**, the layout and colours the planner's website and funnel plays
build in (`pageDesignOf` in `lib/designLayouts.ts`); absent, pages come out as
they always did.

**Design** — `services/designOptions.ts` is the catalogue (layouts per kind,
themes, `resolveTheme`); `lib/designLayouts.ts` on the Worker draws it (posts,
pages, email frames, article shapes). Design questions are not in any solution's
list: `designQuestions` adds them from the workflows the answers would build, so
a layout is only asked for something the project makes. Themes are resolved to
colours on the client and sent as colours — one palette table — and the text
colour is always computed from the background. `npm run test:design` fails if
the client offers a layout the server cannot draw. The logo lives on the
portfolio (`profile.logoUrl`, a ≤320px PNG made in the browser); posts and
emails carry a **signed** `/api/logo.php` address instead of the data URL.

**Pages start from a real template.** When a project builds pages,
`designQuestions` adds `pageTemplate`: a gallery of the Websites/Funnels
catalogue (`shared/pageTemplates.ts`) rendered by the builders' own renderer in
the client's name and theme colour (`buildTemplatePages(meta, ctx, { brand:
true })`). The pick is built by the wizard as a draft through `addWebsite` /
`addFunnel`; the planner only builds a page for a workspace with none, so it
does not add a second. `ai` falls back to the `pageLayout` question and the
planner's page. The blueprint shows `ResultPreview` — posts, the page, the
first email's opening — drawn from what the wizard knows, no AI call, and
labelled as a preview. T9 in `test:wizard` covers it. Each gallery card has
a **Preview** button (`newProject/TemplatePagePreview.tsx`, CSS in
`templatePreview.css`; not the workflow `Autopilot/TemplatePreviewModal.tsx`):
an aria-modal near-full-screen view (the whole screen on a phone) of every
step or page through the blueprint's `FitPage`, ←/→ and arrow buttons between
steps, ↑/↓ scroll, Esc closes without closing the wizard, a desktop/phone
width toggle, and **Use this design**. Template blocks carry
`settings.look: 'modern'` (set in `blk()`), which BlockRender draws as
`modernBlock` (layout in `shared/blockModern.css`, sized by container query
so a 390-wide preview reflows): inset rounded mesh hero, pill nav, glassy
cards, pill buttons. Pages without `look` keep the old drawing. The
templates' reviews are labelled placeholder slots (`placeholder: true`) and
the band under the hero is "How it works", not invented figures. The
builders' editing canvases have their own renderer copies and do not show
the modern look. Page previews carry `data-noinvert` so dark mode does not
show them in negative.

**Every question helps.** *Here's what I understood* (`Understanding.tsx`)
has no solution dropdown: a correction box (`data-field="intake.correction"`)
sends the customer's words to `refine` (which may now return a `summary`),
and with no AI — or no change — the request is read again with the
correction appended; the ready-made solutions are one fold away. Typed
questions (audience, offer, kinds of business, places, topics, feel) show
**suggestions** (`newProject/Suggest.tsx`): the trade's offline ideas at once
(`services/answerIdeas.ts`, pure — a med spa is never offered "Amazon
sellers"), replaced by the AI's for this business when `/api/intake.php`
`suggest` answers (own allowance, 120/h); multi-select chips, free text, and
**Let AI decide**, which says why. "Find new ones for me every day" is the
lit, recommended contact source. Leaving the finder's last question stops on
**`FirstLeads.tsx`**: a live directory search, websites read, addresses
checked — the finder's own steps — with a box to correct who it looks for
(`refine` limited to `prospectTrades`/`prospectPlaces`, else `parseAsk`).
Nothing is saved there; the built finder starts with the same search.
The logo found on a site is approved with **Use this logo** (on the business
screen and the logo screen, preview 220×140). The colours screen adds a
**background picture** for the page (projects with a page only): a stock
photo for the trade (`stockPhotoFor`, Unsplash ids checked by eye), the
customer's own (`photoFromFile`, ≤1600px JPEG), or none — laid under a tint
in the first hero (`BrandContext.heroImage`, `withHeroImage`). The pages
question is **"Do you want a website or a funnel?"**: a funnel is
recommended (always when they already have a site), a website second, or
`none`, which also drops the planner's `site` play. Ten newer themes; email
layouts `photo` (the stock photo, `emailImage`), `video` (a YouTube link's
thumbnail and play button) and `card`, drawn by `wrapEmail`.

**Round two.** Choice questions with no fixed default get **Let AI decide**
too (`isOpenChoice` in Suggest.tsx: the AI picks one of the question's own
options through `suggest`, which now refuses anything else; offline, the option
the request's words point to — filler words ignored — and never a contact list
the workspace does not have). First leads carry what each business says it
does (`about`, its page description or first real sentence, from
`findContacts` — never model-written). The understood screen offers add-ons —
daily social posts and SEO blog (whose line says feeds and YouTube channels
can be connected, each new article or video becoming a post — `blogSource`
rss/youtube) — each adding its solution. "AI Shorts from your videos" was
taken out of the add-ons by the owner on 2026-11-12. Every workflow on the
blueprint and on the finished build shows its **steps, open, in one row that
scrolls sideways** (`newProject/WorkflowStrip.tsx`, using `lookFor` /
`nodeDetail` so the strip and the canvas describe a step the same way). On
the business question, the new sources (Read my website / Upload a company
profile / Type it in) are `.np-src` — dashed, one colour each — apart from the
businesses already in Protected Central; while a site is read, the spinner
sits beside the website box's NEEDED tag. The
blueprint shows the page at full width (`BlueprintPreviews.tsx`: step tabs,
scrollable, full screen) and every email whole with sample merge values. The
plan's allowance is asked on the blueprint (a warning while a workflow can
still be removed) and again before the build writes anything
(`checkAllowance` for `autopilot_projects` and `workflows_per_project`).

**Researched emails** (`emailStyle`, group "How each email is written",
asked whenever a project sends email; default `researched`). The brief
carries `emailStyle`; the planner's sequences (`withResearch`) and the
wizard's follow-up workflow then open with `{{personalOpener}}` and
`{{theirChallenge}}`, written at send time from the prospect's own website
(`lib/prospectResearch.ts`: `readSite`, the operator's AI after `aiBudget`,
`cleanResearch` strips links, merge fields and pretend relationships;
`crm_email_research`, migration 0072, 30 days per address). Nothing specific
found, no site, a webmail address or no AI → both empty, and `personalise`
drops their lines, so the email reads as written. Social media is never read.
Replies to an enquiry never carry it. `npm run test:emailstyle` (pure).

The build (`newProject/buildRunner.ts`) performs real operations and the bar is
their weighted share. Content-agent workflows (scheduled, only `ai` steps,
nothing that sends) are switched on because the customer approved a blueprint
saying they run; anything that emails or texts stays a draft.

**Voice** is `components/Autopilot/voice/`: a 16 kHz WAV of the whole take
sent to `transcribe` for the text that goes in the box, and the browser
recogniser (told the customer's real locale, restarted across pauses) kept
only as the fallback text. **Its words are not shown while somebody speaks** —
they trailed the voice by a second or more and read as a broken recording.
Listening is shown by `VoiceBars.tsx` instead: bars drawn from the real level
of the same stream (`meter`, a ref written by the hook's frame loop, never
React state), a recording light and a clock; under reduced motion, one level
meter with no transition. AI Prospecting's `MicButton` holds five of the bars.
The text is always put in the box for review — never submitted.

The launch plan is **sent** with `saveProject` rather than recomputed on the
server, and becomes the checklist on the project's first card — so the board
cannot say something the screen the customer agreed to did not. Two
implementations of that list would drift the first time either changed.

**The AI key is the operator's — and there may be several.** `loadAiKey` tries the workspace's own key, then
the install's, then `env.AI_API_KEY`. The install's keys are a pool
(`lib/aiPool.ts`): the installation key, the owner's main key (the **Main AI key** card on Platform
services, `AiEngineCard.tsx` — no longer a Settings tab: customers are never asked
for a key), then the
owner's backups (Settings → Platform services → **AI keys**, `routes/aikeys.ts`,
table `crm_ai_keys`, migration 0059), then `AI_API_KEY`. `loadAiKey` returns the
first and files the rest under it; `askGemini*`, `researchWeb` and `/api/ai.php`
go through `withFailover`, which retries the same request on the next key when
the failure is the key's (429, 401/403, invalid/blocked/disabled key, 5xx, no
answer) and not when it is the request's (a plain 400). A failed key rests
(`crm_ai_key_health.cooldown_until`: 2 min rate limit, 1 h daily quota, 30 min
refusal) and goes to the back. Any new direct Gemini call must go through
`withFailover` too, or it skips the pool. **Key shape is not checked** (2026-11-16):
AI Studio issues `AQ.…` keys beside `AIza…`, and the AI keys card refused them by
prefix — `routes/aikeys.ts` now refuses only what cannot be a key (spaces, too
short, OpenAI/Anthropic keys) and lets Google's ListModels answer decide; up to 50
backups, several pasted at once (results by line, never by key). **Every Gemini
request sends the key in the `x-goog-api-key` header** (`googleHeaders`, lib/ai.ts),
never `?key=` — the documented way for both shapes, and out of logged URLs; test
mocks read the header first (only Live's WebSocket still uses `?key=`). Each answer's
time is recorded (`crm_ai_usage.ms_total`, migration 0101) and **AI keys — live** at
the top of AI & cloud usage (`AiKeyMonitor.tsx`, `platform.php usage_live`, polled
every 15 s) shows each key's state (answering / resting until / refusing), today's
calls, refusals and average reply time. Keys are still tried **in order**, one by one
as each hits its limit — a round-robin was tried and dropped: it made the owner's
order arrows meaningless and the failover tests non-deterministic. **OpenRouter keys** (`sk-or-…`, 2026-11,
`lib/openrouter.ts`) sit in the same pool — a backup key on the AI keys card, or
the `OPENROUTER_API_KEY` secret (after `AI_API_KEY`). A call that reaches one is
turned into a chat completion on OpenRouter's **free** models (read from its
`/models` list, ranked by family — Gemma, Nemotron Super/Ultra, DeepSeek … —
never classifiers/code/music; a model that refuses the key is skipped for 6 h;
`openrouter/free` last) and answered in Gemini's shape, so callers and the
browser are unchanged. Images and PDFs go along; audio and web search answer
status −2 (`CANNOT`: next key, no rest). Free tier ≈ 50 requests/day (1,000 with
$10 credit): keep it below a Google key. Tested live 2026-11-02: JSON in ~2 s,
a mail-settings screenshot read exactly; `test:aikeys` mocks it at
`OPENROUTER_BASE`. `npm run test:aikeys` (self-contained:
Gemini mock on :8833 via `GEMINI_BASE`, wrangler :8822, fresh D1). Customers are not asked for one, and the
capability `needs` strings stopped mentioning it in the same commit that added
the fallback — removing the ask before supplying the thing would have been a
promise the product could not keep.

## Page addresses and the live check of 2026-11-18

- **`/s/<company>/<page>`.** The wizard asks `urlName` ("A short name for
  your page addresses") on the website/funnel screen whenever a page is being
  made, prefilled from the business name (`services/pageAddress.ts`
  `suggestUrlName`: "Lone Star Electric LLC" → `lone-star`). The build stamps
  it on the Website/Funnel (`urlName`) and remembers it (`crm_page_brand`); the
  publish panel (`shared/PublishControl.tsx`) shows `…/s/[name]/[page]`, refuses
  a blank name, and can move a live page (the old link stops). The Worker
  (`routes/published.ts`) keeps each name to the first account
  (`crm_page_brands`, migration 0103), refuses names that read as ours, and
  `get` tries `brand/page` then the first part, so older one-part addresses
  still work. `/s/<slug>` remains the prefix — a bare `/<company>` would
  collide with app routes.
- **Chat layout.** In the talk step the card has one height
  (`.np-card[data-chat='1']`); the title, composer and notes hold still and
  only `.np-chat-log` scrolls (newProject.css).
- **Trades.** `answerIdeas.ts` lists home services before real estate and
  real estate no longer matches a bare "property" — an electrician got
  "What your home is worth this month" from his own site's "homes and
  properties".
- **Interview robustness.** A truncated or newline-broken AI answer keeps its
  `reply` (`partialReply`) instead of "The AI answer could not be read"; "I
  run X" is not the name (`withoutOpener`); each recommendation is offered
  once; "find leads daily" is not an audience; texts are inferred only from a
  real ask; "No website or funnel" removes page outputs; "Next: N short steps
  of questions" counts screens, matching "1 OF N".
- **Not done:** "Email past customers a monthly maintenance reminder" still
  maps to Customer Reactivation (tag-triggered). A recurring monthly email to
  existing customers needs a scheduled-reminder workflow type the cron can
  run; there is none yet.

## Fairness, authenticated domains and managed buying

- **Every live project is visited** (F-2): `runAutopilot` walks projects in id
  order from `crm_meta.autopilot_cursor`, 400 a tick, wrapping round. Scheduled
  agents are chosen in SQL by their `schedule` trigger and paged until the
  tick's budget is met, so other workflows cannot fill the page. `test:fairness`.
- **The pool planner sees authenticated domains** (D-3): `dns_records` writes
  `crm_provisioned kind='dns'` once SPF, DKIM and DMARC were each looked up and
  found; a verified hosted domain in the pool counts too
  (`lib/poolState.ts`). `test:poolauth`.
- **"Buy them for me" is off on live** (owner, 2026-11-11, checklist #48):
  `managedBuyingEnabled` needs `MANAGED_BUYING=on` (staging sets it). Off, it
  is refused by `set_infra` / `set_mode`, hidden in `ProjectInfra`, and
  `credsForMode` returns nothing for managed, so a project already set to it
  buys nothing.

