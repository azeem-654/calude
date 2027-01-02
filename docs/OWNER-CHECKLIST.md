# Things only the owner can do

Kept here rather than in a chat, because chats end and this does not. A session
picking this repo up should read it and remind the owner what is still
outstanding, rather than asking them to remember.

**Update this file when one of these is done.** A stale checklist is worse than
none — it trains the owner to ignore it.

---

> **Step by step:** `docs/OWNER-GUIDE.md` is this list as one-click-at-a-time
> instructions, in the order to do them.

## ⚠ DO THESE — nobody else can

Everything below needs the owner's own hands: a password, somebody else's
control panel, or money. An assistant cannot do any of it, and has tried.

| # | What | Where | Blocks |
|---|---|---|---|
| 52 | **Before AppSumo re-tests: promote testing to live, then add capacity when you can** (added 2026-11-11; updated the same day from the live counts). **What really happened:** the testers used 8 AI credits in all; the app made only ~40 AI calls in its whole history. Nothing ran out — your free Google project refuses the newest Flash models outright (429, "check your plan and billing") and answers only on Flash-Lite, and the app asked for Flash first, then rested the key for an hour as if it were spent. Fixed on testing: the app learns which models each key answers on and asks those first, and web research no longer stops at the first refusal. You can stay on the free tier for now; when you can, the steps below add headroom. Their reviewers saw the 12-month plan fall back and the blog say "needs a Google AI key" because every free AI key had used up its day — the app now says it is ours and temporary, gives a universal 12-month plan with the reason, writes the first article from the business profile when web research is unavailable, and mails you when every key fails. It cannot create quota. Do all three: (1) **switch billing on** for the Google Cloud project behind the main AI key (row 10) — a paid key has no free daily limit; (2) **add a second Google key from a different project** and your **OpenRouter key** in Settings → Platform services → AI keys (row 25a), on app.protectedcentral.com — **since 2026-11-12 testing uses the live site's AI keys too, so once is enough** — the app now moves calls to whichever key still has room before one runs out; (3) put **$10+ of credit on OpenRouter** — it lifts its free models from 50 to 1,000 requests a day and lets "fresh research" articles search the web when Google's keys are busy. Then press **Test** on each key. The OpenRouter key in a Claude session's environment is not visible to the live site | console.cloud.google.com → Billing; openrouter.ai → Credits; app → Settings → Platform services → AI keys | AppSumo's re-test: tailored 12-month plans and researched articles |
| 53 | **Say "AI credits" on the AppSumo listing** (added 2026-11-11; updated 2026-11-12). The numbers stay as listed — Tier 1 **1,000**, Tier 2 **2,500**, Tier 3 **5,000** a month (a one-day raise was put back at your request; the reviewer used 8 in a full test). Only the wording changes: the app now calls them "AI credits" | AppSumo partner portal | The listing matching the product |
| 54 | **Reply to AppSumo once rows 52–53 are done and staging is promoted** (added 2026-11-11). Suggested reply: *1) "Start AI setup" now opens AI Autopilot's 12-Month Marketing Plan: the year is planned on our server in one bounded step, written for the business; if our AI is momentarily unavailable it shows a universal 12-month plan, labelled as such with the reason, and a "Write my plan" button. 2) AI is included on every plan; web-research articles fall back to an article from the business profile when search is unavailable, and no screen asks a customer for a key.* | AppSumo partner portal | Approval |
| 55 | ~~Test Protron's floating chat on testing, then release it~~ — **Done 2026-11-13:** released to the live app at your request (one friendly voice, live talk that survives talking over it, plan → Approve → it builds in AI Autopilot, coral pointer). Try it on app.protectedcentral.com and say if anything misbehaves | app.protectedcentral.com | Nothing |
| 56 | **Try the live voice and the new dashboard** (added 2026-11-12). The dashboard now opens on an AI Autopilot prompt over slowly moving green hills; AI Autopilot → New business workspace asks the company name and website (or what the business does), and **Talk live with Protron** holds a real-time spoken conversation — you can interrupt it. It uses your Google AI keys through Gemini Live (no new key; OpenRouter cannot do it) and counts one AI credit when it starts and one per further two minutes. If a key's project has no Live access it says so and the typed questions carry on. **Nothing to set up for the shared vault:** the testing site now reads the live site's AI keys automatically (they show there as "Live site — …"); testing's use spends the same free daily quota | app.protectedcentral.com | Nothing |
| 57 | **Connect `support@protectedcentral.com` as a mailbox, so AI health alerts can reach you** (added 2026-11-13). Settings → Platform services → **AI health** checks every AI tool each hour — the AI keys, web research, reading pictures, watching recordings, live voice, spoken replies, transcription and the Google Maps key — and mails **azeem@protectedcentral.com**, with a second copy to **azeem654@gmail.com**, when one has no key, keeps failing, or passes 80% and then 95% of today's free quota (each at most once a day). It sends **from support@protectedcentral.com** only if that address is a mailbox in one of your own workspaces that has passed **Save & validate** (Settings → Email & SMS); otherwise it uses your System email mailbox and says so in the mail. **With no validated mailbox at all, nothing is sent** — the AI health card says "Alerts could not be sent" and why, and it tries again every hour | app → Settings → Email & SMS → Add mailbox (support@protectedcentral.com) → Save & validate | AI problems reaching you before a customer reports them |
| 58 | **Paste your OpenAI keys** (added 2026-11-14). Settings → Platform services → **OpenAI keys**: paste as many as you like at once (up to 50 a paste — one per line, or with commas; anything around them is ignored) → **Check and add**. Each is checked with OpenAI first; the card says how many were added and which line (#1, #2 …) OpenAI refused and why. They transcribe voice messages (the AI Autopilot chat and Protron's mic) with OpenAI's transcription model, key by key; with none, or all failing, Google's transcriber does it. Each recording is billed by OpenAI. **Paste them on both sites** — unlike the Google keys, the testing site does not read the live site's OpenAI keys | app.protectedcentral.com and testing.protectedcentral.com → Settings → Platform services → OpenAI keys | Voice messages written out without misheard names |
| 59 | **Promote testing to live, then try Protron once on each site** (added 2026-11-14, from the audit in `docs/audit/PROTRON-AUTOPILOT-AUDIT-2026-11-14.md`). Live still runs the build from before the chat-first wizard: it shows the live-talk button you held back, and sends voice messages without checking them. Once the testing deploy is green: **Actions → Promote testing to live**. Then on testing: (1) record one voice message in New business workspace. With no OpenAI key there it is heard by Cloudflare's Whisper; if it says "transcription is not configured", give the deploy token **Workers AI** (row 15). (2) Ask the floating Protron to set up a business workspace and press **Approve the plan**. That path could not be tried in the audit, because the AI was at capacity. (3) If you have an iPhone, record one voice message in Safari. **2026-11-14 update:** (1) done by the owner — voice works; replies were 3–4 minutes, now capped (a voice message ≤ ~10 s to transcribe, a reply ≤ 30 s, else the standard question at once). Re-try once on testing after this push and say how fast it feels. (2) still open. The dashboard film's "Runs the app" chapter stays, labelled Coming soon on live (owner's decision) | GitHub → Actions; testing.protectedcentral.com | AppSumo's reviewers meeting the fixed version |
| 61 | **Answer support from your phone** (added 2026-11-15). Any or all of: **(1) Home-screen app, no store** — on your phone open **app.protectedcentral.com/engagement**, sign in, then Chrome ⋮ → **Add to Home screen** → Install (iPhone: Safari → Share → **Add to Home Screen**). It opens full screen; long-press the icon on Android for **Support chats / Support tickets / Unified Inbox**. Chats and tickets update by themselves while it is open; it does not ring when closed. **(2) Email alerts** — Customer Engagement → Settings → put the address you read on your phone in **Tell these addresses** and tick **A chat starts or needs a person** and **A ticket is raised**; they go from your connected mailbox (row 57). **(3) The PC Support Android app without Google Play** — GitHub → Actions → **Build phone apps** → Run → open the finished run → download the `android-support-…` file → on the phone open the `.apk` and allow "install unknown apps" (`docs/MOBILE-APPS.md`); it rings for calls and alerts for chats and tickets once `FCM_SERVICE_ACCOUNT` is set (Platform services says whether push is on). Where things are: tickets and reports — Customer Engagement → **Tickets**; chats — **Conversations**; strategy-call bookings — Settings → Platform services → **Strategy Call Booking** | your phone; app.protectedcentral.com; GitHub Actions | Answering customers when you are away from the computer |
| 62 | **Your support desk** (added 2026-11-25): Customer Support → **Customers** (only you see it). Who is online now, by plan (trial, trial ended, paid, AppSumo); **Message** someone (in their app, optionally by email — they reply in the app and it lands in Conversations); **Offer a call** (a Google Meet from your connected calendar; you hear when they join); **Ask for access** (they approve by email or in the app for 1–8 hours, are emailed when it starts and ends, and can end it any time — only then can you open their account); **Review** (read-only, recorded with your reason). **Email customers** sends an update or a marketing email to chosen plans from your mailbox. Unread replies: a customer who left a chat or ticket reply unread gets one reminder email after 2 hours (Settings → switch). **Yours:** press **Desktop alerts** once on the Customers tab; for phone alerts with the app closed, finish push (row 27, Part 4) | app.protectedcentral.com → Customer Support | Nothing — it works now; desktop and phone alerts need the two steps |
| 62 | **Done 2026-11-21 (at your yes): mail to azeem@ and support@ is forwarded to azeem654@gmail.com** by Cloudflare Email Routing (MX → Cloudflare, SPF now `include:spf.brevo.com include:_spf.mx.cloudflare.net`, one forwarding rule per address). Send a test mail to each from another account. Optional later: to have support@ land in the app's inbox instead, do the in-app steps below (the forwarding rule for that address is then replaced). Older text: **Make support@protectedcentral.com actually receive mail** (added 2026-11-16). **Why nothing arrives:** protectedcentral.com has **no MX record**, so mail to support@ bounces back to whoever sent it — Resend and Brevo only *send*, they never hold mail, so there was nothing for the app to collect. Fixed in the app, needs your one click after promoting: (1) **Actions → Promote testing to live**; (2) on **app.protectedcentral.com** → Settings → Platform services → **Email on customers' domains**: paste a Cloudflare API token (Custom token, all zones: Zone → Zone: Edit, DNS: Edit, Email Routing Rules: Edit, Zone Settings: Edit; Account → Account Settings: Read) and your account ID → **Save and check** (note: saving it also switches on **Your own domain** for customers — receive-only until you add a Resend/Brevo key there too); (3) under **Receive your own address here** press **Receive mail here** beside support@protectedcentral.com. It switches on Cloudflare Email Routing for that one address (nothing else on the domain changes), adds Cloudflare to your SPF record (keeping Brevo), and mail then lands in that mailbox's inbox in the app. Then send a test email to support@ from Gmail. Do it on live only — the address can be received by one site | app.protectedcentral.com → Settings → Platform services | Customers' and AppSumo buyers' emails to support@ reaching you |
| 63 | **Paste your new Google AI Studio keys (`AQ.…`) — several at once** (added 2026-11-16). The AI keys card no longer refuses a key for its first letters: Settings → Platform services → **AI keys** → paste one key per line (up to 20 a paste, 50 kept) → **Check and add keys**. Each is tested with Google before it is kept and the card says which line was added or refused and why. Make each key in a **different Google Cloud project** (keys in one project share one quota). Watch them work in **AI & cloud usage → AI keys — live** (refreshes every 15 s: which key is answering, which is resting after its limit and until when, calls, refusals, average reply time). Do it on **app.protectedcentral.com** — testing reads live's keys. **The test key you saved in the Claude environment** (`aistudio_Google_api_key_for_your_app_testing_tasks`) only reaches *new* Claude sessions — the session that built this started before it was saved, so it could not measure real reply speed; the next session can | app.protectedcentral.com → Settings → Platform services | AI keeping up with long Autopilot runs; the AQ. keys being usable at all |
| 64 | **Keep Google reviews working without paying Google yet: paste a free SerpApi key** (added 2026-11-17). Google's Places API needs a billing account (for you, a $30 prepayment). Until you can, the app reads every customer's Google listing through **SerpApi** instead — rating, review count and the ten newest reviews (Places gives only five). Make a free account at **serpapi.com** (no card, 250 searches a month) → *Your account* → copy the **API key** → in the app **Settings → Platform services → Google reviews without a Maps key (SerpApi)** → paste → **Save and test**. Do it on **app.protectedcentral.com** and on testing (separate databases). The app stops at 230 reads a month for the whole install and 15 a day per workspace, and the background check reads each workspace every three days; when the month's reads are used up, the Reviews screen says so by name. **Replies still need Google Business Profile (row 24).** The day you add the Google Maps key (row 23), Places takes over by itself — nothing to redo, the businesses customers already picked keep working. Prospect search is not affected (it uses Geoapify/OpenStreetMap until the Maps key exists) | serpapi.com, then app.protectedcentral.com and testing.protectedcentral.com → Settings → Platform services | Reviews → "Find your business on Google" for every customer, and AppSumo's reviewers meeting a working Reviews screen |
| 65 | **After the live check of 2026-11-18** (added 2026-11-18). (1) **Send AppSumo the new password** for appsumo-review-5@protectedcentral.com — it was changed on /appsumo during the test. (2) **Delete the trial account** aiautomationapp+t8@gmail.com in Sign-ups & trials if you do not want it. (3) The cancelled test booking in reviewer-5 can now be deleted: Booking pages → Bookings → its trash icon. (4) **Reviews is in the incubator** until the Google Maps key is paid for ($30 prepayment, row 23): it is off on live and on testing only. Meanwhile a refused Maps key now hands review reads to SerpApi (row 64) instead of failing. (5) Jobs & revenue, the online shop, the trade growth service (plumbing, electrical, HVAC, roofing), industry snapshots and medical billing are in the incubator as well (`docs/INCUBATOR.md`) — if the AppSumo listing mentions any of them, decide whether to change it. (6) AppSumo codes: the owner page now shows each batch's own numbers and "Made in all", so the 996 unused / 7 redeemed difference can be read off (the extra codes are in another batch). (7) Promote testing to live once you have tried it | app.protectedcentral.com; AppSumo partner portal | AppSumo's reviewers meeting only finished modules |
| 66 | **White-label: run the real-internet check, and (optional) switch on customers' own domains** (added 2026-11-18). Today's session found that a reseller's address (`theirname.protectedcentral.com`) showed **our** name and sign-in page to their clients; that is fixed (promoted to live on 2026-11-18), with a 49-check test. (1) Open a **local** Claude Code session and paste `docs/audit/LOCAL-SESSION-WHITELABEL-BRIEF.md` — it checks it on a real phone and network (use a spare domain, never chasepassion.com or gohighlevelinstitute.com). (2) Optional: customers' **own** domains (`app.theiragency.com`) need **Cloudflare for SaaS** on protectedcentral.com — Cloudflare said on 2026-11-18 it is not enabled. Follow **`docs/CLOUDFLARE-SAAS-SETUP.md`** click by click (2026-11-19: it ends in the new **Settings → Branding → Cloudflare for SaaS** card, owner-only, which tests the token with Cloudflare before switching the option on). Customers can then use `sales.theirdomain.com`, or the root `theirdomain.com` if their DNS supports it (the app explains GoDaddy's limit), for their **website or their client sign-in** (Settings → Branding → *Visitors see*). Free pages need nothing: `protectedcentral.com/<their-name>/<page>` (2026-11-19). The DNS landing spot is `whitelabel.protectedcentral.com`. **2026-11-19: done — promoted to live, all seven Cloudflare steps finished, the live card shows "Connected".** Left: the local session's real-domain test (brief Part B on wildwestcorp.com). Until then the app offers only the free subdomain, and says so. (3) The API keys you put in this session's environment were used only on local test copies (the screenshot Worker); nothing was saved anywhere. | Local session; Cloudflare dashboard | Proof white-label works on a phone; own-domain white-label |
| 67 | **Films and the AppSumo listing** (added 2026-11-20). (1) **Update 2026-11-21: the AppSumo films are voiced** (three Google keys now rotate, and the lite speech model takes over when all three are spent — row 68). The rest of this point is the older state: **The voiceovers are waiting on Google's free limit:** the key in the Claude sessions' environment (`.dev.vars`, `AI_API_KEY`) is on the free tier, which allows **10 speech requests a day per model**. The Autopilot film is voiced (Umbriel); the 18-minute module film, the AppSumo film and the drawn marketing film need about 12 more requests, so they finish over the next day or two by themselves when a session runs the commands in `docs/claude/site-demos-overhaul.md`. To have them done in one go instead, **switch billing on** for that key's Google project — all four films cost well under $1 of speech. (2) **AppSumo listing:** remove **AI Shorts** (your decision) and also **"Online shop and checkout with Stripe or Creem"** — the shop is in the incubator, so AppSumo buyers do not get it on the live app. Check Tier 3 says **35 workflows per business workspace** (the app's number, `lib/allowances.ts`). The app still gives deal holders 20/50/100 AI Shorts a month on paper while Video Studio is held back; say if you want those set to 0 (Plans & allowances, no release needed) | AppSumo partner portal; console.cloud.google.com → Billing (optional) | The films finished; AppSumo buyers expecting only what they get |
| 68 | **Upload the AppSumo film to YouTube, then paste the link and the new listing** (added 2026-11-21). **2026-11-24: done** — the film is on YouTube (YQb35-vU8wg) and a local session entered the listing; AppSumo shows "Updated version in review" and the public page has the new copy (`docs/audit/2026-11-24-appsumo-listing-results.md`). Left: ask AppSumo support to remove the hidden feature tags "Online shop and checkout" and "AI Shorts video" from the page data (not shown, not editable by you). The older steps follow. (1) The voiced long film is made: `marketing/demos/appsumo-lifetime-deal.mp4` (23 min, Protron narrating, no AI Shorts or shop) and a 2-minute cut, `marketing/demos/appsumo-short.mp4`. They are not in git (too large) — ask a session to send them, or re-make them with the commands in `docs/claude/site-demos-overhaul.md`. Upload the long one to YouTube (unlisted is fine). (2) Paste its link into AppSumo's description after "Watch the full actionable, detailed demonstration here." and into `marketing/appsumo/LISTING.md`. (3) Paste the rewritten listing from `LISTING.md` (Tier 1 = **3** business workspaces, your decision; **33** workflow templates) and upload the nine images in `marketing/appsumo/images/` in order. (4) Mail routing — done (row 62). (5) **To voice it yourself:** `marketing/demos/appsumo-lifetime-deal-for-voice.mp4` (silent, 24 min) with `…-for-voice-script.md` (every line with its start and end second) — record each line at its time, then a session can lay your recording under the picture | YouTube; AppSumo partner portal | The listing's demo link; buyers getting what the listing says; mail reaching you |
| 69 | **Protron now writes to customers in the live chat, and the daily email moved to the evening** (added 2026-11-21, on testing — live after you promote). Signed-in customers see **Your AI Live Business Manager** in the Help button: what Autopilot did, what waits for their yes (Approve / Not now / Approve all), campaign flags, a weekly question about their business; their answers feed the AI writers. The once-a-day email now goes at **5–8 pm their time from your system mailbox (support@)** instead of 7–10 am from their own mailbox, and lists unread chat messages with a *Read and reply* button. **Check:** your System email mailbox (Settings → Platform services → System email) is validated, or the email falls back to customers' own mailboxes; then promote | testing.protectedcentral.com, then Actions → Promote testing to live | Customers seeing Protron's updates and coming back daily |
| 70 | **support@ and azeem@ in the Unified Inbox, sending and receiving through Cloudflare** (added 2026-11-21). Done by Claude: protectedcentral.com is **onboarded for Cloudflare Email Sending** (cf-bounce MX/SPF/DKIM added by Cloudflare, root MX/SPF/Brevo and your DMARC untouched) and the app can send through **Cloudflare Email Service** (new choice in a mailbox's *How this mailbox sends*). Two test emails reached azeem654@gmail.com. **Left for you (or a local Claude session with your browser):** (1) Cloudflare → My Profile → API Tokens → create a token with Zone: Edit, DNS: Edit, Email Routing Rules: Edit, Zone Settings: Edit, Account Settings: Read and **Email Sending: Edit**; (2) app → Settings → Platform services → *Email on customers' domains*: paste it with account ID `bd4633cbf54178306a672c9974c32a96` → Save and check; (3) Settings → Email & SMS → Add mailbox for support@ and for azeem@protectedcentral.com, sending with **Cloudflare Email Service** (same token + account ID) → Save & validate; (4) Platform services → *Receive your own address here* → **Receive mail here** for each (this replaces today's forward-to-Gmail rule: mail then lands in the Unified Inbox); (5) Platform services → System email → choose support@; (6) send a test from Gmail to each and reply from the Unified Inbox | Cloudflare dashboard; app.protectedcentral.com → Settings | One inbox for support, mail sent from your own domain through Cloudflare |
| 71 | **Connect Claude Code so reported bugs and feature requests get fixed on your yes** (added 2026-11-25; testing-first flow 2026-11-28; on testing — live after you promote). Customers have a **Report a bug or request a feature** button beside Help (bug, improvement or new feature; screenshot, voice note, their words); each one is also a ticket. You get a phone push (PC Support app, row 27 Part 4), an alert in the app and an email to azeem@ **and** the Gmail copy: **once Claude Code is connected, each report starts on the testing site by itself** (no yes needed; at most 3 a day per customer workspace and 20 a day in all, then it waits for you; untick *Start each report on the testing site by itself* on Problem fixes to switch it off) and you are emailed "Started on the testing site". When it waits for you, the email offers **Fix it and put it on the testing site** or *Fix it and put it live*. Either way a Claude Code cloud session starts; the customer is told it is in progress with a time (about half an hour, an hour or two at most, for every kind; the report sheet promises the same) by email, in the app and on their ticket. When the fix is on testing you get **"Ready to test on the testing site"**: what changed, what the customer will see, what else is better, step-by-step test steps, and a **Push it live** button — that starts a second session that runs Actions → Promote testing to live (which also releases anything else waiting on testing); then the customer is told it is live (email, in-app, ticket resolved). **Until Claude Code is connected, a yes is only recorded.** Done so far (2026-11-28, local session): the scheduled task "Protected Central — Report a problem fixes" exists on azeem-654/calude with an API trigger and its own environment "Protected Central fixes" (Limited network, app. and testing.protectedcentral.com, package managers on, no connectors). **Still yours:** **Connected on testing 2026-11-28**: the task has the new prompt, a new token is saved on testing (digest hours 4, 12 UTC), and a test report started a session by itself that fetched the report and reported back within about a minute. (1) Do **not** press Push it live on the "TEST — nothing is broken" report: it changed nothing. (2) **Live has this work since 2026-11-28 (deploy #415), and Claude Code is connected on both sites** (token generated 18:50 UTC, saved on live and testing; hours 4, 12 UTC; "look into the waiting reports" ticked). If you ever press Generate token again, paste the new one on **both** sites, because a new token replaces the old. **Since 2026-11-29: bugs are fixed and put live by themselves; new features and improvements wait for your yes** (email buttons or a YES / YES LIVE reply). A bug fix is proved in the cloud session's sandbox first and stops on testing with a Push it live email when it cannot be proved, other unreleased work waits on testing, or it touches payments, sign-in or the database; you get "Fixed and live" when one goes live. Untick "Put bug fixes live by themselves" on Problem fixes to check each one yourself. Customers hear a chime, see the tab flash and a pop-up, and see their report at the top of the help button's menu. (3) **Still to try yourself:** the report button and a voice note on your Android phone and iPhone; the automatic screenshot once on testing with the tab on screen; after the next promotion, reply **YES** to a "Should I start fixing this?" email from the app's inbox (fixed on testing 2026-11-28, `fc0f7f4`). (4) "Fix it and put it live" waits for your yes, because staging also holds the unreleased webhooks and Google Sheets work. Whether a session can run Actions → Promote is proved by the first Push it live; if it cannot, it says so and you promote by hand, then press *It's live — tell the customer*. Replying **YES** (testing) / **YES LIVE** / **NO** to the email works only once support@ receives mail in the app (row 70 step 4). Each run uses your Claude plan's usage. Results so far: `docs/audit/2026-11-28-problem-fix-results.md` | claude.ai/code → Scheduled tasks; Customer Support → Problem fixes (testing, then live) | Reported bugs fixed and requested features built, tested by you before they go live |
| 72 | **Try AI phone calls on testing** (added 2026-12-10). Built and switched on only on testing.protectedcentral.com: a voice agent answers your Twilio number with Gemini Live and can ring people. (1) Twilio console → **Phone Numbers → Buy a number** with **Voice** ticked (about $1.15 a month in the US); UK and EU numbers need an address/ID bundle first (Regulatory Compliance). (2) testing → Settings → Email & SMS: make sure the Twilio Account SID + auth token are in (the same ones SMS uses). (3) Customer Support → Voice: make a voice agent, pick the **AI agent it speaks as** (its business description and published knowledge are all it knows), **Save and make it live**; under **Phone calls** choose the number → **Use this number** (this rewrites that number's Voice webhook in Twilio). (4) Type your mobile under **Call me to test** → **Call me**; then ring the number from your phone. Both calls appear in the call log with a transcript. (5) Approve the per-plan phone minutes (Advanced 200, Scale 900 a month; trial 10) or change them on Plans & allowances. Cost: Twilio charges your Twilio account about $0.0085/min inbound and $0.014/min outbound to US numbers, plus about $0.004/min for the media stream; the AI is about $0.01–0.03/min on your Google key. Outbound calling for marketing in the US needs prior express written consent (TCPA) and registering the number (STIR/SHAKEN / CNAM) avoids "Spam likely"; calls only go out in the linked AI agent's hours and never to a number that replied STOP. Steps in full: item 18 below | Twilio console; testing.protectedcentral.com | AI answering and making phone calls |
| 73 | **Try the docked Protron on testing, then decide three things** (added 2026-12-10). On testing.protectedcentral.com Protron now sits on the right of every screen (a quarter of the window), talks while it works, and can press Send / Launch / Publish after the customer says "yes" (never Delete, Pay, billing, invites or connections). (1) Try it: say "set up an email campaign to my leads" and watch. (2) Decide the **pricing proposal** in `docs/PROTRON-ROADMAP.md` (live-talk minutes and agent steps per plan, the $39 Hands-Free add-on) — nothing is charged until you agree and it goes into the plans table. (3) When you want Phase 2, open a **Chrome Web Store developer account** ($5) for "Protron for Chrome". (4) ~~Say when to Promote testing to live~~ — **promoted 2026-12-11** at your word (deploy run 48741976248). | testing.protectedcentral.com; `docs/PROTRON-ROADMAP.md` | Protron always on screen, voice first, presses Send with your OK |
| 74 | **Try Protron for Chrome, then put it in the Chrome Web Store** (added 2026-12-10). Built and working on testing; loaded by hand for now. (1) Install it: on a computer with this repository, run `npm run build:extension`, then Chrome → `chrome://extensions` → Developer mode on → **Load unpacked** → the `extension/dist` folder (your local Claude Code session can do this for you). (2) testing.protectedcentral.com → Settings → Integrations → **Protron for Chrome** → **Connect this browser** — it connects by itself when the extension is installed there; otherwise type the code into its side panel. (3) Open the side panel from Chrome's toolbar and try a Google Sheet, a job application (it stops at Submit for your yes) and a contact form. (4) Approve the **Protron for Chrome steps** per plan (Advanced 1,000, Scale 6,000 a month; trial 50) or change them on Plans & allowances. (5) For customers: a Chrome Web Store developer account ($5), a privacy policy that names page text and screenshots, then upload `extension/dist` zipped — review takes days to weeks because it asks to read every site. If the Store gives it a different ID, put it in the app's `VITE_PROTRON_CHROME_ID`. | Chrome on your computer; testing.protectedcentral.com; Chrome Web Store | Protron working in your customers' own browser tabs |
| 75 | **Al-Azeem Engineering: what only you can give the construction modules** (added 2026-12-12; plan and progress in `docs/CONSTRUCTION-PLAN.md`; all of it on testing only). (1) **WhatsApp**: in Meta Business (business.facebook.com) create a Meta app with the WhatsApp product, add Al-Azeem's business number, create a **System User** with a permanent token (permissions whatsapp_business_messaging and whatsapp_business_management). On testing.protectedcentral.com → Settings → Integrations → **WhatsApp Business**, paste the Phone number ID, the WhatsApp Business Account ID, the token and the App secret → **Save** → **Check with Meta**; then in the Meta app → WhatsApp → Configuration paste the Callback URL and Verify token the card shows and subscribe to **messages**. Create a welcome template (Urdu and English) in WhatsApp Manager and press **Sync templates**. Meta charges per message to your Meta account (about $0.047 marketing / $0.015 utility in Pakistan). (2) **Estimating**: the engineer fills Estimating → **Rate library** — kg of steel per m² for each building type, purlin and girt spacing and weight, tank plate thicknesses, tonnes per truck — and you fill the PKR rates and transport per city. Nothing is assumed: a blank rate leaves its line unpriced. (3) Choose **Construction** in Settings → Features on Al-Azeem's workspace, and install the **Steel construction** snapshot from Industry snapshots. (4) **Design reviews and quotations** (Estimating → **Settings**): the letterhead (company name, address, NTN, STRN); the engineer's name, PEC number and login email — then invite that email under Settings → Team & Permissions, because only that login can approve a design; the reviewer of held quotes; both **sales tax rates** (goods, and services with the province) as your tax adviser confirms — quotes stay off until both are set; the payment milestones; scope, exclusions and terms; and the **approval limits** (minimum margin, maximum discount, largest total sent on its own) — until those three are set every quote waits for a person. Optional: a Meta-approved utility template for quotes ({{1}} name, {{2}} link) and your own Urdu summary for the client's page. Quotes go out by email (PDF attached) once a mailbox is connected, and by WhatsApp once (1) is done. (5) **Project tracker and invoices** (Estimating → **Settings** → *Payments* and *Project tracker*): the bank account title, bank and IBAN (or account number) and/or the **Raast ID** clients pay to, and how many days they have to pay (blank = due on the day it is issued) — **no milestone invoice is sent until a way to pay is there**; the site supervisor's name and login email, then invite that email under Settings → Team & Permissions (only that login, or you, moves stages and uploads photos; it never sees money); change the stages if Al-Azeem's differ from the spec's eight; leave *Hold the next stage while its milestone is unpaid* on unless you want work to continue regardless. On each new project, choose under *Milestone invoices* when each payment after the first is raised (for example "On delivery" when Dispatch is done). Optional: a Meta-approved utility template for site updates ({{1}} name, {{2}} project page link) for clients who have not written in 24 hours. On testing, WhatsApp cannot fetch site photos (the testing password lock); the text update with the project page link still goes. (6) ~~Decide which Pakistani gateway~~ — **PayFast, per the spec (2026-12-14); see row 76.** Bank transfer and Raast with matching (a CSV bank statement, a receipt they upload, or by hand) keep working beside it. | Meta Business; testing.protectedcentral.com | Al-Azeem's enquiries answered on WhatsApp, priced from real rates, signed by the engineer, quoted with your rules, tracked on site and invoiced by milestone |
| 76 | **Al-Azeem: quote reminders, PayFast and WhatsApp calls** (added 2026-12-14; all on testing only; `docs/CONSTRUCTION-PLAN.md` ledger). (1) **Quote reminders** run by themselves (days 1, 3, 7, 14, 30 after a quote is sent, by email and WhatsApp, until the client accepts, declines, replies, asks a question or says STOP). For clients who have not written in 24 hours, make a Meta-approved **utility template** for reminders ({{1}} first name, {{2}} the quote link) in WhatsApp Manager, press Sync templates, and name it in Estimating → Settings → **Follow-ups**. If you use a pipeline other than the Steel construction snapshot, choose there which stages mean "quote sent" and "won". A reply to a mailbox the app does not read cannot be seen — press **Stop reminders** on the quote when a client answers that way. (2) **PayFast**: open a PayFast merchant account (gopayfast.com) for Al-Azeem — it settles to your bank. In Estimating → Settings → **Online payments — PayFast**, paste the Merchant ID, merchant name and Secured Key, keep **Sandbox**, press **Check with PayFast**, then open a client's project page and pay one test invoice with PayFast's sandbox details. **That one test payment is the proof that matters**: PayFast's integration guide is not public, so the token and checkout were checked against PayFast's sandbox (2026-12-14) but the signed confirmation that marks the invoice paid has not yet come back from a real payment. If the invoice turns Paid, switch the mode to **Live** and press Check again; if not, send the session the project's activity line and PayFast's guide. Nothing is ever marked paid without PayFast's signature, so a mismatch fails safe. (3) **WhatsApp calls answered by the AI**: needs (a) WhatsApp connected (row 75), (b) a messaging limit of at least **2,000 a day** on the number (Meta's rule), (c) **Twilio** connected (Settings → Email & SMS) — the call reaches the AI through a secure SIP domain on your Twilio, and (d) a **voice agent** set to live (Customer Support → Voice; give it a transfer number for "put me through"). Then Settings → Integrations → WhatsApp Business → **Answer WhatsApp calls**. Make a test call from your own WhatsApp in Urdu and in English — this path (Meta → SIP → Twilio) has been built from both sides' documentation but **not yet tried on a real call**; if it does not connect, the Twilio debugger (console.twilio.com → Monitor) shows why. To call a client, ask permission first (one request a day, two a week) with **Ask permission to call**, or with a Meta-approved template that has a call-permission button; when they tap Allow, press **Call on WhatsApp**. Calls clients start are free on WhatsApp's side; Twilio bills its SIP minutes to your Twilio account; the AI counts against your plan's voice minutes. | Meta Business; PayFast; Twilio; testing.protectedcentral.com | Clients chased on every quote, paying invoices online, and talking to the AI on WhatsApp |
| 77 | **Vapi as a second way to run AI phone calls** (added 2026-12-14; on testing only, like all AI calls). You asked for it from another chat. (1) Open a Vapi account (dashboard.vapi.ai) and add a payment method — **you pay Vapi for every minute any workspace uses** (about $0.08–0.13 a minute, plus Twilio's own charge on imported numbers); each workspace's minutes count against its plan's phone minutes, so a plan's allowance is your cost ceiling — check the plan numbers in Plans & allowances still cover it. (2) Settings → Platform services → **Vapi**: paste the **private** API key and the model you want, written as provider/model the way Vapi lists it (Assistants → Model) → Save → **Check with Vapi**. (3) Customer Support → Voice → a voice agent → **Prepare on Vapi**, then **Talk to it in your browser** (a free test of the voice, Urdu and English), then either **Use on Vapi** for the workspace's Twilio number or **Free US test number** (US only, answers calls only). Calls are not recorded (you chose transcripts only); transcripts land in the call log. Nothing has been tried against a real Vapi account yet — the first browser test shows whether Vapi accepts the settings as sent; if it refuses, the screen shows Vapi's own words. | dashboard.vapi.ai; testing.protectedcentral.com | Voice agents on Vapi |
| 78 | **Office mode and AI staff — confirm the prices, connect PayFast for office bills, make one sandbox payment** (added 2026-12-16; on testing only — `docs/claude/office.md`). (1) **Prices**: they are your 16 Dec figures exactly (office $9/$19/$29 and Rs 1,999/4,999/6,999; salaries $15 manager, $5 receptionist, email marketer, social media and accounts, $20 designer, $25 video editor, with the rupee prices you gave; caller plans $15/$35/$99 and Rs 2,999/6,999/19,999; yearly at ten months). Confirm them, or say what changes — they live only in `worker/src/lib/allowances.ts`. **Decided 2026-12-16:** staff work no longer uses the customer's AI credits — each salary includes **working hours** a month instead, and past them the customer is asked to buy **overtime**. You confirmed these numbers on 2026-12-17: hours manager 40, receptionist 50, email marketer 40, social media 20, accounts 30, designer 40, video editor 40; a task or goal takes 6 minutes, a message 1; overtime packs 10 / 25 / 60 hours at $2 / $4 / $8 and Rs 499 / 999 / 1,999, good to the end of the month. The **caller plan** adds its minutes to the AI phone call allowance, but AI phone calls are still in the incubator. *Optional:* to send the renewal invoice by **WhatsApp** too, create a **utility** template in WhatsApp Manager on one of your own workspaces' numbers with three values (the amount, the due date, the link), Sync templates, then choose it on the AI office page under *Renewal invoices by WhatsApp*. (2) **PayFast for office bills** — your own Protected Central merchant account, separate from Al-Azeem's: on testing.protectedcentral.com open **AI office** (Workspace menu, or the briefcase at the top right) → scroll to *Office bills in rupees — your PayFast account* → paste the **sandbox** Merchant ID, merchant name and Secured Key → **Save** → **Check with PayFast**, and give PayFast the confirmation address the card shows. (3) **One sandbox payment**: with a second (customer) login on a paid plan, rent a Small office, hire one staff member, set *Pay in* to rupees, press **Pay with PayFast** and pay with PayFast's sandbox card; the bill should turn paid and the staff member start work. Card payment in dollars needs the processor already connected under Settings → Billing (a one-time checkout per bill, not yet a recurring subscription). | testing.protectedcentral.com → AI office; PayFast merchant portal | Selling office rental, AI staff and caller plans; paying in rupees |
| 60 | **Send yourself one "Report a problem", then promote** (added 2026-11-14). In the app, press the **Help** button → **Report a problem** (since 2026-11-15 the floating Protron is not on live; its report and its answers moved into the Help button) → describe anything → **Send report**. It is also saved as a ticket (Customer Engagement → Tickets) and shows under Help → **Check ticket status**. It should arrive at **support@protectedcentral.com** and, as a second copy, **azeem654@gmail.com**, with the screenshot attached and Reply-To set to the customer. It sends from support@ only when that mailbox has passed **Save & validate** (row 57); with no validated mailbox the customer is told to use the Help button's ticket instead. Also on live once promoted: Protron is now **support only** (it no longer creates or sets anything up) and **AI Video Studio shows only the Media Library** — editing and Shorts are in the incubator (`docs/INCUBATOR.md`) until you have the fixes you want. **If your AppSumo listing promises AI Shorts or video editing**, decide whether to change the listing while they are held back — the plan numbers were not changed | testing.protectedcentral.com, then Actions → Promote testing to live | You receiving problem reports with screenshots |
| 46 | **Have a lawyer read the legal pages, and decide what is left** (added 2026-11-11; updated 2026-11-11). **Decided by you and applied:** a 14-day refund of the first payment of a new in-app subscription (once per account; renewals not refunded) in the Refund Policy and Terms; the legal identity "Protected Central, Delaware, United States" with Delaware and US federal law governing (US contract law is state law, so "USA" is written that way — change `GOVERNING_LAW` in `legalText.ts` if your lawyer prefers otherwise); the hosted-mail daily cap (trial 50, Advanced 500, Scale 2,000, AppSumo 150/300/500 — change them in Sign-ups & trials → Plans & allowances); managed buying off on live (#48). **Still yours:** a lawyer's read of those pages; whether the home page's sample prospecting figures stay, and under what label; whether "Google Business Profile replies" stays before Google grants access (#24); whether the lifetime-deal limits fit real unit costs. Reasons in `docs/audit/OPUS-HANDOFF.md` §4 | a lawyer; the app | AppSumo submission |
| 47 | **Check for old rows under the shared `__agency__` name** (added 2026-11-11 with the T-1 fix). Most routes now refuse that name, so anything stored under it before is no longer reachable. Run `SELECT COUNT(*) FROM crm_projects WHERE account_id = '__agency__'` (and the same on `crm_portfolios`, `crm_products`, `crm_mailbox_accounts`) on the live database. If any come back, say whose they are and they can be moved to that person's own bucket | Cloudflare → D1 → crmpro (live) → Console | nothing until a customer misses something |
| 49 | **Send bounces and complaints back to the app** (added 2026-11-11, E-7). Settings → Platform services → Email on customers' domains shows a webhook address. In Resend → Webhooks → Add endpoint (events `email.bounced`, `email.complained`), or Brevo → Transactional → Settings → Webhook (hard bounce, invalid email, spam), paste it; for Resend, paste the endpoint's signing secret back into the same screen and save. **Until then, only bounce messages that land in a mailbox are caught** | resend.com or brevo.com, then the app | Hard-bounced addresses being mailed again, which spends the shared sending key's reputation |
| 50 | **Subscribe the payment webhooks to refunds and disputes** (added 2026-11-11, M-5). In Stripe → Developers → Webhooks, add `charge.refunded` and `charge.dispute.created` to the endpoint for `/api/billing-webhook.php` (Creem: `refund.created`, `dispute.created`). Until then, refunded subscription payments still earn commission | dashboard.stripe.com (or Creem) | Commissions paid on refunded money |
| 51 | ~~Try Protron on testing~~ — superseded by row 55: Protron is live (2026-11-13), with one friendly voice (the robot "commander" voice was removed) | app.protectedcentral.com | Nothing |
| 1 | **Fund the Openprovider balance** and switch on their recurring auto top-up | openprovider.eu → Finance | Every domain sale. Checkout refuses orders while it is short |
| 3 | **Change the master password** | Settings → Security | Security |
| 4 | **Reset the testing site's password**, or create its owner account. *Since 2026-10-26 https://testing.protectedcentral.com is locked* (item 37): a sign-in page first asks for the testing site's username and password (a page of the site's own since 2026-12-14, not the browser's pop-up), then opens on the staging copy of the website; press **Sign in** at the top to reach the testing app. Everything pushed to staging is visible there | testing.protectedcentral.com | Being able to sign in to staging at all. See "The testing site has one account" below |
| 5 | **Google Calendar — done 2026-11-24; now answer Google's review.** The scope (`calendar.events` only) is added, branding is verified and published, protectedcentral.com is verified in Search Console, and verification was **submitted** ("Your app's data access is under review", up to 4–6 weeks; Trust and Safety's first email due within 3–5 days). Tested on live: busy times are blocked, booking/reschedule/cancel update the Google event and its Meet link (`docs/audit/2026-11-24-calendar-results.md` on `local/results`). **Yours:** (a) watch your Gmail and support@protectedcentral.com for Google's email and answer it; (b) the consent screen's *User support email* is still your Gmail — Google offers only the signed-in account or a Google Group it manages, so to show support@ either sign in to Cloud as a Google account at support@protectedcentral.com (made project Owner) or make a Google Group with that address; (c) optional: delete the "Calendar Test" contact the test left in Contacts | console.cloud.google.com, your inbox | Until Google approves, customers connecting a calendar see an "unverified app" warning and only 100 can connect |
| 6 | *Optional* — **choose a voice provider** | — | AI voice. Nothing else; the rest of Customer Engagement works without it |
| 8 | **Turn on 2-step sign-in for azeem@protectedcentral.com** | app → Settings → Security & Privacy → 2-step sign-in → Turn on | The owner account can connect payments and change settings for everyone; a password alone should not be enough. See 22 |
| 9 | **Create the mailbox `security@protectedcentral.com`** (or an alias to yours) | your mail host | The Trust Center and `/.well-known/security.txt` publish it as the place to report vulnerabilities; until it exists those reports bounce |
| 10 | **Confirm billing is enabled on the Google Cloud project behind the AI key** | console.cloud.google.com → Billing | What the Trust Center may say about AI training. On a free-tier key Google may use prompts to improve its products; on a paid one its terms say it does not |
| 13 | **Set `CREDENTIAL_WRAP_KEY`** on both Workers — a long random string, different for each, **never changed afterwards** | Cloudflare → Workers & Pages → `crmpro` (and `crmpro-staging`) → Settings → Variables and Secrets → Add → type *Secret* | Encrypting the key that encrypts every stored password and API key. Until it is set, a database export contains both. See 23 |
| 14 | **Add the repository secret `BACKUP_PASSPHRASE`** — a long random phrase, also kept somewhere outside GitHub | GitHub → the repository → Settings → Secrets and variables → Actions → New repository secret | The nightly encrypted database backup (`backup.yml`). Without it the job warns and takes nothing |
| 15 | **Switch on R2, and give the deploy token R2, Containers and Workers AI** — then re-run the deploy | dash.cloudflare.com → R2 → *Enable*; My Profile → API Tokens → edit the token used by GitHub | AI Video Studio. Until all three are there, Video Studio creates projects and says which part needs setting up; nothing is processed. See 29 |
| 17 | *Optional* — **Give screen sharing a relay** so it works through strict office firewalls: create a TURN key and add `TURN_KEY_ID` and `TURN_KEY_API_TOKEN` as secrets on both Workers | Cloudflare → Realtime → TURN Server → Create; then Workers & Pages → `crmpro` (and `crmpro-staging`) → Settings → Variables and Secrets | Screen sharing for the few customers whose network refuses a direct connection. Without it those calls can still switch to Google Meet once item 5 is done. See 25 |
| 18 | **Do not put a free trial on the subscription price** in Stripe or Creem. The 7-day trial is now the app's own (added 2026-09-30): every sign-up gets 7 days with no card, and pays at the end through Plan & billing. A trial on the processor's price as well would give a second free week to everybody who pays. If your price already carries one, remove it. | Stripe → Products → the plan's price (or the Creem product) | Nobody getting 14 free days instead of 7 |
| 19 | **Set your kickoff-call booking link**, signed in as azeem@protectedcentral.com: Workspace → **Sign-ups & trials** → Kickoff call & welcome → paste a booking page (your own under Booking pages, or any calendar link) → Save | app.protectedcentral.com | The "Book a free kickoff call" button on every trial customer's trial bar, help card and welcome message. Until it is set those buttons are simply not shown |
| 20 | **Read the onboarding emails and pick your digest hour**, signed in as azeem@protectedcentral.com: Workspace → Sign-ups & trials → *Onboarding emails* (the day 1, 3 and 5 wording — they are on by default) and *Daily digest* (the hour, in your own time zone, and where it goes) → Save. Press *Send me today's digest now* to see one | app.protectedcentral.com | Both send from the mailbox in item 15; until it validates, nothing goes |

| 19 | **Send renewal and cancellation events to the app** — in Stripe → Developers → Webhooks → your endpoint for `/api/billing-webhook.php`, add the events **`invoice.paid`**, **`invoice.payment_failed`** and **`customer.subscription.deleted`** (keep `checkout.session.completed`). On Creem, add **`subscription.paid`**, **`subscription.canceled`**, **`subscription.expired`** and **`subscription.past_due`** (or all events — step 4 below) | Stripe or Creem dashboard | The plan a customer paid for (since 2026-10-02 a payment sets it — Agency's 12 sub-accounts, Network's unlimited — and a cancellation ends it), and the affiliate program's commissions on every renewal. Without them only the first sign-up is seen, and a cancelled customer keeps their plan |
| 19a | **Stripe only: switch on the customer portal once** — Stripe → Settings → Billing → **Customer portal** → **Save** (the defaults are fine). Creem needs nothing | Stripe dashboard | "Manage billing & payment method" on a subscriber's Plan & billing screen: changing a card, seeing invoices, cancelling. Until it is saved, Stripe refuses and the screen says so |
| 20 | **Pay affiliates once a month** — Affiliate program → Manage program shows what is payable and where each affiliate wants paying; pay them, then press **Mark paid** | app.protectedcentral.com/affiliate | Affiliates being paid. The app records commissions; it never sends money |
| 21 | **Have the lawyer read the Affiliate Program Terms** too (`/affiliate-terms`, from `AFFILIATE_TERMS` in legalText.ts) | a lawyer | The program's promises being exactly what you mean |

| 22 | *For resellers, nothing to do* — tell them where it is: **Agency & clients → Billing** connects *their own* Stripe or Creem, sets each client's monthly price, and makes the link the client pays through. The money goes to the reseller; you never hold it | — | Resellers charging their clients at their own price |
| 23 | **Set the Google Maps key — it turns on prospect search *and* Google reviews for every customer.** Enable **Places API (New)** in Google Cloud (billing must be on), make an API key restricted to it, paste it in the app: **Settings → Platform services → Google Maps key (Places API)** → Save key → **Test connection** | console.cloud.google.com, then app.protectedcentral.com and testing.protectedcentral.com | Contacts → Find businesses on Google Maps, the AI Sales Agent's lead search, and every customer's Reviews screen. Until it is set, prospect search says "Prospect search needs the Google Maps key — the owner sets it in Settings → Platform services" and offers OpenStreetMap instead. Step by step in 16 |
| 25 | **Add two or three backup AI keys** — each from a **different Google Cloud project** (keys in one project share one quota). aistudio.google.com/apikey → Create API key → *Create API key in new project* → copy; then in the app **Settings → Platform services → AI keys — main and backups** → paste → **Add backup key** (it is proved with Google before it is kept). Use the arrows to set the order and **Test** to check one | aistudio.google.com, then app.protectedcentral.com and testing.protectedcentral.com | Customers never seeing an AI error when one key hits its limit: every AI call moves to the next key on its own (added 2026-10-02) |
| 25a | **Add your OpenRouter key as a backup AI key** (2026-11) — in the app **Settings → Platform services → AI keys — main and backups** → paste the `sk-or-…` key → **Add backup key** (it is checked with OpenRouter first), on app.protectedcentral.com and testing.protectedcentral.com. It was only given to a Claude session's environment, which the live site cannot read. Keep it **below** your Google key: OpenRouter's free tier is about 50 requests a day (1,000 after buying $10 of credit) | openrouter.ai/keys, then the app | AI keeps answering — including reading screenshots — when the Google key hits its limit; recordings and web search still need Google |
| 26 | **Cap Google Maps so it can never bill** — console.cloud.google.com → the Maps key's project → **Google Maps Platform → Quotas** → *Places API (New)* → **SearchTextRequest per day** → Edit → **32** (32 × 31 days stays inside the 1,000 free Enterprise searches a month; the search asks for phone and website, which is the Enterprise price, $35 per 1,000 after that). Put the project on its own billing account and add a budget alert. Also read the note on Google's terms in the reply of 2026-10-02 before relying on Google for imports | Google Cloud console | Prospect search costing nothing. A budget alone does not stop spending; a quota does — searches past it fail, and the app then offers OpenStreetMap |
| 27 | **Switch on the free business directory** — *done on testing.protectedcentral.com 2026-10-02; still to do on app.protectedcentral.com (the two sites keep separate keys)* — myprojects.geoapify.com → sign up (free, no card) → create a project → copy its **API key** → in the app **Settings → Platform services → Free business directory (Geoapify)** → paste → **Save key** (it is tested with Geoapify at once). Do it on both sites | geoapify.com, then app.protectedcentral.com and testing.protectedcentral.com | Prospect search at no cost to you: Contacts → Find businesses and the AI Sales Agent search it first (3,000 free credits a day, 20 businesses a credit; the app stops at 2,800 and falls back to OpenStreetMap). Without it the free directory still works, on OpenStreetMap's own slower servers (added 2026-10-02) |
| 28 | *Optional* — **Connect an email finder & verifier** so AI Prospecting can say a mailbox *exists*, not only that its domain takes mail. Recommended: **Hunter** (finds published addresses of named people *and* verifies; free plan 25 searches + 50 verifications a month). Or ZeroBounce (verifies, 100 free a month) or MillionVerifier (cheapest in bulk). Make an account → copy the API key → in the app **Settings → Platform services → Email finder & verifier** → choose the service → paste → **Save key** (it is proved at once on the provider's free credits call). Do it on both sites | hunter.io (or zerobounce.net / millionverifier.com), then app.protectedcentral.com and testing.protectedcentral.com | The "Verified" badge, catch-all and spam-trap detection, and "Search the web for named people" in AI Prospecting (added 2026-10-03). Without it every address still gets the free checks — format, domain, mail server, throwaway inboxes — and is labelled "Domain OK", not "Verified". Your credits serve every customer: each workspace is capped at 100 checks a day and 10 web searches a day |
| 29 | *Optional* — **Switch on "Verified business directories"** (the UK company register) in AI Prospecting: developer.company-information.service.gov.uk → register (free, no card) → *Your applications* → create one → *Create new key* → choose **REST** → copy the key (a long code with dashes) → in the app **Settings → Platform services → Verified business directories (Companies House)** → paste → **Save key** (tested at once). Do it on both sites | developer.company-information.service.gov.uk, then app.protectedcentral.com and testing.protectedcentral.com | Customers searching active UK companies by trade and town, with their directors named (added 2026-10-03). Until it is set the tab says it is not switched on; business directories and Google Maps are unaffected |
| 30 | **Do row 27 on app.protectedcentral.com before customers use daily prospecting** — an AI Autopilot project can now find prospects every day (its **Prospects** tab, or *Search this every day* in AI Prospecting). It searches the business directories on *your* Geoapify credits, shared by every customer: the app stops at 2,000 a day for these daily searches and uses OpenStreetMap after that, which is slower | Settings → Platform services on app.protectedcentral.com | How many prospects a day the finders can add (added 2026-10-03) |
| 31 | **Approve Scale's new allowance and the yearly prices** (updated 2026-10-29, from your specification). Done in the code, on staging: yearly billing is back at the old discount — ten months' price: **Advanced $970/year** (the price Growth's yearly was sold at) and **Scale $2,970/year** (the same discount applied to $297; please confirm). The $97 plan is called **Advanced** everywhere a customer reads it (its id stays `growth`, so no subscriber, invoice or processor subscription changes). **Scale now allows about 1.5× what Pro did on every meter** (60 business workspaces, 40 sub-accounts, 30,000 AI requests, 600 Shorts, 450 GB … — the full list is in `docs/PRICING.md`); these were not given to me, so they are proposed, not final: change any of them under Workspace → Sign-ups & trials → *Plans & allowances*. **Nothing to create in Stripe or Creem**: checkout makes each price itself. Live changes only when you promote staging | docs/PRICING.md, then testing.protectedcentral.com | What new customers are charged and allowed |
| 32 | ~~Check the strategy call's hours~~ — **approved by the owner 2026-10-26**: weekdays 09:00–17:00 New York time, 30-minute calls, a day's notice, 15 minutes between calls, at most 6 a day, on both sites. Change them any time under **Settings → Platform services → Strategy Call Booking**; untick **Taking bookings** to stop it | — | — |
| 33 | ~~Approve the growth service terms~~ — **approved by the owner 2026-10-26** as published at **/growth-service-terms** (180-day attribution, 3-month minimum then 30 days' notice, statements queried within 10 days, invoices due in 15, 1%/month interest when overdue, liability capped at 3 months' fees, no guaranteed results). A lawyer's read before the first signature — especially of the performance fee, your state's interest rate, the governing-law state and the calling plan — is still advised; tell the assistant if they want any wording changed | — | — |
| 34 | **Medical billing price — legal and compliance review before the first signature** (updated 2026-10-28). /medical-billing now publishes **$300 setup + $87/month + 5% of eligible net collections on claims handled under the signed agreement**, said there to be subject to legal and compliance review. Before taking a practice: a lawyer/compliance review of percentage-of-collections billing for your state and the practice's payer contracts (some prohibit it — the page says a different basis is agreed then), a written agreement stating the basis and exclusions, a **BAA template**, and confirmation that each service that would touch patient data (Cloudflare, the mailbox provider, any AI) is covered by a BAA or kept away from it. The monthly statement is in Medical billing → **Fee statement** (posted payer payments − take-backs × 5%); it is a calculation for review — it invoices and charges nothing **Since 2026-10-29**: `docs/MEDICAL-INTEGRATIONS.md` lists what any future medical integration must meet (BAA chain, minimum necessary, logging, test data first), and the app now refuses or removes patient-looking details sent to the AI, campaigns, support tickets and chat. The Fee statement tab says a qualified attorney must review the percentage-of-collections fee against your state's law and each practice's payer contracts before it is used commercially. Nothing claims HIPAA compliance | a lawyer and a compliance adviser | Selling medical billing at that price, and any patient data |
| 35 | ~~Decide whether the software plans stay on the home page~~ — **superseded 2026-10-28 by your specification**: the home page shows the software plans ($97/$297/Custom) under *Software pricing* and the four managed services, each priced, under *Managed services* — never in one table | — | — |
| 39 | **E-commerce service — have a lawyer review the agreement templates** (updated 2026-10-29). Templates now exist: signed in as azeem@protectedcentral.com, **Workspace → Growth service → E-commerce agreement templates** → New client draft. Fill in the term, renewal, notice, payment terms, monthly scope and so on; it drafts a **Service Agreement** and a **Scope of Work** (download, print to PDF or copy). The fee, what the client pays separately, the client's duties and "no guarantee" come from the same words as /ecommerce-management-services. Every page says DRAFT; terms you leave blank print as "[to be agreed]" — governing law, liability cap and confidentiality length are deliberately never pre-filled. Have your lawyer approve the wording once before the first client signs | a lawyer; Workspace → Growth service | Signing the first e-commerce client |
| 41 | **AppSumo: confirm the tiers, then make the codes** (added 2026-11-04). Three lifetime tiers now exist — **AppSumo Tier 1/2/3** (one, two or three stacked codes), with the numbers proposed in chat on 2026-11-04 (`worker/src/lib/allowances.ts`). They **must match what you entered on AppSumo's Pricing tab**; change any number under Workspace → Sign-ups & trials → *Plans & allowances*. Then, signed in as azeem@protectedcentral.com, open **app.protectedcentral.com/appsumo** → *Make codes* (the file downloads once — keep it) and upload it at AppSumo's **Redemption** step, with redemption URL `https://app.protectedcentral.com/appsumo`. Give AppSumo's reviewers two or three codes from it. When AppSumo refunds somebody, paste their code under *A refunded code*. **If AppSumo's Redemption step asks for Licensing instead of codes** (added 2026-11-04): paste the two addresses shown on /appsumo → *Activate button* into the Partner Portal, then add `APPSUMO_API_KEY`, `APPSUMO_CLIENT_ID` and `APPSUMO_CLIENT_SECRET` as Secrets on the `crmpro` Worker. The card ticks each one. **Before you submit** (updated 2026-11-04 evening): your name is on the site, support@ exists and is published, the policies and the video are signed off. The help button is on. Still open and the first thing AppSumo's testers hit: **23 and 27 on app.protectedcentral.com** (prospect search), **42** (open the Lead library so every customer search asks it first) and **8** (2-step sign-in). **The reviewers' logins and the email:** /appsumo → *Logins for AppSumo's reviewers* → *Make two reviewer logins* → *Copy email* → send to partners@appsumo.com (`docs/appsumo/EMAIL-TO-APPSUMO.md`). The submission kit is `docs/appsumo/SUBMISSION-KIT.md` | app.protectedcentral.com/appsumo, then AppSumo's Partner Portal | AppSumo buyers getting their plan. Live on app.protectedcentral.com since 2026-11-04 |
| 42 | **Open your Lead library to customers' searches** (added 2026-11-04). AI Prospecting and every project's daily prospecting now ask the library **first** and go to the web only when it has nobody who matches — but a customer's search reaches it only while it is open. Signed in as azeem@protectedcentral.com: **Settings → Platform services → the Lead library card** → tick the statement that you have the right to share the data (it is yours to make; see `docs/LEAD-DIRECTORY.md` on licensed data) → **Open it to customers' business workspaces**. Your own searches already ask it first | app.protectedcentral.com/settings (Platform services) | Customers' and AppSumo reviewers' searches reaching your uploaded contacts |
| 43 | **Put azeem@ and support@ in your Unified Inbox** (added 2026-11-04). Signed in as azeem@protectedcentral.com: **Settings → Email → Paste your mail settings** → paste both, one per line, as `azeem@protectedcentral.com  <password>` and `support@protectedcentral.com  <password>` (for Google Workspace or Microsoft 365 with 2-step on, use an **app password**) → review → **Connect and test all**. Both then show in **Conversations → Unified Inbox**, and replies to buyers can go from support@. Only you have those passwords, so this cannot be done for you | app.protectedcentral.com/settings | Seeing AppSumo buyers' mail to support@ beside your own |
| 44 | **Check the help button after promoting** (added 2026-11-07). It now offers *Live chat*, *Submit a ticket* and **Book a strategy call**; *Start an online call* and *Share your screen with us* are off (your request). The chat is answered by an assistant that knows the product, plans and AppSumo tiers from the same table as the pricing page, and hands over to you when it should. Two things only you can do: (1) make sure **strategy-call bookings are open** (Workspace → Strategy call), or that button leads to the enquiry form instead; (2) ~~decide whether the plans should still list screen sharing~~ — **done 2026-11-08**: you asked for it off the plans; Advanced now says *In-app help: chat and tickets*, and only the testing site's pricing page notes screen sharing as being tested. To change the options: Customer Engagement → your help widget → features | app.protectedcentral.com | Visitors and AppSumo reviewers getting an answer straight away |
| 45 | **Put your name on the strategy-call emails, and (optional) a public review link** (added 2026-11-08). The confirmation now quotes the visitor's own concerns back and promises answers on each, and an hour after every call the guest gets *"How did your Strategy call go?"* with 1–5 star buttons and a review page; their rating and words appear in your list of calls. In **Settings → Platform services → Strategy Call Booking**: fill in **Your name, as visitors see it** (e.g. Azeem Sattar) and **Your role** (Founder), so the emails are signed by you rather than "The Protected Central team"; optionally paste your **Google review link** (Google Business Profile → *Ask for reviews*) into **Public review page** — it is offered to everyone who leaves a review, whatever they gave (offering it only to happy guests breaks Google's rules). These emails go only once a system mailbox is connected (same as the confirmation you received) | app.protectedcentral.com/settings?tab=platform | Emails signed by a person; reviews you can publish |
| 40 | **Install each customer's industry snapshot yourself** (added 2026-10-28). Only you can now open Workspace → **Industry snapshots** (customers no longer see it, and the server refuses them). A customer who signed up from an industry site appears there as "asked for hvac/roofing/…"; pick their workspace, preview, install. New snapshots: **E-commerce store** and **Medical practice (billing client)** | app.protectedcentral.com/snapshots | New customers starting on the right pipeline |
| 36 | **Use the growth-service desk** (added 2026-10-26), signed in as azeem@protectedcentral.com: **Workspace → Growth service**. The commercial terms already default to the published terms (item 33) — change them only if the lawyer says so. For each customer: **Customers → the customer → Draft an agreement**, adjust it, have them sign your written agreement *with /growth-service-terms attached*, then **Record as signed** — its terms are then fixed. Each month: **Fee statements → Calculate**, **Send to the contractor**, wait out the 10 days for questions, **Approve**, then invoice them yourself | app.protectedcentral.com/growth | Performance fees. Customers confirm their own completed jobs and payments under **Sales → Jobs & revenue**; nothing counts until they do. **No payment integration is connected**, so every payment is entered by hand; no call is placed by the software, and the national do-not-call registry is not connected |
| 37 | **Change the testing site's lock password** (added 2026-10-26). testing.protectedcentral.com now asks every visitor for a username and password before anything loads, and search engines are told not to index it. The first password was given to you in a chat, so replace it: Cloudflare → Workers & Pages → `crmpro-staging` → Settings → Variables and Secrets → Add → type *Secret*, name `STAGING_GATE`, value `yourname:a-long-password` (a colon between the two) → Deploy. It replaces the first one at once and signs every browser out of the lock. *Stronger, optional:* Cloudflare Zero Trust → Access → protect `testing.protectedcentral.com` with a one-time code to your own email (free for up to 50 people). *If testing pages ever showed up in Google:* Search Console → Removals → request removal of `testing.protectedcentral.com` | Cloudflare dashboard | Anybody who learned the first password from that chat getting in |
| 38 | **Before any real patient data in Medical billing, clear the launch checklist** (added 2026-10-26; still open 2026-10-28). Free/low-cost places to keep patient data, if you ever need one outside the practice's own systems, are in `docs/HIPAA-LAUNCH-BLOCKERS.md` → *Where patient data could live*. The module (Sales → Medical billing) is live but runs on synthetic test data only; each practice workspace stays that way until you sign off every item under **Medical billing → Launch checklist**, record the practice's BAA date, and turn on your own 2-step sign-in (item 8). The hardest item: **Cloudflare signs a BAA only on its Enterprise plan** — read `docs/HIPAA-LAUNCH-BLOCKERS.md` before promising a practice anything. To try it now: Medical billing → Set-up → *Load the synthetic practice* in your own workspace | app.protectedcentral.com/rcm; a lawyer; Cloudflare sales | Handling any practice's real claims |
| 24 | *Optional, takes Google weeks* — **Business Profile**: enable three My Business APIs, add the `business.manage` scope and the `/api/reputation.php` redirect addresses to your Google client, and **request Business Profile API access** from Google | console.cloud.google.com, then Google's access request form | Reading *all* of a customer's reviews (Places gives five) and replying from the app. Until Google approves, connecting works but every read and reply says "Google has not approved Business Profile API access for this app yet". See 26 |

**Done, and no longer on the list:**

- **Promoted testing to live on 2026-12-19** at the owner's request (23 commits, up to 46ea7c65: the sign-in loop fix — the server now reads every session cookie a browser sends — plus office mode, construction, WhatsApp, PayFast, Vapi and Protron for Chrome work). Everything incubated stays off on live by itself, and office mode also needs `OFFICE_MODE`, which live does not set.
- **Promoted testing to live on 2026-12-23** at the owner's request (6 commits, up to 8d6c0202: Protron's sun dashboard, Protron at work in every open window, and the Marketplace monitor). Both `protron-sun` and `marketplace-monitor` are incubated, so on live the dashboard is the usual one and `/marketplaces` says it is coming; what live gained is the code, migration 0125 and small deep-link changes to existing screens.
- **Promoted testing to live on 2026-11-17** at the owner's request (the pre-AppSumo fixes, `docs/audit/2026-11-17-fix-session.md`, and the AI health mail naming the site and each key's reason). The incubator stays off on live by itself. Rows 52 and 59's "promote" steps are done; their other steps stand.

- Item 16 — **the help button** is on (owner, 2026-11-04).

- Item 12 — **the Privacy Policy and Terms of Service**: the owner confirmed
  on 2026-11-04 that a lawyer's review is done. (`privacy@protectedcentral.com`
  should still exist for Google's OAuth reviewers — create it as an alias if
  it does not.) The affiliate terms (21), the growth-service terms and the
  e-commerce and medical-billing papers (34, 39) are separate and stay listed.
- The launch film's voiceover — the owner approved it as it is on
  2026-11-04, so it can be the AppSumo listing video.
- **`support@protectedcentral.com`** — created by the owner on 2026-11-04,
  and now published in the site footer, on /changelog and on /appsumo.
- **The founder's name on the site** — "Founded by Azeem Sattar" in the site
  footer, and on /changelog and /appsumo (`src/components/Site/company.ts`),
  2026-11-04, for AppSumo's "real founders" standard.

- Items 0 and 11 — the Cloudflare account is on **Workers Paid** (2026-10-08).
  The free plan's daily D1 allowances (100,000 row writes, then 5 million row
  reads) had each run out once that week and stopped every save, sign-in and
  deploy until midnight UTC; the paid plan includes 50 million writes and 25
  billion reads a month, and D1 Time Travel now reaches back 30 days.
- Item 15, on both sites — support@protectedcentral.com is connected through
  Brevo and is the System email mailbox (Settings → Email & SMS → System
  email). The Brevo API key that appeared in a screenshot was revoked and a new
  one issued and validated on app.protectedcentral.com and
  testing.protectedcentral.com on 2026-10-01. The older
  support@wildwestcorp.com mailbox stays connected on live but no longer sends
  system email. If Brevo ever answers "Key not found", the key was revoked or
  is an SMTP key (`xsmtpsib-`) — paste a fresh API key (`xkeysib-`) and
  validate again.
- Item 0 — testing.protectedcentral.com answers from `crmpro-staging` (its
  status reports `appOrigin: https://testing.protectedcentral.com`). Checked
  2026-09-27.
- Item 2 — the `*.protectedcentral.com` wildcard route: an unregistered
  subdomain answers 200. Checked 2026-09-27.
- Item 7 — the Google OAuth client: "Continue with Google" is on for both
  app.protectedcentral.com and testing.protectedcentral.com. Checked
  2026-09-27. The Calendar scope was added 2026-11-24 (item 5); verification is under review.
- Attaching testing.protectedcentral.com to the staging Worker — 2026-09-16.
- Revoking the Creem key that was pasted into a chat, and reissuing — 2026-09-18.
- Confirming the billing webhook — 2026-09-18.

The reasoning behind the two Creem items is kept below, because it explains why
the signing secret matters more here than it would with Stripe and that is worth
knowing the next time either is touched.

Item 2 was attempted from a session on 2026-09-14 and could not be done: the
Cloudflare token available to an assistant is a reference, not a working
credential, and `user/tokens/verify` refuses it. It needs a browser and the
owner's login.

---

## Settings → Platform services — every key you provide, in one place

Added 2026-10-01. Signed in as **azeem@protectedcentral.com**, open **Settings**
and pick the last tab, **Platform services**. Nobody else sees it, and the
server refuses it to anybody else. It lists everything you provide to all your
customers — the AI key, the Google Maps key, Google sign-in, payments for the
app, system email, Openprovider, managed buying, white-label addresses, the
screen-sharing relay, voice and the credential wrap key — each with *Working*,
*Set, not checked*, *Needs attention* or *Not set*, when it was last proved,
Google's or the processor's last error, and what customers lose without it.
At the top it says how many need your attention.

It never shows a key — not even its last characters. The Google Maps key and
Google sign-in are set right there (scroll down); every other row has a button
that opens the tab where it is set. Look at it after any change, and once a
week.

**AI health** (added 2026-11-13) sits under AI & cloud usage on the same tab:
one line per AI tool with *OK*, *Missing key*, *Failing* or *Near quota*, the
key it needs (by label, never the key), when it last worked and Google's or
OpenRouter's last reason, and what has been mailed. **Check now** runs the
hourly check at once. The alerts need row 57.

## Turning Customer Engagement on

Everything below is done inside the app, in any order, from
**Customer Engagement → Overview**, which carries a live checklist that reads
the real state rather than remembering what you told it.

1. **Settings** — your business name and the addresses to notify. Without the
   addresses everything still arrives; you are simply not told about it.
2. **AI agents** — describe the business in your own words. This is the single
   biggest lever on whether it sounds like you. Tick only the things it may do:
   anything unticked it cannot do, however it is asked.
3. **Knowledge** — three or four articles covering what you are asked most.
   Only *published* ones are ever used. With none, the assistant is honest and
   useless: it will say it does not know and offer a person, every time.
4. **Widgets** — make one, then **Copy embed code** and paste that single line
   before `</body>` on your website. Set *Only on these websites* once you are
   live; blank means anywhere, which is right only while testing.
5. **Forms** — the address is `/f/<slug>`. Submissions appear under
   **Submissions** and become contacts.
6. **Meetings** — connect a Google Calendar (see below) for Meet links.
7. **Live help** — tick *Share your screen* on a widget. Requests then appear
   under **Live help**, and a dark "waiting to share their screen" pill
   follows you round the app until somebody joins. See 25.
   Tick *Call us now* as well for a voice call in the visitor's browser (no
   phone number): it rings in the app wherever you are, for 75 seconds, with
   Answer and Decline; nobody answering is told to the caller, who is offered a
   message or a ticket, and you get a "Missed call" email. The widget's green
   "online" dot means one of you has the app open on that workspace right now.
8. **Your photo and name** — in Widgets, edit the help widget and fill in
   *Your photo and name* (save the widget once before adding the photo). Set
   the business name under Customer Engagement → **Settings** so the widget
   reads "Azeem from Protected Central".

Protected Central itself is configured exactly the same way, in its own
workspace. There is no separate support system and no special code path.

### What Google Cloud needs, for Calendar and Meet

The sign-in client already exists. Calendar is a **sensitive** scope and is
asked separately, of whoever connects a calendar — deliberately not added to
sign-in, which would put every new user of this install behind Google's
verification review and a 100-new-user cap.

1. console.cloud.google.com → **APIs & Services → Library** → enable
   **Google Calendar API**.
2. **OAuth consent screen → Scopes** → add
   `https://www.googleapis.com/auth/calendar.events`.
   Not `auth/calendar`: that one can delete a customer's whole calendar, and the
   narrower scope is both safer and the one people agree to.
3. **Credentials → your OAuth client → Authorised redirect URIs** → add:
   - `https://app.protectedcentral.com/api/calendar.php`
   - `https://testing.protectedcentral.com/api/calendar.php`

   The API path, not a pretty one: only `/api/*` reaches the Worker, so a
   redirect anywhere else is answered by the single-page app and the code is
   dropped while the flow appears to succeed.
4. In the app: **Customer Engagement → Meetings → Connect a Google Calendar**.

If Google does not return a refresh token, the app says so and tells you to
remove the app at myaccount.google.com/permissions and connect again — that
happens when the account has consented before, and a connection without one
stops working an hour later.

### Voice: AI phone calls through your own Twilio (since 2026-12-10)

A voice agent answers a Twilio number and can place calls, speaking with
Gemini Live in the same voice as Protron. It uses the Twilio account each
workspace already connected for SMS — no second credential. Switched on only
on the testing site for now (`phone-calls` in `docs/INCUBATOR.md`). Set-up and
costs are item 18 below; the engineering is in `docs/claude/platform.md`,
*Telephony*.

**The customer journey (since 2026-12-24, testing only).** To run the demo:

1. Twilio: a paid account with credit, a US number with Voice, and Voice →
   Geographic permissions → Pakistan on. Account SID and auth token in Settings →
   Email & SMS. On 24 December 2026 the saved pair was still refused by Twilio.
2. Voice → Phone calls: give a voice agent the number, then *Call me to test*.
3. Voice → Customer journey → Set-up: company, your phone, your time zone, the voice agent.
4. Settings → Getting paid: a Stripe **test** key and its webhook. A demo is
   refused with a live key. Without one the quotation has no pay button.
5. *Run a demo*: your phone and a second one whose holder agreed. Calls go out
   only between 08:00 and 21:00 on each phone's own clock.

**Ask a lawyer before real US customers are called:** the wording and form of
written consent for AI-voice marketing calls (TCPA and the FCC's 2024 ruling),
and how long to keep the proof; state rules that are stricter, including
calling hours, holidays and registration as a telephone seller; the federal
and state do-not-call lists, which the app does not check; whether spoken
agreement to note-taking is enough in all-party-consent states; whether a
quotation accepted by name and tick is a contract there, and what must be on
it (licence number, right to cancel, limits on advance payments for home
improvement); and Google's rules on asking for reviews.

---

## The wildcard route swallowed testing — 2026-09-18

**What happened.** The wildcard Worker route `*.protectedcentral.com/*` was
added to the **live** `crmpro` Worker so reseller subdomains resolve. It also
matches `testing.protectedcentral.com`, and it won over that subdomain's own
Worker binding. From that moment the testing address was served by the **live
Worker on the live `crmpro` database**, while still showing the purple TESTING
banner — because the banner is drawn from the hostname, and the hostname was
still "testing".

Nothing failed. No deploy went red. Four staging deploys uploaded correctly to
`crmpro-staging` and the testing address kept showing the old live build,
because it was no longer that Worker's address.

**How it was found.** `crmpro-staging.azeem654.workers.dev` and
`testing.protectedcentral.com` answered `/api/auth.php` `status` differently:
the workers.dev address knew about `signupsOpen`, the custom domain did not.
Two addresses that should be one Worker were two.

**The fix.** Cloudflare → Workers & Pages → **crmpro-staging** → Settings →
Domains & Routes → **Add route**:

- Route: `testing.protectedcentral.com/*`
- Zone: `protectedcentral.com`

A more specific route beats the wildcard, so testing goes back to the staging
Worker and every other subdomain keeps reaching the live one.

Confirm it with, from any machine:

```
curl -s -X POST https://testing.protectedcentral.com/api/auth.php \
  -H 'Content-Type: application/json' -d '{"action":"status"}'
```

The reply must contain `"appOrigin":"https://testing.protectedcentral.com"`. If
it says `app.protectedcentral.com`, the wildcard is still winning.

**Anything typed into testing.protectedcentral.com while this was true went
into the live database.** Worth checking the live workspace list and user list
for rows created on 2026-09-18 that were meant to be rehearsal data.

**What stops it recurring.** The Worker now reports which deployment it
believes it is, and the app compares that against the address bar. When they
disagree, every page carries a red **WRONG SITE** bar instead of the testing
one. It is checked in both directions by `npm run test:hosts`.

---

## The testing site has one account

**testing.protectedcentral.com runs against its own database.** `crmpro-staging`
shares nothing with the live `crmpro` — not the users, not the workspaces, not
the passwords. An account on the live app does not exist on the testing site,
and that is the whole point: a staging Worker bound to the live database would
send real mail to real customers and look completely normal doing it.

So the testing site needs its own owner account, created once:

1. Open **https://testing.protectedcentral.com**.
2. With no users in that database, the screen is **"Create your owner account"**
   rather than a sign-in form. That is the first-run path and it is still open
   on staging; everything else is not.
3. Use **azeem@protectedcentral.com** and a password you choose. It does not
   have to match the live one, and it is better that it does not.

After that, `bootstrap` refuses a second owner and every self-serve route is
shut (`SELF_SERVE_SIGNUP: "off"` in `wrangler.jsonc`): no public sign-up form,
no Google, no emailed code. The sign-up link is not drawn on that site at all,
because a link that will be refused is worse than no link.

**Nobody can tell you the password of an existing account, including an
assistant with the database open.** Passwords are stored as PBKDF2-SHA256
hashes — the stored value cannot be turned back into the password, which is the
property that makes storing it safe.

### Resetting a forgotten password, on either site

There is no "forgot password" email yet, so this is done in the database. Both
sites work the same way; the only difference is which one you open.

1. **Cloudflare dashboard → Workers & Pages → D1.**
2. Open **`crmpro-staging`** for testing.protectedcentral.com, or **`crmpro`**
   for the live app. Getting this wrong resets the account on the other site,
   so read the name before typing.
3. **Console** tab, and run:

   ```sql
   UPDATE crm_users SET hash = '' WHERE email = 'azeem@protectedcentral.com';
   ```

   An empty hash is not a blank password — `verifyPassword` fails against it, so
   the account simply has no password rather than one somebody might guess.
4. Then set a new one. The simplest route is **Sign in with a code**: the app
   emails a one-time code, and signing in that way works with no password at
   all. Once in, set a password under **Settings → Security**.
   - On the testing site that needs a mailbox connected there. If there is not
     one, delete the row instead — `DELETE FROM crm_users WHERE email = '…'` —
     and, with that database then holding no users, the site offers **"Create
     your owner account"** again and you set the password as you create it.
   - Deleting the row on the **live** database would take its workspace links
     with it. Do not use that route there; use the code sign-in.

---

## The one master account

The install owner is **azeem@protectedcentral.com**, and there is exactly one.

This is enforced in code, not just intended: an install owner is the single
`crm_users` row with `account_id IS NULL AND role = 'agency'`, and
`hasInstallOwner()` in `worker/src/lib/db.ts` makes `bootstrap` refuse a second
— it keeps refusing even if every other user were deleted. `register` always
issues a workspace, so it cannot mint one either, and `create_user` requires an
explicit `accountId`.

Other accounts owning their own workspaces are sub-accounts and are expected.
They are not owners and cannot become one.

---

## Outstanding

### 1. Change the master password — do this first

A password was generated in a chat session to restore access. Anything that has
been in a chat log should be treated as known.

Sign in, then **Settings → Security → Change your password**. It checks the
current one before changing anything, and the server ends every other session
for that account on success, so a stolen session does not survive it.

Do it yourself rather than asking an assistant to set one: a new password
handed over in a chat has exactly the problem you were fixing.

### 2. Confirm the workspace loads on a clean browser

Two bugs that hid a workspace on any browser but the usual one were fixed on
2026-09-10 (`53d3b95`, `8d4a674`). The owner's data lives under
`acct-1788874859362` — an id an early browser invented before sign-in adopted
server-issued ones.

Open a private window, sign in, and confirm the work is there. If it is not,
that is a regression and worth reporting immediately.

### 3. Revoke the Creem key that was pasted into a chat — **DONE 2026-09-18**

The API key `creem_1ZcMy…` and the endpoint signing secret `whsec_4yeCh…` were
pasted into a chat session while a connection problem was being diagnosed.
Anything that has been in a chat log should be treated as known.

In creem.io: **Developers → API keys**, revoke that key and issue a new one, and
**Developers → Webhooks**, roll the endpoint's signing secret. Paste the new
values into the app's own Billing panel and nowhere else — never back into a
chat. The panel only ever reports whether a secret is set, never what it is.

The signing secret matters more here than it would with Stripe: Creem's webhook
signature is an HMAC over the body with **no timestamp in it**, so it never
expires and a captured delivery stays valid for ever.

### 4. Connect Creem, so the app can charge its subscribers

**Connected and live (2026-11-16, issue #3).** Creem in Live mode, store
"live, can accept payments"; key and webhook secret saved, **Test** green with
no "· test mode"; **Create plans in Creem** made all four plans (Advanced
$97/mo, $970/yr; Scale $297/mo, $2,970/yr) and each test checkout showed the
right name and price. **Still yours:**

- **Add a payout account in Creem** (Creem → payouts / bank details). Until
  then customers can pay, but Creem has nowhere to send your money.
- **One real purchase and refund** (B.3 below), to prove the webhook turns a
  plan on. Not done yet: the test checkouts were opened, not paid.

**A. In Creem (creem.io dashboard), switched to *Live* — not Test mode:**

1. Finish **store activation**: business details, identity check and the payout
   bank account. Creem reviews the store; until it is approved a live key does
   not take real payments. This is Creem's step and only you can do it.
2. **Developers → API keys** → copy the **live** key (`creem_…`, *not*
   `creem_test_…` — that one only takes test payments, and the panel then shows
   "· test mode").
3. **Developers → Webhooks → Add endpoint**, address
   `https://app.protectedcentral.com/api/billing-webhook.php` (the panel below
   shows the same one, with a Copy button). If Creem asks which events, choose
   all, or at least `checkout.completed`, `subscription.paid`,
   `subscription.canceled`, `subscription.expired`, `subscription.past_due`,
   `refund.created`, `dispute.created`. Copy its **signing secret**. Webhooks
   are separate in Test and Live mode: the live one is the one that counts.
4. **Do not create products by hand in Creem** — the app would not use them.
   It makes its own, at the prices in `lib/allowances.ts` (step B.2).

**B. In the app, signed in as azeem@protectedcentral.com on
app.protectedcentral.com → Settings → Billing → How this app is paid:**

1. Pick **Creem**, paste the live key and the signing secret, **Save**, then
   **Test**. A green tick without "· test mode" means it is live.
2. Press **Create plans in Creem** (the *Plans in Creem* box, added 2026-11-16).
   It makes Advanced and Scale, monthly and yearly — four products — in your
   Creem catalogue and lists each with a tick. Pressing it again makes nothing
   new. Each has **Open test checkout**: Creem's real checkout page for that
   plan, so you can see the name and price a customer sees. Paying one in live
   mode charges your card for real (refund it in Creem); it turns on nobody's
   plan.
3. Do one real purchase of Advanced with your own card, from a second account
   (not the owner one), and refund it in Creem afterwards. That proves the whole
   loop: the checkout opens, the plan turns on in the app, the product appears
   in Creem, and the refund is matched. Doing it on testing.protectedcentral.com
   first with a `creem_test_` key and Creem's test card is the safe rehearsal —
   testing has its own database, so connect it there separately.

What the webhook does with each event (`lib/payments/creem.ts`, tested in
`npm run test:checkout`): `checkout.completed`/`subscription.paid` turn the
plan on, a renewal earns the affiliate commission, `subscription.past_due`
marks it behind, `subscription.canceled` (once it takes effect) or `expired`
ends it, and a refund or dispute reverses its commission. Amounts are read net
of the VAT/sales tax Creem adds, since that is Creem's to remit, not revenue.

**Prices and tax:** Creem adds tax on top of the product price by default, so a
European buyer pays $97 + VAT. If you would rather the $97 include tax, set the
products to tax-inclusive in Creem after they have been created.

**Creem bills in USD or EUR only.** A plan priced in anything else is refused
when you try to charge it, by name.

### 5. Sub-accounts connect their own, separately

**Sell → Getting paid**, inside each workspace. This is a *customer's* own
account — where their buyers pay them — and has nothing to do with the one
above. They pick Stripe or Creem for themselves.

Nothing can be charged in a workspace until its owner connects one. See the
"Money" section of `CLAUDE.md` for why the two must never be confused.

Without it orders never mark themselves paid and each one has to be set by hand.

### 6. Connect a Printful token, for dropshipping

**Sell → Who makes and posts it.** Printful → Settings → Developers → a private
token with the Orders and Sync Products scopes. Only needed if selling physical
goods somebody else makes.

### 7. Check `APP_ORIGIN`

`wrangler.jsonc` sets it to `https://app.protectedcentral.com`. A scheduled run
has no request to read its own address from, so this is what the payment-link
chase and the digest's "Open Autopilot" link use. If the product ever moves
host, this moves with it.

### 8. Connect a mailbox and an AI key per workspace

Autopilot needs both, and says so rather than failing quietly:

- **no mailbox** — it still writes the landing page, blog and social posts; it
  just cannot send anything.
- **no AI key** — it cannot write, and will not queue work it cannot do. It is
  also what "Read their site" on a new project uses to fill a client's portfolio
  in from their own website; without it that button says so rather than
  inventing a description.

Settings → Email & SMS for the mailbox; Settings → AI Engine for the key.

### 9. Connect Porkbun and Migadu, if Autopilot is to buy domains for people

**Settings → Infrastructure → the operator's own accounts.** Only the install
owner sees this, because these are the accounts the money comes off.

- **Porkbun** — the only registrar with a public buying API, so it is the only
  one Autopilot can register a domain through. Account → API Access, switch it
  on, and copy the API key and the secret key. Porkbun charges **per domain
  registered**; there is no monthly fee for having an account or using the API.
- **Migadu** — the only mailbox host the app can create addresses on. Admin →
  the account's API key. Migadu is a **plan**, not a per-mailbox charge: every
  tier allows unlimited domains and unlimited mailboxes and meters daily message
  volume instead, so one modest plan covers every customer's sending pool rather
  than one plan per customer.

Until both are here, "Buy them for me" on a project is refused by name rather
than accepted and then failing, and bring-your-own keeps working as it always
did.

**Nothing is bought before it is paid for.** A managed purchase runs only for a
workspace whose subscription is active — the same status the Creem webhook in
item 4 writes. Until that payment lands the step sits on the board saying so and
retries on its own when it clears. The check lives in `managedSpendAllowed()` in
`worker/src/lib/provisioning.ts`; it is the one thing standing between a
stranger signing up and real domains appearing on the operator's card.

### 10. Connect Openprovider, for Digital Business Setup

**Settings → Domains & Email** (owner only). This is the reseller account that
lets the project wizard sell a customer a domain, mailboxes, a website and a
workspace in one payment — and set all of it up without them ever seeing who it
came from.

`docs/DIGITAL-BUSINESS-SETUP.md` is the whole procedure. The three things most
likely to catch you out:

- **Do not set an IP allow-list on the Openprovider API.** Workers have no fixed
  outbound IP, so an allow-list refuses every call.
- **Start in the sandbox**, and run one complete purchase through it before
  untucking that checkbox. It costs nothing and registers nothing.
- **The billing webhook from item 4 is what starts provisioning.** Without it a
  payment succeeds and nothing is built, because the app is never told.

Prices are set in the same place and can be changed at any time; an order
already placed keeps the price it was sold at.

### 11. White label: let resellers use their own address

**Settings → Branding → Your own address.** Two tiers, and only one needs you.

**Free subdomains work now.** A reseller claims `theiragency.protectedcentral.com`
and it is live immediately — Cloudflare's universal certificate already covers
one level of subdomain. For this to serve, attach a **wildcard Worker custom
domain** for `*.protectedcentral.com` once (`npm run domains`, or the Cloudflare
dashboard). Without it the row exists and the address does not resolve.

**Their own domain needs Cloudflare for SaaS.** A paid product. Once you have
it, put the zone id, an API token with *Zone → SSL and Certificates → Edit*, and
your CNAME target into **Settings → Domains & Email** (owner only). Until then
the option shows as unavailable rather than accepting a hostname that would
never work.

`app`, `www`, the marketing apex and the product's own hostname cannot be
claimed by anybody — checked on the server, not just hidden.

### 12. Open a shop, if a workspace sells things

**Websites → Shops.** A shop is a page at `/shop/<name>` that anybody can open
without signing in, listing that workspace's active products and taking payment
on its own processor.

It will not publish until a processor is connected and tested under *Getting
paid* (item 5) — a live shop that cannot be paid takes email addresses and gives
nothing back. Products come from **Sell**, and only ones marked *active* appear.

### 13. The testing site — set it up once, then use it for everything

**testing.protectedcentral.com** is a second copy of the whole app: its own
Worker, its own database, its own cron. Nothing it does can reach a paying
customer. It exists so an update can be used in anger before anyone else meets
it.

**Setup — the first two are done:**

1. ~~Create the staging database.~~ **Done 2026-09-16.** `crmpro-staging`
   exists and `wrangler.jsonc` points at it. (`npm run staging:setup` is the
   command, if it ever has to be redone.)
2. ~~Push the `staging` branch.~~ **Done.** Every push to it now runs
   **Actions → Deploy to testing** and publishes the `crmpro-staging` Worker.
3. **Still to do — yours:** **Actions → Attach domains to the Worker**, with
   `testing` in the box. That points testing.protectedcentral.com at the
   staging Worker. Until it is done the Worker is deployed and running but has
   no address on your domain.

   The token may need two permissions it does not need for deploying, and the
   run will say so if it does: **Zone → Zone: Read** and **Zone → Workers
   Routes: Edit**, added to the existing token at
   <https://dash.cloudflare.com/profile/api-tokens>. There is no new secret to
   store.

**From then on, this is the routine:**

- Work goes to `staging`. It deploys to testing.protectedcentral.com on every
  push, automatically.
- Check it there. The whole product is real — sign up, send, buy, publish — but
  against a database nobody depends on.
- When you are happy: **Actions → Promote testing to live**, type `PROMOTE`.
  That fast-forwards `main`, and the existing deploy publishes it to
  app.protectedcentral.com.

Two things worth knowing:

- **Its data is separate and disposable.** Nothing you do on testing appears on
  the live app, and the testing database can be wiped whenever it suits. Every
  screen there carries a purple bar saying so.
- **Promotion refuses rather than overwrites.** If somebody pushed a hotfix
  straight to `main`, the promote workflow stops and tells you to merge `main`
  into `staging` first. It will not throw the hotfix away.

### 14. Connect the AI key once, for everybody

**Since 2026-11-16 your keys are checked for you every 15 minutes** (Settings →
Platform services → AI health shows "N of M AI keys working" and each key's
reason). A dead key is benched before customers reach it; with only one key
working you are emailed "One key left"; with none, writing and chat are answered
by Cloudflare Workers AI (no key) and you are emailed. Pictures, recordings,
web research and live voice still need a working Google key, so keep at least
two, from **different Google Cloud projects** (keys in one project share its
limits and fail together).


**Customers are no longer asked for one.** `loadAiKey` now falls back to a key
you hold for the whole install, so the writing is part of the product rather
than homework. Three places, in order: the workspace's own key (a customer who
brings one keeps their own quota and bill), then yours, then `AI_API_KEY` as a
Cloudflare secret.

Until you set one, a workspace with no key of its own can plan and produce
nothing — and the wizard now promises it can. So this one is worth doing
promptly.

**It now also drives the New Project wizard and the microphone** (2026-09-24).
Without it the wizard still works, but it matches the customer's words to the
solution catalogue instead of reading them, cannot read an attached brochure or
a website, and the microphone falls back to the browser's own recogniser —
which is the one customers said misheard them. The screen says so each time
rather than pretending, but it is a noticeably worse first impression.
Nothing else is needed for voice: transcription uses this same Gemini key.

**Check it first on Settings → Platform services** (the last Settings tab,
only you see it): the **AI (Google Gemini)** row says whether a key is set,
when Google last accepted it, and Google's last refusal. Its **Open Settings →
AI Engine** button takes you to where it is set.

**Do it in the app. It takes about three minutes and needs no terminal.**

1. Open <https://aistudio.google.com/apikey> and sign in with your Google
   account.
2. **Create API key**, then copy it. It starts with `AIza`.
3. In the app — signed in as **azeem@protectedcentral.com**, the install owner
   — go to **Settings → AI Engine**.
4. Paste it into **API Key** and save.
5. Press **Check what Autopilot has**. That asks Google about the key and
   writes down what it said, so a key that was refused shows as refused rather
   than as connected.

Do it on **testing.protectedcentral.com** and again on
**app.protectedcentral.com**. They are separate databases on purpose, so a key
set on one is genuinely not set on the other.

That key is now the whole install's: every sub-account that has not brought its
own writes with it. The bill therefore scales with customers — a customer who
connects their own key is preferred over yours on purpose, and keeps their own
quota.

**What you will see once it is set.** An AI agent step that said "Writing is
unavailable on this installation at the moment" starts producing drafts on the
next pass, within five minutes. Nothing it writes is published or sent: the
`sendEmail` and `publishContent` permissions still hold everything for you.

**The terminal route, if you would rather the key never touched the database.**
It is read only after the two above, so setting it does not override a key you
put in the app:

```bash
npx wrangler secret put AI_API_KEY        # production
npx wrangler secret put AI_API_KEY --env staging
```

### 15. Content review — check it weekly

**Workspace → Content review** (you only; sub-accounts cannot see it or reach
it). Anything the filter stopped on its way out is listed there with the text,
what matched, and whose account it was. Nothing in that list has been sent.

Two things worth knowing:

- **The AI second pass needs an AI key on the workspace that wrote the
  content.** Without one, the filter's suspicion stands and the item is held
  rather than cleared. That is deliberate — holding costs you a click, sending
  does not come back — but it means a busy queue on installs where customers
  have not connected a key.
- **Suspending an account does not lock it.** They can still sign in, read and
  export; they cannot send or publish. That is clause 6.2 of the policy and it
  is a promise, not an oversight.

`npm run test:moderation` argues with every rule in the filter, in both
directions. Run it if you change the word list — the half that matters is the
seventeen pieces of ordinary trade copy that must *not* be flagged.

### 16. Prospect search on Google Maps — live, on your key (2026-10-01)

**Contacts → Find businesses** now searches **Google Maps** for every
customer, on one key that you provide. Nobody else is asked for a key. It also
powers the AI Sales Agent's "Google Maps" lead search, and the same key reads
Google reviews (26). Until you set it, the screen says *"Prospect search needs
the Google Maps key — the owner sets it in Settings → Platform services"* and
offers the free OpenStreetMap search instead — nothing fails quietly.

**Why it was held back, and what changed.** It used to search OpenStreetMap
only, and was switched off on the live app because OSM is thin in many towns —
a sole trader in a suburb is often simply not on it. Google has them. The two
reasons Google had been removed are now handled rather than avoided: the cost
(your key, with a per-customer budget) and the terms (below).

**Set it up — about ten minutes, once per site.**

1. Open <https://console.cloud.google.com> and sign in. At the top, pick the
   project your Google sign-in client lives in (or **New project**).
2. Left menu → **Billing**. If it says the project has no billing account,
   **Link a billing account** and add a card. Places will not answer without
   one, even inside the free allowance.
3. Left menu → **APIs & Services → Library** → search **Places API (New)** →
   open it → **Enable**. It must say "(New)": Google no longer lets new
   projects switch on the old one, and the app does not use it.
4. **APIs & Services → Credentials → + Create credentials → API key.** Copy
   the key (it starts `AIza`).
5. Click the key's name → **API restrictions → Restrict key** → tick only
   **Places API (New)** → **Save**. Leave **Application restrictions** on
   *None*: the server uses the key, never a browser, so a website restriction
   would block it.
6. Optional but wise: **APIs & Services → Places API (New) → Quotas** → lower
   *Text Search requests per day* to a number you are happy to pay for (e.g.
   1,000). Google then stops before your bill does.
7. In the app, signed in as **azeem@protectedcentral.com**: **Settings →
   Platform services** (the last tab; only you see it) → scroll to **Google
   Maps key (Places API)** → paste → **Save key** → **Test connection**. It
   says *Working* when Google accepted it, and the list at the top of the tab
   turns green for Google Maps.
8. Do steps 7 again on **testing.protectedcentral.com** — separate database,
   separate key setting (the same key is fine).

**What it costs, and the limits that protect you.** A search asks Google for
phone and website, which is Google's "Text Search Enterprise" price — about
$35 per 1,000 searches after 1,000 free a month across your whole account
(2025 prices; check Google's price list). Each customer workspace may run **20
searches an hour, 60 a day and 300 a month** on your key — at most about $10 a
month each — and gets a plain refusal by name beyond that. A customer whose
**trial has ended unpaid** cannot spend your key at all (same as the AI key).
A customer who adds their own key in Reputation → Settings uses theirs instead.
The Google Maps card shows this month's searches and review calls on your key.

**Google's terms — read this once.** Google lets anyone keep a place's **ID**
indefinitely, but restricts storing the rest of what Places returns (name,
phone, address). The app keeps nothing of a search on the server. But when a
customer presses **Add to Contacts**, those details are saved in their CRM —
which is what a prospect list is. Many lead tools do exactly this; it is a
contractual risk with Google (they can suspend a key), not a law. Decide with
your lawyer (item 12) whether you are comfortable. If not, the OpenStreetMap
choice on the same screen has no such restriction.

What to expect: Google publishes no email addresses. Customers tick the
businesses they want and press **Look up email addresses**, which reads each
business's own website for the address it publishes — never a guessed one.

### 17. Sign up and sign in with Google — step by step

**Already built, waiting for your Google client.** The button reads **"Sign up
with Google"** on the sign-up form and **"Continue with Google"** on sign-in. A
first-time Google address becomes a new account with its own workspace; an
existing one signs in. It is drawn only once the server says it will work, so
until you finish these steps nobody sees a broken button.

Why it is secure: the browser never holds a Google token (the Worker swaps the
code with a secret the browser never sees), the sign-in is bound to the browser
that started it, Google must say the address is **verified** or it is refused,
and a password somebody set on that address before it was proved is wiped the
first time the real owner arrives through Google. 2-step sign-in still applies
on top.

**On Google's side** — about ten minutes, signed in to the Google account you
want to own this:

1. Open <https://console.cloud.google.com> → project picker (top left) →
   **New project**. Call it anything, e.g. `Protected Central sign-in`.
   Customers never see this name.
2. **APIs & Services → OAuth consent screen** (Google may call it **Google Auth
   Platform → Branding**). Choose **External**, then fill in:
   - *App name*: `Protected Central`
   - *User support email*: your address
   - *App logo*: optional — adding one can trigger a short brand check; you can
     add it later
   - *Authorised domains*: `protectedcentral.com`
   - *Developer contact*: your address
   - *Application home page*: `https://protectedcentral.com`
   - *Application privacy policy link*: `https://protectedcentral.com/privacy`
   - *Application terms of service link*: `https://protectedcentral.com/terms-of-service`
   Both pages exist (2026-09-25), are public, and are linked from the home
   page's footer, which Google checks. The privacy policy names the exact
   scopes and carries Google's Limited Use statement. **Create the mailbox
   `privacy@protectedcentral.com`** (or an alias) — both pages give it as the
   contact, and Google's reviewers may write to it.
3. **Data access / Scopes** → add **only** `openid`, `.../auth/userinfo.email`
   and `.../auth/userinfo.profile`. Nothing else.
4. **Audience** → **Publish app** (move it from *Testing* to *In production*).
   With only those three scopes there is no review, no waiting and no 100-user
   cap. Left in *Testing*, only the test users you list can sign in.
5. **Clients** (or **Credentials → Create credentials → OAuth client ID**) →
   *Application type*: **Web application**, name it `app`.
   - *Authorised JavaScript origins*: `https://app.protectedcentral.com`
   - *Authorised redirect URIs*: `https://app.protectedcentral.com/auth/google`
   - For the testing site add a second pair:
     `https://testing.protectedcentral.com` and
     `https://testing.protectedcentral.com/auth/google`
   The settings screen in the app prints the exact redirect address for the
   site you are on — copy it from there rather than typing it; one character
   off is Google's `redirect_uri_mismatch` page.
6. **Create**, then copy the **Client ID** (ends `.apps.googleusercontent.com`)
   and the **Client secret**.

**In the app** — signed in as azeem@protectedcentral.com:

7. **Settings → Platform services → Sign in with Google** (also still under
   Security & Privacy — the same card). Paste the client ID
   and secret, **Save**. The secret is encrypted and never shown again, not
   even its last characters; leave the box blank later to keep it.
8. Open a private window at <https://app.protectedcentral.com/signup> — the
   **Sign up with Google** button should be there. Try it with a spare Google
   account.
9. Repeat 7–8 on **testing.protectedcentral.com**. It is a separate database, so
   the client has to be saved there too. (Sign-up is closed on testing; Google
   there only signs *you* in.)

**Never paste the client secret into a chat** — only into that settings box.

**Do not add a Gmail, Drive or Calendar scope.** Those are the *sensitive and
restricted* ones: they put the whole app into Google's verification queue, which
takes weeks, and cap an unverified app at 100 users for good. The three scopes
above are neither, which is the entire reason this is a ten-minute job. The list
is a constant in `worker/src/lib/googleAuth.ts` rather than a setting, so it
cannot be widened by accident from a screen.

Two things worth knowing before you start:

- The button only appears on **app.protectedcentral.com**, because that is the
  single address Google will redirect back to. Resellers on their own domains
  keep the emailed code, which works everywhere.
- The client secret is encrypted before it is stored and never shown again, not
  even its last characters. Leave the box blank to keep the one already saved.

### 18. AI phone calls — Twilio for the line, Gemini for the voice (built 2026-12-10)

The AI chatbot still needs no extra service: it runs on the Google AI key
(item 14). **Phone calls are now built**: Twilio carries the call and streams
its audio to the app, and Gemini Live — the same live voice as Protron —
listens and answers. A voice agent can **answer** a number and **ring**
somebody ("Call me to test", and the same route for real calls). Every call
lands in the call log with its transcript and on the caller's timeline.

It is on the **testing site only** until you have heard it work (row 72 above).

**What you need:**

1. **A Twilio account per workspace that uses it** — the one already in
   Settings → Email & SMS for texts. Each customer pays Twilio for their own
   calls; nothing is bought on yours.
2. **A Twilio number with Voice.** Twilio console → Phone Numbers → Buy a
   number → tick *Voice*. A US local number is about $1.15 a month. UK, EU and
   most other countries need a *Regulatory Bundle* (an address and sometimes
   ID) approved before the number can be bought — start that early, it can
   take days.
3. **A Google AI key** (item 14). OpenRouter keys cannot hold a live voice
   conversation; with only those the agent does not answer and the screen
   says why.
4. In the app: Customer Support → **Voice** → New → link the **AI agent it
   speaks as** → *Save and make it live* → under **Phone calls**, choose the
   number → **Use this number**. That points the number's *A call comes in*
   and *Call status changes* at the app through Twilio's API (the screen asks
   first, because it replaces what the number did before). The two addresses
   are also shown, to paste into Twilio by hand if you prefer.

**What it costs** (check Twilio's and Google's current price pages):

| Part | Who pays | About |
|---|---|---|
| Number | Customer's Twilio | $1.15/month (US local) |
| Inbound minute | Customer's Twilio | $0.0085 (US local) |
| Outbound minute | Customer's Twilio | $0.014 (US) |
| Media stream | Customer's Twilio | $0.004/min |
| The AI (Gemini Live audio) | **You** (install key) | $0.01–0.03/min |

Because the AI part is yours, calls are metered: **AI phone call minutes** on
every plan (Advanced 200, Scale 900, legacy Starter 60 / Pro 600, Custom and
Agency 1,500, AppSumo 30/60/120, trial 10 a month) plus one AI credit per two
minutes, as Protron's live talk. A call is refused before it rings when none
are left, and cut at the minutes remaining (and at 15 minutes). The numbers
wait for your approval; change them on Plans & allowances.

**The rules that come with phones:**

- *Outbound calls to sell something* need the person's prior express written
  consent in the US (TCPA) and similar consent elsewhere (UK PECR/TPS, Canada
  CRTC). The app refuses numbers that replied STOP to texts and calls only
  inside the linked AI agent's opening hours; it cannot know whether a
  customer has consent, so that stays their responsibility — say so to them.
- *Tell callers it is an AI and that the call is transcribed.* Write that in
  the voice agent's **Notice said at the start of every call**; the agent
  also says it is an AI whenever asked.
- *Caller ID*: register the number in Twilio's Trust Hub (SHAKEN/STIR and
  CNAM) or US carriers may label it "Spam likely". A2P 10DLC registration is
  for texts, not calls, but most customers will want both.
- Audio is **not** recorded; only the words are kept as a transcript.

### 19. Where the forms are, and what happens to a lead

Not a task — the answer to "where do I find them", because it moved.

- **Forms:** *Customers → Customer Engagement → Forms*, or straight to
  `/engagement?tab=forms`. Each one gets a public address anybody can open with
  no account, and the same form can be embedded in a **website** or a **funnel**.
  Chat and voice capture into the same place.
- **What is captured:** *Customer Engagement → Submissions*, and the people
  themselves land in **Contacts**.
- **Where a lead goes next:** *Customer Engagement → Settings → Where new leads
  go*. By default every captured person gets a **deal on your pipeline**, in the
  first stage, carrying that stage's checklist. Optionally they can also be put
  into a **follow-up sequence** — that one is off until you pick a sequence,
  deliberately, because it sends email to somebody who has just met you.
- **Did the email arrive:** *Customer Engagement → Delivery log*, one row per
  recipient, with the mail server's own words when it refused.
- **The online shop** is no longer called "Sell" and no longer sits under
  Marketing. It is **Sales → Online shop**, with a map of its nine panels at the
  top, and it links both ways to the shop pages under *Websites → Shops*.

### 20. Connect every form block on a website or funnel — do this before launch

Not optional, and it is the one thing on this list that silently loses money.

A form block on a website or funnel page used to be **a picture of a form**: no
handler, no request, nothing. A visitor filled it in, pressed Submit, and every
word went nowhere. That is fixed — but a block only collects once it is told
*which* form it collects into, because a public page cannot be trusted to name
a workspace and a form's slug can.

For each site and funnel you have already built:

1. **Customer Engagement → Forms** — make one form per thing you actually want
   to be asked ("Get a quote", "Book a survey"). Set it **live**.
2. **Websites → open the builder → click the form block → "Collects into"** —
   pick that form. Same control in the funnel builder.
3. Preview the page and send yourself one. It should thank you, and the
   submission should appear under *Customer Engagement → Submissions*.

An unconnected block now says on the page that it cannot take an enquiry, so
nothing is lost silently — but it is still a form your visitors cannot use.

### 21. Switch on the workflows you want, and only those

**Marketing → Automations**, or per project under **AI Autopilot → Workflows**.

These now genuinely run: on the server, every five minutes, with the app closed.
Until this release nothing executed them at all, so anything you drew before is
sitting there having never done a thing — worth reading before you switch it on,
because the moment you do it starts emailing real people.

Three things to know:

- **Everything arrives as a draft.** Nothing sends until you press *Switch on*.
- **A step that cannot run is skipped and named**, never counted as sent. "No
  mail server is connected to this workspace" is what you will see if item 8 is
  not done — the workflow is fine, the mailbox is missing.
- **"What has actually run"**, under the builder, lists every person inside a
  workflow and every step it took for them. That is where "why did Rita get
  that email" is answered.

---


### 22. Security & Privacy — what changed on 2026-09-24, and what is yours

An audit found requests any signed-up account could make against other
customers — including resetting the owner's password. They are fixed and live
(docs/SECURITY.md has every finding, and `npm run test:security` re-runs the
attack suite). Yours to do:

1. **Change the master password** (still item 3 above) — from
   Settings → Security & Privacy, which now needs your current one.
2. **Turn on 2-step sign-in** (item 8): Settings → Security & Privacy →
   *Turn on* → scan the QR code with Google Authenticator / Microsoft
   Authenticator / 1Password → enter the 6 digits. From then on every sign-in
   asks for a code. Keep the app on a phone you will not lose; if you do lose
   it, a code or password sign-in on a device already signed in can switch it
   off from the same screen.
3. **Look at "Signed-in devices"** on that screen once, and sign out anything
   you do not recognise.
4. Items 9–12 above.

Everything customers are told about security is in docs/SECURITY.md §7, and
what they must **not** be told is §8 — no "end-to-end encrypted", no
certifications, no "never used for AI training" until item 10 is confirmed.


### 23. The two secrets that finish the security work — do both once

**`CREDENTIAL_WRAP_KEY` (item 13).** Every mailbox password, API key and
payment key is encrypted in the database with an install key. That install
key used to sit in the same database. With this secret set, it is stored
encrypted under a key Cloudflare keeps outside the database, so an export of
the database on its own opens nothing.

1. Make a long random value — for example a password manager's 40-character
   generator. Make a **different** one for staging.
2. Cloudflare → Workers & Pages → **crmpro** → Settings → **Variables and
   Secrets** → **Add** → Type **Secret**, name `CREDENTIAL_WRAP_KEY`, paste the
   value, **Deploy**. Do the same on **crmpro-staging** with its own value.
3. Save both values in your password manager. **Never change or delete them.**
   The app refuses to run the parts that need credentials if the key is wrong
   or missing — it will not quietly make a new one, because that would lose
   every connected mailbox and key at once — so a changed key means putting the
   old one back.

Nothing else needs doing: the first request after it is set wraps the stored
key in place.

4. **Check it took.** Signed in as azeem@protectedcentral.com, open
   **Settings → Security & Privacy**. The row of status pills at the top now
   has one for this (only the install owner sees it):
   - *Stored-key protection off* — the secret is not reaching the Worker. Check
     the name is exactly `CREDENTIAL_WRAP_KEY` and that you pressed Deploy.
   - *CREDENTIAL_WRAP_KEY set — protects keys from their next use* — set; the
     stored keys are wrapped the next time something uses them (sending mail,
     a Google sign-in). Reload after a few minutes of normal use.
   - *Stored keys protected by CREDENTIAL_WRAP_KEY* — done.

   If a mailbox or payment then says it cannot read its credentials, the key
   in Cloudflare is not the one it was wrapped with: put the saved value back.

**`BACKUP_PASSPHRASE` (item 14).** GitHub → Settings → Secrets and variables →
Actions → **New repository secret**, name `BACKUP_PASSPHRASE`, a long random
phrase. Keep a copy outside GitHub — it is the only way to open a backup. Then
Actions → **Back up the live database** → **Run workflow** once to check it
works; after that it runs every night at 03:17 UTC and keeps 30 days.

To restore from one: download the artifact, then
`gpg --decrypt crmpro-<date>.sql.gz.gpg | gunzip > restore.sql` and
`npx wrangler d1 execute <new database> --remote --file restore.sql`.
Once a backup has run successfully, the Trust Center may say "an encrypted
copy of the database is taken every night" — not before (docs/SECURITY.md §8).

### 24. What changed on 2026-09-25 — design steps, logos, sign-up

**New Project now asks how things should look**, but only for what the project
really makes: a logo, two or three words for the feel, a colour theme, and a
layout for each kind of output (social posts, pages and funnels, emails,
articles). Every question has **Let AI decide**, and each screen has **Let AI
decide all of these**. The choices are carried out when the work is made, not
just remembered: posts are drawn in the chosen layout and colours with the
logo in a corner, pages are built in that order and colour, branded emails get
a header and a button, and articles take the chosen shape.

**The logo is taken from the website** the moment one is given — found on the
page, shrunk to 320px and kept on the client's profile, so it becomes the
project's logo (the same one `ProjectLogo` shows). If none can be found, the
wizard asks for an upload. Nothing for you to do.

**Sign-up now proves the email address.** A new customer who signs up with a
password gets a six-digit code by email and must enter it before the account
exists. **This needs item 15** — a mailbox connected in *your own* workspace.
Until then, sign-up keeps working the old way (unproved) rather than being
blocked.

**Sign-in codes no longer go out through a customer's mailbox.** They used to
use the first mailbox on the install, whoever owned it — and Gmail keeps what it
sends in the Sent folder, so that customer could have read other people's
sign-in codes, including yours. Codes now come only from your own mailbox
(item 15). If you use "Email me a sign-in code" for yourself, connect it before
you next need it.

Checks you can run: `npm run test:design` (68, no server needed) and
`npm run test:signup` (16, needs a fresh local database — see the file).

### 25. Live help: customers share their screen with you — added 2026-09-26

**What it is.** A customer presses the round button (or the chat widget on
their own website), picks **Share your screen**, and chooses a screen, window
or tab. You see it in **Customer Engagement → Live help** — and as a pill
anywhere in the app — press **Join**, and you are looking at their screen and
talking to them, with a small chat alongside. Click on their screen to point:
a ring appears in the same place on their page when what they shared is the
tab the chat is in. Either side can end it.

**What it is not.** You can see and point; you cannot click or type on their
computer. That needs software installed on their machine, which is what
products like Upscope or Cobrowse.io sell — say the word if that becomes
necessary.

**How it works.** The picture goes directly between the two browsers
(WebRTC, which is always encrypted). The app only passes the two browsers'
introductions to each other; it never receives the picture, and nothing is
recorded. When the relay in item 17 is used, it carries the encrypted traffic
without being able to read it. A request from a signed-in customer arrives marked **SIGNED IN**
with their workspace, proved by their session; from somebody's website it is
only what they typed, and the screen says so.

**What it needs from you:**

1. **Item 16** — the help button widget, on both sites. Nothing else is needed
   for it to work on most networks.
2. **Item 5** — a connected Google Calendar in the same workspace, so a call
   that cannot connect directly (or a customer on a phone, which cannot share
   a screen from a web page) can be moved to Google Meet with one button. The
   Meet link appears on the customer's screen by itself.
3. **Item 17, optional** — the TURN relay. Cloudflare's TURN is free up to a
   generous monthly allowance and then billed per gigabyte relayed; only calls
   that cannot connect directly use it.
4. **Item 15** — a mailbox, if you want an email as well when somebody is
   waiting. The app shows it within seconds either way; the email follows
   within five minutes.

Any customer of yours can switch the same thing on for *their* customers: it is
the *Share your screen* tick on their own widget. It works on computers, not
phones.

`npm run test:livehelp` drives two real browsers through a whole session
(needs `wrangler dev`).

### 30. Cloudflare usage on the dashboard — DONE 2026-11-03

Settings → Platform services opens with **AI & cloud usage**. The Cloudflare
lines read a read-only token ("Protected Central — usage dashboard", Account
Analytics: Read) set as the Worker secrets `CF_ANALYTICS_TOKEN` and
`CF_ACCOUNT_ID` on `crmpro` and `crmpro-staging`. Still yours: for the
Openprovider balance, fill in your **reseller ID** under Settings → Domains.

### 31. Email on customers' own domains — added 2026-11-03

Cloudflare side **done**: a limited token ("Protected Central — email on
customers' domains": Zone Edit/Read, DNS Edit, Email Routing Rules Edit,
Zone Settings Edit on all zones) is the Worker secret `HOSTED_MAIL_CF_TOKEN`
on both Workers, with `HOSTED_MAIL_WORKER` naming each. Customers can already
add a domain and receive mail.

**Yours — sending:** paste a **Resend** API key (free: 1 domain, 100 emails a
day; Pro allows more domains) or a **Brevo** API key (300 a day free) in
Settings → Platform services → Email on customers' domains → Save and check.
Until then customers receive but cannot send from their domain.

Each customer domain becomes a free zone on your Cloudflare account; the
customer changes their nameservers to the two shown. Mail lives in the app
only (no IMAP for phone mail apps).

## Done

- **Managed domain and mailbox buying is off on the live site** (2026-11-11,
  was #48, your decision). "Buy them for me" is hidden and refused unless the
  Worker has `MANAGED_BUYING=on` (only staging sets it), so nothing is bought
  on your Openprovider/Porkbun balance for a customer. Turn it back on by adding
  that variable to `crmpro` once purchases are charged for.
- **Promote testing to live deploys the commit it promoted** (2026-11-11).
  The first promotion's deploy was started on the previous commit and had to
  be cancelled; `promote.yml` now passes the promoted commit to `deploy.yml`,
  which checks out exactly that one and refuses a commit not on `main`.

- **Master password restored** (2026-09-09) — still needs changing, see 1.
- **`npm run smoke`** exists — an end-to-end check that a workspace survives
  signing out and back in on a clean browser. Run it after anything that
  touches sync, auth or onboarding.
- **Deploys go through GitHub Actions**, never by hand. Push to `main`;
  `.github/workflows/deploy.yml` typechecks, builds, applies D1 migrations and
  then publishes, in that order.

### 26. Google reviews — added 2026-10-01

The Reviews screen (`/reputation`) used to invent its reviews and competitors.
It now reads Google, and needs two things from you. Do part A on day one; part
B only matters once you want customers to reply from the app.

**A · The Places key (one key for every customer)**

1. Open <https://console.cloud.google.com> and pick the same project as your
   Google sign-in client (or any project with billing on).
2. **APIs & Services → Library** → search **Places API (New)** → **Enable**.
   Not "Places API" without "(New)": Google no longer lets new projects turn
   the old one on, and the app does not use it.
3. **APIs & Services → Credentials → Create credentials → API key.** Copy it
   (it starts `AIza`).
4. Click the new key → **API restrictions → Restrict key** → tick only
   **Places API (New)** → Save. Leave **Application restrictions** at *None* —
   the key is used by the server, never by a browser, so a website restriction
   would block it.
5. In the app, signed in as **azeem@protectedcentral.com**: **Settings →
   Platform services → Google Maps key (Places API)** → paste → **Save key** →
   **Test connection**. Green means Google answered. Do it on both sites.
   This is the same key as prospect search (16) — one key, both features.

Each check costs a Places request with reviews (Google bills these per 1,000;
see Google's price list). The app checks each workspace at most every six
hours, plus whenever somebody presses Refresh.

**B · Business Profile (all reviews, and replying from the app)**

1. Same project → **APIs & Services → Library** → enable all three:
   **My Business Account Management API**, **My Business Business Information
   API**, and **Google My Business API**.
2. **OAuth consent screen → Data access / Scopes → Add** →
   `https://www.googleapis.com/auth/business.manage`. This is a sensitive
   scope: it is asked only of the person who presses "Connect Google Business
   Profile", never at sign-in.
3. **Credentials → your OAuth client → Authorised redirect URIs → Add**, both
   exactly:
   - `https://app.protectedcentral.com/api/reputation.php`
   - `https://testing.protectedcentral.com/api/reputation.php`
4. **Request API access from Google** — search "Business Profile API access
   request form" (it is linked from Google's *Business Profile APIs → Prerequisites*
   page), fill it in for this Cloud project, and wait for the approval email.
5. Until it is approved, a customer can connect, but listing locations,
   reading and replying all answer **"Google has not approved Business Profile
   API access for this app yet."** — reviews keep coming through Places, and
   replies are posted on Google by hand ("Copy reply & open on Google", then
   "Mark as replied"). Nothing pretends to have posted.
6. Once approved: Reviews → Settings → Review Sources → **Connect Google
   Business Profile** → choose the location. Tick this item off here.

### The worldwide business index on live — added 2026-12-25

Loaded on both sites on 2026-12-27: 74.8M businesses, 32.1M with an email
address. Both refresh themselves every month (GitHub → Actions → **Business
index**; it can also be run by hand). Storage is under 15 GB a site, well under
$1 a month.

- [x] Run it once for live after the promotion (2026-12-25).
- [x] Ask a lawyer about emailing businesses outside the US (the owner,
      2026-12-26: the lawyer said these may be emailed). Worth having in writing,
      naming the countries.
- [x] A free Foursquare account, so the index uses their newest release instead
      of February 2025's (2026-12-26: terms accepted, `HF_TOKEN` saved in GitHub).
      Testing (2026-12-26) and live (2026-12-27, the owner's go-ahead) were loaded
      with their 2026-12-17 release: 74,757,312 businesses
      (was 74,232,920), 32,073,823 with an email (was 31,085,989), 8,540,002 of
      those less sure (was 7,551,979). All of the gain is in the less sure ones.
- [ ] **The AI client finder** (added 2026-12-31): read `docs/CLIENT-FINDER-PLAN.md`
      and answer its section 8: a paid AI key, people data, the $30 free credit, the
      lawyer (**send them `docs/LAWYER-QUESTIONS.md`**, written 2027-01-02). **Steps 1 to 6 are on testing, and of step 7 the home page and prices.** No email can go out yet. To open sending:
      (1) choose an outgoing mail service whose terms allow first emails to businesses
      (Cloudflare's do not; section 8 names one to ask); (2) have two or more new domains
      on the Cloudflare account the app runs on (azeem654), never protectedcentral.com, and
      only after Cloudflare has answered the startup application, which was sent with
      no other domain on that account; (3) save the
      Cloudflare token under Platform services, Email on customers' domains; (4) on
      **Sending network** in the Owner menu, type the server's details, add the domains
      and their mailboxes. The first emails can go two weeks after that. Known and not yet
      fixed: the first page after signing in takes about 7 seconds. Your account menu has
      **Open the old layout** for everything that is hidden.
- [ ] **People finder** (added 2027-01-02; the key is saved on testing, from a free account
      with 50 credits. Left: a paid plan when those run out, and the key saved on live
      too once this goes live): campaigns now look for the person who decides at
      each company. Without a key they find only people a company names on its own website.
      To reach the others: make an account at https://app.icypeas.com (read 2027-01-02: $19 a
      month for 1,000 credits, $39 for 4,000, $89 for 10,000; one credit is one address found, and unused
      credits do not run out), copy the API key,
      and paste it at Settings, Platform services, **People finder (Icypeas)**. The $39 plan
      is the best value to start with: half the price for each address of the $19 one. Then type 9.75 as
      what you pay for 1,000 credits on the same card, so the costs shown there are right. The lawyer's question 11 comes before real customers use it.
- [ ] Choose which free government registers to add next. Looked at on 2026-12-27;
      how many are new to the index is not measured yet, and a lawyer should see
      the ones marked §, which are partly people working for themselves:
      Brazil's CNPJ § (28.3M active, about 90% with an email by one developer's
      count; licence not confirmed), the US trucking census (4.4M companies, 2.2M
      active, 2.9M emails), Mexico's DENUE (6.1M, some with an email; commercial
      terms not confirmed), Colombia's state suppliers § (1.15M emails, 338,000
      without individuals; CC BY-SA), Norway § (1.18M, about a fifth with an
      email; NLOD), France's RGE energy tradespeople (57,484 emails, Licence
      Ouverte), Quebec's licensed builders (CC BY 4.0). Not Belgium: its terms
      forbid direct marketing to people. Not Yelp, Yellow Pages or copied lists.

### 29. AI Video Studio — added 2026-10-09

Long recordings in; a cleaned long video, Shorts, captions, PNG thumbnails and
titles out (docs/VIDEO-STUDIO.md). It runs on three Cloudflare pieces the
deploy sets up by itself (`scripts/video-bindings.mjs`) **once the account and
the token allow it**. Each one that cannot be set up is left out of that
deploy — the rest of the app always ships — and Video Studio's **What works**
panel says which.

- [ ] **R2** — dash.cloudflare.com → **R2 Object Storage** → *Enable* (once;
      Workers Paid includes 10 GB). The deploy then creates the buckets
      `crmpro-video` and `crmpro-staging-video`.
- [ ] **The deploy token** (the `CLOUDFLARE_API_TOKEN` GitHub secret) needs, on
      top of what it has: **Workers R2 Storage: Edit**, **Workers AI: Read**
      and the **Containers** permission (listed as *Containers* or
      *Cloudchamber*: Edit). Edit the existing token rather than making a new
      one, so the secret stays the same.
- [ ] Re-run **Actions → Deploy to staging** (or push to `staging`) and read the
      *Bind Video Studio* step: three lines starting "Video storage", "Media
      engine" and "Workers AI". A warning there names what is still missing.
      The first engine deploy builds the FFmpeg image (5–10 minutes).
- [ ] On testing.protectedcentral.com → **Content → AI Video Studio → What
      works**: storage, engine and transcription should read *Working*. Upload
      a short recording to prove it.
- [ ] Promote to live as usual; the live deploy sets up `crmpro-video` and the
      live engine the same way.

What it costs is per use — roughly 10–20 US cents per hour-long recording
(storage, transcription, rendering), before the monthly allowances Workers
Paid includes. Each workspace has its own monthly allowance (trial: 90 source
minutes; paid: 600); your own workspace is unlimited.

Not available, and said so on screen: eye-contact correction and portrait
background removal (no provider), speaker labels (Whisper does not tell voices
apart), and posting to social platforms (finished videos are "Ready to publish
manually").

Since the redesign (same day): noise reduction and royalty-free background
music need **nothing from you** — the music comes from Openverse's open
library (no key; only licences that allow business use are offered), and
AI Shorts and Repurposing now live inside AI Video Studio (their old links
still work). The repurposing and quiz writers use the AI keys you already
set on Platform services.

Since 2026-10-10: speaker tracking, animation, colour, words on screen and the
thumbnail designer also need **nothing from you**. The media engine's image now
carries Python with OpenCV and a face detector; the next deploy rebuilds it by
itself (10–15 minutes the first time — the *Bind Video Studio* step says so).
Until it has, the What works panel lists tracking as needing the new engine.

### 28. Your own lead directory — added 2026-10-07

Load your lead files into the app and, if your licence allows it, let customers
search them. The full guide, including what Leads.cm can and cannot do, is
**docs/LEAD-DIRECTORY.md**:

- [x] Check you are on **Workers Paid** ($5/month) — done 2026-10-08. One D1 database holds 10 GB there, and 500 MB on the free plan, which is too small for your 6 GB of CSV.
- [ ] Settings → Platform services → **Lead directory** → choose your 3.3 GB ZIP and leave the tab open (1–3 hours; choose the same file again if it stops).
- [ ] Ask Leads.cm **in writing** whether you may share exported records with your own customers.
- [ ] Ask a lawyer about data-broker registration (California and other states) before opening it to customers.
- [ ] Then tick the statement and press **Open it to customers**.

### 27. The phone apps — added 2026-10-05

Two apps, Android and iPhone: **Protected Central** (the whole product) and
**PC Support** (calls, screen shares, chats and tickets, with the phone ringing
even when the app is closed). Everything is ready to publish; what is left is
yours because it needs your store accounts. The click-by-click is
**docs/MOBILE-APPS.md**:

**2026-11-25 — recommended: one app.** Protected Central already has Customer
Engagement, the inbox, campaigns and the same push alerts, so you can answer
support and run your own campaigns from it; PC Support stays unpublished for
now. To get it on your phone from Play with no warnings, paste
**`docs/audit/LOCAL-SESSION-PLAY-BRIEF.md`** into a local session (internal
testing, each save waits for your yes).

**2026-12-03 — one app, decided (owner).** Only **Protected Central** goes on
the stores; it now has a phone layout (bottom bar: Home, **Support**, Contacts,
Menu; light, dark and "match phone") and Support is where you answer customers.
**PC Support is retired**: *Build phone apps* no longer offers it. Yours: in
Play Console leave PC Support unpublished in internal testing (or delete the
draft) and finish only Protected Central. **Before the next upload:** after
the phone layout is live, run *Build phone apps* with **server: testing** and
install that .apk to try it on your phone (never upload that one), then
**server: live**, version code **3**, for Play.

**2026-12-05 — build 4 is ready to upload (yours).** Testing was promoted to
live (`d8a60a17`, you asked), so live now has the Android "No connection" fix
and the 360px top bar, and **Build phone apps #5** made a signed
`android-customer-live-1.2-4` (version 1.2, build 4, from `main`, server live):
https://github.com/azeem-654/calude/actions/runs/47567711477 → Artifacts. Upload
its `.aab` to Play **Internal testing**, install it on your phone, and check at
360–390 px: no "No internet connection" banner while online, no connection
message when you tap around, the account button fully on screen, and Sign out
works (Menu → Sign out, or the account button). Then promote that release in
Play. Nobody else can do the upload: Play needs your sign-in. To have a local
session do it with you in Chrome, paste **`docs/audit/LOCAL-SESSION-BUILD4-BRIEF.md`**:
it uploads build 4, checks the phone and push, then re-checks the simplicity
fixes on a TEST account.

**2026-12-04 — testing promoted to live (you asked), then build 3 and an
"easy to understand?" audit.** Everything on testing is live except the
incubator (`docs/INCUBATOR.md`, still switched off on live). The app shows
whatever is live, so your phone already has the phone layout; build 3 for
Play keeps the shell current (and is needed for push alerts). Paste
**`docs/audit/LOCAL-SESSION-PLAY-UPDATE-BRIEF.md`** into a local session: it
checks live matches testing, then uploads build 3 to Internal testing. Afterwards paste
**`docs/audit/LOCAL-SESSION-SIMPLICITY-AUDIT-BRIEF.md`** into a fresh one: a
first-time customer's run on live, after the AppSumo refund that said the app
is hard to understand. Have the customer's exact refund words ready.

**2026-11-30 — both apps are in Google Play Internal testing** (local session).
Play account "Evergreen Apps CA" is a *personal* account, so going public needs
a closed test with 12+ testers for 14 days first. A **new** upload key was made
2026-11-29 (the earlier one was never found) and is kept by the owner, outside
the repository; the four `ANDROID_*` secrets are set and **Build phone apps #2**
(1.0, build 2, from `main`) is signed. Install links (testers: the "Owner" list
and list "1"): PC Support `https://play.google.com/apps/internaltest/4700829289247467015`,
Protected Central `https://play.google.com/apps/internaltest/4701710927948185013`.
The next upload needs a higher build number (3). The console's other four apps
are already removed, suspended or internal only — nothing of theirs is live.
Declare trader status in Play Console by February 2027.

- [ ] Part 0 — install the two Android `.apk` files on your phone and try them.
- [x] Part 1 — Google Play developer account (Evergreen Apps CA, personal). Apple Developer Program ($99/yr) still to do.
- [x] Part 2.1 — the four `ANDROID_*` GitHub secrets (new key, 2026-11-29 — keep the folder safe).
- [ ] Part 2.2–2.6 — both apps created and in Internal testing. **Done 2026-11-30 for both:** privacy policy, ads (none), government (no), financial features (none), health (none), category Business, contact support@protectedcentral.com + https://protectedcentral.com, main store listing (texts from part 6, icon, feature graphic, 4 phone + 2+2 tablet screenshots, "Don't label assets" — none are AI-generated), data safety **saved as a draft** (14 data types, collected not shared, encrypted, deletion via /privacy). **Still to do:** (1) you make the review account (`review@protectedcentral.com`, a password, a little sample data) and enter it under **Sign in details**; (2) then Target audience (18+) unlocks and data safety can be submitted; (3) content rating — IARC terms accepted 2026-11-30 (contact support@). **PC Support: saved** (Social or Communication → Communication; no location, no digital purchases, no block, no report — "Report a problem" is for app bugs — chat moderation yes via contentGate, not invite-only; Users Interact, PEGI parental guidance). **Protected Central: saved** (All Other App Types; moderated chat; online/AI content yes, none violent/sexual/offensive/drugs; no cash rewards → ESRB Everyone, PEGI 3, all ages, "Users Interact"). "No cash rewards" holds only because the Affiliate program is hidden inside both apps (`canJoinAffiliate`, owner's choice 2026-11-30; with it the rating was Mature 17+ / PEGI 18 / "Gambling with Cash Payouts" in Germany). **That change must be live before either app is sent for review**; (4) a 12-tester closed test for 14 days, then production. A dedicated account-deletion page on the site would be safer for review than /privacy.
- [ ] Part 3 — register the two bundle IDs, create both apps in App Store Connect, the four Apple GitHub secrets, run **Build phone apps**, submit.
- [ ] Part 4 — push alerts: Firebase (`GOOGLE_SERVICES_JSON` in GitHub, `FCM_SERVICE_ACCOUNT` in Cloudflare) and the Apple push key (`APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID` in Cloudflare), on both Workers. Then rebuild Android.
- [ ] Make the review account (`review@protectedcentral.com`) both stores ask for.
- [ ] **Set Play's "Delete account URL" to `https://protectedcentral.com/delete-account`** (added 2026-12-11; **the page is live since the 2026-12-11 promotion — do it now**). Play Console → App content → Data safety → the deletion question → paste it, save, then send with the other saved declarations. The page shows the steps (Settings → Security & Privacy → Delete your account), what is deleted, and what is kept and for how long; `/privacy` links to it. Until it is live, the field still says `/privacy`.
- [ ] **Phone build 5 for "Download PNG"** (added 2026-12-11): the Android app now saves downloads to the phone (Pictures or Downloads › Protected Central, or the share sheet on older phones) — but only in a new build. After promoting, run **Build phone apps** for the customer app (version code 5) and upload it to Internal testing.
