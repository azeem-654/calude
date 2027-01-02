/**
 * The client finder's campaigns, done on the server (docs/CLIENT-FINDER-PLAN.md
 * §7 step 3). A campaign says who to look for; its jobs find businesses, check
 * each one, and stop when there are enough to ask the customer about.
 *
 * ── Nothing here sends, and nothing approves itself ──
 *
 * People it finds are `waiting`. Only a press by the customer makes one
 * `approved` (routes/clientCampaign.ts), and starting a stopped campaign,
 * asking for more people or changing its rules never does. Writing to the
 * approved is lib/clientSending.ts, and starts with a press of its own.
 *
 * ── Small jobs, as in the set-up ──
 *
 * One bounded job at a time, each naming the next (`nextJob`, which reads how
 * things stand rather than remembering a plan). The open page runs them by
 * asking; the every-minute cron carries on when it is closed.
 *
 * ── How it searches ──
 *
 * 1. The rules first ("must be", "must not be"), from a name and a place.
 * 2. A first handful, judged one by one against them.
 * 3. One of each company, and nobody already in this business workspace.
 * 4. When few pass, the ones turned away are read and the kinds reworded, once.
 * 5. Who to write to at each one that fits (`who`, lib/people.ts), before it is shown.
 * 6. The rest is a reserve: counted, and only read when more are asked for.
 */
import { dataGet, nowIso, type Env } from './db';
import { notify } from './office';
import { canFindPeople, findWho, jobsFor, type Pending } from './people';
import type { Who } from './peoplePlan';
import { countPlaces, placeFor, removedOf } from './placesIndex';
import { adoptSiteTestOrigin } from './readSite';
import { suppressedSet } from './suppression';
import { MATERIAL, Said, ask, canBeMailed, clip, gather, judge, list, signer, writeLetter } from './clientSearch';
import { companyKeys, isRival, newLook, parse, type Lead, type PlaceChoice } from './clientSetupPlan';
import {
  NO_BRIEF, NO_COUNTS, NO_TALLY, ROUND, ROUND_READS, ROUND_SEARCHES, apply, changesTo, cleanBrief, effect, emailKey, inWords, narrower, nextJob, real, shouldReword,
  type Brief, type CampaignRow, type Counts, type Job, type Op, type Said as LogLine, type Work,
} from './clientCampaignPlan';

const later = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
const LEASE = 150, TRIES = 2, AWAY = 45, AGAIN = 15 * 60, PER_CHECK = 12, POOL = 36;

/* ── Reading ── */

export const loadCampaign = (env: Env, id: string, accountId: string) =>
  env.DB.prepare('SELECT * FROM crm_client_campaigns WHERE id = ? AND account_id = ?').bind(id, accountId).first<CampaignRow>();

/** How many people each campaign of a business workspace has, by where they stand. */
export async function countsOf(env: Env, accountId: string, projectId: string): Promise<Map<string, Counts>> {
  const rows = (await env.DB.prepare("SELECT campaign_id AS id, stage, COUNT(*) AS n FROM crm_project_prospects WHERE account_id = ? AND project_id = ? AND campaign_id <> '' GROUP BY campaign_id, stage")
    .bind(accountId, projectId).all<{ id: string; stage: keyof Counts; n: number }>()).results ?? [];
  const out = new Map<string, Counts>();
  for (const r of rows) { const c = out.get(r.id) ?? { ...NO_COUNTS }; if (r.stage in c) c[r.stage] = r.n; out.set(r.id, c); }
  return out;
}
export async function countOne(env: Env, accountId: string, id: string): Promise<Counts> {
  const rows = (await env.DB.prepare('SELECT stage, COUNT(*) AS n FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ? GROUP BY stage').bind(accountId, id).all<{ stage: keyof Counts; n: number }>()).results ?? [];
  const c = { ...NO_COUNTS };
  for (const r of rows) if (r.stage in c) c[r.stage] = r.n;
  return c;
}

export interface Seller { name: string; what: string; services: string; site: string }
/** Who is writing: the business workspace's own profile. */
export async function sellerOf(env: Env, accountId: string, projectId: string): Promise<Seller | null> {
  const r = await env.DB.prepare('SELECT j.name, j.objective, p.profile FROM crm_projects j LEFT JOIN crm_portfolios p ON p.id = j.portfolio_id AND p.account_id = j.account_id WHERE j.id = ? AND j.account_id = ?')
    .bind(projectId, accountId).first<{ name: string; objective: string; profile: string | null }>();
  if (!r) return null;
  const p = parse<Record<string, unknown>>(r.profile ?? '{}', {});
  return { name: clip(p.companyName, 120) || r.name, what: clip(p.description, 900) || clip(r.objective, 600), services: clip(p.offer, 500), site: clip(p.website, 300) };
}

/* ── Making one ── */

export interface NewCampaign { id: string; accountId: string; projectId: string; email: string; name: string; kind: 'find' | 'import'; brief?: Partial<Brief>; work?: Work; job: Job; watched: boolean; log?: LogLine[] }
export function insertCampaign(env: Env, c: NewCampaign): D1PreparedStatement {
  const now = nowIso();
  return env.DB.prepare(
    `INSERT OR IGNORE INTO crm_client_campaigns (id, account_id, project_id, user_email, name, kind, brief, work, log, want, job, seen_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(c.id, c.accountId, c.projectId, c.email, c.name, c.kind, JSON.stringify(cleanBrief({ ...NO_BRIEF, ...c.brief })), JSON.stringify(c.work ?? {}), JSON.stringify(c.log ?? []), ROUND, c.job,
    /* Nobody has it open: the cron need not wait to see whether they do. */
    c.watched ? now : later(-AWAY * 2), now, now);
}

export const line = (by: 'you' | 'us', text: string, more: Partial<LogLine> = {}): LogLine => ({ id: crypto.randomUUID().slice(0, 12), at: nowIso(), by, text: clip(text, 900), ...more });
/** Added where it is stored, so two presses at once both stay. The oldest goes at 200. */
const LOG = "json_insert(CASE WHEN json_array_length(log) > 200 THEN json_remove(log, '$[0]') ELSE log END, '$[#]', json(?))";
export const addLine = (env: Env, r: Pick<CampaignRow, 'id' | 'account_id'>, l: LogLine) =>
  env.DB.prepare(`UPDATE crm_client_campaigns SET log = ${LOG}, updated_at = ? WHERE id = ? AND account_id = ?`).bind(JSON.stringify(l), nowIso(), r.id, r.account_id);

/* ── Changing one ── */

export interface Change { ok: boolean; /** People it would turn away: said first, done only with a yes. */ confirm?: number; ops: Op[] }
/**
 * Every change to who a campaign looks for comes through here. Somebody already
 * approved is never touched. Those waiting stay unless the change is about the
 * very place or kind they were found by, and then the customer is told how many
 * first. A stricter rule has them looked at again.
 */
export async function changeCampaign(env: Env, row: CampaignRow, asked: Op[], o: { confirm?: boolean; log?: LogLine; /** Our own rewording taken back is not done again. */ undo?: boolean } = {}): Promise<Change> {
  const before = cleanBrief(parse(row.brief, {}));
  /* A list the customer brought is theirs: only what is written to them can change. */
  const ops = real(before, asked).filter(x => row.kind === 'find' || 'to' in x && x.field !== 'size' && x.field !== 'reach');
  if (!ops.length) return { ok: true, ops };
  const fx = effect(before, ops);
  const mine = fx.search || fx.recheck || fx.people || fx.named
    ? (await env.DB.prepare("SELECT id, query, stage, COALESCE(json_extract(NULLIF(note, ''), '$.who.own'), 0) AS own FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ? AND stage IN ('waiting', 'checking', 'finding')").bind(row.account_id, row.id).all<{ id: string; query: string; stage: string; own: number }>()).results ?? [] : [];
  /* Those whose person is still being looked for may turn out to have one. */
  const gone = mine.filter(p => fx.drops(p.query) || (fx.named && p.stage === 'waiting' && !p.own));
  if (gone.length && !o.confirm) return { ok: false, confirm: gone.length, ops };

  const after = apply(before, ops);
  const now = nowIso();
  const log = o.log ? { ...o.log, ops } : null;
  const sets = ['brief = ?', 'updated_at = ?', ...(log ? [`log = ${LOG}`] : [])];
  const still = 'AND EXISTS (SELECT 1 FROM crm_client_campaigns WHERE id = ? AND run = ?)';
  const args: unknown[] = [JSON.stringify(after), now, ...(log ? [JSON.stringify(log)] : [])];
  const batch: D1PreparedStatement[] = [];
  if (fx.search || fx.recheck || fx.people || fx.named) {
    const work = parse<Work>(row.work, {});
    const where = ops.some(x => x.field === 'places' || x.field === 'trades');
    const next: Work = { ...work, lost: undefined, tired: false, round: { judged: 0, kept: 0 }, ...(fx.search ? { look: newLook() } : {}), ...(where ? { count: null, reworded: o.undo ? [] : undefined, broad: undefined } : {}), /* It greets whoever had the job before. */ ...(fx.people && work.email ? { email: undefined } : {}) };
    const left = mine.filter(p => !gone.includes(p));
    /* Some may still be being looked at for the change before this one. */
    const checking = fx.recheck ? left.length : left.filter(p => p.stage === 'checking').length;
    const c = await countOne(env, row.account_id, row.id);
    const rest = left.filter(p => !(fx.recheck || p.stage === 'checking'));
    const finding = fx.people ? rest.length : rest.filter(p => p.stage === 'finding').length;
    const counts: Counts = { ...c, checking, finding, waiting: left.length - checking - finding };
    for (let i = 0; i < gone.length; i += 80) {
      const some = gone.slice(i, i + 80);
      batch.push(env.DB.prepare(`DELETE FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ? AND stage IN ('waiting', 'checking', 'finding') AND id IN (${some.map(() => '?').join(',')}) ${still}`).bind(row.account_id, row.id, ...some.map(x => x.id), row.id, row.run + 1));
    }
    /* Another job: whoever was found goes, and the company's own address is back until the right person is found. */
    if (fx.people) batch.push(env.DB.prepare(`UPDATE crm_project_prospects SET stage = CASE stage WHEN 'waiting' THEN 'finding' ELSE stage END, email = CASE WHEN json_type(NULLIF(note, ''), '$.at') IS NULL THEN email ELSE json_extract(note, '$.at') END, person_name = '', person_role = '',
      note = json_remove(COALESCE(NULLIF(note, ''), '{}'), '$.who', '$.pend') WHERE account_id = ? AND campaign_id = ? AND stage IN ('waiting', 'checking', 'finding') ${still}`).bind(row.account_id, row.id, row.id, row.run + 1));
    if (fx.recheck) batch.push(env.DB.prepare(`UPDATE crm_project_prospects SET stage = 'checking' WHERE account_id = ? AND campaign_id = ? AND stage IN ('waiting', 'finding') ${still}`).bind(row.account_id, row.id, row.id, row.run + 1));
    sets.push('work = ?', 'job = ?', 'run = run + 1', 'tries = 0', "failed = ''", "lease_until = ''", "told_at = ''", 'seen_at = ?');
    args.push(JSON.stringify(next), row.status === 'on' ? nextJob(row.kind, after, next, counts, row.want) : '', now);
  }
  /* One transaction, so no job sees the new rules and the old people. Two boxes changed at once: the second starts again from what the first left, rather than undoing it. */
  const [done] = await env.DB.batch([env.DB.prepare(`UPDATE crm_client_campaigns SET ${sets.join(', ')} WHERE id = ? AND account_id = ? AND brief = ? AND run = ?`).bind(...args, row.id, row.account_id, row.brief, row.run), ...batch]);
  if (!done.meta.changes) {
    const again = await loadCampaign(env, row.id, row.account_id);
    return again && (again.brief !== row.brief || again.run !== row.run) ? changeCampaign(env, again, asked, o) : { ok: false, ops };
  }
  return { ok: true, ops };
}

/** Set the next job going from how things stand now. `patch`: what the press changes first. */
export async function carryOn(env: Env, row: CampaignRow, patch: { work?: Work; want?: number; status?: 'on' | 'stopped'; log?: LogLine } = {}): Promise<void> {
  const work = patch.work ?? parse<Work>(row.work, {});
  const want = patch.want ?? row.want, status = patch.status ?? row.status;
  const job = status === 'on' ? nextJob(row.kind, cleanBrief(parse(row.brief, {})), work, await countOne(env, row.account_id, row.id), want) : '';
  await env.DB.prepare(
    `UPDATE crm_client_campaigns SET work = ?, want = ?, status = ?, job = ?, run = run + 1, tries = 0, failed = '', lease_until = '', told_at = '', seen_at = ?, updated_at = ?${patch.log ? `, log = ${LOG}` : ''} WHERE id = ? AND account_id = ?`,
  ).bind(JSON.stringify(work), want, status, job, nowIso(), nowIso(), ...(patch.log ? [JSON.stringify(patch.log)] : []), row.id, row.account_id).run();
}

/* ── The chat ── */

/** What the customer asked for, as changes. Nothing is changed here. */
export async function understandChat(env: Env, row: CampaignRow, text: string): Promise<{ reply: string; ops: Op[] }> {
  const b = cleanBrief(parse(row.brief, {}));
  const c = await countOne(env, row.account_id, row.id);
  const w = parse<Work>(row.work, {});
  const m = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM crm_client_mails WHERE campaign_id = ?1 AND status IN ('sent', 'unsure')) AS sent, (SELECT COUNT(DISTINCT prospect_id) FROM crm_client_replies WHERE campaign_id = ?1 AND kind <> 'auto') AS replied").bind(row.id).first<{ sent: number; replied: number }>() ?? { sent: 0, replied: 0 };
  const before = parse<LogLine[]>(row.log, []).slice(-6).map(l => `${l.by === 'you' ? 'OWNER' : 'YOU'}: ${l.text}${l.ops ? ` [${inWords(l.ops).join('; ')}]` : ''}`);
  const raw = await ask<Record<string, unknown>>(env, row, [
    'You look after one campaign that finds businesses for its owner to write to. The owner just wrote to you. Work out which settings they want changed, and answer in one or two short, plain sentences.',
    MATERIAL,
    `The campaign now:\n${JSON.stringify({ name: row.name, whatIsOffered: b.offer, problemItSolves: b.problem, places: b.places.map(p => p.name), kinds: b.trades, mustBe: b.must, mustNotBe: b.not, neverWriteTo: b.never.slice(0, 20), size: b.size, jobsToWriteTo: b.roles, onlyNamedPeople: b.reach === 'person' })}`,
    `Facts: ${c.waiting} people wait for the owner's yes, ${c.approved} are approved, ${c.no} were turned down by the owner. ${w.count ? `The directory has about ${w.count.emails} such businesses with an email address.` : ''} ${m.sent} emails were sent and ${m.replied} people answered. Sending is ${row.send_on ? 'on' : 'off'}. The owner starts, pauses and sets sending on the Sending tab; you cannot send, approve or remove anybody.`,
    before.length ? `Said before:\n<<<\n${before.join('\n')}\n>>>` : '',
    `The owner's message:\n<<<\n${text}\n>>>`,
    'Return JSON only: {"reply":"","places_add":[],"places_remove":[],"kinds_add":[],"kinds_remove":[],"must_add":[],"must_remove":[],"not_add":[],"not_remove":[],"never_add":[],"jobs_add":[],"jobs_remove":[],"only_named":"","size":"","offer":"","problem":""}',
    'Leave out or leave empty everything they did not ask to change. To take something out, copy it exactly from the campaign. Change only what was asked, and do not add ideas of your own.',
    'places: "Town, State or County, Country". "Only" a place means add it and remove the others. kinds: names a public business directory uses, plural. must and not: short rules about a business, under 12 words, without "must": "a franchise", "open at weekends". never_add: names of single businesses. jobs: the job titles of the people to write to there, like "Production Manager". only_named: "yes" to write only to people with a work address of their own, "no" to use the company\'s address when nobody is found. size: small, large or any.',
    'reply: what you will change and nothing about how it turned out. If the message is a question, answer it from the facts above, or say you do not know. If it cannot be done with these settings, say so.',
  ].filter(Boolean).join('\n'), 0.1, 'extract');
  const add = await Promise.all(list(raw.places_add, 120, 6).map(async t => ({ typed: t, at: await placeFor(env, t) })));
  const places: PlaceChoice[] = add.filter(x => x.at.code === 'ok').map(x => ({ name: x.at.name, cc: x.at.cc, wider: x.at.wider }));
  const lost = add.filter(x => x.at.code !== 'ok').map(x => x.typed);
  const out = list(raw.places_remove, 120, 20).map(x => x.toLowerCase());
  let gone = [...b.places.filter(p => out.includes(p.name.toLowerCase())), ...narrower(b, places)];
  /* The new place could not be found: taking the old one out as well would leave nowhere to look. */
  if (lost.length && !places.length) gone = [];
  const size = String(raw.size ?? '');
  const ops: Op[] = [
    { field: 'places', add: places, out: gone },
    { field: 'trades', add: list(raw.kinds_add, 60, 6), out: list(raw.kinds_remove, 60, 8) },
    { field: 'must', add: list(raw.must_add, 160, 5), out: list(raw.must_remove, 160, 10) },
    { field: 'not', add: list(raw.not_add, 160, 5), out: list(raw.not_remove, 160, 10) },
    { field: 'never', add: list(raw.never_add, 120, 10), out: [] },
    { field: 'roles', add: list(raw.jobs_add, 60, 6), out: list(raw.jobs_remove, 60, 6) },
    ...(['yes', 'no'].includes(String(raw.only_named)) ? [{ field: 'reach', to: raw.only_named === 'yes' ? 'person' : 'any', was: b.reach } as Op] : []),
    ...(['any', 'small', 'large'].includes(size) ? [{ field: 'size', to: size, was: b.size } as Op] : []),
    ...(['offer', 'problem'] as const).filter(k => clip(raw[k], 400)).map(k => ({ field: k, to: clip(raw[k], 400), was: b[k] }) as Op),
  ];
  const reply = [clip(raw.reply, 500), lost.length ? `I could not find ${lost.join(' or ')}. Try the town with its state or country, like "Dallas, Texas".` : ''].filter(Boolean).join(' ');
  return { reply: reply || 'I did not understand that. Say who to leave out, or where to look.', ops: real(b, ops) };
}

/* ── The jobs ── */

interface Ctx { env: Env; row: CampaignRow; brief: Brief; work: Work }
interface Done { work: Work; brief?: Brief; /** Left out: worked out from how things stand. */ next?: Job }
const askAs = (r: CampaignRow) => ({ id: r.id, account_id: r.account_id, tries: r.tries });
const more = (w: Work, t: Partial<typeof NO_TALLY>): Work['tally'] => { const now = { ...NO_TALLY, ...w.tally }; for (const [k, n] of Object.entries(t)) now[k as keyof typeof now] += n ?? 0; return now; };

/** A name and a place become a whole campaign, for the customer to correct. */
async function draft({ env, row, brief, work }: Ctx): Promise<Done> {
  const me = await sellerOf(env, row.account_id, row.project_id);
  if (!me) throw new Said('The business this campaign belongs to was removed.', true);
  const raw = await ask<Record<string, unknown>>(env, askAs(row), [
    'A business starts a campaign to write to other BUSINESSES, and has only given it a name. Fill in the rest for its owner to check.',
    MATERIAL,
    `<<<\nThe business: ${me.name}. ${me.what}\nIt sells: ${me.services}\nThe campaign's name: ${row.name}\nWhere, in the owner's words: ${work.placeTyped || 'not said'}\n>>>`,
    'Return JSON only: {"offer":"","problem":"","place":"","kinds":[],"must":[],"not":[],"examples":[],"size":""}',
    'offer: one sentence, which of the things it sells these businesses would want. problem: one sentence, why THEY need it, starting with "They". No made-up numbers.',
    'place: only a town, state or country that the NAME itself says, written "Town, State or County, Country". Empty if the name says none.',
    'kinds: 1 to 4 plain names a public business directory files such businesses under, plural, without places or adjectives, the closest first. Only the businesses the NAME describes: for "Hotels in Dallas" hotels and motels, never the builders, suppliers, installers or consultants that serve hotels, and never businesses like the owner\'s own. One good kind is better than four loose ones.',
    'must: 1 to 3 short rules each business must meet, from the name and the offer, without the word must: "a practice with its own workshop". not: 1 to 4 kinds that often turn up in such a search and would be wrong: "a training school". Under 12 words each.',
    'examples: leave empty unless the material names some. size: small, large or any; any unless the name says otherwise.',
  ].join('\n'), 0.3, 'extract');
  const typed = work.placeTyped || clip(raw.place, 120);
  const at = typed ? await placeFor(env, typed) : null;
  let places = brief.places;
  if (at?.code === 'ok') places = [{ name: at.name, cc: at.cc, wider: at.wider, why: work.placeTyped ? '' : 'The name of the campaign says so.' }];
  else if (!typed && !places.length) {
    /* Nothing said where: the places of the last campaign, shown to be corrected. */
    const last = await env.DB.prepare("SELECT brief FROM crm_client_campaigns WHERE account_id = ? AND project_id = ? AND id <> ? AND kind = 'find' ORDER BY created_at DESC LIMIT 1").bind(row.account_id, row.project_id, row.id).first<{ brief: string }>();
    places = last ? cleanBrief(parse(last.brief, {})).places.map(p => ({ ...p, why: 'The same as your last campaign.' })) : [];
  }
  const next = cleanBrief({ ...brief, offer: raw.offer, problem: raw.problem, places, trades: raw.kinds, must: raw.must, not: raw.not, examples: raw.examples, size: raw.size });
  if (!next.trades.length) throw new Said('The AI could not tell which businesses that is. Say it another way in the name, like "Hotels in Dallas".');
  return { brief: next, work: { ...work, placeTyped: undefined, lost: at && at.code !== 'ok' ? typed : undefined, count: null } };
}

async function count({ env, brief, work }: Ctx): Promise<Done> {
  const c = await countPlaces(env, brief.trades, brief.places.map(p => p.name));
  if (!c.ok) throw new Said('The business directory could not be read just now.');
  return { work: { ...work, sites: await canFindPeople(env), count: { emails: c.emails, websites: c.websites, more: c.more, trades: c.trades } } };
}

/** Everybody this business workspace already has, its Contacts too: a customer of theirs must not get a first email. */
async function knownTo(env: Env, row: CampaignRow): Promise<Set<string>> {
  const [had, contacts] = await Promise.all([
    env.DB.prepare('SELECT name, email, website FROM crm_project_prospects WHERE account_id = ? AND project_id = ? ORDER BY found_at DESC LIMIT 8000').bind(row.account_id, row.project_id).all<{ name: string; email: string; website: string }>(),
    dataGet(env.DB, row.account_id, 'crm_contacts'),
  ]);
  const people = parse<{ name?: string; company?: string; email?: string; website?: string }[]>(contacts ?? '[]', []);
  return new Set([
    ...(had.results ?? []).flatMap(companyKeys),
    ...(Array.isArray(people) ? people : []).flatMap(p => companyKeys({ name: String(p.company ?? ''), email: String(p.email ?? ''), website: String(p.website ?? '') })),
  ]);
}

async function find({ env, row, brief, work }: Ctx): Promise<Done> {
  const look = structuredClone(work.look ?? newLook());
  const was = look.refs.length, same = look.removed.same;
  const me = await sellerOf(env, row.account_id, row.project_id);
  const trades = work.count?.trades.length ? work.count.trades : brief.trades;
  /* Asked anew each time: the owner may have saved or taken out the key since this campaign began. */
  const sites = await canFindPeople(env);
  const queue = trades.flatMap(trade => brief.places.map(p => ({ group: '', trade, place: p.name })));
  await gather(env, look, queue, { size: POOL, rivals: brief.never, own: { name: me?.name ?? '', site: me?.site ?? '' }, known: await knownTo(env, row), sites });
  const round = { judged: 0, kept: 0, ...work.round, searches: (work.round?.searches ?? 0) + 1 };
  return { work: { ...work, sites, look, round, tired: work.tired || round.searches >= ROUND_SEARCHES, tally: more(work, { looked: look.refs.length - was, same: look.removed.same - same }) } };
}

/** What the customer has said so far by choosing: the next ones are judged by it. */
async function lessons(env: Env, row: CampaignRow): Promise<string[]> {
  const rows = (await env.DB.prepare("SELECT name, category, stage, json_extract(note, '$.no') AS no FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ? AND stage IN ('no', 'approved') AND note <> '' ORDER BY stage = 'no' DESC, decided_at DESC LIMIT 20")
    .bind(row.account_id, row.id).all<{ name: string; category: string; stage: string; no: string | null }>()).results ?? [];
  return rows.map(r => `${r.stage === 'no' ? 'NOT a fit' : 'GOOD'}: ${r.name} (${r.category})${r.no ? `. Why: ${r.no}` : ''}`);
}
const judgeAs = async (x: Ctx, leads: Lead[]) => {
  const me = await sellerOf(x.env, x.row.account_id, x.row.project_id);
  return judge(x.env, askAs(x.row), leads, {
    sells: x.brief.offer || me?.services || '', seller: me?.name ?? '', size: x.brief.size, as: () => x.row.name, strict: x.work.broad, must: x.brief.must, not: x.brief.not,
    notes: [...await lessons(x.env, x.row), ...x.brief.examples.map(e => `GOOD: ${e}`)],
  });
};

/** Fewer after a failure: the same question at the same low temperature would get the same answer. */
const perCheck = (row: CampaignRow) => row.tries ? PER_CHECK / 3 : PER_CHECK;

async function check(x: Ctx): Promise<Done> {
  const { env, row, brief, work } = x;
  const look = structuredClone(work.look ?? newLook());
  look.pool.sort((a, b) => Number(!a.website) - Number(!b.website));
  const some = look.pool.splice(0, perCheck(row)).filter(p => !isRival(p, brief.never, { name: '', site: '' }));
  const no = await suppressedSet(env, row.account_id);
  const asked = some.filter(p => !no.has(p.email));
  const alive = [...await canBeMailed(env, asked.filter(p => p.email)), ...asked.filter(p => !p.email)];
  const out = await judgeAs(x, alive);
  const keep = out.filter(j => j.keep);
  const now = nowIso();
  const w: Work = {
    ...work, look, tally: more(work, { stopped: some.length - asked.length, dead: asked.length - alive.length, notfit: out.length - keep.length }),
    round: { ...work.round, judged: (work.round?.judged ?? 0) + out.length, kept: (work.round?.kept ?? 0) + keep.length },
    away: [...out.filter(j => !j.keep).map(j => ({ name: j.lead.name, why: j.why })), ...(work.away ?? [])].filter((a, i, all) => all.findIndex(b => b.name === a.name) === i).slice(0, 20),
  };
  w.tired = w.round!.judged >= ROUND_READS;
  /* A change made meanwhile (`run`) means these were found for another question: nothing is added then. */
  if (keep.length) {
    await env.DB.batch(keep.map(({ lead: p, why }) => env.DB.prepare(
      `INSERT OR IGNORE INTO crm_project_prospects (id, account_id, project_id, campaign_id, stage, ref, name, email, phone, website, address, category, email_status, query, source, status, found_at, note)
       SELECT ?,?,?,?, 'finding', ?,?,?,?,?,?,?,?,?, 'free', 'ready', ?, ? WHERE EXISTS (SELECT 1 FROM crm_client_campaigns WHERE id = ? AND run = ?)`,
    ).bind(`pp-${crypto.randomUUID()}`, row.account_id, row.project_id, row.id, p.ref, p.name, p.email, p.phone.slice(0, 40), p.website.slice(0, 300), p.address.slice(0, 300), p.category.slice(0, 80),
      p.emailStatus, p.query.slice(0, 200), now, JSON.stringify({ about: p.about, why, at: p.email }), row.id, row.run)));
  }
  return { work: w, ...(shouldReword(w) ? { next: 'reword' as Job } : {}) };
}

/** Most were turned away. Read what they were, and ask the directory for better kinds: shown to the customer, and theirs to change back. */
async function reword({ env, row, brief, work }: Ctx): Promise<Done> {
  const none = !work.count?.emails && !(work.sites && work.count?.websites);
  const raw = await ask<{ kinds?: unknown }>(env, askAs(row), [
    none ? 'A public business directory has nothing under the names a search used. Choose the kinds it may file these businesses under instead.' : 'A search of a public business directory brings up the wrong businesses. Choose better words to search it with.',
    MATERIAL,
    `<<<\nWanted: ${row.name}. Each must be: ${brief.must.join('; ') || 'not said'}. Must not be: ${brief.not.join('; ') || 'not said'}.\nSearched for: ${brief.trades.join(', ')}\n${none ? 'Brought up: nothing at all.' : `Brought up, and wrong:\n${(work.away ?? []).slice(0, 15).map(a => `- ${a.name}${a.why ? `: ${a.why}` : ''}`).join('\n')}`}\n>>>`,
    `Return JSON only: {"kinds":[]}. kinds: 1 to 4 plain, plural names a business directory files the WANTED businesses under, the best first. Never those that build for, supply or advise such businesses.${none ? ' Go one step broader, as a directory would: for "Olive presses" it may be "Food manufacturers". Each one found is checked afterwards, so a broad kind is fine and a different trade is not.' : ''} Keep one of the old ones only if it still fits.`,
  ].join('\n'), 0.2, 'extract');
  const kinds = list(raw.kinds, 60, 4);
  const c = kinds.length ? await countPlaces(env, kinds, brief.places.map(p => p.name)) : null;
  const ops = c?.ok && (c.emails || work.sites && c.websites) ? changesTo(brief, { trades: kinds }) : [];
  /* No better words: go on with the old ones, and do not ask again. */
  if (!ops.length || !c) return { work: { ...work, reworded: [] } };
  const after = apply(brief, ops);
  await addLine(env, row, line('us', none ? 'The directory has none under those names, so I changed what I search for and will keep only the ones that fit.' : 'Most of the first ones did not fit your rules, so I changed what I search for.', { ops })).run();
  return { brief: after, work: { ...work, reworded: kinds, broad: none, look: newLook(), count: { emails: c.emails, websites: c.websites, more: c.more, trades: c.trades } } };
}

interface PRow { id: string; ref: string; name: string; email: string; phone: string; website: string; address: string; category: string; query: string; email_status: string; person_name: string; person_role: string; note: string }
const P = 'id, ref, name, email, phone, website, address, category, query, email_status, person_name, person_role, note';
const leadOf = (r: PRow): Lead & { id: string } => ({ id: r.id, ref: r.ref, name: r.name, email: r.email, phone: r.phone, website: r.website, address: r.address, category: r.category, country: '', group: '', about: parse<{ about?: string }>(r.note, {}).about ?? '', why: '', emailStatus: r.email_status, query: r.query });
const waitingOnUs = (x: Ctx, n: number, stage = 'checking') => x.env.DB.prepare(`SELECT ${P} FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ? AND stage = ? ORDER BY id LIMIT ?`).bind(x.row.account_id, x.row.id, stage, n).all<PRow>().then(r => r.results ?? []);

/** The rules got stricter: those waiting are looked at again. */
async function recheck(x: Ctx): Promise<Done> {
  const { env, row, brief, work } = x;
  const rows = await waitingOnUs(x, perCheck(row));
  const leads = rows.map(leadOf);
  const own = leads.filter(l => !isRival(l, brief.never, { name: '', site: '' }));
  const out = await judgeAs(x, own);
  const byRef = new Map(leads.map(l => [l.ref, l.id]));
  const gone = [...leads.filter(l => !own.includes(l)).map(l => ({ lead: l as Lead, why: 'On your never-write list' })), ...out.filter(j => !j.keep)];
  /* Judged by rules that were changed meanwhile (`run`): left for the next look. */
  const only = "AND account_id = ? AND stage = 'checking' AND EXISTS (SELECT 1 FROM crm_client_campaigns WHERE id = ? AND run = ?)";
  if (rows.length) {
    await env.DB.batch([
      ...out.filter(j => j.keep).map(j => env.DB.prepare(`UPDATE crm_project_prospects SET stage = CASE WHEN json_type(note, '$.who') IS NULL THEN 'finding' ELSE 'waiting' END, note = json_patch(note, ?) WHERE id = ? ${only}`).bind(JSON.stringify({ why: j.why, about: j.lead.about }), byRef.get(j.lead.ref), row.account_id, row.id, row.run)),
      ...gone.map(j => env.DB.prepare(`DELETE FROM crm_project_prospects WHERE id = ? ${only}`).bind(byRef.get(j.lead.ref), row.account_id, row.id, row.run)),
    ]);
  }
  return { work: { ...work, tally: more(work, { notfit: gone.length }), away: [...gone.map(j => ({ name: j.lead.name, why: j.why })), ...(work.away ?? [])].slice(0, 20) } };
}

/** Companies one `who` job looks into: five pages each, and a wait for the supplier. */
const PER_WHO = 5;

/** Which of these addresses somebody in this business workspace already has: another prospect, or one of its Contacts. */
async function taken(env: Env, row: CampaignRow, rows: PRow[], emails: string[]): Promise<Set<string>> {
  if (!emails.length) return new Set();
  const [had, contacts] = await Promise.all([
    env.DB.prepare(`SELECT id, email FROM crm_project_prospects WHERE account_id = ? AND project_id = ? AND email IN (${emails.map(() => '?').join(',')})`).bind(row.account_id, row.project_id, ...emails).all<{ id: string; email: string }>(),
    dataGet(env.DB, row.account_id, 'crm_contacts'),
  ]);
  const own = new Map(rows.map(r => [r.id, r.email])), people = parse<{ email?: string }[]>(contacts ?? '[]', []);
  return new Set([...(had.results ?? []).filter(h => !own.has(h.id)).map(h => h.email), ...(Array.isArray(people) ? people : []).map(p => String(p.email ?? '').toLowerCase())]);
}

/**
 * Who to write to at each one that fits, and then it is shown. Somebody who
 * asked to be left alone, or is a contact already, is not replaced by their
 * company's shared address: that would be writing to them by another door.
 */
async function who(x: Ctx): Promise<Done> {
  const { env, row, brief, work } = x;
  if (!brief.roles.length) return { work, brief: cleanBrief({ ...brief, roles: await jobsFor(env, askAs(row), { ...brief, name: row.name }) }) };
  const rows = await waitingOnUs(x, PER_WHO, 'finding');
  if (!rows.length) return { work };
  type Note = { at?: string; pend?: Pending };
  const notes = new Map(rows.map(r => [r.id, parse<Note>(r.note, {})]));
  const shared = (r: PRow) => notes.get(r.id)?.at ?? r.email;
  const ccOf = (r: PRow) => { const at = r.query.slice(r.query.indexOf('|') + 1); return brief.places.find(p => p.name.toLowerCase() === at)?.cc ?? (brief.places.length === 1 ? brief.places[0].cc : ''); };
  const { found, note } = await findWho(env, askAs(row), rows.map(r => ({ id: r.id, name: r.name, website: r.website, email: shared(r), cc: ccOf(r), pend: notes.get(r.id)?.pend })), brief.roles);

  const emails = [...new Set([...found.values()].map(f => f.email).filter(Boolean))];
  const [no, had, alive, listed] = await Promise.all([
    suppressedSet(env, row.account_id), taken(env, row, rows, emails),
    canBeMailed(env, emails.map(email => ({ email, emailStatus: '' }))),
    removedOf(env, emails),
  ]);
  if (!listed) throw new Said('The list of people who must not be emailed could not be read just now.');
  const on = new Map(alive.map(a => [a.email, a.emailStatus]));
  const only = "AND account_id = ? AND stage = 'finding' AND EXISTS (SELECT 1 FROM crm_client_campaigns WHERE id = ? AND run = ?)";
  const q: D1PreparedStatement[] = [], t = { own: 0, guess: 0, named: 0, shared: 0, nobody: 0, stopped: 0, same: 0 };
  const drop = (r: PRow) => q.push(env.DB.prepare(`DELETE FROM crm_project_prospects WHERE id = ? ${only}`).bind(r.id, row.account_id, row.id, row.run));
  const changed = new Set<string>(), twice = new Set<string>();
  for (const r of rows) {
    const f = found.get(r.id);
    if (f?.pend) { q.push(env.DB.prepare(`UPDATE crm_project_prospects SET note = json_set(note, '$.pend', json(?)) WHERE id = ? ${only}`).bind(JSON.stringify(f.pend), r.id, row.account_id, row.id, row.run)); continue; }
    const mail = f?.email ?? '';
    if (mail && (no.has(mail) || listed.has(mail))) { t.stopped++; drop(r); continue; }
    if (mail && (had.has(mail) || twice.has(mail))) { t.same++; drop(r); continue; }
    const own = !!mail && on.has(mail), email = own ? mail : shared(r);
    if (!email || (brief.reach === 'person' && !own)) { t.nobody++; drop(r); continue; }
    twice.add(email);
    t[own ? (f?.how === 'guess' ? 'guess' : 'own') : f?.name ? 'named' : 'shared']++;
    const kind: Who = { how: f?.how ?? '', own, via: f?.via, page: f?.page, profile: f?.profile };
    changed.add(r.ref);
    q.push(env.DB.prepare(`UPDATE crm_project_prospects SET stage = 'waiting', email = ?, email_status = ?, person_name = ?, person_role = ?, note = json_set(json_remove(CASE WHEN note = '' THEN '{}' ELSE note END, '$.pend'), '$.who', json(?), '$.at', ?) WHERE id = ? ${only}`)
      .bind(email, own ? on.get(mail)! : r.email_status, f?.name ?? '', f?.role ?? '', JSON.stringify(kind), shared(r), r.id, row.account_id, row.id, row.run));
  }
  if (q.length) await env.DB.batch(q);
  const w: Work = { ...work, whoNote: note || undefined, tally: more(work, t) };
  /* The example was written to "the team", or to somebody else. */
  if (w.email && changed.has(w.email.ref) && found.size) { const r = rows.find(p => p.ref === w.email!.ref), f = r && found.get(r.id); if (f?.name) { w.writeFor = w.email.ref; w.email = undefined; } }
  return { work: w };
}

/** The customer's own list: is there a mail server for each, and has any of them asked to be left alone? */
async function mail(x: Ctx): Promise<Done> {
  const { env, row, work } = x;
  const rows = await waitingOnUs(x, 40);
  const no = await suppressedSet(env, row.account_id);
  const people = rows.map(r => ({ id: r.id, email: r.email, emailStatus: '' }));
  const asked = people.filter(p => !no.has(p.email));
  const alive = await canBeMailed(env, asked);
  const on = new Set(alive.map(p => p.id));
  if (people.length) {
    await env.DB.batch(people.map(p => (on.has(p.id)
      ? env.DB.prepare("UPDATE crm_project_prospects SET stage = 'waiting', status = 'ready', email_status = ? WHERE id = ? AND account_id = ? AND stage = 'checking'").bind(p.emailStatus, p.id, row.account_id)
      : env.DB.prepare("DELETE FROM crm_project_prospects WHERE id = ? AND account_id = ? AND stage = 'checking'").bind(p.id, row.account_id))));
  }
  return { work: { ...work, tally: more(work, { stopped: people.length - asked.length, dead: asked.length - alive.length }) } };
}

/** One example, to somebody really on the list. */
async function write({ env, row, brief, work }: Ctx): Promise<Done> {
  const pick = (where: string, ...args: unknown[]) => env.DB.prepare(`SELECT ${P} FROM crm_project_prospects WHERE account_id = ? AND campaign_id = ? AND stage IN ('waiting', 'approved') ${where} LIMIT 1`).bind(row.account_id, row.id, ...args).first<PRow>();
  const to = (work.writeFor ? await pick('AND ref = ?', work.writeFor) : null) ?? await pick("ORDER BY COALESCE(json_extract(NULLIF(note, ''), '$.why'), '') <> '' DESC, website <> '' DESC, found_at");
  const me = await sellerOf(env, row.account_id, row.project_id);
  if (!to || !me) return { work: { ...work, email: null }, next: '' };
  const email = await writeLetter(env, askAs(row), {
    from: await signer(env, row.user_email, me.name), business: me.name, what: me.what, selling: brief.offer || me.services, to: { ...leadOf(to), person: to.person_name, role: to.person_role }, need: brief.problem,
    change: work.emailNote, last: work.email?.ref === to.ref ? work.email.body : '',
  });
  return { work: { ...work, writeFor: undefined, emailNote: undefined, emailFailed: undefined, email: { ...email, key: emailKey(brief) } } };
}

const JOBS: Record<Exclude<Job, ''>, (x: Ctx) => Promise<Done>> = { draft, count, find, check, who, reword, recheck, mail, write };

/** One job of one campaign, by whoever holds the lease. One started before a change writes nothing. */
export async function stepCampaign(env: Env, id: string, accountId: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `UPDATE crm_client_campaigns SET lease_until = ? WHERE id = ? AND account_id = ? AND status = 'on' AND job <> '' AND failed = '' AND lease_until < ? RETURNING *`,
  ).bind(later(LEASE), id, accountId, nowIso()).first<CampaignRow>();
  if (!row || !row.job) return false;
  adoptSiteTestOrigin(env);
  const brief = cleanBrief(parse(row.brief, {}));
  try {
    const d = await JOBS[row.job]({ env, row, brief, work: parse<Work>(row.work, {}) });
    const next = d.next ?? nextJob(row.kind, d.brief ?? brief, d.work, await countOne(env, accountId, id), row.want);
    await env.DB.prepare(`UPDATE crm_client_campaigns SET work = ?, job = ?${d.brief ? ', brief = ?' : ''}, tries = 0, lease_until = '', updated_at = ? WHERE id = ? AND account_id = ? AND run = ?`)
      .bind(JSON.stringify(d.work), next, ...(d.brief ? [JSON.stringify(d.brief)] : []), nowIso(), id, accountId, row.run).run();
  } catch (e) {
    const said = e instanceof Said ? e : null;
    if (!said) console.error('client campaign', row.job, e);
    const stop = said?.stop || row.tries + 1 >= TRIES;
    /* The people are found and checked: an example that could not be written is said beside them, and stops nothing. */
    if (stop && row.job === 'write') {
      const work = parse<Work>(row.work, {});
      const w: Work = { ...work, writeFor: undefined, emailNote: undefined, email: work.email ?? null, emailFailed: said?.message || 'The example could not be written just now.' };
      await env.DB.prepare(`UPDATE crm_client_campaigns SET work = ?, job = ?, tries = 0, lease_until = '', updated_at = ? WHERE id = ? AND account_id = ? AND run = ?`)
        .bind(JSON.stringify(w), nextJob(row.kind, brief, w, await countOne(env, accountId, id), row.want), nowIso(), id, accountId, row.run).run();
      return true;
    }
    await env.DB.prepare(`UPDATE crm_client_campaigns SET tries = ?, failed = ?, lease_until = '', updated_at = ? WHERE id = ? AND account_id = ? AND run = ?`)
      .bind(row.tries + 1, stop ? (said?.message || 'Something went wrong on our side.') : '', nowIso(), id, accountId, row.run).run();
  }
  return true;
}

/** Every minute: the ones nobody has open. */
export async function runClientCampaigns(env: Env, budgetMs = 40_000): Promise<number> {
  const until = Date.now() + budgetMs;
  /* A failure while nobody is looking is tried again by itself: an AI that was busy must not cost them the night. */
  await env.DB.prepare("UPDATE crm_client_campaigns SET failed = '', tries = 0, updated_at = ? WHERE failed <> '' AND job <> '' AND status = 'on' AND seen_at < ? AND seen_at > ? AND updated_at < ?")
    .bind(nowIso(), later(-AWAY), later(-86_400), later(-AGAIN)).run();
  const rows = (await env.DB.prepare(
    `SELECT id, account_id FROM crm_client_campaigns WHERE job <> '' AND failed = '' AND status = 'on' AND seen_at < ? AND seen_at > ? AND lease_until < ? ORDER BY updated_at LIMIT 4`,
  ).bind(later(-AWAY), later(-2 * 86_400), nowIso()).all<{ id: string; account_id: string }>()).results ?? [];
  let n = 0;
  await Promise.all(rows.map(async r => {
    while (Date.now() < until && await stepCampaign(env, r.id, r.account_id)) n++;
    await tell(env, r.id, r.account_id);
  }));
  return n;
}

/** "People are waiting for your yes", or that there is nobody, once for each time they were asked for. */
async function tell(env: Env, id: string, accountId: string): Promise<void> {
  const { waiting, approved, checking, finding } = await countOne(env, accountId, id);
  if (checking || finding) return;
  const row = await env.DB.prepare(`UPDATE crm_client_campaigns SET told_at = ? WHERE id = ? AND account_id = ? AND job = '' AND failed = '' AND status = 'on' AND told_at = '' AND seen_at < ? RETURNING *`)
    .bind(nowIso(), id, accountId, later(-AWAY)).first<CampaignRow>();
  if (!row) return;
  const to = `/campaigns/${encodeURIComponent(id)}?tab=people`;
  if (!waiting) {
    await notify(env, row.user_email, approved ? `Nobody new found: ${row.name}` : `Nobody found yet: ${row.name}`,
      'We looked, and found no more businesses that fit. The campaign says what was looked at and why they were left out. A wider place or a looser rule usually helps.', to, 'Open the campaign');
    return;
  }
  await notify(env, row.user_email, `${waiting} ${waiting === 1 ? 'business is' : 'businesses are'} ready to check: ${row.name}`,
    'We found and checked them for your campaign. Nothing has been sent to anybody. Look through the list and approve the ones you want to write to.', to, 'See the list');
}
