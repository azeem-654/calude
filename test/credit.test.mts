/**
 * Pay as you go and credit (worker/src/lib/credit.ts, routes/credit.ts): what
 * is charged, what is free, what stops somebody who never pays, and that money
 * moves once — on a real SQLite with every migration, through the real routes,
 * the real billing webhook and the real send run.
 *
 *   npm run test:credit
 */
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
/* The send run brings the mail sender, whose sockets exist only on Workers. Nothing here opens one: the test mailbox sends over HTTPS. */
register(`data:text/javascript,${encodeURIComponent(`export const resolve = (s, c, n) => s.startsWith('cloudflare:')
  ? { url: 'data:text/javascript,export const connect = () => { throw new Error("no sockets here") }', shortCircuit: true } : n(s, c);`)}`);

const { CREDIT, FREE_START, PLAN_DEFS, SOLD_PLANS, CARD_PLANS, creditMoney, planDef, plansOnSale } = await import('../worker/src/lib/allowances');
const { check, creditPrice, record, roomFor, standingOf, take, writtenByAi } = await import('../worker/src/lib/allowanceStore');
const { charge, creditReversed, ensureWallet, gift, giveBack, identitiesOf, reserve, walletOf } = await import('../worker/src/lib/credit');
const { handleCredit } = await import('../worker/src/routes/credit');
const { handleBillingWebhook } = await import('../worker/src/routes/billing');
const { aiBudget, aiRefund } = await import('../worker/src/lib/ai');
const { runScheduledSends } = await import('../worker/src/scheduled');
const { dataGet, dataPut, installSecret, sessionKey } = await import('../worker/src/lib/db');
const { encryptSecret } = await import('../worker/src/lib/crypto');
const { isFreeMail } = await import('../worker/src/lib/emailVerify');

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d: unknown = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${JSON.stringify(d)?.slice(0, 500)}`}`); };

/* ── A database, as D1 behaves: a batch is one transaction ── */
const sql = new DatabaseSync(':memory:');
const dir = new URL('../worker/migrations/', import.meta.url);
for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) sql.exec(readFileSync(new URL(f, dir), 'utf8'));
const norm = (a: unknown[]) => a.map(v => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v)) as (string | number | null)[];
class Stmt {
  constructor(private q: string, private a: unknown[] = []) {}
  bind(...a: unknown[]) { return new Stmt(this.q, a); }
  async first<T>() { return (sql.prepare(this.q).get(...norm(this.a)) ?? null) as T | null; }
  async all<T>() { return { results: sql.prepare(this.q).all(...norm(this.a)) as T[] }; }
  runNow() { const r = sql.prepare(this.q).run(...norm(this.a)); return { meta: { changes: Number(r.changes) } }; }
  async run() { return this.runNow(); }
}
const DB = {
  prepare: (q: string) => new Stmt(q),
  batch: async (s: Stmt[]) => {
    sql.exec('BEGIN');
    try { const r = s.map(x => x.runNow()); sql.exec('COMMIT'); return r; } catch (e) { sql.exec('ROLLBACK'); throw e; }
  },
};
const env = { DB, PAYG: 'on', APP_ORIGIN: 'https://testing.example.test', STAGING_GATE_HASH: 'x' } as never;
const live = { DB, APP_ORIGIN: 'https://app.example.test' } as never;

const now = new Date().toISOString();
const later = new Date(Date.now() + 5 * 86_400_000).toISOString();
const count = (q: string, ...a: (string | number)[]) => Number((sql.prepare(q).get(...a) as { n: number }).n);
async function customer(email: string, account: string | null) {
  sql.prepare("INSERT INTO crm_users (email, name, role, account_id, hash, created_at, trial_ends_at) VALUES (?, ?, 'agency', ?, 'x', ?, ?)").run(email, email, account, now, account ? later : null);
  if (account) sql.prepare('INSERT INTO crm_workspaces (account_id, owner_email, created_at) VALUES (?, ?, ?)').run(account, email, now);
  sql.prepare('INSERT INTO crm_sessions (token, email, expires_at, created_at) VALUES (?, ?, ?, ?)').run(await sessionKey(`tok-${email}`), email, later, now);
}
async function mailbox(account: string, email: string, proven = true) {
  sql.prepare(`INSERT INTO crm_mailbox_accounts (id, account_id, label, is_primary, from_name, from_email, provider, provider_key, out_verified_at, created_at, updated_at)
    VALUES (?, ?, 'Main', 1, 'Test', ?, 'brevo', ?, ?, ?, ?)`).run(`mb-${account}`, account, email, await encryptSecret(await installSecret(DB as never, 'mailbox_key'), 'xkeysib-test'), proven ? now : null, now, now);
}
const post = async (who: string, action: string, accountId: string, extra: Record<string, unknown> = {}, e = env, ip = '') => (await (await handleCredit(new Request('https://testing.example.test/api/credit.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(ip ? { 'CF-Connecting-IP': ip } : {}) }, body: JSON.stringify({ token: `tok-${who}`, action, accountId, ...extra }),
}), e)).json()) as Record<string, any>;

await customer('owner@pc.test', null);
await customer('ana@shop.test', 'a-ana');
await customer('paid@pc.test', 'a-paid');
await customer('deal@pc.test', 'a-deal');
const plan = (email: string, id: string, source: string, resell = 5) => sql.prepare('INSERT INTO crm_plans (owner_email, plan_id, resell_limit, source, updated_at) VALUES (?, ?, ?, ?, ?)').run(email, id, resell, source, now);
plan('paid@pc.test', 'growth', 'creem');
plan('deal@pc.test', 'appsumo_1', 'appsumo', 1);

console.log('The table');
ok('the plans on sale and the cards are what they were', SOLD_PLANS().map(p => p.id).join() === 'growth,scale' && CARD_PLANS().map(p => p.id).join() === 'growth,scale,custom');
ok('where it is off, the table has no pay as you go and no new names', !plansOnSale(PLAN_DEFS, false).some(p => p.id === 'payg') && plansOnSale(PLAN_DEFS, false).find(p => p.id === 'growth')!.name === 'Advanced');
ok('where it is on, the two monthly plans are Agency $97 and Agency Plus $297, nothing else about them changed', (() => {
  const on = plansOnSale(PLAN_DEFS, true), g = on.find(p => p.id === 'growth')!, s = on.find(p => p.id === 'scale')!;
  return g.name === 'Agency' && g.monthlyCents === 9_700 && s.name === 'Agency Plus' && s.monthlyCents === 29_700 && g.limits === planDef('growth')!.limits && s.limits === planDef('scale')!.limits;
})());
ok('an email is $0.04, the free start $30, the packs $10 to $100', creditMoney(CREDIT.email) === '$0.04' && creditMoney(FREE_START.credits) === '$30' && CREDIT.packs.map(creditMoney).join() === '$10,$30,$50,$100');
ok('it sells nothing that is not released: no phone minutes, Chrome steps or video', ['voice_minutes', 'agent_steps', 'ai_shorts', 'long_videos', 'render_minutes'].every(m => planDef('payg')!.limits[m as 'ai_shorts'] === 0));

console.log('Off on live');
ok('the route refuses', (await post('ana@shop.test', 'start', 'a-ana', {}, live)).code === 'payg_off');
ok('a row for it means the entry plan there, never no limits', await (async () => {
  plan('ghost@pc.test', 'payg', 'payg', 0); await customer('ghost@pc.test', 'a-ghost');
  const s = await standingOf(live, 'a-ghost'); return s.planId === 'starter' && s.limits.ai_requests === planDef('starter')!.limits.ai_requests;
})());
ok('and nothing is ever charged', await (async () => { await record(live, 'a-paid', 'ai_emails', 'seq-live', 1_600); return count('SELECT COUNT(*) n FROM crm_credit_ledger') === 0; })());
sql.exec('DELETE FROM crm_usage');

console.log('Starting');
ok('a client cannot, a stranger cannot', (await post('paid@pc.test', 'start', 'a-ana')).success === false);
ok('somebody on a paid plan is not moved off it', (await post('paid@pc.test', 'start', 'a-paid')).code === 'has_plan');
ok('nor an AppSumo buyer', (await post('deal@pc.test', 'start', 'a-deal')).code === 'has_plan' && count("SELECT COUNT(*) n FROM crm_plans WHERE plan_id = 'appsumo_1'") === 1);
const s1 = await post('ana@shop.test', 'start', 'a-ana');
ok('a trial customer can, and starts with nothing', s1.success && s1.credit.onPayg && s1.credit.wallet.balance === 0 && s1.credit.free.need === 'mailbox', s1);
const none = await take(env, 'a-ana', 'ai_requests', 'ai-x');
ok('with no credit the AI says so in plain words', !none.ok && /Add credit|free credit was/.test(none.message), none);
ok('and finds no businesses', (await roomFor(env, 'a-ana', 'prospects_found')).left === 0);

console.log('The free $30');
ok('not before there is a mailbox that signed in, or a business with a website', (await post('ana@shop.test', 'free', 'a-ana')).code === 'mailbox');
/* The client finder's customers have no mailbox: their business's website names them. */
const website = (a: string, w: string) => sql.prepare("INSERT INTO crm_portfolios (id, account_id, name, profile, source, created_at, updated_at) VALUES (?, ?, 'x', ?, 'website', ?, ?)").run(`pf-${a}-${w}`, a, JSON.stringify({ website: w }), now, now);
await customer('fay@gmail.com', 'a-fay'); await post('fay@gmail.com', 'start', 'a-fay'); website('a-fay', 'https://www.facebook.com/fays-flowers');
ok('a Facebook page names no business', (await post('fay@gmail.com', 'free', 'a-fay')).code === 'mailbox');
website('a-fay', 'https://www.fays-flowers.test/shop');
ok('a website alone does not do: the sign-in address must be confirmed', /Confirm your sign-in address/.test((await post('fay@gmail.com', 'free', 'a-fay')).error));
sql.exec("UPDATE crm_users SET email_verified_at = '2026-01-01' WHERE email IN ('fay@gmail.com', 'fay2@gmail.com')");
const fay = await post('fay@gmail.com', 'free', 'a-fay');
ok('both, and it is given without a mailbox', fay.success && fay.credit.wallet.balance === 3_000, fay);
await customer('fay2@gmail.com', 'a-fay2'); await post('fay2@gmail.com', 'start', 'a-fay2'); website('a-fay2', 'fays-flowers.test');
sql.exec("UPDATE crm_users SET email_verified_at = '2026-01-01' WHERE email = 'fay2@gmail.com'");
ok('the same business under another address has had its own', /already had/.test((await post('fay2@gmail.com', 'free', 'a-fay2')).error));
ok('finding people costs pay as you go nothing', (await aiBudget(env, 'a-fay', { inside: 'find' })) === null && (await walletOf(env, 'fay@gmail.com')).balance === 3_000);
await mailbox('a-ana', 'ana@shop.test');
const f1 = await post('ana@shop.test', 'free', 'a-ana');
ok('then once: 3,000 credits', f1.success && f1.credit.wallet.balance === 3_000 && f1.credit.wallet.state === 'free' && f1.credit.free.given, f1);
ok('a second press gives nothing', (await post('ana@shop.test', 'free', 'a-ana')).code === 'given' && (await walletOf(env, 'ana@shop.test')).balance === 3_000);
ok('gmail dots and +tags are one person; a company is its domain; gmail.com is nobody', identitiesOf(['A.na+1@googlemail.com', 'x@acme.test'], isFreeMail).join() === 'mail:ana@gmail.com,mail:x@acme.test,domain:acme.test');
await customer('second@gmail.com', 'a-two'); await mailbox('a-two', 'sales@shop.test'); await post('second@gmail.com', 'start', 'a-two');
const dup = await post('second@gmail.com', 'free', 'a-two');
ok('another account from the same company is refused', dup.success === false && /already had/.test(dup.error) && (await walletOf(env, 'second@gmail.com')).balance === 0, dup);
await customer('t@mailinator.com', 'a-tmp'); await mailbox('a-tmp', 't@mailinator.com'); await post('t@mailinator.com', 'start', 'a-tmp');
ok('a temporary address is refused', /temporary/.test((await post('t@mailinator.com', 'free', 'a-tmp')).error));
const got: boolean[] = [];
for (let i = 0; i < 3; i++) {
  await customer(`p${i}@gmail.com`, `a-ip${i}`); await mailbox(`a-ip${i}`, `p${i}@gmail.com`); await post(`p${i}@gmail.com`, 'start', `a-ip${i}`);
  got.push((await post(`p${i}@gmail.com`, 'free', `a-ip${i}`, {}, env, '203.0.113.9')).success);
}
ok('two from one internet connection, not three', got.join() === 'true,true,false', got);
for (let i = 0; i < FREE_START.installPerDay; i++) sql.prepare("INSERT INTO crm_credit_ledger (kind, ref, subscriber, delta, day, created_at) VALUES ('free', ?, 'x', 0, ?, ?)").run(`fill${i}`, now.slice(0, 10), now);
await customer('late@gmail.com', 'a-late'); await mailbox('a-late', 'late@gmail.com'); await post('late@gmail.com', 'start', 'a-late');
ok('the whole install gives so many a day and no more', /Today’s free starts/.test((await post('late@gmail.com', 'free', 'a-late')).error));
sql.exec("DELETE FROM crm_credit_ledger WHERE subscriber = 'x'");

console.log('What costs what');
const st = await standingOf(env, 'a-ana');
ok('an AI request 1, a post 1, an article 10', creditPrice(env, st, 'ai_requests') === 1 && creditPrice(env, st, 'social_posts') === 1 && creditPrice(env, st, 'blog_articles') === 10);
const bal = async (e = 'ana@shop.test') => (await walletOf(env, e)).balance;
let b0 = await bal();
await take(env, 'a-ana', 'ai_requests', 'ai-1'); ok('one request, one credit', b0 - await bal() === 1);
await aiRefund(env, 'a-ana'); ok('given back when it failed', await bal() === b0);
await record(env, 'a-ana', 'blog_articles', 'bp-1'); await record(env, 'a-ana', 'blog_articles', 'bp-1');
ok('an article recorded twice is charged once', b0 - await bal() === 10);
b0 = await bal();
ok('the request behind an article is inside its price', (await aiBudget(env, 'a-ana', { inside: 'made' })) === null && await bal() === b0);
ok('a reply draft is free', (await aiBudget(env, 'a-ana', { inside: 'reply' })) === null && await bal() === b0);
await aiRefund(env, 'a-ana');
ok('a failed one is not counted against the month’s free ones', count("SELECT COALESCE(SUM(CASE kind WHEN 'spend' THEN 1 ELSE -1 END), 0) n FROM crm_credit_ledger WHERE what = 'reply' AND subscriber = 'ana@shop.test'") === 0);
for (let i = 0; i < CREDIT.freeReplies; i++) await charge(env, { subscriber: 'ana@shop.test', workspace: 'a-ana', ref: `rr${i}`, cost: 0, what: 'reply' });
await aiBudget(env, 'a-ana', { inside: 'reply' });
ok(`past ${CREDIT.freeReplies} a month it is an AI request`, b0 - await bal() === 1);
ok('on a monthly plan none of that touches credit', (await aiBudget(env, 'a-paid', { inside: 'made' })) === null && count("SELECT COUNT(*) n FROM crm_credit_ledger WHERE subscriber = 'paid@pc.test'") === 0 && count("SELECT COUNT(*) n FROM crm_usage WHERE account_id = 'a-paid' AND meter = 'ai_requests'") === 1);

console.log('Before they have ever paid');
for (let i = 0; i < FREE_START.prospects; i++) await record(env, 'a-ana', 'prospects_found', `pp:${i}`, 1, st);
const pr = await check(env, 'a-ana', 'prospects_found');
ok(`${FREE_START.prospects} businesses in all, then credit`, !pr.ok && /Add credit/.test(pr.message), pr);
const w1 = await walletOf(env, 'ana@shop.test');
ok('a day spends at most $2, whatever budget is set', w1.setBudget === 500 && w1.budget === 200 && w1.available === 200 - w1.spentToday, w1);
let sentRefs = 0; while (await reserve(env, { subscriber: 'ana@shop.test', workspace: 'a-ana', ref: `d${sentRefs}`, cost: 4, what: 'email' })) sentRefs++;
const w2 = await walletOf(env, 'ana@shop.test');
ok('and the insert itself holds that line', w2.spentToday <= 200 && w2.spentToday > 196 && w2.balance > 2_000, w2);
ok('an interrupted email is already paid for, not paid twice', await reserve(env, { subscriber: 'ana@shop.test', workspace: 'a-ana', ref: 'd0', cost: 4, what: 'email' }) && (await walletOf(env, 'ana@shop.test')).balance === w2.balance);
await giveBack(env, 'd0'); await giveBack(env, 'd0');
ok('an email not sent is given back, once', (await walletOf(env, 'ana@shop.test')).balance === w2.balance + 4);
const after = new Date(Date.now() + (FREE_START.days + 1) * 86_400_000);
const w3 = await walletOf(env, 'ana@shop.test', after);
ok(`after ${FREE_START.days} days unpaid it can no longer be spent`, w3.state === 'over' && w3.available === 0 && !(await reserve(env, { subscriber: 'ana@shop.test', workspace: 'a-ana', ref: 'z', cost: 4, what: 'email' }, after)));

console.log('Buying');
const secret = await installSecret(DB as never, 'mailbox_key');
const processor = async (key: string) => sql.prepare(`INSERT INTO crm_install_providers (kind, provider, credentials, provider_ref, status, last_error, updated_at) VALUES ('payments', 'creem', ?, '', 'ok', '', ?)
  ON CONFLICT(kind) DO UPDATE SET credentials = excluded.credentials`).run(await encryptSecret(secret, JSON.stringify({ key, webhookSecret: 'whsec' })), now);
ok('nothing is sold with no payment company connected', (await post('ana@shop.test', 'buy', 'a-ana', { pack: 1000 })).code === 'no_payments');
await processor('creem_live_aaaaaaaaaaaaaaaaaaaa');
ok('the testing site never charges a real card', /test key/.test((await post('ana@shop.test', 'buy', 'a-ana', { pack: 1000 })).error));
await processor('creem_test_aaaaaaaaaaaaaaaaaaaa');
const asked: { url: string; body: any }[] = [];
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = String(url); const b = init?.body ? JSON.parse(String(init.body)) : null; asked.push({ url: u, body: b });
  const j = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s });
  if (u.includes('/v1/products')) return j({ id: 'prod_1', price: 100, currency: 'USD' });
  if (u.includes('/v1/checkouts')) return j({ id: `ch_${asked.length}`, checkout_url: 'https://test.creem.io/pay' });
  if (u.includes('brevo') || u.includes('sendinblue')) return b?.to?.[0]?.email === 'bounce@x.test' ? j({ message: 'refused' }, 400) : j({ messageId: 'm1' }, 201);
  return j({}, 404);
}) as typeof fetch;
ok('only the listed amounts', (await post('ana@shop.test', 'buy', 'a-ana', { pack: 5 })).field === 'credit.pack');
const buy = await post('ana@shop.test', 'buy', 'a-ana', { pack: 1000 });
const ch = asked.find(a => a.url.includes('/v1/checkouts'))!;
ok('a checkout for exactly that, in test mode', buy.success && ch.url.startsWith('https://test-api.creem.io') && ch.body.custom_price === 1000, [buy, ch]);
const order = sql.prepare("SELECT * FROM crm_credit_orders ORDER BY created_at DESC").get() as Record<string, any>;
const hook = async (ev: unknown) => { const raw = JSON.stringify(ev); return handleBillingWebhook(new Request('https://x/api/billing-webhook.php', { method: 'POST', body: raw, headers: { 'creem-signature': createHmac('sha256', 'whsec').update(raw).digest('hex') } }), env); };
const paidEv = (id: string, amount: number, currency = 'USD', evId = 'ev1', tax = 0) => ({ id: evId, eventType: 'checkout.completed', object: { id: order.session_id, request_id: `credit-order-${id}`, order: { amount_paid: amount + tax, tax_amount: tax, currency } } });
b0 = await bal();
const planBefore = JSON.stringify(sql.prepare("SELECT * FROM crm_plans ORDER BY owner_email").all());
await hook(paidEv(order.id, 1000, 'USD', 'ev1', 190));
ok('its signed webhook adds the credit, sales tax left out', await bal() - b0 === 1_000);
await hook(paidEv(order.id, 1000, 'USD', 'ev1b', 190));
ok('delivered again, it adds nothing', await bal() - b0 === 1_000);
ok('it is never read as a plan, and earns no commission', JSON.stringify(sql.prepare("SELECT * FROM crm_plans ORDER BY owner_email").all()) === planBefore && count('SELECT COUNT(*) n FROM crm_commissions') === 0);
const w4 = await walletOf(env, 'ana@shop.test');
ok('having paid, their own daily budget applies', w4.state === 'paid' && w4.budget === 500);
ok('and businesses go on to 2,000 a month', (await check(env, 'a-ana', 'prospects_found')).ok);
await post('ana@shop.test', 'buy', 'a-ana', { pack: 10000 });
const big = sql.prepare("SELECT id FROM crm_credit_orders WHERE amount_cents = 10000").get() as { id: string };
b0 = await bal();
await hook(paidEv(big.id, 100, 'USD', 'ev2'));
ok('a payment that is not the order’s amount is held, not credited', await bal() === b0 && count("SELECT COUNT(*) n FROM crm_credit_orders WHERE status = 'held'") === 1);
await hook({ id: 'ev3', eventType: 'refund.created', object: { id: 'rf1', refund_amount: 500, transaction: { id: 'tr_9', amount: 1000 }, checkout: { id: order.session_id } } });
ok('half refunded, half the credit goes', b0 - await bal() === 500);
await hook({ id: 'ev4', eventType: 'refund.created', object: { id: 'rf2', refund_amount: 500, transaction: { id: 'tr_9', amount: 1000 }, checkout: { id: order.session_id } } });
ok('the other half refunded, the rest goes and no more', b0 - await bal() === 1_000);
await hook({ id: 'ev5', eventType: 'dispute.created', object: { id: 'dp1', amount: 1000, transaction: { id: 'tr_9', amount: 1000 }, checkout: { id: order.session_id } } });
ok('nor twice for a dispute of the same payment', b0 - await bal() === 1_000);
ok('a refund of something else is not taken for one', !(await creditReversed(env, { paymentRef: 'tr_other', reversedCents: 1, ofCents: 1, soFar: false, eventKey: 'q' })));

console.log('The daily budget');
ok('whole dollars, 1 to 500', (await post('ana@shop.test', 'budget', 'a-ana', { dollars: 0 })).field === 'credit.budget' && (await post('ana@shop.test', 'budget', 'a-ana', { dollars: 501 })).field === 'credit.budget');
const bg = await post('ana@shop.test', 'budget', 'a-ana', { dollars: 20 });
ok('set', bg.success && bg.credit.wallet.budget === 2_000, bg);

console.log('Sending a campaign');
ok('who wrote it decides', writtenByAi({ origin: 'autopilot' }) && writtenByAi({ researched: true }) && !writtenByAi({ origin: 'marketing-campaign' }) && !writtenByAi({}));
const people = ['one', 'two', 'three', 'bounce', 'stopped'].map(n => ({ id: `c-${n}`, name: n, email: `${n}@x.test` }));
const step = (id: string) => ({ id, day: 0, waitUnit: 'days', subject: 'Hello', body: 'Hi {{firstName}}, a short note.', channel: 'email' });
const seqs = [
  { id: 's-ai', name: 'By the AI', status: 'active', source: { origin: 'autopilot' }, steps: [step('1'), step('2')] },
  { id: 's-own', name: 'My own words', status: 'active', steps: [step('1')] },
];
const enrol = (seq: string, who: string, n: number) => ({ id: `e-${seq}-${who}`, contactId: `c-${who}`, sequenceId: seq, sequenceName: seq, status: 'active', currentStep: 0, totalSteps: n, enrolledAt: now, nextSendAt: now, history: [] });
await dataPut(DB as never, 'a-ana', 'crm_contacts', JSON.stringify(people));
await dataPut(DB as never, 'a-ana', 'crm_sequences', JSON.stringify(seqs));
await dataPut(DB as never, 'a-ana', 'crm_sequence_enrollments', JSON.stringify([enrol('s-ai', 'one', 2), enrol('s-ai', 'bounce', 2), enrol('s-own', 'two', 1)]));
b0 = await bal();
const r1 = await runScheduledSends(env);
ok('the AI’s email costs $0.04, the customer’s own nothing, a refused one is given back', r1.sent === 2 && r1.failed === 1 && b0 - await bal() === 4, [r1, b0 - await bal()]);
/* Now no credit at all. */
sql.prepare("UPDATE crm_credit_wallets SET balance = 3 WHERE subscriber = 'ana@shop.test'").run();
await dataPut(DB as never, 'a-ana', 'crm_sequence_enrollments', JSON.stringify([enrol('s-ai', 'three', 2), enrol('s-own', 'one', 1)]));
const r2 = await runScheduledSends(env);
const left = JSON.parse((await dataGet(DB as never, 'a-ana', 'crm_sequence_enrollments'))!) as { id: string; currentStep: number; status: string }[];
ok('with no credit the AI’s email waits its turn, the customer’s own still goes', r2.sent === 1 && left.find(e => e.id === 'e-s-ai-three')!.currentStep === 0 && r2.notes.some(n => /1 email is waiting for credit/.test(n.text)), [r2, left]);
await gift(env, 'ana@shop.test', 500, 'owner@pc.test');
const r3 = await runScheduledSends(env);
ok('and goes when there is credit', r3.sent === 1, r3);

console.log('A monthly plan past its month');
const lim = planDef('growth')!.limits.ai_emails;
await record(env, 'a-paid', 'ai_emails', 'seq-1', lim - 5);
const over = await check(env, 'a-paid', 'ai_emails', 10);
ok('with no credit it is refused, and says what an extra one costs', !over.ok && /\$0\.04 each/.test(over.message), over);
await gift(env, 'paid@pc.test', 100, 'owner@pc.test');
const room = await roomFor(env, 'a-paid', 'ai_emails');
ok('with $1 there is room for 25 more', room.left === 30, room.left);
await record(env, 'a-paid', 'ai_emails', 'seq-2', 10);
ok('only the five past the month are charged', await bal('paid@pc.test') === 80, await bal('paid@pc.test'));
await record(env, 'a-paid', 'ai_emails', 'seq-3', 3);
ok('then every one', await bal('paid@pc.test') === 68, await bal('paid@pc.test'));
ok('AppSumo’s allowance is as it was: no extra on credit', await (async () => { await ensureWallet(env, 'deal@pc.test'); await gift(env, 'deal@pc.test', 500, 'o'); await record(env, 'a-deal', 'ai_emails', 's', 300); const r = await check(env, 'a-deal', 'ai_emails'); return !r.ok && !/credit/.test(r.message.replace(/AI credits?/g, '')); })());

console.log('The owner');
ok('a customer cannot give credit', (await post('ana@shop.test', 'gift', '', { email: 'ana@shop.test', dollars: 50 })).code === 'not_owner');
ok('the owner can', (await post('owner@pc.test', 'gift', '', { email: 'second@gmail.com', dollars: 5 })).success && await bal('second@gmail.com') === 500);
const tc = await post('owner@pc.test', 'test_customer', '');
ok('a test customer is a new trial with nothing given', tc.success && count('SELECT COUNT(*) n FROM crm_plans WHERE owner_email = ?', tc.email) === 0 && count('SELECT COUNT(*) n FROM crm_users WHERE email = ? AND trial_ends_at IS NOT NULL', tc.email) === 1, tc);
ok('…on the testing site only', (await post('owner@pc.test', 'test_customer', '', {}, { DB, PAYG: 'on' } as never)).code === 'testing_only');
const ov = await post('owner@pc.test', 'overview', '');
ok('and sees who is on it', ov.success && ov.customers.some((c: { email: string }) => c.email === 'ana@shop.test') && ov.held.length === 1, ov);
ok('the balance is always the ledger’s sum', count(`SELECT COUNT(*) n FROM crm_credit_wallets w WHERE w.subscriber <> 'ana@shop.test' AND w.balance <> (SELECT COALESCE(SUM(delta), 0) FROM crm_credit_ledger l WHERE l.subscriber = w.subscriber)`) === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
