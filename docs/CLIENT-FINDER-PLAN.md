# Protected Central as an AI client finder — research and plan

Status: **steps 1 and 2 are built, on testing only** (31 December 2026; section 7). The
owner's request:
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
0 sent, $0 spent. One campaign's targeting was edited as a test, and a trial
"dental clinics" campaign was made, searched and archived. **Setting a budget again
can start its campaigns.** The steel structures project was not changed.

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

### Every tab in the left menu, and what we build for it

Opened one by one on 31 December 2026. "Step" is the step in section 7.

| Tab | What it does at Explee | Ours | Step |
|---|---|---|---|
| Dashboard | Figures, daily budget, campaign table, holiday notices, last replies | The same, plus a total cap and bounces shown openly | 1, 3 |
| New campaign | **Auto-create**: a name and a place, the rest is filled in about 5 seconds. **Import leads**: CSV up to 30,000 rows | Both. A town in the name sets the place, and we ask before going wider | 3 |
| Campaign | Offer, customer problem, places, booking link, example clients, "must be" and "must not be" rules, keywords, job titles. Each edit saves itself | The same fields | 3 |
| Campaign chat | "Leave out franchises, only US and UK" changed the places, added a "must not be" rule and removed three example clients in about 50 seconds, then asked whether to do the same in the other five campaigns | The same, and it lists what it changed with an Undo | 3 |
| Progress | Found, can be emailed, no usable address, still checking, results per email | The same | 3 |
| Inbox | Email, LinkedIn or all; "needs reply"; reply box with file and booking link | The same, with phone calls in the same thread | 5 |
| Sent | Every message with its lead, status and CSV export. The address stays hidden until they reply | The same, and the customer sees the address | 4 |
| Approvals | Waiting and approved lists | Nothing ever approves itself | 3 |
| Project docs | Company profile, up to 20 reply facts, documents and files (25 MB each), "Update from website" | The same; each fact shows the page it came from | 2, 5 |
| Channels | Email on or off, LinkedIn on or off, for the project and for each campaign | Email, phone, assisted LinkedIn | 4, 8 |
| Email sequence | First email; follow-ups (1 every 3 days, up to 3 on the paid plan); up to 4 versions with a share each; AI writes from instructions, or "my copy" with fill-in words; sender name; 30 languages; preview for a real lead | The same. When an instruction and a setting disagree, say so | 4 |
| LinkedIn sequence | Connection note (300 characters), message once accepted, follow-up after 4 working days | The same three texts, written for the person to send | 8 |
| Auto-replies | Instructions; own booking page or link; delay from 0 to 24 hours; copies to a colleague; a nudge to a quiet hot lead after 2 working days | The same; sending by itself is off until switched on | 5 |
| Sending schedule | Days and hours per country in the reader's own time; public holidays: all, main ones, or off | The same | 4 |
| Targeting | Places and company size for the whole project. Changing them drops everyone not yet written to and searches again | The same, and it says how many people will be dropped first | 3 |
| Integrations | Claude and ChatGPT, Zapier, HubSpot, GoHighLevel, Make, n8n, Slack, CSV, API key, signed webhooks | Webhooks, Sheets and CSV first (we have them) | 8 |
| Suppress list | People, companies, whole country endings such as .de | The same | 4 |
| Own domains and mailboxes | Section "The sending network" below | The same, later | 4 |
| Refer and earn | Referral link | Our affiliate programme exists | 7 |

Its public home page box leads straight into the same cards; there is no separate
demo.

### Behind the scenes

**Known** means Explee publishes it or it was seen in the account. The rest is
marked as our reading.

*The search agent.* Four stages: research the company, find competitors, find
companies and people, outreach. For the third, each campaign gets its own small
workspace where an AI agent runs searches on two large tables (people joined to
their company; business types) and short programs on the results. Watched twice, it
works like this:

1. Write the quality rules first, from the "must be" and "must not be" boxes.
2. Try a small sample. Notice traps: one dental chain filled the first 60 rows.
3. Add a size limit and a limit per company; remove chains and odd job titles.
4. Have a second AI mark 1,500 rows for fit, read the rejected ones, and reword the
   question when good companies were rejected by mistake.
5. Read a random sample, save the whole list, and load the best 11,000 first.
   The rest is a reserve for when those run out.

*Finding the address.* Its own lookup first, then paid finders one after another
until one answers, then a check that the address exists. Its supplier list names
FullEnrich, Findymail, Icypeas, LeadMagic, Wiza, Enrow and others as finders and
checkers, with ZeroBounce, MillionVerifier and No2Bounce among the checkers. The
address is checked again when it is time to send.

*States of a campaign.* Finding, review, sending, listening (all sent, waiting for
replies), stopped, with a reason: stopped by the customer, budget used, people used
up, payment problem. Changing who it looks for drops everyone not yet written to
and searches again about 5 minutes after the last change.

*Rules around sending.* The do-not-contact list is read again just before each
email. Replies go only to people who wrote back, at most 3 for each message
received. Texts written by the customer are checked before they are saved.

*One danger to avoid.* Its API guide says that starting a campaign that was stopped
during review **sends without any further approval**. With a $0 budget its own page
said "It starts sending once the budget is above $0", while Approvals said
"nothing to approve". Ours: a budget, a resume or a restart is never an approval.

*Suppliers it names* ([list](https://explee.com/legal/subprocessors)): AI from
OpenAI, Anthropic and OpenRouter, plus rented graphics cards (Vast.ai); servers at
OVH, Hetzner, DigitalOcean and others; Cloudflare; Serpent for web search; Resend
for its own account emails.

### The sending network

This is what "no mailbox needed" means. **There are no human sales staff.** Explee
rents a very large number of ready-made mailboxes and sends a few emails from each.

- It names ten or so mailbox suppliers: Zapmail, Mailreef, Winnr, InboxKit, IceMail,
  Aerosend, Mission Inbox, LiteMail, Sky Senders, plus Google and Microsoft hosting,
  and Instantly for warm-up.
- A shared mailbox is picked for each person at the moment of sending. If the
  customer has their own mailboxes, those go first.
- A mailbox moves through: setting up, warming, ramping up, sending, resting,
  retired. **Resting** means its domain landed in spam, so it stops and comes back
  later.
- With your own brand: at least 2 domains, 5 mailboxes each, $29 a month per
  domain, .com only, in your name. 7 days of warm-up, then 14 days growing from 10 a
  day to 25 a day per mailbox. It never sends from the customer's main domain, so
  the main one cannot be harmed.

Ours, in the same order: rent mailboxes from one or two suppliers through a common
interface, so a supplier can be replaced; keep each mailbox's state, daily limit,
bounces and spam results; pick one at send time; rest or retire bad ones by itself.
Search summaries put the price at **about $3 a mailbox a month**, so 40 mailboxes
(1,000 emails a day) is about $120 plus domains. Get the price, the API and written
permission for cold email from the supplier before buying.
Protected Central's own mail stays on Cloudflare and never sends cold email.

### LinkedIn

**How Explee does it: from its servers, not from the customer's computer.** The
customer types their LinkedIn password into Explee, or pastes the sign-in cookie. A
French company, Unipile, then uses the account through an internet address in the
same country. The browser can be closed. Unipile itself says it works by
"reverse engineering" LinkedIn.

**A tool that moves the mouse like a person is not allowed either.** LinkedIn's rule
([help page](https://www.linkedin.com/help/linkedin/answer/a1341387)) covers bots,
browser extensions and AI agents that automate activity, *including* tools that act
through the person's own browser. The penalty is a restricted account. So nobody can
promise that copying human movement is safe, and we will not build something whose
purpose is to avoid being noticed.

**What we build: assisted LinkedIn. We prepare, the person presses.**

- A short daily list: who to connect with, who accepted, who to follow up.
- For each one: the profile link, the note and the message already written, with
  **Copy and open LinkedIn**. The customer pastes and presses Send themselves, then
  marks it done; the next step appears when it is due.
- A low daily limit set by us, so nobody overdoes it.
- **No LinkedIn password, no cookie, no extension touching linkedin.com.** Protron
  for Chrome must refuse to press or read there for this feature.
- If LinkedIn gives us official access as a partner one day, the same screens can
  use it.

It is slower than automation: roughly a few minutes a day for 20 people. In return
the customer's account is not put at risk by our software.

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
  that were not. The budget is a daily cap. A monthly cap exists in its API, but
  only from $500, so it does not protect a small customer.
- **It can ignore the place you asked for.** A trial campaign named "Independent
  dental clinics in Austin, Texas" kept all 27 countries, then searched the whole
  United States because Austin had "only 1,400 people". Of 98,940 people found,
  531 were in the Austin area. It said so only in the middle of the chat.
- **A written instruction can lose to a setting.** Told "write in English", the
  preview still came out in Portuguese, because the language box said "lead's
  language". No warning.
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
| [autogtm by emergentai](https://github.com/emergentai/autogtm) | MIT | The nearest to our flow: research, buyers, emails, approval, replies. Very new (December 2026) |
| [autogtm by cmn-labs](https://github.com/cmn-labs/autogtm) | Own licence, not read | Ideas only. One article calls it Explee's code; it is another company's |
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
| Send | Customer's mailbox, or a domain we host | **Biggest gap:** no network of rented, warmed-up mailboxes, so customers must bring their own |
| Send times | Schedules | Recipient's own hours, weekends, holidays |
| Replies | Reads the inbox, drafts answers | Hot-lead sorting, reply facts, delay timer |
| Booking | Booking page and calendar | Connect it to replies |
| Budget | $0.04 credit system, $30 free (testing only) | Daily and total caps per campaign, automatic shifting |
| Do-not-contact | Unsubscribes, bounces, complaints | CSV upload, whole-company blocks |
| Phone | AI calls (testing only) | Something Explee does not list |

## 3a. What the owner's first real customers from Explee showed (2 January 2027)

Read in the owner's account; nothing was changed there. Names are left out on purpose.

**Result.** 276 first emails, no follow-ups, 4 answers (1.4%), 2 of them hot, and the
owner has spoken to both. About $11 at $0.04 an email. Four answers are a small
sample: they show that it can work, not what rate to expect.

| Campaign | Found | Checked | Could be emailed | Sent | Answers | Hot |
|---|---|---|---|---|---|---|
| Farming and food plants | 977 | 970 | 153 (16%) | 86 | 2 | 1 |
| Tank installers | 437 | 434 | 60 (14%) | 43 | 1 | 1 |
| Workshop operators | 8,126 | 819 | 166 (20%) | 77 | 1 | 0 |
| Two builder campaigns | not read | not read | not read | 70 | 0 | 0 |

**Who answered.** A production manager, a mechanical engineer, a general manager and a
logistics executive, at companies of 51 to 1,000 people (the two hot ones: about 200). In the three
campaigns read, 88 emails went to chief executives, chairpersons and directors with no
answer; 118 went to other jobs, and all 4 answers came from those.

**Where its people come from.**
- It says: public sources only, naming directories, company registers, company
  websites, recruitment sites and **"professional social networks"**
  ([data](https://explee.com/agents/data)). Its privacy policy adds "data providers".
- It does not name LinkedIn as the source, or the company it gets profiles from.
  The records carry a LinkedIn link, a photo and LinkedIn-style names, so our reading
  is that they come from LinkedIn profiles. That is a conclusion, not a statement of theirs.
- The profile comes with the record. Nobody's LinkedIn account has to be connected for it.
- The work address is looked up afterwards, by its own search and then by paid finders.

**Would we have reached the same four?** In the December Overture file (the larger
part of our index; the Foursquare part was not checked):
- 2 of the 4 companies are there, with a shared or unrelated address. 2 were not found.
- None of the 4 people is there. We hold businesses, not people.
- Pakistan, industrial kinds: 4,650 businesses, 2,997 with an address. Of those, 1,922 are
  free mailboxes such as Gmail, 877 are shared ones such as info@, and about 18 look
  like a person's own. Explee found 8,126 people at 3,105 such companies for one campaign.

**What tool Explee uses (read 2 January 2027, its own pages and subprocessor list).**
It is not one tool, and not a secret. Explee ([data page](https://explee.com/agents/data),
[vendor review](https://explee.com/agents/vendor-review)) says it holds its **own** database of
"105M+ companies and 400M+ people profiles" built from "publicly accessible sources: business
directories, corporate registries, professional publications, official announcements,
professional social networks, recruitment websites and company websites". So the profile layer
(name, job, company, LinkedIn link) is theirs, held in bulk; that is the part they give "for free".
- **Emails are not free to them.** "Work emails and phone numbers are looked up on request, and
  you pay only for the ones we find." For that lookup their [subprocessor list](https://explee.com/legal/subprocessors)
  names nine "Business contact data" vendors: **FullEnrich, Findymail, Enrow, Icypeas, LeadMagic,
  Wiza, Kitt AI, Enrichley, Proxy25**, with verifiers **ZeroBounce, MillionVerifier, Truelist,
  No2Bounce**. That is a **waterfall**: try many finders, keep the best verified hit. It is why
  their addresses are accurate and their hit-rate beats any single tool. **Icypeas, which we use,
  is one of their nine.** LinkedIn is reached through **Unipile** (account connectivity) and **Wiza**.
- **Why the exactness:** the waterfall plus verification, not a magic source. Our single finder
  (Icypeas) is the same kind of vendor, used alone.
- **Why so many prospects look free:** the company/people profiles are the cheap bulk part they
  already hold; only the email lookup costs, and they meter that. This is the model we chose.
- **What this means for us.** Two real gaps, and neither is "find their tool":
  1. **Hit-rate:** to match them, add a second finder behind Icypeas as a waterfall (our order
     already is website → kept → Icypeas → Hunter → pattern; a stage is easy to add). FullEnrich is
     itself a waterfall and is usable in a product by agreement; Anymail Finder's terms allow
     in-product use and a miss is free. Decide after one real campaign shows how many are missed.
  2. **People at scale:** they hold 400M profiles; we look people up per company, live. Holding our
     own would mean licensing bulk data (Coresignal/PDL scale, a large cost) or scraping LinkedIn.
     **We do not scrape LinkedIn** — the lawsuits (§3a) and our own rule forbid it — so live lookup
     stays, cheaper to run and safer, just slower per company. Their public count API (no key)
     lets us size any market: e.g. steel fabricators in Pakistan 3,833; food manufacturers 13,244.

**What we already do the same way:** a short email with one true fact about them, one easy
question and no link; sending in their working hours; an answer matched by its
thread, so one sent from a private address still arrives in the right place; a drafted reply.

**What is missing, in order.**
1. **People.** Name, job title and own work address at a fitting company. Nothing else matters as much.
2. **Sending for real.** Built and tested against a stand-in only (§8).
3. **Company size** as a real filter. Explee searched 51 to 1,000 employees; our index has no head count.
4. **Who am I talking to,** beside the answer: job, company, size, why they fit, profile link.
   Ours shows name, job, address, phone and website when we have them.
5. Several narrow campaigns at once, with the results by job title.

**Ways to get people** (list prices read on 2 January 2027, nothing bought or tried):

| Supplier | Search by job title | Price | Use inside a product |
|---|---|---|---|
| [Icypeas](https://icypeas.com/pricing) | Yes | $89 for 10,000 credits: about $0.009 an address found, far less for a name | Yes: its [terms](https://www.icypeas.com/legal/terms-of-service), sections 7 and 8, allow use in our product and for our customers, with conditions (§7 step 9) |
| [FullEnrich](https://fullenrich.com/pricing.md) | Yes | About $0.05 an address found | Yes, by agreement |
| [Prospeo](https://prospeo.io/api-docs/search-person) | Yes | Price page could not be read; misses are free | Not stated |
| [People Data Labs](https://www.peopledatalabs.com/pricing/person) | Not checked | From $98 for 350 credits | Not read |

At $0.04 an email only the first price leaves room. None states how many people it has in
Pakistan. Icypeas was built in (§7 step 9); before paying for the larger plan, try 50 known companies.

**The legal risk is real.** LinkedIn sued Proxycurl, a seller of its profiles, which closed in
July 2025 and was ordered to delete the data
([LinkedIn](https://news.linkedin.com/2025/LinkedInWinsLegalBattleToProtectMemberData)),
and sued ProAPIs in October 2025. So: no scraping by us, the supplier must
confirm in writing where its data comes from, and the lawyer is asked about it.

## 3b. How Explee writes its emails (read 2 January 2027)

28 first emails of the owner's real project were read, with the four conversations. All
were written by its AI with no instructions from the owner. Every one has the same five parts:

1. "Hi" and the first name.
2. **One true fact about their company**, mostly from its website: what it makes, how
   much, where. In a few, from the person's own profile.
3. Who is writing and what the business does, in one sentence.
4. What that fact means they could use it for. The better ones are in the reader's own terms.
5. **One question that offers something small in writing**: "two or three suggestions" for
   their site, or a sample quote. Never a call, a price or a link.

Most are 60 to 110 words. One follow-up after three days is set, and none had gone yet. In
the two hot answers the person said yes to, or asked for, something in writing. The booking
link came only in its second message to one of them.

**What not to copy.** Each email is signed with a different made-up person's name.
The text shows no way to say stop. Some facts are only the company's own description
repeated, such as steel sheds offered to a shop for children's clothes. To a dairy that asked for
waterproofing, its answer talked about steel.

**What changed in ours:** parts 4 and 5, which were vaguer (`writeLetter`). We do not know
that this is what makes people answer: 4 answers in 276 is too few to prove it, and
Explee's emails were not compared with another style.

## 3c. Is there a cheaper or free supplier than Icypeas? (read 2 January 2027)

**No free way was found that gives the same.** The free parts are built in already and are asked first:
the company's own website, and what we have kept. Free registers such as the UK's give directors' names and
no address. The free monthly plans read give 25 to 50 addresses, and several accounts to get around
that would break their terms.

| Supplier | 10,000 addresses | Finds by job | May we use it in our product and keep it? |
|---|---|---|---|
| **Icypeas** | **$89**; 4,000 for $39; credits do not run out | Yes | **Yes**: "use, reproduce, distribute, sublicense, and resell" ([terms](https://www.icypeas.com/legal/terms-of-service), 7), with the duties of section 8 |
| [Enrow](https://enrow.io/terms) | $87 | No | **No**: for a client's own prospecting only (4.5, 8.3) |
| [Anymail Finder](https://anymailfinder.com/legal/terms-of-service) | $199 | By kind of job, 2 credits | Yes, inside a product (6.2) |
| [LeadMagic](https://leadmagic.io/pricing) | about $125 to $200 | Yes | Only by a special agreement |
| [Findymail](https://www.findymail.com/pricing/) | about $166 | Not shown | Its credit plans are meant for it |
| [Hunter](https://hunter.io/pricing) | $149 | Partly | Not read |
| [Tomba](https://tomba.io/pricing) | $89 to $196 | Partly | Not read |
| [Apollo](https://www.apollo.io/pricing) | Not read | Not shown | **No**, on standard terms |

**Its weak side is finding, not price.** In one [test of 10,000 contacts](https://www.piloterr.com/blog/email-finder-benchmark-2026)
it found a working address for 31%, Anymail Finder for 81% and Enrow for 85%. Piloterr sells
an email finder too, and Icypeas' own test says 79%. In our first run it found 9 of 10, which is too
few to judge. A search that finds nothing is free.

**Advice:** Icypeas first. If a real campaign leaves many companies without a named
person's address, add Anymail Finder **only for those**: it may be used in a product, and a miss costs nothing there either.

## 3d. The free way to mature a lead, and where free stops (read 2 January 2027)

Maturing a lead is three steps. Two can be free; one is the thing vendors sell.

1. **The person's name and job — can be free.**
   - The company's own website (built, `readPeoplePages`). In the real test it named
     somebody at only about 5 of 18 companies, so it covers a minority.
   - **Companies House** gives directors' names free (`activeOfficers`, Open Government
     Licence). It is wired into company search but **not yet into the person finder** —
     an easy free names source for UK companies, before Icypeas.
   - Other free registers (roadmap) give company and sometimes owner names, no email.
   - **Where nobody is published, there is no free, legal name source.** That gap — a named
     decider at a company that lists none — is exactly what Icypeas (and LinkedIn behind the
     finders) fills. No free source replaces it, and we do not scrape LinkedIn (§3a).

2. **Spelling the address — can be free.** Once any real address at a domain is seen (harvested
   from the site, from a reply, or from one past paid lookup kept in `crm_people_known`), the
   domain's pattern is known (`patternOf`/`spell`) and every other name there is spelled for
   nothing. Today the pattern stage only uses addresses seen in the same run; it could use the
   saved ones too.

3. **Proving the mailbox is real — this is the paid part, and why.** The free checks already run
   with no vendor (`basicVerdict`): syntax, a mail server on the domain (DNS/MX over DoH),
   not a throwaway, not a role address like info@, not free webmail. What they do **not** prove
   is that the one inbox exists. That check needs an SMTP probe on port 25, and **our Worker
   cannot make one** — the runtime blocks outbound port 25 (`smtp.ts`). So mailbox proof is the
   one thing we cannot do ourselves, and it is precisely what Icypeas and Hunter charge for.

> **Not taken (owner's decision, 2 January 2027).** The owner ruled out sending to any address we
> cannot prove is live, so the verify-by-send idea below was built and then removed. It is kept
> here only as the reasoning; see "Decided 2 January 2027 — no guessing" at the end of §3d.

**One idea, let our own sending be the verifier — ruled out.** We already parse bounces, suppress
dead addresses and stop the sequence (`bounces.ts`). So a free-guessed address that passes the
basic check can be **sent to**, and a hard bounce removes it — the mailbox test moves to send
time and costs no credit. That turns the fully-free path into: free name (site / Companies
House) + free pattern (any seen address) + free basic check + verify-by-send.

**Its price is sending reputation, and we pay it on our own domains.** Explee sends from
pre-warmed throwaway mailboxes, so its bounces hurt nobody; we send from the owner's own
domains, where bounces are dear (the whole of §8 is about this). So verify-by-send must be
**conservative**: only a high-confidence guess (pattern known from a real same-domain address),
a small share of a day's sends, and per-domain bounce watched — or it blocklists our domains,
the worst outcome there is. On a **catch-all** domain a paid verify says "accept-all" anyway,
so there a free guess is already as good as it gets.

**Honest bottom line.** Free-first cuts the bill a lot — most for SMBs that name their owner, for
UK companies (Companies House), and for catch-all domains — but it **cannot reach zero at
Icypeas' coverage**. In the real test the website alone matured about 5 of 18; Icypeas reached 9.
The missing piece is named people at companies that publish none, and that has no free source.
Recommended order: site → saved pattern (verified) → Icypeas for what is still missing.

### Decided 2 January 2027 — no guessing (owner's instruction)

The owner does not want any address used that we cannot prove is a live mailbox: "real maturing …
live and working … will reply and not bounce." So **verify-by-send was removed** — an address is
never sent to on a guess, even a careful, labelled one. What stays produces only **proven** addresses:

- **Published** — on the company's own website or elsewhere on the web (`how: 'site'` / `'web'`). Free.
- **Supplier-verified** — Icypeas returns addresses at a confidence level we accept
  (ultra_sure / very_sure / probable). Paid per address found; a miss is free.
- **Pattern, then mailbox-verified** (`how: 'pattern'`, `worker/src/lib/people.ts` stage 5). The
  address is spelled the way this very company writes its own — the pattern learnt from a real
  address at this same domain, this run or kept from before (`crm_people_known`) — and is used
  **only when a connected verifier confirms the mailbox itself is live**. No verifier, no proof:
  the address is dropped and the company's shared address is used. Nothing is guessed.

**The honest consequence.** Proving a mailbox needs an SMTP probe our Worker cannot make (port 25
blocked, `smtp.ts`), so there is **no free way to guarantee a live address**. Free-and-proven =
published addresses only (limited coverage). Real-and-live at scale = pay Icypeas (a finder
waterfall with its own verification), and optionally connect a mailbox verifier so even pattern
and published addresses are confirmed before the first send. Bounce suppression (`bounces.ts`)
stays the backstop. No free lever changes this: the coverage Explee and Icypeas give is paid.

- **Companies House — held, on purpose.** Campaigns source people from the business index, so a
  listing carries no company number. Wiring the register in would mean matching a listing to a
  registered firm by name, and a wrong match emails a stranger as the "director" — the exact
  failure `itsOwn` guards against. It becomes safe only for campaigns sourced from the register
  itself (carrying the number); that is a separate UK-register finder path, for later.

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
7. **The place asked for is kept.** If a town has too few people, the customer is
   told the number and chooses: stay, or go wider.
8. LinkedIn without handing over a password.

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
   *Built 31 December 2026.* The dashboard shows real figures.
2. **The onboarding** (section 5a, screens 1 to 6 and the saved progress). Nothing
   is sent. Screens 7 to 10 come with steps 3 and 4, when what they set up exists.
   *Built 31 December 2026* (`docs/claude/app-ui.md`, *Setting up a business*). Where
   it differs from 5a, because of what the business index does and does not hold:
   - **Company size** is a preference (any, small, larger) the AI judges from each
     website and listing. The index has no head counts, so none are shown.
   - **"Never write to"** starts with real businesses of the same trade nearby. They
     are offered as such, never as known competitors.
   - **No website** means a name, a town and a sentence: the index cannot be
     searched by name, so no listing is looked up.
   - Counts are of businesses with a published email address, rounded ("about 180").
3. **Campaigns.** Dashboard table, new campaign (auto-create and CSV), campaign page
   with chat and Undo, targeting, lead list with a reserve, progress, approvals. The
   search agent works in the five moves under "Behind the scenes".
   A campaign is one record on top of today's prospects and sequences, not a
   second copy of them.
   *Built 1 January 2027* (`docs/claude/app-ui.md`, *Campaigns*). What it does not do,
   and where it differs:
   - **Nothing is sent.** An approved person waits for step 4, and the screens say so.
   - **No job titles.** The index lists businesses, not the people in them. Names
     come only from a customer's own CSV.
   - It stops at 50 people and asks. "Find 50 more" reads on; a campaign holds 1,000.
   - Undo and "do the same in my other campaigns" are about who is looked for. The
     offer stays each campaign's own.
   - One business is in one campaign at most. The first to find it keeps it.
   - A trade the directory has no name for finds few or none (flour mills in Punjab:
     none of the first 136 businesses read, 1 January 2027). It says so.
   - AI Autopilot's campaigns are listed beneath, and still worked there.
4. **Sending.** Built 1 January 2027, on testing; **no email can go out until the owner
   connects an outgoing mail server** (below). The owner decided that day: only our
   own domains on Cloudflare, their mailboxes, and our own warm-up. No rented
   mailboxes, and none of the customer's. How it works is in
   `docs/claude/app-ui.md` (*Sending*).
   - **Cloudflare receives for the domains and holds their records, but does not send
     these emails.** Its Email Service is "transactional email only"
     (developers.cloudflare.com/email-service/reference/faq, read 1 January 2027),
     and it can suspend the account Protected Central runs on. So what goes out needs
     one SMTP login from a service whose terms allow it (section 8).
   - A new mailbox writes only to our own for 14 days, then to 5 people a day, rising
     to 25 in three weeks. A day's emails are therefore 25 times the grown mailboxes:
     4 mailboxes are 100 a day for all customers together, in five weeks.
   - Not built: addresses guessed from names, comparing the two styles of first email
     (each is marked a or b already), a country's public holidays (only 25 December and
     1 January are known, and the screen says so), and a login for each mailbox (one
     login carries them all; some services hand out one each).
5. **Replies.** Built 1 January 2027, on testing (`/replies`, `docs/claude/app-ui.md`,
   *The Inbox*). Everybody who writes back is sorted and gets a drafted answer; the
   customer presses Send. Answers that go by themselves are off until switched on.
   - Unlike Explee, a price, a period or a link that stands in no fact is pointed out,
     and such an answer never goes by itself.
   - Not built: phone calls and LinkedIn in the same conversation (phone calls are
     still in AI Autopilot, LinkedIn is step 8), and a real meeting made from the
     Inbox. It offers the booking page or link.
6. **Automatic management.** Built 1 January 2027, on testing (`/campaigns`,
   `docs/claude/app-ui.md`, *Automatic management*). Off until the customer switches it
   on. It shares the day's emails among the campaigns by what they bring, pauses one
   after 200 people when nobody was interested, and uses the better of the two ways to
   open an email more often.
   - Unlike Explee, it never approves, never raises a limit and never starts anything:
     those are suggestions with a button. There is one limit a day for all campaigns
     together, and one press pauses them all.
   - Not built: a limit in money (pay as you go has its daily budget already), and
     comparing more than the two ways to open.
7. **Billing and launch.** Credit on live, public home page and pricing, lawyer's
   answers in, one real campaign for one of the owner's businesses from start to
   finish. Then promote.
   - **The home page and the prices:** built 1 January 2027, on testing
     (`docs/claude/site.md`, *The client finder's own pages*). A website pasted there
     is kept through sign-up and its set-up starts by itself.
   - **The free $30 without a mailbox:** the same day, on testing. It asked for a
     connected mailbox, which client finder customers do not need. A confirmed sign-in
     address and the website of a business they set up now do as well, once for each
     business. The owner decided to keep it so on 1 January 2027 (section 8, item 5).
   - **What search engines read, the guides' look and the help assistant** were written
     for the new product on 2 January 2027, and go live with the release
     (`FINDER_RELEASED`, `docs/INCUBATOR.md`). Checking the words found two that were not true:
     the home page said we tell a customer when a country asks for permission first, and
     that every email says how to stop it. No screen warns about a country, and answers
     carry no stop line. Both are corrected; the warning waits for the lawyer's list.
   - Left, and each needs the owner: credit on live (the list in `docs/PRICING.md`), the
     lawyer, one real campaign, and the word to promote. What must change with the
     release is in `docs/INCUBATOR.md`, `client-finder`.
8. **Later.** Assisted LinkedIn (see "LinkedIn" in section 1), more integrations,
   connecting Claude and ChatGPT.
9. **The person who decides** (asked for and built on 2 January 2027, before step 8).
   Every business that fits is looked into before it is shown:
   - Which jobs to write to is worked out from the offer, shown under "Who should get it
     there", and the customer's to change, there or in the chat.
   - In this order: the company's own website (up to five pages; a name counts only when it
     stands there beside that job); Icypeas, when the owner's key is saved on Platform
     services; Hunter, when it is the connected verifier; and the way that very company
     writes its addresses, only when a mailbox check says the address exists.
   - Nobody found: the shared address, and the list says so. Or "Only people with their
     own work address", and the business is left out.
   - Each person shows their job, whose address it is, where it is from, and the profile
     link when the supplier has one. The Inbox shows the same beside an answer.
   - Somebody who opted out, or is a contact already, is not written to through their
     company's shared address instead.
   - **Icypeas' conditions, built in:** the first email says by name that the contact
     details came from it, and how to object. **Not built:** the clause our own terms need
     (`docs/LAWYER-QUESTIONS.md`, 11). If Icypeas sends us somebody's objection, it must be
     taken over within 30 days, by hand today.
   - Limits for each customer account: 200 addresses a day and 1,000 a month
     (`BUDGET.people`), and an ended trial stops it. Price: $19 for 1,000, $39 for 4,000 or $89 for 10,000
     credits a month (read 2 January 2027); one credit is one address found.
   - **Tried with a real key on testing, 2 January 2027** (a free account's 50 credits do come
     with a key). Two searches for Al-Azeem, food factories in Leeds and general contractors in
     Dallas: of the 18 companies kept, 10 have a named person with a fitting job and 9 of those
     their own work address, for 10 credits. Nothing was sent, so whether the addresses deliver
     is not known. Small sample. The run also showed two faults, both corrected: "commercial
     contractors" brought printers (`matchTrade`), and the directory had another company's
     address for two builders, so for one of them we looked among that company's staff (`itsOwn`; the
     19th company, turned down).
   - Before that, without a key: the website reader was run on
     34 real company sites from our own test data (mostly US estate agents, and Pakistani
     industry): 18 opened, 5 of those name somebody with their job, and 1 prints such a person's
     own address. So websites alone are not enough: **reaching people at most companies
     needs the supplier.** Small sample, and the AI's reading of those pages was not part of it.
10. **Nobody is paid for twice, and the cost is shown** (built 2 January 2027; `lib/peopleKnown.ts`,
   migration 0136). On the first day the same person was bought twice in six minutes.
   - Every person and address Icypeas gives is kept, for all customers, and so is "nobody" and "no
     address". A campaign looks there before it asks. The store holds no customer's id.
   - Who works there is asked again after 60 days (0.02 of a credit a name), an address after
     180, "not found" after 30. One that bounced is not used for anybody again. What nobody has
     confirmed for a year is deleted. "Remove a person who asks" (Lead directory) takes them out
     here too, and stops an email to them that was already approved.
   - An address used again is not counted against a customer's allowance. The
     first email still names Icypeas as the source.
   - The People finder card shows, for the month: addresses paid for, the cost, what was used
     again free, the cost of each person reached and of each first email sent, and the same by
     customer. The owner types what they pay for 1,000 credits; until then it is the
     list price of the smallest plan, $19. Names looked up and addresses used again are counted from this version on.
   - **The real bill of the first run:** 10.72 credits for 10 addresses and 36 names. So one
     address costs about 2 cents on the $19 plan and about 1 cent on the $39 or $89 plan, out of
     the 4 cents a customer pays. AI (about 0.4 cents, our estimate), mailboxes and card fees come on top.
   - **Tried with the real key on testing, 2 January 2027:** two companies looked up twice. The
     first time one address was bought, the second time the same person came back and nothing was.

Tests for each step: tenant isolation (`test:security`), money (`test:credit`),
no send without approval, no send past a cap, suppression, and both screen widths.
**Passing tests do not prove inbox placement; only real sending does.**

## 8. What only the owner can decide or supply

1. **The outgoing mail server, and the domains.** Decided 1 January 2027: our own
   domains on Cloudflare, warmed up by us. Still open: the service that carries what
   goes out. Cloudflare does not. SMTP2GO's contract terms forbid unsolicited email of
   any kind, and the ordinary services are mostly the same. Maildoso's terms are made
   for writing to company addresses, on a client's own domains, at 15 a day for each
   mailbox after 14 days of warm-up, and not where the law asks for consent first
   (Germany). Not stated there, so **ask before paying**: may the domain's nameservers
   stay at Cloudflare, and is there one SMTP login for all mailboxes? Mailreef's terms
   ask for the recipient's permission. Two or more new domains are needed, never
   protectedcentral.com; 1,000 emails a day is 40 grown mailboxes, which is 8 domains.
2. **A paid AI key.** The free Google allowance cannot write thousands of emails a day.
3. **Automatic sending.** Recommended: the customer approves each campaign's first
   list; automatic approval and replies are off until they switch them on. This
   keeps "Nothing is sent, promised or charged without the owner's yes".
4. **People data.** Built (step 9), and working from companies' own websites. To reach
   people at companies that name nobody: an Icypeas account, and its key pasted on Platform
   services. Try the small plan first. The
   Leads.cm permission question in the owner checklist is still open.
5. **The $30 free credit.** Creem cannot check a card without a purchase, and
   Explee asks for one. An account that never pays could cost us about $11 to $17.
   Since step 7 a website is enough to claim it (with a confirmed sign-in address), and
   a website is easier to invent than a mailbox. Nothing checks that it is theirs.
   **Decided 1 January 2027: kept, knowing that.** Still open: whether to ask for a card.
6. **Lawyer.** The questions are ready to send: `docs/LAWYER-QUESTIONS.md`. Cold-email rules by country, data-broker registration, terms. Also: an
   answer to somebody who wrote back carries the business's name and address but no
   "Reply stop" line (first emails, follow-ups and nudges do); whether an answer
   written and sent by AI must say so; and how long we may keep what people wrote
   and the files they sent (today: until the business workspace is deleted).

## Not checked

- Explee's sign-up for a brand-new customer (making the account, saving a card):
  the new project was made inside an account that already pays.
- "I don't have a website", and what happens after approval.
- LinkedIn in use: no account was connected, and it was left switched off.
- The rest of the own-domains order (only the first of 5 screens was opened).
- Google's and Microsoft's current rules for cold email, and any real email sent by
  step 4: it was tested against a stand-in mail server only, so nothing is known yet
  about reaching an inbox.
- The Inbox of step 5 with a real person's answer, and how well the AI sorts and
  drafts: the tests use made-up people and a stand-in for the AI.
- Automatic management of step 6 on real results: the 200 people, the 10% of dead
  addresses and the five days are our own judgement, tested with made-up results.
- "11× higher reply rate" on LinkedIn is Explee's own claim, with no source.
- What Explee pays for its people data, and from whom: not published.
- Its prompts and exact models are not published; its suppliers are.

## Sources

[Explee](https://explee.com/), [API guide](https://api.explee.com/public/api/llms.txt),
[suppliers](https://explee.com/legal/subprocessors), [terms](https://explee.com/terms-of-use), [costs](https://explee.com/agents/cost),
[data](https://explee.com/agents/data), [Theo Reviews](https://theoreviews.com/reviews/autogtm-explee/),
[Kompanion](https://kompanion.online/en/explee-review/) and
[Trustpilot](https://www.trustpilot.com/review/explee.com) (both from search summaries, not opened),
[Teamscope](https://teamscope.io/blog/explee-review-alternatives) (a competitor),
[Unipile limits](https://developer.unipile.com/docs/provider-limits-and-restrictions),
[LinkedIn on automation](https://www.linkedin.com/help/linkedin/answer/a1341387),
[The Agent Times](https://theagenttimes.com/articles/explee-ships-autogtm-an-open-source-agent-stack-for-autonomo-6377335c),
mailbox prices from search summaries ([Zapmail](https://www.saleshandy.com/blog/zapmail-pricing/),
[InboxKit](https://prospeo.io/s/inboxkit-pricing-reviews-pros-and-cons)).
