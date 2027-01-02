/**
 * What the supplier of business people already told us, and what it costs
 * (docs/CLIENT-FINDER-PLAN.md §7 step 10). lib/people.ts asks here before it
 * asks the supplier.
 *
 * ── Why it exists ──
 *
 * On the first day with a real key the same person was bought twice in six
 * minutes, because two campaigns found the same company. Its terms (read
 * 2027-01-02, section 7) let us keep and reuse what it sends, and set no time
 * limit. So every answer is kept, the empty ones too.
 *
 * ── How long each is believed ──
 *
 * Who works there is asked again after two months: people move, and asking is
 * nearly free (0.02 of a credit a person). An address is good for six months,
 * unless an email to it came back. "Not found" is tried again after one month.
 * What nobody has confirmed for a year is deleted (lib/housekeeping.ts): old details of people are a
 * liability, not an asset.
 *
 * ── One store for all customers ──
 *
 * It holds no customer's id and no customer can read it: it only answers a
 * campaign that has already found that company by itself. Somebody who asks to
 * be removed goes from here in the same press (routes/leaddir.ts `remove`),
 * and is not kept again (`removedOf`).
 */
import { nowIso, type Env } from './db';
import { nameOf, plain, samePerson, type Candidate } from './peoplePlan';
import { removedOf } from './placesIndex';

export const KEEP = { works: 60, address: 180, none: 30 } as const;
const before = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

export interface Known { domain: string; name: string; role: string; profile: string; email: string; state: '' | 'found' | 'none' | 'bounced'; seen_at: string; looked_at: string }
/** One person by any way their name is written: "Matthew T. Strong" is Matthew Strong. */
export const whoKey = (name: string) => { const n = nameOf(name); return n ? plain(`${n.first} ${n.last}`) : ''; };
/** The question, whatever order the jobs stand in. */
export const jobsKey = (titles: string[], cc: string) => `${cc.toLowerCase()}|${[...new Set(titles.map(plain))].sort().join(',')}`.slice(0, 600);

/** Everybody known at these companies. A store that cannot be read only costs money, so it is no reason to stop. */
export async function knownAt(env: Env, domains: string[]): Promise<Map<string, Known[]>> {
  const out = new Map<string, Known[]>(), all = [...new Set(domains.filter(Boolean))].slice(0, 80);
  if (!all.length) return out;
  const r = await env.DB.prepare(`SELECT domain, name, role, profile, email, state, seen_at, looked_at FROM crm_people_known WHERE domain IN (${all.map(() => '?').join(',')}) LIMIT 1000`)
    .bind(...all).all<Known>().catch(() => ({ results: [] as Known[] }));
  for (const k of r.results ?? []) out.set(k.domain, [...(out.get(k.domain) ?? []), k]);
  return out;
}
/** An address we may use without asking again. */
export const good = (k: Known) => k.state === 'found' && !!k.email && k.looked_at > before(KEEP.address);
/** Looked for not long ago, and there is none that works: asking again would say the same. */
export const hopeless = (k: Known) => (k.state === 'none' && k.looked_at > before(KEEP.none)) || (k.state === 'bounced' && k.looked_at > before(KEEP.address));
/**
 * The known people who may be written to now: those the supplier has confirmed
 * there lately, and those the company's own website names today, however long
 * ago the supplier spoke of them.
 */
export function usable(known: Known[], onSite: Candidate[]): Candidate[] {
  return known.filter(k => k.seen_at > before(KEEP.works) || onSite.some(c => samePerson(c.name, k.name)))
    .filter(k => k.role && (k.seen_at > before(KEEP.works) || good(k)))
    .map(k => ({ name: k.name, role: k.role, email: good(k) ? k.email : '', from: 'supplier' as const, how: good(k) ? 'supplier' as const : '' as const, profile: k.profile || undefined, ...(good(k) ? { saved: true } : {}) }));
}

export async function askedLately(env: Env, domain: string, jobs: string): Promise<boolean> {
  return !!await env.DB.prepare('SELECT 1 FROM crm_people_asked WHERE domain = ? AND jobs = ? AND at > ?').bind(domain, jobs, before(KEEP.works)).first().catch(() => null);
}
/** What a search by job brought, people or nobody. */
export async function keepPeople(env: Env, domain: string, jobs: string, people: Candidate[]): Promise<void> {
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO crm_people_asked (domain, jobs, at) VALUES (?, ?, ?) ON CONFLICT(domain, jobs) DO UPDATE SET at = excluded.at').bind(domain, jobs, now),
    ...people.flatMap(p => {
      const who = whoKey(p.name);
      return who ? [env.DB.prepare(
        `INSERT INTO crm_people_known (domain, who, name, role, profile, seen_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(domain, who) DO UPDATE SET name = excluded.name, role = excluded.role, profile = CASE WHEN excluded.profile = '' THEN profile ELSE excluded.profile END, seen_at = excluded.seen_at`,
      ).bind(domain, who, p.name, p.role, p.profile ?? '', now)] : [];
    }),
  ]).catch(e => { console.warn('people not kept', String(e).slice(0, 200)); });
}
/** What looking for one person's address brought: the address, or that there is none. */
export async function keepAddress(env: Env, domain: string, p: { name: string; role: string; profile?: string }, email: string): Promise<void> {
  const who = whoKey(p.name), now = nowIso();
  if (!who || !domain) return;
  if (email) { const gone = await removedOf(env, [email]); if (!gone || gone.has(email)) return; }
  await env.DB.prepare(
    `INSERT INTO crm_people_known (domain, who, name, role, profile, email, state, looked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(domain, who) DO UPDATE SET email = excluded.email, state = excluded.state, looked_at = excluded.looked_at, role = CASE WHEN role = '' THEN excluded.role ELSE role END`,
  ).bind(domain, who, p.name, p.role, p.profile ?? '', email, email ? 'found' : 'none', now).run().catch(e => { console.warn('address not kept', String(e).slice(0, 200)); });
}
/** An email to them came back: not used for anybody again, and not bought again. */
export const addressBounced = (env: Env, email: string) =>
  env.DB.prepare("UPDATE crm_people_known SET email = '', state = 'bounced', looked_at = ? WHERE email = ?").bind(nowIso(), email).run().catch(() => undefined);
/** They asked to be removed: every trace of them here. */
export const forgetPerson = (env: Env, email: string) => env.DB.prepare('DELETE FROM crm_people_known WHERE email = ?').bind(email).run();

/* ── What it costs the owner ── */

/** The supplier's own prices, in credits (icypeas.com/pricing, read 2027-01-02). A miss costs nothing. */
export const CREDITS = { address: 1, person: 0.02 } as const;
/** Cents for 1,000 credits until the owner types what they pay: its smallest plan, $19 a month for 1,000, read the same day. */
export const LIST_PRICE = 1_900;

export interface Spent { found: number; rows: number; saved: number }
/** Pure: what was bought, as credits and as cents, and what the kept ones spared. */
export function costOf(s: Spent, per1000: number) {
  const credits = s.found * CREDITS.address + s.rows * CREDITS.person, cents = (c: number) => c * per1000 / 1000;
  const reached = s.found + s.saved;
  return { credits: Math.round(credits * 100) / 100, cents: cents(credits), spared: cents(s.saved * CREDITS.address), each: reached ? cents(credits) / reached : 0 };
}

/** Counted beside the allowance (`people` in crm_verifier_usage), which only addresses found use up. */
export async function tally(env: Env, accountId: string, kind: 'people_rows' | 'people_saved', n: number): Promise<void> {
  if (n <= 0) return;
  await env.DB.prepare(
    `INSERT INTO crm_verifier_usage (period, account_id, kind, n, updated_at) VALUES (?,?,?,?,?)
     ON CONFLICT(period, account_id, kind) DO UPDATE SET n = crm_verifier_usage.n + excluded.n, updated_at = excluded.updated_at`,
  ).bind(`m:${nowIso().slice(0, 7)}`, accountId, kind, n, nowIso()).run().catch(() => undefined);
}

/** This month for the owner: in all, by customer, and for each person an email went to. */
export async function peopleCosts(env: Env, per1000: number) {
  const month = nowIso().slice(0, 7);
  const q = <T>(sql: string, ...b: unknown[]) => env.DB.prepare(sql).bind(...b).all<T>().then(r => r.results ?? []).catch(() => [] as T[]);
  const [by, stored, mailed] = await Promise.all([
    q<Spent & { account_id: string; owner: string }>(
      `SELECT u.account_id, COALESCE(MAX(w.owner_email), '') AS owner, SUM(CASE WHEN u.kind = 'people' THEN u.n ELSE 0 END) AS found, SUM(CASE WHEN u.kind = 'people_rows' THEN u.n ELSE 0 END) AS rows, SUM(CASE WHEN u.kind = 'people_saved' THEN u.n ELSE 0 END) AS saved
         FROM crm_verifier_usage u LEFT JOIN crm_workspaces w ON w.account_id = u.account_id WHERE u.period = ? AND u.kind IN ('people', 'people_rows', 'people_saved') GROUP BY u.account_id`, `m:${month}`),
    q<{ people: number; addresses: number }>("SELECT COUNT(*) AS people, COALESCE(SUM(state = 'found'), 0) AS addresses FROM crm_people_known"),
    q<{ n: number }>("SELECT COUNT(*) AS n FROM crm_client_mails WHERE step = 0 AND status IN ('sent', 'unsure') AND sent_at >= ?", `${month}-01`),
  ]);
  const all = by.reduce((a, r) => ({ found: a.found + r.found, rows: a.rows + r.rows, saved: a.saved + r.saved }), { found: 0, rows: 0, saved: 0 });
  const sum = costOf(all, per1000), mails = mailed[0]?.n ?? 0;
  return {
    ...all, ...sum, per1000, mailed: mails, eachMail: mails ? sum.cents / mails : null,
    stored: stored[0] ?? { people: 0, addresses: 0 },
    customers: by.map(r => ({ owner: r.owner || r.account_id, found: r.found, saved: r.saved, cents: costOf(r, per1000).cents })).sort((a, b) => b.cents - a.cents).slice(0, 10),
  };
}
