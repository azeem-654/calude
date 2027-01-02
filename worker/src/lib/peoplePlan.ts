/**
 * Who to write to at a company: the parts that need no database and no network
 * (docs/CLIENT-FINDER-PLAN.md §7 step 9; the reading and asking is
 * lib/people.ts). `npm run test:peopleplan`.
 *
 * ── Nobody is made up ──
 *
 * A name is used only when it stands on the company's own page beside that job
 * (`proven`), or came from a supplier's record of somebody who works there now
 * (`worksThere`). An address is theirs only when it was published, was confirmed
 * by the supplier, or follows the way this very company writes its addresses AND
 * a mailbox check says it exists (`how: 'pattern'`). When no paid verifier is
 * connected, that same spelling — built from a real address at this same domain —
 * is offered as a best guess (`how: 'guess'`), proven not by a credit but by our
 * own sending: a bounce suppresses it (lib/bounces.ts). A blind first.last with no
 * real address to go on is never guessed. Anything less is the company's shared
 * address, and is called that on the screen.
 */

const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, n);
/** Lower case, no accents, only letters and digits with single spaces. */
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/* ── Jobs ── */

const LEADS: [RegExp, number][] = [
  [/\b(owner|proprietor|founder|cofounder|inhaber(in)?|eigentumer|proprietaire|propietari[oa]|titolare|dono|eigenaar)\b/, 46],
  [/\b(ceo|chief executive|managing director|managing partner|managing member|president|geschaftsfuhrer(in)?|gerant|directeur general|director general|gerente general|amministratore delegato|managing principal)\b/, 44],
  [/\b(coo|cfo|cto|cmo|cio|cpo|chief|general manager|partner|principal)\b/, 40],
  [/\b(vp|vice president|director|directeur|direktor|direttore|head of|head)\b/, 36],
  [/\b(manager|leiter(in)?|gerente|responsable|supervisor|lead|superintendent|administrator)\b/, 30],
];
/** People who do not decide, whatever else their title says. */
const NOT = /\b(former|formerly|ex|retired|late|assistant|intern|internship|trainee|apprentice|student|secretary|receptionist|volunteer|customer|client|freelance|emeritus|non executive|nonexecutive|advisor|adviser|investor)\b/;
/** One job by its several names, so that "Founder" answers to "Owner". */
const SAME = [
  ['owner', 'founder', 'co founder', 'cofounder', 'proprietor', 'inhaber', 'owner operator'],
  ['ceo', 'chief executive', 'chief executive officer', 'managing director', 'president', 'geschaftsfuhrer', 'managing partner', 'general director'],
  ['coo', 'chief operating officer', 'operations director', 'director of operations', 'head of operations', 'vp operations', 'operations manager'],
  ['cfo', 'chief financial officer', 'finance director', 'head of finance', 'finance manager'],
  ['cto', 'chief technology officer', 'it director', 'head of it', 'it manager'],
  ['cmo', 'chief marketing officer', 'marketing director', 'head of marketing', 'marketing manager'],
  ['hr director', 'hr manager', 'head of hr', 'human resources manager', 'human resources director', 'people director'],
  ['purchasing manager', 'procurement manager', 'head of procurement', 'buyer', 'supply chain manager', 'head of purchasing'],
  ['plant manager', 'factory manager', 'works manager', 'production manager', 'manufacturing manager', 'plant director'],
  ['facilities manager', 'facility manager', 'maintenance manager', 'head of maintenance', 'property manager'],
  ['practice manager', 'clinic manager', 'office manager'],
];
const has = (text: string, phrase: string) => ` ${text} `.includes(` ${phrase} `);
const wordsOf = (s: string) => s.split(' ').filter(w => w.length > 1 && !['of', 'the', 'and', 'for', 'de', 'der'].includes(w));

/**
 * How well a job fits the ones asked for, 0 to 100. The first asked for counts
 * most. 0: not somebody to write to about this.
 */
export function jobFit(title: string, roles: string[]): number {
  const t = plain(title);
  if (!t || NOT.test(t)) return 0;
  const tw = new Set(wordsOf(t));
  let best = 0;
  roles.forEach((r, i) => {
    const want = plain(r), first = 100 - Math.min(i, 5) * 6;
    if (!want) return;
    if (has(t, want) || (wordsOf(want).length > 1 && wordsOf(want).every(w => tw.has(w)))) best = Math.max(best, first);
    else if (SAME.some(g => g.some(x => has(want, x)) && g.some(x => has(t, x)))) best = Math.max(best, first - 12);
  });
  return best || (LEADS.find(([re]) => re.test(t))?.[1] ?? 0);
}
/** What a job scores for being in charge of something, when it is none of those asked for. */
export const LEADS_AT_MOST = Math.max(...LEADS.map(([, n]) => n));
/** Below this, the company's own address is a better bet than this person. */
export const FITS = 30;

/** Jobs at the top of any company: asked for when nobody has the ones wanted. */
export const TOP_JOBS = ['Owner', 'Founder', 'Managing Director', 'CEO', 'Chief Executive Officer', 'General Manager', 'President', 'Partner', 'Director'];

/* ── Names ── */

const TITLES = /^(mr|mrs|ms|miss|dr|prof|professor|sir|engr|eng|ing|dipl|mba|phd|msc|haji|hafiz|capt|col|maj|brig|rev|hon)\.?$/i;
export interface Name { first: string; last: string; full: string }
/** "Engr. Ahmed R. Khan, MBA" → Ahmed Khan. Null when it is not a person's name. */
export function nameOf(raw: unknown): Name | null {
  const words = clip(raw, 90).replace(/[,(|].*$/, '').split(' ').filter(w => w && !TITLES.test(w));
  while (words.length && /^(mba|phd|cpa|pe|ca|acca|fca|jr|sr|ii|iii)\.?$/i.test(words[words.length - 1])) words.pop();
  if (words.length < 2 || words.length > 5 || words.some(w => /[\d@/&]/.test(w) || !/\p{L}/u.test(w))) return null;
  if (/\b(team|department|office|sales|support|info|contact|ltd|limited|llc|inc|company|group|services|manager|director|owner)\b/i.test(words.join(' '))) return null;
  /* Shouted in capitals on the page, written as people write it. */
  const write = (w: string) => (w.length > 2 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w);
  const all = words.map(write);
  const last = [...all].reverse().find(w => w.replace(/[^\p{L}]/gu, '').length > 1) ?? '';
  const first = all.find(w => w.replace(/[^\p{L}]/gu, '').length > 1) ?? '';
  if (!last || !first || first === last) return null;
  return { first, last, full: all.join(' ') };
}
export const samePerson = (a: string, b: string) => {
  const x = nameOf(a), y = nameOf(b);
  return !!x && !!y && plain(x.first) === plain(y.first) && plain(x.last) === plain(y.last);
};

/** Does this name stand on the page with this job beside it? What the AI read is believed only then. */
export function proven(name: string, role: string, page: string): boolean {
  const text = ` ${plain(page)} `, n = ` ${plain(name)} `, r = ` ${plain(role)} `;
  if (n.length < 6 || r.length < 4) return false;
  for (let at = text.indexOf(n); at >= 0; at = text.indexOf(n, at + 1)) {
    if (text.slice(Math.max(0, at - 160), at + n.length + 160).includes(r)) return true;
  }
  return false;
}

/* ── Pages ── */

const JOB_WORD = /\b(owner|founder|co-?founder|proprietor|ceo|coo|cfo|cto|chief|director|president|partner|principal|manager|head of|superintendent|supervisor|chairman|chairperson|gesch[äa]ftsf[üu]hr\w*|inhaber\w*|leiter\w*|g[ée]rant\w*|directeur|directrice|responsable|gerente|propietari[oa]|titolare|direttore|dono|eigenaar)\b/i;

/** The lines of a page that speak of somebody's job, with the two around them, a blank line between places. Nothing: nobody is named there. */
export function jobLines(text: string, max = 3_200): string {
  const lines = text.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const keep = new Set<number>();
  lines.forEach((l, i) => { if (JOB_WORD.test(l.slice(0, 600))) for (let k = i - 2; k <= i + 2; k++) if (k >= 0 && k < lines.length) keep.add(k); });
  const out: string[] = [];
  let n = 0, last = -1;
  for (const i of [...keep].sort((a, b) => a - b)) {
    const l = lines[i].slice(0, 400);
    if (n + l.length > max) break;
    if (out.length && i !== last + 1) out.push('');
    out.push(l); n += l.length + 1; last = i;
  }
  return out.join('\n');
}
/** Several pages as one text. A menu or a footer that stands on all of them is read once, and leaves room for the people. */
export const together = (pages: Iterable<string>, max = 4_800): string => [...new Set([...pages].flatMap(p => p.split('\n\n')).filter(Boolean))].join('\n').slice(0, max);

/**
 * One branch's page on the site of a larger company ("marriott.com/dalch"). Whoever
 * leads that company is not the person at this branch, so only this page is
 * believed: not the rest of the site, and not the supplier's list for the domain.
 */
export function branchPage(site: string): boolean {
  try {
    const parts = new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`).pathname.toLowerCase().split('/').filter(Boolean);
    return parts.some(p => !/^([a-z]{2}([-_][a-z]{2})?|(index|home|default|main|welcome)[\w-]*(\.\w+)?)$/.test(p));
  } catch { return false; }
}

const WHERE: [RegExp, number][] = [
  [/\b(team|our-team|meet|leadership|management|directors|board|staff|our-people|people|founder|owner|equipe|equipo|mannschaft)\b/, 0],
  [/impressum|legal-notice|mentions-legales/, 1],
  [/about|who-we-are|company|profile|ueber-uns|uber-uns|a-propos|nosotros|chi-siamo/, 2],
  [/contact|kontakt|contacto|contatti|get-in-touch/, 3],
];
/** The pages of a site most likely to name its people, best first. Links on the same site only. */
export function peopleLinks(html: string, base: string, max = 4): string[] {
  let home: URL;
  try { home = new URL(base); } catch { return []; }
  const bare = (h: string) => h.replace(/^www\./, '');
  const seen = new Map<string, { href: string; rank: number }>();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,160}?)<\/a>/gi)) {
    let u: URL;
    try { u = new URL(m[1].trim(), home.href); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || bare(u.hostname) !== bare(home.hostname) || /\.(pdf|jpe?g|png|gif|svg|zip|docx?|xlsx?)$/i.test(u.pathname)) continue;
    const path = u.pathname.replace(/\/+$/, '');
    if (!path || /\/(blog|news|products?|shop|cart|jobs|careers|category|tag)\//i.test(`${path}/`)) continue;
    const said = `${path.replace(/[/_]+/g, ' ')} ${m[2].replace(/<[^>]+>/g, ' ')}`.toLowerCase().replace(/\s+/g, '-');
    const rank = WHERE.find(([re]) => re.test(said))?.[1];
    if (rank === undefined) continue;
    const old = seen.get(path);
    if (!old || rank < old.rank) seen.set(path, { href: u.href, rank });
  }
  return [...seen.values()].sort((a, b) => a.rank - b.rank || a.href.length - b.href.length).slice(0, max).map(x => x.href);
}

/* ── Addresses ── */

const ascii = (s: string) => s.replace(/ß/g, 'ss').replace(/[øØ]/g, 'o').replace(/[łŁ]/g, 'l').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/['’.\s-]/g, '');
const PATTERNS = {
  'first.last': (f: string, l: string) => `${f}.${l}`, 'first_last': (f: string, l: string) => `${f}_${l}`, 'first-last': (f: string, l: string) => `${f}-${l}`,
  'firstlast': (f: string, l: string) => f + l, 'f.last': (f: string, l: string) => `${f[0]}.${l}`, 'flast': (f: string, l: string) => f[0] + l,
  'firstl': (f: string, l: string) => f + l[0], 'first.l': (f: string, l: string) => `${f}.${l[0]}`, 'last.first': (f: string, l: string) => `${l}.${f}`,
  'lastf': (f: string, l: string) => l + f[0], 'first': (f: string) => f, 'last': (_f: string, l: string) => l,
} as const;
export type Pattern = keyof typeof PATTERNS;

/** An address this company would write for this name. '' when the name cannot be spelled in an address. */
export function spell(p: Pattern, n: Name): string {
  const f = ascii(n.first), l = ascii(n.last);
  return /^[a-z]{2,}$/.test(f) && /^[a-z]{2,}$/.test(l) ? PATTERNS[p](f, l) : '';
}
/** Is this that person's address, and how is it written? */
export function patternIn(email: string, n: Name): Pattern | '' {
  const local = email.split('@')[0].toLowerCase();
  return (Object.keys(PATTERNS) as Pattern[]).find(p => spell(p, n) === local) ?? '';
}
/** How this company writes its addresses, from people whose address is known. Two ways seen: no answer. */
export function patternOf(known: { name: string; email: string }[]): Pattern | '' {
  const seen = new Set<Pattern>();
  for (const k of known) { const n = nameOf(k.name), p = n && patternIn(k.email, n); if (p) seen.add(p); }
  return seen.size === 1 ? [...seen][0] : '';
}

/* ── Who it is going to be ── */

export type How = 'site' | 'supplier' | 'web' | 'pattern' | 'guess' | '';
export interface Candidate { name: string; role: string; email: string; /** Where the name is from. */ from: 'site' | 'supplier' | 'web'; /** Where the address is from. */ how: How; page?: string; profile?: string; /** The address was kept from before, and cost nothing now. */ saved?: boolean }

/** One of each person, each with everything that is known of them, the best first. */
export function inOrder(all: Candidate[], roles: string[]): (Candidate & { fit: number })[] {
  const out: (Candidate & { fit: number })[] = [];
  for (const c of all) {
    const n = nameOf(c.name);
    if (!n) continue;
    const fit = jobFit(c.role, roles);
    const old = out.find(x => samePerson(x.name, c.name));
    if (!old) { out.push({ ...c, name: n.full, role: clip(c.role, 80), fit }); continue; }
    if (fit > old.fit) { old.fit = fit; old.role = clip(c.role, 80); }
    if (!old.email && c.email) { old.email = c.email; old.how = c.how; old.saved = c.saved; }
    old.page ||= c.page; old.profile ||= c.profile;
  }
  return out.filter(x => x.fit >= FITS).sort((a, b) => b.fit - a.fit || Number(!!b.email) - Number(!!a.email));
}

/** What is kept beside a person in a campaign (`note.who`). */
export interface Who { how: How; /** Their own work address, not the company's shared one. */ own: boolean; /** The supplier, named to the person in the first email. */ via?: string; page?: string; profile?: string }
export function cleanWho(raw: unknown): Who | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const url = (v: unknown) => (/^https?:\/\/[^\s"'<>]+$/i.test(String(v ?? '')) ? String(v).slice(0, 300) : undefined);
  const how = (['site', 'supplier', 'web', 'pattern', 'guess'] as const).find(h => h === d.how) ?? '';
  return { how, own: d.own === true, via: clip(d.via, 40) || undefined, page: url(d.page), profile: url(d.profile) };
}

/* ── The supplier's records (Icypeas, find-people) ── */

export interface IcyLead { firstname?: string; lastname?: string; headline?: string; profileUrl?: string; lastJobTitle?: string; lastCompanyName?: string; lastCompanyWebsite?: string }
const host = (site: string) => { try { return new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
/** "sedalco" of bids.sedalco.co.uk. */
const core = (domain: string) => { const p = domain.split('.'); return p[p.length - (p.length > 2 && /^(co|com|org|net|ac|gov|edu)$/.test(p[p.length - 2]) ? 3 : 2)] ?? ''; };
const PLAIN = new Set(['company', 'group', 'services', 'service', 'solutions', 'construction', 'contractors', 'contractor', 'contracting', 'builders', 'building', 'homes', 'systems', 'industries', 'international', 'limited', 'corporation', 'design', 'engineering', 'management', 'north', 'south', 'east', 'west', 'the', 'and']);
/**
 * Is the address a directory lists for a company really that company's? Its
 * records are merged from many lists, and a builder in Dallas came with the
 * address of a kidney clinic (2027-01-02): written to, it reaches a stranger,
 * and everybody "found there" is somebody else's staff. With a website to hold
 * it against, the address has to share its domain or the company's name.
 */
export function itsOwn(mailDomain: string, website: string, name: string): boolean {
  const site = host(website), mail = mailDomain.toLowerCase();
  if (!site || !mail) return true;
  if (mail === site || mail.endsWith(`.${site}`) || site.endsWith(`.${mail}`)) return true;
  const m = core(mail).replace(/[^a-z0-9]/g, ''), s = core(site).replace(/[^a-z0-9]/g, '');
  if (m === s || (Math.min(m.length, s.length) >= 5 && (m.includes(s) || s.includes(m)))) return true;
  const said = name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').split(/[^a-z0-9]+/).filter(Boolean);
  return (m.length >= 4 && said.join('').includes(m)) || said.some(w => w.length >= 4 && !PLAIN.has(w) && m.includes(w));
}
/** Somebody whose company now is the one on this domain. A record that names no website proves nothing. */
export const worksThere = (l: IcyLead, domain: string) => { const h = host(String(l.lastCompanyWebsite ?? '')); return !!h && (h === domain || h.endsWith(`.${domain}`) || domain.endsWith(`.${h}`)); };
export function fromIcypeas(leads: unknown, domain: string): Candidate[] {
  return (Array.isArray(leads) ? leads as IcyLead[] : []).filter(l => l && worksThere(l, domain)).flatMap(l => {
    const n = nameOf(`${l.firstname ?? ''} ${l.lastname ?? ''}`), role = clip(l.lastJobTitle, 80);
    const profile = /^https:\/\/([a-z]+\.)?linkedin\.com\/in\/[^\s"'<>]+$/i.test(String(l.profileUrl ?? '')) ? String(l.profileUrl) : undefined;
    return n && role ? [{ name: n.full, role, email: '', from: 'supplier' as const, how: '' as const, profile }] : [];
  });
}
