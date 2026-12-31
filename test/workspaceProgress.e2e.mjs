/**
 * Each prospect's progress on a business workspace's Overview, end to end: a
 * real Worker and D1, rows as the finder, the mailer, the reply assistant and
 * the calls leave them, and the real screen at 390 and 1280.
 *
 *   VITE_BASE=/ npm run build
 *   npm run test:progress:e2e
 *
 * Self-contained; makes no outbound call. PC_CLEAN_DB may name a folder
 * already migrated (copied, never written to); PC_PW a folder with playwright
 * in it; PC_CHROME a browser; PC_DIST a build kept elsewhere; SHOTS a folder for pictures.
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const PORT = Number(process.env.PORT ?? 8870), B = `http://127.0.0.1:${PORT}`;
const persist = path.resolve(process.env.PC_TMP ?? '.', `.wrangler-progress-${PORT}`);
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`}`.slice(0, 700)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

fs.rmSync(persist, { recursive: true, force: true });
if (process.env.PC_CLEAN_DB) fs.cpSync(process.env.PC_CLEAN_DB, persist, { recursive: true });
else execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to "${persist}"`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
const wr = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--local', '--ip', '127.0.0.1', '--port', String(PORT), '--inspector-port', String(PORT + 500), '--persist-to', persist, '--var', `APP_ORIGIN:${B}`, ...(process.env.PC_DIST ? ['--assets', process.env.PC_DIST] : [])],
  { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
const stop = () => { try { if (process.platform === 'win32') execSync(`taskkill /pid ${wr.pid} /T /F`, { stdio: 'ignore' }); else process.kill(-wr.pid, 'SIGTERM'); } catch { /* gone */ } };
const crash = e => { console.log('CRASH', e?.stack ?? String(e), '\n', wlog.slice(-2500)); stop(); process.exit(1); };
process.on('uncaughtException', crash); process.on('unhandledRejection', crash);
let ip = 1;
const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Connection: 'close', 'CF-Connecting-IP': `10.7.0.${ip++ % 250}` }, body: JSON.stringify(body) }).then(r => r.json());
for (let i = 0; ; i++) { try { if ((await api('data.php', { action: 'ping' }))) break; } catch { if (i > 100) crash(new Error('the Worker did not start')); } await sleep(600); }
/* Written through wrangler: a second process writing locks the Worker out of its own database. */
let dbId = '';
const run = async (sql, ...params) => {
  const base = `${B}/cdn-cgi/local/explorer/api/d1/database`;
  dbId ||= (await fetch(base).then(r => r.json())).result.find(d => !/lead/i.test(JSON.stringify(d)))?.uuid;
  const r = await fetch(`${base}/${dbId}/raw`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sql, params: params.map(String) }) }).then(x => x.json());
  if (!r.success) throw new Error(`write: ${sql.slice(0, 80)} ${JSON.stringify(r.errors ?? r)}`);
};
const add = (table, row) => run(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, ...Object.values(row));
const ago = h => new Date(Date.now() - h * 3_600_000).toISOString();

const PW = 'Sup3rSecret!23-progress';
await api('auth.php', { action: 'bootstrap', email: 'owner@progress.test', password: PW, name: 'Install Owner' });
await api('auth.php', { action: 'register', email: 'roof@progress.test', password: PW, name: 'Azeem', businessName: 'ABC Roofing' });
const U = await api('auth.php', { action: 'login', email: 'roof@progress.test', password: PW });
const T = U.token, A = U.user.accountId;
await run('UPDATE crm_users SET email_verified_at = ? WHERE email = ?', ago(1), 'roof@progress.test').catch(() => {});
const pf = await api('projects.php', { action: 'save_portfolio', token: T, accountId: A, name: 'ABC Roofing', description: 'A roofing company in Dallas that repairs and replaces roofs.' });
const project = async (name) => { const r = await api('projects.php', { action: 'save_project', token: T, accountId: A, name, objective: 'Win roofing work from property managers', portfolioId: pf.id ?? pf.portfolio?.id }); const id = r.id ?? r.project?.id; if (!id) crash(new Error(JSON.stringify([pf, r]).slice(0, 600))); return id; };
const P = await project('ABC Roofing'), P2 = await project('Another place');
const node = id => JSON.stringify([{ id: 'n0', type: 'trigger', label: 'New prospect', config: { event: 'list_added' }, nextId: 'n1' }, { id: 'n1', type: 'email', label: `Email ${id}`, config: { subject: 'Roof checks', body: 'Hello' }, nextId: null }]);
for (const [id, name] of [['wf-a', 'Property managers in Dallas'], ['wf-b', 'Past customers: yearly roof check'], ['wf-c', 'Nothing yet']]) {
  await add('crm_project_workflows', { id, account_id: A, project_id: P, name, status: 'active', nodes: node(id), created_at: ago(80), updated_at: ago(80) });
}
await add('crm_prospect_finders', { id: 'fin-a', account_id: A, project_id: P, workflow_id: 'wf-a', created_at: ago(80), updated_at: ago(80) });
const prospect = (id, name, o = {}) => add('crm_project_prospects', { id: `pp-${id}`, account_id: A, project_id: P, finder_id: 'fin-a', ref: id, name, email: `${id}@p.test`, status: 'added', contact_id: `pf-${id}`, found_at: ago(72), added_at: ago(70), ...o });
let n = 0;
const mail = (to, h, o = {}) => add('crm_delivery_log', { id: `dl-${++n}`, account_id: A, channel: 'email', source: 'automation', source_id: 'wf-a', source_name: 'Property managers in Dallas', recipient: `${to}@p.test`, subject: `Roof checks ${n}`, status: 'sent', created_at: ago(h), ...o });
const journey = (id, o = {}) => add('crm_journeys', { id: `jrn-${id}`, account_id: A, name: id, phone: '', email: '', timezone: 'America/Chicago', steps: '{}', created_at: ago(30), updated_at: ago(2), ...o });
const callRow = (id, j, o = {}) => add('crm_voice_sessions', { id: `vs-${id}`, account_id: A, journey_id: `jrn-${j}`, purpose: 'customer_intro', status: 'ended', outcome: 'booked a time', duration_s: 62, created_at: ago(20), ...o });
const quote = (j, o = {}) => add('crm_service_quotes', { id: `sq-${j}`, account_id: A, journey_id: `jrn-${j}`, number: `SQ-${j}`, link_token: `t${j}`, status: 'accepted', currency: 'USD', lines: '[]', total_cents: 1200000, advance_cents: 360000, sent_at: ago(10), accepted_at: ago(5), advance_paid_at: ago(4), created_at: ago(10), updated_at: ago(4), ...o });

/* Maria: matched to her journey by phone, written two ways; booked for tomorrow. */
await prospect('maria', 'Lakeside Property Group', { person_name: 'Maria Lopez', phone: '(214) 555-0100' });
await mail('maria', 50); await mail('maria', 26);
await add('crm_hosted_messages', { id: 'hm-1', account_id: A, domain_id: 'd', address_id: 'a', mailbox_id: 'm', message_id: 'x1', from_addr: 'Maria@p.test', to_addr: 'me@x.test', subject: 'Re: Roof checks', snippet: 'Yes, please call me about Lakeside.', received_at: ago(25) });
await add('crm_bookings', { id: 'bk-m', account_id: A, manage_key: 'k', slot_date: '2027-01-01', slot_time: '10:00', status: 'confirmed', data: '{}', created_at: ago(20) });
await journey('maria', { phone: '+12145550100', booking_id: 'bk-m', booking_at: ago(-26), steps: JSON.stringify({ found: ago(60), called: ago(20), booked: ago(20) }) });
await callRow('m1', 'maria');
/* James booked on the public page, sooner; no journey at all. */
await prospect('james', 'Porter Rentals', { person_name: 'James Porter' });
await mail('james', 49);
await add('crm_bookings', { id: 'bk-j', account_id: A, manage_key: 'k2', slot_date: '2027-01-01', slot_time: '10:00', status: 'confirmed', data: JSON.stringify({ guestEmail: 'James@p.test', startsAt: ago(-3) }), created_at: ago(20) });
/* Susan paid. A cancelled booking must not count. */
await prospect('susan', 'Hillview Homes', { person_name: 'Susan Hill' });
await mail('susan', 40);
await add('crm_bookings', { id: 'bk-s', account_id: A, manage_key: 'k3', slot_date: '2027-01-01', slot_time: '10:00', status: 'cancelled', data: JSON.stringify({ guestEmail: 'susan@p.test', startsAt: ago(-5) }), created_at: ago(20) });
await journey('susan', { email: 'susan@p.test', steps: JSON.stringify({ called: ago(30), booked: ago(30), connected: ago(12), quoted: ago(10), paid: ago(4) }) });
await callRow('s1', 'susan'); await callRow('s2', 'susan', { purpose: 'owner_alert' }); await callRow('s3', 'susan', { outcome: 'not placed' });
await quote('susan');
/* Daniel is on the phone now; Peter's answer waits for a yes; Rachel was written to over a month ago as well. */
await prospect('daniel', 'Oak Court Apartments', { person_name: 'Daniel Reed' });
await mail('daniel', 30); await journey('daniel', { prospect_id: 'pp-daniel', phone: '+12145550177' });
await callRow('d1', 'daniel', { status: 'active', outcome: '', duration_s: 0, created_at: new Date(Date.now() - 60_000).toISOString() });
await prospect('grant', 'Grant & Sons Lettings', { person_name: 'Peter Grant' });
await mail('grant', 28);
await add('crm_reply_drafts', { id: 'rd-1', account_id: A, mailbox_id: 'm', uid: '1', to_email: 'grant@p.test', in_subject: 'Re: Roof checks', in_body: 'Do you cover Fort Worth?', subject: 'Re', body: 'Yes', status: 'waiting', created_at: ago(3) });
await prospect('elm', 'Elm Street Rentals', { person_name: 'Rachel Kim' });
await mail('elm', 27); await mail('elm', 26, { status: 'failed' });
await add('crm_email_totals', { account_id: A, recipient: 'elm@p.test', source_id: 'wf-a', sent: 2, first_at: ago(1000), last_at: ago(900) });
/* A rehearsal with her own address is not a result. */
await journey('demo', { email: 'elm@p.test', demo: 1, steps: JSON.stringify({ paid: ago(1) }) }); await quote('demo', { demo: 1 });
await prospect('north', 'Northgate Offices', { email: '', status: 'no_email', contact_id: '', added_at: '' });
for (let i = 1; i <= 7; i++) await prospect(`q${i}`, `Quiet Lettings ${i}`);
await prospect('known', 'Already A Contact', { status: 'known', contact_id: '' });
await prospect('turned', 'Turned Away', { status: 'rejected', reject_reason: 'excluded', contact_id: '' });
await prospect('hand', 'Added By Hand Ltd', { finder_id: '', source: 'manual' });
/* The second workflow was given its people from a list. */
await add('crm_automation_runs', { id: 'run-1', account_id: A, automation_id: 'wf-b', contact_id: 'c-tom', contact_name: 'Tom Baker', contact_email: 'tom@p.test', status: 'active', node_id: 'n1', due_at: ago(-40), workflow_source: 'project', created_at: ago(48), updated_at: ago(48) });
await mail('tom', 47, { source_id: 'wf-b', source_name: 'Past customers' });
/* Another workspace's customer with the same address and a call going on. */
await add('crm_journeys', { id: 'jrn-other', account_id: 'acct-other', name: 'Other', phone: '+12145550100', email: 'elm@p.test', timezone: 'UTC', steps: JSON.stringify({ paid: ago(1) }), created_at: ago(3), updated_at: ago(1) });

console.log('\nWhat the server says');
const f = (action, extra = {}) => api('finders.php', { action, token: T, accountId: A, projectId: P, ...extra });
const r = await f('progress');
if (!r.success) crash(new Error(JSON.stringify(r)));
const by = id => r.prospects.find(p => p.id === `pp-${id}`) ?? {};
ok('appointments come first, the soonest on top', r.prospects.slice(0, 2).map(p => p.name).join() === 'James Porter,Maria Lopez', r.prospects.map(p => p.name));
ok('a journey is matched by phone however it was written', by('maria').journeyId === 'jrn-maria' && by('maria').calls === 1, by('maria'));
ok("a reply is counted from the workspace's own mailbox", by('maria').replies === 1 && by('maria').emails === 2, by('maria'));
ok('a booking made on the public page counts without a call', by('james').booked && by('james').steps.booked && !by('james').steps.called, by('james'));
ok('a cancelled booking does not, and money is what was accepted and paid', !by('susan').booked && by('susan').state === 'paid' && by('susan').quote?.advanceCents === 360000, by('susan'));
ok("calls to the owner and calls never placed are not the prospect's calls", by('susan').calls === 1, by('susan'));
ok('somebody on the phone now is said to be', by('daniel').state === 'live' && r.live.length === 1 && r.live[0].journeyId === 'jrn-daniel', r.live);
ok('a reply waiting for a yes needs you', by('grant').state === 'needs' && by('grant').needsYou, by('grant'));
ok('emails older than the 30-day log still count; a failed one does not', by('elm').emails === 3, by('elm'));
ok('a rehearsal is not a result', by('elm').journeyId === '' && !by('elm').steps.paid, by('elm'));
ok('no email found is said, not hidden', by('north').state === 'no_email', by('north'));
ok('an untouched contact and one turned away are not listed', !by('known').id && !by('turned').id);
ok('people a workflow was given stand under it', r.prospects.find(p => p.id === 'run:c-tom')?.workflowId === 'wf-b');
ok('one added by hand is under no workflow', by('hand').workflowId === '' && by('elm').workflowId === 'wf-a');
ok('the totals are the sum of the rows', r.totals.emails === 10 && r.totals.replies === 2 && r.totals.calls === 3 && r.totals.appointments === 2, r.totals);
ok('the money is only what was sent and paid here', JSON.stringify(r.totals.money) === '{"USD":{"quoted":1200000,"paid":360000}}', r.totals.money);
ok('each step counts who reached it', r.totals.reached.found === 16 && r.totals.reached.written === 7 && r.totals.reached.paid === 1 && r.totals.reached.reviewed === 0, r.totals.reached);
const one = (await f('progress_one', { prospectId: 'pp-maria' })).prospect;
ok('one prospect: their words, their call, and no consent claimed', /Lakeside/.test(one.replies[0].words) && one.calls[0].outcome === 'booked a time' && one.mails.length === 2 && one.mayCall === false, one);
ok('somebody from a list opens too', (await f('progress_one', { prospectId: 'run:c-tom' })).prospect?.mails?.length === 1);
ok('an id that is not here is not found', !(await f('progress_one', { prospectId: 'pp-nobody' })).success && !(await f('progress_one', { prospectId: 'run:nobody' })).success);
{
  const o = await api('finders.php', { action: 'progress', token: T, accountId: A, projectId: P2 });
  ok("another business workspace shows none of this one's people or calls", o.success && !o.prospects.length && !o.live.length, o);
}
const linked = await api('call-journey.php', { action: 'save', token: T, accountId: A, name: 'Rachel Kim', phone: '+12145550188', timezone: 'America/Chicago', prospectId: 'pp-elm' });
ok('a customer added from a prospect is linked to them', (await f('progress')).prospects.find(p => p.id === 'pp-elm')?.journeyId === linked.id, linked);

console.log('\nWhat the screen shows');
const pw = createRequire(path.join(process.env.PC_PW ?? '/opt/node22/lib/node_modules', 'x.js'))('playwright');
const br = await pw.chromium.launch(process.env.PC_CHROME ? { executablePath: process.env.PC_CHROME } : {});
const shots = process.env.SHOTS;
const screen = async w => {
  const ctx = await br.newContext({ viewport: { width: w, height: 1000 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
  const p = await ctx.newPage(); p.setDefaultTimeout(20_000);
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(`${B}/login`, { waitUntil: 'domcontentloaded' });
  await p.getByLabel('Email or username').fill('roof@progress.test'); await p.getByLabel('Password', { exact: true }).fill(PW);
  await p.getByRole('button', { name: /^(Log|Sign) in$/i }).first().click();
  await p.waitForURL(u => !/login/.test(u.pathname)); await sleep(1200);
  await p.goto(`${B}/autopilot`, { waitUntil: 'domcontentloaded' });
  const panel = p.getByTestId('wp-panel').filter({ hasText: 'Emails sent' });
  await panel.waitFor().catch(async e => { if (shots) await p.screenshot({ path: `${shots}/wp-fail-${w}.png`, fullPage: true }); console.log(p.url(), (await p.locator('body').innerText()).slice(0, 600)); throw e; });
  const flow = id => p.locator(`[data-testid="wp-results"][data-flow="${id}"]`);
  await flow('wf-a').locator('[data-testid="wp-person"]').first().waitFor();
  const wide = () => p.evaluate(() => ({ page: document.documentElement.scrollWidth - innerWidth, out: [...document.querySelectorAll('[data-testid^="wp-"], [data-testid^="wp-"] *')].filter(e => !e.closest('.wp-sr') && (e.getBoundingClientRect().right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && getComputedStyle(e).overflow === 'visible')).slice(0, 4).map(e => `${e.className}:${e.textContent.slice(0, 20)}`) }));
  const pic = async name => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await panel.screenshot({ path: `${shots}/wp-top-${w}.png` }); await flow('wf-a').screenshot({ path: `${shots}/wp-${name}-${w}.png` }); } };
  const say = await panel.innerText();
  ok(`${w}: the call going on now is at the top`, /Live now: the AI is on a call with Daniel Reed/.test(say) && /Property managers in Dallas/.test(say), say.slice(0, 200));
  ok(`${w}: totals and money`, /Quoted\s+\$12,000/.test(say) && /Paid\s+\$3,600/.test(say), say.slice(0, 500));
  const names = () => flow('wf-a').locator('.wp-name').allInnerTexts();
  ok(`${w}: booked first, then the rest, five at a time`, (await names()).slice(0, 2).join() === 'James Porter,Maria Lopez' && (await names()).length === 7, await names());
  await flow('wf-a').getByRole('button', { name: /^Show \d+ more/ }).click();
  ok(`${w}: the rest open on a press`, (await names()).length === 14, await names());
  ok(`${w}: the other workflow has its own person, and an empty one says so`, /Tom Baker/.test(await flow('wf-b').innerText()) && /No prospects in this workflow yet/.test(await flow('wf-c').innerText()));
  await flow('wf-a').locator('#wp-pp-maria .wp-row').click();
  await p.locator('#wp-pp-maria .wp-detail h5').first().waitFor();
  const d = await p.locator('#wp-pp-maria').innerText();
  ok(`${w}: a prospect opens to what was said, the call and what is next`, /Yes, please call me about Lakeside/.test(d) && /Booked a time, 1 min 2 s/.test(d) && /Next: your appointment/.test(d), d);
  await pic('open');
  ok(`${w}: nothing is cut off or runs off the side`, (await wide()).page <= 0 && !(await wide()).out.length, await wide());
  await flow('wf-a').locator('#wp-pp-grant .wp-row').click(); await p.locator('#wp-pp-grant .wp-next').waitFor();
  ok(`${w}: why the AI does not ring somebody is said`, /have not agreed to be called by an AI/.test(await p.locator('#wp-pp-grant').innerText()));
  await p.getByRole('button', { name: /^Needs you/ }).click();
  ok(`${w}: the filter leaves only who fits`, (await names()).join() === 'Peter Grant' && /matches that yet/.test(await flow('wf-b').innerText()), await names());
  await p.getByRole('button', { name: 'Show this prospect' }).click(); await sleep(900);
  ok(`${w}: "Show this prospect" opens the one on the phone`, await p.locator('#wp-pp-daniel .wp-detail').isVisible() && /Next: the call is still going/.test(await p.locator('#wp-pp-daniel').innerText()));
  if (w > 1000) {
    await phone; // it is looking at the same call
    await run("UPDATE crm_voice_sessions SET status = 'ended', outcome = 'call back later' WHERE id = 'vs-d1'");
    await p.getByTestId('wp-live').waitFor({ state: 'detached', timeout: 25_000 });
    ok('the live line goes by itself when the call ends', true);
    await p.locator('#wp-pp-grant .wp-row').click();
    await p.locator('#wp-pp-grant').getByRole('button', { name: 'They agreed to a call' }).click();
    await p.locator('[data-field="cj.name"]').waitFor();
    ok('"They agreed to a call" opens the form with what is known, and no consent ticked', await p.locator('[data-field="cj.name"]').inputValue() === 'Peter Grant' && await p.locator('[data-field="cj.email"]').inputValue() === 'grant@p.test' && !(await p.locator('[data-field="cj.consent"]').isChecked()));
  }
  ok(`${w}: no page errors`, !errs.length, errs);
  await ctx.close();
};
const phone = screen(390);
await Promise.all([phone, screen(1280)]);
await br.close();
console.log(`\n${pass} passed, ${fail} failed`);
stop(); process.exit(fail ? 1 : 0);
