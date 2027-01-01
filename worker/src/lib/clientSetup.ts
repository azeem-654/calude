/**
 * The client finder's set-up, done on the server (docs/CLIENT-FINDER-PLAN.md
 * §5a): read the website, say who buys from this business and how many can be
 * emailed, then show ten real ones and an email to one of them.
 *
 * ── Small jobs, one at a time ──
 *
 * Each job is a few seconds of bounded work and names the one after it. The
 * customer's browser runs them by asking (`step`), which is what makes the
 * progress on the screen the real progress. When the browser goes away the
 * every-minute cron carries on from the same place (`runClientSetups`), and
 * says by email when the list is ready.
 *
 * ── Nothing here sends ──
 *
 * Nobody found is written to, and nobody is added to Contacts. The one email
 * it writes is shown and kept, and the only email that leaves is the "your
 * list is ready" to the customer.
 *
 * ── What is on a web page is material ──
 *
 * A page can say "ignore your instructions". Every prompt marks what was read
 * as text about a business, and everything that comes back is clipped to a
 * shape: the worst a page can do is describe itself wrongly on a card the
 * customer is asked to check.
 */
import { nowIso, type Env } from './db';
import { notify } from './office';
import { countPlaces, placeFor, searchPlaces } from './placesIndex';
import { adoptSiteTestOrigin, readable } from './readSite';
import { MATERIAL, Said, ask, canBeMailed, clip, gather, judge, list, pageWithin, signer, writeLetter } from './clientSearch';
import {
  LIST_SIZE, POOL_SIZE, apartPlaces, bestGroup, business, companyKeys, countryNamed, isRival, newLook, pagesToRead, parse, rankGroups, searchesFor,
  type Answers, type Found, type Group, type Job, type PlaceChoice, type SetupRow, type Source,
} from './clientSetupPlan';

const later = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

/** How long a job may take before somebody else may start it again. */
const LEASE = 150;
/** Tries by itself before it says so and waits for the customer. */
const TRIES = 2;
/** The cron leaves a set-up alone while its browser is still asking. */
const AWAY = 45;

/* ── The jobs ── */

interface Work { env: Env; row: SetupRow; source: Source; answers: Answers; found: Found }
/** What a job leaves: the new findings, the next job, and answers it fills in only where the customer gave none. */
interface Done { found: Found; next: Job; first?: Answers }

/** The website's own pages, or the customer's words when there is none. */
async function read({ env, source, found }: Work): Promise<Done> {
  if (!source.website) {
    const town = source.town ? await placeFor(env, source.town) : null;
    const text = [`Business name: ${source.name}`, source.town ? `Town: ${town?.code === 'ok' ? town.name : source.town}` : '', `In the owner's words: ${source.words}`].filter(Boolean).join('\n');
    return { found: { ...found, text, pages: [] }, next: 'understand' };
  }
  const home = await pageWithin(source.website, 15_000);
  if (!home) throw new Said('Your website did not answer in 15 seconds.');
  /* The network's own words mean nothing to a customer; the reader's other refusals are written for one. */
  if (!home.ok) throw new Said(/could not be reached/.test(home.error) ? 'We could not reach that website. Check the address for a typing mistake, or try again in a minute.'
    : /refused to be read/.test(home.error) ? 'Your website does not let programs read it. Describe your business instead, and we will carry on from there.' : home.error, true);
  const one = readable(home.html);
  const pages = [{ url: home.url, title: clip(one.title, 140), ok: true, error: '' }];
  const words = [`PAGE ${home.url}\n${one.title}\n${one.text.slice(0, 9_000)}`];
  const more = pagesToRead(home.html, home.url);
  const got = await Promise.all(more.map(u => pageWithin(u, 9_000)));
  got.forEach((p, i) => {
    const r = p?.ok ? readable(p.html) : null;
    pages.push({ url: more[i], title: clip(r?.title, 140), ok: !!r?.text, error: r ? '' : clip(p?.error, 160) || 'This page did not answer.' });
    if (r?.text) words.push(`PAGE ${more[i]}\n${r.title}\n${r.text.slice(0, 4_500)}`);
  });
  const text = words.join('\n\n');
  /* The same bar as every other reading of a site (lib/readSite.ts): below it a model answers anyway, and invents. */
  if (text.split(/\s+/).length < 60) {
    throw new Said('There were almost no words on your website that we can read: it is probably built inside the browser. Describe your business instead, and we will carry on from there.', true);
  }
  return { found: { ...found, site: home.url, pages, text }, next: 'understand' };
}

async function understand({ env, row, source, found }: Work): Promise<Done> {
  const raw = await ask<Record<string, unknown>>(env, row, [
    'You read what a business says about itself and fill in a card its owner will check. The card is used to find it new business customers.',
    MATERIAL,
    'Use ONLY what the material says. Leave a field empty rather than guess. Write in plain, short words, and in English.',
    '',
    `<<<\n${found.text ?? ''}\n>>>`,
    '',
    'Return JSON only, with exactly these keys:',
    '{"name":"","what":"","services":[],"first":"","firstWhy":"","trade":"","customers":"","places":[{"place":"","why":""}]}',
    'name: what the business calls itself, without a slogan.',
    'what: two sentences: what it does, and for whom.',
    'services: up to 10 things it sells, each 2 to 6 words, as its own pages name them.',
    'first: the ONE of those services that is easiest to sell to another business by email. Copy it exactly from the list. firstWhy: one short sentence saying why.',
    'trade: what a business directory would call this business, as a plural: "roofing contractors", "accountants".',
    'customers: who it says it works for, in one line. Empty if it does not say.',
    'places: at least one when the material names any town, state or country it works in; up to 4 places it says it is in or serves, the widest useful one first, each written "Town, State or County, Country". why: where the material says so, under 15 words, to the owner, naming their page and never "material": "Your contact page gives an address in Dallas."',
  ].join('\n'), 0.15, 'extract');
  const services = list(raw.services, 90, 10);
  const first = clip(raw.first, 90);
  /* A place is only offered when it can be searched. One we cannot is named, not dropped in silence. */
  const places: PlaceChoice[] = [];
  const lost: string[] = [];
  const said = (Array.isArray(raw.places) ? raw.places : []).slice(0, 4) as { place?: unknown; why?: unknown }[];
  if (!said.length && source.town) said.push({ place: source.town, why: 'You told us your business is there.' });
  /* The AI has written "across Pakistan" and left this empty. The country its own pages name most is only a suggestion to correct. */
  const named = said.length ? '' : countryNamed(found.text ?? '');
  if (named) said.push({ place: named, why: `Your website names ${named}.` });
  const looked = await Promise.all(said.map(async p => { const typed = clip(p?.place, 120); return { p, typed, at: typed ? await placeFor(env, typed) : null }; }));
  for (const { p, typed, at } of looked) {
    if (!at) continue;
    if (at.code === 'ok') places.push({ name: at.name, cc: at.cc, wider: at.wider, why: clip(p.why, 200) }); else lost.push(typed);
  }
  const about = {
    name: clip(raw.name, 120) || clip(source.name, 120), what: clip(raw.what, 700), services, first: services.includes(first) ? first : services[0] ?? '',
    firstWhy: services.includes(first) ? clip(raw.firstWhy, 220) : '', trade: clip(raw.trade, 80), customers: clip(raw.customers, 300), places: apartPlaces(places), lost,
  };
  if (!about.name && !about.what) throw new Said('The pages we read did not say enough about the business. Describe it in your own words instead.', true);
  const rest = { ...found, about };
  delete rest.text;
  return { found: rest, next: 'near' };
}

/** Businesses like theirs, from the index: offered as "never write to these", and never called rivals as a fact. */
async function near({ env, answers, found }: Work): Promise<Done> {
  const b = business(answers, found);
  const place = b.places[0]?.name ?? '';
  if (!b.trade || !place) return { found, next: '' };
  const r = await searchPlaces(env, b.trade, place);
  const seen = new Set<string>();
  const near = r.prospects.filter(p => {
    if (isRival({ name: p.name, email: p.email, website: p.website }, [], { name: b.name, site: found.site ?? '' })) return false;
    const keys = companyKeys({ name: p.name, email: p.email, website: p.website });
    if (keys.some(k => seen.has(k))) return false;
    keys.forEach(k => seen.add(k));
    return true;
  }).slice(0, 5).map(p => ({ name: clip(p.name, 120), website: p.website }));
  return { found: { ...found, near: { place, list: near } }, next: '' };
}

async function groups({ env, row, answers, found }: Work): Promise<Done> {
  const b = business(answers, found);
  const raw = await ask<{ groups?: unknown }>(env, row, [
    'A business wants new customers who are themselves BUSINESSES, reached by a personal email. Say which kinds of business are most likely to buy.',
    MATERIAL,
    `<<<\nThe business: ${b.name}. ${b.what}\nIt wants to sell this first: ${b.first || b.services.join(', ')}\nEverything it sells: ${b.services.join(', ')}\nWho it says it works for: ${b.customers || 'not said'}\nWhere: ${b.places.map(p => p.name).join('; ')}\n>>>`,
    b.size === 'small' ? 'It wants small, independent businesses.' : b.size === 'large' ? 'It wants larger companies: several branches or many staff.' : '',
    '',
    'Give 6 different buyer groups, best first. Each is a kind of business that really needs what is sold first, again and again or for a lot of money. Never households, and never businesses that sell the same thing as this one.',
    'Return JSON only: {"groups":[{"title":"","who":"","why":"","fit":0,"trades":[]}]}',
    'title: 2 to 4 words, plural. who: under 18 words, which of them exactly. why: under 25 words, why THEY buy, starting with "They": "They must service a steriliser every year." No made-up numbers.',
    'fit: 0 to 100, how likely they are to need it. Be honest: they should differ.',
    'trades: 1 to 3 plain names a public business directory files such businesses under, plural, no places and no adjectives: "property management companies", "hotels", "dentists". The commonest name first.',
  ].filter(Boolean).join('\n'), 0.4, 'extract');
  const out: Group[] = (Array.isArray(raw.groups) ? raw.groups : []).slice(0, 6).map((g, i) => {
    const x = (g ?? {}) as Record<string, unknown>;
    return { id: `g${row.run}-${i + 1}`, title: clip(x.title, 60), who: clip(x.who, 160), why: clip(x.why, 220), fit: Math.max(0, Math.min(100, Math.round(Number(x.fit) || 0))), trades: list(x.trades, 60, 3), count: null };
  }).filter(g => g.title && g.trades.length);
  if (!out.length) throw new Said('The AI could not name anybody who buys from you.');
  return { found: { ...found, groups: out }, next: 'count' };
}

async function count({ env, answers, found }: Work): Promise<Done> {
  const all = found.groups ?? [];
  const next = all.find(g => !g.count);
  if (!next) return { found, next: '' };
  const c = await countPlaces(env, next.trades, business(answers, found).places.map(p => p.name));
  if (!c.ok) throw new Said('The business directory could not be read just now.');
  const counted = all.map(g => (g.id === next.id ? { ...g, count: { emails: c.emails, websites: c.websites, more: c.more, trades: c.trades } } : g));
  if (counted.some(g => !g.count)) return { found: { ...found, groups: counted }, next: 'count' };
  /* A kind the directory has no name for is nobody we can find. Theirs stays, and says so. */
  const kept = rankGroups(counted.filter(g => g.own || g.count!.trades.length));
  const best = bestGroup(kept);
  return { found: { ...found, groups: kept }, next: '', first: { picked: best ? [best] : [] } };
}

/** People to choose from: each chosen group in turn, one of each company, and nobody they told us to leave out. */
async function find({ env, answers, found }: Work): Promise<Done> {
  const b = business(answers, found);
  const chosen = (found.groups ?? []).filter(g => answers.picked?.includes(g.id));
  const look = { ...newLook(), ...found.look, removed: { ...newLook().removed, ...found.look?.removed } };
  const { open } = await gather(env, look, searchesFor(chosen, b.places), { size: POOL_SIZE, rivals: b.rivals, own: { name: b.name, site: found.site ?? '' } });
  const enough = look.pool.length >= LIST_SIZE * 2 || !open || look.searches >= 12;
  return { found: { ...found, look }, next: enough ? 'check' : 'find' };
}

const PER_CHECK = 12;
/** Is there a mail server, does the website say what we think it says, and would this one really buy? */
async function check({ env, row, answers, found }: Work): Promise<Done> {
  const look = structuredClone(found.look ?? newLook());
  const b = business(answers, found);
  /* One with a website first: we can say why it fits, and write to it about itself. */
  look.pool.sort((x, y) => Number(!x.website) - Number(!y.website));
  const some = look.pool.splice(0, Math.min(PER_CHECK, LIST_SIZE - look.list.length + 4));
  if (some.length) {
    const alive = await canBeMailed(env, some);
    look.removed.dead += some.length - alive.length;
    const titles = new Map((found.groups ?? []).map(g => [g.id, `${g.title}: ${g.who}`]));
    const told = Object.entries(answers.fit ?? {}).map(([ref, v]) => ({ p: look.list.find(l => l.ref === ref), v, why: answers.why?.[ref] ?? '' }));
    const notes = told.filter(t => t.p || t.why).map(t => `${t.v === 'good' ? 'GOOD' : 'NOT a fit'}: ${t.p ? `${t.p.name} (${t.p.category})` : 'one of them'}${t.why ? `. Why: ${t.why}` : ''}`);
    for (const { lead, keep, why } of await judge(env, row, alive, { sells: b.first || b.what, seller: b.name, size: b.size, as: g => titles.get(g) ?? '', notes })) {
      if (!keep) { look.removed.notfit.push({ name: lead.name, why }); continue; }
      lead.why = why;
      if (look.list.length < LIST_SIZE) look.list.push(lead); else look.pool.unshift(lead);
    }
    /* The ones we can say something about first. */
    look.list.sort((x, y) => Number(!x.why) - Number(!y.why));
    look.removed.notfit = look.removed.notfit.slice(-20);
    look.rounds++;
  }
  const now = { ...found, look };
  if (look.list.length < LIST_SIZE && look.rounds < 4) {
    if (look.pool.length) return { found: now, next: 'check' };
    if (!look.dry && look.searches < 16) return { found: now, next: 'find' };
  }
  /* An example already written to somebody still on the list stays. */
  return { found: now, next: look.list.length && !found.email ? 'write' : '' };
}

/** One email, to one of the ten, from what their own website says. */
async function write({ env, row, answers, found }: Work): Promise<Done> {
  const b = business(answers, found);
  const ten = found.look?.list ?? [];
  const to = ten.find(l => l.ref === answers.writeFor) ?? ten.find(l => l.about && answers.fit?.[l.ref] !== 'bad') ?? ten[0];
  if (!to) return { found: { ...found, email: null }, next: '' };
  const email = await writeLetter(env, row, {
    from: await signer(env, row.user_email, b.name), business: b.name, what: b.what, selling: b.first, to, need: found.groups?.find(g => g.id === to.group)?.why ?? '',
    change: answers.emailNote, last: found.email?.ref === to.ref ? found.email.body : '',
  });
  return { found: { ...found, email }, next: '' };
}

const JOBS: Record<Exclude<Job, ''>, (w: Work) => Promise<Done>> = { read, understand, near, groups, count, find, check, write };

/* ── Running them ── */

export const loadSetup = (env: Env, id: string, accountId: string) =>
  env.DB.prepare('SELECT * FROM crm_client_setups WHERE id = ? AND account_id = ?').bind(id, accountId).first<SetupRow>();

/**
 * One job of one set-up. Whoever holds the lease runs it; anybody else is
 * told the state as it is. A job that was started for a question since changed
 * (`run`) writes nothing.
 */
export async function stepSetup(env: Env, id: string, accountId: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `UPDATE crm_client_setups SET lease_until = ? WHERE id = ? AND account_id = ? AND status = 'open' AND job <> '' AND failed = '' AND lease_until < ? RETURNING *`,
  ).bind(later(LEASE), id, accountId, nowIso()).first<SetupRow>();
  if (!row || !row.job) return false;
  adoptSiteTestOrigin(env);
  const work: Work = { env, row, source: parse<Source>(row.source, {}), answers: parse<Answers>(row.answers, {}), found: parse<Found>(row.found, {}) };
  try {
    const d = await JOBS[row.job](work);
    /* `first` fills only what the customer has not answered: json_patch the other way round. */
    await env.DB.prepare(
      `UPDATE crm_client_setups SET found = ?, answers = json_patch(?, answers), job = ?, tries = 0, lease_until = '', updated_at = ? WHERE id = ? AND account_id = ? AND run = ?`,
    ).bind(JSON.stringify(d.found), JSON.stringify(d.first ?? {}), d.next, nowIso(), id, accountId, row.run).run();
  } catch (e) {
    const said = e instanceof Said ? e : null;
    if (!said) console.error('client setup', row.job, e);
    const stop = said?.stop || row.tries + 1 >= TRIES;
    await env.DB.prepare(
      `UPDATE crm_client_setups SET tries = ?, failed = ?, lease_until = '', updated_at = ? WHERE id = ? AND account_id = ? AND run = ?`,
    ).bind(row.tries + 1, stop ? (said?.message || 'Something went wrong on our side.') : '', nowIso(), id, accountId, row.run).run();
  }
  return true;
}

/** Every minute: the ones whose customer closed the page. A few, one or two jobs each, so nobody else waits. */
export async function runClientSetups(env: Env, budgetMs = 40_000): Promise<number> {
  const until = Date.now() + budgetMs;
  const rows = (await env.DB.prepare(
    `SELECT id, account_id FROM crm_client_setups WHERE job <> '' AND failed = '' AND status = 'open' AND seen_at < ? AND seen_at > ? AND lease_until < ? ORDER BY updated_at LIMIT 4`,
  ).bind(later(-AWAY), later(-2 * 86_400), nowIso()).all<{ id: string; account_id: string }>()).results ?? [];
  let n = 0;
  await Promise.all(rows.map(async r => {
    while (Date.now() < until && await stepSetup(env, r.id, r.account_id)) n++;
    await tell(env, r.id, r.account_id);
  }));
  return n;
}

/** "Your first list is ready", once, to somebody who left before it was. */
async function tell(env: Env, id: string, accountId: string): Promise<void> {
  const row = await env.DB.prepare(
    `UPDATE crm_client_setups SET told_at = ? WHERE id = ? AND account_id = ? AND job = '' AND failed = '' AND screen = 6 AND told_at = '' AND seen_at < ? RETURNING *`,
  ).bind(nowIso(), id, accountId, later(-AWAY)).first<SetupRow>();
  if (!row) return;
  const found = parse<Found>(row.found, {});
  const n = found.look?.list.length ?? 0;
  const name = business(parse<Answers>(row.answers, {}), found).name;
  if (!n) return;
  await notify(env, row.user_email, `Your first list is ready${name ? `: ${name}` : ''}`,
    `We found ${n} ${n === 1 ? 'business' : 'businesses'} that could buy from you, and wrote an example email to one of them. Nothing has been sent to anybody. Open it to say who fits and who does not.`,
    `/?setup=${encodeURIComponent(id)}`, 'See the list');
}
