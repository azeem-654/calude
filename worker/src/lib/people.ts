/**
 * Who to write to at a company, and their own work address
 * (docs/CLIENT-FINDER-PLAN.md §7 step 9). A campaign finds businesses; this
 * finds the person there whose job it is. The rules are in lib/peoplePlan.ts.
 *
 * ── In this order, the free ones first ──
 *
 * 1. The company's own website: who is named there with their job, and whose
 *    address is printed there.
 * 2. What the supplier told us before, for any campaign (lib/peopleKnown.ts):
 *    kept, and not paid for again.
 * 3. The supplier the install owner connected (Icypeas): who has the wanted job
 *    at the company on that domain now, and that person's work address.
 * 4. Hunter, when it is the connected verifier: addresses published elsewhere.
 * 5. The way this company writes its addresses, learnt from a real address at this
 *    same domain (its site, or one kept from before). A connected verifier proves
 *    the mailbox ('pattern'); with none, it is offered as a best guess ('guess'),
 *    and our own sending is the test — a bounce suppresses it. Never a blind guess.
 *
 * Nobody found: the company's own shared address, which is what campaigns wrote
 * to before, or nobody when the customer wants named people only.
 *
 * ── What the supplier's terms ask of us (read 2027-01-02, its sections 7 and 8) ──
 *
 * Its data may be used in our product and by our customers, for business to
 * business only and about the person's job. At first contact the person is told
 * who writes, that their details came through the supplier BY NAME, and how to
 * object; `via` carries that name to the email (sendNetworkPlan `dress`). Every
 * objection is honoured at once, which is the suppression list. We never open
 * LinkedIn: a profile link in a record is shown to the customer and not visited.
 *
 * ── Whose money ──
 *
 * The owner's, per address found. So a workspace has an allowance (`BUDGET.people`
 * in lib/emailVerify.ts), and an ended trial stops it.
 */
import { MATERIAL, ask, list, pageWithin, type Asker } from './clientSearch';
import { decryptSecret, encryptSecret } from './crypto';
import { installSecret, nowIso, type Env } from './db';
import { PROVIDERS, allowance, checkEmails, domainOf, findPeople, installVerifier, isFreeMail, spend, syntaxOk } from './emailVerify';
import { harvest, unmask } from './prospects';
import { askedLately, hopeless, jobsKey, keepAddress, keepPeople, knownAt, tally, usable } from './peopleKnown';
import { readable } from './readSite';
import { trialForWorkspace } from './trial';
import { LEADS_AT_MOST, TOP_JOBS, fromIcypeas, inOrder, itsOwn, jobLines, nameOf, patternIn, patternOf, peopleLinks, branchPage, proven, spell, samePerson, together, type Candidate, type How } from './peoplePlan';

/* ── The owner's key ── */

const KIND = 'people_finder', SECRET_KEY = 'mailbox_key';
export const SUPPLIER = 'Icypeas';
const base = (env: Env) => ((env.PEOPLE_FINDER_BASE ?? '').trim() || 'https://app.icypeas.com').replace(/\/+$/, '');

export interface PeopleKey { key: string; status: string; lastError: string; updatedAt: string }
export async function installPeopleKey(env: Env): Promise<PeopleKey | null> {
  const row = await env.DB.prepare('SELECT credentials, status, last_error AS lastError, updated_at AS updatedAt FROM crm_install_providers WHERE kind = ?')
    .bind(KIND).first<{ credentials: string; status: string; lastError: string; updatedAt: string }>().catch(() => null);
  if (!row?.credentials) return null;
  try {
    const c = JSON.parse(await decryptSecret(await installSecret(env.DB, SECRET_KEY), row.credentials)) as { apiKey?: string };
    return c.apiKey ? { key: c.apiKey, status: row.status, lastError: row.lastError, updatedAt: row.updatedAt } : null;
  } catch { return null; }
}
/** A new key starts unproved. */
export async function savePeopleKey(env: Env, apiKey: string): Promise<void> {
  const blob = await encryptSecret(await installSecret(env.DB, SECRET_KEY), JSON.stringify({ apiKey }));
  await env.DB.prepare(
    `INSERT INTO crm_install_providers (kind, provider, credentials, status, last_error, updated_at) VALUES (?, 'icypeas', ?, 'unknown', '', ?)
     ON CONFLICT(kind) DO UPDATE SET provider = excluded.provider, credentials = excluded.credentials, status = 'unknown', last_error = '', updated_at = excluded.updated_at`,
  ).bind(KIND, blob, nowIso()).run();
}
export async function markPeopleKey(env: Env, ok: boolean, error = ''): Promise<void> {
  await env.DB.prepare('UPDATE crm_install_providers SET status = ?, last_error = ?, updated_at = ? WHERE kind = ?').bind(ok ? 'ok' : 'error', error.slice(0, 300), nowIso(), KIND).run().catch(() => undefined);
}
export const removePeopleKey = (env: Env) => env.DB.prepare('DELETE FROM crm_install_providers WHERE kind = ?').bind(KIND).run();

/** The key, for a workspace that may spend with it. One that was refused a moment ago is not asked again for every company. */
async function keyFor(env: Env, accountId: string): Promise<string> {
  const k = await installPeopleKey(env);
  if (!k || (k.status === 'error' && Date.now() - Date.parse(k.updatedAt) < 10 * 60_000)) return '';
  return (await trialForWorkspace(env, accountId).catch(() => null))?.kind === 'ended' ? '' : k.key;
}
/** Is there a supplier at all? Then a business with a website and no address is worth looking at too. */
export const canFindPeople = async (env: Env): Promise<boolean> => !!await installPeopleKey(env);

/* ── Icypeas ── */

type Body = Record<string, unknown>;
interface Answer { body: Body | null; /** What the owner has to put right, in words. */ fault: string; /** Busy or silent: later may do. */ later: boolean }
async function icy(env: Env, key: string, path: string, body: Body): Promise<Answer> {
  let status = 0, got: Body | null = null;
  try {
    const r = await fetch(`${base(env)}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: key }, body: JSON.stringify(body), signal: AbortSignal.timeout(12_000) });
    status = r.status;
    got = await r.json<Body>().catch(() => null);
  } catch { /* said below */ }
  if (status === 401 || status === 403) return { body: null, fault: `${SUPPLIER} refused the key (${status}).`, later: false };
  const wrong = (Array.isArray(got?.validationErrors) ? got.validationErrors : []) as { type?: string; field?: string }[];
  if (wrong.some(w => w.type === 'InsufficientCredits')) return { body: null, fault: `${SUPPLIER} has no credits left.`, later: false };
  if (wrong.some(w => w.type === 'UnpaidSubscriptionError')) return { body: null, fault: `${SUPPLIER} says the subscription is not paid.`, later: false };
  if (status !== 200 || !got || got.success === false) { if (wrong.length) console.warn('icypeas', path, JSON.stringify(wrong).slice(0, 300)); return { body: null, fault: '', later: status === 0 || status === 429 || status >= 500 }; }
  return { body: got, fault: '', later: false };
}
/** Cents the owner pays for 1,000 credits. Their own figure, or 0 when they have typed none. Kept beside the key, and not with it: a new key has the same price. */
export const peoplePrice = async (env: Env): Promise<number> => Number((await env.DB.prepare('SELECT provider_ref AS p FROM crm_install_providers WHERE kind = ?').bind(KIND).first<{ p: string }>().catch(() => null))?.p) || 0;
export const savePeoplePrice = (env: Env, cents: number) => env.DB.prepare('UPDATE crm_install_providers SET provider_ref = ? WHERE kind = ?').bind(String(cents), KIND).run();
/** Prove a key on a call that costs nothing. */
export async function testPeopleKey(env: Env, key: string): Promise<{ ok: boolean; error: string }> {
  const r = await icy(env, key, 'find-people/count', { query: { currentJobTitle: { include: ['CEO'] }, currentCompanyWebsite: { include: ['icypeas.com'] } } });
  return r.body ? { ok: true, error: '' } : { ok: false, error: r.fault || `${SUPPLIER} did not answer. Try again in a minute.` };
}

const DONE = (s: string) => !['NONE', 'SCHEDULED', 'IN_PROGRESS', ''].includes(s);
/** The address of a search that has ended; null while it is still running. */
async function readSearch(env: Env, key: string, id: string): Promise<{ email: string; fault: string } | null> {
  const r = await icy(env, key, 'bulk-single-searchs/read', { id });
  if (r.fault) return { email: '', fault: r.fault };
  const item = (r.body?.items as { status?: string; results?: { emails?: { email?: string; certainty?: string }[] } }[] | undefined)?.[0];
  if (!item || !DONE(String(item.status ?? ''))) return null;
  if (item.status === 'INSUFFICIENT_FUNDS') return { email: '', fault: `${SUPPLIER} has no credits left.` };
  const hit = item.results?.emails?.find(e => ['ultra_sure', 'very_sure', 'probable'].includes(String(e.certainty ?? '').toLowerCase()) && syntaxOk(String(e.email ?? '').toLowerCase()));
  return { email: hit?.email?.toLowerCase() ?? '', fault: '' };
}

/* ── The company's own pages ── */

interface Site { text: string; page: Map<string, string>; emails: { email: string; page: string }[] }
/** Up to five pages of one site: the lines that name somebody's job, and every address printed there. */
async function readPeoplePages(website: string, mailDomain: string): Promise<Site> {
  const out: Site = { text: '', page: new Map(), emails: [] };
  const home = await pageWithin(website, 7_000);
  if (!home?.ok) return out;
  const host = domainOf(home.url) || domainOf(website);
  const rest = branchPage(website) ? [] : await Promise.all(peopleLinks(home.html, home.url).map(u => pageWithin(u, 7_000)));
  for (const p of [home, ...rest]) {
    if (!p?.ok || out.page.has(p.url)) continue;
    const html = unmask(p.html), lines = jobLines(readable(html).text);
    out.page.set(p.url, lines);
    for (const d of new Set([host, mailDomain].filter(Boolean))) for (const e of harvest(html, d, 40)) if (!out.emails.some(x => x.email === e)) out.emails.push({ email: e, page: p.url });
  }
  out.text = together(out.page.values());
  return out;
}

/* ── All of it, for a few companies ── */

export interface Target { id: string; name: string; website: string; /** The address in the directory. */ email: string; /** The country, as two letters. */ cc: string; /** A search at the supplier that had not ended last time. */ pend?: Pending }
export interface Pending { id: string; name: string; role: string; profile?: string; page?: string; tries: number }
export interface Found { name: string; role: string; /** '' when only the company's own address is known. */ email: string; how: How; via?: string; page?: string; profile?: string; pend?: Pending }
export interface FoundAll { found: Map<string, Found>; /** Why fewer were looked up than could be. */ note: '' | 'limit' | 'supplier' }

const sleep = (ms: number) => new Promise<void>(r => { setTimeout(r, ms); });
const WAITS = [3_500, 4_500, 6_000];
/** Read again on later runs, and then given up. */
const PEND_TRIES = 3;

export async function findWho(env: Env, who: Asker, targets: Target[], roles: string[]): Promise<FoundAll> {
  const out: FoundAll = { found: new Map(), note: '' };
  let key = await keyFor(env, who.account_id);
  const fault = async (why: string) => { if (!why || !key) return; key = ''; out.note = 'supplier'; console.warn('people supplier', why); await markPeopleKey(env, false, why); };
  const lookups: { t: Target; c: Candidate; id: string; tries: number }[] = [];
  const keep = (t: Target, c: Candidate | null) => out.found.set(t.id, c
    ? { name: c.name, role: c.role, email: c.email, how: c.email ? c.how : c.from === 'supplier' ? 'supplier' : 'site', page: c.page, profile: c.profile, ...(c.from === 'supplier' || c.how === 'supplier' ? { via: SUPPLIER } : {}) }
    : { name: '', role: '', email: '', how: '' });

  const fresh = targets.filter(t => !t.pend), domains = new Map<string, string>(), sites = new Map<string, Site>(), all = new Map<string, Candidate[]>();
  for (const t of targets) {
    const mail = t.email.split('@')[1] ?? '';
    domains.set(t.id, mail && !isFreeMail(mail) && itsOwn(mail, t.website, t.name) ? mail : domainOf(t.website));
    if (t.pend) lookups.push({ t, c: { name: t.pend.name, role: t.pend.role, email: '', from: 'supplier', how: 'supplier', page: t.pend.page, profile: t.pend.profile }, id: t.pend.id, tries: t.pend.tries });
  }

  /* 1. Their own website. */
  await Promise.all(fresh.map(async t => { sites.set(t.id, t.website ? await readPeoplePages(t.website, domains.get(t.id) ?? '') : { text: '', page: new Map(), emails: [] }); all.set(t.id, []); }));
  const withPeople = fresh.filter(t => sites.get(t.id)!.text);
  if (withPeople.length) {
    const raw = await ask<{ out?: unknown }>(env, who, [
      'Each block is text from one company\'s own website. List the people it names who work at that company, with their job there.',
      MATERIAL,
      ...withPeople.map((t, i) => `COMPANY ${i}: ${t.name}\n<<<\n${sites.get(t.id)!.text}\n>>>`),
      'Leave out customers, people who are quoted or who wrote a review, authors, partners of other companies, people who have left, and anybody whose job is not said.',
      'Return JSON only: {"out":[{"i":0,"people":[{"name":"","job":""}]}]}. name and job: copied exactly as they stand in the text. Up to 8 people a company, those who decide most first. No people named: an empty list. Never invent one.',
    ].join('\n'), 0, 'extract');
    for (const o of Array.isArray(raw.out) ? raw.out as { i?: unknown; people?: unknown }[] : []) {
      const t = withPeople[Number(o?.i)];
      if (!t) continue;
      const s = sites.get(t.id)!;
      for (const p of (Array.isArray(o.people) ? o.people as { name?: unknown; job?: unknown }[] : []).slice(0, 8)) {
        const name = String(p?.name ?? '').slice(0, 90), role = String(p?.job ?? '').slice(0, 80), n = nameOf(name);
        const page = n && [...s.page].find(([, text]) => proven(name, role, text))?.[0];
        if (!n || !page) continue;
        const mail = s.emails.find(e => patternIn(e.email, n));
        all.get(t.id)!.push({ name: n.full, role, email: mail?.email ?? '', from: 'site', how: mail ? 'site' : '', page: mail?.page ?? page });
      }
    }
  }

  /* 2. Kept from before. */
  const kept = await knownAt(env, fresh.map(t => domains.get(t.id) ?? '')), tried = new Set<string>();
  const recall = (t: Target) => {
    const known = branchPage(t.website) ? [] : kept.get(domains.get(t.id) ?? '') ?? [], now = all.get(t.id)!;
    now.push(...usable(known, now));
    for (const k of known) if (hopeless(k)) for (const c of now) if (samePerson(c.name, k.name)) tried.add(`${t.id}|${nameOf(c.name)!.full}`);
  };
  fresh.forEach(recall);

  /* 3. The supplier: who has the job there, and then that person's address. */
  const best = (t: Target) => inOrder(all.get(t.id) ?? [], roles);
  await Promise.all(fresh.map(async t => {
    const domain = domains.get(t.id);
    if (!key || !domain || branchPage(t.website)) return;
    /* Somebody kept from before, whose job is not one of those asked for, is no reason not to look for the right one. */
    const b = best(t)[0];
    if (b?.email && (!b.saved || b.fit > LEADS_AT_MOST)) return;
    for (const titles of [roles, TOP_JOBS]) {
      if (!key || !titles.length) continue;
      const jobs = jobsKey(titles, t.cc);
      if (await askedLately(env, domain, jobs)) { if (best(t)[0]) return; continue; }
      const r = await icy(env, key, 'find-people', { query: { currentJobTitle: { include: titles }, currentCompanyWebsite: { include: [domain] }, ...(t.cc ? { location: { include: [t.cc] } } : {}) }, pagination: { size: 10 } });
      if (r.fault) { await fault(r.fault); return; }
      if (!r.body) continue;
      const got = fromIcypeas(r.body.leads, domain);
      await tally(env, who.account_id, 'people_rows', Array.isArray(r.body.leads) ? r.body.leads.length : 0);
      await keepPeople(env, domain, jobs, got);
      all.get(t.id)!.push(...got);
      /* Again: whoever was just confirmed there may have an address that was bought long ago and is still good. */
      recall(t);
      if (got.length) return;
    }
  }));
  let open: typeof lookups = [], got = 0;
  /* The best one, and when that address cannot be found, the next: a miss costs nothing. */
  for (const round of [0, 1]) {
    if (!key) break;
    const need = fresh.flatMap(t => {
      const b = best(t), busy = open.some(l => l.t === t);
      const c = b[0]?.email || busy || !domains.get(t.id) ? undefined : b.find(x => !tried.has(`${t.id}|${x.name}`));
      return c ? [{ t, c }] : [];
    });
    if (round && !need.length) break;
    const may = need.length ? await allowance(env, who.account_id, 'people', need.length) : 0;
    if (may < need.length) out.note = 'limit';
    await Promise.all(need.slice(0, may).map(async ({ t, c }) => {
      const n = nameOf(c.name);
      tried.add(`${t.id}|${c.name}`);
      if (!n || !key) return;
      const r = await icy(env, key, 'email-search', { firstname: n.first, lastname: n.last, domainOrCompany: domains.get(t.id) });
      if (r.fault) { await fault(r.fault); return; }
      const id = String((r.body?.item as { _id?: string } | undefined)?._id ?? '');
      if (id) lookups.push({ t, c, id, tries: 0 });
    }));
    open.push(...lookups.splice(0));
    let found = 0;
    for (const ms of WAITS) {
      if (!open.length || !key) break;
      await sleep(env.PEOPLE_FINDER_BASE ? 60 : ms);
      const k = key;
      const said = await Promise.all(open.map(l => readSearch(env, k, l.id)));
      for (const [i, l] of open.entries()) {
        const s = said[i];
        if (!s) continue;
        if (s.fault) { await fault(s.fault); continue; }
        if (s.email) { found++; l.c = { ...l.c, email: s.email, how: 'supplier' }; }
        await keepAddress(env, domains.get(l.t.id) ?? '', l.c, s.email);
        if (l.t.pend) keep(l.t, l.c); else all.get(l.t.id)!.push(l.c);
      }
      open = open.filter((_, i) => !said[i]);
    }
    await spend(env, who.account_id, 'people', found);
    got += found;
  }
  /* Nobody reads these any more: the key stopped working in the middle. */
  for (const l of lookups) if (l.t.pend && !out.found.has(l.t.id)) keep(l.t, l.c);
  /* Still looking: this person is asked about again on the next run, and not written to meanwhile. */
  for (const l of open) {
    if (key && l.tries < PEND_TRIES) out.found.set(l.t.id, { name: l.c.name, role: l.c.role, email: '', how: '', pend: { id: l.id, name: l.c.name, role: l.c.role, profile: l.c.profile, page: l.c.page, tries: l.tries + 1 } });
    else if (l.t.pend) keep(l.t, l.c);
  }
  if (key && (got || tried.size)) { const k = await installPeopleKey(env); if (k && k.status !== 'ok') await markPeopleKey(env, true); }

  /* 4 and 5. What is published elsewhere, and how this company writes its addresses. */
  const left = fresh.filter(t => !out.found.has(t.id) && !best(t)[0]?.email);
  const verifier = left.length ? await installVerifier(env) : null;
  if (verifier && PROVIDERS[verifier.provider].finds) {
    const r = await findPeople(env, who.account_id, left.map(t => t.website).filter(Boolean));
    for (const t of left) for (const p of r.people[t.website] ?? []) if (p.type === 'personal' && p.name && p.position) all.get(t.id)!.push({ name: p.name, role: p.position, email: p.email, from: 'web', how: 'web' });
  }
  for (const t of left) {
    const b = best(t)[0], n = b && !b.email ? nameOf(b.name) : null, domain = domains.get(t.id) ?? '';
    if (!n || !domain) continue;
    /* Every real address ever seen at this domain — found this run, or kept from before —
       shows how the company writes its addresses. */
    const seen = [...(all.get(t.id) ?? []), ...(kept.get(domain) ?? [])].filter(c => c.email);
    const p = patternOf(seen);
    const src = p ? seen.find(s => { const x = nameOf(s.name); return !!x && patternIn(s.email, x) === p; }) : undefined;
    const at = src?.email.split('@')[1] ?? '', local = p && src ? spell(p, n) : '';
    const email = local && at ? `${local}@${at}` : '';
    if (!email || isFreeMail(at)) continue;
    /* A verifier proves the very mailbox ('pattern'). Without one the free checks still run
       (a real mail server, not a throwaway); our own sending is then the test, and a bounce
       suppresses the guess (lib/bounces.ts). Only ever a confident guess — the pattern came
       from a real address at this same domain, never a blind first.last — and the owner
       approves each first email. */
    const v = (await checkEmails(env, who.account_id, [email], true)).verdicts[email];
    if (v?.status === 'valid' && v.level === 'mailbox') all.get(t.id)!.push({ ...b, email, how: 'pattern' });
    else if (v?.level === 'basic' && v.status === 'domain_ok') all.get(t.id)!.push({ ...b, email, how: 'guess' });
  }

  let saved = 0;
  for (const t of fresh) {
    if (out.found.has(t.id)) continue;
    const o = best(t);
    /* Somebody a little further from the job with an address of their own beats the right one behind info@. */
    const one = o.find(c => c.email && c.fit >= (o[0]?.fit ?? 0) - 45) ?? o[0] ?? null;
    if (one?.saved && one.email) saved++;
    keep(t, one);
  }
  await tally(env, who.account_id, 'people_saved', saved);
  return out;
}

/** The jobs to look for, when the campaign does not say. Shown to the customer, and theirs to change. */
export async function jobsFor(env: Env, who: Asker, c: { name: string; offer: string; problem: string; trades: string[]; size: string }): Promise<string[]> {
  const raw = await ask<{ jobs?: unknown }>(env, who, [
    'A business writes to other companies to offer something. Say which person at such a company should get the email.',
    MATERIAL,
    `<<<\nCampaign: ${c.name}\nOffered: ${c.offer}\nWhy they need it: ${c.problem}\nKinds of company: ${c.trades.join(', ')}\nSize: ${c.size}\n>>>`,
    'Return JSON only: {"jobs":[]}. jobs: 3 to 6 job titles as they stand on a business card, the best first. Choose whoever lives with the problem and can say yes to this. In small, independent businesses that is the owner. In larger ones it is the manager in charge of that work, before the chief executive. Never assistants, sales staff or receptionists.',
  ].join('\n'), 0.1, 'extract');
  const jobs = list(raw.jobs, 60, 6);
  /* No useful answer: whoever runs the place. It is on the screen, and theirs to change. */
  return jobs.length ? jobs : ['Owner', 'Managing Director', 'General Manager'];
}
