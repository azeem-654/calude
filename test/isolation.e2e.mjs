/**
 * Somebody else's workspace never reaches a new account, the top bar never
 * tangles, AI Prospecting never asks the owner's lead library, and the
 * library is the owner's alone.
 *
 *   VITE_BASE=/ npm run build
 *   npm run test:isolation      (self-contained: wrangler :8939, fresh D1 in .wrangler-isolation)
 *
 *  - Dana works in a browser and signs out; Erin signs up in the same browser:
 *    Erin's switcher holds her workspace only, none of Dana's cached records
 *    are left on the machine, and her AI Autopilot board is empty with no count.
 *  - The same with Dana never signing out — Erin signing in over her.
 *  - A workspace that holds records but has no owner on file cannot be claimed
 *    by an ordinary account (the owner may, for their own old ones).
 *  - The top bar at 1280, 1440, 1655 and 1900px, as the owner (the widest bar):
 *    no pill runs under the icons on its right, and AI Prospecting has a lit
 *    pill of its own.
 *  - A search for "business owners in Australia" shows none of the owner's
 *    Lead Directory beside it, even though the directory holds matches: the
 *    owner decided customers do not get a searchable directory of people.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import pw from '/opt/node22/lib/node_modules/playwright/index.js';

const PORT = Number(process.env.PORT ?? 8939), INSPECT = Number(process.env.INSPECT_PORT ?? 9339);
const B = `http://localhost:${PORT}`;
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${String(d).slice(0, 600)}`}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
if (!fs.existsSync('dist/index.html')) { console.log('Build first: VITE_BASE=/ npm run build'); process.exit(2); }

const persist = path.resolve('.wrangler-isolation');
fs.rmSync(persist, { recursive: true, force: true });
const sql = q => JSON.parse(execSync(`npx wrangler d1 execute crmpro --local --persist-to ${persist} --json --command ${JSON.stringify(q.replace(/\s*\n\s*/g, ' '))}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;
execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to ${persist}`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
/* The map search has nowhere to go here, so it fails — which is the case the directory card must survive. */
const wr = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--inspector-port', String(INSPECT), '--persist-to', persist,
  '--var', `APP_ORIGIN:${B}`, '--var', 'GEOAPIFY_BASE:http://127.0.0.1:9'], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let wlog = '';
wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
let br = null;
const stop = () => { try { process.kill(-wr.pid, 'SIGTERM'); } catch { /* gone */ } };
process.on('exit', stop);
process.on('uncaughtException', async e => { console.log(e); console.log(wlog.replace(/.*workerd@.*\n/g, '').slice(-2500)); try { await br?.close(); } catch { /* */ } stop(); process.exit(1); });
for (let i = 0; i < 90; i++) { try { const r = await fetch(`${B}/api/data.php`, { method: 'POST', headers: { Connection: 'close' }, body: '{"action":"ping"}' }); if (r.ok) break; } catch { /* starting */ } await sleep(1000); }

let ipN = 1;
const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Connection: 'close', 'CF-Connecting-IP': `10.9.5.${ipN++ % 250}` }, body: JSON.stringify(body) }).then(r => r.json().catch(() => ({})));

console.log('\nIsolation, the top bar, and the owner\'s lead library');
const OWNER = 'owner@isolation.test', OPW = 'Tq9!vX2#pLm7wZ-iso';
await api('auth.php', { action: 'bootstrap', email: OWNER, password: OPW, name: 'Azeem Owner' });
const OL = await api('auth.php', { action: 'login', email: OWNER, password: OPW });
const T = OL.token, OWNER_ACCT = OL.workspaces?.[0]?.accountId ?? OL.user?.accountId ?? 'acct-iso-owner-1';
const DANA = { email: 'dana@isolation.test', pw: 'Another-horse-7-ferns', name: 'Dana Smith', biz: 'Dana Dental Supplies' };
const ERIN = { email: 'erin@isolation.test', pw: 'Third-horse-8-quill', name: 'Erin Brown', biz: 'Erin Roofing' };
const FAYE = { email: 'faye@isolation.test', pw: 'Fourth-horse-9-quill', name: 'Faye Green', biz: 'Faye Florists' };
const dReg = await api('auth.php', { action: 'register', email: DANA.email, password: DANA.pw, name: DANA.name, businessName: DANA.biz });
const DACCT = dReg.user?.accountId, DT = (await api('auth.php', { action: 'login', email: DANA.email, password: DANA.pw })).token;
const pf = await api('projects.php', { token: DT, accountId: DACCT, action: 'save_portfolio', name: DANA.biz, profile: { description: 'Supplies' } });
for (const n of ['Dana project one', 'Dana project two']) { const r = await api('projects.php', { token: DT, accountId: DACCT, action: 'save_project', name: n, objective: 'Sell dental supplies to practices in Leeds', portfolioId: pf.id, kind: 'leadgen' }); if (!r.success) console.log('save_project:', JSON.stringify(r), JSON.stringify(pf)); }
ok('(Dana has two projects)', (await api('projects.php', { token: DT, accountId: DACCT, action: 'get' })).projects?.length === 2);

br = await pw.chromium.launch();
const errs = [];
const signIn = async (page, who) => {
  await page.goto(`${B}/login`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email or username').fill(who.email, { timeout: 10_000 });
  await page.getByLabel('Password', { exact: true }).fill(who.pw);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForTimeout(2500);
};
const local = page => page.evaluate(() => {
  const keys = []; for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
  return { keys, subs: JSON.parse(localStorage.getItem('crm_subaccounts') || '[]').map(a => a.id), active: localStorage.getItem('crm_active_account') };
});

/* ── 1. Dana signs out, Erin signs up in the same browser ── */
{
  const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push(`1: ${e}`));
  await signIn(page, DANA);
  await page.goto(`${B}/autopilot`, { waitUntil: 'networkidle' });
  await page.getByText('Dana project one').first().waitFor({ timeout: 15_000 }).catch(() => {});
  const before = await local(page);
  ok('(Dana\'s browser holds her workspace)', before.keys.some(k => k.includes(DACCT)) && before.subs.includes(DACCT), JSON.stringify(before.subs));
  /* Sign out the way the menu does: the avatar, then Sign out. */
  await page.locator('header button:has(+ div), header div[style*="relative"] > button').last().click().catch(() => {});
  await page.getByRole('button', { name: /^Sign out$/ }).first().click({ timeout: 5000 }).catch(async () => {
    await page.locator('header').locator('button').last().click();
    await page.getByRole('button', { name: /^Sign out$/ }).first().click({ timeout: 5000 });
  });
  await page.waitForTimeout(3500);
  const after = await local(page);
  ok('signing out leaves none of Dana\'s workspaces or records in the browser', !after.keys.some(k => k.includes(DACCT)) && !after.subs.includes(DACCT) && after.active !== DACCT, JSON.stringify(after).slice(0, 400));
  /* Erin signs up here. */
  await page.goto(`${B}/signup`, { waitUntil: 'networkidle' });
  const r = await api('auth.php', { action: 'register', email: ERIN.email, password: ERIN.pw, name: ERIN.name, businessName: ERIN.biz });
  ERIN.acct = r.user?.accountId;
  await signIn(page, ERIN);
  await page.goto(`${B}/autopilot`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  const erin = await local(page);
  ok('Erin\'s switcher holds her own workspace only', JSON.stringify(erin.subs) === JSON.stringify([ERIN.acct]) && erin.active === ERIN.acct, JSON.stringify(erin));
  const body = await page.innerText('body');
  ok('Erin sees none of Dana\'s projects', !/Dana project/.test(body), body.slice(0, 300));
  ok('…and AI Autopilot carries no count', (await page.locator('.nav-hero-count').count()) === 0);
  await page.goto('about:blank'); await ctx.close();
}

/* ── 2. Faye signs in over Dana without Dana signing out ── */
{
  await api('auth.php', { action: 'register', email: FAYE.email, password: FAYE.pw, name: FAYE.name, businessName: FAYE.biz });
  const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push(`2: ${e}`));
  await signIn(page, DANA);
  await page.goto(`${B}/autopilot`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  /* Dana's session runs out (the cookie and the stored session go), her
     records still cached in this browser; Faye signs in on the screen that follows. */
  await ctx.clearCookies();
  await page.evaluate(() => localStorage.removeItem('crm_session'));
  await signIn(page, FAYE);
  await page.goto(`${B}/autopilot`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  const faye = await local(page);
  ok('signing in over somebody else removes their workspaces and records', !faye.keys.some(k => k.includes(DACCT)) && !faye.subs.includes(DACCT), JSON.stringify(faye.subs));
  ok('…and Faye sees none of Dana\'s projects', !/Dana project/.test(await page.innerText('body')));
  await page.goto('about:blank'); await ctx.close();
}

/* ── 3. An unowned workspace that holds records ── */
{
  const now = new Date().toISOString();
  sql(`INSERT INTO crm_data (account_id, k, v, updated_at) VALUES ('acct-1700000000000', 'crm_contacts', '[{"id":"c1","name":"Somebody"}]', '${now}')`);
  const erinT = (await api('auth.php', { action: 'login', email: ERIN.email, password: ERIN.pw })).token;
  const grab = await api('data.php', { action: 'get', token: erinT, accountId: 'acct-1700000000000', key: 'crm_contacts' });
  ok('an ordinary account cannot claim a workspace that already holds records', grab.success !== true && !/Somebody/.test(JSON.stringify(grab)), JSON.stringify(grab));
  ok('…and it stays unowned', sql("SELECT owner_email FROM crm_workspaces WHERE account_id = 'acct-1700000000000'").length === 0);
  const fresh = await api('data.php', { action: 'get', token: erinT, accountId: 'acct-1700000000999', key: 'crm_contacts' });
  ok('an empty new workspace (a sub-account) can still be opened', fresh.success === true, JSON.stringify(fresh));
  const mine = await api('data.php', { action: 'get', token: T, accountId: 'acct-1700000000000', key: 'crm_contacts' });
  ok('the install owner can recover an old one of their own', mine.success === true && /Somebody/.test(JSON.stringify(mine)), JSON.stringify(mine));
}

/* ── 3b. A person's own photo ── */
{
  /* A 1×1 PNG. */
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const svg = 'data:image/png;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
  const none = await api('user-avatar.php', { token: T, action: 'get' });
  ok('somebody with no photo has no key (the illustrated avatar is drawn in the browser)', none.success === true && none.key === '', JSON.stringify(none));
  const bad = await api('user-avatar.php', { token: T, action: 'set', image: svg });
  ok('an SVG dressed up as a PNG is refused', bad.success === false && bad.field === 'profile.photo', JSON.stringify(bad));
  const set = await api('user-avatar.php', { token: T, action: 'set', image: png });
  ok('a real photo is kept', set.success === true && /^[a-f0-9]{36}$/.test(set.key ?? ''), JSON.stringify(set));
  const pic = await fetch(`${B}/api/user-avatar.php?k=${set.key}`);
  ok('…and served as a PNG, never sniffed as anything else', pic.status === 200 && pic.headers.get('content-type') === 'image/png' && pic.headers.get('x-content-type-options') === 'nosniff');
  const anon = await api('user-avatar.php', { action: 'get' });
  ok('asking for a key needs a session', anon.success !== true);
  await api('user-avatar.php', { token: T, action: 'clear' });
  const gone = await fetch(`${B}/api/user-avatar.php?k=${set.key}`);
  ok('a removed photo stops being served', gone.status === 404);
}

/* ── 4. The top bar ── */
for (const width of [1280, 1440, 1655, 1900]) {
  const ctx = await br.newContext({ viewport: { width, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push(`bar@${width}: ${e}`));
  await signIn(page, { email: OWNER, pw: OPW });
  await page.goto(`${B}/analytics`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const geo = await page.evaluate(() => {
    const header = document.querySelector('header.app-header');
    const nav = header.querySelector('nav.nav-pills');
    const right = nav.nextElementSibling;
    const r = right.getBoundingClientRect();
    const pills = [...nav.querySelectorAll('a, button')].map(p => p.getBoundingClientRect());
    const hits = pills.filter(p => p.right > r.left + 1 && p.left < r.right && p.bottom > r.top && p.top < r.bottom).length;
    const outside = pills.filter(p => p.right > nav.getBoundingClientRect().right + 1).length;
    return { hits, outside, fit: header.dataset.fit, docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  ok(`@${width}: no pill runs under the icons, none outside its row`, geo.hits === 0 && geo.outside === 0 && geo.docOverflow <= 1, JSON.stringify(geo));
  /* One line is the bar's look; a second row only for a window too narrow for it. */
  if (width >= 1440) ok(`@${width}: the bar is one line`, geo.fit !== 'wrap', JSON.stringify(geo));
  const pros = page.locator('header a.nav-hero-prospect');
  ok(`@${width}: AI Prospecting has a lit pill of its own`, (await pros.count()) === 1 && /AI Prospecting/.test(await pros.innerText()));
  await page.screenshot({ path: `test-results/topbar-${width}.png`, clip: { x: 0, y: 0, width, height: 140 } });
  await page.goto('about:blank'); await ctx.close();
}

/* ── 5. Customers search the opened library through AI Prospecting only ──
   By the owner's decision (2026-10-21) a customer's AI Prospecting search
   asks the library first once it is open: people with an email address, a
   prospect row's columns, no totals. Facets, reveal and the owner's screen
   stay the owner's (routes/leaddir.ts). */
{
  const rows = Array.from({ length: 30 }, (_, i) => ({
    name: `Owner Person${i}`, title: i % 3 ? 'Owner' : 'Managing Director', level: i % 3 ? 'Owner' : 'Director', industry: 'Construction',
    company: `Aussie Build ${i}`, email: `owner${i}@aussiebuild${i}.example`, city: i % 2 ? 'Sydney' : 'Melbourne', state: i % 2 ? 'New South Wales' : 'Victoria', country: 'Australia',
  }));
  const st = await api('leaddir.php', { token: T, action: 'import_start', fileKey: 'au|1|1', name: 'au.csv', size: 1 });
  await api('leaddir.php', { token: T, action: 'import_rows', importId: st.import.id, rows });
  await api('leaddir.php', { token: T, action: 'import_finish', importId: st.import.id });
  await api('leaddir.php', { token: T, action: 'settings', shared: true, attest: true });
  const ET = (await api('auth.php', { action: 'login', email: ERIN.email, password: ERIN.pw })).token;
  const s1 = await api('leaddir.php', { token: ET, accountId: ERIN.acct, action: 'search', industry: 'business owners', place: 'australia' });
  ok('opened, a customer\'s search finds people with an email, and no totals', s1.success === true && s1.people.length === 20 && s1.people.every(p => p.email && !('keywords' in p)) && s1.total === undefined, JSON.stringify(s1).slice(0, 300));
  ok('…but never its facets', (await api('leaddir.php', { token: ET, accountId: ERIN.acct, action: 'facets' })).code === 'not_owner');
  /* Dana's: a workspace somebody owns. (An id nobody owns would be Erin's new
     workspace being claimed, which is allowed.) */
  const foreign = await api('leaddir.php', { token: ET, accountId: dReg.user?.accountId, action: 'search', industry: 'business owners', place: 'australia' });
  ok('…nor another workspace\'s', foreign.success !== true && foreign.code === 'not_yours', JSON.stringify(foreign).slice(0, 200));
  const own = await api('leaddir.php', { token: T, accountId: OWNER_ACCT, action: 'search', industry: 'business owners', place: 'australia' });
  ok('…the owner can: "business owners" in "australia" finds the 20 owners', own.success && own.total === 20, JSON.stringify(own).slice(0, 300));
  const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push(`5: ${e}`));
  await signIn(page, ERIN);
  await page.goto(`${B}/prospecting`, { waitUntil: 'networkidle' });
  const asked = [];
  page.on('request', req => { if (/leaddir\.php/.test(req.url())) asked.push(req.postDataJSON()?.action); });
  await page.getByLabel('Who to look for').fill('business owners in australia');
  await page.keyboard.press('Enter');
  await page.getByText(/Searched our business contacts database for business owners in australia/i).waitFor({ timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const body = await page.innerText('body');
  ok('AI Prospecting asks the business contacts database first and shows its people as results',
    asked.includes('search') && /Searched our business contacts database/i.test(body) && /aussiebuild\d+\.example/.test(body), `${asked.join(',')} ${body.slice(0, 300)}`);
  ok('…with no directory panel beside it, and never the words "lead library"',
    await page.getByTestId('directory-matches').count() === 0 && !/See them all/.test(body) && !/lead library/i.test(body) && !asked.includes('facets') && !asked.includes('reveal'), body.slice(0, 300));
  await page.screenshot({ path: 'test-results/isolation-directory.png' });
  await page.goto(`${B}/lead-directory?industry=construction&place=australia`, { waitUntil: 'networkidle' });
  await page.getByTestId('cl-sidebar').waitFor({ timeout: 15_000 }).catch(() => {});
  ok('the old address takes a customer to their own Contacts', /\/contacts/.test(page.url()) && !(await page.getByText('Owner Person').count()), page.url());
  await page.goto('about:blank'); await ctx.close();
}

/* ── 6. The help button forgets the last person (owner's report, 2026-12-05) ──
   On the app host a session that ends shows the sign-in screen without a
   reload; the help widget was injected once and kept the first person: the
   next person to sign in in that tab saw the owner's support chat and
   "Signed in as <owner>". Run on the real app hostname (mapped to this
   Worker) with a fake clock, so the five-minute session re-check comes due. */
{
  const w = await api('engagement.php', { token: T, accountId: OWNER_ACCT, action: 'save_widget', record: { name: 'House help', features: ['chat', 'ticket'], inApp: true, status: 'live' } });
  ok('(the owner has a help button)', w.success, JSON.stringify(w).slice(0, 200));
  const H = 'http://app.protectedcentral.com';
  const br2 = await pw.chromium.launch({ args: [`--host-resolver-rules=MAP app.protectedcentral.com 127.0.0.1:${PORT}`] });
  for (const width of [1280, 390]) {
    const ctx = await br2.newContext({ viewport: { width, height: 860 } });
    await ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
    const page = await ctx.newPage();
    page.on('pageerror', e => errs.push(`6@${width}: ${e}`));
    await page.clock.install();
    const tick = async ms => { await page.clock.runFor(ms); await page.waitForTimeout(Math.min(ms, 2500)); };
    const signInHere = async who => {
      await page.getByLabel('Email or username').fill(who.email, { timeout: 15_000 });
      await page.getByLabel('Password', { exact: true }).fill(who.pw);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await tick(4000);
    };
    await page.goto(`${H}/login`, { waitUntil: 'domcontentloaded' });
    await tick(2500);
    await signInHere({ email: OWNER, pw: OPW });
    await tick(3000);
    await page.evaluate(() => window.ProtectedCentralChat?.open('chat'));
    await tick(1500);
    const box = page.locator('textarea, input[placeholder*="message" i]').last();
    await box.fill('OWNER-OWN-CHAT about the install');
    await box.press('Enter');
    await tick(3000);
    /* The owner's session ends on the server; the tab is looked at again later. */
    await ctx.clearCookies();
    await page.clock.fastForward('06:00');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await tick(3000);
    ok(`(${width}) the sign-in screen came back without a reload`, (await page.getByLabel('Email or username').count()) === 1, page.url());
    const signedOutKeys = await page.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('pc_chat_')).length + Object.keys(localStorage).filter(k => k.startsWith('pc_tickets_')).length);
    ok(`(${width}) nothing of the owner's help chat is left in the tab`, signedOutKeys === 0, String(signedOutKeys));
    await signInHere({ email: ERIN.email, pw: ERIN.pw });
    await tick(3000);
    await page.evaluate(() => window.ProtectedCentralChat?.open('chat'));
    await tick(2500);
    const chat = await page.evaluate(() => document.body.innerText);
    ok(`(${width}) the next person does not see the owner's support chat`, !/OWNER-OWN-CHAT/.test(chat), chat.slice(0, 300));
    await page.evaluate(() => window.ProtectedCentralChat?.open('home'));
    await tick(1500);
    ok(`(${width}) …and is told whose help desk this is`, (await page.locator('[data-pc-house-note]').count()) === 1);
    await page.evaluate(() => window.ProtectedCentralChat?.open('status'));
    await tick(2500);
    const status = await page.evaluate(() => document.body.innerText);
    ok(`(${width}) Check ticket status is the next person's own`, status.includes(`Signed in as ${ERIN.email}`) && !status.includes(OWNER), (status.match(/Signed in as [^\n]*/) || [''])[0]);
    ok(`(${width}) no sideways overflow`, await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) === 0);
    await page.goto('about:blank'); await ctx.close();
  }
  await br2.close();
}

ok('no page errors', errs.length === 0, errs.join(' | '));
await br.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
