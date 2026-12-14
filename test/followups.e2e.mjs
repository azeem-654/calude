/**
 * Quote follow-ups and the client's deal, end to end against a real Worker
 * and a fresh D1 (worker/src/routes/quoteFollowups.ts).
 *
 *   npm run test:followups     (self-contained: wrangler :8874, fresh D1)
 *
 * What it proves — the spec's "reminders on days 1, 3, 7, 14 and 30 after a
 * quote is sent, stopping when the client accepts, replies or sends STOP, and
 * moving the deal's pipeline stage on acceptance":
 *   - sending moves the client's deal to Quote sent (Steel construction ids);
 *   - nothing goes before day 1; day 1 goes once, claimed on the row;
 *   - a run missed for days sends only the latest reminder due;
 *   - a WhatsApp reply, STOP, a question on the quote page, acceptance,
 *     "declined" and the owner's Stop button each end the reminders, saying why;
 *   - acceptance moves the deal to Won, marks it won at the quote's total;
 *   - with nothing connected, each reminder says it was not sent, and why;
 *   - another workspace cannot stop someone else's reminders.
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 8874, B = `http://localhost:${PORT}`;
const persist = path.resolve('.wrangler-followups');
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
const wr = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--inspector-port', '9374', '--persist-to', persist, '--var', `APP_ORIGIN:${B}`], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
const stop = () => { try { process.kill(-wr.pid, 'SIGTERM'); } catch { /* */ } };
process.on('exit', stop);
process.on('uncaughtException', e => { console.log('CRASH', String(e), '\n--- worker log ---\n', wlog.slice(-3000)); stop(); process.exit(1); });
process.on('unhandledRejection', e => { console.log('CRASH', String(e), '\n--- worker log ---\n', wlog.slice(-3000)); stop(); process.exit(1); });
for (let i = 0; i < 90; i++) { try { const r = await fetch(`${B}/api/data.php`, { method: 'POST', body: '{"action":"ping"}' }); if (r.ok) break; } catch { /* */ } await sleep(1000); }
let ipN = 1;
const ip = () => `10.9.4.${ipN++ % 250}`;
const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip() }, body: JSON.stringify(body) }).then(r => r.json().catch(() => ({})));
const d1 = sql => JSON.parse(execSync(`npx wrangler d1 execute crmpro --local --persist-to ${persist} --json --command ${JSON.stringify(sql.replace(/\s+/g, ' '))}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0]?.results ?? [];
const cron = async () => { await fetch(`${B}/cdn-cgi/local/scheduled?cron=${encodeURIComponent('*/5 * * * *')}`); await sleep(2500); };
const ago = days => new Date(Date.now() - days * 86_400_000 - 60_000).toISOString();

const reg = async (email, biz) => {
  await api('auth.php', { action: 'register', email, password: 'Sup3rSecret!23-fx', name: 'Test Person', businessName: biz });
  const r = await api('auth.php', { action: 'login', email, password: 'Sup3rSecret!23-fx' });
  return { token: r.token, acct: r.user?.accountId, email };
};
const A = await reg('owner@fx.test', 'Al Test Steel');
const Bz = await reg('other@fx.test', 'Other Co');
const E = await reg('eng@fx.test', 'Engineer');
d1(`UPDATE crm_users SET role = 'client', account_id = '${A.acct}' WHERE email = 'eng@fx.test'`);
E.acct = A.acct;
ok('logins', !!A.token && !!Bz.token && !!E.token);

const dj = (who, action, extra = {}) => api('design-jobs.php', { token: who.token, accountId: who.acct, action, ...extra });
const qt = (who, action, extra = {}, acct = who.acct) => api('quotes.php', { token: who.token, accountId: acct, action, ...extra });
await dj(A, 'settings_save', { settings: {
  company: { name: 'Al Test Steel (Pvt) Ltd', address: 'Lahore', ntn: '1234567-8', strn: '32-77-8761' },
  engineer: { name: 'A. Khan', pec: 'CIVIL/12345', email: 'eng@fx.test' },
  tax: { supplyPct: 18, servicePct: 16, serviceProvince: 'Punjab' },
  quote: { milestones: [{ label: 'Advance', pct: 50 }, { label: 'Handover', pct: 50 }] },
} });
await api('estimates.php', { action: 'rates_save', token: A.token, accountId: A.acct, library: {
  allowances: { 'kgm2.peb': { v: 30 }, purlinSpacingFt: { v: 5 }, girtSpacingFt: { v: 5 }, purlinKgPerM: { v: 4 }, tonnesPerTrip: { v: 20 } },
  rates: { steelPerKg: { v: 300 }, fabricationPerKg: { v: 60 }, paintPerKg: { v: 20 }, erectionPerKg: { v: 40 }, consumablesPct: { v: 5 }, roofSheetPerSqft: { v: 250 }, wallSheetPerSqft: { v: 220 } },
  transport: [{ city: 'Lahore', perTrip: 25000 }] } });

/* The Steel construction pipeline as the snapshot installs it, with one deal per client on New. */
const STAGES = ['new', 'contacted', 'qualified', 'survey', 'design', 'quoted', 'negotiation', 'won', 'production', 'handed'];
const NAMES = { new: 'New', quoted: 'Quote sent', won: 'Won', production: 'In production' };
const deal = (id, phone) => ({ id, title: `Deal ${id}`, contactId: `c-${id}`, contactName: id, contactPhone: phone, value: 0, stage: 'New', createdAt: '2026-11-01T00:00:00.000Z', status: 'active' });
const PHONES = { q1: '+92 300 1111111', q2: '+92 300 2222222', q3: '+92 300 3333333', q4: '+92 300 4444444', q5: '+92 300 5555555', q6: '+92 300 6666666' };
const pipes = [{ id: 'snap-construction-pipeline', name: 'Construction enquiries', stages: STAGES.map(s => ({ id: `snap-construction-${s}`, name: NAMES[s] ?? s, deals: s === 'new' ? Object.entries(PHONES).map(([k, p]) => deal(k, p)) : [] })) }];
d1(`INSERT INTO crm_data (account_id, k, v, updated_at) VALUES ('${A.acct}', 'crm_pipelines', '${JSON.stringify(pipes).replace(/'/g, "''")}', '2026-01-01T00:00:00Z')`);
const dealStage = key => {
  const p = JSON.parse(d1(`SELECT v FROM crm_data WHERE account_id = '${A.acct}' AND k = 'crm_pipelines'`)[0].v)[0];
  for (const s of p.stages) for (const d of s.deals) if (d.id === key) return { stage: s.name, ...d };
  return null;
};

/** A sent quote for one client (no channel connected: held → approved → link shared by hand). */
async function sentQuote(key, email = '') {
  const est = await api('estimates.php', { action: 'save', token: A.token, accountId: A.acct, preset: 'peb', title: `Shed ${key}`, client: key, inputs: { span: 40, length: 60, bay: 20, eave: 18, slope: 10, walls: true, city: 'Lahore' } });
  const job = await dj(A, 'create', { estimateId: est.id, clientName: `Client ${key}`, clientPhone: PHONES[key], clientEmail: email });
  await fetch(`${B}/api/design-jobs.php?action=upload&accountId=${A.acct}&job=${job.id}&version=current&name=GA.pdf`, { method: 'POST', headers: { Authorization: `Bearer ${E.token}` }, body: Buffer.from('%PDF-1.4\n%%EOF\n') });
  await dj(E, 'approve', { id: job.id, finalSteelKg: 8000 });
  const q = await qt(A, 'save', { jobId: job.id, marginPct: 20 });
  await qt(A, 'send', { id: q.id });
  await qt(A, 'approve', { id: q.id });
  const r = await qt(A, 'mark_sent', { id: q.id });
  return { id: q.id, ok: r.success, row: () => d1(`SELECT * FROM crm_quotes WHERE id = '${q.id}'`)[0] };
}
const events = (id, kind) => d1(`SELECT detail FROM crm_quote_events WHERE quote_id = '${id}' AND kind = '${kind}' ORDER BY at`).map(e => e.detail);

console.log('\nSending moves the deal');
const q1 = await sentQuote('q1', 'one@client.test');
ok('a quote is sent', q1.ok && q1.row().status === 'sent');
ok('the client\'s deal moved New → Quote sent', dealStage('q1')?.stage === 'Quote sent', dealStage('q1'));
ok('…and the quote says so', /Deal moved from New to Quote sent/.test(events(q1.id, 'deal')[0] ?? ''), events(q1.id, 'deal'));
let g = await qt(A, 'get', { id: q1.id });
ok('the quote shows the plan: 0 of 5, the next on day 1', g.followUp?.sent === 0 && g.followUp.of === 5 && Date.parse(g.followUp.next) - Date.parse(q1.row().sent_at) === 86_400_000, g.followUp);

console.log('\nThe schedule');
await cron();
ok('nothing goes before day 1', q1.row().followups === 0);
d1(`UPDATE crm_quotes SET sent_at = '${ago(1)}' WHERE id = '${q1.id}'`);
await cron();
ok('day 1: reminder 1 of 5 is recorded', q1.row().followups === 1 && /^Reminder 1 of 5 \(day 1\)/.test(events(q1.id, 'followup')[0] ?? ''), events(q1.id, 'followup'));
ok('…with nothing connected, it says what was not sent and why', /Email: not sent: no mailbox/.test(events(q1.id, 'followup')[0]) && /WhatsApp: not sent: WhatsApp is not connected/.test(events(q1.id, 'followup')[0]), events(q1.id, 'followup')[0]);
await cron();
ok('…and not twice', q1.row().followups === 1 && events(q1.id, 'followup').length === 1);
d1(`UPDATE crm_quotes SET sent_at = '${ago(8)}' WHERE id = '${q1.id}'`);
await cron();
ok('a run missed for a week sends only the latest due (day 7), not three', q1.row().followups === 3 && events(q1.id, 'followup').length === 2 && /Reminder 3 of 5/.test(events(q1.id, 'followup')[1]), events(q1.id, 'followup'));
d1(`UPDATE crm_quotes SET sent_at = '${ago(31)}' WHERE id = '${q1.id}'`);
await cron();
ok('after the last one the reminders end, and say so', q1.row().followups === 5 && /all 5 reminders were sent/.test(q1.row().followup_stop), q1.row().followup_stop);

console.log('\nWhat stops them');
const q2 = await sentQuote('q2');
d1(`INSERT INTO crm_whatsapp_messages (id, account_id, phone, direction, kind, body, status, at) VALUES ('wamid.q2', '${A.acct}', '923002222222', 'in', 'text', 'Thanks, thinking', 'received', '${new Date().toISOString()}')`);
d1(`UPDATE crm_quotes SET sent_at = '${ago(1)}' WHERE id = '${q2.id}'`);
const q3 = await sentQuote('q3');
d1(`INSERT INTO crm_whatsapp_consent (account_id, phone, status, source, at) VALUES ('${A.acct}', '923003333333', 'out', 'They wrote STOP on WhatsApp', '${new Date().toISOString()}')`);
d1(`UPDATE crm_quotes SET sent_at = '${ago(1)}' WHERE id = '${q3.id}'`);
const q0 = await sentQuote('q6');
d1(`INSERT INTO crm_whatsapp_messages (id, account_id, phone, direction, kind, body, status, at) VALUES ('wamid.q6', '${A.acct}', '923006666666', 'in', 'text', 'Hello', 'received', '${ago(5)}')`);
d1(`UPDATE crm_quotes SET sent_at = '${ago(1)}' WHERE id = '${q0.id}'`);
await cron();
ok('a WhatsApp reply after the quote stops them, before any reminder', q2.row().followups === 0 && q2.row().followup_stop === 'they replied on WhatsApp', q2.row());
ok('STOP stops them', q3.row().followups === 0 && /STOP/.test(q3.row().followup_stop), q3.row().followup_stop);
ok('a message from before the quote is not an answer to it', q0.row().followups === 1 && !q0.row().followup_stop, q0.row());

const q4 = await sentQuote('q4');
const pub = (t, body) => fetch(`${B}/api/quote-view.php`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.4' }, body: JSON.stringify({ t, ...body }) }).then(x => x.json());
let r = await pub(q4.row().link_token, { action: 'question', text: 'Is galvanising included?' });
ok('a question on the quote page stops them at once', r.success && /asked a question/.test(q4.row().followup_stop), q4.row().followup_stop);

const q5 = await sentQuote('q5');
r = await qt(Bz, 'followup_stop', { id: q5.id }, A.acct);
ok('another workspace cannot stop them', !r.success && !q5.row().followup_stop, r);
r = await qt(A, 'followup_stop', { id: q5.id, reason: 'They replied by email' });
ok('the owner\'s Stop button ends them, with the reason and who', r.success && /They replied by email \(stopped by owner@fx.test\)/.test(q5.row().followup_stop), q5.row().followup_stop);
r = await qt(A, 'followup_stop', { id: q5.id });
ok('…once', !r.success, r);
g = await qt(A, 'get', { id: q5.id });
ok('the quote shows they stopped, and no next reminder', !!g.followUp.stopped && g.followUp.next === '', g.followUp);

console.log('\nAcceptance moves the deal to Won');
r = await pub(q0.row().link_token, { action: 'accept', name: 'Client q6', agree: true });
const won = dealStage('q6');
ok('the client accepts; reminders stop', r.success && q0.row().followup_stop === 'the client accepted', q0.row().followup_stop);
ok('the deal is on Won, marked won at the quote\'s total', won?.stage === 'Won' && won.status === 'won' && won.value === q0.row().total, won);
ok('…and the quote says so', events(q0.id, 'deal').some(e => /to Won and marked won/.test(e)), events(q0.id, 'deal'));

console.log('\nSettings');
r = await dj(A, 'settings_save', { settings: { ...(await dj(A, 'settings_get')).settings, followUp: { on: false, days: '2, 9' } } });
ok('days typed as text are kept as numbers; switching off is kept', r.success && r.settings.followUp.on === false && r.settings.followUp.days.join() === '2,9', r.settings?.followUp);
const q7 = await (async () => { PHONES.q7 = '+92 300 7777777'; return sentQuote('q7'); })();
d1(`UPDATE crm_quotes SET sent_at = '${ago(3)}' WHERE id = '${q7.id}'`);
await cron();
ok('switched off: nothing is sent', q7.row().followups === 0);
ok('…and the deal not found for this client says so rather than moving another', /no open deal/.test(events(q7.id, 'deal')[0] ?? ''), events(q7.id, 'deal'));

console.log(`\n${pass} passed, ${fail} failed`);
stop();
fs.rmSync(persist, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
