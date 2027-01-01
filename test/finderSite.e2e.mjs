/**
 * The client finder's public pages (docs/CLIENT-FINDER-PLAN.md §7 step 7), in
 * a browser at 390 and 1280: the home page and the prices fit, every step of
 * the example opens, the sum is the price table's, and a website pasted by a
 * visitor is still there, and starts by itself, after they have signed in.
 *
 *   VITE_BASE=/ npm run build
 *   npm run test:findersite
 *
 * Self-contained: the website and the AI are a mock here.
 * PC_CLEAN_DB, PC_PW, PC_CHROME, PC_DIST and SHOTS as in clientFinder.e2e.mjs.
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';

const PORT = Number(process.env.PORT ?? 8886), B = `http://127.0.0.1:${PORT}`, MOCK = PORT + 200, M = `http://127.0.0.1:${MOCK}`;
const persist = path.resolve(process.env.PC_TMP ?? '.', `.wrangler-site-${PORT}`);
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`}`.slice(0, 900)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const mock = http.createServer((req, res) => {
  req.resume(); req.on('end', () => {
    const u = new URL(req.url, M);
    const send = (o, code = 200, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(type === 'application/json' ? JSON.stringify(o) : o); };
    if (u.pathname.includes(':generateContent')) return send({ candidates: [{ content: { parts: [{ text: JSON.stringify({ name: 'Bright Smile Supplies', what: 'Services sterilisers for dental practices.', services: ['Steriliser servicing'], first: 'Steriliser servicing', firstWhy: 'Every year.', trade: 'dentists', customers: 'Dental practices', places: [{ place: 'Leeds, England', why: 'Your home page.' }] }) }] }, finishReason: 'STOP' }], usageMetadata: {} });
    if (u.pathname.startsWith('/v1beta/models')) return send({ models: [] });
    if (u.pathname === '/') return send(`<!doctype html><title>Bright Smile Supplies</title><p>${'We service sterilisers for dental practices across Leeds and leave the certificate the same day. '.repeat(6)}</p>`, 200, 'text/html');
    send('no such page', 404, 'text/plain');
  });
});
mock.keepAliveTimeout = 120_000;
await new Promise(r => mock.listen(MOCK, '127.0.0.1', r));
const vars = [`APP_ORIGIN:${B}`, `GEMINI_BASE:${M}`, `SITE_TEST_ORIGIN:${M}`, `DOH_BASE:${M}/dns-query`, `AI_API_KEY:AIzaSITE${'x'.repeat(31)}`, 'PAYG:on'];

fs.rmSync(persist, { recursive: true, force: true });
if (process.env.PC_CLEAN_DB) fs.cpSync(process.env.PC_CLEAN_DB, persist, { recursive: true });
else execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to "${persist}"`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
const wr = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--local', '--ip', '127.0.0.1', '--port', String(PORT), '--inspector-port', String(PORT + 500), '--persist-to', persist, ...vars.flatMap(v => ['--var', v]), ...(process.env.PC_DIST ? ['--assets', process.env.PC_DIST] : [])],
  { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
const stop = () => { mock.closeAllConnections?.(); mock.close(); try { if (process.platform === 'win32') execSync(`taskkill /pid ${wr.pid} /T /F`, { stdio: 'ignore' }); else process.kill(-wr.pid, 'SIGTERM'); } catch { /* gone */ } };
const crash = e => { console.log('CRASH', e?.stack ?? String(e), '\n', wlog.slice(-2500)); stop(); process.exit(1); };
process.on('uncaughtException', crash); process.on('unhandledRejection', crash);
let ip = 1;
const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Connection: 'close', 'CF-Connecting-IP': `10.8.0.${ip++ % 250}` }, body: JSON.stringify(body) }).then(r => r.json());
for (let i = 0; ; i++) { try { if ((await api('data.php', { action: 'ping' }))) break; } catch { if (i > 100) crash(new Error('the Worker did not start')); } await sleep(600); }

const PW = 'Sup3rSecret!23-site', owner = 'owner@site.test';
await api('auth.php', { action: 'bootstrap', email: owner, password: PW, name: 'Install Owner' });
const signUp = async (email, businessName) => {
  await api('auth.php', { action: 'register', email, password: PW, name: 'Dana Hill', businessName });
  const u = await api('auth.php', { action: 'login', email, password: PW });
  return { T: u.token, A: u.user.accountId, email };
};

const pw = createRequire(path.join(process.env.PC_PW ?? '/opt/node22/lib/node_modules', 'x.js'))('playwright');
const br = await pw.chromium.launch(process.env.PC_CHROME ? { executablePath: process.env.PC_CHROME } : {});
const shots = process.env.SHOTS; if (shots) fs.mkdirSync(shots, { recursive: true });
const open = async (w, classic = false) => {
  const ctx = await br.newContext({ viewport: { width: w, height: w < 800 ? 844 : 800 } });
  if (classic) await ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } });
  const p = await ctx.newPage(); p.setDefaultTimeout(30_000);
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  const fits = async name => {
    const r = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth,
      cut: [...document.querySelectorAll('.fs-stage:not([hidden]) *')].filter(e => !e.closest('thead') && e.getClientRects().length && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map(e => e.className || e.tagName) }));
    ok(`${w}: ${name} fits`, r.over <= 0 && !r.cut.length, r); if (shots) await p.screenshot({ path: `${shots}/fs-${name}-${w}.png`, fullPage: true });
  };
  return { ctx, p, errs, fits };
};
const signIn = async (p, email) => {
  await p.getByLabel('Email or username').fill(email); await p.getByLabel('Password', { exact: true }).fill(PW);
  await p.getByRole('button', { name: /^(Log|Sign) in$/i }).first().click();
  await p.waitForURL(u => !/login/.test(u.pathname));
};
/* What the hidden features are called: none may be sold on these pages. */
const HIDDEN = /social post|blog|shorts|video|website builder|online shop|whatsapp|phone call|autopilot/i;

const visitor = async w => {
  const who = await signUp(`v${w}@site.test`, 'Bright Smile');
  const { ctx, p, errs, fits } = await open(w);
  await p.goto(`${B}/`, { waitUntil: 'domcontentloaded' });
  await p.getByRole('heading', { name: 'Find your next customers', level: 1 }).waitFor(); await sleep(400); await fits('home');
  const box = await p.getByLabel('Your website address').first().boundingBox();
  ok(`${w}: the box is on the first screen`, box && box.y + box.height < (w < 800 ? 844 : 800), box);
  for (const [i, t] of ['It reads your website', 'It finds who buys from you', 'You say yes to the people', 'It sends, and sorts the answers', 'It sends more where it works'].entries()) {
    await p.getByRole('button', { name: new RegExp(t) }).click();
    ok(`${w}: step ${i + 1} opens its screen and closes the other, and says it is made up`, await p.locator('.fs-stage:visible').count() === 1 && await p.locator(`#fs-step-${i}`).isVisible() && /made up/.test(await p.locator(`#fs-step-${i}`).innerText()));
    await sleep(100);
    ok(`${w}: …and its title is still in sight`, await p.locator('.fs-steps button').nth(i).evaluate(e => { const r = e.getBoundingClientRect(); return r.top >= document.querySelector('.fs-bar').getBoundingClientRect().bottom && r.top < innerHeight; }));
    await fits(`step${i + 1}`);
  }
  const home = await p.locator('main').innerText();
  ok(`${w}: nothing hidden is sold on the home page`, !HIDDEN.test(home), HIDDEN.exec(home)?.[0]);

  /* The sum: people × emails × the price. */
  const sum = p.getByTestId('fs-sum');
  ok(`${w}: 250 people and two follow-ups is $30, which the free credit covers`, /At most\s+\$30\s+for 750 emails/.test(await sum.innerText()) && /free \$30 covers it/.test(await sum.innerText()), await sum.innerText());
  await sum.getByRole('slider').fill('1000'); await sum.getByText('None', { exact: true }).click();
  ok(`${w}: 1,000 people once is $40, $10 past the free credit`, /\$40\s+for 1,000 emails/.test(await sum.innerText()) && /leaves \$10/.test(await sum.innerText()), await sum.innerText());

  /* A page's links. */
  const dead = [];
  for (const h of await p.evaluate(() => [...new Set([...document.querySelectorAll('.fs a[href]')].map(a => a.href))].filter(h => h.startsWith(location.origin) && !h.includes('#')))) {
    if (w === 1280 && (await fetch(h)).status !== 200) dead.push(h);
  }
  const anchors = await p.evaluate(() => [...document.querySelectorAll('.fs a[href*="#"]')].map(a => new URL(a.href)).filter(u => u.pathname === '/' && !document.getElementById(u.hash.slice(1))).map(u => u.hash));
  ok(`${w}: every link goes somewhere`, !dead.length && !anchors.length, [dead, anchors]);

  await p.goto(`${B}/pricing`, { waitUntil: 'domcontentloaded' });
  await p.locator('[data-plan=payg]').waitFor(); await p.getByRole('heading', { name: 'Agency Plus' }).waitFor(); await sleep(300); await fits('pricing');
  const prices = await p.locator('main').innerText();
  ok(`${w}: the prices are the table's: $0.04, $97, $297`, /\$0\.04/.test(prices) && /\$97/.test(prices) && /\$297/.test(prices), prices.slice(0, 500));
  ok(`${w}: nothing hidden is sold on the prices page`, !HIDDEN.test(prices), HIDDEN.exec(prices)?.[0]);
  await p.getByText('By the year').click();
  ok(`${w}: by the year`, /\$970 a year/.test((await p.locator('[data-plan=growth]').innerText()).replace(/\s+/g, ' ')), await p.locator('[data-plan=growth]').innerText());
  await p.getByRole('button', { name: 'Send', exact: true }).click(); await p.locator('[data-enquiry] [role=alert]').waitFor();
  ok(`${w}: an empty question is refused at its box`, await p.locator('[data-enquiry] [aria-invalid=true]').count() === 1);
  await p.getByLabel('Your name').fill('Dana Hill'); await p.getByLabel('Email', { exact: true }).fill(`ask${w}@site.test`); await p.getByLabel('What do you need?').fill('Fifty clients, about 20,000 emails a month.');
  await p.getByRole('button', { name: 'Send', exact: true }).click(); await p.locator('[data-enquiry-sent]').waitFor();
  ok(`${w}: a question is sent`, true);

  /* The website they paste. */
  await p.goto(`${B}/`, { waitUntil: 'domcontentloaded' });
  const paste = p.getByLabel('Your website address').first(), find = p.getByRole('button', { name: 'Find customers' }).first();
  await paste.waitFor(); await find.click();
  ok(`${w}: an empty box says what to do`, /Paste your website address first/.test(await p.locator('.fs-start [role=alert]').innerText()));
  await paste.fill('not a website'); await find.click();
  ok(`${w}: and words are not an address`, /does not look like a website/.test(await p.locator('.fs-start [role=alert]').innerText()));
  await paste.fill('brightsmile.test'); await paste.press('Enter');
  await p.waitForURL(/\/signup$/); await p.getByText(/Then we read brightsmile\.test/).waitFor();
  ok(`${w}: sign-up says what happens next, and the address is clean`, !new URL(p.url()).hash);
  if (w > 900) await p.locator('.au-finder-aside').waitFor(); await sleep(800);
  ok(`${w}: and sign-up sells nothing hidden either`, !/autopilot|facebook|tiktok|instagram/i.test(await p.locator('body').innerText())); await fits('signup');
  await p.goto(`${B}/login`, { waitUntil: 'domcontentloaded' }); await p.getByText(/Sign in and we read brightsmile\.test/).waitFor();
  await signIn(p, who.email);
  await p.waitForURL(/\?setup=/); await p.getByText('Bright Smile Supplies').first().waitFor();
  const mine = await api('client-setup.php', { token: who.T, accountId: who.A, action: 'list' });
  ok(`${w}: after signing in the set-up has started by itself, once, on that website`, mine.setups.length === 1 && /brightsmile\.test/.test(JSON.stringify(await api('client-setup.php', { token: who.T, accountId: who.A, action: 'get', id: mine.setups[0].id }))), mine);
  await fits('started');
  await p.goto(`${B}/`, { waitUntil: 'domcontentloaded' }); await p.waitForURL(/\?setup=/); await sleep(500);
  ok(`${w}: and does not start again`, (await api('client-setup.php', { token: who.T, accountId: who.A, action: 'list' })).setups.length === 1 && !(await p.evaluate(() => localStorage.getItem('pc_start_site'))));
  ok(`${w}: no page errors`, !errs.length, errs);
  await ctx.close();
};

const others = async () => {
  /* No website: the form that asks in words. */
  const who = await signUp('words@site.test', 'Hill');
  const a = await open(390);
  await a.p.goto(`${B}/`, { waitUntil: 'domcontentloaded' }); await a.p.getByRole('link', { name: /No website\?/ }).first().click(); await a.p.waitForURL(/\/signup$/);
  await a.p.goto(`${B}/login`, { waitUntil: 'domcontentloaded' }); await signIn(a.p, who.email);
  await a.p.locator('[data-field="setup.words"]').waitFor();
  ok('somebody without a website lands on the form that asks in words', !(await api('client-setup.php', { token: who.T, accountId: who.A, action: 'list' })).setups.length);
  /* What a made link can carry: an address, and nothing else. */
  await a.p.evaluate(() => localStorage.removeItem('pc_start_site'));
  for (const bad of ['javascript%3Aalert(1)', '%3Cimg%20src%3Dx%3E', 'https%3A%2F%2Fme%3Apw%40x.test', '%E0%A4%A']) { await a.p.goto(`${B}/login#start=${bad}`); await a.p.reload({ waitUntil: 'domcontentloaded' }); }
  ok('a link made up by somebody else carries nothing that is not a web address', !(await a.p.evaluate(() => localStorage.getItem('pc_start_site'))), await a.p.evaluate(() => localStorage.getItem('pc_start_site')));
  ok('no page errors there', !a.errs.length, a.errs); await a.ctx.close();
  /* The switch is off: the site that was there. */
  const c = await open(1280, true);
  await c.p.goto(`${B}/`, { waitUntil: 'domcontentloaded' }); await c.p.locator('.dc').first().waitFor();
  ok('with the classic layout the old home page is still there', !(await c.p.locator('.fs').count()));
  await c.p.goto(`${B}/pricing`, { waitUntil: 'domcontentloaded' }); await c.p.locator('#custom').waitFor();
  ok('and the old prices', !(await c.p.locator('.fs').count())); await c.ctx.close();
};

await Promise.all([visitor(390), visitor(1280)]);
await others();
await br.close();
console.log(`\n${pass} passed, ${fail} failed`);
stop(); process.exit(fail ? 1 : 0);
