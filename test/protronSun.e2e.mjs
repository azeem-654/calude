/**
 * Protron's sun dashboard in the real app (owner, 2026-12-24): the map is the
 * whole window with the menus over it; a business workspace is moved by mouse
 * and by arrows and is still there after a reload; its open screens stand in
 * one column in the workspace's own order; Talk live opens a floating window
 * that is pulled to any size, and never squeezes the app.
 *
 * Needs `VITE_BASE=/ npm run build` and `wrangler dev --local` on :8787. The
 * map's data is given here (no AI key, no finished business needed). With
 * GEMINI_BASE on a stand-in and a key saved, FAKE_LIVE=1 also checks that the
 * talk connects. SHOTS=<folder> keeps a picture of each step.
 */
import { execSync } from 'node:child_process';
import pw from '/opt/node22/lib/node_modules/playwright/index.js';

const B = process.env.BASE ?? 'http://localhost:8787', SHOTS = process.env.SHOTS;
for (let i = 0; i < 40; i++) { try { if ((await fetch(`${B}/login`)).ok) break; } catch { /* starting */ } await new Promise(r => setTimeout(r, 1000)); }
try { execSync('npx wrangler d1 execute crmpro --local --command "DELETE FROM crm_signup_attempts"', { stdio: 'ignore' }); } catch { /* a fresh database */ }
const post = async (u, d) => (await fetch(`${B}/api/${u}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) })).json();
const email = `sun${Date.now().toString(36)}@test.dev`;
const reg = await post('auth.php', { action: 'register', email, password: 'Sup3rSecret!23', name: 'Tester', businessName: 'Lone Star Roofing' });
if (!reg.success) { console.log('register failed', reg.error); process.exit(1); }
const token = reg.token, acct = reg.user.accountId;
if (process.env.FAKE_LIVE) await post('replies.php', { token, action: 'save_key', accountId: acct, apiKey: 'AIzaSyFakeKeyForLocalTest00000000000000', provider: 'gemini' });

const item = (id, name, path) => ({ id, name, metric: 'On', status: 'good', path });
const ws = (id, name) => ({ id, name, kind: 'Services', health: 80, pulse: 2, groups: [
  { service: 'autopilot', items: [item(`${id}-a`, 'AI Autopilot', '/autopilot')] },
  { service: 'prospecting', items: [item(`${id}-p`, 'AI Prospecting', '/prospecting')] },
  { service: 'contacts', items: [item(`${id}-c`, 'Contacts', '/contacts')] },
] });
const NETWORK = { workspaces: [ws('one', 'Duet Display'), ws('two', 'Smile Dental'), ws('three', 'Paws & Co')], services: [], updatedAt: new Date().toISOString() };

const b = await pw.chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const results = [];
const ok = (name, pass, detail) => { results.push(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`); console.log(results.at(-1)); };

const command = (p, d) => p.evaluate(d => window.dispatchEvent(new CustomEvent('pc-protron-sun', { detail: d })), d);
const rect = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, shown: r.width > 0 && getComputedStyle(e).display !== 'none' }; }, sel);
const near = (a, b, d = 3) => Math.abs(a - b) <= d;
const hits = (a, b) => a && b && a.shown && b.shown && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

async function run(width, height) {
  const W = `${width}px`;
  const shot = (p, n) => (SHOTS ? p.screenshot({ path: `${SHOTS}/sun-${width}-${n}.png` }) : null);
  const ctx = await b.newContext({ viewport: { width, height } });
  await ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
  await ctx.addInitScript(([t, a, e]) => {
    if (localStorage.getItem('crm_session')) return;
    localStorage.setItem('crm_session', JSON.stringify({ token: t, backend: 'php', user: { email: e, name: 'T', role: 'agency', accountId: a } }));
    localStorage.setItem('crm_active_account', a);
    localStorage.setItem('crm_subaccounts', JSON.stringify([{ id: a, name: 'Lone Star Roofing', plan: 'agency', status: 'active', price: 0 }]));
  }, [token, acct, email]);
  await ctx.route('**/api/network.php', r => r.fulfill({ json: { success: true, network: NETWORK, ...NETWORK } }));
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e).slice(0, 180)));
  await p.goto(`${B}/${width <= 760 ? '?full=1' : ''}`, { waitUntil: 'load' });
  await p.waitForSelector('.ps-tilt canvas', { timeout: 20_000 });
  await p.waitForTimeout(3500);

  const map = await rect(p, '.ps-tilt canvas');
  ok(`${W} the map is the whole window`, near(map.x, 0) && near(map.y, 0) && near(map.w, width) && near(map.h, height), map);
  const flow = await p.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]);
  ok(`${W} nothing scrolls sideways`, flow[0] <= 0, flow);
  const atMenu = await p.evaluate(() => { const h = document.querySelector('header'); const r = h.getBoundingClientRect(); return h.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); });
  ok(`${W} the top menu is over the map`, atMenu);
  const bug = await p.evaluate(() => { const e = [...document.querySelectorAll('button')].find(x => /Report a bug/.test(x.textContent) && x.getClientRects().length); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, shown: true }; });
  const [head, tools, ask, zoom, keys, rail] = await Promise.all(['header', '.ps-top', '.ps-ask', '.ps-zoom', '.ps-key-btn', '.icon-rail'].map(s => rect(p, s)));
  ok(`${W} the map's own controls are clear of the menu, the rail and each other`, !hits(head, { ...tools, y: tools.y + 0, h: 0 }) && !hits(ask, zoom) && !hits(ask, keys) && !hits(rail, ask) && !hits(rail, keys) && !hits(bug, ask) && !hits(bug, zoom) && ask.x >= 0 && ask.x + ask.w <= width && ask.y + ask.h <= height, { head, tools, ask, zoom, keys, rail, bug });
  ok(`${W} no docked panel, no side rail`, await p.evaluate(() => !document.documentElement.dataset.ptDock && !document.querySelector('.pt-rail')));
  await shot(p, '1-map');

  if (width > 760) {
    /* the workspace under the pointer gets the arrows; its frame is what they stand round */
    await command(p, { type: 'overview' }); await p.waitForTimeout(1800);
    let at = null;
    for (let y = 150; y < height - 130 && !at; y += 34) for (let x = 130; x < width - 60 && !at; x += 70) {
      await p.mouse.move(x, y);
      const r = await rect(p, '.ps-move');
      if (r?.shown) at = { ...r, name: await p.getAttribute('.ps-move', 'aria-label') };
    }
    ok(`${W} pointing at a workspace gives it four arrows`, !!at && await p.locator('.ps-move button').count() === 4, at);
    if (at) {
      await shot(p, '2-arrows');
      const mid = { x: at.x + at.w / 2, y: at.y + at.h / 2 };
      /* sideways, away from the sun: up and down can meet the window's edge or the ring, which it slides round */
      const v = mid.y < height / 2 ? 1 : -1, out = mid.x > width / 2 ? 1 : -1;
      await p.getByRole('button', { name: out > 0 ? /^Move .* right$/ : /^Move .* left$/ }).click(); await p.waitForTimeout(250);
      const by = await rect(p, '.ps-move');
      ok(`${W} an arrow moves it that way`, near(by.x, at.x + out * 70, 6) && near(by.y, at.y), { at, by });
      await p.keyboard.press(out > 0 ? 'ArrowLeft' : 'ArrowRight'); await p.waitForTimeout(250);
      const down = await rect(p, '.ps-move');
      ok(`${W} an arrow key moves it too, with a button still focused`, near(down.x, at.x, 6), { at, down });
      await p.mouse.move(mid.x, mid.y); await p.mouse.down();
      for (let i = 1; i <= 8; i++) await p.mouse.move(mid.x + out * i * 5, mid.y + v * i * 4);
      await p.mouse.up(); await p.waitForTimeout(300);
      let kept = await p.evaluate(a => JSON.parse(localStorage.getItem(`ps-places:${a}`) || 'null'), acct);
      const moved = await rect(p, '.ps-move');
      ok(`${W} dragged with the mouse, it stays where it was let go`, near(moved.x, down.x + out * 40, 8) && near(moved.y, down.y + v * 32, 14), { down, moved });
      ok(`${W} …opens nothing`, await p.locator('.ps-live-host').count() === 0);
      ok(`${W} …and offers the way back`, await p.getByRole('button', { name: 'Put back' }).isVisible());
      ok(`${W} …and is remembered`, !!kept && Object.keys(kept).length === 1, kept);
      await shot(p, '3-moved');
      for (let i = 0; i < 14; i++) await p.keyboard.press('ArrowUp');
      await p.waitForTimeout(300);
      ok(`${W} …walked past the edge, the map follows and the arrows stay`, (await rect(p, '.ps-move'))?.shown === true);
      await p.getByRole('button', { name: 'Put back' }).click(); await p.waitForTimeout(300);
      ok(`${W} …and Put back forgets the move`, (await p.evaluate(a => localStorage.getItem(`ps-places:${a}`), acct)) === '{}');
      await p.keyboard.press(v > 0 ? 'ArrowDown' : 'ArrowUp'); await p.waitForTimeout(300);
      kept = await p.evaluate(a => JSON.parse(localStorage.getItem(`ps-places:${a}`) || 'null'), acct);
      await p.reload({ waitUntil: 'load' }); await p.waitForSelector('.ps-tilt canvas'); await p.waitForTimeout(3200);
      const again = await p.evaluate(a => JSON.parse(localStorage.getItem(`ps-places:${a}`) || 'null'), acct);
      ok(`${W} …after a reload too`, JSON.stringify(again) === JSON.stringify(kept), { kept, again });
    }

    /* opened out of order, they stand in the workspace's order, one directly above the next */
    for (const i of ['one-c', 'one-a', 'one-p']) { await command(p, { type: 'openLive', workspaceId: 'one', itemId: i }); await p.waitForTimeout(500); }
    await p.waitForTimeout(2500);
    const cols = await p.evaluate(() => [...document.querySelectorAll('[data-live-item]')].map(e => { const r = e.getBoundingClientRect(); return { id: e.dataset.liveItem, x: r.x, y: r.y, w: r.width, h: r.height }; }).sort((a, b) => a.y - b.y));
    ok(`${W} three screens, in the workspace's order`, cols.map(c => c.id).join() === 'one-a,one-p,one-c', cols);
    ok(`${W} …in one line, right above each other`, cols.length === 3 && cols.every(c => near(c.x, cols[0].x)) && cols.slice(1).every((c, i) => { const gap = c.y - (cols[i].y + cols[i].h); return gap > 0 && gap < cols[i].h * 0.12; }), cols);
    ok(`${W} …all in view`, cols.every(c => c.y >= 0 && c.y + c.h <= height && c.x >= 0 && c.x + c.w <= width + 1), cols);
    ok(`${W} …each about twice as wide as tall`, cols.every(c => c.w / c.h > 1.6), cols);
    await shot(p, '4-stack');
    await command(p, { type: 'closeAllLive' }); await p.waitForTimeout(900);
  }

  /* Talk live: a window of its own, and the app keeps its width */
  await p.getByRole('button', { name: 'Talk live' }).first().click();
  const panel = p.getByRole('dialog', { name: /Protron, your AI Live Business Manager/ });
  await panel.waitFor({ timeout: 12_000 }).catch(() => undefined);
  await p.waitForTimeout(process.env.FAKE_LIVE ? 2500 : 900);
  const map2 = await rect(p, '.ps-tilt canvas'), win = await rect(p, '.pt-panel');
  ok(`${W} Talk live opens a window; the map keeps its size`, !!win?.shown && near(map2.w, width) && !(await p.evaluate(() => document.documentElement.dataset.ptDock)), { map2, win });
  if (process.env.FAKE_LIVE) ok(`${W} …and it connects and speaks`, /Hello, I am ready/.test(await panel.innerText().catch(() => '')), await panel.innerText().catch(() => ''));
  await shot(p, '5-talk');
  if (width > 760 && win) {
    const pull = async (way, dx, dy) => {
      const h = await rect(p, `.pt-pull[data-way="${way}"]`);
      const x = h.x + h.w / 2, y = h.y + h.h / 2;
      await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y + dy / 2); await p.mouse.move(x + dx, y + dy); await p.mouse.up(); await p.waitForTimeout(120);
      return rect(p, '.pt-panel');
    };
    const w1 = await pull('w', -120, 0);
    ok(`${W} pulled wider by its side, the other side stays`, near(w1.w, win.w + 120) && near(w1.x + w1.w, win.x + win.w) && near(w1.h, win.h), { win, w1 });
    const w2 = await pull('se', -60, 30);
    ok(`${W} …and by its corner, both ways`, near(w2.w, w1.w - 60) && near(w2.h, w1.h + 30) && near(w2.x, w1.x) && near(w2.y, w1.y), { w1, w2 });
    const w3 = await pull('nw', 900, 900);
    ok(`${W} …never smaller than it can be read`, w3.w >= 320 && w3.h >= 360, w3);
    await pull('nw', -260, -200);
    await shot(p, '6-pulled');
    /* the talk goes along to another screen, still floating */
    const big = await rect(p, '.pt-panel');
    await p.evaluate(() => { history.pushState({}, '', '/contacts'); dispatchEvent(new PopStateEvent('popstate')); });
    await p.waitForTimeout(1800);
    const there = await rect(p, '.pt-panel');
    ok(`${W} on another screen it is still a window, the same size`, !!there?.shown && near(there.w, big.w) && !(await p.evaluate(() => document.documentElement.dataset.ptDock)), { big, there });
    ok(`${W} …and the page scrolls again`, await p.evaluate(() => !document.documentElement.dataset.psSky && getComputedStyle(document.documentElement).overflowY !== 'hidden'));
    await shot(p, '7-elsewhere');
    await panel.getByRole('button', { name: 'Minimise Protron' }).click(); await p.waitForTimeout(400);
    ok(`${W} closed there, it is the thin rail, not the docked panel in its place`, await p.evaluate(() => document.documentElement.dataset.ptDock === 'rail' && !document.querySelector('.pt-panel:not([hidden])')));
  }
  ok(`${W} no page errors`, !errs.length, errs);
  await ctx.close();
}
const only = process.env.WIDTHS?.split(',').map(Number);
/* A first socket that dies without a word (the owner's own fault, December 2026) is tried again another way, and written down. */
async function cutLine() {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
  await ctx.addInitScript(([t, a, e]) => {
    localStorage.setItem('crm_session', JSON.stringify({ token: t, backend: 'php', user: { email: e, name: 'T', role: 'agency', accountId: a } }));
    localStorage.setItem('crm_active_account', a);
    /* The first live socket of the page never arrives. */
    const Real = window.WebSocket; let n = 0;
    window.WebSocket = new Proxy(Real, { construct: (T, args) => new T(/live\.php/.test(String(args[0])) && n++ === 0 ? 'ws://127.0.0.1:9/' : args[0]) });
  }, [token, acct, email]);
  const p = await ctx.newPage();
  const asked = [];
  p.on('request', r => { if (/live\.php/.test(r.url()) && r.method() === 'POST') asked.push(r.postDataJSON()); });
  await p.goto(`${B}/`, { waitUntil: 'load' });
  await p.waitForSelector('.ps-tilt canvas');
  await p.getByRole('button', { name: 'Talk live' }).first().click();
  const said = await p.getByText('Hello, I am ready').first().waitFor({ timeout: 20_000 }).then(() => true, () => false);
  ok('a first connection cut off is tried another way, and the talk starts', said && asked.filter(x => x.action === 'ticket').map(x => !!x.direct).join() === 'false,true', asked);
  ok('…and what the page saw is told to the server', asked.some(x => x.action === 'trouble' && /closed 1006 before it opened/.test(x.said)), asked);
  await ctx.close();
}
/* Stuck before it ever reaches us: the microphone question left unanswered, then refused. */
async function noMic(how) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
  await ctx.addInitScript(([t, a, e, how]) => {
    localStorage.setItem('crm_session', JSON.stringify({ token: t, backend: 'php', user: { email: e, name: 'T', role: 'agency', accountId: a } }));
    localStorage.setItem('crm_active_account', a);
    navigator.mediaDevices.getUserMedia = () => (how === 'waits' ? new Promise(() => {}) : Promise.reject(new DOMException('Permission denied', 'NotAllowedError')));
  }, [token, acct, email, how]);
  const p = await ctx.newPage();
  const asked = [];
  p.on('request', r => { if (/live\.php/.test(r.url()) && r.method() === 'POST') asked.push(r.postDataJSON()); });
  await p.goto(`${B}/`, { waitUntil: 'load' });
  await p.waitForSelector('.ps-tilt canvas');
  await p.getByRole('button', { name: 'Talk live' }).first().click();
  const words = how === 'waits' ? /Waiting for your microphone/ : /microphone is blocked/;
  const said = await p.getByText(words).first().waitFor({ timeout: 15_000 }).then(() => true, () => false);
  ok(`the microphone ${how}: the window says so, and does not say Live`, said && await p.locator('.pt-live-tag').count() === 0);
  ok('…and the server is told', asked.some(x => x.action === 'note' && /microphone/.test(x.said)), asked);
  await ctx.close();
}
if (!only) await Promise.all(['waits', 'is refused'].map(h => noMic(h).catch(e => ok(`the microphone ${h} ran to the end`, false, String(e).slice(0, 300)))));
if (process.env.FAKE_LIVE && !only) await cutLine().catch(e => ok('the cut line ran to the end', false, String(e).slice(0, 300)));
await Promise.all([[1440, 900], [1024, 768], [390, 844]].filter(([w]) => !only || only.includes(w)).map(([w, h]) => run(w, h).catch(e => ok(`${w}px ran to the end`, false, String(e).slice(0, 400)))));
await b.close();
const bad = results.filter(r => r.startsWith('FAIL')).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
