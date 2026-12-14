/**
 * PayFast for milestone invoices, end to end against a real Worker and a
 * fresh D1 (worker/src/routes/payfast.ts, lib/payments/payfast.ts).
 *
 *   npm run test:payfast     (self-contained: wrangler :8875, fresh D1)
 *
 * PayFast itself is not reachable from a test, so this plays PayFast: it
 * signs callbacks the way the gateway does (SHA-256 of
 * basket_id|secured_key|merchant_id|err_code) and proves:
 *   - the Secured Key is never returned; a blank box keeps it; any change
 *     clears the check; only the business owner changes it; refusals land on
 *     their boxes;
 *   - no Pay online button until the account is checked;
 *   - the basket's amount is the invoice's balance from its row;
 *   - an unsigned, wrongly signed or other-workspace callback counts nothing;
 *   - a failure code counts nothing; a signed success marks the invoice paid
 *     once, however many times it is delivered (server call + buyer return);
 *   - an amount PayFast names that differs waits for a person.
 */
import { execSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 8875, B = `http://localhost:${PORT}`;
const persist = path.resolve('.wrangler-payfast');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`.slice(0, 500)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rawFetch = globalThis.fetch;
globalThis.fetch = async (u, init = {}) => {
  const headers = new Headers(init.headers); headers.set('Connection', 'close');
  for (let i = 0; ; i++) { try { return await rawFetch(u, { ...init, headers }); } catch (e) { if (i >= 2) throw e; await sleep(400); } }
};

fs.rmSync(persist, { recursive: true, force: true });
execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to ${persist}`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
const wr = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--inspector-port', '9375', '--persist-to', persist, '--var', `APP_ORIGIN:${B}`], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
const stop = () => { try { process.kill(-wr.pid, 'SIGTERM'); } catch { /* */ } };
process.on('exit', stop);
process.on('uncaughtException', e => { console.log('CRASH', String(e), '\n--- worker log ---\n', wlog.slice(-3000)); stop(); process.exit(1); });
process.on('unhandledRejection', e => { console.log('CRASH', String(e), '\n--- worker log ---\n', wlog.slice(-3000)); stop(); process.exit(1); });
for (let i = 0; i < 90; i++) { try { const r = await fetch(`${B}/api/data.php`, { method: 'POST', body: '{"action":"ping"}' }); if (r.ok) break; } catch { /* */ } await sleep(1000); }
let ipN = 1;
const ip = () => `10.9.5.${ipN++ % 250}`;
const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip() }, body: JSON.stringify(body) }).then(r => r.json().catch(() => ({})));
const d1 = sql => JSON.parse(execSync(`npx wrangler d1 execute crmpro --local --persist-to ${persist} --json --command ${JSON.stringify(sql.replace(/\s+/g, ' '))}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0]?.results ?? [];

const reg = async (email, biz) => {
  await api('auth.php', { action: 'register', email, password: 'Sup3rSecret!23-pf', name: 'Test Person', businessName: biz });
  const r = await api('auth.php', { action: 'login', email, password: 'Sup3rSecret!23-pf' });
  return { token: r.token, acct: r.user?.accountId, email };
};
const A = await reg('owner@pf.test', 'Al Test Steel');
const Bz = await reg('other@pf.test', 'Other Co');
const E = await reg('eng@pf.test', 'Engineer');
d1(`UPDATE crm_users SET role = 'client', account_id = '${A.acct}' WHERE email = 'eng@pf.test'`);
E.acct = A.acct;
ok('logins', !!A.token && !!Bz.token && !!E.token);
const dj = (who, action, extra = {}) => api('design-jobs.php', { token: who.token, accountId: who.acct, action, ...extra });
const qt = (who, action, extra = {}) => api('quotes.php', { token: who.token, accountId: who.acct, action, ...extra });
const sp = (who, action, extra = {}) => api('site-projects.php', { token: who.token, accountId: who.acct, action, ...extra });
const pf = (who, action, extra = {}, acct = who.acct) => api('payfast.php', { token: who.token, accountId: acct, action, ...extra });

/* ── To an issued milestone invoice, the way R3–R5 get there ── */
await dj(A, 'settings_save', { settings: {
  company: { name: 'Al Test Steel (Pvt) Ltd', address: 'Lahore', ntn: '1234567-8', strn: '32-77-8761' },
  engineer: { name: 'A. Khan', pec: 'CIVIL/12345', email: 'eng@pf.test' },
  tax: { supplyPct: 18, servicePct: 16, serviceProvince: 'Punjab' },
  quote: { milestones: [{ label: 'Advance with order', pct: 40 }, { label: 'On handover', pct: 60 }] },
  payment: { accountTitle: 'Al Test Steel (Pvt) Ltd', bankName: 'Meezan Bank', iban: 'PK36MEZN0001234567890123', dueDays: 7 },
  followUp: { on: false },
} });
await api('estimates.php', { action: 'rates_save', token: A.token, accountId: A.acct, library: {
  allowances: { 'kgm2.peb': { v: 30 }, purlinSpacingFt: { v: 5 }, girtSpacingFt: { v: 5 }, purlinKgPerM: { v: 4 }, tonnesPerTrip: { v: 20 } },
  rates: { steelPerKg: { v: 300 }, fabricationPerKg: { v: 60 }, paintPerKg: { v: 20 }, erectionPerKg: { v: 40 }, consumablesPct: { v: 5 }, roofSheetPerSqft: { v: 250 }, wallSheetPerSqft: { v: 220 } },
  transport: [{ city: 'Lahore', perTrip: 25000 }] } });
const est = await api('estimates.php', { action: 'save', token: A.token, accountId: A.acct, preset: 'peb', title: 'Warehouse', client: 'Ali Raza', inputs: { span: 60, length: 100, bay: 20, eave: 20, slope: 10, walls: true, city: 'Lahore' } });
const job = await dj(A, 'create', { estimateId: est.id, clientName: 'Ali Raza', clientPhone: '+92 300 1234567', clientEmail: 'ali@client.test' });
await fetch(`${B}/api/design-jobs.php?action=upload&accountId=${A.acct}&job=${job.id}&version=current&name=GA.pdf`, { method: 'POST', headers: { Authorization: `Bearer ${E.token}` }, body: Buffer.from('%PDF-1.4\n%%EOF\n') });
await dj(E, 'approve', { id: job.id, finalSteelKg: 12000 });
const q = await qt(A, 'save', { jobId: job.id, marginPct: 20 });
await qt(A, 'send', { id: q.id }); await qt(A, 'approve', { id: q.id }); await qt(A, 'mark_sent', { id: q.id });
const qrow = d1(`SELECT link_token FROM crm_quotes WHERE id = '${q.id}'`)[0];
await fetch(`${B}/api/quote-view.php`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' }, body: JSON.stringify({ t: qrow.link_token, action: 'accept', name: 'Ali Raza', agree: true }) });
const P = d1(`SELECT * FROM crm_site_projects WHERE account_id = '${A.acct}'`)[0];
const inv1 = d1(`SELECT * FROM crm_site_invoices WHERE project_id = '${P?.id}' ORDER BY seq`)[0];
ok('setup: the advance invoice is issued on acceptance', inv1?.status === 'issued' && inv1.amount > 0, inv1);
const portal = () => fetch(`${B}/api/site-portal.php?t=${P.portal_token}`).then(r => r.json());

console.log('\nConnecting PayFast');
let r = await pf(A, 'config_get');
ok('not connected to begin with, and the callback address is shown', r.success && r.config === null && r.callbackUrl === `${B}/api/payfast-webhook.php`, r);
r = await pf(A, 'config_save', { merchantId: 'abc', merchantName: 'Al Test', securedKey: 'k' });
ok('a Merchant ID that is not digits is refused on its box', !r.success && r.field === 'pf.merchantId', r);
r = await pf(A, 'config_save', { merchantId: '102', merchantName: '', securedKey: 'k' });
ok('a missing merchant name is refused on its box', !r.success && r.field === 'pf.merchantName', r);
r = await pf(A, 'config_save', { merchantId: '102', merchantName: 'Al Test Steel' });
ok('a first save without the Secured Key is refused on its box', !r.success && r.field === 'pf.securedKey', r);
const KEY = 'test-only-not-a-real-key-7Hq2';
r = await pf(A, 'config_save', { merchantId: '102', merchantName: 'Al Test Steel', securedKey: KEY, mode: 'sandbox' });
ok('saved, not yet checked', r.success && r.verified === false, r);
r = await pf(A, 'config_get');
ok('the key is never returned, not even a tail', r.success && r.config.hasKey === true && !JSON.stringify(r).includes(KEY) && !JSON.stringify(r).includes(KEY.slice(-4)), r);
ok('…and it is encrypted at rest', !d1(`SELECT secured_key FROM crm_payfast_config WHERE account_id = '${A.acct}'`)[0].secured_key.includes(KEY));
r = await pf(E, 'config_save', { merchantId: '999', merchantName: 'Mine', securedKey: 'x' });
ok('a client login cannot change who gets paid', !r.success && r.code === 'not_allowed', r);
r = await pf(Bz, 'config_get', {}, A.acct);
ok('another workspace cannot read it', !r.success, r);
r = await pf(A, 'check');
ok('Check with PayFast says why when PayFast cannot be reached or refuses, and marks nothing', !r.success && !!r.error && !d1(`SELECT verified_at FROM crm_payfast_config WHERE account_id = '${A.acct}'`)[0].verified_at, r);
let pv = await portal();
ok('unchecked: the client sees no Pay online', pv.success && pv.online === false, pv.online);

/* PayFast's sandbox is not reachable from here: mark it checked the way a successful check would. */
d1(`UPDATE crm_payfast_config SET verified_at = '2026-12-14T10:00:00Z' WHERE account_id = '${A.acct}'`);
pv = await portal();
ok('checked: Pay online is offered on the open invoice', pv.online === true);
r = await pf(A, 'config_save', { merchantId: '102', merchantName: 'Al Test Steel', mode: 'sandbox' });
ok('saving again unchanged (blank key) keeps the key and the check', r.success && r.verified === true, r);
r = await pf(A, 'config_save', { merchantId: '102', merchantName: 'Al Test Steel', mode: 'live' });
ok('changing the mode clears the check', r.success && r.verified === false && (await portal()).online === false, r);
d1(`UPDATE crm_payfast_config SET mode = 'sandbox', verified_at = '2026-12-14T10:00:00Z' WHERE account_id = '${A.acct}'`);

console.log('\nThe client presses Pay online');
const payUrl = (t, i) => `${B}/api/payfast.php?pay=1&t=${t}&i=${i}`;
let res = await fetch(payUrl('0'.repeat(32), inv1.id));
ok('an unknown project link is refused', res.status === 404);
res = await fetch(payUrl(P.portal_token, inv1.id), { redirect: 'manual' });
const html = await res.text();
const basket = d1(`SELECT * FROM crm_payfast_baskets WHERE invoice_id = '${inv1.id}' ORDER BY created_at DESC`)[0];
ok('a basket is made for exactly what is owed, read from the invoice', basket?.amount === inv1.amount && basket.account_id === A.acct, basket);
ok('…and either the form to PayFast or an honest "PayFast is not answering" (nothing charged)',
  (res.ok && html.includes('ipguat.apps.net.pk/Ecommerce/api/Transaction/PostTransaction') && html.includes(`value="${basket.id}"`))
  || (res.status === 502 && /Nothing was charged/.test(html)), `${res.status} ${html.slice(0, 200)}`);

console.log('\nPayFast calls back');
const sign = (b, code, key = KEY, mid = '102') => crypto.createHash('sha256').update(`${b}|${key}|${mid}|${code}`).digest('hex');
d1(`INSERT INTO crm_payfast_baskets (id, account_id, project_id, invoice_id, amount, mode, created_at) VALUES ('PCTEST1', '${A.acct}', '${P.id}', '${inv1.id}', ${inv1.amount}, 'sandbox', '2026-12-14T10:00:00Z')`);
const hook = (params, method = 'POST') => method === 'GET'
  ? fetch(`${B}/api/payfast-webhook.php?${new URLSearchParams(params)}`, { redirect: 'manual' })
  : fetch(`${B}/api/payfast-webhook.php`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString(), redirect: 'manual' });
const invNow = () => d1(`SELECT status, paid_amount FROM crm_site_invoices WHERE id = '${inv1.id}'`)[0];

r = await hook({ basket_id: 'PCTEST1', err_code: '000', transaction_id: 'T1' }).then(x => x.json());
ok('a callback with no hash counts nothing', r.outcome === 'unknown' && invNow().status === 'issued', r);
r = await hook({ basket_id: 'PCTEST1', err_code: '000', transaction_id: 'T1', validation_hash: sign('PCTEST1', '000', 'wrong-key') }).then(x => x.json());
ok('a hash made with another key counts nothing', r.outcome === 'unsigned' && invNow().status === 'issued', r);
r = await hook({ basket_id: 'PCTEST1', err_code: '000', transaction_id: 'T1', validation_hash: sign('PCTEST1', '001') }).then(x => x.json());
ok('a hash for a different code (a failure re-labelled as success) counts nothing', r.outcome === 'unsigned' && invNow().status === 'issued', r);
r = await hook({ basket_id: 'PCTEST1', err_code: '002', err_msg: 'Declined', transaction_id: 'T0', validation_hash: sign('PCTEST1', '002') }).then(x => x.json());
ok('a signed failure marks the basket failed and the invoice untouched', r.outcome === 'failed' && d1(`SELECT status FROM crm_payfast_baskets WHERE id = 'PCTEST1'`)[0].status === 'failed' && invNow().status === 'issued', r);
r = await hook({ basket_id: 'PCTEST1', err_code: '000', err_msg: 'Success', transaction_id: 'T1', validation_hash: sign('PCTEST1', '000').toUpperCase() }).then(x => x.json());
ok('a signed success (any hex case) marks the invoice paid', r.outcome === 'paid' && invNow().status === 'paid' && invNow().paid_amount === inv1.amount, r);
const pays = d1(`SELECT * FROM crm_site_payments WHERE invoice_id = '${inv1.id}'`);
ok('…one payment, PayFast, matched, with the transaction id', pays.length === 1 && pays[0].source === 'payfast' && pays[0].status === 'matched' && pays[0].reference === 'PayFast T1', pays);
ok('…and the project records it and the receipt', d1(`SELECT COUNT(*) AS n FROM crm_site_events WHERE project_id = '${P.id}' AND kind IN ('payment', 'receipt')`)[0].n === 2);
r = await hook({ basket_id: 'PCTEST1', err_code: '000', transaction_id: 'T1', validation_hash: sign('PCTEST1', '000') }).then(x => x.json());
ok('delivered again: counted once', r.outcome === 'already' && d1(`SELECT COUNT(*) AS n FROM crm_site_payments WHERE invoice_id = '${inv1.id}'`)[0].n === 1 && invNow().paid_amount === inv1.amount, r);
res = await hook({ return: 'ok', b: 'PCTEST1', basket_id: 'PCTEST1', err_code: '000', transaction_id: 'T1', validation_hash: sign('PCTEST1', '000') }, 'GET');
ok('the buyer\'s return goes back to their project page, saying paid — and counts nothing more', res.status === 303 && res.headers.get('location') === `${B}/c/${P.portal_token}?payment=paid` && d1(`SELECT COUNT(*) AS n FROM crm_site_payments WHERE invoice_id = '${inv1.id}'`)[0].n === 1, res.headers.get('location'));
pv = await portal();
ok('the portal shows the payment and its receipt', pv.invoices[0].status === 'paid' && pv.payments.some(x => x.source === 'payfast' && x.status === 'matched'));

console.log('\nWhat waits for a person');
const inv2 = d1(`SELECT * FROM crm_site_invoices WHERE project_id = '${P.id}' ORDER BY seq`)[1];
r = await sp(A, 'issue', { id: P.id, invoiceId: inv2.id });
ok('setup: the second invoice is issued by hand', r.success, r);
d1(`INSERT INTO crm_payfast_baskets (id, account_id, project_id, invoice_id, amount, mode, created_at) VALUES ('PCTEST2', '${A.acct}', '${P.id}', '${inv2.id}', ${inv2.amount}, 'sandbox', '2026-12-14T10:00:00Z')`);
r = await hook({ basket_id: 'PCTEST2', err_code: '000', transaction_id: 'T2', transaction_amount: String(inv2.amount - 1000), validation_hash: sign('PCTEST2', '000') }).then(x => x.json());
const p2 = d1(`SELECT status, amount FROM crm_site_payments WHERE invoice_id = '${inv2.id}'`);
ok('PayFast naming a different amount: held for a person, invoice not paid', r.outcome === 'held' && p2.length === 1 && p2[0].status === 'suggested' && d1(`SELECT status FROM crm_site_invoices WHERE id = '${inv2.id}'`)[0].status === 'issued', { r, p2 });
d1(`INSERT INTO crm_payfast_baskets (id, account_id, project_id, invoice_id, amount, mode, created_at) VALUES ('PCTEST3', '${Bz.acct}', '${P.id}', '${inv2.id}', ${inv2.amount}, 'sandbox', '2026-12-14T10:00:00Z')`);
r = await hook({ basket_id: 'PCTEST3', err_code: '000', transaction_id: 'T3', validation_hash: sign('PCTEST3', '000') }).then(x => x.json());
ok('a basket of a workspace with no PayFast, signed with another\'s key, counts nothing', r.outcome === 'unsigned', r);
r = await hook({ basket_id: 'NOPE', err_code: '000', validation_hash: sign('NOPE', '000') }).then(x => x.json());
ok('an unknown basket counts nothing', r.outcome === 'unknown', r);
res = await fetch(payUrl(P.portal_token, inv1.id));
ok('a paid invoice offers nothing to pay', /Nothing to pay/.test(await res.text()));

console.log(`\n${pass} passed, ${fail} failed`);
stop();
fs.rmSync(persist, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
