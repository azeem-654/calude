# Protected Central as an AI client finder — research and plan

Status: **plan only, nothing built** (31 December 2026). The owner's request:
move Protected Central to what explee.com does, with the same or better design,
the home screen built like Explee's landing page, and every other feature hidden
for now.

## 1. How Explee works

Read on 31 December 2026 from its public site, its public API guide
(`api.explee.com/public/api/llms.txt`), its terms, and the owner's own account
(his running project was only looked at). An example project for
protectedcentral.com was then set up there to watch the onboarding.

### The flow

1. **Paste your website.** No other question.
2. **Research.** It reads the site, writes a company profile, lists competitors.
3. **Who buys it.** It proposes buyer groups with a fit score. Each becomes a
   *campaign* ("Workshop operators").
4. **Find people.** An agent searches its database from many angles (35 in one
   campaign seen), caps people per company at 5, and removes competitors, wrong job
   titles, duplicates, and people already in another campaign.
5. **Approve.** The list and a sample email wait for a yes. Unless stopped, it
   **approves itself after about 12 hours**.
6. **Send.** One personal email each, then 1 follow-up (3 on the paid plan), in
   the recipient's working hours, skipping local weekends and holidays.
7. **Replies.** Sorted; interested ones are "hot leads". A reply is drafted from
   facts the customer saved, and **sent by itself after 24 hours** unless edited.
   The booking link goes to people who want a call.
8. **Learn.** The daily budget moves to campaigns that bring leads cheaply.

### Setting up a new project, step by step

Watched on 31 December 2026 with protectedcentral.com. The questions took nine
short cards (ten with LinkedIn), one per screen, with dots showing progress, a
Back button, and everything filled in beforehand so most cards need one press.

| | Card | What it asks, and what it filled in |
|---|---|---|
| – | Company domain | One box, or "I don't have a website" |
| – | Setting up | Named stages ("Mapping competitors", "Building campaigns") and a countdown. It said 89 seconds and took about 15 |
| 1 | Is this your company? | Logo, one sentence on what it does, 15 competitors to remove or add |
| 2 | Who are your customers? | 27 countries already chosen; five company sizes, none chosen |
| 3 | Did we get you right? | Two ticks: what you sell, your markets. Each has Edit |
| 4 | Where to reach leads | Email and LinkedIn (preselected), or email only. Email only removes one later card |
| 5 | Daily budget | Slider $10 to $200, starting at $15; emails a day, and estimated replies and meetings a month |
| 6 | Your campaigns | Six buyer groups, each with the problem it solves, **all already switched on** |
| 7 | Sender name and booking link | Own booking page or your link; connect Google or Outlook. Skipping brings up a warning |
| 8 | Facts for auto-replies | Pricing, capabilities, proof. All blank, all optional |
| 9 | How did you hear about us? | Eleven choices, then "Go to dashboard" |

After the cards:

- The dashboard opens at once with "Searching companies and people, ~9 min left"
  and a button to look at the emails meanwhile. The preview uses made-up people.
- A **Get started** list of five stays in the corner: check your facts, check your
  places, add a booking link, review follow-ups, choose who gets reply copies.
  Each says in one line why it matters.
- The campaign page shows the agent working. It wrote its own quality rules first,
  met a trap (100 results, all one hotel chain), limited people per company, then
  read 50 random rows before saving. It found 99,678 people in about two minutes.
- Scoring took about three more minutes. The list for approval held **19,543 people
  at 16,820 companies**, with a first email in the reader's own language and a
  clock: "Auto-approve in 11 h 58 m".
- Auto-replies stay paused until there is a calendar or a booking link.

What was weak:

- **Nobody sees a lead or an email before setting a budget.**
- The 12-hour automatic approval is not mentioned on any card. It appears only on
  the approval page, and a customer who closes the browser has started sending.
- 27 countries were chosen with no reason given, and Germany, Austria and
  Switzerland were left out without saying so on the cards.
- Card 3 repeats cards 1 and 2. The six groups show no score and no size.
- The reply facts were blank although our prices are on our website.
- The first rows for "sales teams" included a human resources manager, a car
  rental manager and an IoT engineer.

The example project (95648) was left safe: budget $0, automatic management off,
list not approved, 0 sent, $0 spent. **Setting a budget again restarts its
campaigns.** The steel structures project was not changed.

### The screens

| Screen | What is on it |
|---|---|
| Dashboard | Sent, delivered, hot leads, spent; daily budget slider and balance; campaign table (state, sent, reply rate, hot leads, cost per lead, spent, daily cap); "We're managing your campaigns" switch; stop button; last replies |
| Campaign | Left: chat with the agent ("Steer the campaign"). Right: tabs Campaign, Leads, Progress |
| New campaign | A name and a place; the rest fills itself. Or import a list |
| Inbox, Sent | Needs reply / hot leads, thread, reply box |
| Approvals | Lead list, breakdown by country and job title, first email, countdown |
| Project docs | Company profile, competitors, reply facts, files |
| Email sequence | First email and follow-ups, variants with a split, preview for a real lead |
| Auto-replies | Instructions, booking page, delay before sending |
| Sending schedule, Targeting | Days, holidays; place, company size |
| Channels, LinkedIn sequence | Email on, LinkedIn optional |
| Own domains and mailboxes | Its own network, or your brand: $29 a month for a domain and 5 mailboxes, first emails about 8 days later |
| Suppress list, Integrations, Plans, Refer | CSV do-not-contact; Zapier, HubSpot, GoHighLevel, Make, n8n, Slack |

### Price

$0.04 an email, no monthly fee, $30 free after a card is saved. Growth $99 a
month (LinkedIn, 3 follow-ups, own sender name, white label). Success is listed
at $229 a month.

### What makes it work

- **People, not only businesses**: it says 105M+ companies and 400M+ people with job titles.
- **A very wide sending network.** In the account seen, 276 emails went out from
  276 mailboxes on 266 domains: one email per mailbox. This, not the screens, is
  the hard part to match.

### What it does badly

- Not every person found can be emailed. In one campaign, of the first 606
  checked, 125 had a usable address (21%).
- Results vary. Its own median is $9 per hot lead. One reviewer sent about 660
  emails for 1 hot lead; another account is reported at 7,834 emails for 12.
- Trustpilot complaints: charged more than expected, hard to stop, "hot leads"
  that were not. The budget is a daily cap, not a total one.
- Emails leave under made-up sender names, not the customer's.

## 2. What may and may not be copied

- **Fine:** the idea, the steps, the kinds of screens, the simple layout. Its
  terms (10 December 2026) have no clause against building something similar.
- **Not ours to take:** its name, logo, wording, pictures, custom heading font,
  code, customer quotes and result figures. We write our own.
- **Do not fill our database from its data.** Use the owner's account as a
  customer only.
- **No claim we cannot prove.** "1 to 3 hot leads in 24 hours" and "$9 per lead"
  are Explee's. Ours appear once we have measured our own.
- A lawyer should confirm the design and the cold-email rules before launch.

### Open-source projects

| Project | Licence | Use |
|---|---|---|
| [Splee](https://github.com/Iweisc/splee), modelled on Explee | AGPL-3.0 | **Ideas only.** Using its code would oblige us to publish ours |
| [AgentSDR](https://github.com/Kandid-ai/AgentSDR) | MIT | May be reused with its notice; useful for reply sorting |
| [Open Cold Email](https://github.com/darkzOGx/open-cold-email) | MIT | May be reused with its notice; useful for warm-up |

Explee's own code is not public. None of the code above has been run or audited.

## 3. What we have, and what is missing

| Step | Protected Central today | Gap |
|---|---|---|
| Paste a website | The AI Autopilot wizard reads a business's site | A one-box start and a live research screen |
| Buyer groups with a fit score | Not there | New |
| Find businesses | Our index: 74.8M businesses, 32.1M with an email | Search from many angles and score each one |
| Find the person | Published names through Hunter (owner's key), company-register directors | **Big gap:** no database of people |
| Write the email | Yes, with a researched line | Preview for a real lead before sign-up |
| Send | Customer's mailbox, or a domain we host | **Biggest gap:** no warmed-up network |
| Send times | Schedules | Recipient's own hours, weekends, holidays |
| Replies | Reads the inbox, drafts answers | Hot-lead sorting, reply facts, delay timer |
| Booking | Booking page and calendar | Connect it to replies |
| Budget | $0.04 credit system, $30 free (testing only) | Daily and total caps per campaign, automatic shifting |
| Do-not-contact | Unsubscribes, bounces, complaints | CSV upload, whole-company blocks |
| Phone | AI calls (testing only) | Something Explee does not list |

## 4. Our engine, or Explee's behind our screens

| | Our own engine (recommended) | Explee's engine through its API |
|---|---|---|
| Cost per email | About $0.004 of AI by our own estimate, plus mailboxes | $0.04, the price we would sell at |
| Speed | Slower: the sending network must be built and warmed up | Faster: people and mailboxes are there |
| Risk | Our sending reputation to look after | They can change price or cut us off; needs their written yes to resell |

Build our own. Keep the sending part replaceable, so a partner's mailboxes can
be used while ours warm up.

## 5. The design

- **Home:** one headline and one box, "Paste your website". It is the public home
  page and also what a signed-in customer sees before their first project. After
  that, home is the dashboard.
- **Left menu instead of the top bar:** project switcher, Dashboard, campaigns,
  Inbox, Approvals, Setup.
- **Look:** light, calm, white cards, one accent colour, large numbers; with our own
  shield, colours, type and words. Works at 390 px wide; dark mode included.

Where we aim to be better:

1. A **total** spending cap beside the daily one, and one button that stops everything.
2. Emails in the customer's **real name and company**.
3. Bounces and unsubscribes shown openly.
4. A strict meaning of "hot lead", correctable with one press.
5. How many people can **really** be emailed, shown before approval.
6. A phone call to a hot lead who asks for one, under the existing consent rules.

## 5a. Our onboarding

Kept from Explee: one question per screen, everything filled in beforehand, Back
on every card, live progress, a warning when something important is skipped, and
a short to-do list afterwards. Added: **the customer sees real leads and a real
email before any money is mentioned, and nothing starts without a clear yes.**

| | Screen | What it does | Better than Explee because |
|---|---|---|---|
| 1 | Paste your website | One box. Without a website: business name and town, or a few sentences | Works for a shop with only a listing |
| 2 | Watching it work | Each stage as it really happens, with the pages it read | No invented countdown; a stage that fails says so |
| 3 | Is this you? | Logo, what you sell, which service to sell first, competitors. Edit in place | One confirmation, not two |
| 4 | Where are your customers? | Starts with the place your website shows, and says why. Add towns or countries; company size | Not 27 countries by default; any country left out is named with the reason |
| 5 | Who buys from you? | 3 to 6 buyer groups: fit score, the reason, and **how many we can really email**. The best one is on | The score and true size come before the choice |
| 6 | A first look | 10 real businesses and one email written for one of them. "Good fit" and "Not a fit" correct the search | Explee shows none of this before the budget |
| 7 | Who is it from? | Your real name, your mailbox, postal address, booking page or link | Your name, not an invented one; the address US law asks for is there from the start |
| 8 | Answers to common questions | Prices, services and proof **found on your website, each with its page**. Blank when not found | The customer checks instead of writing |
| 9 | Your limits | Daily cap **and total cap**, with the number of emails and exact cost | No promised meetings until we have measured our own results |
| 10 | Check and start | One page: who, how many, first emails, caps, what happens next. **Start** or **Save for later** | Nothing approves itself. No clock |

Then the dashboard, with a **Get started** list: approve the first list, connect a
calendar, check the follow-up, choose who is told about replies, upload a
do-not-contact list. Each item ticks itself when it is really done.

Rules for building it:

- **Nothing is lost.** Every answer is saved as it is given; closing the browser
  and returning on a phone opens the same card.
- **The search runs on the server.** The customer may leave; an email says when the
  list is ready.
- Two people may set up two projects at once; each step checks its workspace.
- The email preview uses a business really found. If none is found, it says so.
- Screens 1 to 6 cost us AI and searches before any payment: a limit per visitor and
  per account, metered like everything else.
- The search checks its own work: a cap per company, a random sample read
  before saving, job titles that do not match the group removed, and the count
  removed is shown.
- "How did you hear about us?" goes on the sign-up page, not between a customer
  and their first result.
- Reuse the wizard's website reading (`routes/intake.ts`); do not build a second
  reader. The wizard does not keep half-finished answers today, so that part is new.

## 6. Hiding the other features

One switch, `client-finder`, in `services/features.ts`, on testing first. It hides
social posts, Shorts and video, websites, funnels, blog, online shop, office,
construction, medical billing and the rest. **Nothing is deleted**: records,
addresses and code stay, and one line brings a feature back.

Still visible: Dashboard, Campaigns, Prospecting, Inbox, Contacts, Calendar and
booking, Settings, Billing, Help.

Two cautions:

- **Existing customers, AppSumo's included, may have bought those features.** On
  live, hide them for new sign-ups only; existing customers keep them under
  "More tools".
- Posts and blogs already scheduled keep running when hidden, unless the owner
  decides otherwise.

## 7. Steps

Each step lands on testing, is tried by the owner, then the next begins. Live
moves only on the owner's word.

1. **New shell.** The switch, the left menu, the new home box and an empty dashboard.
2. **The onboarding** (section 5a, screens 1 to 6 and the saved progress). Nothing
   is sent. Screens 7 to 10 come with steps 3 and 4, when what they set up exists.
3. **Campaigns.** Dashboard table, campaign page with chat, lead list, approvals.
   A campaign is one record on top of today's prospects and sequences, not a
   second copy of them.
4. **Sending.** Mailbox rotation, warm-up on the server, recipient's hours and
   holidays, daily and total caps, own domains.
5. **Replies.** Hot-lead inbox, reply facts, drafted answers, booking link.
6. **Automatic management.** Moves budget to what works, pauses what does not.
7. **Billing and launch.** Credit on live, public home page and pricing, lawyer's
   answers in, one real campaign for one of the owner's businesses from start to
   finish. Then promote.
8. **Later.** Integrations, connecting Claude and ChatGPT, LinkedIn. LinkedIn
   restricts automated activity, so an account can be limited: decide separately.

Tests for each step: tenant isolation (`test:security`), money (`test:credit`),
no send without approval, no send past a cap, suppression, and both screen widths.
**Passing tests do not prove inbox placement; only real sending does.**

## 8. What only the owner can decide or supply

1. **Mailboxes.** Cold email needs many warmed addresses. New domains need weeks of
   warm-up. As a guide, 1,000 emails a day at 25 per mailbox is 40 mailboxes;
   at Explee's own $29 for 5, about $232 a month. The provider must allow cold
   email in its terms.
2. **A paid AI key.** The free Google allowance cannot write thousands of emails a day.
3. **Automatic sending.** Recommended: the customer approves each campaign's first
   list; automatic approval and replies are off until they switch them on. This
   keeps "Nothing is sent, promised or charged without the owner's yes".
4. **People data.** Start with business addresses and published names. A bought
   people database later needs a licence that allows customers to use it. The
   Leads.cm permission question in the owner checklist is still open.
5. **The $30 free credit.** Creem cannot check a card without a purchase, and
   Explee asks for one. An account that never pays could cost us about $11 to $17.
6. **Lawyer.** Cold-email rules by country, data-broker registration, terms.

## Not checked

- Explee's sign-up for a brand-new customer (making the account, saving a card):
  the new project was made inside an account that already pays.
- The LinkedIn card, "I don't have a website", and what happens after approval.
- Its inbox with real replies: the account had none yet.
- Its prompts, models and servers are not published.

## Sources

[Explee](https://explee.com/), [API guide](https://api.explee.com/public/api/llms.txt),
[terms](https://explee.com/terms-of-use), [costs](https://explee.com/agents/cost),
[data](https://explee.com/agents/data), [Theo Reviews](https://theoreviews.com/reviews/autogtm-explee/),
[Kompanion](https://kompanion.online/en/explee-review/) and
[Trustpilot](https://www.trustpilot.com/review/explee.com) (both from search summaries, not opened),
[Teamscope](https://teamscope.io/blog/explee-review-alternatives) (a competitor).
