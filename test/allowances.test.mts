/**
 * Plan allowances: the rules (worker/src/lib/allowances.ts), the counting and
 * refusals (worker/src/lib/allowanceStore.ts) on a real SQLite with every
 * migration applied, and that the site's price cards, Plan & billing and the
 * server read one table.
 *
 *   npm run test:allowances
 */
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import {
  CARD_PLANS, CUSTOM_OFFER, INCLUDED, LEGACY_CENTS, METERS, METER_IDS, OWNER_LIMITS, PLAN_DEFS, SOLD_PLANS, TRIAL_LIMITS, UNLIMITED, annualSaving,
  applyOverrides, cleanLimit, comparison, effectivePlans, featureLines, fill, formatLimit, limitsFor, periodEnd, periodOf, planByAmount, planDef,
  refusalText, soldAt, upgradeFor, verdict, meterOf,
} from '../worker/src/lib/allowances';
import { check, counted, readAll, record, roomFor, standingOf, take } from '../worker/src/lib/allowanceStore';
import { handleAllowances } from '../worker/src/routes/allowances';
import { PLAN_RESELL, sessionKey } from '../worker/src/lib/db';
import { CALLER_PLANS, OFFICE_PLANS, OFFICE_TRIAL, OVERTIME_PACKS, STAFF_ROLES, STAFF_WORK_MINUTES, addOnPrice, formatAddOn } from '../worker/src/lib/allowances';
import { belowMinimum, billLines, billTotal, firstPeriod, leaveAt, monthEndOf, nextPeriod, noticeAt, overtimeLine, share } from '../worker/src/lib/officeBill';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d: unknown = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${JSON.stringify(d).slice(0, 400)}`}`); };

/* ── The rules ── */
console.log('Rules');
ok('every plan names every meter', PLAN_DEFS.every(p => METER_IDS.every(id => typeof p.limits[id] === 'number')) && METER_IDS.every(id => typeof TRIAL_LIMITS[id] === 'number'));
const SOLD = SOLD_PLANS(), CARDS = CARD_PLANS();
ok('new customers see exactly Advanced (id growth) $97, Scale $297 and Custom', SOLD.map(p => `${p.id}:${p.monthlyCents}`).join() === 'growth:9700,scale:29700' && CARDS.map(p => p.id).join() === 'growth,scale,custom');
ok('Starter and Pro are kept as legacy, with what their subscribers bought', planDef('starter')!.kind === 'legacy' && planDef('pro')!.kind === 'legacy' && limitsFor('plan', 'starter').ai_shorts === 30 && limitsFor('plan', 'pro').autopilot_projects === 40 && limitsFor('plan', 'growth').ai_shorts === 100);
ok('Custom has no price; the legacy plan is on no card', planDef('custom')!.monthlyCents === 0 && !CARDS.some(p => p.kind === 'legacy'));
ok('plans are in ascending price', SOLD.every((p, i) => i === 0 || p.monthlyCents > SOLD[i - 1].monthlyCents));
ok('no plan allows less than the one below it (Custom last)', CARDS.every((p, i) => i === 0 || METER_IDS.every(id => p.limits[id] < 0 || (CARDS[i - 1].limits[id] >= 0 && p.limits[id] >= CARDS[i - 1].limits[id]))));
ok('a legacy Agency subscriber keeps unlimited projects and sub-accounts', limitsFor('plan', 'agency').autopilot_projects === UNLIMITED && limitsFor('plan', 'agency').sub_accounts === UNLIMITED && limitsFor('plan', 'agency').ai_shorts === 1000);
ok('the trial allows no more than Starter, except where it is equal', METER_IDS.every(id => TRIAL_LIMITS[id] <= PLAN_DEFS[0].limits[id]));
ok('the plans on sale are sold yearly too, at ten months\' price (the discount they always had)', SOLD.every(p => p.annualCents === p.monthlyCents * 10) && planDef('growth')!.annualCents === 97000 && planDef('scale')!.annualCents === 297000);
ok('the $97 plan is called Advanced on every screen, its id unchanged', planDef('growth')!.name === 'Advanced');
ok('Scale allows more than legacy Pro on every meter', METER_IDS.every(id => planDef('scale')!.limits[id] > planDef('pro')!.limits[id]));
ok('…and no more than Custom starts at', METER_IDS.every(id => planDef('custom')!.limits[id] < 0 || planDef('scale')!.limits[id] <= planDef('custom')!.limits[id]));
ok('legacy yearly prices were ten months (two free)', ['starter', 'pro'].every(id => (LEGACY_CENTS[id as 'pro'] ?? []).includes(planDef(id)!.monthlyCents * 10)) && annualSaving({ monthlyCents: 4900, annualCents: 49000 }) === 9800);
ok('every price on sale is distinct, so an amount names one plan', new Set(SOLD.map(p => p.monthlyCents)).size === SOLD.length);
ok('the owner is unlimited on every meter', METER_IDS.every(id => OWNER_LIMITS[id] === UNLIMITED) && limitsFor('owner', 'starter') === OWNER_LIMITS);
ok('a trial — running or ended — gets the trial numbers', limitsFor('trial', 'agency').ai_shorts === TRIAL_LIMITS.ai_shorts && limitsFor('ended', 'pro').autopilot_projects === TRIAL_LIMITS.autopilot_projects);
ok('a plan gets its own numbers', limitsFor('plan', 'growth').ai_shorts === 100 && limitsFor('plan', 'agency').autopilot_projects === UNLIMITED);
ok('an unknown plan is held to Starter', limitsFor('plan', 'mystery').ai_shorts === PLAN_DEFS[0].limits.ai_shorts);
ok('a customer given Custom gets Custom\'s numbers', limitsFor('plan', 'custom').ai_shorts === planDef('custom')!.limits.ai_shorts);
ok('an owner change wins, a bad one is ignored', limitsFor('plan', 'starter', { starter: { ai_shorts: 45, social_posts: -7 as never } }).ai_shorts === 45 && limitsFor('plan', 'starter', { starter: { social_posts: -7 } }).social_posts === 60);
ok('limits are whole numbers from 0, or -1', cleanLimit('12') === 12 && cleanLimit(-1) === -1 && cleanLimit(-2) === null && cleanLimit(1.5) === null && cleanLimit('') === null && cleanLimit(true) === null);
ok('verdict: room, none, unlimited', verdict(29, 30).ok && !verdict(30, 30).ok && verdict(30, 30).left === 0 && !verdict(25, 30, 6).ok && verdict(1e9, UNLIMITED).ok);
ok('fill: a bar, and none for unlimited', fill({ used: 15, limit: 30 }) === 0.5 && fill({ used: 99, limit: UNLIMITED }) === 0 && fill({ used: 40, limit: 30 }) === 1);
ok('the plan that raises Shorts above Starter is Advanced', upgradeFor('ai_shorts', { kind: 'plan', planId: 'starter' })?.id === 'growth');
ok('from the trial, the first plan on sale', upgradeFor('autopilot_projects', { kind: 'trial', planId: 'starter' })?.id === 'growth');
ok('from legacy Starter, Advanced', upgradeFor('autopilot_projects', { kind: 'plan', planId: 'starter' })?.id === 'growth');
ok('from Advanced, Scale', upgradeFor('ai_shorts', { kind: 'plan', planId: 'growth' })?.id === 'scale');
ok('above Scale, Custom raises it', upgradeFor('ai_shorts', { kind: 'plan', planId: 'scale' })?.id === 'custom');
ok('above legacy Pro, Scale raises it (Scale is above Pro on every meter)', upgradeFor('ai_shorts', { kind: 'plan', planId: 'pro' })?.id === 'scale' && upgradeFor('login_addresses', { kind: 'plan', planId: 'pro' })?.id === 'scale');
ok('nothing raises an unlimited meter', upgradeFor('autopilot_projects', { kind: 'plan', planId: 'agency' }) === null && upgradeFor('ai_shorts', { kind: 'owner', planId: '' }) === null);
ok('formatLimit says Unlimited', formatLimit(UNLIMITED) === 'Unlimited' && formatLimit(1500) === '1,500' && formatLimit(300, meterOf('video_minutes')) === '300 min');

/* ── Periods ── */
console.log('Periods');
ok('a month is UTC', periodOf(new Date('2026-10-31T23:59:59Z')) === 'm:2026-10' && periodOf(new Date('2026-11-01T00:00:00Z')) === 'm:2026-11');
ok('it starts again on the 1st', periodEnd('m:2026-10') === '2026-11-01T00:00:00.000Z' && periodEnd('m:2026-12') === '2027-01-01T00:00:00.000Z');

/* ── Words ── */
console.log('Words');
const shortsMsg = refusalText(meterOf('ai_shorts')!, 30, 30, 'Starter', { name: 'Advanced', limit: 100 }, periodEnd('m:2026-10'));
ok('a monthly refusal names the plan, the numbers, the date and the plan that raises it',
  /30 AI Shorts on Starter/.test(shortsMsg) && /30 of 30/.test(shortsMsg) && /1 November/.test(shortsMsg) && /Advanced includes 100 a month/.test(shortsMsg), shortsMsg);
const projMsg = refusalText(meterOf('autopilot_projects')!, 2, 2, 'Free trial', { name: 'Starter', limit: 3 });
ok('a count refusal says what exists and how to make room', /Free trial includes 2 AI Autopilot business workspaces and 2 exist/.test(projMsg) && /delete one/.test(projMsg), projMsg);
ok('a workflow refusal is about the one project', /This business workspace already has 6 of the 6 workflows/.test(refusalText(meterOf('workflows_per_project')!, 6, 6, 'Starter', null)));

/* ── One table: the site, Plan & billing and the server ── */
console.log('One table');
const n = (v: number) => v < 0 ? 'Unlimited' : v.toLocaleString('en-US');
ok('price cards are generated from the limits', SOLD.every(p => {
  const lines = featureLines(p).join(' | ');
  return (['ai_shorts', 'long_videos', 'social_posts', 'blog_articles', 'ai_emails', 'prospects_found', 'ai_requests', 'autopilot_projects', 'workflows_per_project', 'sub_accounts', 'login_addresses'] as const)
    .every(id => lines.includes(n(p.limits[id])));
}), SOLD.map(p => featureLines(p)));
ok('every card says white-label', SOLD.every(p => featureLines(p).some(l => /^White-label/.test(l))) && INCLUDED.some(l => /White-label/.test(l)));
ok('Custom\'s card offers what is agreed, not a price', CUSTOM_OFFER.length >= 4);
const groups = comparison();
const rows = groups.flatMap(g => g.rows);
ok('the comparison carries every meter, for every card', METERS.every(m => rows.some(r => r.label === m.label || r.note === m.counted)) && rows.every(r => CARDS.every(p => p.id in r.values)));
ok('…with each plan\'s own number', SOLD.every(p => rows.find(r => r.note === meterOf('ai_shorts')!.counted)!.values[p.id] === `${n(p.limits.ai_shorts)} / mo`));
ok('…white-label and reselling as rows of their own', groups.some(g => g.name === 'White-label and reselling' && g.rows.length >= 5));
ok('…and Custom as agreed, never an invented number', rows.find(r => r.note === meterOf('ai_shorts')!.counted)!.values.custom === 'Set to fit');
ok('…and change when the owner changes a number', featureLines(effectivePlans({ growth: { ai_shorts: 123 } })[1]).some(l => l.includes('123 AI Shorts')));
ok('the server\'s sub-account table is the plan table', PLAN_DEFS.every(p => PLAN_RESELL[p.id] === p.limits.sub_accounts));
ok('an amount names the plan on sale at that price', planByAmount(9700)?.id === 'growth' && planByAmount(29700)?.id === 'scale' && planByAmount(29700)?.interval === 'month' && planByAmount(4900) === null && planByAmount(19700) === null && planByAmount(14900) === null && planByAmount(97000)?.id === 'growth' && planByAmount(97000)?.interval === 'year' && planByAmount(297000)?.id === 'scale' && planByAmount(297000)?.interval === 'year');
ok('the old prices still belong to the plans that charged them', soldAt('pro', 9700) && soldAt('pro', 19700) && soldAt('pro', 197000) && soldAt('starter', 4900) && soldAt('starter', 49000) && soldAt('growth', 97000) && soldAt('agency', 14900) && soldAt('agency', 29700) && soldAt('agency', 297000) && !soldAt('starter', 9700) && !soldAt('growth', 29700));
ok('a $297 renewal of an old Agency subscription stays Agency; a new one is Scale', soldAt('agency', 29700) && soldAt('scale', 29700) && planByAmount(29700)?.id === 'scale');
ok('Custom is never matched to an amount', !soldAt('custom', 0) && planByAmount(0) === null);
const site = readFileSync(new URL('../src/components/Site/PricingParts.tsx', import.meta.url), 'utf8');
const read = (f: string) => readFileSync(new URL(`../src/components/Site/${f}`, import.meta.url), 'utf8');
const finder = read('FinderPricing.tsx') + read('FinderSite.tsx') + read('finderParts.tsx');
const billing = readFileSync(new URL('../src/components/Billing/ClientBilling.tsx', import.meta.url), 'utf8');
const tenancy = readFileSync(new URL('../src/services/tenancy.ts', import.meta.url), 'utf8');
ok('the site draws its cards and comparison from the table and the server', /featureLines\(p\)/.test(site) && /comparison\(plans\)/.test(site) && /usePlanTable\(\)/.test(read('PricingPage.tsx')) && /fetchPlans\(\)/.test(read('usePlanTable.ts')) && !/\$\d{2,}/.test(site.replace(/\$\{/g, '')));
ok('so do the client finder\'s pages: no price typed in them', /usePlanTable\(\)/.test(finder) && !/\$\d/.test(finder.replace(/\$\{/g, '')), /.{30}\$\d.{20}/.exec(finder.replace(/\$\{/g, ''))?.[0]);
ok('Plan & billing too, selling the three', /featureLines\(p\)/.test(billing) && /fetchPlans\(\)/.test(billing) && /SOLD_PLANS\(table\.plans\)/.test(billing));
ok('the app\'s plan list is derived, not written out again', /SOLD_PLANS\(PLAN_DEFS\)/.test(tenancy) && !/price: [1-9]\d*/.test(tenancy));
ok('what every plan includes is said once', INCLUDED.length >= 4 && !PLAN_DEFS.some(p => 'extras' in p));
ok('every meter says where it is counted', METERS.every(m => m.counted.length > 20));

/* ── A database: every migration, on SQLite ── */
console.log('Counting, on a database');
const sql = new DatabaseSync(':memory:');
const dir = new URL('../worker/migrations/', import.meta.url);
for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) sql.exec(readFileSync(new URL(f, dir), 'utf8'));

/* The slice of D1's API the store uses. */
const norm = (a: unknown[]) => a.map(v => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v)) as (string | number | null)[];
class Stmt {
  constructor(private q: string, private a: unknown[] = []) {}
  bind(...a: unknown[]) { return new Stmt(this.q, a); }
  async first<T>() { return (sql.prepare(this.q).get(...norm(this.a)) ?? null) as T | null; }
  async all<T>() { return { results: sql.prepare(this.q).all(...norm(this.a)) as T[] }; }
  async run() { const r = sql.prepare(this.q).run(...norm(this.a)); return { meta: { changes: Number(r.changes) } }; }
}
const DB = { prepare: (q: string) => new Stmt(q), batch: async (s: Stmt[]) => Promise.all(s.map(x => x.run())) };
const env = { DB } as never;
const now = new Date().toISOString();
const later = new Date(Date.now() + 5 * 86_400_000).toISOString();
const user = (email: string, accountId: string | null, trialEnds: string | null) =>
  sql.prepare("INSERT INTO crm_users (email, name, role, account_id, hash, created_at, trial_ends_at) VALUES (?, ?, 'agency', ?, 'x', ?, ?)").run(email, email, accountId, now, trialEnds);
const ws = (id: string, owner: string) => sql.prepare('INSERT INTO crm_workspaces (account_id, owner_email, created_at) VALUES (?, ?, ?)').run(id, owner, now);
const project = (id: string, account: string) => sql.prepare('INSERT INTO crm_projects (id, account_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, account, id, now, now);
const workflow = (id: string, account: string, pj: string) => sql.prepare('INSERT INTO crm_project_workflows (id, account_id, project_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, account, pj, now, now);

user('owner@pc.test', null, null); ws('acct-owner', 'owner@pc.test');
user('trial@pc.test', 'acct-trial', later); ws('acct-trial', 'trial@pc.test'); ws('acct-trial-client', 'trial@pc.test');
user('paid@pc.test', 'acct-paid', later); ws('acct-paid', 'paid@pc.test');
sql.prepare("INSERT INTO crm_plans (owner_email, plan_id, resell_limit, source, updated_at) VALUES ('paid@pc.test', 'growth', 5, 'stripe', ?)").run(now);

const tr = await standingOf(env, 'acct-trial');
ok('a trial customer stands on the trial', tr.kind === 'trial' && tr.limits.ai_shorts === TRIAL_LIMITS.ai_shorts && tr.planName === 'Free trial', tr);
const pd = await standingOf(env, 'acct-paid');
ok('a paying customer stands on their plan', pd.kind === 'plan' && pd.planId === 'growth' && pd.limits.ai_shorts === 100, pd);
const ow = await standingOf(env, 'acct-owner');
ok('the install owner is never limited', ow.kind === 'owner' && ow.limits.autopilot_projects === UNLIMITED);

ok('the same Short counted twice is one', await record(env, 'acct-trial', 'ai_shorts', 'short:vo-1') && !(await record(env, 'acct-trial', 'ai_shorts', 'short:vo-1')));
ok('…and it is known to be counted', await counted(env, 'acct-trial', 'ai_shorts', 'short:vo-1'));
for (let i = 2; i <= 9; i++) await record(env, 'acct-trial', 'ai_shorts', `short:vo-${i}`);
/* A client sub-account draws on the same allowance. */
await record(env, 'acct-trial-client', 'ai_shorts', 'short:vo-10');
const full = await check(env, 'acct-trial', 'ai_shorts');
ok('the trial\'s tenth Short, made in a sub-account, fills the shared allowance', !full.ok && full.used === 10 && full.limit === 10, full);
ok('the refusal is by name, with the plan that raises it', !full.ok && full.code === 'allowance' && full.upgrade?.id === 'growth' && /10 AI Shorts on Free trial/.test(full.message), !full.ok && full.message);
ok('roomFor says none, and why', (await roomFor(env, 'acct-trial-client', 'ai_shorts')).left === 0);
const again = await take(env, 'acct-trial', 'ai_shorts', 'short:vo-3');
ok('re-rendering a Short already counted is free', again.ok);
/* Last month's use does not count this month. */
sql.prepare("UPDATE crm_usage SET period = 'm:2000-01' WHERE meter = 'ai_shorts'").run();
ok('a new month starts empty', (await check(env, 'acct-trial', 'ai_shorts')).ok && (await roomFor(env, 'acct-trial', 'ai_shorts')).left === TRIAL_LIMITS.ai_shorts);
/* The hosted-mail daily cap (E-5): counted per UTC day, refused by name on the (N+1)th. */
for (let i = 0; i < TRIAL_LIMITS.hosted_emails; i++) await record(env, 'acct-trial', 'hosted_emails', `send:${i}`);
const hostedFull = await check(env, 'acct-trial', 'hosted_emails');
ok('the trial\'s hosted email past its daily cap is refused, naming the cap and midnight UTC', !hostedFull.ok && hostedFull.limit === TRIAL_LIMITS.hosted_emails && /Today’s 50 emails/.test(hostedFull.message) && /midnight UTC/.test(hostedFull.message) && /T00:00:00.000Z$/.test(hostedFull.resetsAt), !hostedFull.ok && hostedFull.message);
ok('…counted in a day period, not the month', (sql.prepare("SELECT period FROM crm_usage WHERE meter = 'hosted_emails' LIMIT 1").get() as { period: string }).period.startsWith('d:'));
sql.prepare("UPDATE crm_usage SET period = 'd:2000-01-01' WHERE meter = 'hosted_emails'").run();
ok('…and a new day starts empty', (await check(env, 'acct-trial', 'hosted_emails')).ok);
ok('a day period ends at the next UTC midnight', periodEnd('d:2026-12-31') === '2027-01-01T00:00:00.000Z');
ok('every sold plan caps hosted mail per day', SOLD.every(p => p.limits.hosted_emails > 0) && meterOf('hosted_emails')!.kind === 'daily');

/* The owner: counted, never refused. */
for (let i = 0; i < 5; i++) await record(env, 'acct-owner', 'blog_articles', `bp-${i}`);
ok('the owner is counted but never refused', (await check(env, 'acct-owner', 'blog_articles', 1e6)).ok);

project('pj-1', 'acct-trial'); project('pj-2', 'acct-trial-client');
const third = await check(env, 'acct-trial', 'autopilot_projects');
ok('a third project on the trial is refused (two across both workspaces)', !third.ok && third.used === 2 && third.limit === 2, third);
ok('the paying customer has room for more', (await check(env, 'acct-paid', 'autopilot_projects')).ok);
for (let i = 0; i < 6; i++) workflow(`wf-${i}`, 'acct-trial', 'pj-1');
const wf = await check(env, 'acct-trial', 'workflows_per_project', 1, { projectId: 'pj-1' });
ok('a seventh workflow in one project is refused', !wf.ok && wf.used === 6, wf);
ok('…but another project has its own six', (await check(env, 'acct-trial-client', 'workflows_per_project', 1, { projectId: 'pj-2' })).ok);

const view = await readAll(env, 'acct-trial');
ok('the Usage card reads every meter', view.meters.length === METERS.length && view.workspaces === 2 && view.planName === 'Free trial');
ok('…with the counts as the refusals see them', view.meters.find(m => m.id === 'autopilot_projects')?.used === 2 && view.meters.find(m => m.id === 'workflows_per_project')?.used === 6);

/* ── The route ── */
console.log('The route');
const post = (b: Record<string, unknown>) => handleAllowances(new Request('https://x.test/api/allowances.php', { method: 'POST', body: JSON.stringify(b) }), env).then(r => r.json() as Promise<Record<string, any>>);
const pub = await post({ action: 'plans' });
ok('`plans` needs no session and is the plan table, without pay as you go where that is off', pub.success && JSON.stringify(pub.plans) === JSON.stringify(PLAN_DEFS.filter(p => p.kind !== 'usage')) && JSON.stringify(pub.trial.limits) === JSON.stringify(TRIAL_LIMITS));
ok('status needs a session', (await post({ action: 'status', accountId: 'acct-trial' })).code === 'unauthorised');
sql.prepare("INSERT INTO crm_plan_limits (plan_id, meter, value, updated_at) VALUES ('growth', 'ai_shorts', 150, ?)").run(now);
const changed = await post({ action: 'plans' });
ok('an owner\'s change reaches the public table', changed.plans.find((p: { id: string }) => p.id === 'growth').limits.ai_shorts === 150 && changed.changed.includes('growth'));
ok('…and the limits the server holds', (await standingOf(env, 'acct-paid')).limits.ai_shorts === 150);
ok('applyOverrides keeps the rest', applyOverrides(PLAN_DEFS[1].limits, { ai_shorts: 150 }).social_posts === PLAN_DEFS[1].limits.social_posts);


/* The owner gives a customer Custom; a customer cannot. */
user('custom@pc.test', 'acct-custom', later); ws('acct-custom', 'custom@pc.test');
const ownerTok = 'owner-test-token', custTok = 'cust-test-token';
const exp = Math.floor(Date.now() / 1000) + 3600;
sql.prepare('INSERT INTO crm_sessions (token, email, expires_at, created_at) VALUES (?, ?, ?, ?)').run(await sessionKey(ownerTok), 'owner@pc.test', exp, now);
sql.prepare('INSERT INTO crm_sessions (token, email, expires_at, created_at) VALUES (?, ?, ?, ?)').run(await sessionKey(custTok), 'trial@pc.test', exp, now);
ok('a customer cannot give a plan', (await post({ action: 'grant_plan', token: custTok, email: 'custom@pc.test', planId: 'custom' })).code === 'not_owner');
ok('…nor give one to a stranger', (await post({ action: 'grant_plan', token: ownerTok, email: 'nobody@pc.test', planId: 'custom' })).field === 'grant.email');
const given = await post({ action: 'grant_plan', token: ownerTok, email: 'custom@pc.test', planId: 'custom' });
const cs = await standingOf(env, 'acct-custom');
ok('the owner gives Custom, and its numbers hold', given.success && cs.kind === 'plan' && cs.planId === 'custom' && cs.limits.autopilot_projects === UNLIMITED, [given, cs.kind, cs.planId]);
ok('…a given plan is not a trial', cs.trial?.kind === 'paid');
ok('…and is listed', (await post({ action: 'grants', token: ownerTok })).grants.some((g: { email: string; planId: string }) => g.email === 'custom@pc.test' && g.planId === 'custom'));
ok('…and removed by hand', (await post({ action: 'grant_plan', token: ownerTok, email: 'custom@pc.test', planId: '' })).success && (await standingOf(env, 'acct-custom')).kind === 'trial');

/* The Custom form. */
const bad = await post({ action: 'enquire', name: 'Kim', email: 'not an address', message: 'We run forty clinics' });
ok('an enquiry without a reply address is refused by its box', bad.field === 'enquiry.email', bad);
const okq = await post({ action: 'enquire', name: 'Kim Lee', email: 'kim@clinics.test', company: 'Clinics Co', needs: ['limits', 'setup', 'nonsense'], message: 'We run forty clinics and want each as a sub-account.' });
const stored = sql.prepare("SELECT * FROM crm_enquiries WHERE email = 'kim@clinics.test'").all() as { needs: string; emailed: string }[];
ok('an enquiry is stored for the owner, with only known needs', okq.success && stored.length === 1 && stored[0].needs === '["limits","setup"]', [okq, stored]);
ok('…and says it was not emailed when no mailbox can send', stored[0].emailed === 'skipped' || stored[0].emailed === 'failed', stored[0]);
const bot = await post({ action: 'enquire', name: 'Bot', email: 'bot@x.test', message: 'buy cheap things now', url: 'http://spam.test' });
ok('a filled honeypot is thanked and stores nothing', bot.success && (sql.prepare("SELECT COUNT(*) AS n FROM crm_enquiries WHERE email = 'bot@x.test'").get() as { n: number }).n === 0);
ok('only the owner reads enquiries', (await post({ action: 'enquiries', token: custTok })).code === 'not_owner' && (await post({ action: 'enquiries', token: ownerTok })).enquiries.length === 1);

/* ── Office mode and AI staff: the owner's prices (docs/office-mode/SPEC.md, 16 Dec) and the bill's arithmetic ── */
console.log('Office mode');
const priced = (xs: { id: string; usdCents: number; pkr: number }[]) => xs.map(x => `${x.id}:${x.usdCents}:${x.pkr}`).join();
ok('offices: small $9 / Rs 1,999 (3), team $19 / Rs 4,999 (10), HQ $29 / Rs 6,999 (15)',
  priced(OFFICE_PLANS) === 'small:900:1999,team:1900:4999,hq:2900:6999' && OFFICE_PLANS.map(o => o.workspaces).join() === '3,10,15');
ok('salaries: manager $15, five at $5, designer $20, video editor $25 — and the rupee prices as given',
  priced(STAFF_ROLES) === 'manager:1500:2999,receptionist:500:999,email_marketer:500:999,social_manager:500:999,accounts:500:999,designer:2000:3999,video_editor:2500:4999');
ok('allowances per salary: 500 replies, 1,000 AI emails, 60 posts, 200 invoices, 100 designs, 30 Shorts and 120 render minutes; a manager oversees 6',
  STAFF_ROLES.map(r => r.allowance.map(a => `${a.unit}=${a.amount}`).join('+') || `oversees=${r.oversees}`).join()
    === 'oversees=6,replies=500,emails=1000,posts=60,invoices=200,designs=100,shorts=30+render_min=120');
ok('a staff allowance counts on a plan meter only where the plan meter counts the same thing',
  STAFF_ROLES.every(r => r.allowance.every(a => !a.meter || METER_IDS.includes(a.meter))) && STAFF_ROLES.find(r => r.id === 'designer')!.allowance[0].meter === null);
ok('caller plans: 100 / 300 / 1,000 minutes at $15 / $35 / $99, Rs 2,999 / 6,999 / 19,999', priced(CALLER_PLANS) === 'caller_100:1500:2999,caller_300:3500:6999,caller_1000:9900:19999' && CALLER_PLANS.map(c => c.minutes).join() === '100,300,1000');
ok('the trial: a free small office, one manager and two staff', OFFICE_TRIAL.office === 'small' && OFFICE_TRIAL.managers === 1 && OFFICE_TRIAL.staff === 2);
ok('yearly is ten months, in each currency', addOnPrice(OFFICE_PLANS[0], 'USD', 'year') === 9000 && addOnPrice(STAFF_ROLES[0], 'PKR', 'year') === 29990);
ok('prices read in their own unit', formatAddOn(900, 'USD') === '$9' && formatAddOn(1999, 'PKR') === 'Rs 1,999' && formatAddOn(1250, 'USD') === '$12.50');
const mid = new Date('2026-12-16T12:00:00Z');
const fp = firstPeriod(mid, 'month');
ok('the first monthly period runs to the 1st and is prorated', fp.end === '2027-01-01T00:00:00.000Z' && Math.abs(share('first', fp, 'month', mid) - 15.5 / 30) < 1e-9);
const late = firstPeriod(new Date('2026-12-28T00:00:00Z'), 'month');
ok('…with fewer than 7 days left it runs to the 1st after that', late.end === '2027-02-01T00:00:00.000Z');
ok('a yearly first period is a full year, not prorated', firstPeriod(mid, 'year').end === '2027-12-16T12:00:00.000Z' && share('first', firstPeriod(mid, 'year'), 'year', mid) === 1);
ok('renewals fall on the 1st', nextPeriod(fp, 'month').end === '2027-02-01T00:00:00.000Z' && nextPeriod({ start: '2026-12-16T12:00:00.000Z', end: '2027-12-16T12:00:00.000Z' }, 'year').end === '2028-12-16T12:00:00.000Z');
const want = { office: 'small', caller: 'caller_100', staff: [{ id: 's1', role: 'email_marketer', name: 'Ana' }, { id: 's2', role: 'manager', name: 'Max' }] };
const first = billLines('first', want, null, 'USD', 'month', share('first', fp, 'month', mid));
ok('a first bill: office, caller and each salary, prorated, in cents', first.length === 4 && billTotal(first) === Math.round(900 * 15.5 / 30) + Math.round(1500 * 15.5 / 30) + Math.round(500 * 15.5 / 30) + Math.round(1500 * 15.5 / 30), first);
const period = { start: '2027-01-01T00:00:00.000Z', end: '2027-02-01T00:00:00.000Z' };
const tenLeft = new Date(Date.parse(period.end) - 10 * 86_400_000);
const change = billLines('change', { office: 'team', caller: '', staff: [] }, { office: 'small', caller: '' }, 'PKR', 'month', share('change', period, 'month', tenLeft));
ok('a bigger office mid-period is charged the difference for the days left, in rupees', change.length === 1 && change[0].amount === Math.round((4999 - 1999) * 10 / 31) && change[0].label === 'Small office → Team floor', change);
ok('the same office again is not charged', billLines('change', { office: 'small', caller: '', staff: [] }, { office: 'small', caller: '' }, 'USD', 'month', 0.5).length === 0);
const renewal = billLines('renewal', want, null, 'PKR', 'year', share('renewal', period, 'year', tenLeft));
ok('a renewal is the whole next period at its interval', billTotal(renewal) === (1999 + 2999 + 999 + 2999) * 10, renewal);
ok('an amount too small to charge is included, not put through a processor', belowMinimum(49, 'USD') && !belowMinimum(50, 'USD') && belowMinimum(30, 'PKR') && !belowMinimum(0, 'USD'));
ok('the renewal invoice goes 3 days before the end; staff go on leave 3 days after', noticeAt(period.end) === '2027-01-29T00:00:00.000Z' && leaveAt(period.end) === '2027-02-04T00:00:00.000Z');
ok('no office or staff price is a plan price (a bill can never be read as a plan payment)', [...OFFICE_PLANS, ...STAFF_ROLES, ...CALLER_PLANS, ...OVERTIME_PACKS].every(x => !SOLD.some(p => p.monthlyCents === x.usdCents || p.annualCents === x.usdCents)));
ok('working hours a month in each salary: manager 40, receptionist 50, email 40, social 20, accounts 30, designer 40, video 40',
  STAFF_ROLES.map(r => `${r.id}=${r.hours}`).join() === 'manager=40,receptionist=50,email_marketer=40,social_manager=20,accounts=30,designer=40,video_editor=40');
ok('a task or goal takes 6 minutes, a message 1, weekly ideas 6', STAFF_WORK_MINUTES.task === 6 && STAFF_WORK_MINUTES.goal === 6 && STAFF_WORK_MINUTES.talk === 1 && STAFF_WORK_MINUTES.ideas === 6);
ok('staff work spends no AI credits: no staff allowance sits on the AI-requests meter', STAFF_ROLES.every(r => r.allowance.every(a => a.meter !== 'ai_requests')));
ok('overtime packs: 10 / 25 / 60 hours at $2 / $4 / $8, Rs 499 / 999 / 1,999', priced(OVERTIME_PACKS) === 'ot_10:200:499,ot_25:400:999,ot_60:800:1999' && OVERTIME_PACKS.map(p => p.hours).join() === '10,25,60');
const otEnd = monthEndOf(mid);
const ot = overtimeLine({ id: 's1', name: 'Ana' }, OVERTIME_PACKS[1], 'PKR', otEnd);
ok('an overtime line: the whole pack price (never prorated), its hours, to the end of the month', otEnd === '2027-01-01T00:00:00.000Z' && ot.amount === 999 && ot.hours === 25 && ot.kind === 'overtime' && ot.label === 'Ana · 25 overtime hours (to 31 Dec)', ot);
ok('every overtime pack is above the smallest charge a processor takes', OVERTIME_PACKS.every(p => !belowMinimum(p.usdCents, 'USD') && !belowMinimum(p.pkr, 'PKR')));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
