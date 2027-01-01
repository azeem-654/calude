/**
 * The rules of automatic management (docs/CLIENT-FINDER-PLAN.md §7 step 6).
 * No database and no clock in here: the browser reads its types and words, and
 * test:manageplan its numbers.
 *
 * ── What it may do, and never does ──
 *
 * It divides the emails the customer allowed for a day among the campaigns
 * that are sending, chooses between two ways to open an email, and pauses a
 * campaign. It never approves a person, never raises a limit, never starts
 * anything, and never restarts what it or the customer paused. What would need
 * one of those is a suggestion with a button (`suggest`).
 *
 * ── Few emails prove nothing ──
 *
 * One interested person among fifty is luck as often as not. So every result
 * is pulled towards the average of all campaigns as if that many more people
 * had been written to (`PULL`), and a young campaign keeps an even share.
 */

/** People count after this many days: an answer needs time, and so does a follow-up. */
export const RIPE_DAYS = 5;
/** Written to long enough ago, in all campaigns together, before emails are moved. */
export const LEARN = 50;
const PULL = 150;
/** What a campaign keeps, of an even share, so that it can still prove itself. */
const KEEP = 0.2;
/** Nobody interested, nobody asking, after this many people. At one in seventy, which is usual, that happens once in twenty. */
export const NOTHING_AFTER = 200;
export const DEAD_MIN = 5, DEAD_SHARE = 0.1;
/** People for each way to open before one is called better. */
export const STYLE_MIN = 60;
export const MAX_DAY = 2_000;

/** One campaign's people since it was last judged. */
export interface Result { people: number; /** Written to long enough ago. */ ripe: number; bounced: number; /** Interested, of the ripe. */ hot: number; /** Asked something, said later, or named a colleague; of the ripe. */ asked: number; /** Any of these at all, the recent ones too. */ good: number }
export const NO_RESULT: Result = { people: 0, ripe: 0, bounced: 0, hot: 0, asked: 0, good: 0 };
/** A question is half an interested person. */
const worth = (r: Pick<Result, 'hot' | 'asked'>) => r.hot + r.asked / 2;

const many = (n: number, one: string, more: string) => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;
/** Of every hundred people, pulled towards the average. */
function scores(rows: Result[]): number[] {
  const people = rows.reduce((n, r) => n + r.ripe, 0), good = rows.reduce((n, r) => n + worth(r), 0);
  const usual = (good + 1) / (people + 50);
  return rows.map(r => (worth(r) + PULL * usual) / (r.ripe + PULL));
}

export interface Runner { id: string; /** The customer's own limit for it. */ cap: number; /** Emails it has to send today, those gone today included. 0: nothing. */ need: number; result: Result }
export interface Share { share: number; weight: number }
/**
 * The day's emails, divided. Nobody gets more than the customer's own limit
 * for that campaign or than it has to send, and what one cannot use goes to the
 * others. A campaign with nothing to send has no share (-1): one worked out
 * now would hold back people who are approved a minute later.
 */
export function shares(total: number, rows: Runner[]): Map<string, Share> {
  const out = new Map<string, Share>(rows.map(r => [r.id, { share: -1, weight: 1 }]));
  const on = rows.filter(r => r.need > 0);
  if (!on.length || total < 1) return out;
  const learnt = on.reduce((n, r) => n + r.result.ripe, 0) >= LEARN;
  const score = learnt ? scores(on.map(r => r.result)) : on.map(() => 1);
  const all = score.reduce((a, b) => a + b, 0), even = total / on.length;
  const most = on.map(r => Math.max(1, Math.min(r.cap, r.need)));
  const part = score.map(s => Math.max(KEEP / on.length, s / all));
  const got = on.map((_, i) => Math.min(most[i], Math.max(1, Math.floor(even * KEEP))));
  /* One email at a time, to whoever is furthest below its part. A day is two thousand at most. */
  let left = total - got.reduce((a, b) => a + b, 0);
  while (left > 0) {
    let best = -1;
    for (let i = 0; i < on.length; i++) if (got[i] < most[i] && (best < 0 || got[i] / part[i] < got[best] / part[best])) best = i;
    if (best < 0) break;
    got[best]++; left--;
  }
  const mean = part.reduce((a, b) => a + b, 0) / part.length;
  on.forEach((r, i) => out.set(r.id, { share: got[i], weight: Math.round((part[i] / mean) * 100) / 100 }));
  return out;
}
/** Worth telling: a fifth of it, and two emails at least. */
export const moved = (from: number, to: number) => Math.abs(to - from) >= Math.max(2, from * 0.2);
export const resultWords = (r: Result) => (r.ripe ? `${many(r.hot, 'person was', 'people were')} interested${r.asked ? ` and ${r.asked.toLocaleString('en')} wrote back with something else useful` : ''}, of ${r.ripe.toLocaleString('en')} written to` : 'too new to judge');

/** Too many addresses are dead: the list is bad, and every one of them hurts the mailboxes. */
export const deadWhy = (r: Pick<Result, 'people' | 'bounced'>) => (r.bounced >= DEAD_MIN && r.bounced >= r.people * DEAD_SHARE
  ? `${r.bounced} of ${many(r.people, 'email', 'emails')} came back because the address does not exist. That many harms all sending.` : '');
/** Nobody wants it. */
export const nothingWhy = (r: Result) => (r.ripe >= NOTHING_AFTER && !r.good ? `${r.ripe.toLocaleString('en')} people were written to and nobody was interested or asked anything.` : '');

export interface Style { people: number; good: number }
/** How many of a hundred new emails open the second way. Both go on: what is better now need not stay so. */
export function styleB(a: Style, b: Style): 20 | 50 | 80 {
  if (a.people < STYLE_MIN || b.people < STYLE_MIN) return 50;
  const p = (a.good + b.good) / (a.people + b.people), apart = Math.sqrt(p * (1 - p) * (1 / a.people + 1 / b.people));
  const z = apart ? (b.good / b.people - a.good / a.people) / apart : 0;
  /* One chance in twenty of being luck. */
  return z >= 1.65 ? 80 : z <= -1.65 ? 20 : 50;
}
/** Which way the next one opens. Spread evenly, and the same for the same number. */
export const styleOf = (n: number, b: number): 'a' | 'b' => (((n + 1) * b) % 100 < b ? 'b' : 'a');
export const STYLE_WORD = { a: 'something about them', b: 'a question about their problem' } as const;

/* ── What needs the customer ── */

export interface Suggestion { kind: 'raise' | 'more'; campaignId: string; campaign: string; text: string; button: string; /** The new limit a day, or how many people to look for. */ to: number }
export interface Candidate { id: string; name: string; on: boolean; find: boolean; /** Nothing running, and the directory is not used up. */ canFind: boolean; cap: number; need: number; /** Approved and not written to yet. */ left: number; waiting: number; result: Result }
export function suggest(dayCap: number, rows: Candidate[]): Suggestion[] {
  const on = rows.filter(r => r.on), out: Suggestion[] = [];
  const score = scores(on.map(r => r.result)), mean = score.reduce((a, b) => a + b, 0) / (score.length || 1);
  const best = on.map((r, i) => ({ r, s: score[i] })).sort((a, b) => b.s - a.s)[0]?.r;
  if (best && on.length > 1 && worth(best.result) >= 2 && best.result.ripe >= LEARN && Math.max(...score) >= mean * 1.15) {
    const to = Math.min(200, dayCap || 200, Math.ceil((best.cap * 1.5) / 5) * 5);
    if (best.need > best.cap && to > best.cap) out.push({ kind: 'raise', campaignId: best.id, campaign: best.name, to, button: `Allow ${to} a day`, text: `It brings the most interest and could send more, but its own limit is ${best.cap} a day.` });
  }
  for (const r of on) if (r.find && r.canFind && !r.waiting && r.left < r.cap * 2 && !(r.result.ripe >= LEARN && !r.result.good))
    out.push({ kind: 'more', campaignId: r.id, campaign: r.name, to: 50, button: 'Find 50 more', text: r.left ? `${many(r.left, 'person is', 'people are')} left to write to. You approve new ones before they get an email.` : 'Everybody you approved has been written to. You approve new ones before they get an email.' });
  return out.slice(0, 6);
}

/* ── What the browser is given ── */

export interface Did { at: string; kind: 'you' | 'share' | 'pause' | 'style'; campaignId?: string; campaign?: string; text: string }
export interface ManageView {
  auto: boolean; dayCap: number; /** Sent today by all its campaigns. */ today: number;
  log: Did[]; suggestions: Suggestion[];
  styles: { a: Style; b: Style; share: number };
  /** What each campaign's emails cost so far, in credit; null when this plan does not charge for sending. */
  spent: Record<string, number> | null;
  /** Enough people were written to long enough ago to compare campaigns. */
  learnt: boolean;
}
