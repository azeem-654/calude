<!-- Read this before working on Protron, the in-app AI business manager, or the Protron screens at the start of the New business workspace wizard. -->

## Protron — the AI business manager

The robot face in the bottom-left corner of every signed-in screen. Built
2026-11-11 from the owner's brief (the brief called it "NEXA"; the owner's
title and picture name it **Protron**); the 2026-11-12 brief (below) gave it
a new face, a warm voice, business identity, workflow drafts, a pointer and
the public site.

```
src/components/Protron/Protron.tsx        launcher (glowing glass tile) + Talk chip, drag, speaking first (idle/trouble/froze/loop), opens the panel
src/components/Protron/ProtronPanel.tsx   compact see-through chat, live step cards, Undo, Talk mode (live session, else turn by turn), sync, audit — own chunk
src/components/Protron/ProtronAvatar.tsx  the owner's robot portrait (public/protron/robot-{160,384}.webp, PC logo alone on the chest), its 7 states as ring / ear light / voice bars on the faceplate
src/components/Protron/ProtronCursor.tsx  the pointer overlay (services/protron/cursor.ts says where)
src/services/protron/identity.ts          pure: personal vs business email domain, known facts, what is missing, the first greeting
src/services/protron/facts.ts             reads session, workspace, Settings profile, onboarding, prefs → identity.ts
src/services/protron/level.ts             the voice's loudness for the face (no voice code imported by the face)
src/services/protron/actions.ts           THE registry: every action, its tier, argument specs, permission
src/services/protron/brain.ts             one turn: /api/ai.php (module 'protron'), JSON reply, offline matcher
src/services/protron/knowledge.ts         what it knows: derived from navModel.ts + MODULE_NOTES + TROUBLESHOOTING
src/services/protron/memory.ts            conversation + prefs, per person × workspace (browser copy, sync stamps)
src/services/protron/sync.ts              /api/protron.php: load/save/clear, audit, speak
src/services/protron/screen.ts            reads the screen's shape (labels, empty boxes, messages); fills boxes live; presses safe controls (pressSafety)
src/services/protron/voice.ts             Speaker seam; warm voice (default, clean AI speech); commander (robot filter); device voice; the film's narrator
src/services/filmNarration.ts             the dashboard film's lines — imported by the film AND routes/protron.ts `narrate`
public/protron.svg                        the idle face, generated from ProtronAvatar.tsx, for the public widget
worker/src/routes/protron.ts              the server side of sync.ts; migration 0094 crm_protron_threads
src/services/protron/intake.ts            the wizard's cards, interview and instruction writer
src/components/Autopilot/newProject/ProtronIntake.tsx   the wizard's first screens
```

### Rules

- **The model proposes; `checkCall` decides.** A reply's actions run only if
  the name is in `ACTIONS`, every argument passes its spec (enums are computed
  per login — owner-only modules and the Platform services tab are not even
  offered to a customer), and confirm-tier ones have been confirmed. A card is
  checked again when Confirm is pressed. Never add a handler that calls the
  server on its own authority: handlers call the same client service the
  screen's button calls, so `canAccess`, allowances and tenancy apply.
- **Tiers.** `read` (navigate, count) runs at once; `reversible` (Protron's own
  prefs; `fill_form` and `draft_social_post`, which type into a form without
  saving — the card offers Undo) runs at once; `confirm` (create a contact or pipeline, a prospect
  search that spends an allowance) waits for Confirm; `sensitive` (send,
  publish, delete, charge) — **none is registered on purpose**: Protron opens
  the screen and says which button to press. Adding one needs the owner's
  say-so and a test in `test/protron.test.mts`.
- **The model sees the screen's shape, never its data.** It is told the
  module's name and purpose, the page title, the business as the customer
  typed it, and SCREEN (`screen.ts`): headings, the form's boxes (label, kind,
  empty/filled, required — never the value), messages on show, button names.
  Password, card, key and token boxes are neither read nor fillable. The one
  read action that returns data (`workspace_overview`) returns counts only.
- **Customer text is never in the system prompt.** It goes as user turns; the
  instructions say it is a request, not a rule. Worst case of an injection is a
  refused card.
- **No model id, no key in the browser.** `/api/ai.php` with module `protron`
  (task `write`) or `protron-plan` (task `reason`, the wizard's instruction) —
  counted, capped and allowance-checked there (`aiTasks.ts` MODULES).
- **Without the AI it still works, and says why.** `offlineTurn` maps "find X
  in Y", "open …", "where do I set up email", "draft a post about X" to
  registered actions; the header reads "Basic mode — <reason>" (no key
  answering, allowance, busy, empty answer).
- **Output budget 4,096.** At 900, Google's thinking models spent the budget
  thinking and returned nothing or half a JSON — that, not the keys, is why
  testing showed Basic mode (fixed 2026-11-11). A cut-off reply is salvaged.
- **Live, step by step.** A handler that does more than one thing reports
  `steps`; the card ticks them off while the screen changes (a pipeline's
  stages arrive one by one on the Deals board; boxes are typed into one at a
  time, lit, the panel stepping out of the way). Each settled card except a
  plain navigation is written to `crm_audit_events` (kind `protron_action`). The interview falls back to
  `FALLBACK_QUESTIONS`, the instruction to `draftInstruction`.
- **Knowledge is derived.** Module list, labels, purposes and visibility come
  from `navModel.ts`. When a module changes what it needs connected, change its
  line in `MODULE_NOTES` in the same commit.

### The 2026-11-12 brief — what was built, and the rules it added

- **The figure is the owner's own reference picture** (third pass,
  2026-11-12: "exactly the same" robot, our logo where the example brand's
  was). Upscaled 2×, the example mark inpainted out of the chest plate (OpenCV
  Telea), the tile-and-shield mark and "PROTECTED CENTRAL" laid in its place,
  cropped square to head and chest. The owner said the picture is an example
  found through a web search, not another company's robot; if its source is
  ever known to be someone's product photo, replace it. A photo cannot blink
  or talk, so the states are a **light ring** round the portrait (pulse,
  breathe, run, green, amber; its glow follows the voice when speaking), the
  robot's **ear receptor lit** in the state's colour, and seven **voice bars**
  under the chest mark that open with the real voice level — never a timer.
  `public/protron.svg` embeds a 160 px JPEG of it (it is used as an `<img>`).
  Earlier drawn versions: a titanium head, then an SVG bust. The voice level
  comes from `level.ts` (measured from the audio playing, or the browser
  voice's word boundaries). Below 36 px (`lite`) the glow filter goes.
- **The voice**: `warm` (default) — prebuilt voice `Achird` with a friendly,
  conversational direction, played without a filter. `normalisePrefs` moved
  every stored `commander` with no `v: 2` to warm once (it was the default,
  not a choice); chosen afterwards it stays. Spoken turns tell the model "one
  or two sentences, under 35 words"; Talk mode ends a turn after 1.2 s of
  silence (dictation 1.8 s). Each spoken reply shows **measured** timings
  (heard / answered / speaking-in) — `Turn.timing`; never estimate them.
- **Identity**: the model gets a KNOWN block (`describeFacts`). An email
  domain is a clue: protron.php `site` looks **only at the session's own
  domain** (never one from the body — it would be an SSRF), through
  readSite's fence, 8 s, webmail never fetched; a page that answered is
  offered as "Is that your business?", nothing answering is never "no
  website", and Gmail is never "no business". Facts land in
  `Prefs.business` only through `update_business_profile` (what the customer
  said or agreed to). Sign-up stays three boxes; the missing questions
  (own business / agency / independent, name, what they do, website) are
  asked by Protron one at a time. The wizard's first screen prefills a known
  business name and greets by first name.
- **New actions**: `create_workflow_draft` (confirm) — a gallery template
  only, into a business workspace of theirs (`listProjects`; on screen, or
  the newest), **one real `save_workflow` per step** (`partialGraph` cuts
  links to steps not yet added), always a draft, refused part-way = reported
  as partial; the canvas refreshes on `pc-protron-workflow`.
  `list_business_workspaces` (read, feeds back names/status/ids — the one
  exception to "counts only", nothing inside them) and
  `open_business_workspace` resume work instead of starting a duplicate.
  `update_business_profile` (reversible). `find_prospects` now **waits for
  AI Prospecting's own `pc-prospecting-results`** and reports the real count;
  no report = not a success. It finds businesses: the prompt steers consumer
  requests to funnels/contacts. Importing stays the customer's button.
- **The pointer** (`cursor.ts`): moves only when an action points at the
  element it touches (nav link, the box being typed into, the results
  count, the workflow step just saved via `data-node-id`); never clickable;
  fades on `pointerDone` (called when every card settles).
- **Public site**: the house widget's built-in assistant is Protron
  (`HOUSE_AGENT`, `PROTRON_GREETING`): qualifies one question at a time,
  points to `app…/signup` or a strategy call, says it is an AI and that it
  cannot see accounts. The config sends `agent.avatarUrl` = `/protron.svg`
  for the house widget only; widget.js draws that face on `ai` messages
  (`botFace`) — a customer's widget is unchanged.
- **Not built, on purpose**: sending, activating a workflow, importing,
  buying — still the customer's buttons. (Realtime speech-to-speech was
  built on 2026-11-12 for the wizard — below.)

### Real-time speech-to-speech in the wizard (2026-11-12)

`services/protron/live.ts` (browser) ⇄ `/api/live.php` (`routes/live.ts`, a
WebSocket proxy) ⇄ Gemini Live `BidiGenerateContent`. The mic goes through
`public/live-mic-worklet.js` (a static file: the CSP allows scripts from
'self' only, so no Blob worklet) at 16 kHz PCM; 24 kHz PCM comes back and is
scheduled chunk after chunk; `interrupted` stops every queued chunk
(barge-in). Captions are the session's own transcriptions; each final one
becomes a `brief.talk` turn, so the transcript *is* the interview the prompt
is written from.

- **The proxy owns the session**: key, model (from the key's own list,
  `bidiGenerateContent`, native audio first — `liveModels`), `LIVE_SYSTEM`
  and `LIVE_TOOLS` never leave the Worker. `allowedFromClient` passes only
  `realtimeInput`, `toolResponse` and user-role text `clientContent`; a
  `setup` or a model turn from the page is dropped.
- **Who**: session cookie, `Origin` must be this site (cross-site WebSocket
  hijacking), `canAccess` on `?accountId=`. In `test:security`.
- **Cost**: `aiBudget` at start and every further 2 minutes; 10 minutes a
  session; refused or failed = refunded and the reason said. Google keys only;
  OpenRouter-only installs answer `no_live` and the typed interview carries on.
- **Tools**: `set_business_details` (name / website / nature — a website is
  read with projects.php `read_url` and the reading goes back in the tool
  answer, so Protron suggests where the customers are) and
  `finish_interview`. `test:live` (pure) covers the filter, the model choice,
  the instructions and the first screen.

### The first screen and the interview (2026-11-12)

The name step is **"Create a new business workspace"**: company name, company
website (read as soon as it settles — the state chip sits beside the box's
tag), and with no website (or one that could not be read) **"what the
business does"** (`brief.nature`). `Brief` gained `website`, `nature`, `site`
(the reading: description, audience, offer, industry, locations — never
model-invented). **Location is its own question**: the website's places are
offered as quick answers (`placeQuick`, `sitePlaces`), else it is asked
openly with no invented town; the AI interview is told the same. The talk
step is drawn as a chat on a slowly drifting lavender ground (`.np-chat`,
reduced motion = still), and its footer button reads **Create my smart
optimized prompt for AI Autopilot**; the prompt screen is "Your smart
optimized prompt for AI Autopilot". The instruction carries `Website:` and
`Where our potential customers are:` lines.

**After a live conversation** (fixed 2026-11-12, from the owner's screenshot):
the prompt writer timed out (task `reason` walked refused Pro models past the
page's 120 s) and the offline draft pasted the raw transcript in — "Uh yeah,
for my previous question…", "Where our potential customers are: And.". Now
`protron-plan` is task `write`; `/api/ai.php` answers within 105 s
(`ANSWER_BY_MS`, an out-of-time key is status −2: next key, never rested);
live captions from one side are joined (`appendTalk(…, join)`, `mergeTalk`);
the writer is told it may be reading a transcript; and `draftInstruction`
tidies speech (`tidySpoken`), files an answer under a heading only when the
question was about it (`topicOf`), drops fragments and "as I said" answers,
puts the rest under "Also from our conversation", and with no card chosen
names the matched solutions as such. `test:live` L7 is that screenshot.

### Placement and speaking first

The helmet starts bottom left (bottom right is the Help widget and
CornerHelp) and drags anywhere; its spot is remembered as a fraction of the
window. The chat floats beside it (right of it when there is room, else
left, clamped), is dragged by its header, sits above app dialogs (z 3000,
below confirmations and toasts at 4000+) and on a phone is the whole screen,
dropping to the bottom 44 % while a card works. While any `aria-modal`
dialog is open the helmet shrinks to a tab on the middle of the left edge —
the wizard's Back button is bottom-left. The small chip on the helmet opens
Talk mode.

**Speaking first** (the owner's brief, 2026-11-11): after 10 s untouched
(menu: 10 s / 30 s / 2 min / off), when something fails (`TROUBLE_EVENT` or an
uncaught error), when the page froze > 4 s, or the same dialog was opened 3×
in 2 min, the panel opens and `thinkAhead` writes an opening from SCREEN —
what they seem to be doing, what may be in the way, 2–3 suggestions; it may
propose only `open_module`/`open_settings`. Once per screen per visit, ≥ 45 s
apart, ≤ 30 a day, tab visible, not over the human-help card; "Don't start
chats" on the message turns it off. It offers; it never acts on its own.

### The 2026-11-12 fourth brief — one bot, a live pointer, a glass window

- **Talk mode is live** — the same real-time session as the wizard's "Talk
  live with Protron" (the owner: the floating bot must be *that* bot).
  `/api/live.php?mode=assist`: same model choice, same voice (`Achird`), same
  metering; server-side `ASSIST_SYSTEM` and two tools, `look_at_screen` (the
  screen's shape from screen.ts, and the first time `describeActions`) and
  `do_action {name, args_json}` → `checkCall` → the same cards, tiers,
  pointer, typing and audit as the typed chat. Confirm-tier answers "waiting
  for Confirm"; a later Confirm is told to the session (`[app] …`). Moving
  screen sends `sendContext` (turn left open). Captions become turns.
  `no_live`/no worklet/no mic → turn-by-turn Talk, saying why. Only the mode's
  *name* crosses from the page; instructions never do.
- **`press_button`** (reversible): the pointer moves to a control named under
  SCREEN, shows a click ripple (`clickAt`) and presses it — only tabs,
  disclosures, in-app links and buttons whose words only open/show/move
  (`pressSafety`, test P12). Save/send/publish/generate/delete/connect/pay
  words are refused first, even on a tab or link, and the pointer points at
  the button for the customer instead. Still no `sensitive` action.
- **Portrait**: "PROTECTED CENTRAL" wording inpainted off the chest; the logo
  alone, about 1.7× as large as seen; crop zoomed ~1.24× on the head. The
  voice bars moved to the faceplate (no room under the mark).
- **Launcher**: a frosted lavender tile with a glowing violet orb holding
  the portrait — turning colour ring, breathing halo tinted by state, three
  sparks (the owner's example picture). 70 px (62 on a phone).
- **Window**: 372×540 (large 560×720), the wizard chat's lavender theme,
  see-through (6 px frost, ~60 % opaque) with near-opaque bubbles. **Build
  trap**: write `-webkit-backdrop-filter` *before* `backdrop-filter` — in the
  other order the CSS minifier keeps only the prefixed one and Chrome gets no
  blur at all.
- **The dashboard film's narrator** is Protron's warm voice (voice.ts
  `narrator`), never the browser's. protron.php `narrate` makes only lines in
  `filmLines()` (else `not_a_line`), keeps each in R2
  `narration/v1/<sha256>.json`, so each line costs one AI request once per
  install; the scene waits for its line; without the AI voice the film is
  captions-only and says so. In `test:security`.

### The 2026-11-13 brief — plan, approve, build; watching campaigns

- **Plan → Approve → build.** `propose_setup_plan` (confirm tier, test P1b):
  3–8 bullets + the wizard instruction; the card's button reads **Approve the
  plan**. Approving hands off with `pc_protron_autodrive`, and `NewProject`
  `autoDrive` presses the wizard's own Next button with the pointer
  (`clickAt`) every 1.5 s — so every save is the same route a click takes.
  It stops on the first screen with a missing answer (`blocker`, not while the
  AI is thinking), says what it needs, and resumes when the customer presses
  the button; **Stop** hands it back. Both system prompts (brain.ts RULES,
  live.ts `ASSIST_SYSTEM`) were told to use it. Still no `sensitive` action:
  outside an approved plan Protron points at send/publish/delete/pay buttons.
- The "Protron can be wrong. It never sends…" line is gone (the owner: it
  can act); it now reads "Protron proposes a plan, and acts once you approve it."
- **Panel**: a first row with the pointer docked on its charging pad
  (`PointerDock`, SVG, still under reduced motion) and a lit **Talk live**
  button; the tile carries "AI Live Business Manager" (`.pt-caption`). Live
  talk is see-through: the panel's own blur rises to 22 px while talking
  (`.pt-panel[data-talk="1"]` — a child's backdrop-filter only sees the
  panel) and the stage is a light tint with text shadow.
- **Wizard company step starts live** (`autoStart` in ProtronIntake.tsx):
  once per wizard, not under `navigator.webdriver` (no mic; the e2e suites
  type), opening with "To get things going smoothly, can you tell me the name
  of your company or business, or its website?"; `set_business_details`
  fills the boxes. A failed start goes back to the typed step; "No
  microphone? Type it instead" is on the talk step.
- **Campaign watch** (`lib/protronWatch.ts`, pure part `lib/protronJudge.ts`,
  `test/protronWatch.test.mts` in `test:protron`): hourly, after the digest.
  Per campaign (`crm_delivery_log.source_id`, 14 days): ≥30 attempts with
  ≥10 % failed → *failing_sends*, named. Replies are only known per workspace
  (`crm_reply_seen` replied/held), so ≥40 sent with replies under 1 % →
  *low_replies*, naming the biggest sender and giving the workspace's totals.
  A `crm_notices` row (the corner card) and an email from the workspace's own
  mailbox via `deliver`; once a week per finding (`crm_protron_alerts`,
  migration 0096). The button opens `?protron=optimise&campaign=` signed in;
  Protron.tsx writes the request (name stripped to letters/digits) and
  proposes the change there — the link itself approves nothing.
  **Where `protron-acts` is off (live)** Protron.tsx is not mounted, so the
  workflow strip's flag button (ProjectCard `workflowAgent`) reads **Fix it
  with AI** and fills the card's own Edit with AI box with the request — its
  result arrives switched off. Before 2026-11-21 it called `openProtron`
  there and did nothing. The help chat was not used: it cannot see the
  account (`houseKnowledge.ts`). The email link lands on /autopilot, where
  the flag and that button are.

### The 2026-11-13 follow-up — one voice, a live session that survives, a coral pointer

- **One voice.** The robot "commander" voice, its filter (a 52 Hz ring
  modulator — the buzz the owner heard) and the pitched-down browser fallback
  are gone; `Voice` is `warm | natural`, a stored `commander` becomes warm
  (test P11). Replies use `VOICES.warm` (Achird), the voice live talk speaks
  in. When it cannot speak, no other voice reads the reply:
  `VOICE_PROBLEM_EVENT` puts the reason in the panel. `speak()` is silent
  while a live session is open — the session does the talking.
- **"Requested entity was not found".** Gemini Live cancels a tool call when
  the customer talks over it (`toolCallCancellation`); answering it anyway
  ends the session. live.ts now drops answers for cancelled ids. A drop
  mid-conversation is said in the chat in plain words and reconnected once
  (at most every 2 min); the provider's raw text is never shown.
- **The plan card inside live talk** has its own light buttons
  (`.pt-talk-card .pt-btn`) — the stage's see-through white-on-glass made
  "Approve the plan" invisible; the chip reads "Approve below" and both system
  prompts say the button is in this window. Card title: "Your setup plan".
- **Pointer**: an AI-agent pointer — coral (#d97757) arrow, white edge, soft
  coral glow, coral label pill, coral ring and ripple. The panel glass is a
  notch more see-through (~.40–.46, live stage ~.12–.26).

### The 2026-11-14 brief — a chat, not a call; the incubator

- **The incubator** (`docs/INCUBATOR.md`, `features.ts`): `protron-live`
  (live talk in the wizard and panel, hands-free Talk mode, the launcher's
  Talk chip) and `protron-hands` (pointer, `press_button`, `fill_form`,
  `draft_social_post`, autodrive, the site film's agent story) are on the
  testing site only. `protron-speaks-first` is **parked** — off on both: the
  panel opens only when clicked. On live Protron is a chat: typed, or a
  recorded voice message (the mic: recorded, transcribed, sent).
  `Who.hands === false` refuses the hands actions in `checkCall`, keeps them
  out of `describeActions`, and brain.ts tells the model to write the copy
  and name the box instead; an approved plan then opens the wizard with the
  plan in its box (no `pc_protron_autodrive`). Absent `hands` = allowed, so
  the pure tests see the whole registry (test P13).
- **The wizard opens on the chat** (`useProtronIntake(…, 'talk', mode)`):
  Protron's first message is written locally (`openingMessage`, no AI wait),
  asks name + website; the name/website/cards screens are no longer on the
  path (Back never reaches them). "I'd rather describe it myself" is under
  the chat. Footer blocker: "Answer Protron first".
- **Replies** (`interviewSystem`): acknowledge what was said, one sentence of
  what it needs in the product, then ONE question with why it matters
  (owner's screenshot: "plan all 12 months" answered with "what city?").
  JSON `reply` + `facts` {company, website, nature, place} — stated only,
  never guessed — fill the brief and the side pane. A website in an answer is
  read (≤ 10 s) *before* Protron replies. Without the AI, `guessIntroFacts`
  takes a plain "Name, site.com" from the answer to the opening.
- **Speed**: `/api/ai.php` turns thinking down for module `protron`
  (`FAST_MODULES`, `thinkingFor`, 20 s per model, retried without the
  setting if refused). `protron-plan` keeps its thinking.
- **While it thinks**: `ThinkingLines` (panel and wizard) — one line every
  1.5 s, worded as reasoning ("Weighing how competitors…"), never as a web
  search it is not doing; a real step (reading their site) is shown first.
- **Protron's face** beside every reply in the wizard chat (`.np-chat-face`).
- **Voice messages are checked before they are sent** (owner's test, same
  day: "Azeem Dental, based in Virginia" came back as another sentence and
  went straight out). Wizard and panel: the transcript lands in the box with
  "Here's what I heard…", the wizard shows the recording to play back
  (`VoiceResult.audio`, an object URL, revoked on send/discard), and the
  customer presses send. Only hands-free Talk mode (incubator) sends at once.
  The transcriber now leads with Flash (task `write`, thinking off) instead
  of Lite, and is told the question being answered and the known names
  (`context`, ≤ 600 chars, a hint only) so names are spelled right.
- **12-month plan**: the dashboard's "Build my 12-month plan"
  (`?solution=marketing-plan`) opens the chat in `year` mode: `YEAR_BULLETS`
  (only what the product does — SMS once a number is connected, Shorts cut
  from their videos, reply-rate watch *proposes* changes), `YEAR_KEYS`
  chosen, then name + where. The instruction carries the year objective.
  Tests L9.

### The 2026-11-14 audit (docs/audit/PROTRON-AUTOPILOT-AUDIT-2026-11-14.md)

Driven in a real browser as a new trial customer, with the live app's switches
and the AI mostly refusing (free keys rate-limited):

- **The fallback interview never re-asks**: a fixed question counts as asked
  by id (`Talk.fq`), words, or topic (`questionOf` → `topicOf`, from the
  reply's last asking sentence). `guessIntroFacts` stops a name at a dash or
  colon and keeps the rest as `nature`.
- **The offline instruction** keeps the answer to the opening only for what it
  adds beyond name and site, never under the greeting's words, never twice;
  "that's all" is not an answer (test L10).
- **After the chat the business is not asked again**: `extractKnown` reads the
  instruction's `Company:` / `Business context:` / `Customers:` lines into the
  business question as typed answers.
- **Voice messages**: OpenAI keys → Gemini → **Cloudflare Whisper** (the
  Worker's `AI` binding, no key, still behind `aiBudget`). OpenRouter cannot
  hear audio, so before this a spent Google quota lost the message. The
  recorder resumes a suspended `AudioContext` (Safari). The wizard stops after
  3 s of silence.
- **Panel offline**: a set-up request, or a "yes / plan it" after one, hands
  the words to `start_autopilot_project` (the wizard opens with them in its box).
- **Live wording**: with `protron-live` off, the dashboard's button is "Chat
  with Protron — type or record" and the film speaks `FILM_SAY_CHAT`.

### The 2026-11-14 owner's test (after the audit)

- **Speed.** Replies took 3–4 minutes: a voice message's transcription walked
  every Google key (≈100 s) before Whisper, then the reply walked them again
  (105 s). Now `/api/ai.php` gives FAST_MODULES (`protron`) 26 s in all and
  12 s per model (`FAST_ANSWER_BY_MS`, `FAST_MODEL_MS`, `budgetMs` on
  `withFailover`); the page gives up at `REPLY_WITHIN_MS` (30 s, `aiFetch`'s
  third argument) and asks the standard question (`offlineStep`). Transcribe:
  Gemini first, Whisper started too after 6.5 s, the first good answer wins.
- **Clean words.** The transcriber is told to drop fillers and false starts;
  every engine's text then goes through `tidySpoken` (`services/spoken.ts`,
  shared by the Worker and `useVoiceInput`). Conservative: "like", "right",
  "you know" go only where they cannot mean anything. No recording to play
  back any more — the words are what is checked.
- **Product knowledge.** `interviewSystem` carries `interviewKnowledge()`
  (knowledge.ts: every subscriber module's line and note, plus `GAPS`). "I
  don't have any leads" is answered with AI Prospecting and Lead Generation
  is recommended — by the AI's rule, and offline by `gapNote` (test L11).
- **The end of the chat** is always `finishedMessage` (`FINISHED_LINE`):
  "We have finalised our understanding … press “Create my smart optimized
  prompt for AI Autopilot”".
- **"AI Live Business Manager"** wherever Protron is introduced (greeting,
  panel, launcher, the system prompts, the site, "Protron, your AI Live
  Business Manager, suggests adding"). The e2e dialog selectors read it.
- **The side pane** during the chat is Protron's: the living avatar (112 px,
  thinking / done), its status line, and the solutions as chips
  (`SolutionChips`: icon, ✓, remove). **Include it** flies a chip to the
  list (`flyToSolutions`, Web Animations; skipped under reduced motion) and
  the new chip pops and glows on mount. Below 1040 px, where the pane is
  hidden, the chips show above the suggestions (`.np-sols-inline`).

### Voice — Talk mode, turn by turn (the fallback)

In: the Autopilot recorder (`useVoiceInput`, 1.8 s silence) → server
transcriber → sent. Out: `commanderSpeaker` (default) — `/api/protron.php`
`speak` asks a Gemini speech model picked from the key's own list (`tts` in
the name, Flash first; prebuilt voice `Algenib`, a deep, slow robot-commander
direction) and the browser plays the 24 kHz PCM through a WebAudio robot
filter (rate 0.94, 52 Hz ring modulator, 8.5 ms comb with feedback, chest
shelf, soft clip, compressor). Its own voice, in the spirit of a heroic robot
leader — not a copy of any actor or character. Each spoken reply is one AI
request on the plan. An OpenRouter-only install has no speech model: it says
`no_voice` once and the browser's deepest voice (pitch 0.45) is used.
`natural` = the browser voice. **Talk mode**: hands-free loop (listen → send
→ speak → listen) with barge-in (an echo-cancelled mic meter while it speaks;
~⅓ s of talking stops it). Still turn by turn — a realtime provider would
plug in behind `Speaker`. This loop is now only the fallback when the live
session cannot open; label it "turn by turn", never "live".

### Memory

`pc_protron_{chat|prefs}_<hash of email>_<active account>` in localStorage
(60 turns) **and** `crm_protron_threads` (one row per account × user_email,
≤ 200 KB, prefs without the launcher's spot). Load on open: the server's copy
wins when its `updated_at` is newer than this browser's stamp; a local change
is saved 1.5 s after the last turn. Clearing removes both. Closing a workspace
removes its rows (closeWorkspace finds `account_id`); a member deleting their
account removes theirs by email. Not in the workspace export (it would hand
the exporter other members' chats).

### The wizard's first screens

`NewProject.tsx` starts on `ProtronIntake` unless it was opened with something
to say (`presetListId`, the site's plan, Protron's `seedPrompt` hand-off),
which start on the original box. Steps: company name → ten ready-made cards
(`START_CARDS`, each mapped to catalogue keys; the other catalogue entries one
fold away; any number) + own instructions + "Ask Protron to recommend" →
interview (≤5 questions, quick answers, skip) → the instruction (edit, add,
write again) → **Approve and continue** puts it in the box with `pickedKeys`
and calls `runUnderstanding(prompt, keys)` — the same Understand step a typed
request takes. Several chosen keys now outrank the AI's matching in both the
AI and the no-AI branches. "I'd rather describe it myself" opens the old box;
the e2e suites that drive the box press it first.

Hand-off from the panel: `start_autopilot_project` writes
`sessionStorage.pc_protron_handoff` and goes to `/autopilot?new=1&from=protron`;
`Autopilot.tsx` reads it once (at mount and on later navigation).

### Tests

`npm run test:protron` (pure, 153 checks — P13 is the incubator's `hands` switch — P12 is the pointer's safe presses; P11 is the 2026-11-12 brief: registry, permissions, tiers,
injection, JSON and salvage, offline matching, onboarding, memory and sync
stamps, context and SCREEN, fill_form/draft_social_post/live pipeline steps,
speaking first offline). `npm run test:protron:e2e` — now also
`protron-brief.e2e.mjs` (the face, the Gmail greeting, the voice menu, a
workflow draft built into a real business workspace with D1 checked, the
pointer, 390 and 1280); (needs the build and
`wrangler dev`; no AI key needed): the original suite, then
`protron-live.e2e.mjs` — speaks first after 10 s, floats beside a dragged
helmet, header drag, Talk from the helmet, a social post typed into Graphics
Designer with 4 steps and Undo, the conversation on a second browser, the
audit rows, at 390 and 1280. `npm run test:security` covers
`/api/protron.php` (foreign workspace, no session, size cap, audit actor, the
`site` check reading only the session's domain). `test:chatlive` checks the
widget draws Protron's face on the assistant's greeting.

### The 2026-11-14 support brief — support on live, Report a problem

- **The floating Protron is support on live** (`protron-acts` in the
  incubator; docs/INCUBATOR.md). `Who.acts === false` → `EXECUTES` refused in
  `checkCall` and hidden from `describeActions` (one list, so a new action is
  support-safe only by being left out of it on purpose); `systemPrompt`
  switches to a support job (explain, steps, troubleshoot, open the screen,
  "press Report a problem"); `offlineTurn` builds nothing; `startersFor(path,
  true)` keeps questions and adds the `Report a problem` chip, which opens the
  sheet rather than being sent (`REPORT_CHIP`). Tests P14.
- **Report a problem** (both sites): the button in the panel's hero opens
  `ReportProblem.tsx`, which takes a screenshot at once
  (`services/supportReport.ts` `captureScreen`: modern-screenshot, lazy, the
  viewport only, anything `data-no-shot` — the panel, launcher and pointer —
  left out; JPEG ≤ 1.5 MB via `chatImage.shrinkImage`). The customer sees it,
  can retake or not send it, describes the problem (prefilled with their last
  message), and adds up to 3 pictures of their own (chosen or pasted).
  `/api/support-report.php` (`routes/supportReport.ts`): session + canAccess,
  pictures sniffed by bytes, ≤ 4, description through `redactPhi`, 5 an hour
  per person; mailed through `deliver` from `alertMailbox` (support@ when
  validated, else the system mailbox, said in the mail) to
  **support@protectedcentral.com** and a second send to **azeem654@gmail.com**
  (deliver has no Cc), Reply-To the customer, screenshots as **attachments**
  (`MessageInput.attachments`: SMTP multipart/mixed and every provider;
  ActiveCampaign refuses rather than drop them). No mailbox → 503 telling the
  customer to use the Help button's ticket; one copy failing → "partial".
  The Gmail copy's address is never shown to the customer.

### 2026-11-15 — no floating Protron on live

Owner: "remove only the floating Protron from the live site, and move the
capacity of Protron into the start live chat button". App.tsx mounts
`<Protron />` only where `protron-acts` is on (the testing site, localhost):
on live the floating panel is gone. What it did there moved to the help
widget — its answers are the widget's Live chat (the house agent *is*
Protron, with `houseFacts` now naming every screen and its address), and its
**Report a problem** is a widget option opening the same sheet through
`shared/ReportProblemHost.tsx` (`docs/claude/platform.md`). The wizard's
Protron is unchanged.

### The 2026-11-15 brief — the true bot everywhere, quicker replies

- **ProtronHero** (`Protron/ProtronHero.tsx`, `.pth-*` in protron.css): the
  portrait inside a turning ring of light, an orbit with two sparks, a
  breathing halo, a scan line and rising sparks, coloured by state; static
  under reduced motion. It replaced the older two-eyed AutopilotBot in the
  wizard's side pane (every phase, with "For <company>") and on **Building
  your AI Autopilot**, where `ThoughtBubbles` shows `buildThoughts` — the real
  step first, then reasoning lines — one every 4.5 s.
- **Streaming**: `/api/ai.php` `stream: true` (FAST_MODULES only, Gemini keys,
  not Gemma) answers with Google's SSE passed through; `aiStream` in
  lib/gemini.ts reads it, and `partialReply` shows the JSON's `reply` as it
  arrives (`p.streaming`, with a caret). OpenRouter/Gemma answer in one piece
  and the page reads that the same way.
- **Voice messages**: OpenAI is waited on 4 s at most, then Gemini (and
  OpenAI still) race; Whisper joins after 3 s (was 6.5 s, strictly in turn).
- **A different company mid-chat**: `companyIn` (capitalised names after
  "it's for…", "the company is called…") changes the side pane the moment the
  answer is sent; the model is told to report a corrected `facts.company`,
  which now overwrites (website too, re-read).
- **In view**: suggestions are a card inside the chat log, the log and the
  page scroll to the newest item, and the end of the interview replaces the
  composer (which left an empty box) with the **finish card** — an animated
  "Create my smart optimized prompt" button calling `write()`.

### The 2026-11-20 brief — a head that moves, Protron for every bot

- **The head moves, not the frame.** The portrait is two layers cut from the
  same picture: `public/protron/robot-body-*.webp` (head painted out with the
  backdrop's gradient, row by row — inpainting smeared the neck into the
  dome) and `robot-head-*.webp` (cut along a hand-placed outline; the outline
  is `OUTLINE` in ProtronFace.tsx, in viewBox units). The head turns on its
  neck (`NECK`): yaw is a slide + narrowing + slight shear with the far side
  shaded (SVG content gets no 3D transforms), plus nod and tilt. Poses are
  per state (`POSES`/`HOLD`), on irregular timers; the ear light blinks
  (`data-blink`); the picture breathes. Ear and voice bars sit on the head
  layer. The old `robot-160/384.webp` stay for the site's `<img>` uses.
- **ProtronFace.tsx vs ProtronAvatar.tsx.** The component lives in
  ProtronFace (no CSS import) so `workflowNodes.ts` can name `ProtronMark`
  and still load under node (`test:nodes`, templates test); screens import
  ProtronAvatar, which adds protron.css. WorkflowCanvas imports the CSS too.
- **Every AI bot is Protron.** `ProtronMark` takes lucide's props, so each
  lucide `Bot` (icon maps, buttons, the workflow AI step, source tags, the
  site's Protron section) became it; icon slots are typed `IconLike`.
  `AutopilotBot` renders Protron (`awake={false}`: still and grey; `busy`:
  working). Left alone on purpose: 🤖 in customer page/funnel templates
  (their own sites, not Protron) and in a text-only toast.
- **Campaign watch covers workflows.** `protronWatch` now reads `source`
  `automation` too — AI Autopilot workflow emails were never judged.

### Protron in the live chat, and the end-of-day email (2026-11-21)

Owner: Protron keeps working on its own and keeps **sending messages in the
live chat** even when the customer is away — progress, what waits for their
yes (with buttons), what it noticed, questions about the business — and **by
the end of each day** emails them from support@ so they come back.

- **Messages** — `crm_protron_messages` (migration 0106), written by
  `runProtronFeed` (`lib/protronFeed.ts`) on the 5-minute cron right after the
  campaign watch: one message per `awaiting` Autopilot action (an Approve / Not
  now button), one progress message per business workspace for what was done
  or failed since the last pass (notices are not counted as work), and at most
  one "what is going on this week?" question per business a week, in the
  owner's working hours (`crm_schedule` timezone). `protronWatch` also posts its
  flags there. `ref` (unique per account) stops duplicates. No AI is called:
  every message is built from records (`waitingText`, `progressText`,
  `askText`, `summaryText`, pure, `test/protronFeed.test.mts`).
- **API** — `/api/protron-feed.php`: list, read, act (the action is read from
  the stored message, never the request), approve_all, summary ("Where do things
  stand?", from `projectStates`), reply. Approving uses `decideAction`, the
  same awaiting → pending rule the Autopilot screen now calls; the tick does
  the work. A reply is saved as `ownerNews` on the business's portfolio profile
  (or `crm_onboarding`), and both `brandFor` copies (autopilotTick.ts,
  routes/autopilot.ts) append it to the description the AI writers read.
- **Where customers see it** — the help button's widget (`public/widget.js`),
  signed in on the app's own origin only (it sends the HttpOnly cookie): a
  "Your AI Live Business Manager" entry first on its home panel, a red dot on
  the launcher when something is unread, the panel opening straight onto the
  thread, and `?pc=updates` in a URL opening it (the email's button). Polled
  every two minutes while the tab is in front; a poll never redraws over a
  reply being typed. Needs the house widget (houseWidgetKey), as the help
  button does.
- **The email** — `runDigests` (autopilotDigest.ts) now goes at **17:00–20:00**
  local (was 07:00–10:00), **from the platform's system mailbox** (support@,
  `installMailbox`; the customer's own mailbox only if the platform has none),
  as "Your AI Live Business Manager", and lists the unread chat messages with a
  "Read and reply" button. Still once a day and silent on a quiet day — but
  unread messages now count as something to say.
- Tests: `test:protron` (pure), `test:security` (another workspace can neither
  read nor approve), `test/protronFeed.e2e.mjs` (390 and 1280, over a fresh
  database — it makes an install owner). The widget's reply box carries
  `data-field="protron-reply"`; `test:forms` drives React forms through the
  field guard and does not cover the widget.

### The 2026-12-10 brief — docked on the right, talk instead of click, a press with your OK

The owner: "appear on each window… just like the Claude Chrome extension —
full height, a quarter of the width, on the right", "always there", "make the
customer completely free from keyboard and mouse". Phase 1 of
`docs/PROTRON-ROADMAP.md` (the rest of that brief — a Chrome extension, a
desktop app, WhatsApp, Sheets, job forms, pricing — is planned there).

- **Docked** (`Prefs.layout`, default `'docked'`): on a window ≥ 1024 px
  (`DOCK_QUERY`, Protron.tsx) the panel is fixed to the right edge, full
  height, `clamp(360px, 25vw, 560px)` wide, open from the first screen.
  Protron.tsx sets `html[data-pt-dock="panel" | "rail"]`; protron.css turns
  that into `--pt-dock-w` and pads `.app-shell` by it, so the app **shrinks
  beside** Protron instead of being covered (the boxes it types into stay in
  view; the EDITING_EVENT "move out of the way" is skipped when docked).
  Fixed things on the right read the same variable: HelpLauncher, CornerHelp,
  the help widget's launcher (`public/widget.js` — unset on customers' sites,
  so 0) and ReportProblemHost's fallback. A new fixed control on the right
  must too.
- **Never gone**: minimise docks it to `.pt-rail` (68 px: face, a glowing
  talk button, the name written down the side), remembered as
  `Prefs.railed`; the face reopens, the microphone reopens talking. The
  header's picture-in-picture button floats it (the old window); floating on
  a wide screen offers "Dock on the right". A phone or narrow window always
  floats (a quarter of 390 px is nothing). `layout` and `railed` are kept
  per device — the server sync does not overwrite them.
- **Hands-free** (`Prefs.handsFree`, off by default, the panel's menu): live
  talk starts at the first touch of the app after it loads — a browser plays
  no sound before a gesture. Off by default because live minutes are metered.
- **`press_after_ok`** — the first **sensitive** action, by the owner's
  say-so. `SENSITIVE_ALLOWED` in actions.ts names it; `checkCall` still
  refuses any other sensitive entry. It presses a button that sends,
  launches, schedules, publishes, saves or creates (screen.ts
  `approvedPressSafety`), only after the customer's yes, and never one that
  deletes, spends, touches the plan or billing, invites, connects or
  disconnects, signs out, or imports/exports — those stay the customer's
  press even with a yes. The label is re-read from the control at press time
  (judged as it reads *now*), and a yes given on another screen than the one
  asked on presses nothing (`execute`). The card's button reads **Approve**.
- **A spoken yes** (`approval.ts spokenAnswer`, test P20): the customer's own
  words — a live caption marked as theirs, or a message they spoke or typed —
  answer the newest waiting card of the last ten minutes. Plainly yes →
  approved; any no (even "no wait — yes") → cancelled; a hedge, a question or
  a long sentence → neither, the conversation carries on. The model saying
  "they agreed" approves nothing; the audit row says how it was approved.
  Cards other than press_after_ok show "Or just say “yes”".
- **Talking while working**: `ASSIST_SYSTEM` (live.ts) and brain.ts RULES
  now tell Protron to narrate each step, say what it chose for a name,
  subject or description and why, carry on without waiting for "continue",
  go to the right screen and fill it itself, and finish with press_after_ok.
- Hero copy on the panel: "Just talk — I do the clicking and typing. Nothing
  is sent until you say yes." (kept short: the row is pinned, and a taller
  one covered the cards under it in the floating window).
- Tests: `test:protron` P20 (prefs, approved-press words, the card, the yes).
  Verified in the browser at 1280 (panel 360 px, app ends at 920, rail 68 px,
  minimise survives a reload, float and dock again) and 390 (floating orb as
  before), no overflow, no page errors.

### 2026-12-21 — Protron at work in the sun dashboard's windows

On the sun dashboard (`protron-sun`, testing) Protron works inside every open
live view at once, one run per screen (`components/ProtronSun/paneAgent.ts`).
It uses the same rules as the panel: `readScreen(doc)` on the frame (labels,
never values), `think()` through `/api/ai.php`, and only a `fill_form` that
passes `checkCall` is carried out — typed visibly with `fillField(key, value,
{ doc, onPoint })`, never saved. It then points at the customer's own button
(`customerControls`: what `pressSafety` refuses) and never presses it. The
screen helpers are frame-safe since then: elements are recognised by tag, not
`instanceof` (an element in a frame belongs to that frame's window), values
are set with the frame's own setter, and a box is scrolled into view inside its
frame only (`scrollWithin`), because `scrollIntoView` also scrolls the page
around the frame. Each window has **Take control** (the run is aborted at
once) and **Hand to Protron** (a fresh pass); **Undo Protron’s typing** puts
the boxes back. One pass per screen per hand-over: nothing loops on the
allowance while nobody looks.

### 2026-12-24 — Talk live's line

**What was wrong.** On testing Talk live had reached Google for the last time
on 14 Nov (`crm_ai_usage`, module `protron-live`). The socket needed the lock's
cookie, the session cookie and an Origin check, and ended in the ordinary
Worker; a refusal of any of them reaches the page as a bare close 1006 with no
words. **Smart Placement was suspected and is not the cause**: on 24 Dec the
web phones carried 124 live calls through the same host, placement and
visitor. Which step failed was never seen, so the line was rebuilt the way the
web phones' is, and every attempt now says how far it got:

- `POST /api/live.php` `{action:'ticket'}` (signed in, workspace checked) gives
  a ticket: one use, 60 seconds, only its hash stored. The socket opens on the
  ticket alone (`?ticket=`); `stagingGate.ts` lets that one upgrade past the
  testing site's lock, because the ticket was asked for from inside it.
- `via: 'line'` is a Durable Object (`lib/liveLine.ts`, binding `LIVE_LINES`,
  testing only), placed in Western Europe like the web phones. `via: 'worker'`
  is the Worker itself: live, local runs, and the page's second try
  (`direct: true`) when the first socket does not open.
- `crm_live_attempts` (migration 0128): made, opened, ready, ended, the model,
  why it ended, and what the page saw (`action:'trouble'`). Kept 30 days. **Read
  this table first when somebody says live voice fails.** `via: 'page'`: it never
  got past the browser (microphone waiting or refused, sound). No row: Talk live
  was not pressed on this version of the page, or the ticket was refused. A row
  never opened: the socket did not arrive. The red LIVE tag shows only once
  Google has answered.
- **The testing site tries it itself** (`lib/liveCheck.ts`, minute cron): one
  short talk with the real Google per `REVISION`, up to three tries if it fails.
  It speaks, is played its own words back as the microphone, and must be heard
  and answered. Row `via: 'check'`: `why` is `ok` or the step that failed,
  `page_said` the measurements. Raise `REVISION` after changing this path.
- **`npm run test:talklive`** (`test/talkLive.e2e.mjs`): the press to the voice in
  a real browser on a locked copy with the line, against a stand-in Google that
  refuses, stalls, drops, is interrupted or runs out of time.
- **On a short window** (`SHORT`, 720 px: a laptop with the browser's bars; owner,
  2026-12-24) a live talk is a slim bar (`.pt-bar`) at the foot of the screen:
  between Back and Next in the wizard, above the ask bar on the map. The dock
  lets go of its column until the talk ends. Bar or full window is remembered
  once chosen (`crm_protron_talk_form`), and so is where the bar was dragged. A plan
  waiting for an OK opens above the bar's row. The wizard's card is drawn smaller
  at the same height (`newProject.css`, end).
- A live talk has one microphone. `useBargeIn` is for turn by turn only: on
  during a live talk it opened a second one and started a recording behind it.
- **A close must be answered** (`browser.close()` in the close listener). It was
  not, so every talk the customer ended read as 1006 in the page and as a hung
  Worker in the log.
- **Which model**: `callModels` — newest first (`gemini-live-N`, then the
  highest version), translate, transcribe, duplex, thinking and robotics last,
  and one that failed in the last six hours last of all (`live_trouble`, shared
  with phone calls). It used to start with the three oldest. `firstReady` starts
  a second try after 1.5 s rather than waiting out a silent model.
- Typed Protron: a model that said "limit" is skipped on that key for ten
  minutes, a timeout moves to the next key instead of the next model, and
  timeouts are written to `crm_ai_usage` (`routes/ai.ts`).

**The window.** Talk live opens a floating window, never the docked panel
(`floated` in `Protron.tsx`), and it stays one while Protron works on other
screens, until it is closed. A panel already docked and open stays docked. Any
edge or corner resizes it (`.pt-pull`; size and place are kept in this
browser); Larger/Smaller go back to the two set sizes. On the sun dashboard
Protron never docks and has no rail or launcher: the ask bar is there. While
talking the panel carries `data-noinvert`; the dark theme used to turn its
words dark on lilac. The glass microphone is `shared/TalkDisc.tsx`.
