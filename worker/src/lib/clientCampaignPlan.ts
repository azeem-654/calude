/**
 * The client finder's campaigns, the parts that need no database and no
 * network (docs/CLIENT-FINDER-PLAN.md §7 step 3; the jobs are
 * lib/clientCampaign.ts): what a campaign says, how a change to it is made,
 * described and undone, and who a change turns away. `npm run test:campaignplan`.
 *
 * ── A change is a list of operations ──
 *
 * Whoever asks for it (a box on the page, a sentence in the chat, Undo, "do the
 * same in the others"), a change is `Op[]`: what goes in, what comes out, what
 * a field becomes and what it was. So each can be listed in words, turned round,
 * and applied to another campaign that has different lists.
 */
import { NO_MAILS, cleanSending, type MailCounts } from './sendNetworkPlan';
import { apartPlaces, coveredBy, placeLabel, type Email, type GroupCount, type Look, type PlaceChoice, type Size } from './clientSetupPlan';

export interface Brief {
  /** What this campaign offers, and the problem it solves for them. */
  offer: string; problem: string;
  places: PlaceChoice[];
  /** What a business directory files them under. */
  trades: string[];
  must: string[]; not: string[];
  /** Businesses that would be ideal, as an example to the search. */
  examples: string[];
  /** Businesses never to write to. */
  never: string[];
  size: Size;
  /** The jobs of the people to write to there, the best first. Empty: worked out from the offer (lib/people.ts). */
  roles: string[];
  /** any: the company's own address when nobody is found there. person: only people with a work address of their own. */
  reach: Reach;
  /** A booking page or website to point to. */
  link: string;
}
export type Reach = 'any' | 'person';
export const NO_BRIEF: Brief = { offer: '', problem: '', places: [], trades: [], must: [], not: [], examples: [], never: [], size: 'any', roles: [], reach: 'any', link: '' };

const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, n);
const LISTS = { trades: [60, 8], roles: [60, 6], must: [160, 10], not: [160, 10], examples: [120, 10], never: [120, 60] } as const;
const WORDS = { offer: 400, problem: 400, link: 300 } as const;
export type ListField = keyof typeof LISTS;
export type WordField = keyof typeof WORDS;
const isList = (k: string): k is ListField => k in LISTS;
const isWord = (k: string): k is WordField => k in WORDS;
type Choice = 'size' | 'reach';
const isChoice = (k: string): k is Choice => k === 'size' || k === 'reach';
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export type Op =
  | { field: 'places'; add: PlaceChoice[]; out: PlaceChoice[] }
  | { field: ListField; add: string[]; out: string[] }
  | { field: WordField | Choice; to: string; was: string };

/** The brief as it is stored or sent, each field clipped to its shape. */
export function cleanBrief(raw: unknown): Brief {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const b = structuredClone(NO_BRIEF);
  for (const k of Object.keys(LISTS) as ListField[]) {
    const [each, max] = LISTS[k];
    const seen: string[] = [];
    for (const x of Array.isArray(d[k]) ? d[k] as unknown[] : []) { const t = clip(x, each); if (t && !seen.some(s => same(s, t))) seen.push(t); }
    b[k] = seen.slice(0, max);
  }
  for (const k of Object.keys(WORDS) as WordField[]) b[k] = clip(d[k], WORDS[k]);
  b.size = d.size === 'small' || d.size === 'large' ? d.size : 'any';
  b.reach = d.reach === 'person' ? 'person' : 'any';
  b.places = (Array.isArray(d.places) ? d.places : []).map(p => {
    const x = (p ?? {}) as Record<string, unknown>;
    return { name: clip(x.name, 120), cc: /^[A-Z]{2}$/.test(String(x.cc)) ? String(x.cc) : '', wider: clip(x.wider, 120), ...(x.why ? { why: clip(x.why, 240) } : {}) };
  }).filter((p, i, all) => p.name && p.cc && all.findIndex(q => q.name === p.name) === i).slice(0, 20);
  return b;
}

/** What is different between the brief and the fields that were sent. Fields that were not sent are not changes. */
export function changesTo(b: Brief, patch: Record<string, unknown>): Op[] {
  const next = cleanBrief({ ...b, ...patch });
  const ops: Op[] = [];
  for (const k of Object.keys(patch)) {
    if (isList(k)) ops.push({ field: k, add: next[k].filter(x => !b[k].some(y => same(x, y))), out: b[k].filter(x => !next[k].some(y => same(x, y))) });
    else if (k === 'places') ops.push({ field: 'places', add: next.places.filter(x => !b.places.some(y => y.name === x.name)), out: b.places.filter(x => !next.places.some(y => y.name === x.name)) });
    else if (isWord(k) || isChoice(k)) ops.push({ field: k, to: next[k], was: b[k] });
  }
  return real(b, ops);
}

/** Only what would really change this brief: adding what is there, or taking out what is not, is nothing. */
export function real(b: Brief, ops: Op[]): Op[] {
  const out: Op[] = [];
  for (const o of ops) {
    if (o.field === 'places') {
      const add = o.add.filter(x => !b.places.some(y => y.name === x.name)), gone = b.places.filter(x => o.out.some(y => y.name === x.name));
      if (add.length || gone.length) out.push({ field: 'places', add, out: gone });
    } else if (isList(o.field) && 'add' in o) {
      const k = o.field, was = b[k];
      const add = (o.add as string[]).filter(x => !was.some(y => same(x, y))), gone = was.filter(x => (o.out as string[]).some(y => same(x, y)));
      if (add.length || gone.length) out.push({ field: k, add, out: gone });
    } else if ('to' in o) {
      if (b[o.field] !== o.to) out.push({ field: o.field, to: o.to, was: b[o.field] });
    }
  }
  return out;
}

export function apply(b: Brief, ops: Op[]): Brief {
  const n = structuredClone(b) as Brief & Record<string, unknown>;
  for (const o of ops) {
    if (o.field === 'places') n.places = apartPlaces([...n.places.filter(x => !o.out.some(y => y.name === x.name)), ...o.add]);
    else if ('add' in o) n[o.field] = [...n[o.field].filter(x => !(o.out as string[]).some(y => same(x, y))), ...(o.add as string[])];
    else (n as Record<string, unknown>)[o.field] = o.to;
  }
  return cleanBrief(n);
}

/** The same change the other way round. */
export const undo = (ops: Op[]): Op[] => ops.map(o => ('to' in o ? { field: o.field, to: o.was, was: o.to } : { ...o, add: o.out, out: o.add }) as Op);

/**
 * A place somebody asks for replaces the wider one around it: "only Austin",
 * with all of Texas chosen, must not go on looking in Texas.
 */
export function narrower(b: Brief, add: PlaceChoice[]): PlaceChoice[] {
  return b.places.filter(p => add.some(a => a.name !== p.name && coveredBy([p], a.name)));
}

const SIZE: Record<Size, string> = { any: 'any size', small: 'small and independent', large: 'larger companies' };
const REACH: Record<Reach, string> = { any: 'A named person, or the company\'s own address when nobody is found', person: 'Only people with a work address of their own' };
const TITLE: Record<ListField, [string, string]> = {
  roles: ['Write to this job', 'Stop writing to this job'],
  trades: ['Look for', 'Stop looking for'], must: ['New rule, must be', 'Rule taken off, must be'], not: ['New rule, must not be', 'Rule taken off, must not be'],
  examples: ['Example added', 'Example removed'], never: ['Never write to', 'May be written to again'],
};
/** What changed, a line each, as the customer reads it. */
export function inWords(ops: Op[]): string[] {
  return ops.flatMap(o => {
    if (o.field === 'places') return [...o.add.map(p => `Look in ${placeLabel(p.name)}`), ...o.out.map(p => `Stop looking in ${placeLabel(p.name)}`)];
    if ('add' in o) { const [yes, no] = TITLE[o.field]; return [...(o.add as string[]).map(x => `${yes}: ${x}`), ...(o.out as string[]).map(x => `${no}: ${x}`)]; }
    if (o.field === 'size') return [`Size: ${SIZE[o.to as Size] ?? o.to}`];
    if (o.field === 'reach') return [`Who gets it: ${REACH[o.to as Reach] ?? o.to}`];
    return [`${o.field === 'offer' ? 'What you offer' : o.field === 'problem' ? 'The problem you solve' : 'Link'}: ${o.to || 'taken out'}`];
  });
}

/* ── Who a change turns away ── */

export interface Effect {
  /** Another search is needed: different places or kinds, or a rule that let nobody through is gone. */
  search: boolean;
  /** Those waiting must be looked at again with the new rules. */
  recheck: boolean;
  /** Another person is wanted at each: who it is to be is looked up again for those waiting. */
  people: boolean;
  /** Those without an address of their own are no longer wanted. */
  named: boolean;
  /** Was this one found somewhere, or as something, no longer asked for? By the search that found it, "trade|place". */
  drops: (query: string) => boolean;
}
export function effect(before: Brief, ops: Op[]): Effect {
  const after = apply(before, ops);
  const lower = (l: string[]) => new Set(l.map(x => x.toLowerCase()));
  const keptTrades = lower(after.trades);
  const goneTrades = new Set([...lower(before.trades)].filter(t => !keptTrades.has(t)));
  /* Taken out because a wider one now covers it: everybody found there still counts. */
  const gonePlaces = lower(before.places.map(p => p.name).filter(n => !coveredBy(after.places, n)));
  const added = (f: ListField) => ops.some(o => o.field === f && 'add' in o && o.add.length > 0), taken = (f: ListField) => ops.some(o => o.field === f && 'add' in o && o.out.length > 0);
  const sized = ops.some(o => o.field === 'size'), reached = ops.some(o => o.field === 'reach');
  return {
    search: ops.some(o => o.field === 'places') || added('trades') || taken('trades') || taken('must') || taken('not') || taken('never') || sized || (reached && after.reach === 'any'),
    recheck: added('must') || added('not') || added('never') || (sized && after.size !== 'any'),
    people: added('roles') || taken('roles'),
    named: reached && after.reach === 'person',
    drops: query => { const at = query.toLowerCase().indexOf('|'); return at > 0 && (goneTrades.has(query.slice(0, at).toLowerCase()) || gonePlaces.has(query.slice(at + 1).toLowerCase())); },
  };
}

/* ── What is stored ── */

export type Job = '' | 'draft' | 'count' | 'find' | 'check' | 'who' | 'reword' | 'recheck' | 'mail' | 'write';
export interface Tally { looked: number; same: number; dead: number; notfit: number; stopped: number; /** Found with a work address of their own; a best guess at their address, built from how the company writes them and confirmed by the first send; a name, but the company's address; no name at all; and left out because nobody could be written to. */ own: number; guess: number; named: number; shared: number; nobody: number }
export interface Work {
  /** What the customer typed for a new campaign's place, until it is drafted. */
  placeTyped?: string;
  /** A place that was named and could not be found. */
  lost?: string;
  count?: GroupCount | null;
  /** Businesses with a website and no address are read too: somebody can find the person there (lib/people.ts `canFindPeople`). */
  sites?: boolean;
  /** Why fewer people were looked up than there are: today's limit, or our supplier. */
  whoNote?: '' | 'limit' | 'supplier';
  look?: Look;
  tally?: Tally;
  /** Read since the last time people were asked for: the search stops and says so rather than read for ever. */
  round?: { judged: number; kept: number; searches?: number };
  tired?: boolean;
  /** The kinds searched for were reworded by itself, once. */
  reworded?: string[];
  /** …to a broader kind than they asked for, so each one found has to show it is the right sort. */
  broad?: boolean;
  /** Turned away last, with the reason, so the customer can see what the rules do. */
  away?: { name: string; why: string }[];
  email?: (Email & { key: string }) | null;
  writeFor?: string; emailNote?: string;
  /** Why no example could be written. The people found are still there to approve. */
  emailFailed?: string;
}
export interface Said { id: string; at: string; by: 'you' | 'us'; text: string; ops?: Op[]; undone?: boolean; /** Waiting for a yes: it would turn this many people away. */ ask?: number; refused?: boolean }
export interface CampaignRow {
  id: string; account_id: string; project_id: string; user_email: string; name: string; kind: 'find' | 'import'; status: 'on' | 'stopped';
  brief: string; work: string; log: string; want: number; job: Job; run: number; tries: number; failed: string;
  lease_until: string; seen_at: string; told_at: string; created_at: string; updated_at: string;
  sending: string; send_on: number; send_why: string; /** Automatic management (lib/clientManage.ts). */ share: number; weight: number; held: number; paused_why: string; judged_from: string;
}
/** checking: looked at again by new rules. finding: fits, and the right person there is being looked for. */
export interface Counts { checking: number; finding: number; waiting: number; approved: number; no: number }
export const NO_COUNTS: Counts = { checking: 0, finding: 0, waiting: 0, approved: 0, no: 0 };

/** People at a time, and the most one campaign holds. */
export const ROUND = 50;
export const MOST = 1_000;
/** Read in one round before it stops and says how few fit. */
export const ROUND_READS = 150;
/** The same for pages of the directory, when nearly everybody on them is known already. */
export const ROUND_SEARCHES = 60;
/** Rows of a customer's own list, and how many travel at once. */
export const IMPORT_MOST = 5_000;
export const IMPORT_CHUNK = 500;

export const emailKey = (b: Brief) => JSON.stringify([b.offer, b.problem]);

/** The next piece of work, from how things stand. '' when it is the customer's turn. */
export function nextJob(kind: 'find' | 'import', b: Brief, w: Work, c: Counts, want: number): Job {
  const have = c.waiting + c.approved + c.checking + c.finding;
  const there = (w.count?.emails ?? 0) + (w.sites ? w.count?.websites ?? 0 : 0);
  const people = c.waiting + c.approved > 0;
  /* Somebody pressed "Write to this one" and is looking at the box. */
  if (w.writeFor && people) return 'write';
  const write: Job = people && w.email === undefined ? 'write' : '';
  if (kind === 'import') return c.checking ? 'mail' : write;
  if (c.checking) return 'recheck';
  /* Before the next ones are looked for: who was found is shown a handful at a time. */
  if (c.finding) return 'who';
  if (!b.places.length || !b.trades.length) return '';
  if (!w.count) return 'count';
  /* None under these names: once, the broader kind they may be filed under ("Flour mills" in Punjab: none, 2027-01-01). */
  if (!there) return w.reworded ? write : 'reword';
  if (have >= want || w.tired) return write;
  if (w.look?.pool.length) return 'check';
  return w.look?.dry ? write : 'find';
}

/** Few enough pass that the kinds searched for are probably the wrong ones. Once: a second rewording would be guessing. */
export const shouldReword = (w: Work): boolean => !w.reworded && (w.round?.judged ?? 0) >= 10 && (w.round?.kept ?? 0) / (w.round?.judged || 1) < 0.34;

export type State = 'working' | 'failed' | 'stopped' | 'needs' | 'review' | 'approved' | 'empty';
export function stateOf(v: { status: string; job: string; failed: string; counts: Counts; needs: string }): State {
  if (v.status === 'stopped') return 'stopped';
  if (v.failed) return 'failed';
  if (v.job) return 'working';
  if (v.counts.waiting) return 'review';
  if (v.counts.approved) return 'approved';
  return v.needs ? 'needs' : 'empty';
}

/* ── A customer's own list ── */

export interface ImportRow { email: string; company: string; person: string; role: string; website: string; phone: string }
const MAIL = /^[^\s@"'<>(),;:]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
/** Rows that can be written to, one of each address, and how many were not. */
export function cleanRows(raw: unknown): { rows: ImportRow[]; bad: number; twice: number } {
  const rows: ImportRow[] = [];
  const seen = new Set<string>();
  let bad = 0, twice = 0;
  for (const r of (Array.isArray(raw) ? raw : []).slice(0, IMPORT_CHUNK)) {
    const x = (r ?? {}) as Record<string, unknown>;
    const email = clip(x.email, 200).toLowerCase().replace(/^mailto:/, '');
    if (!MAIL.test(email)) { bad++; continue; }
    if (seen.has(email)) { twice++; continue; }
    seen.add(email);
    const person = clip(x.person, 120);
    rows.push({ email, person, role: clip(x.role, 80), company: clip(x.company, 160) || person || email.split('@')[1], website: /^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(clip(x.website, 300)) ? clip(x.website, 300) : '', phone: clip(x.phone, 40) });
  }
  return { rows, bad, twice };
}

/* ── What the browser is given ── */

const parse = <T>(s: string, or: T): T => { try { return JSON.parse(s) as T; } catch { return or; } };
export const NO_TALLY: Tally = { looked: 0, same: 0, dead: 0, notfit: 0, stopped: 0, own: 0, guess: 0, named: 0, shared: 0, nobody: 0 };

export function campaignView(r: CampaignRow, counts: Counts, mails: MailCounts = NO_MAILS) {
  const brief = cleanBrief(parse(r.brief, {}));
  const w = parse<Work>(r.work, {});
  const needs = r.kind === 'import' || r.job ? '' : !brief.places.length ? 'places' : !brief.trades.length ? 'trades' : '';
  const v = { status: r.status, job: r.job, failed: r.failed, counts, needs };
  return {
    id: r.id, projectId: r.project_id, name: r.name, kind: r.kind, want: r.want, createdAt: r.created_at, updatedAt: r.updated_at, run: r.run,
    ...v, state: stateOf(v), brief,
    found: w.count ?? null, sites: !!w.sites, whoNote: w.whoNote ?? '', lost: w.lost ?? '', tally: { ...NO_TALLY, ...w.tally }, tired: !!w.tired, dry: !!w.look?.dry && !w.look.pool.length, reworded: w.reworded ?? [], away: w.away ?? [],
    emailFailed: w.emailFailed ?? '',
    sending: cleanSending(parse(r.sending, {})), sendOn: !!r.send_on && !r.held, sendWhy: r.send_why, mails,
    /** Paused together with the others. */ held: !!r.send_on && !!r.held, /** Why we paused it; '' when we did not. */ pausedWhy: r.send_on ? '' : r.paused_why, /** Emails a day automatic management gives it; -1 when only its own limit counts. */ share: r.share,
    email: w.email ? { ...w.email, old: w.email.key !== emailKey(brief) } : null,
  };
}
export type CampaignView = ReturnType<typeof campaignView>;
