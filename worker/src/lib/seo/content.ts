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
      'It does not guess addresses from a name and a pattern.',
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
      { p: 'It suits agencies, web designers and consultants with a small number of clients who want email, follow-up, booking and content under one name. If you need AI phone answering, review management or a mobile app with your brand on it, it does not offer those today.' },
    ],
    faq: [
      { q: 'Is there an extra charge for white label?', a: 'No. Your name, logo and colours are included on every plan. What changes between plans is how many clients and addresses you can have.' },
      { q: 'Can one client see another client\'s data?', a: 'No. Each workspace is separate and every request is checked on the server.' },
      { q: 'What happens to my clients if I leave?', a: 'Your records stay yours and can be exported from Settings.' },
    ],
    next: ['/features/ai-autopilot', '/features/ai-prospecting', '/features/booking-pages'],
  },

  /* ── Comparison ───────────────────────────────────────────────────────── */
  {
    path: '/compare/crm-and-lead-generation-tools', kind: 'compare', published: DAY, updated: DAY,
    title: 'CRM and Lead Generation Tools Compared: 10 Prices',
    description: 'Explee, Apollo, HubSpot and seven more side by side: lowest price, lead finding, whose mailbox sends, your own brand, and when to choose each one.',
    h1: 'Ten CRM and lead generation tools, side by side',
    card: 'What Explee, Apollo, HubSpot, Vendasta and others cost, and when each one is the better choice.',
    intro: [
      'We make Protected Central, so read this knowing that. The facts about the other products come from their own pages, as they stood between December 20 and 26, 2026.',
      'The short version: choose by the job you need done first. Some of these tools only find and email new customers. Others hold everything that happens after the reply.',
    ],
    blocks: [
      { h: 'The comparison' },
      { table: [
        ['Product', 'Lowest price', 'Your own brand', 'Finds new businesses', 'Sends from'],
        ['Protected Central', `${usd(ADV.monthlyCents)} a month`, 'Yes', 'Yes, included', 'Your own mailbox'],
        ['Explee', 'About $0.04 an email, no monthly fee', 'Not stated', 'Yes, free', 'Explee\'s mailboxes'],
        ['Apollo', '$65 a seat a month', 'Not stated', 'Yes, by credits', 'Your own mailbox'],
        ['Instantly', '$47 a month', 'From $107', '$47 extra', 'Your own mailboxes'],
        ['Artisan', 'Ask for a price', 'Not stated', 'Yes', 'Your team\'s addresses'],
        ['Sintra', '$48.50 a month', 'Not stated', 'Yes, by web search', 'Another email tool'],
        ['Vendasta', '$99 a month minimum spend', 'From $499', 'Not stated', 'Not stated'],
        ['SuiteDash', '$19 a month', 'Yes', 'Extra, US and Canada', 'Not stated'],
        ['HubSpot', '$20 a seat a month', 'Not stated', 'Suggests companies, uses credits', 'Not stated'],
        ['Systeme.io', '$17 a month', 'Yes', 'Not stated', 'Not stated'],
      ], note: 'Lowest paid plan, billed monthly, in US dollars, without short-term discounts for new customers. "Not stated" means that the pages we read do not say, not that the answer is no. Prices change, so check before you buy.' },
      { h: 'Choose by what you need' },
      { table: [
        ['Product', 'Choose it if'],
        ['Protected Central', 'You want prospects, email, booking and a CRM together, or you resell to a few clients'],
        ['Explee', 'You want outreach running at once and do not need a CRM with it'],
        ['Apollo', 'You sell to named people at larger companies'],
        ['Instantly', 'You send cold email in high volume'],
        ['Artisan', 'You want an AI sales rep that works with Salesforce or HubSpot'],
        ['Sintra', 'You want AI helpers for daily tasks and already have a CRM'],
        ['Vendasta', 'You sell many ready-made services to local businesses'],
        ['SuiteDash', 'You mainly need a client portal and projects'],
        ['HubSpot', 'You have a sales team and expect to grow into a larger system'],
        ['Systeme.io', 'You sell courses or simple funnels on a small budget'],
      ] },
      { h: 'Protected Central and Explee' },
      { p: 'These two overlap the most, because both find businesses and write to them for you. They differ in what you pay for and in what happens after the first email.' },
      { table: [
        ['', 'Protected Central', 'Explee'],
        ['How you pay', `${usd(ADV.monthlyCents)} a month, with ${n(ADV.limits.ai_emails)} AI-written emails`, 'About $0.04 for each email sent'],
        ['Try it', '7 days, no card', '$30 of credit, with a card check'],
        ['Whose address the email comes from', 'Yours, so replies and reputation stay with you', 'Mailboxes that Explee has prepared, so your own domain is not used'],
        ['How soon you can send', 'After you connect a mailbox, slowly at first', 'Its mailboxes are already warmed up'],
        ['Who it finds', 'Businesses, with the contact email they list or publish', 'Companies and named decision-makers'],
        ['Your approval', 'Nothing is sent to a new prospect until you say yes', 'You review the lead list. With automatic management on, it approves itself after 12 hours by default'],
        ['After the reply', 'CRM, one inbox, booking pages and websites', 'Sends your booking link'],
      ] },
      { p: 'If you only want outreach for one business, paying for each email will usually cost you less than our monthly plan. Ours makes sense when you also use what comes after the reply, or when you resell it to clients.' },
      { h: 'What the lowest price does not tell you' },
      { ul: [
        '**Seats.** HubSpot and Apollo charge for each person. Three people on a $20 plan pay $60.',
        `**Client accounts.** ${ADV.name} at Protected Central includes ${n(ADV.limits.sub_accounts)}. Vendasta and SuiteDash do not limit them.`,
        '**Paying by the email.** With Explee there is no monthly fee, so the cost follows how many emails go out. Set a daily budget before you start.',
        '**Usage.** HubSpot includes a number of AI credits, and more cost extra. Protected Central includes an AI allowance and sends from your own mailbox, but texts need your own Twilio account.',
        '**The plan that lets you resell.** At Vendasta, a client portal under your own name needs the $499 plan. Systeme.io lets you resell from its first paid plan, as long as you do not charge less than it does.',
        '**A minimum, not a fee.** Vendasta\'s $99 is the least that you spend with it each month, and the products you buy count towards it.',
      ] },
      { h: 'If you resell to clients' },
      { p: 'SuiteDash and Systeme.io are the cheapest ways to put your name on software. Vendasta does the most, and costs the most to brand as your own. Protected Central sits between them: your brand and your price are on the lowest plan, and finding new clients is part of it. Our guide shows [how to work out what to charge](/guides/what-to-charge-for-white-label-crm).' },
      { h: 'If you mainly want new customers' },
      { p: 'Explee, Apollo and Artisan look for named people, which suits selling to larger companies. Instantly is made for sending at volume. Protected Central finds local and small businesses with a contact address, which suits selling to dentists, builders or restaurants. [See how the search works](/features/ai-prospecting).' },
      { h: 'What Protected Central does not do' },
      { p: 'It does not answer phone calls, manage reviews or publish to social networks. If you need those today, Vendasta offers all three. It also has no pay-as-you-go price.' },
      { h: 'How to test two of them fairly' },
      { ol: [
        'Write down the one job that you need done this month.',
        'Start two free trials on the same day, not five.',
        'Do that one job in both, with your own data and ten real contacts.',
        'Add up the price for the number of people and clients that you will have in a year.',
        'Export your data from both before you decide. If that is hard, you have learned something.',
      ] },
    ],
    faq: [
      { q: 'Which is the cheapest with my own brand on it?', a: 'Of these ten, Systeme.io at $17 and SuiteDash at $19 a month. They are lower than ours. What they do not include is finding new businesses for you, which SuiteDash sells as an extra.' },
      { q: 'Which ones have a free version?', a: 'HubSpot, Systeme.io and Apollo. Explee gives $30 of credit to start with, once your card is checked. Protected Central has a 7-day trial with no card, and no free plan.' },
      { q: 'Are you connected to any of these companies?', a: 'No. Product names are trademarks of their owners.' },
    ],
    sources: [
      { label: 'Explee: pricing', url: 'https://explee.com/pricing' },
      { label: 'Explee: home page and questions', url: 'https://explee.com/' },
      { label: 'Explee: how approval and budgets work', url: 'https://api.explee.com/public/api/llms.txt' },
      { label: 'Vendasta: pricing', url: 'https://www.vendasta.com/markdown/pricing.md' },
      { label: 'Vendasta: AI receptionist', url: 'https://www.vendasta.com/ai-workforce/receptionist/' },
      { label: 'SuiteDash: pricing', url: 'https://suitedash.com/pricing/' },
      { label: 'SuiteDash: lead finding', url: 'https://suitedash.com/target-audience-power-up/' },
      { label: 'HubSpot: Starter', url: 'https://www.hubspot.com/pricing/suite/starter' },
      { label: 'HubSpot: AI credits', url: 'https://www.hubspot.com/products/artificial-intelligence/credits' },
      { label: 'Systeme.io: pricing', url: 'https://systeme.io/pricing' },
      { label: 'Systeme.io: white label', url: 'https://systeme.io/white-label' },
      { label: 'Apollo: pricing', url: 'https://www.apollo.io/pricing' },
      { label: 'Instantly: pricing', url: 'https://instantly.ai/pricing' },
      { label: 'Instantly help: white label', url: 'https://help.instantly.ai/en/articles/8678006-agency-white-labeling' },
      { label: 'Artisan: pricing', url: 'https://www.artisan.co/pricing' },
      { label: 'Sintra: pricing', url: 'https://sintra.ai/pricing-v2' },
    ],
    next: ['/guides/what-to-charge-for-white-label-crm', '/features/white-label-crm', '/features/ai-prospecting'],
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
    next: ['/guides/cold-email-rules-canada', '/guides/newly-registered-companies-uk', '/features/email-campaigns'],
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
  {
    path: '/guides/cold-email-rules-canada', kind: 'guide', published: DAY, updated: DAY,
    title: 'Cold Email Rules in Canada: CASL for Small Businesses',
    description: 'When you may email a Canadian business you have never dealt with, what CASL says every message needs, and the proof to keep. Based on the CRTC\'s guidance.',
    h1: 'Cold email rules in Canada: what CASL lets you send',
    card: 'When a published address counts as consent, what each message needs, and the proof to keep.',
    intro: [
      'Canada is stricter than the United States. You need consent before you send a marketing email, also to a business. But consent can be implied, and an address that a business shows on its own website often counts. The details matter, because you are the one who has to prove it.',
      'This is a plain summary of the regulator\'s guidance on Canada\'s anti-spam law (CASL), not legal advice. It applies to you even if you write from another country.',
    ],
    blocks: [
      { h: 'When an email is allowed without asking first' },
      { table: [
        ['Reason', 'What has to be true', 'How long it lasts'],
        ['The address is published', 'It is shown in public with no note refusing marketing, and your message is about that person\'s work', 'While both stay true'],
        ['They gave it to you', 'They told you or handed you a card, and your message is about their work', 'While both stay true'],
        ['You have done business', 'They bought from you or had a contract with you', '2 years'],
        ['They asked you something', 'They made an inquiry or an application', '6 months'],
      ], note: 'The last two rows are both what the law calls an existing business relationship.' },
      { h: 'The published address rule, in practice' },
      { p: 'Both halves have to hold. The CRTC\'s own example: a course on becoming an administrative assistant, sent to a chief operating officer, does not pass, because it has nothing to do with that person\'s job. A course on social media marketing sent to a marketing officer could.' },
      { ul: [
        '**Passes:** "I clean dental offices in Halifax", sent to the address on a Halifax dentist\'s contact page.',
        '**Fails:** the same message, when the page says "No solicitation" beside the address.',
        '**Fails:** an offer of personal insurance, sent to that dentist\'s office address.',
      ] },
      { h: 'Keep the proof' },
      { p: 'If somebody complains, you have to show that you had consent. For each address, keep:' },
      { ol: [
        'the web address of the page where you found it, and the date;',
        'a screenshot that shows the address and no note against marketing;',
        'one line on why your offer fits that person\'s work.',
      ] },
      { p: 'A list from somebody else does not change this. The CRTC says that you must still be able to prove that consent was implied, so open the website and check before you write.' },
      { h: 'What every message needs' },
      { ul: [
        'Who you are, and who you are writing for if that is somebody else.',
        'A mailing address that stays valid for at least 60 days. A post office box is fine.',
        'A way to unsubscribe that is quick, needs no login and works for at least 60 days.',
        'On your side: act on every unsubscribe without delay, within 10 business days at most.',
      ] },
      { h: 'A first email that fits the rules' },
      { title: 'First email, Canada', copy: 'Subject: Evening cleaning for [Practice name]\n\nHello [Name],\n\nI found your address on your contact page. I run [Company], and we clean dental and medical offices in [City] after closing time.\n\nWould a price for your office be useful, so that you have a figure to compare?\n\n[Your name]\n[Company, mailing address, phone]\nReply "no" and I will not write again.' },
      { h: 'Canada, the UK and the US side by side' },
      { table: [
        ['', 'Canada', 'United Kingdom', 'United States'],
        ['Consent before a first business email', 'Yes, but it can be implied', 'Not for limited companies. Yes for sole traders', 'No'],
        ['Postal address in the email', 'Yes', 'Who you are and an address for opt-outs', 'Yes'],
        ['Time to act on an opt-out', '10 business days at most', 'Stop when they object', '10 business days'],
      ], note: 'More on the UK and the US in [our guide to the UK rules](/guides/cold-email-rules-uk).' },
      { h: 'Where Protected Central helps, and where it does not' },
      { p: 'Each prospect keeps a note of where it was found, unsubscribes go on a do-not-email list that every campaign checks, and new prospects wait for your approval. It does not decide whether an address passes the Canadian test. Open the website, save your screenshot, and only then approve. [See how email campaigns work](/features/email-campaigns).' },
    ],
    faq: [
      { q: 'Is there an exception for business to business email?', a: 'A narrow one. It covers messages between two organizations that already have a relationship, about the work of the one that receives it. A first message to a stranger is not covered.' },
      { q: 'What is the penalty?', a: 'Up to $1 million for each violation by an individual and up to $10 million for a business, in Canadian dollars. The CRTC sets the amount case by case.' },
      { q: 'Can I email somebody just to ask for permission to email them?', a: 'Not as a way round the rule. An email that asks for consent to send marketing is treated as marketing itself.' },
    ],
    sources: [
      { label: 'CRTC: guidance on implied consent', url: 'https://crtc.gc.ca/eng/com500/guide.htm' },
      { label: 'CRTC: questions about Canada\'s anti-spam law', url: 'https://crtc.gc.ca/eng/com500/faq500.htm' },
      { label: 'Justice Laws: Canada\'s anti-spam act, section 1(3) on asking for consent', url: 'https://laws-lois.justice.gc.ca/eng/acts/e-1.6/page-1.html' },
    ],
    next: ['/guides/cold-email-rules-uk', '/guides/check-before-ai-sends-email', '/features/email-campaigns'],
  },
  {
    path: '/guides/commercial-cleaning-introduction-email', kind: 'guide', published: DAY, updated: DAY,
    title: 'Commercial Cleaning Introduction Email: 4 to Copy',
    description: 'Introduction emails for a commercial cleaning company, written for offices, dental and medical practices, gyms and schools, with a follow-up and a call script.',
    h1: 'Introduction emails for a commercial cleaning company',
    card: 'Four emails for offices, clinics, gyms and schools, a follow-up, and what to say on the phone.',
    intro: [
      'Most offices already have a cleaner. Few are delighted with them. So the email that works does not say how good you are. It names the thing that goes wrong with cleaners in that kind of building, and offers an easy way to compare.',
    ],
    blocks: [
      { h: 'What each kind of building worries about' },
      { table: [
        ['Building', 'What goes wrong', 'Who decides'],
        ['Office', 'The standard slips after the first month', 'Office manager'],
        ['Dental or medical practice', 'Rooms are cleaned like an office, not like a clinic', 'Practice manager'],
        ['Gym', 'Changing rooms smell by the evening', 'Club manager or owner'],
        ['School or nursery', 'Staff changes, and who is allowed on site', 'Business manager or director'],
      ] },
      { h: 'Email 1: an office' },
      { title: 'Office', copy: 'Subject: Office cleaning at [Company name]\n\nHello [Name],\n\nWhen an office changes cleaners, the reason is usually the same: the first month was good, and then it slipped.\n\nWe clean offices in [Area]. The same person comes each time, and a supervisor walks round with you once a month with a short checklist.\n\nWould a price for your office help, so that you have a figure to compare? I need ten minutes on site, or the floor area and the number of toilets.\n\n[Name, phone, company address]\nReply "no" and I will not write again.' },
      { h: 'Email 2: a dental or medical practice' },
      { title: 'Practice', copy: 'Subject: Evening cleaning for [Practice name]\n\nHello [Name],\n\nI run [Company] in [Town]. We clean [practices/clinics] after closing time, so we know that a treatment room is not an office: separate cloths for each area, and a signed sheet for every visit.\n\nCould I look round one evening and send you a written plan and a price? You can keep the plan either way.\n\n[Name, phone, company address]\nReply "no" and I will not write again.' },
      { p: 'Write "we clean practices" only if you do. If this would be your first one, say so and offer a trial month instead. Practice managers ask for a reference.' },
      { h: 'Email 3: a gym' },
      { title: 'Gym', copy: 'Subject: Changing rooms at [Gym name] at 6 pm\n\nHello [Name],\n\nMembers judge a gym by the changing room at its busiest hour, not at opening time.\n\nWe can add a short visit between [4 and 5 pm]: showers, floors, bins and mirrors, in about [45] minutes. Your morning cleaner can stay as they are.\n\nShall we try it for two weeks, and you decide after that?\n\n[Name, phone, company address]\nReply "no" and I will not write again.' },
      { h: 'Email 4: a school or nursery' },
      { title: 'School', copy: 'Subject: Cleaning at [School name]: checked staff, same faces\n\nHello [Name],\n\nWe clean [schools/nurseries] in [Area]. Everybody we send has had [the background check your area requires], and you get their names in advance.\n\nIf your contract is not up yet, when does it end? I will write once, two months before, and leave you in peace until then.\n\n[Name, phone, company address]\nReply "no" and I will not write again.' },
      { p: 'Asking when the contract ends is the most useful question in this trade. An honest date is worth more than a polite "maybe".' },
      { h: 'The follow-up, five days later' },
      { title: 'Follow-up', copy: 'Hello [Name],\n\nOne line in case my note was buried: would a comparison price for cleaning at [Company name] be useful, or is it all in hand?\n\nA "not now" is fine, and if you tell me when, I will come back then.\n\n[Name]' },
      { h: 'If you call instead' },
      { title: 'Call', copy: 'Hello, this is [Name] from [Company], we clean offices nearby. I am not going to ask you to change anything today. Who looks after the cleaning contract, and do you know when it comes up?' },
      { h: 'Five things that lose the job' },
      { ul: [
        'A price in the first email. You have not seen the building.',
        'Attachments. They get blocked, and nobody opens them.',
        '"We are the best cleaning company in [Town]." Everybody says it.',
        'The same email to a gym and to a clinic.',
        'Promising a background check, an insurance amount or a certificate that you do not have.',
      ] },
      { h: 'Who to send it to' },
      { p: 'Start with twenty buildings that you could reach in the same evening, because travel eats the profit in cleaning. Search your town for one type at a time, and look for a manager\'s name on each website. A [prospecting search](/features/ai-prospecting) such as "dental practices in Leeds with email" makes that list for you. For property managers, use [these emails](/guides/introduction-email-to-property-managers).' },
      { h: 'Check the rules' },
      { p: 'Each country has its own. Read about [the UK and the US](/guides/cold-email-rules-uk) or [Canada](/guides/cold-email-rules-canada) before you send.' },
    ],
    faq: [
      { q: 'How many should I send a day?', a: 'Ten good ones, written for the building, are better than a hundred that are all the same. They are also far less likely to land in spam.' },
      { q: 'What if they already have a cleaner?', a: 'Nearly all of them do. Offer a price to compare, or ask when the contract ends.' },
      { q: 'What subject line should I use?', a: 'Name the building or the company, and the job: "Office cleaning at Hart Lane". Leave out capitals, exclamation marks and the word "free".' },
    ],
    next: ['/guides/introduction-email-to-property-managers', '/features/ai-prospecting', '/guides/quote-follow-up-emails'],
  },
  {
    path: '/guides/subcontractor-introduction-email', kind: 'guide', published: DAY, updated: DAY,
    title: 'Subcontractor Introduction Email to General Contractors',
    description: 'Three emails that introduce a subcontractor to a general contractor: joining the bid list, offering cover for a gap, and following up after a bid you lost.',
    h1: 'How to introduce yourself to a general contractor by email',
    card: 'Get on the bid list, offer cover at short notice, and keep the door open after a lost bid.',
    intro: [
      'A general contractor is not looking for a great subcontractor. They are looking for one who will not cause a problem: turns up, has the paperwork, prices on time. An email that proves those three things in six lines goes in the file. One that says "quality workmanship" does not.',
    ],
    blocks: [
      { h: 'Have these ready before you write' },
      { p: 'The first reply is nearly always a request for paperwork. Answer it within the hour and you already look different from the others.' },
      { ul: [
        'Licence or registration number for your trade.',
        'Insurance certificate, with the amounts.',
        'Three finished jobs: what it was, how big, and somebody who will confirm it.',
        'How many people you can put on a site, and from which date.',
        'The area you will travel to, and the smallest and largest job you take.',
      ] },
      { h: 'Email 1: join the bid list' },
      { title: 'Bid list', copy: 'Subject: [Trade] subcontractor for [Area], bid list\n\nHello [Name],\n\nWho keeps your list of [electrical] subcontractors? I would like [Company] to be on it.\n\n- Licence [number], insured to [amount]\n- [Six] electricians, available from [date]\n- Last job: [40-unit apartment block, Main Street], finished [month]\n- We price within [five] working days of getting drawings\n\nShall I send the insurance certificate and references, or do you have a form?\n\n[Name, phone, company address]\nReply "no" and I will not write again.' },
      { h: 'Email 2: offer cover for a gap' },
      { title: 'Cover', copy: 'Subject: [Two plumbers] free from [Monday 12th]\n\nHello [Name],\n\nA job of ours has moved back, so I have [two plumbers] free from [Monday 12th] for [three weeks].\n\nIf somebody has let you down on a site near [Town], we can start with [one day\'s] notice. Licence [number], insured to [amount].\n\nWorth a call?\n\n[Name, phone, company address]' },
      { p: 'Send this one only when it is true, and only to contractors with work under way. It is often how the first job happens, because their usual subcontractor is the one who did not come.' },
      { h: 'Email 3: after a bid you lost' },
      { title: 'Lost bid', copy: 'Subject: [Project name]: thank you, and one question\n\nHello [Name],\n\nThank you for letting me price [Project name]. I understand that it went to somebody else.\n\nOne question, so that my next price is more useful to you: was it the total, the dates, or something missing from my bid?\n\nI would like to price the next one.\n\n[Name, phone]' },
      { p: 'Few people send this. It keeps you in mind, and the answer tells you what to change.' },
      { h: 'Who to send it to' },
      { ol: [
        'Look for names such as estimator, preconstruction manager or project manager. In a small company, write to the owner.',
        'Walk or drive past sites in your area. The board outside names the contractor.',
        'Read the building permits that your city or council publishes. A new permit means that subcontractors may not be chosen yet.',
        'Search for general contractors in the towns you cover, and read each website for the kind of work they do. A [prospecting search](/features/ai-prospecting) can build that list with contact details.',
      ] },
      { h: 'When to follow up' },
      { table: [
        ['When', 'What to do'],
        ['Day 1', 'Send the introduction'],
        ['Day 3', 'Call. Ask whether they need a form filled in to join the list'],
        ['Day 10', 'Send one photo and one line about a job you finished'],
        ['Every three months', 'Your free dates, in two lines'],
      ], note: 'Contractors remember whoever wrote in the week that they needed somebody. A short note four times a year is how you become that person.' },
      { h: 'Before you say yes to the first job' },
      { p: 'Ask when they pay, whether they hold money back until the end, and who signs off changes. Get changes in writing. A contractor who is annoyed by these questions has answered them.' },
    ],
    faq: [
      { q: 'Should I offer a low price to get the first job?', a: 'Offer something smaller instead, such as one floor or one day. A price you cannot repeat only teaches them the wrong figure.' },
      { q: 'What if I am new and have no finished jobs?', a: 'Say so, and use work you did for your last employer if you describe it honestly. Offer a small job first, with somebody they can call about you.' },
      { q: 'Do email rules apply here?', a: 'Yes. See the rules for [the UK and the US](/guides/cold-email-rules-uk) and for [Canada](/guides/cold-email-rules-canada).' },
    ],
    next: ['/guides/quote-follow-up-emails', '/guides/introduction-email-to-property-managers', '/features/ai-prospecting'],
  },
  {
    path: '/guides/what-to-charge-for-white-label-crm', kind: 'guide', published: DAY, updated: DAY,
    title: 'What to Charge Clients for a White-Label CRM',
    description: 'A simple way to price a white-label CRM: your real cost for each client, three ways to charge, a worked example, and the mistakes that eat the margin.',
    h1: 'What to charge clients for a white-label CRM',
    card: 'Work out your real cost for each client, pick one of three ways to charge, and avoid the usual mistakes.',
    intro: [
      'The software is the cheap part. What costs you money is your time: setting it up, answering questions and keeping it useful. Agencies that price only the software end up doing the rest for free.',
      'We sell a white-label CRM, so we have an interest here. The method below works with any product.',
    ],
    blocks: [
      { h: 'Step 1: find your real cost for each client' },
      { table: [
        ['Cost', 'How to work it out'],
        ['Software', 'Your monthly plan, divided by the clients you have now, not the number you hope for'],
        ['Usage', 'Texts, calls, email sending or AI that is billed on top'],
        ['Card fees', 'A small percentage of what you charge'],
        ['Support', 'Your hours for that client in a normal month, times your hourly rate'],
        ['Setup', 'Your hours at the start. Charge it once, or spread it over a minimum term'],
      ], note: 'Support is nearly always the largest line, and the one that people leave out.' },
      { h: 'Step 2: a worked example' },
      { p: `This is arithmetic with made-up hours, not a result. Say that you have four clients on a ${usd(ADV.monthlyCents)} plan, and your time is worth $50 an hour.` },
      { table: [
        ['For each client', 'A month'],
        ['Software', `${usd(ADV.monthlyCents)} divided by 4, about ${usd(Math.round(ADV.monthlyCents / 400) * 100)}`],
        ['Support, 1.5 hours', '$75'],
        ['Your cost', `About ${usd(Math.round(ADV.monthlyCents / 400) * 100 + 7500)}`],
      ] },
      { p: 'At $97 a month you would lose money on that client, even though the software looks cheap. At $250 you would cover the cost and earn from it. The hours decide the price.' },
      { h: 'Step 3: choose one way to charge' },
      { table: [
        ['Way', 'Good when', 'Watch for'],
        ['Included in your retainer', 'You already do their marketing', 'They cannot see it, so mention it in your monthly report'],
        ['A monthly fee for the system', 'They will use it themselves', 'Support questions. Say what is included'],
        ['Setup fee and a lower monthly fee', 'The work is mostly at the start', 'Clients who leave after a month. Ask for a minimum term'],
      ] },
      { p: 'Pick one for all your clients. Three price lists are hard to explain and harder to raise.' },
      { h: 'Say it as a result, not as software' },
      { copy: 'Every enquiry from your website gets a reply within five minutes, every quote is followed up until there is an answer, and you get a one-page report each month. That is $[price] a month, with no setup fee if you stay for six months.', title: 'How to put it to a client' },
      { p: 'Promise only what you will watch. If nobody checks the replies, do not promise five minutes.' },
      { h: 'Mistakes that eat the margin' },
      { ul: [
        '**Unlimited support.** Write down what a month includes, for example two changes and one call.',
        '**No minimum term.** The setup work is lost if they leave in week five.',
        '**Forgetting usage fees.** Ask what texts, calls and AI cost before you quote a flat price.',
        '**A discount for the first client.** They tell the second one.',
        '**Never raising it.** Put a yearly review date in the agreement.',
      ] },
      { h: 'What to check in the software' },
      { ul: [
        'Can you set your own price, and does the money go to you or through the vendor?',
        'How many client accounts does the plan include, and what does the next one cost?',
        'Is reselling on the plan you are looking at, or only on a higher one?',
        'Can a client leave with their data?',
      ] },
      { p: `In Protected Central, white label is on every plan, ${ADV.name} includes ${n(ADV.limits.sub_accounts)} client accounts, and clients pay into your own Stripe or Creem account. [See white-label CRM](/features/white-label-crm).` },
    ],
    faq: [
      { q: 'Should clients know which software I use?', a: 'White label means that your name is on it, not that you should mislead anybody. If a client asks whether you wrote it yourself, tell them the truth.' },
      { q: 'What if a client says that they can buy a CRM for less?', a: 'They can. Then the question is who will set it up and keep it running. If they want to do that themselves, a cheaper tool is the right choice for them.' },
      { q: 'Should I show my prices on my website?', a: 'A starting price saves you calls with people who cannot afford it. "From $250 a month" is enough.' },
    ],
    next: ['/features/white-label-crm', '/compare/crm-and-lead-generation-tools', '/guides/find-businesses-without-a-website'],
  },
];

export const seoPageAt = (path: string): SeoPage | undefined => SEO_PAGES.find(p => p.path === path);
