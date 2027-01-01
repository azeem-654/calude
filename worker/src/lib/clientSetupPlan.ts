/**
 * The client finder's set-up, the parts that need no database and no network
 * (docs/CLIENT-FINDER-PLAN.md §5a; the jobs are lib/clientSetup.ts), so what
 * is kept, thrown away and chosen can be tested on its own
 * (`npm run test:setupplan`).
 */

/* ── What is stored ── */

export interface PlaceChoice { name: string; cc: string; wider: string; why?: string }
export type Size = 'any' | 'small' | 'large';

/** What the customer said. Missing means "not answered yet": the screen shows what we found instead. */
export interface Answers {
  name?: string;
  what?: string;
  services?: string[];
  /** The service to sell first. */
  first?: string;
  /** A small PNG as a data address, 'none' when they took it off, missing when nobody looked yet. */
  logo?: string;
  /** Businesses never to write to: like theirs, or named by them. */
  rivals?: string[];
  places?: PlaceChoice[];
  size?: Size;
  /** Ids of the chosen buyer groups. */
  picked?: string[];
  /** Ref → whether the customer called it a good fit, and what they said. */
  fit?: Record<string, 'good' | 'bad'>;
  why?: Record<string, string>;
  /** The business the example email is for, and what to change about the email. */
  writeFor?: string;
  emailNote?: string;
}

export interface PageRead { url: string; title: string; ok: boolean; error: string }
export interface About { name: string; what: string; services: string[]; first: string; firstWhy: string; trade: string; customers: string; places: PlaceChoice[]; lost: string[] }
export interface GroupCount { emails: number; websites: number; more: boolean; trades: string[] }
export interface Group { id: string; title: string; who: string; why: string; fit: number; trades: string[]; count: GroupCount | null; own?: boolean }
export interface Lead {
  ref: string; name: string; email: string; phone: string; website: string; address: string; category: string; country: string;
  group: string; about: string; why: string; emailStatus: string; query: string;
}
export interface Look {
  /** For each search (`searchesFor`), the page to go on from: '' is the first, 'x' is read to the end. */
  tokens: string[]; searches: number;
  /** Everybody looked at, so nobody is looked at twice. */
  refs: string[];
  pool: Lead[]; list: Lead[]; rounds: number;
  removed: { same: number; dead: number; notfit: { name: string; why: string }[] };
  /** Nothing further to search. */
  dry: boolean;
}
export interface Email { ref: string; to: string; subject: string; body: string; from: string; known: string }

export interface Found {
  pages?: PageRead[];
  /** The words read, until they have been understood. */
  text?: string;
  site?: string;
  about?: About;
  near?: { place: string; list: { name: string; website: string }[] };
  groups?: Group[];
  /** What the groups and the first look were made for, so going back and forward does no work twice. */
  groupsFor?: string;
  look?: Look;
  lookFor?: string;
  email?: Email | null;
}

/* ── The customer's answers, taken in ── */

const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, n);
const para = (v: unknown, n: number) => String(v ?? '').replace(/\r/g, '').replace(/[^\P{Cc}\n]+/gu, ' ').trim().slice(0, n);
const lines = (v: unknown, each: number, max: number) =>
  [...new Set((Array.isArray(v) ? v : []).map(x => clip(x, each)).filter(Boolean))].slice(0, max);
const REF = /^[A-Za-z0-9:_/.-]{1,120}$/;
const LOGO = /^data:image\/png;base64,[A-Za-z0-9+/=]{20,210000}$/;

/** Only the fields that were sent, each clipped to its shape. Unknown ones are dropped. */
/**
 * What an AI said, as the shape it was asked for, or null. Asked for
 * {"out":[…]} about a short list it may send the bare list, and one quote mark
 * out of place made eleven good verdicts unreadable with the twelfth
 * (2027-01-01, on testing): so each entry is read by itself as a last resort.
 */
export function answerOf<T>(text: string): T | null {
  const t = text.replace(/```(?:json)?/gi, '').trim();
  const from = t.search(/[[{]/);
  if (from < 0) return null;
  const end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  let v: unknown = null;
  try { v = JSON.parse(t.slice(from, end + 1).replace(/,\s*([}\]])/g, '$1')); } catch { /* read piece by piece below */ }
  if (v && !Array.isArray(v)) return v as T;
  if (!v) {
    v = (t.match(/\{[^{}]*\}/g) ?? []).flatMap(x => { try { return [JSON.parse(x) as unknown]; } catch { return []; } });
  }
  const all = v as unknown[];
  const verdicts = all.filter(x => !!x && typeof x === 'object' && 'i' in x);
  if (verdicts.length) return { out: verdicts } as T;
  return all.length === 1 && !!all[0] && typeof all[0] === 'object' ? all[0] as T : null;
}

export function cleanAnswers(raw: unknown): Answers {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const a: Answers = {};
  if ('name' in d) a.name = clip(d.name, 120);
  if ('what' in d) a.what = para(d.what, 1200);
  if ('services' in d) a.services = lines(d.services, 90, 14);
  if ('first' in d) a.first = clip(d.first, 90);
  if ('logo' in d) a.logo = d.logo === 'none' || LOGO.test(String(d.logo)) ? String(d.logo) : '';
  if ('rivals' in d) a.rivals = lines(d.rivals, 120, 20);
  if ('places' in d) {
    a.places = (Array.isArray(d.places) ? d.places : []).slice(0, 12).map(p => {
      const x = (p ?? {}) as Record<string, unknown>;
      return { name: clip(x.name, 120), cc: /^[A-Z]{2}$/.test(String(x.cc)) ? String(x.cc) : '', wider: clip(x.wider, 120), ...(x.why ? { why: clip(x.why, 240) } : {}) };
    }).filter((p, i, all) => p.name && p.cc && all.findIndex(q => q.name === p.name) === i);
  }
  if ('size' in d) a.size = d.size === 'small' || d.size === 'large' ? d.size : 'any';
  if ('picked' in d) a.picked = lines(d.picked, 40, 8);
  const refs = (v: unknown) => Object.entries((v && typeof v === 'object' ? v : {}) as Record<string, unknown>).filter(([k]) => REF.test(k)).slice(0, 80);
  if ('fit' in d) a.fit = Object.fromEntries(refs(d.fit).filter(([, v]) => v === 'good' || v === 'bad')) as Answers['fit'];
  if ('why' in d) a.why = Object.fromEntries(refs(d.why).map(([k, v]) => [k, clip(v, 200)]).filter(([, v]) => v));
  if ('writeFor' in d) a.writeFor = REF.test(String(d.writeFor)) ? String(d.writeFor) : '';
  if ('emailNote' in d) a.emailNote = clip(d.emailNote, 300);
  return a;
}

/** The business as it stands: the customer's words, and ours where they have not said. */
export function business(a: Answers, f: Pick<Found, 'about' | 'near'>) {
  const b = f.about;
  const services = a.services ?? b?.services ?? [];
  const first = a.first ?? b?.first ?? '';
  return {
    name: a.name ?? b?.name ?? '', what: a.what ?? b?.what ?? '', services,
    first: services.includes(first) ? first : services[0] ?? '',
    rivals: a.rivals ?? f.near?.list.map(x => x.name) ?? [],
    places: a.places ?? b?.places ?? [], size: a.size ?? 'any' as Size,
    trade: b?.trade ?? '', customers: b?.customers ?? '',
  };
}

const same = (o: unknown) => JSON.stringify(o);
/** Changes when the buyer groups would. */
export const groupsKey = (a: Answers, f: Found) => {
  const b = business(a, f);
  return same([b.name, b.what, b.first, b.places.map(p => p.name), b.size]);
};
/** Changes when the first look would. */
export const lookKey = (a: Answers, f: Found) => same([groupsKey(a, f), [...(a.picked ?? [])].sort(), business(a, f).rivals]);

/* ── Which pages of a website to read ── */

const WORTH: [RegExp, number][] = [
  [/service|product|solution|what[-_ ]we[-_ ]do|treatment|menu|shop|catalog|offer/, 5], [/pric|package|plans|rates/, 4],
  [/area|location|coverage|where|branch/, 4], [/about|who[-_ ]we|our[-_ ]story|company|team/, 3], [/contact|find[-_ ]us/, 2], [/industr|clients|customers|case|work|project/, 2],
];
/** The pages that say what a business sells and where, best first. Same site only. */
export function pagesToRead(html: string, base: string, max = 4): string[] {
  let home: URL;
  try { home = new URL(base); } catch { return []; }
  const seen = new Map<string, { url: string; score: number }>();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,160}?)<\/a>/gi)) {
    let u: URL;
    try { u = new URL(m[1].trim(), home); } catch { continue; }
    if (u.origin !== home.origin || !/^https?:$/.test(u.protocol) || /\.(pdf|jpe?g|png|gif|svg|webp|zip|docx?|xml)$/i.test(u.pathname)) continue;
    const path = u.pathname.replace(/\/+$/, '');
    if (!path || path === home.pathname.replace(/\/+$/, '') || /login|cart|account|privacy|terms|cookie|career|blog\/|news\//i.test(path)) continue;
    const words = `${path} ${m[2].replace(/<[^>]+>/g, ' ')}`.toLowerCase();
    const score = Math.max(0, ...WORTH.filter(([re]) => re.test(words)).map(([, n]) => n)) - path.split('/').length * 0.4;
    const had = seen.get(path);
    if (score > 0 && (!had || had.score < score)) seen.set(path, { url: `${u.origin}${u.pathname}`, score });
  }
  return [...seen.values()].sort((x, y) => y.score - x.score).slice(0, max).map(x => x.url);
}

/* ── One company, once ── */

const FREE_MAIL = /^(gmail|googlemail|yahoo|hotmail|outlook|live|aol|icloud|gmx|proton|protonmail|btinternet|comcast|msn|mail|yandex)\./;
const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(ltd|limited|llc|inc|plc|co|corp|gmbh|pvt|private|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
const hostOf = (s: string) => { try { return new URL(/^https?:/i.test(s) ? s : `https://${s}`).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };

/** Everything a business is known by. Two that share one are the same company: a chain counts once. */
export function companyKeys(p: { name: string; email: string; website: string }): string[] {
  const mail = p.email.split('@')[1]?.toLowerCase() ?? '';
  const web = p.website ? hostOf(p.website) : '';
  const n = plain(p.name);
  return [p.email.toLowerCase(), mail && !FREE_MAIL.test(mail) ? `d:${mail}` : '', web && !/facebook|instagram|linktr|google|wixsite|yelp/.test(web) ? `d:${web}` : '', n ? `n:${n}` : ''].filter(Boolean);
}

/** A page about a business on somebody else's directory is not its website, and what it says is not about them alone. */
export const ownSite = (url: string): string => (/(^|\.)(phonebook|yellowpages|yell|yelp|cylex|hotfrog|businesslist|justdial|indiamart|tripadvisor)\./.test(hostOf(url)) ? '' : url);

/* ── Places ── */

const inside = (a: string, b: string) => a !== b && a.endsWith(`, ${b}`);
/** One of each, and none that another already covers: with all of Pakistan chosen, Lahore adds nobody. */
export function apartPlaces(places: PlaceChoice[]): PlaceChoice[] {
  const one = places.filter((p, i) => places.findIndex(q => q.name === p.name) === i);
  return one.filter(p => !one.some(q => inside(p.name, q.name)));
}
/** The place already chosen that covers this one. */
export const coveredBy = (places: PlaceChoice[], name: string): string => places.find(p => p.name === name || inside(name, p.name))?.name ?? '';
/** As it is read out: "Lahore, Pakistan" when the index writes the province only in its own script. The whole name stays the key. */
export function placeLabel(name: string): string {
  const parts = name.split(', ');
  return parts.filter((p, i) => i === 0 || i === parts.length - 1 || /\p{Script=Latin}/u.test(p)).join(', ');
}

const SHORT: [RegExp, string][] = [[/\bU\.?K\.?(?![A-Za-z])/g, 'United Kingdom'], [/\bU\.?S\.?A\.?(?![A-Za-z])/g, 'United States'], [/\bU\.?A\.?E\.?(?![A-Za-z])/g, 'United Arab Emirates']];
/** The country a text names most often, or ''. */
export function countryNamed(text: string): string {
  const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const count = new Map<string, number>();
  const add = (n: string, k: number) => { if (k) count.set(n, (count.get(n) ?? 0) + k); };
  for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) {
    const cc = String.fromCharCode(a, b);
    const n = /^(EU|EZ|UN|XA|XB|ZZ)$/.test(cc) ? undefined : names.of(cc);
    /* Old codes give today's name a second time. */
    if (n && !count.has(n) && text.includes(n)) add(n, text.split(n).length - 1);
  }
  for (const [re, n] of SHORT) add(n, text.match(re)?.length ?? 0);
  return [...count].sort((x, y) => y[1] - x[1])[0]?.[0] ?? '';
}

/** Is this one of the businesses never to write to? By name, or by an address somebody typed. */
export function isRival(p: { name: string; email: string; website: string }, rivals: string[], own: { name: string; site: string }): boolean {
  const keys = new Set(companyKeys(p));
  const names = [own.name, ...rivals].map(plain).filter(n => n.length > 2);
  if (names.some(n => keys.has(`n:${n}`))) return true;
  return [own.site, ...rivals].filter(r => /\.[a-z]{2,}/i.test(r) && !/\s/.test(r)).map(hostOf).some(h => h && keys.has(`d:${h}`));
}

/* ── Buyer groups ── */

/** Fewer than this many addresses is too few to run on; the screen says the number and offers to look wider. */
export const FEW = 40;

/** Best first: the ones we can write to, by fit, then by how many there are. */
export function rankGroups(groups: Group[]): Group[] {
  const size = (g: Group) => (g.count?.emails ?? 0);
  return [...groups].sort((a, z) => Number(size(z) > 0) - Number(size(a) > 0) || z.fit - a.fit || size(z) - size(a));
}
/** The one switched on to begin with: the best fit that has enough people, else the best fit that has anybody. */
export function bestGroup(groups: Group[]): string {
  const r = rankGroups(groups);
  return (r.find(g => (g.count?.emails ?? 0) >= FEW) ?? r.find(g => (g.count?.emails ?? 0) > 0))?.id ?? '';
}

/** Every search the first look may run: each group in turn, so two chosen groups are both in the list. */
export function searchesFor(groups: Group[], places: { name: string }[]): { group: string; trade: string; place: string }[] {
  const out: { group: string; trade: string; place: string }[] = [];
  const most = Math.max(0, ...groups.map(g => g.count?.trades.length ?? 0));
  for (let t = 0; t < most; t++) for (const p of places) for (const g of groups) {
    const trade = g.count?.trades[t];
    if (trade) out.push({ group: g.id, trade, place: p.name });
  }
  return out;
}

export const LIST_SIZE = 10;
/** Enough to choose ten from, and to replace what the customer turns down. */
export const POOL_SIZE = 36;
export const newLook = (): Look => ({ tokens: [], searches: 0, refs: [], pool: [], list: [], rounds: 0, removed: { same: 0, dead: 0, notfit: [] }, dry: false });

/**
 * Look again after "Not a fit": those marked bad go, the rest stay, and the
 * same number of new ones is found. What was turned down stays known, so it
 * cannot come back.
 */
export function lookAgain(look: Look, fit: Answers['fit']): Look {
  return { ...look, list: look.list.filter(l => fit?.[l.ref] !== 'bad'), rounds: 0 };
}

/* ── The stored row, and what the browser is given of it ── */

export type Job = '' | 'read' | 'understand' | 'near' | 'groups' | 'count' | 'find' | 'check' | 'write';

export interface SetupRow {
  id: string; account_id: string; user_email: string; status: string; screen: number;
  source: string; answers: string; found: string; job: Job; run: number; tries: number; failed: string;
  lease_until: string; seen_at: string; told_at: string; project_id: string; created_at: string; updated_at: string;
}
export interface Source { website?: string; name?: string; town?: string; words?: string }

export const parse = <T>(s: string, or: T): T => { try { return JSON.parse(s) as T; } catch { return or; } };

export function setupView(row: SetupRow) {
  const { look, ...found } = parse<Found>(row.found, {});
  delete found.text;
  const answers = parse<Answers>(row.answers, {});
  const source = parse<Source>(row.source, {});
  const have = (found.groups ?? []).filter(g => answers.picked?.includes(g.id)).reduce((n, g) => n + (g.count?.emails ?? 0), 0);
  return {
    id: row.id, status: row.status, screen: row.screen, source, answers,
    job: row.job, failed: row.failed, projectId: row.project_id, updatedAt: row.updated_at,
    title: business(answers, found).name || source.name || (source.website ?? '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, ''),
    business: business(answers, found), few: have < FEW,
    found: {
      ...found, groupsFor: undefined, lookFor: undefined,
      look: look ? { list: look.list, looked: look.refs.length, removed: look.removed, waiting: look.pool.length, dry: look.dry } : undefined,
    },
  };
}
export type SetupView = ReturnType<typeof setupView>;
