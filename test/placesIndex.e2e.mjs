/**
 * The worldwide business index in the real app: the packed files in a local R2
 * bucket, the real Worker, and AI Prospecting in a browser at 1280 and 390.
 *
 *   VITE_BASE=/ npm run build && npm run test:placesindex
 *
 * No Geoapify key is set and nothing here answers for it, so every business on
 * the screen came from the index. The rows are the invented ones in
 * worker/test/fixtures/places.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import pw from '/opt/node22/lib/node_modules/playwright/index.js';

const PORT = 8948, MOCK = 8888, INSPECT = 9348;
const B = `http://localhost:${PORT}`;
let fail = 0, pass = 0;
const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${String(d).slice(0, 700)}`}`); };
if (!fs.existsSync('dist/index.html')) { console.log('Build first: VITE_BASE=/ npm run build'); process.exit(2); }

/* DNS only: every domain takes mail. */
const mock = http.createServer((req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${MOCK}`);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(u.searchParams.get('type') === 'MX' ? { Status: 0, Answer: [{ type: 15, data: `10 mx.${u.searchParams.get('name')}.` }] } : { Status: 0, Answer: [] }));
});
await new Promise(r => mock.listen(MOCK, '127.0.0.1', r));

const persist = path.resolve('.wrangler-places');
fs.rmSync(persist, { recursive: true, force: true });
execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to ${persist}`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
const IDX = 'worker/test/fixtures/places/index';
for (const f of fs.readdirSync(IDX, { recursive: true }).map(String).filter(f => fs.statSync(`${IDX}/${f}`).isFile())) {
  execSync(`npx wrangler r2 object put crmpro-places/${f} --file ${IDX}/${f} --local --persist-to ${persist}`, { stdio: 'ignore' });
}
const wr = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--inspector-port', String(INSPECT), '--persist-to', persist,
  '--var', `APP_ORIGIN:${B}`, '--var', `DOH_BASE:http://127.0.0.1:${MOCK}/dns-query`], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
let br = null;
const stop = () => { try { process.kill(-wr.pid, 'SIGTERM'); } catch { /* gone */ } mock.close(); };
process.on('exit', stop);
process.on('uncaughtException', async e => { console.log(e); console.log(wlog.slice(-2000)); try { await br?.close(); } catch { /* */ } stop(); process.exit(1); });
for (let i = 0; i < 90; i++) { try { if ((await fetch(`${B}/api/data.php`, { method: 'POST', headers: { Connection: 'close' }, body: '{"action":"ping"}' })).ok) break; } catch { /* starting */ } await new Promise(r => setTimeout(r, 1000)); }
let ip = 1;
const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Connection: 'close', 'CF-Connecting-IP': `10.9.7.${ip++}` }, body: JSON.stringify(body) }).then(r => r.json());

const PW = 'Tq9!vX2#pLm7wZ-plc', CE = 'dana@places.test';
await api('auth.php', { action: 'bootstrap', email: 'owner@places.test', password: PW, name: 'Owner' });
const reg = await api('auth.php', { action: 'register', email: CE, password: PW, name: 'Dana', businessName: 'Bright Smile Supplies' });
const T = (await api('auth.php', { action: 'login', email: CE, password: PW })).token;
const who = { token: T, accountId: reg.user?.accountId, action: 'search', source: 'free' };

console.log('\nThe API');
const a = await api('prospects.php', { ...who, trade: 'dentists', place: 'Leeds' });
ok('the index answers, with no directory key set', a.success && a.prospects.length >= 60 && a.prospects.every(p => p.ref.startsWith('overture:') && p.email), JSON.stringify(a).slice(0, 500));
ok('…says how old the details are, where it looked and who to credit', a.asOf === '2026-01-01' && a.where === 'Leeds, England, United Kingdom' && /Overture/.test(a.attribution) && /OpenStreetMap/.test(a.attribution), JSON.stringify({ ...a, prospects: 0 }));
const b = await api('prospects.php', { ...who, trade: 'dentists', place: 'Leeds', pageToken: a.nextPageToken });
ok('the next page is the next businesses', b.success && b.prospects.length && !b.prospects.some(p => a.prospects.some(q => q.ref === p.ref)), JSON.stringify(b).slice(0, 300));
ok('a stranger cannot search on somebody else’s workspace', (await api('prospects.php', { ...who, token: 'nope', trade: 'dentists', place: 'Leeds' })).success !== true);

br = await pw.chromium.launch();
const errs = [];
fs.mkdirSync('test-results', { recursive: true });
for (const [width, height] of [[1280, 900], [390, 844]]) {
  console.log(`\n${width} wide`);
  const page = await (await br.newContext({ viewport: { width, height } })).newPage();
  await page.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
  page.on('pageerror', e => errs.push(`${width}: ${e}`));
  await page.goto(`${B}/login`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email or username').fill(CE);
  await page.getByLabel('Password', { exact: true }).fill(PW);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForTimeout(2500);
  await page.goto(`${B}/prospecting`, { waitUntil: 'networkidle' });
  const start = await page.innerText('body');
  ok('the page promises checking when asked, not a live search', !/searched live|freshly baked|never a stored list/i.test(start) && /checked the moment you ask/i.test(start), start.slice(0, 900));
  if (!(await page.getByLabel('Who to look for').count())) await page.getByRole('button', { name: 'Start a new search' }).first().click();
  await page.getByLabel('Who to look for').fill('dentists in Leeds');
  await page.keyboard.press('Enter');
  await page.getByText(/details as of/).first().waitFor({ timeout: 40_000 }).catch(() => {});
  await page.getByText(/Checked \d+ contacts/).first().waitFor({ timeout: 40_000 }).catch(() => {});
  const t = await page.innerText('body');
  ok('the businesses are on the screen', /Leeds Dental \d+/.test(t), t.slice(0, 900));
  ok('the log names the place searched and the date of the details', /in Leeds, England, United Kingdom · details as of/.test(t), t.match(/.{60}details as of.{30}/s)?.[0] ?? t.slice(0, 900));
  await page.screenshot({ path: `test-results/places-${width}.png` });
  if (width === 1280) {
    await page.locator('table input[type=checkbox]').nth(1).check();
    await page.getByRole('button', { name: /Save to|Add to (a )?(contact )?list|Contact list|Save/ }).first().click();
    await page.getByText(/Clause 3/).first().waitFor({ timeout: 8000 }).catch(() => {});
    const d = await page.innerText('body');
    ok('importing says what UK rules ask', /In the UK, companies can be emailed/.test(d) && /Clause 3/.test(d), d.slice(-900));
    await page.screenshot({ path: 'test-results/places-import.png' });
  }
  await page.getByRole('button', { name: 'Start a new search' }).first().click();
  await page.getByLabel('Who to look for').fill('plumbers in Leeds');
  await page.keyboard.press('Enter');
  await page.getByText('Old Pipes 1').first().waitFor({ timeout: 40_000 }).catch(() => {});
  const m = await page.innerText('body');
  ok('an address with a doubt says so', /May have closed/.test(m) && /Email from 2024/.test(m), m.slice(0, 1500));
  await page.getByText('May have closed').first().scrollIntoViewIfNeeded().catch(() => {});
  await page.screenshot({ path: `test-results/places-doubt-${width}.png` });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok('no sideways scroll', over <= 0, over);
}
ok('no page errors', !errs.length, errs.join(' | '));
await br.close(); stop();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
