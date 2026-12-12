/**
 * The project tracker, site photos, milestone billing and the client's
 * portal, end to end against a real Worker and a fresh D1
 * (worker/src/routes/siteProjects.ts).
 *
 *   npm run test:projects     (self-contained: wrangler :8873, fresh D1, local R2)
 *
 * What it proves — the spec's two "done when"s and the rules around them:
 *   - the client's acceptance starts the project, once, with the quote's
 *     milestones as invoices to the rupee;
 *   - no invoice goes out without a way to pay on it;
 *   - an unpaid milestone holds its stage and every later one; the
 *     supervisor is told it is on hold, never the amount;
 *   - a statement line naming the invoice and paying what is owed counts by
 *     itself; part payments, amount-only matches and client receipts wait
 *     for a person; the same statement uploaded twice counts once;
 *   - "a paid milestone marks the invoice paid and unlocks the next stage";
 *   - a supervisor's photo is on the portal at once, stamped with time and
 *     place, and the cron picks it up for the client's WhatsApp (here it
 *     reports honestly that nothing is connected);
 *   - reminders on the due date / +3 / +7, once each;
 *   - the portal shows no cost or margin; another workspace reaches nothing.
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 8873, B = `http://localhost:${PORT}`;
const persist = path.resolve('.wrangler-projects');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`.slice(0, 500)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* workerd closes idle keep-alive sockets under Node's pooled fetch ("other side closed"): one connection per request. */
const rawFetch = globalThis.fetch;
globalThis.fetch = async (u, init = {}) => {
  const headers = new Headers(init.headers); headers.set('Connection', 'close');
  for (let i = 0; ; i++) { try { return await rawFetch(u, { ...init, headers }); } catch (e) { if (i >= 2) throw e; await sleep(400); } }
};

fs.rmSync(persist, { recursive: true, force: true });
execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to ${persist}`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
const wr = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--inspector-port', '9373', '--persist-to', persist, '--var', `APP_ORIGIN:${B}`], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
const stop = () => { try { process.kill(-wr.pid, 'SIGTERM'); } catch { /* */ } };
process.on('exit', stop);
process.on('uncaughtException', e => { console.log('CRASH', String(e), '\n--- worker log ---\n', wlog.slice(-3000)); stop(); process.exit(1); });
process.on('unhandledRejection', e => { console.log('CRASH', String(e), '\n--- worker log ---\n', wlog.slice(-3000)); stop(); process.exit(1); });
for (let i = 0; i < 90; i++) { try { const r = await fetch(`${B}/api/data.php`, { method: 'POST', body: '{"action":"ping"}' }); if (r.ok) break; } catch { /* */ } await sleep(1000); }
let ipN = 1;
const ip = () => `10.9.3.${ipN++ % 250}`;
const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip(), Connection: 'close' }, body: JSON.stringify(body) }).then(r => r.json().catch(() => ({})));
const d1 = sql => JSON.parse(execSync(`npx wrangler d1 execute crmpro --local --persist-to ${persist} --json --command ${JSON.stringify(sql.replace(/\s+/g, ' '))}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0]?.results ?? [];

const reg = async (email, biz) => {
  await api('auth.php', { action: 'register', email, password: 'Sup3rSecret!23-px', name: 'Test Person', businessName: biz });
  const r = await api('auth.php', { action: 'login', email, password: 'Sup3rSecret!23-px' });
  return { token: r.token, acct: r.user?.accountId, email };
};
const A = await reg('owner@px.test', 'Al Test Steel');
const Bz = await reg('other@px.test', 'Other Co');
const E = await reg('eng@px.test', 'Engineer');
const S = await reg('sup@px.test', 'Supervisor');
d1(`UPDATE crm_users SET role = 'client', account_id = '${A.acct}' WHERE email IN ('eng@px.test', 'sup@px.test')`);
E.acct = A.acct; S.acct = A.acct;
ok('logins: owner, other business, engineer and supervisor inside A', !!A.token && !!Bz.token && !!E.token && !!S.token);

const dj = (who, action, extra = {}) => api('design-jobs.php', { token: who.token, accountId: who.acct, action, ...extra });
const qt = (who, action, extra = {}) => api('quotes.php', { token: who.token, accountId: who.acct, action, ...extra });
const sp = (who, action, extra = {}, acct = who.acct) => api('site-projects.php', { token: who.token, accountId: acct, action, ...extra });
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)]);
const photo = (who, project, stage, q = '', bytes = JPEG, acct = who.acct) => fetch(`${B}/api/site-projects.php?action=photo&accountId=${encodeURIComponent(acct)}&project=${project}&stage=${stage}${q}`,
  { method: 'POST', headers: { Authorization: `Bearer ${who.token}`, 'CF-Connecting-IP': ip() }, body: bytes }).then(r => r.json().catch(() => ({})));

/* ── To an accepted quote, the way R3/R4 get there ── */
const SETTINGS = {
  company: { name: 'Al Test Steel (Pvt) Ltd', address: 'Lahore', ntn: '1234567-8', strn: '32-77-8761' },
  engineer: { name: 'A. Khan', pec: 'CIVIL/12345', email: 'eng@px.test' },
  tax: { supplyPct: 18, servicePct: 16, serviceProvince: 'Punjab' },
  quote: { milestones: [{ label: 'Advance with order', pct: 40 }, { label: 'On delivery', pct: 40 }, { label: 'On handover', pct: 20 }] },
  site: { supervisorName: 'S. Ali', supervisorEmail: 'sup@px.test' },
};
await dj(A, 'settings_save', { settings: SETTINGS });
const LIB = { allowances: { 'kgm2.peb': { v: 30 }, purlinSpacingFt: { v: 5 }, girtSpacingFt: { v: 5 }, purlinKgPerM: { v: 4 }, tonnesPerTrip: { v: 20 } },
  rates: { steelPerKg: { v: 300 }, fabricationPerKg: { v: 60 }, paintPerKg: { v: 20 }, erectionPerKg: { v: 40 }, consumablesPct: { v: 5 }, roofSheetPerSqft: { v: 250 }, wallSheetPerSqft: { v: 220 } },
  transport: [{ city: 'Lahore', perTrip: 25000 }] };
await api('estimates.php', { action: 'rates_save', token: A.token, accountId: A.acct, library: LIB });
const est = await api('estimates.php', { action: 'save', token: A.token, accountId: A.acct, preset: 'peb', title: 'Warehouse, Ali', client: 'Ali Raza', inputs: { span: 60, length: 100, bay: 20, eave: 20, slope: 10, walls: true, city: 'Lahore' } });
const job = await dj(A, 'create', { estimateId: est.id, clientName: 'Ali Raza', clientPhone: '+92 300 1234567', clientEmail: 'ali@client.test' });
await fetch(`${B}/api/design-jobs.php?action=upload&accountId=${A.acct}&job=${job.id}&version=current&name=GA.pdf`, { method: 'POST', headers: { Authorization: `Bearer ${E.token}` }, body: Buffer.from('%PDF-1.4\n% GA\n%%EOF\n') });
await dj(E, 'approve', { id: job.id, finalSteelKg: 12000 });
const q = await qt(A, 'save', { jobId: job.id, marginPct: 20 });
await qt(A, 'send', { id: q.id });
await qt(A, 'approve', { id: q.id });
await qt(A, 'mark_sent', { id: q.id });
const qrow = d1(`SELECT * FROM crm_quotes WHERE id = '${q.id}'`)[0];
ok('setup: a quote is sent to the client', qrow?.status === 'sent', qrow);
const accept = await fetch(`${B}/api/quote-view.php`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' }, body: JSON.stringify({ t: qrow.link_token, action: 'accept', name: 'Ali Raza', agree: true }) }).then(x => x.json());
ok('the client accepts', accept.success, accept);

console.log('\nThe project starts on acceptance');
const proj = d1(`SELECT * FROM crm_site_projects WHERE account_id = '${A.acct}'`);
ok('exactly one project, P-<year>-0001, for the quote', proj.length === 1 && /^P-\d{4}-0001$/.test(proj[0].number) && proj[0].quote_number === qrow.number && proj[0].contract_total === qrow.total, proj);
const P = proj[0];
const stages = d1(`SELECT * FROM crm_site_stages WHERE project_id = '${P.id}' ORDER BY position`);
ok('the spec\'s eight stages', stages.length === 8 && stages[0].label === 'Drawings final' && stages[7].label === 'Handover', stages.map(s => s.label));
const invs = d1(`SELECT * FROM crm_site_invoices WHERE project_id = '${P.id}' ORDER BY seq`);
const fig = JSON.parse(qrow.client);
ok('one invoice per milestone, each the quote\'s amount to the rupee', invs.length === 3 && invs.every((i, n) => i.amount === fig.milestones[n].amount) && invs.reduce((t, i) => t + i.amount, 0) === qrow.total, invs.map(i => i.amount));
ok('the taxes across invoices equal the quote\'s exactly', invs.reduce((t, i) => t + i.supply_tax, 0) === fig.supplyTax && invs.reduce((t, i) => t + i.service_tax, 0) === fig.serviceTax);
ok('no way to pay set: the first invoice is not issued, and says why', invs[0].status === 'scheduled' && invs[0].trigger_on === 'start' && /Raast|bank/i.test(invs[0].note), invs[0]);
ok('the quote records that the project started', d1(`SELECT detail FROM crm_quote_events WHERE quote_id = '${q.id}' AND kind = 'project'`)[0]?.detail.startsWith('Project started'));
let r = await sp(A, 'create', { quoteId: q.id });
ok('starting it again returns the same project', r.success && r.id === P.id && r.created === false, r);

console.log('\nInvoices need a way to pay');
r = await sp(A, 'issue', { id: P.id, invoiceId: invs[0].id });
ok('issuing without bank or Raast details is refused on its button', !r.success && r.field === 'sp.issue', r);
r = await dj(A, 'settings_save', { settings: { ...SETTINGS, payment: { accountTitle: 'Al Test Steel (Pvt) Ltd', bankName: 'Meezan Bank', iban: 'PK36 MEZN 0001 2345 6789 0123', raastId: '03001234567', dueDays: 7 } } });
ok('the owner adds bank and Raast details', r.success && r.settings.payment.iban === 'PK36MEZN0001234567890123', r);
r = await sp(A, 'issue', { id: P.id, invoiceId: invs[0].id });
ok('the advance invoice is issued, numbered INV-<year>-0001', r.success && /^INV-\d{4}-0001$/.test(r.number), r);
ok('…with no channel connected, it says so rather than pretending', /no mailbox/.test(r.told.email) && /not sent/.test(r.told.whatsapp), r.told);
let inv1 = d1(`SELECT * FROM crm_site_invoices WHERE id = '${invs[0].id}'`)[0];
ok('due in the owner\'s 7 days, holding the first stage', inv1.status === 'issued' && inv1.gate_stage_id === stages[0].id && inv1.due_on > inv1.issued_at.slice(0, 10), inv1);
const pdf = await fetch(`${B}/api/site-projects.php?action=invoice_pdf&accountId=${A.acct}&id=${inv1.id}`, { headers: { Authorization: `Bearer ${A.token}` } });
ok('the invoice PDF downloads', pdf.ok && Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString() === '%PDF-');

console.log('\nThe supervisor');
r = await sp(S, 'list');
ok('the supervisor sees the project but no money', r.success && r.isSupervisor && r.projects.length === 1 && r.projects[0].outstanding === undefined && !r.waiting.length, r);
r = await sp(S, 'get', { id: P.id });
ok('…and its stages, with no invoices or payments', r.success && r.isSupervisor && r.invoices === undefined && r.payments === undefined && r.stages.length === 8, Object.keys(r));
ok('…and an activity list with no amounts in it', !/Rs\s?\d/.test(JSON.stringify(r.events)), r.events);
ok('…the first stage reads "waiting for a payment", not the amount', r.stages[0].waitingFor === 'a payment', r.stages[0]);
r = await sp(S, 'stage_done', { id: P.id, stageId: stages[0].id });
ok('the unpaid advance holds the first stage', !r.success && r.code === 'unpaid' && !/Rs/.test(r.error), r);
r = await sp(S, 'stage_done', { id: P.id, stageId: stages[3].id });
ok('…and every later one (no skipping)', !r.success && r.code === 'unpaid', r);
for (const [act, extra] of [['pay_record', { invoiceId: inv1.id, amount: 1, receivedOn: '2026-12-01' }], ['issue', { invoiceId: invs[1].id }], ['billing_save', { triggers: {} }], ['stage_reopen', { stageId: stages[0].id }], ['save', { title: 'x' }]]) {
  r = await sp(S, act, { id: P.id, ...extra });
  ok(`the supervisor cannot ${act}`, !r.success && r.code === 'not_allowed', r);
}
r = await sp(E, 'stage_start', { id: P.id, stageId: stages[0].id });
ok('another login of the workspace (the engineer) cannot move stages', !r.success && r.code === 'not_allowed', r);

console.log('\nWhen each payment is raised');
r = await sp(A, 'billing_save', { id: P.id, triggers: { [invs[1].id]: stages[4].id, [invs[2].id]: stages[7].id } });
ok('the owner raises "On delivery" at Dispatch and "On handover" at Handover', r.success && d1(`SELECT trigger_on FROM crm_site_invoices WHERE id = '${invs[1].id}'`)[0]?.trigger_on === stages[4].id, r);
r = await sp(A, 'billing_save', { id: P.id, triggers: { [invs[1].id]: 'st_nothere' } });
ok('a stage of another project is refused on its box', !r.success && r.field === 'sp.billing', r);

console.log('\nPayments');
r = await sp(A, 'pay_record', { id: P.id, invoiceId: inv1.id, amount: 100000, receivedOn: '2999-01-01' });
ok('a future date is refused on its box', !r.success && r.field === 'sp.payDate', r);
r = await sp(A, 'pay_record', { id: P.id, invoiceId: inv1.id, amount: 100000, receivedOn: '2026-12-01', method: 'Raast', reference: 'RAAST-1' });
ok('a part payment is recorded', r.success && r.paid === false, r);
ok('…the invoice is part paid and still holds the stage', d1(`SELECT status, paid_amount FROM crm_site_invoices WHERE id = '${inv1.id}'`)[0]?.status === 'part_paid' && (await sp(S, 'stage_start', { id: P.id, stageId: stages[0].id })).code === 'unpaid');
const rest = inv1.amount - 100000;
const csv = `Bank statement\nDate,Narration,Debit,Credit,Balance\n02/12/2026,IBFT ALI RAZA ${inv1.number},,"${rest.toLocaleString('en-US')}",0\n03/12/2026,Rent,50000,,0\n04/12/2026,Unknown transfer,,12345,0\n`;
r = await sp(A, 'statement', { csv });
ok('a statement: the line naming the invoice and paying the rest counts by itself; the stranger waits', r.success && r.applied === 1 && r.unmatched === 1 && r.debitsSkipped === 1, r);
inv1 = d1(`SELECT * FROM crm_site_invoices WHERE id = '${inv1.id}'`)[0];
ok('"a paid milestone marks the invoice paid…"', inv1.status === 'paid' && inv1.paid_amount === inv1.amount && !!inv1.paid_at, inv1);
r = await sp(S, 'stage_start', { id: P.id, stageId: stages[0].id });
ok('"…and unlocks the next project stage"', r.success, r);
r = await sp(A, 'statement', { csv });
ok('the same statement again counts nothing twice', r.success && r.already === 2 && r.applied === 0, r);
r = await sp(A, 'statement', { csv: 'nothing,useful\n1,2' });
ok('a file without the columns is refused on its box', !r.success && r.field === 'sp.statement', r);
r = await sp(A, 'payments');
const stranger = r.payments?.find(x => x.amount === 12345);
ok('the unplaced line waits in the payments queue', r.success && stranger?.status === 'unmatched', r);
r = await sp(A, 'pay_reject', { id: stranger.id, reason: 'Not ours' });
ok('…and can be set aside', r.success && d1(`SELECT status FROM crm_site_payments WHERE id = '${stranger.id}'`)[0]?.status === 'rejected', r);
const rec = d1(`SELECT id FROM crm_site_payments WHERE invoice_id = '${inv1.id}' AND status = 'matched' LIMIT 1`)[0];
const rpdf = await fetch(`${B}/api/site-projects.php?action=receipt_pdf&accountId=${A.acct}&id=${rec.id}`, { headers: { Authorization: `Bearer ${A.token}` } });
ok('a receipt PDF for each payment', rpdf.ok && Buffer.from(await rpdf.arrayBuffer()).subarray(0, 5).toString() === '%PDF-');

console.log('\nPhotos and stages');
r = await photo(S, P.id, stages[0].id, '', Buffer.from('not a picture'));
ok('a file that is not a photo is refused by its bytes', !r.success && r.field === 'sp.photo', r);
r = await photo(Bz, P.id, stages[0].id, '', JPEG, A.acct);
ok('another workspace cannot add a photo', !r.success, r);
r = await photo(S, P.id, stages[0].id, '&lat=31.52037&lng=74.35875&acc=12&note=Shop%20drawings%20signed');
ok('the supervisor adds a photo stamped with place', r.success && r.located === true, r);
const ph1 = d1(`SELECT * FROM crm_site_photos WHERE id = '${r.id}'`)[0];
ok('…time from the server, place from the phone, queued for the client', ph1.lat === 31.52037 && ph1.lng === 74.35875 && ph1.accuracy_m === 12 && ph1.notify === 'queued' && ph1.uploaded_by === 'sup@px.test', ph1);
r = await sp(S, 'stage_done', { id: P.id, stageId: stages[0].id, note: 'Drawings issued for fabrication' });
ok('the supervisor marks Drawings final done', r.success && r.handedOver === false, r);
ok('…the client update says honestly that no channel is connected', /no mailbox/.test(r.told.email) && /not sent/.test(r.told.whatsapp), r.told);
ok('…and the stage\'s photo went with it (not left queued)', d1(`SELECT notify FROM crm_site_photos WHERE id = '${ph1.id}'`)[0]?.notify === 'not_sent');
for (const i of [1, 2, 3]) { r = await sp(S, 'stage_done', { id: P.id, stageId: stages[i].id }); if (!r.success) ok(`stage ${i} done`, false, r); }
r = await sp(S, 'stage_done', { id: P.id, stageId: stages[4].id });
ok('Dispatch done raises "On delivery" by itself', r.success && r.invoices.length === 1 && /^INV-\d{4}-0002 issued/.test(r.invoices[0]), r);
const inv2 = d1(`SELECT * FROM crm_site_invoices WHERE id = '${invs[1].id}'`)[0];
ok('…which holds Erection', inv2.status === 'issued' && inv2.gate_stage_id === stages[5].id, inv2);
r = await sp(S, 'stage_start', { id: P.id, stageId: stages[5].id });
ok('Erection waits for it', !r.success && r.code === 'unpaid', r);

console.log('\nThe client\'s portal');
const T = P.portal_token;
const view = await fetch(`${B}/api/site-portal.php?t=${T}`).then(x => x.json());
ok('the portal shows stages, photos, the two issued invoices and how to pay', view.success && view.stages.length === 8 && view.photos.length === 1 && view.invoices.length === 2 && view.pay?.raastId === '03001234567' && view.upcoming.length === 1, view);
ok('…Erection is shown on hold', view.stages[5].onHold === true && view.stages[0].status === 'done');
ok('…and nothing of cost, margin or the internal figures', !/"cost"|"margin|internal|marginPct/i.test(JSON.stringify(view)));
const pimg = await fetch(`${B}/api/site-portal.php?t=${T}&photo=${ph1.id}`);
ok('a photo is served from the portal link (what WhatsApp fetches), byte for byte', pimg.ok && pimg.headers.get('content-type') === 'image/jpeg' && Buffer.from(await pimg.arrayBuffer()).equals(JPEG));
for (const [k, v] of [['invoice', inv2.id], ['contract', '1'], ['drawing', '1'], ['receipt', rec.id]]) {
  const x = await fetch(`${B}/api/site-portal.php?t=${T}&${k}=${v}`);
  ok(`the client downloads the ${k}`, x.ok, x.status);
}
const other = await fetch(`${B}/api/site-portal.php?t=${T}&invoice=${invs[2].id}`);
ok('an invoice not yet issued is not on the portal', other.status === 404, other.status);
const upReceipt = (q2, bytes) => fetch(`${B}/api/site-portal.php?t=${T}&action=receipt${q2}`, { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.8' }, body: bytes }).then(x => x.json());
r = await upReceipt(`&invoice=${inv2.id}&amount=0`, JPEG);
ok('a receipt with no amount is refused on its box', !r.success && r.field === 'cp.amount', r);
r = await upReceipt(`&invoice=${inv2.id}&amount=${inv2.amount}`, Buffer.from('<html>'));
ok('a receipt that is not a photo or PDF is refused', !r.success && r.field === 'cp.receipt', r);
r = await upReceipt(`&invoice=${inv2.id}&amount=${inv2.amount}&ref=TXN-778&method=Raast`, JPEG);
ok('the client sends a payment receipt', r.success, r);
ok('…it is a claim, not money: the invoice is still unpaid and Erection still waits', d1(`SELECT status FROM crm_site_invoices WHERE id = '${inv2.id}'`)[0]?.status === 'issued' && (await sp(S, 'stage_start', { id: P.id, stageId: stages[5].id })).code === 'unpaid');
r = await sp(A, 'payments');
const claim = r.payments.find(x => x.source === 'receipt');
ok('the owner sees it to check, with the photo', claim?.status === 'suggested' && claim.invoiceId === inv2.id && claim.hasFile, r.payments);
const cimg = await fetch(`${B}/api/site-projects.php?action=file&accountId=${A.acct}&id=${claim.id}`, { headers: { Authorization: `Bearer ${A.token}` } });
ok('…and can open the receipt photo', cimg.ok && cimg.headers.get('content-type') === 'image/jpeg');
const simg = await fetch(`${B}/api/site-projects.php?action=file&accountId=${A.acct}&id=${claim.id}`, { headers: { Authorization: `Bearer ${S.token}` } });
ok('…the supervisor cannot', simg.status === 404, simg.status);
r = await sp(A, 'pay_confirm', { id: claim.id });
ok('the owner confirms it against the bank: paid', r.success && r.paid === true, r);
r = await sp(A, 'pay_confirm', { id: claim.id });
ok('confirming twice counts once', !r.success && d1(`SELECT paid_amount FROM crm_site_invoices WHERE id = '${inv2.id}'`)[0]?.paid_amount === inv2.amount, r);
r = await sp(S, 'stage_start', { id: P.id, stageId: stages[5].id });
ok('Erection can go ahead', r.success, r);

console.log('\nThe cron: photos, reminders');
r = await photo(S, P.id, stages[5].id, '');
const ph2 = r.id;
const cron = await fetch(`${B}/cdn-cgi/local/scheduled?cron=${encodeURIComponent('*/5 * * * *')}`);
await sleep(3000);
ok('the 5-minute cron runs', cron.ok, cron.status);
ok('a photo uploaded mid-stage is picked up for the client (here: nothing connected, said so)', d1(`SELECT notify, notify_detail FROM crm_site_photos WHERE id = '${ph2}'`)[0]?.notify === 'not_sent', d1(`SELECT notify, notify_detail FROM crm_site_photos WHERE id = '${ph2}'`)[0]);
for (const i of [5, 6]) await sp(S, 'stage_done', { id: P.id, stageId: stages[i].id });
r = await sp(S, 'stage_done', { id: P.id, stageId: stages[7].id });
ok('Handover done: the last invoice is raised and the project is handed over', r.success && r.handedOver === true && r.invoices.length === 1 && d1(`SELECT status FROM crm_site_projects WHERE id = '${P.id}'`)[0]?.status === 'handed_over', r);
const inv3 = d1(`SELECT * FROM crm_site_invoices WHERE id = '${invs[2].id}'`)[0];
ok('…it holds no stage (there is none after Handover)', inv3.status === 'issued' && inv3.gate_stage_id === '', inv3);
d1(`UPDATE crm_site_invoices SET due_on = date('now', '-8 day') WHERE id = '${inv3.id}'`);
await fetch(`${B}/cdn-cgi/local/scheduled?cron=${encodeURIComponent('*/5 * * * *')}`); await sleep(3000);
let rem = d1(`SELECT kind, detail FROM crm_site_events WHERE project_id = '${P.id}' AND kind = 'reminder'`);
ok('eight days overdue after a missed run: one reminder, the third, not three at once', rem.length === 1 && /Reminder 3 of 3/.test(rem[0].detail) && d1(`SELECT reminders FROM crm_site_invoices WHERE id = '${inv3.id}'`)[0]?.reminders === 3, rem);
await fetch(`${B}/cdn-cgi/local/scheduled?cron=${encodeURIComponent('*/5 * * * *')}`); await sleep(3000);
rem = d1(`SELECT kind FROM crm_site_events WHERE project_id = '${P.id}' AND kind = 'reminder'`);
ok('…and never again', rem.length === 1, rem);

console.log('\nCancelling an invoice');
r = await sp(A, 'void', { id: P.id, invoiceId: inv1.id });
ok('a paid invoice cannot be cancelled', !r.success && r.field === 'sp.issue', r);
r = await sp(A, 'void', { id: P.id, invoiceId: inv3.id, reason: 'Wrong client email' });
ok('an unpaid one can; a fresh copy waits to be issued again', r.success && d1(`SELECT status FROM crm_site_invoices WHERE id = '${inv3.id}'`)[0]?.status === 'void' && d1(`SELECT COUNT(*) AS n FROM crm_site_invoices WHERE project_id = '${P.id}' AND seq = 2 AND status = 'scheduled'`)[0]?.n === 1, r);

console.log('\nAnother workspace');
r = await sp(Bz, 'get', { id: P.id }, A.acct);
ok('B cannot open A\'s project by A\'s workspace', !r.success, r);
r = await sp(Bz, 'get', { id: P.id });
ok('…nor by its own', !r.success && r.code === 'not_found', r);
r = await sp(Bz, 'list');
ok('B\'s list is empty', r.success && r.projects.length === 0, r);
const bad = await fetch(`${B}/api/site-portal.php?t=${'0'.repeat(32)}`).then(x => x.json());
ok('a made-up portal link shows nothing', !bad.success, bad);

console.log(`\n${pass} passed, ${fail} failed`);
stop();
process.exit(fail ? 1 : 0);
