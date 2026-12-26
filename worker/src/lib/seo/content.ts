/**
 * The words of the public site's written pages, as data.
 *
 * Why they are served by the Worker as finished HTML rather than drawn by the
 * React app like the rest of the site: a search engine's first pass, Bing, and
 * every AI assistant that reads the web look at the HTML that arrives, and the
 * app's HTML says "Loading…". An article is words and one picture; it needs no
 * script, opens at once on a slow phone, and cannot be blank.
 *
 * Rules for these pages (the site's own, applied here):
 *  - only what the live app does. Nothing in docs/INCUBATOR.md is mentioned as
 *    ours; where a page would invite the question ("do you answer the phone?")
 *    it says no;
 *  - no customers, results, ratings or figures of ours: there are none to cite;
 *  - a fact about somebody else (a law, a rival's price) names its source and
 *    the day it was checked, and links to it;
 *  - our prices and allowances are read from allowances.ts, never typed.
 */
import { PLAN_DEFS, TRIAL_LIMITS, type PlanKey } from '../allowances';

export type Block =
  | { h: string }
  | { p: string }
  | { ul: string[] }
  | { ol: string[] }
  | { table: string[][]; note?: string }
  /** Words to copy: a message, an email, a query. */
  | { copy: string; title: string }
  | { note: string }
  | { clip: string; alt: string; cap: string };

export interface SeoPage {
  path: string;
  kind: 'feature' | 'compare' | 'guide';
  /** The search result's title, 60 characters or so. */
  title: string;
  description: string;
  h1: string;
  /** One line for the hub pages and "Read next". */
  card: string;
  intro: string[];
  blocks: Block[];
  faq?: { q: string; a: string }[];
  sources?: { label: string; url: string }[];
  next: string[];
  published: string;
  updated: string;
}

const plan = (id: PlanKey) => PLAN_DEFS.find(p => p.id === id)!;
const usd = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0 })}`;
const n = (x: number) => x.toLocaleString('en-US');
const ADV = plan('growth');
const SCALE = plan('scale');
const DAY = '2026-12-26';

const TRIAL = `The trial is 7 days with no card. It includes ${n(TRIAL_LIMITS.prospects_found)} prospects found, ${n(TRIAL_LIMITS.autopilot_projects)} business workspaces and ${n(TRIAL_LIMITS.sub_accounts)} client sub-accounts.`;

export const SEO_PAGES: SeoPage[] = [
  /* ── Features ─────────────────────────────────────────────────────────── */
  {
    path: '/features/ai-prospecting', kind: 'feature', published: DAY, updated: DAY,
    title: 'AI Prospecting: Find Businesses and Their Contact Emails',
    description: 'Type "dentists in Leeds". It finds the businesses in open directories and on their own websites, and checks each email address before you send.',
    h1: 'AI prospecting that shows where every address came from',
    card: 'Type who you sell to in one sentence and get businesses with the contact email each one lists.',
    intro: [
      'Tell Protected Central who you want to reach in one sentence, for example "commercial cleaners in Denver". It searches open business directories first, then reads the websites of the businesses that have no address listed there.',
      'It does not guess addresses from a name and a pattern, and it does not scrape LinkedIn.',
    ],
    blocks: [
      { clip: 'clip-prospecting', alt: 'AI Prospecting in Protected Central: dentists in Richmond, Virginia searched, with the results filtered to addresses that accept mail', cap: 'The real app, in a sample workspace with example data.' },
      { h: 'How a search works' },
      { ol: [
        '**You type a trade and a place.** Add "with a website", "with email" or "with phone" to narrow it.',
        '**It searches business listings** and shows each step as it runs, with what that step found.',
        '**It reads the website** of a business that has no email in the directory, following the site\'s own contact and about pages.',
        '**It checks every address**: the format, the domain, and whether the domain has a mail server. Addresses that would bounce are marked.',
        '**You choose who to keep.** Save them to a list, add them to a campaign, or hand them to a workflow.',
      ] },
      { h: 'What "checked" means here' },
      { p: 'A format, domain and mail server check tells you that mail can reach the company. It cannot prove that one particular mailbox exists, and a directory entry can be out of date. So the app says "Contact checked" for that check, and never "verified". Most address lists blur the two, and you find out when your mail bounces.' },
      { h: 'Run the same search every day' },
      { p: 'Connect a search to a business workspace and it runs daily. New businesses are added, and anybody already in your contacts or on your do-not-email list is skipped. New prospects wait in small batches for your approval before anything is sent to them.' },
      { h: 'What it will not do' },
      { ul: [
        'It will not collect data from LinkedIn.',
        'It will not invent an address when none is listed or published. You can still see the phone number or website that was found.',
        'It will not email a new prospect until you approve the batch.',
      ] },
      { h: 'How many prospects are included' },
      { table: [['Plan', 'Price a month', 'Prospects found a month'], [ADV.name, usd(ADV.monthlyCents), n(ADV.limits.prospects_found)], [SCALE.name, usd(SCALE.monthlyCents), n(SCALE.limits.prospects_found)]], note: TRIAL },
    ],
    faq: [
      { q: 'Where do the businesses come from?', a: 'From open business directories first, and then from the company\'s own website when the directory has no email for it. When our business contacts database has people who match, it is searched first and those contacts are labelled as coming from it.' },
      { q: 'Can I export what I find?', a: 'Yes. Results can be exported as a CSV file with the name, category, address, phone, website and email that were found.' },
      { q: 'Am I allowed to email these businesses?', a: 'That depends on the country of the person you write to. The United States allows it if you follow the CAN-SPAM rules. The United Kingdom treats limited companies and sole traders differently: read [the UK cold email rules](/guides/cold-email-rules-uk).' },
    ],
    next: ['/features/email-campaigns', '/guides/find-businesses-without-a-website', '/guides/cold-email-rules-uk'],
  },
  {
    path: '/features/ai-autopilot', kind: 'feature', published: DAY, updated: DAY,
    title: 'AI Marketing Automation You Approve Before It Sends',
    description: 'Describe the outcome in a sentence. AI Autopilot drafts the workflows, emails and posts, shows you every step, and waits for your yes before it sends.',
    h1: 'AI marketing automation that asks before it sends',
    card: 'Describe what you want. The AI drafts the workflows and waits for your yes before it contacts anybody.',
    intro: [
      'Most automation tools give you an empty canvas. AI Autopilot starts from a sentence, such as "follow up every quote that goes quiet", and drafts the whole workflow for you to read.',
      'Nothing that emails or texts a customer goes out until you approve it, unless you decide otherwise for that business workspace.',
    ],
    blocks: [
      { clip: 'clip-autopilot', alt: 'AI Autopilot in Protected Central: a workflow drawn with every fork labelled Yes or No, and a new workflow written from one sentence', cap: 'The real app, in a sample workspace with example data.' },
      { h: 'From a sentence to a running workflow' },
      { ol: [
        '**Say what you want.** Type it, record a voice message, or give it your website to read.',
        '**Answer a few questions.** It asks only what it could not work out.',
        '**Read the blueprint.** You see every workflow, email and schedule it would build, and you can change any of it in a sentence.',
        '**Approve it.** It builds the workflows, and each one is drawn the way it runs, with every fork labelled Yes or No.',
        '**It keeps running.** The work happens on the server every five minutes, so your browser can be closed.',
      ] },
      { h: 'What it can be allowed to do' },
      { p: 'Each business workspace has a setting for every kind of action: off, ask first, or on its own. "Ask first" is the default for anything that sends. You can let it draft social posts by itself and still approve every email.' },
      { h: 'Workflows people start with' },
      { ul: [
        '**Quote follow-up:** a nudge when a quote goes quiet, stopping when the customer answers. See [the messages to send](/guides/quote-follow-up-emails).',
        '**Missed appointments:** a friendly message and a new time. See [examples](/guides/missed-appointment-messages).',
        '**New enquiry:** a quick reply and a task for you to call.',
        '**Old customers:** a short sequence that ends when they answer.',
        '**Content:** social posts and articles drafted on the days you choose.',
      ] },
      { h: 'What it does not do' },
      { p: 'It does not promise results, and it does not hide what it did. Every action is listed with what happened, including the ones that failed and why. If your mailbox is not connected yet, it says so and waits.' },
    ],
    faq: [
      { q: 'Do I need my own AI account or key?', a: `No. AI is included: ${n(ADV.limits.ai_requests)} AI credits a month on ${ADV.name} and ${n(SCALE.limits.ai_requests)} on ${SCALE.name}.` },
      { q: 'Can I edit what it built?', a: 'Yes. Open any step and change it by hand, or describe the change and it redrafts that part. A redrafted workflow arrives switched off so you can read it first.' },
      { q: 'What do I have to connect?', a: 'Only what your plan uses. Emails go out from your own mailbox (Gmail, Microsoft 365, Brevo or any SMTP account). Text messages need a Twilio number of your own.' },
    ],
    next: ['/guides/check-before-ai-sends-email', '/features/email-campaigns', '/guides/quote-follow-up-emails'],
  },
  {
    path: '/features/email-campaigns', kind: 'feature', published: DAY, updated: DAY,
    title: 'Email Sequences From Your Own Mailbox That Stop on Reply',
    description: 'Send campaigns and follow-up sequences from your own Gmail, Microsoft 365 or SMTP mailbox. Each one stops for a contact as soon as they reply or unsubscribe.',
    h1: 'Email sequences from your own mailbox that stop when someone replies',
    card: 'Campaigns and follow-ups sent from your own Gmail, Microsoft 365 or SMTP account.',
    intro: [
      'Your customers already know your email address. Protected Central sends from it, so replies come back to you and your sending reputation stays yours.',
    ],
    blocks: [
      { clip: 'clip-campaigns', alt: 'Email campaigns in Protected Central: a sequence\'s second step set to go only if there is no reply', cap: 'The real app, in a sample workspace with example data.' },
      { h: 'What you can send' },
      { ul: [
        '**One-off campaigns** to a list, now or at a time you choose.',
        '**Sequences** with a delay between steps, where each step can go only if there was no reply.',
        '**A/B steps** to compare two versions of a message.',
        '**One-to-one emails** from the contact\'s own page.',
      ] },
      { h: 'It stops at the right moment' },
      { p: 'When a contact replies, their sequence ends. When they unsubscribe, they go on a do-not-email list that every later campaign checks before it sends. You do not have to remember either.' },
      { h: 'Before your first send' },
      { ol: [
        '**Connect your mailbox.** Gmail, Microsoft 365, Brevo or any SMTP account. Sending is tested before you rely on it.',
        '**Check your domain.** The app looks up your SPF, DKIM and DMARC records and shows you what to publish if one is missing.',
        '**Start small.** Google advises starting with a low volume to people who want your mail and increasing it slowly.',
      ] },
      { p: 'Google also asks every sender to Gmail addresses to use SPF or DKIM and to keep the spam rate below 0.3%. Those who send 5,000 or more messages a day need SPF, DKIM and DMARC, and one-click unsubscribe.' },
      { h: 'Reports without flattery' },
      { p: 'Opens, clicks, replies and bounces are counted from real sends. If a campaign has gone to only a handful of people, the report shows the count and does not turn it into a percentage.' },
    ],
    faq: [
      { q: 'Is there a limit on emails?', a: 'We do not charge for each email sent through your own mailbox. Your mailbox provider has its own daily limits, and those still apply.' },
      { q: 'Can several mailboxes be used?', a: 'Yes. You can connect more than one, and replies to all of them arrive in one inbox.' },
    ],
    sources: [{ label: 'Google: Email sender guidelines', url: 'https://support.google.com/mail/answer/81126' }],
    next: ['/features/ai-prospecting', '/guides/cold-email-rules-uk', '/guides/quote-follow-up-emails'],
  },
  {
    path: '/features/booking-pages', kind: 'feature', published: DAY, updated: DAY,
    title: 'Booking Page With Reminders and Your Own CRM Behind It',
    description: 'A booking page in each visitor\'s own time zone, with confirmation and reminder emails, Google Calendar busy times respected, and every booking filed in your CRM.',
    h1: 'A booking page connected to your CRM',
    card: 'Visitors book in their own time zone, get a reminder, and land in your CRM.',
    intro: [
      'Share one link. People pick a time in their own time zone, get a confirmation and a reminder, and appear in your contacts with the booking on your calendar.',
    ],
    blocks: [
      { clip: 'clip-booking', alt: 'Booking pages in Protected Central: the page edited beside the live version, with the visitor\'s time zone set to New York', cap: 'The real app, in a sample workspace with example data.' },
      { h: 'What the visitor sees' },
      { ul: [
        'Your hours, converted to their time zone, including when the clocks change.',
        'Only the times that are free, with your notice period and breaks respected.',
        'Your name, photo, colours and what the meeting is about.',
        'A confirmation email with a link to reschedule or cancel.',
      ] },
      { h: 'What you get' },
      { ul: [
        '**A reminder before the meeting,** one hour ahead unless you change it.',
        '**Google Calendar connected.** Busy times close the matching slots, and a Google Meet link can be added.',
        '**A contact for every booking,** with the history of what they booked.',
        '**A follow-up for people who miss it.** See [what to write](/guides/missed-appointment-messages).',
      ] },
      { h: 'Set up in a few minutes' },
      { p: 'Give it your website address and it fills in the page from what your site says: your name, your logo and what you do. You correct what it got wrong and choose a colour theme.' },
    ],
    faq: [
      { q: 'Can clients of my agency each have a booking page?', a: 'Yes. Each client sub-account has its own contacts, calendar and booking page, under your brand.' },
      { q: 'Does it take payment at booking?', a: 'No, not today.' },
    ],
    next: ['/guides/missed-appointment-messages', '/features/ai-autopilot', '/features/white-label-crm'],
  },
  {
    path: '/features/white-label-crm', kind: 'feature', published: DAY, updated: DAY,
    title: 'White-Label CRM for Small Agencies: Resell at Your Price',
    description: `Give each client a CRM under your name, logo and sign-in address. Set your own price and get paid into your own Stripe. From ${usd(ADV.monthlyCents)} a month.`,
    h1: 'A white-label CRM small agencies can resell',
    card: 'A CRM under your name for each client, at the price you set, paid into your own account.',
    intro: [
      `Run each client in a workspace of their own, under your brand, and charge what you like. White label is part of every plan, starting at ${usd(ADV.monthlyCents)} a month.`,
    ],
    blocks: [
      { clip: 'clip-agency', alt: 'Agency and white label in Protected Central: a client workspace created with its own price and the agency\'s product name', cap: 'The real app, in a sample workspace with example data.' },
      { h: 'What your client sees' },
      { ul: [
        'Your product name, logo and colours, on the app and on the sign-in page.',
        'A sign-in address that is yours, such as yourname.protectedcentral.com.',
        'Their own contacts, pipelines, campaigns and calendar, and nobody else\'s.',
        'A progress report they can open from a link without signing in. It never shows your prices, costs or contacts.',
      ] },
      { h: 'How you get paid' },
      { p: 'Connect your own Stripe or Creem account and set a monthly price for each client. They pay you directly. The money does not pass through us, and we do not take a share.' },
      { h: 'What it costs' },
      { table: [
        ['', ADV.name, SCALE.name],
        ['Price a month', usd(ADV.monthlyCents), usd(SCALE.monthlyCents)],
        ['Client sub-accounts', n(ADV.limits.sub_accounts), n(SCALE.limits.sub_accounts)],
        ['Branded sign-in addresses', n(ADV.limits.login_addresses), n(SCALE.limits.login_addresses)],
        ['AI business workspaces', n(ADV.limits.autopilot_projects), n(SCALE.limits.autopilot_projects)],
        ['AI credits a month', n(ADV.limits.ai_requests), n(SCALE.limits.ai_requests)],
      ], note: 'Allowances are shared between you and your clients. The [pricing page](/pricing) has the full comparison.' },
      { h: 'A simple way to work out your price' },
      { p: `Divide the plan by the number of clients to see what the software costs you for each one. With ${n(ADV.limits.sub_accounts)} clients on ${ADV.name}, that is ${usd(Math.round(ADV.monthlyCents / ADV.limits.sub_accounts))} a client. Then price the work you do on top: setting it up, writing the campaigns and reporting on them. Clients pay for the result more readily than for access to software.` },
      { h: 'Is this a good fit?' },
      { p: 'It suits agencies, web designers and consultants with a small number of clients who want email, follow-up, booking and content under one name. If you need AI phone answering, review management or a mobile app with your brand on it, it does not offer those today. Our [GoHighLevel comparison](/compare/gohighlevel-alternative) says where that product is stronger.' },
    ],
    faq: [
      { q: 'Is there an extra charge for white label?', a: 'No. Your name, logo and colours are included on every plan. What changes between plans is how many clients and addresses you can have.' },
      { q: 'Can one client see another client\'s data?', a: 'No. Each workspace is separate and every request is checked on the server.' },
      { q: 'What happens to my clients if I leave?', a: 'Your records stay yours and can be exported from Settings.' },
    ],
    next: ['/compare/gohighlevel-alternative', '/features/ai-autopilot', '/features/ai-prospecting'],
  },

  /* ── Comparison ───────────────────────────────────────────────────────── */
  {
    path: '/compare/gohighlevel-alternative', kind: 'compare', published: DAY, updated: DAY,
    title: 'GoHighLevel Alternative for Small Agencies: Fair Comparison',
    description: 'Protected Central and GoHighLevel side by side: price, reselling, prospecting, AI and what each one lacks. Written by us, with GoHighLevel\'s own published prices.',
    h1: 'Protected Central as a GoHighLevel alternative',
    card: 'An honest side-by-side, including where GoHighLevel is the better choice.',
    intro: [
      'We make Protected Central, so read this knowing that. We have tried to be fair: the GoHighLevel facts come from its own pages, and there is a section on when you should choose it.',
      'The short version: GoHighLevel does more, especially by phone and text. Protected Central is smaller and simpler, and lets you resell from its lowest plan.',
    ],
    blocks: [
      { table: [
        ['', 'Protected Central', 'GoHighLevel'],
        ['Lowest plan', `${usd(ADV.monthlyCents)} a month`, '$97 a month'],
        ['Client accounts on it', n(ADV.limits.sub_accounts), '3'],
        ['Middle plan', `${usd(SCALE.monthlyCents)} a month, ${n(SCALE.limits.sub_accounts)} client accounts`, '$297 a month, unlimited client accounts'],
        ['Reselling at your own price', 'Every plan, through your own Stripe or Creem', 'SaaS mode, on the $497 a month plan'],
        ['AI', 'Included, with a monthly allowance', 'AI Employee plans, $50 or $97 a month for each client account, or pay as you go. A $20 plan is offered with the $497 plan'],
        ['Email sending', 'Your own mailbox, with no charge from us for each email', 'Usage fees apply to email, texts and calls'],
        ['Finding new prospects', 'Included: businesses and their contact emails, with a daily search', 'A Prospecting tool with marketing audit reports. A free tier for agencies, and Premium at $29 a month'],
        ['AI phone answering', 'No', 'Yes'],
        ['Review management', 'No', 'Yes'],
        ['Mobile app under your brand', 'No', 'Yes, as an add-on'],
        ['Free trial', '7 days, no card', '14 days'],
      ], note: 'GoHighLevel facts are from its own pricing and help pages, as read on December 25 and 26, 2026. Prices change, so check before you buy.' },
      { h: 'Choose GoHighLevel if' },
      { ul: [
        'Phone calls and texts are central to what you sell. Its phone, SMS and voice AI are far ahead of ours.',
        'You have more clients than our plans allow and want no limit on accounts.',
        'You win clients by showing them an audit. Its marketing audit reports are made for that, and we have nothing like them.',
        'You want a large community, ready-made snapshots and freelancers who already know the tool.',
        'You need a mobile app with your own brand on it.',
      ] },
      { h: 'Choose Protected Central if' },
      { ul: [
        'You want new prospects found every day and written to from the same place, on the lowest plan.',
        'You want to resell to a few clients without paying for the top plan first.',
        'You want every email to go out from the client\'s own mailbox.',
        'You want AI that shows you what it will do and waits for your approval.',
      ] },
      { h: 'What it costs with five clients' },
      { p: `On Protected Central, five client accounts fit on ${ADV.name} at ${usd(ADV.monthlyCents)} a month, with reselling and an AI allowance included. On GoHighLevel, five client accounts need the $297 plan, and charging clients your own price for the software needs the $497 plan. Usage fees and AI are added to that.` },
      { p: 'The comparison turns around as you grow. With dozens of active clients, unlimited accounts at GoHighLevel can cost less for each client.' },
      { h: 'How to move without breaking anything' },
      { ol: [
        'Export your contacts as a CSV file and import them. Keep your do-not-email list and import that too.',
        'Rebuild one client first, not all of them. Pick one with a simple pipeline.',
        'Connect that client\'s mailbox and check SPF, DKIM and DMARC before you send anything.',
        'Run both tools side by side for two weeks, with only one of them sending.',
        'Move the rest once the first client is happy.',
      ] },
      { p: 'There is no automatic import of GoHighLevel workflows. You describe each one in a sentence and approve the draft.' },
    ],
    faq: [
      { q: 'Is Protected Central connected to GoHighLevel?', a: 'No. They are separate companies. GoHighLevel and HighLevel are trademarks of their owner.' },
      { q: 'Does Protected Central send texts?', a: 'Yes, through your own Twilio number, with consent and STOP handled. It does not answer phone calls.' },
    ],
    sources: [
      { label: 'GoHighLevel: pricing', url: 'https://www.gohighlevel.com/pricing' },
      { label: 'GoHighLevel help: AI product pricing', url: 'https://help.gohighlevel.com/support/solutions/articles/155000006652-ai-product-pricing-update' },
      { label: 'GoHighLevel help: free and premium prospecting', url: 'https://help.gohighlevel.com/support/solutions/articles/155000005458-free-vs-premium-prospecting-in-highlevel' },
    ],
    next: ['/features/white-label-crm', '/features/ai-prospecting', '/features/ai-autopilot'],
  },

  /* ── Guides ───────────────────────────────────────────────────────────── */
  {
    path: '/guides/find-businesses-without-a-website', kind: 'guide', published: DAY, updated: DAY,
    title: 'How to Find Local Businesses Without a Website (Free Ways)',
    description: 'Four ways to find local businesses without a website, a two-minute check that they really have none, and what to say when you contact them.',
    h1: 'How to find local businesses without a website',
    card: 'Four ways to build the list, a two-minute check, and a first message that is not annoying.',
    intro: [
      'If you build websites, a business without one looks like the perfect client. Some are. Others closed last year, or are full of work and do not want more. This guide covers how to find them, how to check them, and how to pick the ones worth a call.',
    ],
    blocks: [
      { h: 'First, three kinds of "no website"' },
      { ul: [
        '**None at all.** Only a map listing or a directory entry.',
        '**Only a social page.** A Facebook or Instagram page does the job of a website. These owners already care about being found.',
        '**A broken one.** The address is dead, parked or still says "coming soon". They paid for a website once, so they know what it is for.',
      ] },
      { p: 'The second and third groups are usually the better clients, and most lists leave them out.' },
      { h: 'Way 1: Google Maps, by hand' },
      { p: 'Search a trade and a town, such as "roofers in Swansea". Open each result and look for the Website button. If it is missing, or it goes to a Facebook page, write the business down. An hour gives you a short, accurate list, and you see the reviews as you go. Do this by hand: Google\'s terms do not allow its listings to be copied in bulk.' },
      { h: 'Way 2: OpenStreetMap, for free' },
      { p: 'OpenStreetMap is an open map that anybody may use. Its businesses can have a "website" tag, so you can ask for the ones that do not. Open Overpass Turbo (overpass-turbo.eu), paste this in, change the town and the trade, and press Run.' },
      { title: 'Overpass query: plumbers in Leeds with no website recorded', copy: '[out:json][timeout:60];\narea["name"="Leeds"]["boundary"="administrative"]->.town;\nnwr["craft"="plumber"][!"website"][!"contact:website"](area.town);\nout center;' },
      { p: 'For other trades, swap the second-last line: `"shop"="hairdresser"`, `"amenity"="restaurant"` or `"craft"="electrician"`. A missing tag means only that nobody recorded a website, so check each one.' },
      { h: 'Way 3: directories and trade bodies' },
      { p: 'Look at the member lists of local chambers of commerce, trade associations and market organisers. Members pay to belong, which tells you that the business is active and spends money on itself.' },
      { h: 'Way 4: a prospecting tool' },
      { p: 'A tool saves the copying. In Protected Central you type "electricians in Bristol", choose to see all results rather than only those with an email, and export the list. The CSV has a website column, so the empty cells are your list. [See how the search works](/features/ai-prospecting).' },
      { h: 'The two-minute check' },
      { ol: [
        'Search the exact business name with the town, in quotation marks.',
        'Look at the domain of their email address, if they publish one. "info@smithroofing.co.uk" often has a website behind it.',
        'Look at the date of their latest review or post. Nothing for a year usually means closed or winding down.',
        'If you find a dead address, note it. It is the best opening line you will get.',
      ] },
      { h: 'Who to contact first' },
      { p: 'Put the business at the top of the list if it has recent reviews, more than one employee or vehicle, and work that people compare before buying: roofing, kitchens, landscaping, dental, weddings. Leave the one-person business that is booked out for months. It has no problem for you to solve.' },
      { h: 'What to say' },
      { p: 'These businesses rarely publish an email address, so a call, a letter or a visit works better. Keep it about one thing you noticed.' },
      { title: 'A first message', copy: 'Hi, I was looking for a roofer in Swansea and found your reviews, which are excellent. The link on your listing goes to a page that no longer opens, so people who want a quote may be giving up.\n\nI build websites for trades locally. I can show you a one-page version for your business, with your reviews and a quote form, before you decide anything.\n\nWould Thursday or Friday suit you for ten minutes?' },
      { p: 'Before you call a UK number for sales, check it against the Telephone Preference Service and its corporate version. Before you email, read [the UK cold email rules](/guides/cold-email-rules-uk): many small trades are sole traders, and those need consent first.' },
    ],
    faq: [
      { q: 'Is it legal to contact businesses you found this way?', a: 'Usually, within the marketing rules of the country you are calling or writing to. The rules differ between calls, emails and post, and between companies and sole traders.' },
      { q: 'How many should I contact in a week?', a: 'As many as you can check and write to properly. Ten messages that mention something true about the business are worth more than two hundred that do not.' },
    ],
    sources: [
      { label: 'ICO: marketing questions for small organisations', url: 'https://ico.org.uk/for-organisations/advice-for-small-organisations/frequently-asked-questions/marketing/' },
      { label: 'Overpass Turbo', url: 'https://overpass-turbo.eu/' },
    ],
    next: ['/features/ai-prospecting', '/guides/cold-email-rules-uk', '/features/white-label-crm'],
  },
  {
    path: '/guides/newly-registered-companies-uk', kind: 'guide', published: DAY, updated: DAY,
    title: 'Newly Registered UK Companies: How to Find and Contact Them',
    description: 'Use the free Companies House advanced search to list new UK companies by date, place and type of business, clean the list, and contact them within the rules.',
    h1: 'How to find newly registered UK companies and turn them into clients',
    card: 'Use the free Companies House search to list new companies by date and trade, then contact them properly.',
    intro: [
      'A new company needs an accountant, insurance, a website, a bank account and somewhere to work, often within weeks. Companies House publishes every one of them, free. Here is how to get the list, clean it, and make contact without breaking the marketing rules.',
    ],
    blocks: [
      { h: 'Step 1: get the list from Companies House' },
      { p: 'You do not need to buy it. The Companies House service has an advanced search that anybody can use.' },
      { ol: [
        'Open the "Find and update company information" service on GOV.UK and choose **Advanced company search**.',
        'Set the **incorporation date** to the last week or month.',
        'Enter a **location**, such as a town or postcode area.',
        'Enter one or more **SIC codes** for the type of business (see the table below).',
        'Set the status to **active**, search, and download the results. A download can hold up to 5,000 companies.',
      ] },
      { p: 'If you are comfortable with code, the same search is available through the free Companies House API, with "incorporated_from" and "sic_codes" as filters.' },
      { h: 'SIC codes for common trades' },
      { table: [
        ['Type of business', 'SIC code'],
        ['Plumbing and heating', '43220'], ['Electrical installation', '43210'], ['Roofing', '43910'],
        ['Licensed restaurants', '56101'], ['Hairdressing and beauty', '96020'], ['General cleaning of buildings', '81210'],
        ['Accounting and auditing', '69201'], ['Business software development', '62012'], ['Advertising agencies', '73110'],
        ['Vehicle maintenance and repair', '45200'],
      ], note: 'Founders pick their own code when they register, and some pick a vague one. Search two or three related codes.' },
      { h: 'Step 2: clean it' },
      { p: 'The register tells you the company name, its number, its registered office, its SIC codes and its directors. It does not hold an email address, a phone number or a website. It also holds a lot of companies you should skip:' },
      { ul: [
        '**Many companies at one address.** That is an accountant\'s or a formation agent\'s office. The company is real, but a letter there may never reach the owner.',
        '**Property and holding companies.** Often set up to own one building, with nobody to sell to.',
        '**The same director on several new companies.** Contact the person once, not once for each company.',
      ] },
      { h: 'Step 3: find a way to reach them' },
      { p: 'Search the company name with its town. Many new companies put up a website or a social page within the first weeks, and the contact address is there. If nothing shows yet, set a date to look again rather than guessing an address. A letter to the registered office is the other honest option, and few of your competitors will bother.' },
      { h: 'Step 4: know the rules before you send' },
      { p: 'Under the UK\'s electronic marketing rules, you can email a limited company without its consent, as long as you say who you are and give a way to opt out. If you write to a named person, data protection law applies too, so be ready to say where you got their details and to stop when asked. Sole traders are treated as individuals and need consent, but they are not on this register. The details are in [our guide to the UK cold email rules](/guides/cold-email-rules-uk).' },
      { h: 'Step 5: write something a new founder would keep' },
      { title: 'Example: an accountant to a new company', copy: 'Subject: Two dates for [Company name]\n\nHello [Name],\n\nCongratulations on registering [Company name] this month. I run a small accountancy firm in [Town].\n\nTwo dates catch new directors out: the deadline for your first accounts, and registering for Corporation Tax once you start trading. If you reply with the date you started, I will send you both dates for your company. There is no charge for that.\n\n[Your name]\n[Firm, address, phone]\n\nI found your company on the Companies House register. If you would rather not hear from me, reply "no thanks" and I will not write again.' },
      { p: 'It works because it gives something useful before it asks for anything, and it says where the details came from.' },
      { h: 'Keep it going every week' },
      { p: 'The value is in the routine: a short list every Monday beats a huge list once. Protected Central does not filter by incorporation date, so use Companies House for that step. Then import the CSV, and let a sequence send your message and one follow-up from your own mailbox. It stops when they reply. [See how sequences work](/features/email-campaigns).' },
    ],
    faq: [
      { q: 'Is the Companies House data free to use?', a: 'Searching the register is free, with no limit on the number of searches.' },
      { q: 'Does the register show email addresses?', a: 'No. Companies give Companies House a registered email address, but it is not shown on the public register.' },
      { q: 'How soon after registration should I make contact?', a: 'Within the first few weeks for accountancy, insurance and banking. For websites and marketing, a month or two later is often better, once they have started trading.' },
    ],
    sources: [
      { label: 'Companies House: using the advanced search', url: 'https://companieshouse.blog.gov.uk/2023/04/26/using-the-companies-house-advanced-search-function/' },
      { label: 'Companies House API: advanced company search', url: 'https://developer-specs.company-information.service.gov.uk/companies-house-public-data-api/reference/search/advanced-company-search' },
      { label: 'ICO: electronic mail marketing', url: 'https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guide-to-pecr/electronic-and-telephone-marketing/electronic-mail-marketing/' },
    ],
    next: ['/guides/cold-email-rules-uk', '/features/email-campaigns', '/guides/find-businesses-without-a-website'],
  },
  {
    path: '/guides/cold-email-rules-uk', kind: 'guide', published: DAY, updated: DAY,
    title: 'Cold Email Rules in the UK: Companies vs Sole Traders',
    description: 'Who you can email without consent in the UK, who you cannot, and what every message must include. Based on the ICO\'s own guidance, with a checklist.',
    h1: 'Cold email rules in the UK: limited companies and sole traders',
    card: 'Who you can email without consent, who you cannot, and what each message must include.',
    intro: [
      'You can send a cold marketing email to a UK limited company without consent. You generally cannot send one to a sole trader. Most mistakes come from not knowing which one you are writing to.',
      'This is a plain summary of the regulator\'s guidance, not legal advice.',
    ],
    blocks: [
      { h: 'Who you can email' },
      { table: [
        ['Who it is', 'Consent needed first?'],
        ['Limited company (Ltd) or PLC', 'No'],
        ['Limited liability partnership (LLP)', 'No'],
        ['Scottish partnership', 'No'],
        ['Government body', 'No'],
        ['Sole trader', 'Yes, unless the soft opt-in applies'],
        ['Some other partnerships', 'Yes, unless the soft opt-in applies'],
        ['A private person', 'Yes, unless the soft opt-in applies'],
      ], note: 'Based on ICO guidance on the Privacy and Electronic Communications Regulations (PECR).' },
      { h: 'The soft opt-in' },
      { p: 'You may email an individual or a sole trader without fresh consent if they bought something from you, or discussed buying it, and you are writing about similar products or services. You must have given them a simple way to refuse when you first collected the address, and again in every message. It does not cover people you have never dealt with, or lists you bought.' },
      { h: 'How to tell which one you are writing to' },
      { ol: [
        'Look at the foot of their website. Limited companies have to give their registered name and number there.',
        'Search the name on the Companies House register. If it is not there, treat the business as a sole trader.',
        'Do not judge by the email address. The ICO says that an address cannot tell you whether somebody is a sole trader or a company.',
      ] },
      { h: 'Named people at a company' },
      { p: 'An address such as jane.smith@company.co.uk is personal data, even though the company is the one you are marketing to. So data protection law applies as well: have a good reason to hold it, be able to say where it came from, and stop when that person objects. An address such as info@company.co.uk usually is not personal data.' },
      { h: 'What every message must have' },
      { ul: [
        'Who you are. Do not hide or disguise it.',
        'A valid address where people can opt out.',
        'A list, on your side, of everybody who has said no, checked before each send.',
      ] },
      { h: 'If you also write to the United States' },
      { p: 'The US works the other way round. The CAN-SPAM Act does not ask for consent first, but it makes no exception for business email. You need honest sender details and subject lines, a physical postal address, and an opt-out that you act on within 10 business days. The penalty can be up to $53,088 for each email.' },
      { h: 'A checklist before you press send' },
      { ol: [
        'I know that this business is a company and not a sole trader.',
        'I can say where I found this address.',
        'My name, business and contact details are in the email.',
        'There is a clear way to say no.',
        'I have checked my do-not-email list.',
        'What I am offering makes sense for this business.',
      ] },
      { p: 'In Protected Central, unsubscribes go on a do-not-email list that every campaign checks, each prospect keeps a note of where it was found, and new prospects wait for your approval. Knowing whether somebody is a sole trader is still your job. [See how email campaigns work](/features/email-campaigns).' },
    ],
    faq: [
      { q: 'Can I email info@ addresses of UK companies?', a: 'Yes, if it belongs to a limited company or another corporate body. Say who you are and give a way to opt out.' },
      { q: 'Does GDPR ban cold email?', a: 'No. Data protection law sets conditions for using personal data. The rule about consent for marketing emails is in PECR, and it depends on who receives the email.' },
      { q: 'Can I buy a list?', a: 'You can, but the responsibility stays with you. Check it against your own do-not-email list, and find out how the addresses were collected.' },
    ],
    sources: [
      { label: 'ICO: electronic mail marketing', url: 'https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guide-to-pecr/electronic-and-telephone-marketing/electronic-mail-marketing/' },
      { label: 'ICO: marketing questions for small organisations', url: 'https://ico.org.uk/for-organisations/advice-for-small-organisations/frequently-asked-questions/marketing/' },
      { label: 'FTC: CAN-SPAM Act compliance guide', url: 'https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business' },
    ],
    next: ['/guides/newly-registered-companies-uk', '/features/email-campaigns', '/guides/check-before-ai-sends-email'],
  },
  {
    path: '/guides/introduction-email-to-property-managers', kind: 'guide', published: DAY, updated: DAY,
    title: 'Introduction Email to Property Managers: 3 Examples',
    description: 'Introduction emails to property managers for cleaning, plumbing and roofing companies, what property managers want to know first, and when to follow up.',
    h1: 'Introduction emails to property managers that get read',
    card: 'Examples for cleaners, plumbers and roofers, and what property managers want to know first.',
    intro: [
      'One property manager can send you work for years. They also hear from contractors every week. What they want to know is simple: do you cover their buildings, are you insured, and how fast do you turn up?',
    ],
    blocks: [
      { h: 'What to put in, and what to leave out' },
      { ul: [
        '**Put in:** the area you cover, your insurance, your response time, one service that you do well, and one easy next step.',
        '**Leave out:** your company history, a list of twenty services, attachments, and "I hope this email finds you well".',
        '**Say only what is true.** If you cannot reach a leak within four hours, do not write that you can. They will test it.',
      ] },
      { h: 'Example 1: commercial cleaning company' },
      { title: 'Cleaning', copy: 'Subject: Cleaning for your buildings in [Area]\n\nHello [Name],\n\nI run [Company], a cleaning company in [Town]. We look after shared areas, offices and end-of-tenancy cleans.\n\nThree things property managers usually ask us:\n- Insurance: [amount] public liability, certificate on request\n- Cover: if a cleaner is off sick, we send somebody else the same day\n- Reporting: you get a photo and a short note after each visit\n\nWould it help if I priced one building, so that you have a figure to compare?\n\n[Name, phone, company address]\nIf this is not for you, reply "no" and I will not write again.' },
      { h: 'Example 2: plumbing company' },
      { title: 'Plumbing', copy: 'Subject: Backup plumber for [Area]\n\nHello [Name],\n\nYou probably have a plumber already. I am writing in case you need a second one for the days when yours is busy.\n\nWe cover [Area], we are [licensed/registered: number], and we answer the phone until [time]. For urgent leaks we aim to be there within [your real response time].\n\nCould I send you our rates and insurance certificate to keep on file?\n\n[Name, phone, company address]\nReply "no" and I will not write again.' },
      { p: 'Offering to be the second choice is easier to accept than asking them to replace somebody, and backups get called.' },
      { h: 'Example 3: roofing company' },
      { title: 'Roofing', copy: 'Subject: Roof check before winter, [Building or street]\n\nHello [Name],\n\nI run [Company], roofers in [Town]. We repaired a flat roof on [street you really worked on] last month and noticed that you manage buildings nearby.\n\nBefore the bad weather, we can inspect one of your roofs and send you photos with a list: what is fine, what can wait, and what should not. The first one costs [price, or "nothing"].\n\nWhich building worries you most?\n\n[Name, phone, company address]\nReply "no" and I will not write again.' },
      { h: 'Who to send it to' },
      { p: 'Look for the person who handles maintenance: the property manager, facilities manager or maintenance coordinator. Most management companies list their team or a maintenance address on the website. To build a list, search "property management companies" with your town in a directory, or use a [prospecting search](/features/ai-prospecting) that finds the businesses and their contact emails.' },
      { h: 'When to follow up' },
      { table: [
        ['When', 'What to send'],
        ['Day 1', 'The introduction'],
        ['Day 5', 'Two lines: "Shall I send the insurance certificate for your file?"'],
        ['Day 15', 'One useful thing, such as a seasonal checklist for their buildings'],
        ['Three months later', 'A short note before the busy season for your trade'],
      ], note: 'Stop as soon as they answer, whatever the answer is.' },
      { h: 'Check the rules' },
      { p: 'In the UK, you can email a limited company without consent if you identify yourself and offer an opt-out. In the US, include your postal address and honour opt-outs within 10 business days. [Read more about the rules](/guides/cold-email-rules-uk).' },
    ],
    faq: [
      { q: 'Should I attach my insurance certificate?', a: 'Not to the first email. Attachments from strangers are often blocked or ignored. Offer it, and send it when they say yes.' },
      { q: 'Is it better to call?', a: 'Do both. Send the email, then call two or three days later and mention it. The email gives them something to look up while you talk.' },
    ],
    next: ['/features/ai-prospecting', '/guides/quote-follow-up-emails', '/features/email-campaigns'],
  },
  {
    path: '/guides/check-before-ai-sends-email', kind: 'guide', published: DAY, updated: DAY,
    title: 'What to Check Before AI Sends an Email for Your Business',
    description: 'A nine-point check for emails written by AI: facts, names, promises, tone, opt-out and more, with examples of what goes wrong and how to approve in batches.',
    h1: 'What to check before AI sends an email for your business',
    card: 'Nine checks that take a minute, with examples of what goes wrong.',
    intro: [
      'AI writes a decent email in seconds. It also writes a confident sentence about a discount you never offered. The customer does not blame the software. They blame you. These nine checks take about a minute.',
    ],
    blocks: [
      { h: 'The nine checks' },
      { ol: [
        '**Every fact.** Prices, dates, opening hours and guarantees. If it is not in your own records, take it out.',
        '**The promise.** Look for "always", "guaranteed", "within 24 hours" and "free". Can you keep it on your worst day?',
        '**The name.** Is it the right person, spelled their way? Look for "Hi there," and "Hi INFO,".',
        '**The reason for writing.** Could the reader tell why they got this, and why now?',
        '**The personal line.** "I loved your recent post" is worse than nothing if you did not read it. Check it or delete it.',
        '**One request.** Two questions and three links get no answer. Keep one.',
        '**Your voice.** Read it aloud. Change any sentence that you would not say on the phone.',
        '**The way out.** Is there a clear way to say no, and does it work?',
        '**The history.** Has this person already replied, complained or unsubscribed?',
      ] },
      { h: 'What goes wrong, and the fix' },
      { table: [
        ['What the AI wrote', 'The problem', 'Better'],
        ['"As a valued customer, enjoy 20% off."', 'Nobody agreed to a discount', '"Would you like us to look at your boiler before winter?"'],
        ['"I was so impressed by your website."', 'Nobody looked at it', '"Your site says that you manage flats in Leith. We work two streets away."'],
        ['"Following up on our conversation."', 'There was no conversation', '"You asked for a quote on 3 March and I have not heard back."'],
        ['"We guarantee same-day service."', 'You cannot, in August', '"If you call before noon, we can usually come the same day."'],
      ] },
      { h: 'Approve in batches, not one by one' },
      { p: 'Reading a hundred emails properly is not realistic, and by the thirtieth you will be pressing yes without reading. Work like this instead:' },
      { ol: [
        'Read the template and the instructions the AI was given with great care. Most errors start there.',
        'Read the first ten finished emails in full.',
        'If all ten are right, approve that batch and read three from the next one.',
        'If any one is wrong, fix the instruction, not only that email.',
      ] },
      { h: 'What can run without you' },
      { p: 'A useful rule is to ask what a mistake would cost. An appointment reminder with the right date can go by itself. A first message to a stranger, a price, a reply to a complaint or anything about money owed should wait for a person.' },
      { h: 'How Protected Central does it' },
      { p: 'Anything that emails or texts starts as a draft. New prospects wait in small batches for your approval. For each business workspace you choose what may run by itself, what must ask first and what is off, and "ask first" is where sending starts. [See how AI Autopilot works](/features/ai-autopilot).' },
    ],
    faq: [
      { q: 'Do I have to tell people that AI wrote the email?', a: 'Rules differ by country and are changing, so check yours. Whatever the rule, do not claim that a person wrote or read something when nobody did, and answer honestly if somebody asks.' },
      { q: 'Can AI reply to customers by itself?', a: 'It can draft every reply. Let it send only the answers you would be happy to see on a noticeboard, such as your opening hours.' },
    ],
    next: ['/features/ai-autopilot', '/guides/cold-email-rules-uk', '/guides/quote-follow-up-emails'],
  },
  {
    path: '/guides/quote-follow-up-emails', kind: 'guide', published: DAY, updated: DAY,
    title: 'Quote Follow-Up Emails: 5 Messages and When to Send Them',
    description: 'Five short follow-up messages for a quote that has gone quiet, the day to send each one, and the one that gets an honest no. Free to copy.',
    h1: 'Quote follow-up emails: what to send and when',
    card: 'Five short messages for a quote that has gone quiet, and the day to send each one.',
    intro: [
      'A quote that goes quiet is usually not a no. The customer is comparing, waiting for a partner, or has forgotten. A short message at the right time brings a lot of them back. Here are five, with the day to send each.',
    ],
    blocks: [
      { h: 'The schedule' },
      { table: [
        ['Day', 'Purpose', 'How'],
        ['1', 'Make sure that it arrived', 'Text or email'],
        ['3', 'Answer the question they have not asked', 'Email'],
        ['7', 'Make the next step easy', 'Phone, then email'],
        ['14', 'Give a real date', 'Email'],
        ['30', 'Ask for a yes or a no', 'Email'],
      ], note: 'Stop at the first reply. For a large job, stretch the days. For an emergency repair, shorten them.' },
      { h: 'Day 1: did it arrive?' },
      { title: 'Day 1', copy: 'Hi [Name], I sent your quote for the [job] yesterday. Did it reach you? It sometimes lands in spam. Happy to go through anything that is not clear.\n[Your name], [Company]' },
      { h: 'Day 3: answer the hidden question' },
      { p: 'People rarely say what is holding them back. It is usually one of three things: what is included, how long it takes, or how much mess it makes. Answer the likely one.' },
      { title: 'Day 3', copy: 'Subject: Your [job] quote: what is included\n\nHi [Name],\n\nPeople often ask what the price covers, so here it is in one place:\n- [Materials, with the brand or grade]\n- [Labour, and how many days]\n- Taking away the old [item] and cleaning up\n\nThe one thing it does not cover is [exclusion], which you may not need.\n\nIs there anything you would like changed?\n\n[Your name]' },
      { h: 'Day 7: make it easy' },
      { title: 'Day 7', copy: 'Subject: [Job]: two possible dates\n\nHi [Name],\n\nI am planning the next few weeks and could start your [job] on [date] or [date].\n\nWould either suit you? If you would rather wait, tell me roughly when and I will get back to you then.\n\n[Your name]' },
      { h: 'Day 14: a real date' },
      { p: 'Give a deadline only if it is true, such as a supplier\'s price that ends or a full calendar. Customers recognise a false one, and it costs you their trust.' },
      { title: 'Day 14', copy: 'Subject: Your quote is valid until [date]\n\nHi [Name],\n\nA quick note that the price I gave you holds until [date], because [the supplier\'s price changes then].\n\nIf the total is the problem, tell me the figure you had in mind. I may be able to do it in two stages.\n\n[Your name]' },
      { h: 'Day 30: ask for the no' },
      { title: 'Day 30', copy: 'Subject: Shall I close your quote?\n\nHi [Name],\n\nI have not heard from you, so I will close your quote for the [job] on Friday. That is completely fine.\n\nIf you went with somebody else, one line on why would help me. If you still want it done, reply "keep it open".\n\n[Your name]' },
      { p: 'The last one often gets the most replies, because saying no is finally easy. Some of those replies are a yes.' },
      { h: 'Three habits that help more than wording' },
      { ul: [
        '**Send the quote the same day.** The first clear quote sets what the others are compared with.',
        '**Say when you will follow up.** "I will call on Thursday" turns the follow-up into a promise kept.',
        '**Write down why you lost.** After twenty quotes you will see a pattern.',
      ] },
      { h: 'Let it run by itself' },
      { p: 'In Protected Central you can describe this schedule in a sentence, read the draft and switch it on. It sends from your own mailbox and ends for a customer as soon as they reply. [See AI Autopilot](/features/ai-autopilot).' },
    ],
    faq: [
      { q: 'How many times should I follow up on a quote?', a: 'Four or five times over a month is reasonable if each message adds something. Stop at the first reply or if they ask you to.' },
      { q: 'Is it better to call or to email?', a: 'Call around day 7 if the job matters to you, and send a short email afterwards. For small jobs, a text on day 1 and an email on day 3 are enough.' },
    ],
    next: ['/features/ai-autopilot', '/guides/missed-appointment-messages', '/features/email-campaigns'],
  },
  {
    path: '/guides/missed-appointment-messages', kind: 'guide', published: DAY, updated: DAY,
    title: 'Missed Appointment Messages: Texts and Emails to Copy',
    description: 'Friendly messages to send after a no-show: the same day, the next day and one week later, plus reminders that prevent them and a fair no-show policy.',
    h1: 'Missed appointment messages that bring people back',
    card: 'What to send after a no-show, and the reminders that prevent the next one.',
    intro: [
      'Most people who miss an appointment forgot, and then feel awkward about it. The longer you wait, the more awkward it gets. A kind message in the first hour is the one that gets them rebooked.',
    ],
    blocks: [
      { h: 'Within the hour: a text' },
      { title: 'Text, same hour', copy: 'Hi [Name], we had you down for [time] today and missed you. I hope all is well. Would you like another time? You can pick one here: [booking link]. [Business]' },
      { p: 'There is no blame and no fee in it, and there is one thing to do. If you have to mention a fee, do it by phone.' },
      { h: 'The next day: an email' },
      { title: 'Email, next day', copy: 'Subject: Another time for your appointment?\n\nHi [Name],\n\nWe missed you yesterday at [time]. These things happen.\n\nI have [day] at [time] or [day] at [time] free. Reply with the one you want, or choose another here: [booking link].\n\nIf you no longer need it, let me know and I will stop reminding you.\n\n[Your name], [Business, phone]' },
      { h: 'A week later: the last one' },
      { title: 'Email, one week later', copy: 'Subject: Shall I leave it for now?\n\nHi [Name],\n\nI have not heard back, so I will not keep sending messages. If you still want to come in, this link always shows our free times: [booking link].\n\n[Your name]' },
      { h: 'For somebody who has missed twice' },
      { title: 'Second no-show', copy: 'Hi [Name], I am sorry we missed you again. To hold the next time for you, we ask for [a deposit of X / a call to confirm the day before]. Would you like me to set that up?' },
      { h: 'Prevent the next one' },
      { table: [
        ['When', 'Message'],
        ['At booking', 'Confirmation with the date, place, price and a link to change it'],
        ['The day before', 'A reminder that asks for something: "Reply YES to confirm, or change it here"'],
        ['One or two hours before', 'A short text with the address and where to park'],
      ], note: 'Make it as easy to move an appointment as it is to miss one. A person who can reschedule in two taps will usually do that.' },
      { h: 'A fair no-show policy' },
      { title: 'Policy wording', copy: 'Please tell us at least [24] hours ahead if you need to change your appointment. If you miss it without telling us, we may ask for a deposit to book the next one. We know that emergencies happen, so just talk to us.' },
      { p: 'Show it when people book, not after they miss. Check the consumer rules where you are before you charge a fee.' },
      { h: 'Do it without remembering' },
      { p: 'A Protected Central [booking page](/features/booking-pages) sends the confirmation and the reminder, and has a link to reschedule. A missed appointment workflow can then send the messages above, and stops once the person has rebooked.' },
    ],
    faq: [
      { q: 'Should I charge for a missed appointment?', a: 'Only if your policy was shown at booking. For a first miss, a friendly message usually earns more than the fee.' },
      { q: 'Do I need consent to text people?', a: 'A reminder about an appointment they booked is a service message. Marketing texts need consent in most countries, so keep offers out of your reminders.' },
    ],
    next: ['/features/booking-pages', '/guides/quote-follow-up-emails', '/features/ai-autopilot'],
  },
];

export const seoPageAt = (path: string): SeoPage | undefined => SEO_PAGES.find(p => p.path === path);
