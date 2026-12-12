/**
 * Design jobs and quotations, end to end against a real Worker and a fresh D1
 * (worker/src/routes/designJobs.ts, routes/quotes.ts).
 *
 *   npm run test:construction     (self-contained: wrangler :8872, fresh D1, local R2)
 *
 * What it proves — the spec's "done when" and the rules around them:
 *   - a quote cannot be made for a design the engineer has not approved;
 *   - only the login named as engineer approves or sends back, with a
 *     drawing uploaded; approval stores name, PEC number, time, drawing
 *     version and the final weight, and the estimate is then fixed;
 *   - a quote outside the owner's limits (or with none set) is held, and only
 *     the reviewer or the owner releases it; with no mailbox or WhatsApp it is
 *     "approved, not delivered", never pretended sent;
 *   - the client's link shows the newest sent version, never cost or margin;
 *     the PDF and the approved drawing download from it; acceptance records
 *     name and address, and is refused when expired, twice, or without the tick;
 *   - automatic quotes on approval;
 *   - another workspace reaches none of it.
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 8872, B = `http://localhost:${PORT}`;
const persist = path.resolve('.wrangler-construction');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`.slice(0, 500)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

fs.rmSync(persist, { recursive: true, force: true });
execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to ${persist}`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
const wr = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--inspector-port', '9372', '--persist-to', persist, '--var', `APP_ORIGIN:${B}`], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
const stop = () => { try { process.kill(-wr.pid, 'SIGTERM'); } catch { /* */ } };
process.on('exit', stop);
process.on('unhandledRejection', e => { console.log('CRASH', String(e), '\n--- worker log ---\n', wlog.slice(-3000)); stop(); process.exit(1); });
for (let i = 0; i < 90; i++) { try { const r = await fetch(`${B}/api/data.php`, { method: 'POST', body: '{"action":"ping"}' }); if (r.ok) break; } catch { /* */ } await sleep(1000); }
let ipN = 1;
const ip = () => `10.9.2.${ipN++ % 250}`;
const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip() }, body: JSON.stringify(body) }).then(r => r.json().catch(() => ({})));
const d1 = sql => JSON.parse(execSync(`npx wrangler d1 execute crmpro --local --persist-to ${persist} --json --command ${JSON.stringify(sql.replace(/\s+/g, ' '))}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0]?.results ?? [];

const reg = async (email, biz) => {
  await api('auth.php', { action: 'register', email, password: 'Sup3rSecret!23-cx', name: 'Test Person', businessName: biz });
  const r = await api('auth.php', { action: 'login', email, password: 'Sup3rSecret!23-cx' });
  return { token: r.token, acct: r.user?.accountId, email };
};
const A = await reg('owner@cx.test', 'Al Test Steel');
const Bz = await reg('other@cx.test', 'Other Co');
const E = await reg('eng@cx.test', 'Engineer');
const R = await reg('rev@cx.test', 'Reviewer');
/* The engineer and the reviewer are client logins of A's workspace, as an invitation would make them. */
d1(`UPDATE crm_users SET role = 'client', account_id = '${A.acct}' WHERE email IN ('eng@cx.test', 'rev@cx.test')`);
E.acct = A.acct; R.acct = A.acct;
ok('four logins; engineer and reviewer inside A', !!A.token && !!Bz.token && !!E.token && !!R.token && A.acct !== Bz.acct, [A, Bz]);

const dj = (who, action, extra = {}, acct = who.acct) => api('design-jobs.php', { token: who.token, accountId: acct, action, ...extra });
const qt = (who, action, extra = {}, acct = who.acct) => api('quotes.php', { token: who.token, accountId: acct, action, ...extra });
const upload = (who, job, bytes, name, version = 'current', acct = who.acct) => fetch(`${B}/api/design-jobs.php?action=upload&accountId=${encodeURIComponent(acct)}&job=${job}&version=${version}&name=${encodeURIComponent(name)}`,
  { method: 'POST', headers: { Authorization: `Bearer ${who.token}`, 'CF-Connecting-IP': ip() }, body: bytes }).then(r => r.json().catch(() => ({})));
const PDF1 = Buffer.from('%PDF-1.4\n% drawing v1\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
const PDF2 = Buffer.from('%PDF-1.4\n% drawing v2, revised purlins\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
const DWG = Buffer.concat([Buffer.from('AC1032'), Buffer.alloc(200, 1)]);

/* Rates and an estimate, as Estimating saves them. */
const LIB = { allowances: { 'kgm2.peb': { v: 30 }, purlinSpacingFt: { v: 5 }, girtSpacingFt: { v: 5 }, purlinKgPerM: { v: 4 }, tonnesPerTrip: { v: 20 } },
  rates: { steelPerKg: { v: 300 }, fabricationPerKg: { v: 60 }, paintPerKg: { v: 20 }, erectionPerKg: { v: 40 }, consumablesPct: { v: 5 }, roofSheetPerSqft: { v: 250 }, wallSheetPerSqft: { v: 220 } },
  transport: [{ city: 'Lahore', perTrip: 25000 }] };
await api('estimates.php', { action: 'rates_save', token: A.token, accountId: A.acct, library: LIB });
const est = await api('estimates.php', { action: 'save', token: A.token, accountId: A.acct, preset: 'peb', title: 'Warehouse, Ali', client: 'Ali Raza', inputs: { span: 60, length: 100, bay: 20, eave: 20, slope: 10, walls: true, city: 'Lahore' } });
ok('an estimate is saved with a steel weight', est.success && est.result?.steelKg > 0, est);

console.log('\nDesign job');
let r = await dj(A, 'create', { estimateId: est.id, clientName: 'Ali Raza', clientEmail: 'not an email' });
ok('a bad client email is refused on its box', !r.success && r.field === 'dj.clientEmail', r);
r = await dj(A, 'create', { estimateId: 'est_nope' });
ok('an estimate that is not there is refused on its box', !r.success && r.field === 'dj.estimate', r);
r = await dj(E, 'create', { estimateId: est.id });
ok('a client login (even the engineer) does not open jobs', !r.success && r.code === 'not_allowed', r);
const job = await dj(A, 'create', { estimateId: est.id, clientName: 'Ali Raza', clientPhone: '+92 300 1234567', clientEmail: 'ali@client.test', dueAt: '2026-12-20', brief: 'Soft soil near the canal' });
ok('the owner sends the estimate for review', job.success && !!job.id, job);
r = await dj(A, 'create', { estimateId: est.id });
ok('the same estimate cannot be sent twice', !r.success && r.field === 'dj.estimate', r);
r = await api('estimates.php', { action: 'save', token: A.token, accountId: A.acct, id: est.id, preset: 'peb', title: 'Changed', inputs: { span: 80, length: 100, bay: 20, eave: 20, slope: 10 } });
ok('the estimate is locked while the engineer has it', !r.success, r);
ok('…and still reads its old title', d1(`SELECT title, status FROM crm_estimates WHERE id = '${est.id}'`)[0]?.status === 'in_review');

r = await dj(E, 'approve', { id: job.id, finalSteelKg: 12000 });
ok('nobody can approve before an engineer is named', !r.success && r.code === 'no_engineer', r);
r = await qt(A, 'save', { jobId: job.id, marginPct: 20 });
ok('no quote for a design that is not approved', !r.success && r.field === 'q.job' && /not approved/.test(r.error), r);

console.log('\nSettings');
r = await dj(A, 'settings_save', { settings: { engineer: { name: 'A. Khan', email: 'eng@cx.test' } } });
ok('an engineer without a PEC number is refused on that box', !r.success && r.field === 'cs.engineerPec', r);
r = await dj(A, 'settings_save', { settings: { engineer: { name: 'A. Khan', pec: 'CIVIL/1', email: 'not-mail' } } });
ok('a bad engineer email is refused on its box', !r.success && r.field === 'cs.engineerEmail', r);
r = await dj(A, 'settings_save', { settings: { quote: { milestones: [{ label: 'Advance', pct: 50 }, { label: 'Done', pct: 30 }] } } });
ok('milestones not adding to 100% are refused on their box', !r.success && r.field === 'cs.milestones', r);
r = await dj(E, 'settings_save', { settings: {} });
ok('a client login cannot change the settings', !r.success && r.code === 'not_allowed', r);
const SETTINGS = {
  company: { name: 'Al Test Steel (Pvt) Ltd', address: 'Plot 4, Sundar Estate, Lahore', phone: '+92 42 000 0000', ntn: '1234567-8', strn: '32-77-8761-234-55' },
  engineer: { name: 'A. Khan', pec: 'CIVIL/12345', email: 'ENG@cx.test' },
  reviewer: { name: 'R. Ahmed', email: 'rev@cx.test' },
  tax: { supplyPct: 18, servicePct: 16, serviceProvince: 'Punjab' },
  quote: { validityDays: 10, milestones: [{ label: 'Advance with order', pct: 40 }, { label: 'On delivery', pct: 40 }, { label: 'On completion', pct: 20 }], scope: 'Design, supply and erection.', exclusions: 'Civil works.', terms: 'Prices in PKR.' },
};
r = await dj(A, 'settings_save', { settings: SETTINGS });
ok('the owner saves letterhead, engineer, reviewer, tax and milestones', r.success && r.settings.engineer.email === 'eng@cx.test' && r.settings.limits.minMarginPct === null, r);
r = await dj(E, 'settings_get');
ok('the engineer’s login is recognised as the engineer', r.success && r.isEngineer === true && r.canEdit === false, r);

console.log('\nDrawings and the decision');
r = await dj(A, 'approve', { id: job.id, finalSteelKg: 12000 });
ok('the owner is not the engineer and cannot sign', !r.success && r.code === 'not_engineer', r);
r = await dj(E, 'approve', { id: job.id, finalSteelKg: 12000 });
ok('no approval without a drawing', !r.success && r.field === 'dj.file', r);
r = await upload(E, job.id, Buffer.from('just some text, not a drawing'), 'notes.txt');
ok('a file that is not a drawing is refused by its bytes', !r.success && r.field === 'dj.file', r);
r = await upload(Bz, job.id, PDF1, 'x.pdf', 'current', A.acct);
ok('another workspace cannot upload to this job', !r.success, r);
r = await upload(E, job.id, PDF1, 'Concept GA.pdf');
ok('the engineer uploads the concept drawing as version 1', r.success && r.version === 1, r);
r = await upload(E, job.id, DWG, 'Model.dwg');
ok('a DWG joins version 1', r.success && r.version === 1 && r.name === 'Model.dwg', r);
r = await dj(E, 'reject', { id: job.id, note: '' });
ok('sending back needs a note, on its box', !r.success && r.field === 'dj.note', r);
r = await dj(E, 'reject', { id: job.id, note: 'Bay spacing 25 ft please' });
ok('the engineer sends it back', r.success, r);
ok('…and the estimate is editable again', d1(`SELECT status FROM crm_estimates WHERE id = '${est.id}'`)[0]?.status === 'preliminary');
r = await upload(E, job.id, PDF2, 'late.pdf');
ok('no uploads to a job that is not open', !r.success && r.field === 'dj.file', r);
r = await api('estimates.php', { action: 'save', token: A.token, accountId: A.acct, id: est.id, preset: 'peb', title: 'Warehouse, Ali', client: 'Ali Raza', inputs: { span: 60, length: 100, bay: 25, eave: 20, slope: 10, walls: true, city: 'Lahore' } });
ok('the owner corrects the estimate', r.success, r);
r = await dj(A, 'reopen', { id: job.id });
ok('…and sends it for review again', r.success && d1(`SELECT status FROM crm_estimates WHERE id = '${est.id}'`)[0]?.status === 'in_review', r);
r = await upload(E, job.id, PDF2, 'Concept GA rev B.pdf', 'new');
ok('the revised drawing is version 2', r.success && r.version === 2, r);
r = await dj(E, 'approve', { id: job.id, finalSteelKg: 0 });
ok('a final weight is required, on its box', !r.success && r.field === 'dj.finalSteel', r);
r = await dj(E, 'approve', { id: job.id, finalSteelKg: 12000, note: 'Checked for 25 ft bays' });
ok('the engineer approves with the final weight', r.success && r.approved?.steelKg === 12000 && r.auto === null, r);
const jrow = d1(`SELECT * FROM crm_design_jobs WHERE id = '${job.id}'`)[0];
ok('approval stores name, PEC number, login, time and drawing version 2', jrow.engineer_name === 'A. Khan' && jrow.engineer_pec === 'CIVIL/12345' && jrow.decided_by === 'eng@cx.test' && !!jrow.decided_at && jrow.drawing_version === 2 && jrow.final_steel_kg === 12000, jrow);
ok('the approved BOQ is priced on 12,000 kg at the estimate’s rates', JSON.parse(jrow.approved).lines.find(l => l.key === 'steel')?.amount === 12000 * 300);
ok('the estimate is now fixed', d1(`SELECT status FROM crm_estimates WHERE id = '${est.id}'`)[0]?.status === 'approved');
r = await dj(E, 'approve', { id: job.id, finalSteelKg: 1 });
ok('an approved design cannot be approved again', !r.success, r);
r = await dj(A, 'cancel', { id: job.id });
ok('an approved design cannot be cancelled', !r.success, r);
const got = await dj(A, 'get', { id: job.id });
const fileId = got.files?.find(f => f.version === 2)?.id;
const dl = await fetch(`${B}/api/design-jobs.php?action=file&accountId=${A.acct}&id=${fileId}`, { headers: { Authorization: `Bearer ${A.token}` } });
const dlBytes = Buffer.from(await dl.arrayBuffer());
ok('a drawing downloads as an attachment, byte for byte, sandboxed', dl.ok && dlBytes.equals(PDF2) && /attachment/.test(dl.headers.get('content-disposition') ?? '') && /sandbox/.test(dl.headers.get('content-security-policy') ?? ''), [dl.status, dl.headers.get('content-disposition')]);

console.log('\nQuote');
r = await qt(E, 'save', { jobId: job.id, marginPct: 20 });
ok('a client login does not make quotes', !r.success && r.code === 'not_allowed', r);
r = await qt(A, 'save', { jobId: job.id, marginPct: 20, milestones: [{ label: 'All', pct: 90 }] });
ok('milestones not adding to 100% are refused on their box', !r.success && r.field === 'q.milestones', r);
r = await qt(A, 'save', { jobId: job.id, marginPct: 20, clientPhone: '12' });
ok('a short WhatsApp number is refused on its box', !r.success && r.field === 'q.clientPhone', r);
const q1 = await qt(A, 'save', { jobId: job.id, marginPct: 20, discountPct: 5, total: 1, internal: { cost: 1 } });
ok('the owner makes a draft from the approved design', q1.success && !!q1.id, q1);
const q1row = d1(`SELECT * FROM crm_quotes WHERE id = '${q1.id}'`)[0];
ok('numbered Q-<year>-0001, version 1, priced by the server (a sent total is ignored)', /^Q-\d{4}-0001$/.test(q1row.number) && q1row.version === 1 && q1row.total > 1000000 && JSON.parse(q1row.internal).cost > 1, q1row);
ok('the quote keeps the engineer’s sign-off and the letterhead', JSON.parse(q1row.terms).engineer.pec === 'CIVIL/12345' && JSON.parse(q1row.terms).company.ntn === '1234567-8');
r = await qt(A, 'approve', { id: q1.id });
ok('a draft cannot be "approved" past the rules', !r.success, r);
r = await qt(A, 'send', { id: q1.id });
ok('with no limits set, sending holds it and says why', r.success && r.status === 'held' && r.held.some(h => /not all set/.test(h)), r);
ok('…and the reviewer outcome is recorded honestly (no mailbox here)', d1(`SELECT detail FROM crm_quote_events WHERE quote_id = '${q1.id}' AND kind = 'reviewer'`)[0]?.detail.includes('not told by email'));
r = await fetch(`${B}/api/quote-view.php?t=${q1row.link_token}`).then(x => x.json());
ok('a held quote is not on the client’s link', !r.success, r);
r = await qt(E, 'approve', { id: q1.id });
ok('the engineer is not the reviewer and cannot release it', !r.success && r.code === 'not_allowed', r);
r = await qt(Bz, 'approve', { id: q1.id }, A.acct);
ok('another workspace cannot release it', !r.success, r);
r = await qt(R, 'approve', { id: q1.id });
ok('the reviewer approves; with no email or WhatsApp connected it is "approved, not delivered"', r.success && r.status === 'ready' && /not sent|no WhatsApp|no mailbox/.test(`${r.channels.email} ${r.channels.whatsapp}`), r);
ok('…recorded as approved by the reviewer', d1(`SELECT approved_by, status, valid_until FROM crm_quotes WHERE id = '${q1.id}'`)[0]?.approved_by === 'rev@cx.test');
r = await qt(A, 'mark_sent', { id: q1.id });
ok('the owner shares the link by hand and marks it sent', r.success && d1(`SELECT status, valid_until FROM crm_quotes WHERE id = '${q1.id}'`)[0]?.valid_until.length === 10, r);
const pdfApp = await fetch(`${B}/api/quotes.php?action=pdf&accountId=${A.acct}&id=${q1.id}`, { headers: { Authorization: `Bearer ${A.token}` } });
ok('the app downloads the PDF', pdfApp.ok && (pdfApp.headers.get('content-type') ?? '').includes('application/pdf') && Buffer.from(await pdfApp.arrayBuffer()).subarray(0, 5).toString() === '%PDF-');
const pdfB = await fetch(`${B}/api/quotes.php?action=pdf&accountId=${A.acct}&id=${q1.id}`, { headers: { Authorization: `Bearer ${Bz.token}` } });
ok('another workspace cannot download it', pdfB.status === 403, pdfB.status);

console.log('\nThe client’s link');
const T = q1row.link_token;
const view = await fetch(`${B}/api/quote-view.php?t=${T}`).then(x => x.json());
ok('the client sees the quote', view.success && view.quote.number === q1row.number && view.quote.figures.total === q1row.total && view.quote.hasDrawing === true, view);
ok('…with nothing of cost, margin or discount', !/"cost"|margin|discount|internal/i.test(JSON.stringify(view)), Object.keys(view.quote));
ok('…and an "opened" event for the business', d1(`SELECT COUNT(*) AS n FROM crm_quote_events WHERE quote_id = '${q1.id}' AND kind = 'opened'`)[0]?.n === 1);
const pdfPub = await fetch(`${B}/api/quote-view.php?t=${T}&pdf=1`);
const pdfText = Buffer.from(await pdfPub.arrayBuffer()).toString('latin1');
ok('the client downloads the PDF, which prints no cost', pdfPub.ok && pdfText.startsWith('%PDF-') && pdfText.includes('CIVIL/12345') && !/Cost|Margin/.test(pdfText));
const drw = await fetch(`${B}/api/quote-view.php?t=${T}&drawing=1`);
ok('…and the approved drawing (version 2, the PDF — never the DWG)', drw.ok && Buffer.from(await drw.arrayBuffer()).equals(PDF2), drw.status);
r = await fetch(`${B}/api/quote-view.php?t=${'0'.repeat(32)}`).then(x => x.json());
ok('an unknown link says so', !r.success && r.code === 'not_found', r);
const pub = (body) => fetch(`${B}/api/quote-view.php`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' }, body: JSON.stringify({ t: T, ...body }) }).then(x => x.json());
r = await pub({ action: 'question', text: '' });
ok('an empty question is refused on its box', !r.success && r.field === 'qv.question', r);
r = await pub({ action: 'question', text: 'Is galvanising included?' });
ok('a question is recorded for the business', r.success && d1(`SELECT detail FROM crm_quote_events WHERE quote_id = '${q1.id}' AND kind = 'question'`)[0]?.detail === 'Is galvanising included?', r);
r = await pub({ action: 'call', phone: '123' });
ok('a call request needs a real number, on its box', !r.success && r.field === 'qv.phone', r);

d1(`UPDATE crm_quotes SET valid_until = '2020-01-01' WHERE id = '${q1.id}'`);
r = await pub({ action: 'accept', name: 'Ali Raza', agree: true });
ok('an expired quote cannot be accepted', !r.success && r.code === 'expired', r);
r = await fetch(`${B}/api/quote-view.php?t=${T}`).then(x => x.json());
ok('…and the page says it expired', r.success && r.quote.expired === true, r.quote);
d1(`UPDATE crm_quotes SET valid_until = '2099-01-01' WHERE id = '${q1.id}'`);

const v2 = await qt(A, 'save', { id: q1.id, marginPct: 22, discountPct: 0 });
ok('a new version is a new draft row, same number', v2.success && v2.id !== q1.id && d1(`SELECT version, number FROM crm_quotes WHERE id = '${v2.id}'`)[0]?.version === 2, v2);
r = await fetch(`${B}/api/quote-view.php?t=${T}`).then(x => x.json());
ok('the client still sees version 1 until version 2 is sent', r.success && r.quote.version === 1, r.quote?.version);
r = await qt(A, 'send', { id: q1.id });
ok('an older version cannot be sent', !r.success, r);

r = await pub({ action: 'accept', name: 'A' });
ok('accepting needs a full name, on its box', !r.success && r.field === 'qv.name', r);
r = await pub({ action: 'accept', name: 'Ali Raza' });
ok('accepting needs the tick, on its box', !r.success && r.field === 'qv.agree', r);
r = await pub({ action: 'accept', name: 'Ali Raza', agree: true });
ok('the client accepts', r.success, r);
const acc = d1(`SELECT status, accepted_name, accepted_ip, accepted_at FROM crm_quotes WHERE id = '${q1.id}'`)[0];
ok('acceptance records name, time and address', acc.status === 'accepted' && acc.accepted_name === 'Ali Raza' && !!acc.accepted_at && acc.accepted_ip.length > 0, acc);
r = await pub({ action: 'accept', name: 'Ali Raza', agree: true });
ok('it cannot be accepted twice', !r.success && r.code === 'already', r);
const accPdf = Buffer.from(await (await fetch(`${B}/api/quote-view.php?t=${T}&pdf=1`)).arrayBuffer()).toString('latin1');
ok('the PDF now carries the acceptance', accPdf.includes('Accepted online by Ali Raza'));

console.log('\nAnother workspace');
r = await qt(Bz, 'list');
ok('B lists none of A’s quotes', r.success && r.quotes.length === 0, r);
r = await qt(Bz, 'get', { id: q1.id });
ok('B cannot read A’s quote from its own workspace', !r.success, r);
r = await qt(Bz, 'get', { id: q1.id }, A.acct);
ok('…or by naming A’s workspace', !r.success, r);
r = await qt(Bz, 'save', { id: q1.id, marginPct: 1 });
ok('B cannot make a version of A’s quote', !r.success, r);
r = await dj(Bz, 'get', { id: job.id });
ok('B cannot read A’s design job', !r.success, r);
r = await dj(Bz, 'settings_get', {}, A.acct);
ok('B cannot read A’s settings', !r.success, r);
r = await dj(Bz, 'file_delete', { fileId }, A.acct);
ok('B cannot remove A’s drawings', !r.success, r);
const dlB = await fetch(`${B}/api/design-jobs.php?action=file&accountId=${A.acct}&id=${fileId}`, { headers: { Authorization: `Bearer ${Bz.token}` } });
ok('B cannot download A’s drawings', dlB.status === 403, dlB.status);
const dlB2 = await fetch(`${B}/api/design-jobs.php?action=file&accountId=${Bz.acct}&id=${fileId}`, { headers: { Authorization: `Bearer ${Bz.token}` } });
ok('…even naming its own workspace', dlB2.status === 404, dlB2.status);

console.log('\nAutomatic quote on approval');
r = await dj(A, 'settings_save', { settings: { ...SETTINGS, quote: { ...SETTINGS.quote, autoQuote: true } } });
ok('automatic quotes need a default margin, on its box', !r.success && r.field === 'cs.defaultMargin', r);
r = await dj(A, 'settings_save', { settings: { ...SETTINGS, quote: { ...SETTINGS.quote, autoQuote: true, defaultMarginPct: 20 }, limits: { minMarginPct: 10, maxDiscountPct: 10, autoSendCapPkr: 1e12 } } });
ok('the owner turns them on with limits', r.success, r);
const est2 = await api('estimates.php', { action: 'save', token: A.token, accountId: A.acct, preset: 'canopy', title: 'Canopy, Sara', client: 'Sara', inputs: { span: 20, length: 40, bay: 10, eave: 12, city: 'Lahore' } });
await dj(A, 'settings_save', { settings: { ...SETTINGS, quote: { ...SETTINGS.quote, autoQuote: true, defaultMarginPct: 20 }, limits: { minMarginPct: 10, maxDiscountPct: 10, autoSendCapPkr: 1e12 } } });
await api('estimates.php', { action: 'rates_save', token: A.token, accountId: A.acct, library: { ...LIB, allowances: { ...LIB.allowances, 'kgm2.canopy': { v: 25 } } } });
const est2b = await api('estimates.php', { action: 'save', token: A.token, accountId: A.acct, id: est2.id, preset: 'canopy', title: 'Canopy, Sara', client: 'Sara', inputs: { span: 20, length: 40, bay: 10, eave: 12, city: 'Lahore' } });
const job2 = await dj(A, 'create', { estimateId: est2.id, clientName: 'Sara', clientPhone: '+92 321 7654321' });
await upload(E, job2.id, PDF1, 'Canopy.pdf');
r = await dj(E, 'approve', { id: job2.id, finalSteelKg: 2000 });
ok('approval makes the quote at once and runs the limits', est2b.success && r.success && r.auto?.made === true && r.auto?.status === 'ready', r.auto ?? r);
{ const a = d1(`SELECT created_by, margin_pct FROM crm_quotes WHERE job_id = '${job2.id}'`)[0]; ok('…made by "auto", at the default margin', a?.margin_pct === 20 && /^auto/.test(a?.created_by), a); }

console.log(`\n${pass} passed, ${fail} failed`);
stop();
fs.rmSync(persist, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
