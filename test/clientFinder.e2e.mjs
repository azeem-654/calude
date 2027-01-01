/**
 * The client finder (`client-finder`, docs/CLIENT-FINDER-PLAN.md step 1), in a
 * browser at 390 and 1280: the left menu holds only the screens that find
 * customers, the hidden ones are out of the menu, the phone's Menu and search
 * while their addresses still open, a new account meets one box, and the
 * dashboard's figures are the records'.
 *
 *   VITE_BASE=/ npm run build
 *   npm run test:clientfinder
 *
 * Self-contained; makes no outbound call. PC_CLEAN_DB, PC_PW, PC_CHROME,
 * PC_DIST and SHOTS as in workspaceProgress.e2e.mjs.
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const PORT = Number(process.env.PORT ?? 8872), B = `http://127.0.0.1:${PORT}`;
const persist = path.resolve(process.env.PC_TMP ?? '.', `.wrangler-finder-${PORT}`);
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

const PW = 'Sup3rSecret!23-finder';
await api('auth.php', { action: 'bootstrap', email: 'owner@finder.test', password: PW, name: 'Install Owner' });
const signUp = async (email, businessName) => {
  await api('auth.php', { action: 'register', email, password: PW, name: 'Azeem', businessName });
  const u = await api('auth.php', { action: 'login', email, password: PW });
  await run('UPDATE crm_users SET email_verified_at = ? WHERE email = ?', ago(1), email).catch(() => {});
  return { T: u.token, A: u.user.accountId };
};
await signUp('new390@finder.test', 'New Shop'); await signUp('new1280@finder.test', 'New Shop');
const { T, A } = await signUp('roof@finder.test', 'ABC Roofing');
const pf = await api('projects.php', { action: 'save_portfolio', token: T, accountId: A, name: 'ABC Roofing', description: 'A roofing company in Dallas.' });
const project = async name => (await api('projects.php', { action: 'save_project', token: T, accountId: A, name, objective: 'Win roofing work', portfolioId: pf.id })).id;
const P = await project('ABC Roofing'), P2 = await project('A second business with a name too long for the menu to show whole');
for (const [id, name, status] of [['wf-a', 'Property managers in Dallas', 'active'], ['wf-b', 'Past customers: yearly roof check', 'draft']]) {
  await add('crm_project_workflows', { id, account_id: A, project_id: P, name, status, nodes: '[]', created_at: ago(80), updated_at: ago(80) });
}
await add('crm_prospect_finders', { id: 'fin-a', account_id: A, project_id: P, workflow_id: 'wf-a', created_at: ago(80), updated_at: ago(80) });
const prospect = (id, name, o = {}) => add('crm_project_prospects', { id: `pp-${id}`, account_id: A, project_id: P, finder_id: 'fin-a', ref: id, name, email: `${id}@p.test`, status: 'added', contact_id: `pf-${id}`, found_at: ago(72), added_at: ago(70), ...o });
let n = 0;
const mail = (to, h, o = {}) => add('crm_delivery_log', { id: `dl-${++n}`, account_id: A, channel: 'email', source: 'automation', source_id: 'wf-a', source_name: 'Property managers in Dallas', recipient: `${to}@p.test`, subject: `Roof checks ${n}`, status: 'sent', created_at: ago(h), ...o });
await prospect('maria', 'Lakeside Property Group', { person_name: 'Maria Lopez' }); await mail('maria', 50); await mail('maria', 26);
await add('crm_hosted_messages', { id: 'hm-1', account_id: A, domain_id: 'd', address_id: 'a', mailbox_id: 'm', message_id: 'x1', from_addr: 'Maria@p.test', to_addr: 'me@x.test', subject: 'Re: Roof checks', snippet: 'Yes, please.', received_at: ago(25) });
await prospect('james', 'Porter Rentals', { person_name: 'James Porter' }); await mail('james', 49);
await add('crm_bookings', { id: 'bk-j', account_id: A, manage_key: 'k2', slot_date: '2027-01-01', slot_time: '10:00', status: 'confirmed', data: JSON.stringify({ guestEmail: 'James@p.test', startsAt: ago(-3) }), created_at: ago(20) });
await prospect('grant', 'Grant & Sons Lettings', { person_name: 'Peter Grant' }); await mail('grant', 28);
await add('crm_reply_drafts', { id: 'rd-1', account_id: A, mailbox_id: 'm', uid: '1', to_email: 'grant@p.test', in_subject: 'Re: Roof checks', in_body: 'Do you cover Fort Worth?', subject: 'Re', body: 'Yes', status: 'waiting', created_at: ago(3) });
await prospect('elm', 'Elm Street Rentals', { person_name: 'Rachel Kim' }); await mail('elm', 26, { status: 'failed' });
await add('crm_notices', { id: 'nt-1', to_email: 'roof@finder.test', title: 'Mina: good morning', body: 'Nothing was finished yesterday.', link: 'https://app.test/office?talk=1', link_label: 'Talk to Mina', emailed: 'skipped', created_at: ago(1) });

const pw = createRequire(path.join(process.env.PC_PW ?? '/opt/node22/lib/node_modules', 'x.js'))('playwright');
const br = await pw.chromium.launch(process.env.PC_CHROME ? { executablePath: process.env.PC_CHROME } : {});
const shots = process.env.SHOTS; if (shots) fs.mkdirSync(shots, { recursive: true });
const HIDDEN = /Funnels|Websites|Blog|Video|Graphics|Online shop|Marketplace|AI office|Medical billing|Estimating|Quotations|Deals|Reviews|Classic dashboard/;

const open = async (w, email, init) => {
  const ctx = await br.newContext({ viewport: { width: w, height: w < 800 ? 844 : 800 } });
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage(); p.setDefaultTimeout(20_000);
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(`${B}/login`, { waitUntil: 'domcontentloaded' });
  await p.getByLabel('Email or username').fill(email); await p.getByLabel('Password', { exact: true }).fill(PW);
  await p.getByRole('button', { name: /^(Log|Sign) in$/i }).first().click();
  await p.waitForURL(u => !/login/.test(u.pathname)); await sleep(900);
  const pic = async name => { if (shots) await p.screenshot({ path: `${shots}/fd-${name}-${w}.png` }); };
  /* Anything past the right edge, and any words of ours that are cut off without an ellipsis. */
  const over = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  return { ctx, p, errs, pic, over };
};

const newcomer = async w => {
  const { ctx, p, errs, pic, over } = await open(w, `new${w}@finder.test`);
  await p.getByRole('heading', { name: 'Find your next customers' }).waitFor();
  ok(`${w}: a new account meets one box, and no other question`, await p.getByLabel('Your website address').isVisible() && !(await p.locator('[role="dialog"]').count()) && !/AI Autopilot/.test(await p.locator('body').innerText()));
  ok(`${w}: it is light until dark is chosen`, (await p.evaluate(() => document.documentElement.dataset.theme)) === 'light');
  ok(`${w}: nothing runs off the side`, (await over()) <= 0, await over()); await pic('start');
  await p.getByRole('button', { name: 'Find customers' }).click();
  ok(`${w}: an empty box says what to do`, /Paste your website address first/.test(await p.getByRole('alert').innerText()));
  await p.getByLabel('Your website address').fill('not a site'); await p.getByRole('button', { name: 'Find customers' }).click();
  ok(`${w}: what is not a website is refused in words`, /does not look like a website/.test(await p.getByRole('alert').innerText()));
  await p.getByRole('button', { name: /No website\?/ }).click();
  ok(`${w}: without a website it can be described`, await p.getByLabel('Business name').isVisible());
  await p.getByRole('button', { name: 'I have a website' }).click();
  await p.getByLabel('Your website address').fill('abcroofing.example.com'); await p.keyboard.press('Enter');
  /* What follows is clientSetup.e2e.mjs. This website does not exist, so this also proves that is said. */
  await p.waitForURL(u => u.searchParams.has('setup'));
  await p.getByRole('heading', { name: 'Getting to know your business' }).waitFor();
  await p.getByRole('button', { name: 'Describe my business instead' }).waitFor();
  ok(`${w}: the set-up starts here, not in the old wizard, and says when a website does not answer`, new URL(p.url()).pathname === '/' && !/internal error|reference =/.test(await p.locator('main').innerText()), await p.locator('main').innerText()); await pic('setup');
  ok(`${w}: no page errors (new account)`, !errs.length, errs);
  await ctx.close();
};

const customer = async w => {
  const { ctx, p, errs, pic, over } = await open(w, 'roof@finder.test');
  const dash = p.getByTestId('fd-dashboard'); await dash.waitFor();
  /* The newest business is first; the one with the records is chosen as a customer would. */
  await p.getByTestId('fd-switcher').click(); await p.getByRole('menuitemradio', { name: /^ABC Roofing/ }).click();
  await dash.locator('.fd-table tbody tr').first().waitFor().catch(async e => { await pic('fail'); console.log((await dash.innerText()).slice(0, 700)); throw e; });
  const say = await dash.innerText();
  ok(`${w}: the figures are the records`, /People found\s+4\b/.test(say) && /Emails sent\s+4\s+to 3 people, 1 failed/.test(say) && /Meetings booked\s+1\b/.test(say), say.slice(0, 500));
  ok(`${w}: the campaigns, with who each wrote to`, /Property managers in Dallas\s*Running/.test(say) && /yearly roof check\s*Draft/.test(say), say.slice(300, 900));
  ok(`${w}: what waits for a yes, and who replied`, /Answer Peter Grant/.test(say) && /Maria Lopez/.test(say), say.slice(-700));
  ok(`${w}: what stops emails going out is said`, /Before emails can go out/.test(say) && /mailbox/i.test(say), say.slice(-900));
  ok(`${w}: the dashboard fits`, (await over()) <= 0, await over()); await pic('dash');
  ok(`${w}: the old bar, rail and floating Protron are gone`, !(await p.locator('.app-header, .icon-rail, .pt-launch').count()));
  ok(`${w}: no morning note from the hidden AI office`, !/good morning/.test(await p.locator('body').innerText()));
  if (w < 800) {
    await p.getByTestId('tab-menu').click();
    const m = await p.getByTestId('menu-sheet').innerText();
    ok(`${w}: Menu has the finder screens and none of the hidden ones`, /Campaigns/.test(m) && /Contacts/.test(m) && !HIDDEN.test(m), m);
    ok(`${w}: and no deal tasks, which open a hidden screen`, !/Deal tasks/.test(m), m);
    await sleep(400); await pic('menu'); await p.keyboard.press('Escape');
    await p.getByTestId('tab-inbox').click(); await p.waitForURL(u => u.pathname === '/replies');
  } else {
    const m = await p.getByTestId('fd-side').innerText();
    ok(`${w}: the left menu has the finder screens and none of the hidden ones`, ['Dashboard', 'Campaigns', 'Approvals', 'Find people', 'Inbox', 'Contacts', 'Calendar', 'Booking pages', 'Settings'].every(x => m.includes(x)) && !HIDDEN.test(m) && !/Support desk|Sign-ups/.test(m), m);
    await p.keyboard.press('Control+k'); await p.keyboard.type('funnels'); await sleep(300);
    ok(`${w}: search does not find a hidden one`, !/Landing pages built/.test(await p.locator('body').innerText()));
    await p.keyboard.press('Escape');
    await p.getByTestId('fd-account').click(); await pic('account');
    ok(`${w}: a customer is not offered the old layout`, !(await p.getByText('Open the old layout').count()));
    await p.getByRole('menuitem', { name: 'Dark mode' }).click(); await p.keyboard.press('Escape'); await sleep(300); await pic('dark');
    await p.getByTestId('fd-account').click(); await p.getByRole('menuitem', { name: 'Light mode' }).click(); await p.keyboard.press('Escape');
  }
  await p.goto(`${B}/`, { waitUntil: 'domcontentloaded' }); await p.getByTestId('fd-switcher').click(); await sleep(200); await pic('switcher');
  await p.getByRole('menuitemradio', { name: /A second business/ }).click();
  await p.getByRole('heading', { name: /A second business/ }).waitFor(); await p.getByText(/No campaigns yet/).waitFor();
  const other = await dash.innerText();
  ok(`${w}: the switcher shows the other business, with none of the first one`, /People found\s+0\b/.test(other) && !/Maria|Peter/.test(other), other.slice(0, 400));
  await p.goto(`${B}/funnels`, { waitUntil: 'domcontentloaded' });
  await p.locator('main').getByText(/funnel/i).first().waitFor().catch(() => {});
  ok(`${w}: a hidden screen still opens by its address`, new URL(p.url()).pathname === '/funnels' && /funnel/i.test(await p.locator('main').innerText()));
  for (const at of ['/conversations', '/replies', '/replies/settings', '/contacts', '/calendar', '/scheduling', '/prospecting', '/campaigns', '/campaigns/new', '/approvals', `/autopilot?project=${P}`, '/settings', '/billing']) {
    await p.goto(`${B}${at}`, { waitUntil: 'domcontentloaded' }); await sleep(700);
    await p.locator('main').getByText('Loading…', { exact: true }).first().waitFor({ state: 'detached' }).catch(() => {}); await sleep(500);
    ok(`${w}: ${at.split('?')[0]} fits beside the menu`, (await over()) <= 0, await over()); await pic(at.split('?')[0].slice(1));
    if (at.includes('project=')) {
      await p.getByTestId('fd-switcher').getByText('ABC Roofing').waitFor().catch(() => {});
      ok(`${w}: a link to a business moves the switcher to it`, /ABC Roofing/.test(await p.getByTestId('fd-switcher').innerText()), await p.getByTestId('fd-switcher').innerText());
      if (w >= 800) ok(`${w}: the menu stays put while the board scrolls`, (await p.getByTestId('fd-side').boundingBox()).y === 0, (await p.getByTestId('fd-side').boundingBox()));
    }
  }
  ok(`${w}: no page errors (customer)`, !errs.length, errs);
  await ctx.close();
};

const owner = async () => {
  const { ctx, p, errs, pic } = await open(1280, 'owner@finder.test');
  const side = p.getByTestId('fd-side'); await side.waitFor();
  const m = await side.innerText();
  ok('the owner keeps the support desk, sign-ups and lead library', ['Support desk', 'Sign-ups & trials', 'Lead library', 'Content review'].every(x => m.includes(x)), m);
  await pic('owner');
  await p.getByTestId('fd-account').click(); await p.getByRole('menuitem', { name: 'Open the old layout' }).click();
  await p.locator('.app-header').waitFor();
  ok('"Open the old layout" brings every module back', !(await p.getByTestId('fd-side').count()));
  await p.locator('.nav-me').click(); await p.getByRole('button', { name: 'Back to the client finder' }).click();
  await p.getByTestId('fd-side').waitFor(); ok('and the way back works', true);
  ok('no page errors (owner)', !errs.length, errs);
  await ctx.close();
};

await Promise.all([newcomer(390).then(() => customer(390)), newcomer(1280).then(() => customer(1280)), owner()]);
await br.close();
console.log(`\n${pass} passed, ${fail} failed`);
stop(); process.exit(fail ? 1 : 0);
