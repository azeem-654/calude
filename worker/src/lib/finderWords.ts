/**
 * What the client finder's public pages say, in one place.
 *
 * The pages (src/components/Site/FinderSite.tsx, FinderPricing.tsx), the words
 * the Worker writes into them for a reader that runs no script (lib/seo/render.ts)
 * and the help assistant (lib/houseKnowledge.ts) all read this, so a search
 * engine is never told something the visitor does not find. Pure: no Worker
 * globals, no React. Every price is allowances.ts's.
 */
import { CREDIT, FREE_START, creditMoney, dollars, isUnlimited, type Limits, type PlanDef } from './allowances';

const n = (v: number): string => (isUnlimited(v) ? 'Unlimited' : v.toLocaleString('en-US'));
export interface QA { q: string; a: string }

export const HERO = {
  h1: 'Find your next customers',
  lead: 'Paste your website. We work out who buys from you, find them, and write to them for you.',
  free: `Free for 7 days, then ${creditMoney(CREDIT.email)} an email, with the first ${creditMoney(FREE_START.credits)} on us. No card.`,
};

export const STEPS: { title: string; text: string }[] = [
  { title: 'It reads your website', text: 'What you sell, where, and what to sell first. Each answer shows the page it came from, and you correct what is wrong.' },
  { title: 'It finds who buys from you', text: 'Groups of businesses, how well each fits and why, and how many of them can really be emailed.' },
  { title: 'You say yes to the people', text: 'Read the list and the email. Take anybody off. Nothing goes out before you press the button.' },
  { title: 'It sends, and sorts the answers', text: 'Interested people come first, each with an answer drafted from your own prices and facts.' },
  { title: 'It sends more where it works', text: 'Campaigns that bring interest can get more of the day’s emails. One that brings none is paused, and you read why.' },
];

export const PROMISES: [string, string][] = [
  ['Nothing is sent without your yes', 'No clock runs out. A list you have not approved waits for you, however long that takes.'],
  ['The place you name is the place', 'Ask for dentists in Leeds and you get Leeds. If there are too few, you are told how many and asked before we look further.'],
  ['You set the most it may do', 'A limit for the day, a limit for each campaign, and one button that pauses everything.'],
  ['Your real name and company', 'Emails are signed by you, with your postal address and a way to stop them. No made-up senders.'],
  ['The bad numbers are on the same screen', 'Addresses that did not exist and people who asked to stop stand beside the answers.'],
  ['Your own mailbox is never at risk', 'Emails go from addresses we own and look after, never from your company’s domain.'],
];

export const PRICE_LINES = [
  `Finding people, checking addresses and writing are in that price. You add credit first, from ${creditMoney(CREDIT.packs[0])}, and your card is never charged by itself.`,
  'Running clients? Agencies have monthly plans, with their own brand on it.',
];

export const HOME_FAQ: QA[] = [
  { q: 'Do I need to connect my mailbox?', a: 'No. We send from our own addresses, under your name, and the answers arrive in your inbox here. You can connect your own mailbox too, for your ordinary email.' },
  { q: 'Where do the businesses come from?', a: 'From our own index of more than 70 million businesses worldwide, built from open business directories. About 32 million of them publish an email address. When a business has a website we read it before we say it fits, and we check that its address can receive email.' },
  { q: 'How many answers will I get?', a: 'We do not know, and nobody honestly can before the first emails go out. It depends on what you offer and to whom. Start with a small list, and the campaign table shows what each one brings.' },
  { q: 'Who writes the answers?', a: 'AI drafts one from the prices and facts you saved, and you press Send. You can let simple answers go by themselves. One that names a price, a period or a link you never gave is always left for you.' },
  { q: 'Am I allowed to email businesses I do not know?', a: 'In many countries yes, if the email says who you are and how to stop it. Our first emails and follow-ups do. Some countries ask for permission first: Germany does, and the UK does for people in business on their own. We do not check this for you yet, so look up the rules for the places you choose before you start.' },
  { q: `Who gets the free ${creditMoney(FREE_START.credits)}?`, a: `Each business, once, when it starts on pay as you go. It lasts ${FREE_START.days} days and sends up to ${FREE_START.perDay / CREDIT.email} emails a day. No card is asked for.` },
];

/** What pay as you go holds, under its price. */
export const paygLines = (p: PlanDef): string[] => [
  `The first ${creditMoney(FREE_START.credits)} is free: ${n(Math.floor(FREE_START.credits / CREDIT.email))} emails`,
  `Finding businesses is free, up to ${n(p.limits.prospects_found)} a month`,
  'Writing, checking addresses and sorting the answers included',
  'A limit for the day that you set',
  'Booking page, contacts and calendar included',
];

/** What a monthly plan holds of what the client finder offers, and nothing that is hidden. */
export const agencyLines = (p: PlanDef): [string, string][] => [
  ['AI-written emails', `${n(p.limits.ai_emails)} a month, then ${creditMoney(CREDIT.email)} each if you add credit`],
  ['Businesses found', `${n(p.limits.prospects_found)} a month`],
  ['Other AI work', `${n(p.limits.ai_requests)} requests a month: searching, drafting answers, changing a campaign`],
  ['Businesses you run', n(p.limits.autopilot_projects)],
  ['Clients in an account of their own', n(p.limits.sub_accounts)],
  ['Your name, logo and sign-in address', `${n(p.limits.login_addresses)} sign-in ${p.limits.login_addresses === 1 ? 'address' : 'addresses'}`],
  ['Help', p.support],
];

/** The questions on the prices page. `agencies` are the monthly plans on sale; `yearly` is whether any has a yearly price. */
export const priceFaq = (trial: Limits, agencies: PlanDef[], yearly: boolean): QA[] => [
  { q: 'What exactly costs money?', a: `An email the AI wrote, when it is sent: ${creditMoney(CREDIT.email)}. A follow-up is an email too. Finding people, checking their addresses and writing are in that price. Reply drafts are free up to ${CREDIT.freeReplies} a month, then ${creditMoney(CREDIT.price.ai_requests!)} each. If the receiving mail server refuses an email, you get the money back.` },
  { q: 'Can it spend more than I meant to?', a: `No. You add credit before you use it, from ${creditMoney(CREDIT.packs[0])}, and nothing is taken from your card by itself. You also set the most it may spend in a day. When either runs out, emails wait.` },
  { q: 'How does the free start work?', a: `The first 7 days are free: up to ${n(trial.prospects_found)} businesses found and ${n(trial.ai_emails)} emails written. Then choose pay as you go and take ${creditMoney(FREE_START.credits)} of free credit, once for each business. It lasts ${FREE_START.days} days, spends up to ${creditMoney(FREE_START.perDay)} a day and finds up to ${n(FREE_START.prospects)} businesses until you first add credit. No card is asked for.` },
  { q: 'How are the agency plans billed?', a: `${agencies.map(p => `${p.name} is $${dollars(p.monthlyCents)} a month`).join(' and ')}${yearly ? ', or ten months’ price for a year' : ''}, in US dollars. The first charge is when you choose the plan, and it renews until you cancel. Taxes, if any apply, are shown at checkout.` },
  { q: 'Can I cancel?', a: 'Yes, in Plan & billing. Pay as you go has nothing to cancel: stop using it and nothing more is spent. Your records stay yours and you can download them.' },
  { q: 'I already have an older plan. Does anything change?', a: 'No. You keep your price and what it includes for as long as you stay subscribed.' },
  { q: 'Who sees my card?', a: 'Nobody here. You pay on the payment provider’s own secure page; we never see or store your card.' },
];
