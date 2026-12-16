/**
 * Office mode and AI staff, end to end against a real Worker and a fresh D1
 * (worker/src/routes/office.ts, lib/office.ts, lib/officeBill.ts).
 *
 *   npm run test:office     (self-contained: AI mock :8878, wrangler :8879, fresh D1)
 *
 * Plays the AI (a Gemini mock) and PayFast (callbacks signed the way the
 * gateway signs them) and proves:
 *   - the catalogue is the plan table; the server refuses everything else
 *     without OFFICE_MODE (checked by the code path, not here);
 *   - hiring is interview → hire; the trial gets one manager and two staff
 *     free, and no third; the interview sample is in the workspace's brand;
 *   - nobody reaches another subscriber's office, staff or tasks; only the
 *     payer hires, fires or pays; refusals name their box;
 *   - on a paid plan: one bill with the office, caller plan and salaries,
 *     prorated, its amount from the server alone; a change voids and
 *     replaces it; card payment says so when no processor is connected;
 *   - PayFast on the operator's account: unsigned or foreign callbacks count
 *     nothing; a signed success pays the bill once and puts staff to work;
 *     a different amount waits for a person;
 *   - a task runs, is counted against the allowance, and waits for approval;
 *     a manager turns a goal into tasks; talking answers in the role;
 *   - firing a paid hire waits for the period end; an unpaid period end puts
 *     staff on leave three days later, nothing deleted, and the renewal
 *     brings them back;
 *   - working hours: each AI call takes its minutes from the staff member's
 *     hours and none of the workspace's AI credits; out of hours, work waits
 *     and the owner is asked; overtime is a one-off bill that, once paid,
 *     adds the hours once and puts the waiting work back in the queue;
 *   - an approved email or post is saved as a draft in its module, stamped
 *     with its source;
 *   - WhatsApp for renewal invoices: the customer's number is checked by its
 *     box; only the install owner chooses the sending number and a utility
 *     template; the cron records what happened to the WhatsApp reminder.
 */
import { execSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const PORT = 8879, MOCK = 8878, B = `http://localhost:${PORT}`;
const persist = path.resolve('.wrangler-office');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`.slice(0, 600)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* As test/payfast.e2e.mjs: wrangler dev drops reused keep-alive sockets now and then ("other side closed"). */
const rawFetch = globalThis.fetch;
globalThis.fetch = async (u, init = {}) => {
  const headers = new Headers(init.headers); headers.set('Connection', 'close');
  for (let i = 0; ; i++) { try { return await rawFetch(u, { ...init, headers }); } catch (e) { if (i >= 2) throw e; await sleep(400); } }
};

/* The AI: plain text for interviews and talk; JSON items for tasks; a plan for a manager's goal. */
let aiCalls = 0;
const mock = http.createServer((req, res) => {
  let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
    const send = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'GET') return send({ models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }] });
    aiCalls++;
    let prompt = '';
    try { prompt = JSON.parse(body).contents.flatMap(c => c.parts.map(p => p.text || '')).join('\n'); } catch { prompt = body; }
    let text = 'Hello — a sample written for Test Steel Co.';
    if (prompt.includes('{"tasks"')) {
      const ids = [...prompt.matchAll(/id (st_[0-9a-f]{20})/g)].map(m => m[1]);
      text = JSON.stringify({ tasks: ids.map(id => ({ staffId: id, title: 'Write follow-ups to last week\'s enquiries' })), note: 'One task each.' });
    } else if (prompt.includes('{"items"')) {
      text = JSON.stringify({ items: ['Email one: thank you for asking.', 'Email two: a gentle reminder.'], note: 'Two drafts.' });
    } else if (prompt.includes('Owner:')) text = 'I am drafting your follow-ups; they wait for your OK.';
    send({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10 } });
  });
}).listen(MOCK);

fs.rmSync(persist, { recursive: true, force: true });
execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to ${persist}`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
const wr = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--inspector-port', '9379', '--persist-to', persist,
  '--var', `APP_ORIGIN:${B}`, '--var', 'OFFICE_MODE:on', '--var', `GEMINI_BASE:http://127.0.0.1:${MOCK}`, '--var', `AI_API_KEY:AIzaOFFICE${'x'.repeat(29)}`, '--test-scheduled'],
{ detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
const stop = () => { try { process.kill(-wr.pid, 'SIGTERM'); } catch { /* */ } mock.close(); };
process.on('exit', stop);
process.on("uncaughtException", async e => { await sleep(1500); console.log("CRASH", String(e), e?.cause, "\n--- worker log ---\n", wlog.slice(-6000).split("\n").filter(l => !l.includes("200 OK")).join("\n")); stop(); process.exit(1); });
process.on("unhandledRejection", async e => { await sleep(1500); console.log("CRASH", String(e), e?.cause, "\n--- worker log ---\n", wlog.slice(-6000).split("\n").filter(l => !l.includes("200 OK")).join("\n")); stop(); process.exit(1); });
for (let i = 0; i < 90; i++) { try { const r = await fetch(`${B}/api/data.php`, { method: 'POST', body: '{"action":"ping"}' }); if (r.ok) break; } catch { /* */ } await sleep(1000); }

let ipN = 1;
const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.9.7.${ipN++ % 250}` }, body: JSON.stringify(body) }).then(r => r.json().catch(() => ({})));
const d1 = sql => JSON.parse(execSync(`npx wrangler d1 execute crmpro --local --persist-to ${persist} --json --command ${JSON.stringify(sql.replace(/\s+/g, ' '))}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0]?.results ?? [];
const PW = 'Sup3rSecret!23-office';
const reg = async (email, biz) => {
  await api('auth.php', { action: 'register', email, password: PW, name: 'Test Person', businessName: biz });
  const r = await api('auth.php', { action: 'login', email, password: PW });
  return { token: r.token, acct: r.user?.accountId, email };
};

await api('auth.php', { action: 'bootstrap', email: 'owner@office.test', password: PW, name: 'Install Owner' });
const O = { token: (await api('auth.php', { action: 'login', email: 'owner@office.test', password: PW })).token, acct: 'acct-owner-office' };
const T = await reg('trial@office.test', 'Trial Co');
const P = await reg('paid@office.test', 'Test Steel Co');
const X = await reg('other@office.test', 'Other Co');
ok('(an install owner, a trial customer, a paying customer and a stranger)', !!O.token && !!T.token && !!P.token && !!X.token);
const of = (who, action, extra = {}, acct = who.acct) => api('office.php', { token: who.token, accountId: acct, action, ...extra });

console.log('\nThe catalogue');
let r = await api('office.php', { action: 'catalogue' });
ok('the catalogue is the plan table: 7 roles, 3 offices, 3 caller plans', r.success && r.roles.length === 7 && r.offices.map(o => o.usdCents).join() === '900,1900,2900' && r.callers.length === 3, r);

console.log('\nThe trial: a free small office, one manager and two staff');
r = await of(T, 'state');
ok('a trial customer is told they are on the trial office', r.success && r.mode === 'trial' && r.isPayer && r.office.workspaceLimit === 3, r);
r = await of(T, 'interview', { role: 'designer', name: 'A', workspaceId: T.acct });
ok('a name too short is refused by its box', r.field === 'hire.name', r);
r = await of(T, 'interview', { role: 'nonsense', name: 'Ana' });
ok('a role that does not exist is refused by its box', r.field === 'hire.role', r);
r = await of(T, 'interview', { role: 'designer', name: 'Ana', hours: '9 to 5' });
ok('hours that are not hours are refused by their box', r.field === 'hire.hours', r);
const mgrI = await of(T, 'interview', { role: 'manager', name: 'Max', look: 7 });
ok('an interview gives a sample of the work, using one AI call', mgrI.success && /sample/.test(mgrI.sample) && d1(`SELECT status FROM crm_staff WHERE id = '${mgrI.staffId}'`)[0]?.status === 'interview', mgrI);
r = await of(T, 'hire', { staffId: mgrI.staffId, timeZone: 'Asia/Karachi' });
const tMax = r.staff?.find(s => s.id === mgrI.staffId);
ok('hired in the trial: at work at once, free, marked trial', r.success && tMax?.status === 'working' && tMax.trial && !r.bills.length, r);
ok('day one: a message from the new hire suggesting a first task', d1(`SELECT COUNT(*) AS n FROM crm_staff_messages WHERE staff_id = '${mgrI.staffId}'`)[0].n === 1);
const e1 = await of(T, 'interview', { role: 'email_marketer', name: 'Ana', managerId: mgrI.staffId, desk: 0 });
await of(T, 'hire', { staffId: e1.staffId });
const e2 = await of(T, 'interview', { role: 'social_manager', name: 'Sol', managerId: mgrI.staffId });
await of(T, 'hire', { staffId: e2.staffId });
r = await of(T, 'interview', { role: 'designer', name: 'Dee' });
ok('a third staff member in the trial is refused, by the role box', r.field === 'hire.role' && /1 manager and 2 staff/.test(r.error), r);
r = await of(T, 'interview', { role: 'manager', name: 'Mo' });
ok('…and a second manager too', r.field === 'hire.role', r);

console.log('\nNobody reaches somebody else\'s office');
r = await of(X, 'state', {}, T.acct);
ok('another customer cannot open this office', r.success === false && /not yours/i.test(r.error), r);
r = await of(X, 'talk', { staffId: e1.staffId, message: 'hi' });
ok('…cannot talk to its staff', r.success === false && !r.reply, r);
r = await of(X, 'fire', { staffId: e1.staffId });
ok('…cannot fire them', r.success === false && d1(`SELECT status FROM crm_staff WHERE id = '${e1.staffId}'`)[0].status === 'working', r);
r = await of(X, 'task', { staffId: e1.staffId, title: 'Do something for me' });
ok('…cannot give them tasks', r.success === false, r);
r = await of(T, 'payfast_get');
ok('only the install owner sees the operator\'s PayFast account', r.code === 'not_owner', r);

console.log('\nTasks, approval, the allowance, a manager\'s goal, talk');
const credits = () => d1(`SELECT COUNT(*) AS n FROM crm_usage WHERE meter = 'ai_requests' AND account_id = '${T.acct}'`)[0].n;
const c0 = credits();
r = await of(T, 'task', { staffId: e1.staffId, title: 'Write two follow-ups' });
ok('a task runs at once and waits for the owner\'s OK', r.success && r.task.status === 'waiting' && r.task.output.items.length === 2 && r.task.units === 2, r);
const mins = d1(`SELECT * FROM crm_staff_work WHERE staff_id = '${e1.staffId}' AND unit = 'work_min'`);
ok('…it took 6 minutes of the staff member\'s working hours', mins.length === 1 && mins[0].units === 6, mins);
ok('…and none of the workspace\'s AI credits (the salary pays for staff work)', credits() === c0, { before: c0, after: credits() });
const work = d1(`SELECT * FROM crm_staff_work WHERE staff_id = '${e1.staffId}' AND unit != 'work_min'`);
ok('…counted against the email marketer\'s allowance (2 AI emails) once', work.length === 1 && work[0].unit === 'emails' && work[0].units === 2, work);
ok('…and on the plan\'s AI-email meter', d1(`SELECT SUM(units) AS n FROM crm_usage WHERE meter = 'ai_emails' AND account_id = '${T.acct}'`)[0].n === 2);
const taskId = r.task.id;
r = await of(X, 'decide', { taskId, decision: 'approve' });
ok('a stranger cannot approve it', r.success === false, r);
r = await of(T, 'decide', { taskId, decision: 'approve' });
ok('the owner approves it (nothing is sent by the staff)', r.success && r.task.status === 'approved', r);
const camps = JSON.parse(d1(`SELECT v FROM crm_data WHERE account_id = '${T.acct}' AND k = 'crm_campaigns'`)[0]?.v ?? '[]');
ok('…and the emails are saved as draft email campaigns, stamped with who wrote them', r.task.placed?.route === '/marketing' && camps.length === 2
  && camps.every(c => c.status === 'draft' && c.type === 'email' && c.sent === 0 && c.source?.origin === 'ai-staff' && c.source.refId === taskId && /<p>/.test(c.emailBody)), { placed: r.task.placed, camps });
r = await of(T, 'decide', { taskId, decision: 'reject' });
ok('…once', r.code === 'already', r);
d1(`INSERT INTO crm_staff_work (staff_id, ref, unit, units, period, created_at) VALUES ('${e1.staffId}', 'fill', 'emails', 998, 'm:${new Date().toISOString().slice(0, 7)}', '2026-12-16T00:00:00Z')`);
r = await of(T, 'task', { staffId: e1.staffId, title: 'Write more follow-ups' });
ok('with the month\'s allowance used up, the task fails and says why', r.success && r.task.status === 'failed' && /allowance of 1000 AI emails is used up/.test(r.task.error), r);
d1(`DELETE FROM crm_staff_work WHERE ref = 'fill'`);
r = await of(T, 'task', { staffId: e2.staffId, title: 'Write three posts for the week' });
r = await of(T, 'decide', { taskId: r.task.id, decision: 'approve' });
const posts = JSON.parse(d1(`SELECT v FROM crm_data WHERE account_id = '${T.acct}' AND k = 'crm_social_posts'`)[0]?.v ?? '[]');
ok('an approved social post is saved as a draft design in the Graphics Designer', r.task.placed?.route === '/social-creator' && posts.length === 2 && posts.every(p => p.status === 'draft' && p.source?.origin === 'ai-staff' && p.tags.includes('ai-staff')), { placed: r.task.placed, n: posts.length });

console.log('\nWorking hours (trial)');
const month = `m:${new Date().toISOString().slice(0, 7)}`;
d1(`INSERT INTO crm_staff_work (staff_id, ref, unit, units, period, created_at) VALUES ('${e1.staffId}', 'fillh', 'work_min', ${40 * 60}, '${month}', '2026-12-16T00:00:00Z')`);
const before = aiCalls;
r = await of(T, 'task', { staffId: e1.staffId, title: 'One more follow-up' });
ok('out of working hours: the task waits for hours, says why, and no AI call is made', r.success && r.task.status === 'overtime' && /working hours/.test(r.task.error) && aiCalls === before, r.task);
ok('…the owner is asked, once', d1(`SELECT COUNT(*) AS n FROM crm_notices WHERE to_email = 'trial@office.test' AND title LIKE 'Ana has used%' AND title LIKE '%working hours'`)[0].n === 1);
await of(T, 'task', { staffId: e1.staffId, title: 'And another' });
ok('…not again for the next task', d1(`SELECT COUNT(*) AS n FROM crm_notices WHERE to_email = 'trial@office.test' AND title LIKE 'Ana has used%' AND title LIKE '%working hours'`)[0].n === 1);
r = await of(T, 'talk', { staffId: e1.staffId, message: 'Hello?' });
ok('…talking waits too, and says so', r.success === false && r.code === 'overtime', r);
r = await of(T, 'overtime', { staffId: e1.staffId, pack: 'ot_10' });
ok('overtime is for paid plans: the trial is told its hours start again on the 1st', r.code === 'not_paid_plan', r);
r = await of(T, 'state');
const ana = r.staff.find(s => s.id === e1.staffId);
ok('the state shows the hours: included, used', ana.workHours.included === 40 && ana.workHours.usedMin >= 40 * 60 && !ana.workHours.unlimited, ana.workHours);
d1(`DELETE FROM crm_staff_work WHERE ref = 'fillh'`);
r = await of(T, 'goal', { staffId: mgrI.staffId, goal: 'More enquiries this week' });
ok('the manager turns a goal into a task for each of their staff', r.success && r.tasks.length === 2, r);
ok('…queued, from the manager, for the cron', d1(`SELECT COUNT(*) AS n FROM crm_staff_tasks WHERE by_whom = 'manager' AND status = 'queued' AND subscriber = 'trial@office.test'`)[0].n === 2);
r = await of(T, 'talk', { staffId: e1.staffId, message: 'What are you doing?' });
ok('talking gets an answer in the role, kept with the staff member', r.success && /follow-ups/.test(r.reply) && d1(`SELECT COUNT(*) AS n FROM crm_staff_messages WHERE staff_id = '${e1.staffId}'`)[0].n >= 2, r);

console.log('\nA paid plan: one monthly bill');
d1(`INSERT INTO crm_plans (owner_email, plan_id, resell_limit, source, updated_at) VALUES ('paid@office.test', 'growth', 10, 'manual', '2026-12-16T00:00:00Z')`);
r = await of(P, 'state');
ok('a paying customer has no office bill until they choose something', r.success && r.mode === 'paid' && !r.bills.length && r.office.workspaceLimit === 1, r);
r = await of(P, 'set_office', { plan: 'castle' });
ok('an office that is not on the list is refused by its box', r.field === 'office.plan', r);
r = await of(P, 'set_billing', { currency: 'EUR' });
ok('a currency other than USD or PKR is refused by its box', r.field === 'office.currency', r);
r = await of(P, 'set_office', { plan: 'small', amount: 1 });
let bill = r.bills?.[0];
ok('a small office makes a first bill: one line, prorated, the amount the server computed (the request\'s amount ignored)', r.success && bill?.kind === 'first' && bill.lines.length === 1 && bill.lines[0].kind === 'office' && bill.amount > 0 && bill.amount <= 900 * 31 / 30 + 1, bill);
const share = (Date.parse(bill.periodEnd) - Date.now()) / (30 * 86_400_000);
ok('…prorated to the 1st', Math.abs(bill.amount - Math.round(900 * share)) <= 1 && bill.periodEnd.endsWith('-01T00:00:00.000Z'), { amount: bill.amount, share });
const pe = await of(P, 'interview', { role: 'email_marketer', name: 'Ema' });
r = await of(P, 'hire', { staffId: pe.staffId });
const hired = r.staff?.find(s => s.id === pe.staffId);
bill = r.bills?.[0];
ok('a hire on a paid plan waits for the bill, which now carries their salary', r.success && hired?.status === 'unpaid' && bill.lines.length === 2 && bill.lines.some(l => l.kind === 'staff' && l.ref === pe.staffId), r.bills);
ok('…the earlier bill was voided and replaced, never edited', d1(`SELECT COUNT(*) AS n FROM crm_office_bills WHERE subscriber = 'paid@office.test' AND status = 'void'`)[0].n === 1);
const wsX = (await of(X, 'state')).success;
r = await of(P, 'interview', { role: 'designer', name: 'Dee', workspaceId: X.acct });
ok('staff can only work for the customer\'s own workspaces', r.field === 'hire.workspace' && wsX, r);
r = await of(P, 'pay', { billId: bill.id });
ok('paying by card with no processor connected says so, and charges nothing', r.code === 'card_off', r);
r = await of(X, 'pay', { billId: bill.id }, P.acct);
ok('a stranger cannot pay (or see) the bill', r.success === false, r);

console.log('\nPayFast for office bills, on the operator\'s own account');
r = await of(O, 'payfast_save', { merchantId: 'abc', merchantName: 'PC', securedKey: 'k' });
ok('the owner\'s PayFast details are checked by their boxes', r.field === 'pf.merchantId', r);
const KEY = 'office-secured-key-1';
r = await of(O, 'payfast_save', { merchantId: '102', merchantName: 'Protected Central', securedKey: KEY, mode: 'sandbox' });
ok('the owner saves the operator\'s PayFast account', r.success && !r.verified, r);
r = await of(O, 'payfast_get');
ok('…and the Secured Key never comes back', r.success && r.config.hasKey && !JSON.stringify(r).includes(KEY), r);
r = await of(P, 'set_billing', { currency: 'PKR' });
bill = r.bills?.[0];
ok('in rupees, the same bill is recomputed in whole rupees from the rupee prices', bill?.currency === 'PKR' && Math.abs(bill.amount - (Math.round(1999 * share) + Math.round(999 * share))) <= 2, bill);
ok('…and is not payable until the owner\'s PayFast account is checked', r.payWith.payfast === false && (await of(P, 'pay', { billId: bill.id })).code === 'payfast_off');
d1(`UPDATE crm_install_providers SET status = 'ok' WHERE kind = 'payfast_platform'`);
r = await of(P, 'pay', { billId: bill.id });
const basket = d1(`SELECT * FROM crm_office_baskets WHERE bill_id = '${bill.id}' ORDER BY created_at DESC`)[0];
ok('pressing Pay makes a basket for exactly the bill, and either the PayFast form or an honest "nothing was charged"',
  basket?.amount === bill.amount && ((r.success && r.payfast.fields.BASKET_ID === basket.id && r.payfast.fields.TXNAMT === String(bill.amount)) || (r.code === 'payfast_failed' && /Nothing was charged/.test(r.error))), { r, basket });
const sign = (b, code, key = KEY, mid = '102') => crypto.createHash('sha256').update(`${b}|${key}|${mid}|${code}`).digest('hex');
const hook = params => fetch(`${B}/api/office-payfast-webhook.php`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString(), redirect: 'manual' }).then(x => x.json());
const billNow = () => d1(`SELECT status, paid_via FROM crm_office_bills WHERE id = '${bill.id}'`)[0];
r = await hook({ basket_id: basket.id, err_code: '000', transaction_id: 'T1', validation_hash: sign(basket.id, '000', 'wrong') });
ok('a callback signed with another key counts nothing', r.outcome === 'unsigned' && billNow().status === 'open', r);
r = await hook({ basket_id: basket.id, err_code: '000', transaction_id: 'T1', transaction_amount: String(basket.amount - 100), validation_hash: sign(basket.id, '000') });
ok('PayFast naming a different amount: held for a person, the bill unpaid', r.outcome === 'held' && billNow().status === 'open', r);
d1(`UPDATE crm_office_baskets SET status = 'pending' WHERE id = '${basket.id}'`);
r = await hook({ basket_id: basket.id, err_code: '000', transaction_id: 'T2', validation_hash: sign(basket.id, '000') });
ok('a signed success pays the bill', r.outcome === 'paid' && billNow().status === 'paid' && billNow().paid_via === 'payfast', r);
r = await hook({ basket_id: basket.id, err_code: '000', transaction_id: 'T2', validation_hash: sign(basket.id, '000') });
ok('…once, however often it is delivered', r.outcome === 'already', r);
const ret = await fetch(`${B}/api/office-payfast-webhook.php?return=ok&b=${basket.id}`, { redirect: 'manual' });
ok('the buyer\'s return goes back to the office, saying paid', ret.status === 303 && ret.headers.get('location') === `${B}/office?payment=paid`, ret.headers.get('location'));
r = await of(P, 'state');
const ema = r.staff.find(s => s.id === pe.staffId);
ok('paid: the office is in force, the period set, and the hire is at work', r.office.officePlan === 'small' && r.office.periodEnd && ema.status === 'working' && ema.paidThrough === r.office.periodEnd && !r.bills.some(b => b.kind === 'first'), r.office);

console.log('\nOvertime on a paid plan');
d1(`INSERT INTO crm_staff_work (staff_id, ref, unit, units, period, created_at) VALUES ('${pe.staffId}', 'fillp', 'work_min', ${40 * 60}, '${month}', '2026-12-16T00:00:00Z')`);
r = await of(P, 'task', { staffId: pe.staffId, title: 'Write a follow-up' });
const heldTask = r.task;
ok('out of hours on a paid plan: the work waits, and the owner is offered overtime', heldTask?.status === 'overtime' && /Add overtime/.test(heldTask.error)
  && /Would you like to add overtime/.test(d1(`SELECT body FROM crm_notices WHERE to_email = 'paid@office.test' AND title LIKE 'Ema has used%'`)[0]?.body ?? ''), heldTask);
r = await of(P, 'overtime', { staffId: pe.staffId, pack: 'ot_99' });
ok('a pack that is not on the list is refused by its box', r.field === 'overtime.pack', r);
r = await of(X, 'overtime', { staffId: pe.staffId, pack: 'ot_10' }, P.acct);
ok('a stranger cannot buy overtime for someone else\'s staff', r.success === false, r);
r = await of(P, 'overtime', { staffId: pe.staffId, pack: 'ot_10', amount: 1 });
const ot1 = r.bills?.find(b => b.id === r.billId);
ok('yes to overtime: a one-off bill for the pack, in the office\'s currency, the price from the plan table', ot1?.kind === 'overtime' && ot1.currency === 'PKR' && ot1.amount === 499 && ot1.lines[0].hours === 10, ot1);
r = await of(P, 'overtime', { staffId: pe.staffId, pack: 'ot_25' });
const ot = r.bills?.find(b => b.id === r.billId);
ok('choosing another pack replaces the bill', ot?.amount === 999 && d1(`SELECT status FROM crm_office_bills WHERE id = '${ot1.id}'`)[0].status === 'void', ot);
r = await of(P, 'state');
ok('…and the monthly bills leave it alone', r.bills.some(b => b.id === ot.id && b.status === 'open'), r.bills.map(b => [b.kind, b.status]));
await of(P, 'pay', { billId: ot.id });
const b4 = d1(`SELECT id FROM crm_office_baskets WHERE bill_id = '${ot.id}' ORDER BY created_at DESC`)[0]?.id;
r = await hook({ basket_id: b4, err_code: '000', transaction_id: 'T4', validation_hash: sign(b4, '000') });
await hook({ basket_id: b4, err_code: '000', transaction_id: 'T4', validation_hash: sign(b4, '000') });
r = await of(P, 'state');
ok('paid: 25 hours added once, and the waiting work back in the queue',
  r.staff.find(s => s.id === pe.staffId).workHours.extra === 25 && d1(`SELECT COUNT(*) AS n FROM crm_staff_overtime WHERE staff_id = '${pe.staffId}'`)[0].n === 1
  && d1(`SELECT status FROM crm_staff_tasks WHERE id = '${heldTask.id}'`)[0].status === 'queued', r.staff.find(s => s.id === pe.staffId).workHours);
r = await of(P, 'task', { staffId: pe.staffId, title: 'Write another follow-up' });
ok('…and they work again', r.task?.status === 'waiting', r.task);
d1(`DELETE FROM crm_staff_work WHERE ref = 'fillp'`);

const voice = async () => (await api('allowances.php', { token: P.token, accountId: P.acct, action: 'status' })).allowances?.meters.find(m => m.id === 'voice_minutes')?.limit;
const v0 = await voice();
await of(P, 'set_caller', { plan: 'caller_100' });
const callerBill = (await of(P, 'state')).bills.find(b => b.kind === 'change');
const b3 = callerBill && (await of(P, 'pay', { billId: callerBill.id }), d1(`SELECT id FROM crm_office_baskets WHERE bill_id = '${callerBill.id}'`)[0]?.id);
if (b3) await hook({ basket_id: b3, err_code: '000', transaction_id: 'T9', validation_hash: sign(b3, '000') });
ok('a paid caller plan adds its 100 minutes to the AI phone call allowance', typeof v0 === 'number' && (await voice()) === v0 + 100, { v0, after: await voice(), callerBill });

console.log('\nChanges inside a paid period');
r = await of(P, 'set_office', { plan: 'team' });
bill = r.bills.find(b => b.kind === 'change');
ok('a bigger office mid-period is billed the difference for the days left', bill && bill.lines.length === 1 && bill.lines[0].label === 'Small office → Team floor' && bill.amount <= 4999 - 1999, r.bills);
r = await of(P, 'set_office', { plan: '' });
ok('a smaller office waits for the period end and is not charged', r.office.nextOffice === '' && r.office.officePlan === 'small' && !r.bills.some(b => b.kind === 'change'), r.office);
r = await of(P, 'fire', { staffId: pe.staffId });
const left = r.staff.find(s => s.id === pe.staffId);
ok('firing a paid hire: they work until the period end, no refund', left.status === 'leaving' && left.leavesAt === r.office.periodEnd, left);
r = await of(P, 'keep', { staffId: pe.staffId });
ok('…and can be kept before then', r.staff.find(s => s.id === pe.staffId).status === 'working');
r = await of(X, 'fire', { staffId: pe.staffId }, P.acct);
ok('only the payer fires', r.success === false);

console.log('\nAn unpaid period end');
const past = new Date(Date.now() - 4 * 86_400_000).toISOString(), start = new Date(Date.now() - 35 * 86_400_000).toISOString();
d1(`UPDATE crm_office SET period_start = '${start}', period_end = '${past}' WHERE subscriber = 'paid@office.test'`);
d1(`UPDATE crm_staff SET paid_through = '${past}' WHERE id = '${pe.staffId}'`);
r = await of(P, 'state');
const renewal = r.bills.find(b => b.kind === 'renewal');
ok('three days after an unpaid end, staff go on leave — nothing deleted', r.staff.find(s => s.id === pe.staffId).status === 'on_leave' && d1(`SELECT COUNT(*) AS n FROM crm_staff WHERE subscriber = 'paid@office.test'`)[0].n >= 1, r.staff);
ok('…and the renewal bill is open for the next period, with the smaller office', renewal && renewal.periodStart === past && !renewal.lines.some(l => l.kind === 'office') && renewal.lines.some(l => l.ref === pe.staffId), r.bills);
ok('the owner is told, in the app', d1(`SELECT COUNT(*) AS n FROM crm_notices WHERE to_email = 'paid@office.test' AND title = 'Your AI staff are on leave'`)[0].n === 1);
await of(P, 'pay', { billId: renewal.id });
const b2 = d1(`SELECT id, amount FROM crm_office_baskets WHERE bill_id = '${renewal.id}' ORDER BY created_at DESC`)[0]?.id;
r = await hook({ basket_id: b2, err_code: '000', transaction_id: 'T3', validation_hash: sign(b2, '000') });
const back = await of(P, 'state');
ok('paying the renewal late brings them back and starts the next period', r.outcome === 'paid' && back.staff.find(s => s.id === pe.staffId).status === 'working' && back.office.periodStart === past && back.office.officePlan === '', { r, office: back.office });

console.log('\nThe renewal invoice by WhatsApp');
r = await of(P, 'set_billing', { whatsapp: 'call me' });
ok('a WhatsApp number that is not a number is refused by its box', r.field === 'office.whatsapp', r);
r = await of(P, 'set_billing', { whatsapp: '+92 300 1234567' });
ok('the customer gives their own number for bill reminders', r.success && r.office.whatsapp === '+923001234567', r.office);
r = await of(T, 'wa_get');
ok('only the install owner chooses the number reminders come from', r.code === 'not_owner', r);
r = await of(O, 'wa_save', { waAccountId: P.acct, template: 'x', language: 'en' });
ok('…and only from their own workspaces with a checked connection', r.field === 'owa.number', r);
d1(`INSERT INTO crm_workspaces (account_id, owner_email, created_at) VALUES ('acct-owa', 'owner@office.test', '2026-12-16T00:00:00Z')`);
d1(`INSERT INTO crm_whatsapp_config (account_id, phone_number_id, display_number, verify_token, verified_at, updated_at) VALUES ('acct-owa', '1555', '+1 555 0100', 'pcwa_test', '2026-12-16T00:00:00Z', '2026-12-16T00:00:00Z')`);
d1(`INSERT INTO crm_whatsapp_templates (account_id, name, language, category, status, body, params, synced_at) VALUES
  ('acct-owa', 'office_bill', 'en', 'UTILITY', 'APPROVED', 'Your bill of {{1}} is due {{2}}: {{3}}', 3, '2026-12-16T00:00:00Z'),
  ('acct-owa', 'promo', 'en', 'MARKETING', 'APPROVED', 'Sale!', 0, '2026-12-16T00:00:00Z')`);
r = await of(O, 'wa_get');
ok('the owner sees their checked number and its approved templates', r.success && r.numbers.length === 1 && r.templates.length === 2, r);
r = await of(O, 'wa_save', { waAccountId: 'acct-owa', template: 'promo', language: 'en' });
ok('a marketing template is refused for bill reminders', r.field === 'owa.template' && /utility/.test(r.error), r);
r = await of(O, 'wa_save', { waAccountId: 'acct-owa', template: 'office_bill', language: 'en' });
ok('a utility template is saved', r.success && r.config?.template === 'office_bill', r);

console.log('\nThe cron');
const soon = new Date(Date.now() + 2 * 86_400_000).toISOString();
d1(`UPDATE crm_office SET period_end = '${soon}' WHERE subscriber = 'paid@office.test'`);
d1(`INSERT INTO crm_staff_tasks (id, staff_id, subscriber, account_id, title, status, created_at) VALUES ('tk_held_test', '${e1.staffId}', 'trial@office.test', '${T.acct}', 'Held for hours', 'overtime', '2026-12-16T00:00:00Z')`);
for (let i = 0; i < 3; i++) { if ((await fetch(`${B}/cdn-cgi/handler/scheduled?cron=${encodeURIComponent('*/5 * * * *')}`).catch(() => null))?.ok) break; await sleep(1000); }
await sleep(2500);
const rb = d1(`SELECT reminded_at, wa_status FROM crm_office_bills WHERE subscriber = 'paid@office.test' AND kind = 'renewal' AND status = 'open'`)[0];
ok('the renewal invoice goes out 3 days before the end, and what happened to its WhatsApp is recorded', !!rb?.reminded_at && (rb.wa_status === 'sent' || /^not sent: /.test(rb.wa_status)), rb);
ok('work held for hours goes back to work once the staff member has hours again', d1(`SELECT status FROM crm_staff_tasks WHERE id = 'tk_held_test'`)[0]?.status !== 'overtime', d1(`SELECT status, error FROM crm_staff_tasks WHERE id = 'tk_held_test'`));

console.log('\nThe install owner');
r = await of(O, 'state', {}, O.acct);
ok('the install owner\'s own office is free and unlimited, with no bill', r.success && r.mode === 'owner' && r.office.workspaceLimit === -1 && !r.bills.length, r);
const oi = await of(O, 'interview', { role: 'receptionist', name: 'Rae' }, O.acct);
r = await of(O, 'hire', { staffId: oi.staffId }, O.acct);
ok('…and their staff have unlimited working hours', r.success && r.staff.find(s => s.id === oi.staffId)?.workHours.unlimited === true, r.staff?.find(s => s.id === oi.staffId));

console.log(`\n${pass} passed, ${fail} failed (${aiCalls} AI calls)`);
if (fail) console.log(wlog.slice(-2500));
stop();
process.exit(fail ? 1 : 0);
