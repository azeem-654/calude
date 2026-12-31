/**
 * Talk live from the press to the voice, on a copy of the testing site: its
 * lock, its line (LiveLine), a real browser with a microphone, and a stand-in
 * for Google that speaks, listens, refuses, stalls and drops.
 *
 * Every scenario is a customer with an AI key of their own (the owner's
 * workspaces share theirs); the stand-in reads the scenario off the key, so
 * they run side by side. It ends with the site's
 * own check (worker/src/lib/liveCheck.ts), passing and failing.
 *
 * Self-contained: needs only `VITE_BASE=/ npm run build`. Makes no outbound
 * call. SHOTS=<folder> keeps pictures; ONLY=<scenario> runs one.
 */
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer } from 'ws';
import pw from '/opt/node22/lib/node_modules/playwright/index.js';

const PORT = Number(process.env.PORT ?? 8861), MOCK = PORT + 1, B = `http://localhost:${PORT}`, GATE = 'tester:mock-lock-pass', SHOTS = process.env.SHOTS;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms, what) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) { if (what) throw new Error(`waited ${ms} ms for ${what}`); return null; } await sleep(150); } };
const results = [];
const ok = (name, pass, detail = '') => { results.push(!!pass); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`); };

/* ── The stand-in for Google ── */
const tone = (sec, hz = 220) => { const a = new Int16Array(sec * 24_000); for (let i = 0; i < a.length; i++) a[i] = 9000 * Math.sin(2 * Math.PI * hz * i / 24_000); return Buffer.from(a.buffer).toString('base64'); };
const keyFor = s => `AIzaSC-${s}-${'x'.repeat(30)}`.slice(0, 39);
const scenarioOf = url => /AIzaSC-([a-z]+)-/.exec(url)?.[1] ?? 'pool';
const seen = {};   // scenario → what reached Google
const of = s => (seen[s] ??= { setups: [], sockets: [], audio: 0, interrupted: 0 });
let pool = 'refuses';
const mock = http.createServer((q, r) => {
  const s = scenarioOf(q.url + (q.headers['x-goog-api-key'] ?? ''));
  r.setHeader('Content-Type', 'application/json');
  if (q.method === 'GET') return r.end(JSON.stringify({ models: ['live-9', 'live-8'].map(n => ({ name: `models/gemini-${n}-${s}`, supportedGenerationMethods: ['bidiGenerateContent'] })) }));
  q.resume().on('end', () => r.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] }, finishReason: 'STOP' }] })));
});
mock.keepAliveTimeout = 120_000;
new WebSocketServer({ server: mock }).on('connection', (ws, req) => {
  const s = scenarioOf(req.url), me = of(s), mode = s === 'pool' ? pool : s;
  me.sockets.push(ws);
  let heard = 0, turn = 0, replied = false;
  const content = c => { if (ws.readyState === 1) ws.send(JSON.stringify({ serverContent: c })); };
  const speak = (words, sec) => { content({ modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: tone(sec) } }] } }); content({ outputTranscription: { text: words } }); content({ turnComplete: true }); };
  ws.on('error', () => {});
  ws.on('message', raw => {
    const m = JSON.parse(String(raw));
    if (m.setup) {
      const model = m.setup.model.replace('models/', '');
      me.setups.push(model);
      if (mode === 'refuses') return ws.close(1011, 'You exceeded your current quota');
      if (mode === 'oldmodel' && model.includes('live-9')) return ws.close(1007, 'voice not supported');
      if (mode === 'silent') return undefined;
      return ws.send(JSON.stringify({ setupComplete: {} }));
    }
    if (m.clientContent) {
      if (++turn > 1 || !m.clientContent.turnComplete) return undefined;
      speak('Hello, I am Protron. What shall we work on?', mode === 'interrupt' ? 8 : 1);
      if (mode === 'drops' && me.sockets.length === 1) setTimeout(() => ws.close(1011, 'internal error'), 1500);
      if (mode === 'goaway') setTimeout(() => ws.send(JSON.stringify({ goAway: { timeLeft: '50s' } })), 1000);
      return undefined;
    }
    if (m.realtimeInput?.audio) {
      me.audio++;
      const b = Buffer.from(m.realtimeInput.audio.data, 'base64');
      const loud = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)).some(v => Math.abs(v) > 1500);
      if (loud) heard++;
      if (mode === 'deaf' || replied || heard < 5) return;
      replied = true;
      if (mode === 'interrupt') { me.interrupted++; content({ interrupted: true }); }
      content({ inputTranscription: { text: 'Can you hear me?' } });
      setTimeout(() => speak('Yes, I can hear you clearly.', 1), 300);
    }
    return undefined;
  });
});
await new Promise(r => mock.listen(MOCK, '127.0.0.1', r));

/* ── The testing site ── */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-talk-')), persist = path.join(dir, 'state');
if (process.env.PC_CLEAN_DB) fs.cpSync(process.env.PC_CLEAN_DB, persist, { recursive: true });
else execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to "${persist}"`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
const d1dir = path.join(persist, 'v3/d1/miniflare-D1DatabaseObject');
const file = fs.readdirSync(d1dir).filter(f => f.endsWith('.sqlite') && f !== 'metadata.sqlite').map(f => path.join(d1dir, f)).find(f => { const d = new DatabaseSync(f, { readOnly: true }); try { return !!d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'crm_live_attempts'").get(); } finally { d.close(); } });
const db = new DatabaseSync(file, { readOnly: true }); db.exec('PRAGMA busy_timeout = 8000');
const rows = acct => db.prepare('SELECT * FROM crm_live_attempts WHERE account_id = ? ORDER BY created_at').all(acct);
/* The plain configuration with testing's line added: env.staging would bring its database too. */
const cfg = path.resolve(`.wrangler-talk-${PORT}.jsonc`);
fs.writeFileSync(cfg, fs.readFileSync('wrangler.jsonc', 'utf8').replace(/^\{/m, '{ "durable_objects": { "bindings": [{ "name": "LIVE_LINES", "class_name": "LiveLine" }] }, "migrations": [{ "tag": "v1", "new_sqlite_classes": ["LiveLine"] }],'));
const vars = { APP_ORIGIN: B, GEMINI_BASE: `http://127.0.0.1:${MOCK}`, AI_API_KEY: `AIzaPOOL${'x'.repeat(31)}`, STAGING_GATE: GATE };
const wr = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--config', cfg, '--local', '--port', String(PORT), '--inspector-port', String(PORT + 500), '--persist-to', persist, '--test-scheduled',
  ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
let over = false;
wr.on('exit', () => { if (over) return; console.log('\nThe local wrangler quit (its own fault, not the app\'s, unless the lines below say otherwise). Run this again.\n', wlog.slice(-1500)); fs.rmSync(cfg, { force: true }); process.exit(2); });
const stop = () => { over = true; try { process.kill(-wr.pid, 'SIGTERM'); } catch { /* gone */ } fs.rmSync(cfg, { force: true }); };   // only the tree this test started
const crash = e => { console.log('CRASH', e?.stack ?? String(e), '\n--- worker ---\n', wlog.split('\n').filter(l => !/ 20\d /.test(l)).slice(-30).join('\n')); stop(); process.exit(1); };
process.on('uncaughtException', crash); process.on('unhandledRejection', crash);

const lock = { Authorization: `Basic ${Buffer.from(GATE).toString('base64')}`, Connection: 'close' };
let ip = 1;
const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.9.0.${ip++}`, ...lock }, body: JSON.stringify(body) }).then(r => r.json());
await until(async () => { try { return (await fetch(`${B}/robots.txt`)).ok; } catch { return false; } }, 90_000, 'the Worker');
const PW = 'Sup3rSecret!23-talk', EMAIL = 'owner@talk.test';
await api('auth.php', { action: 'bootstrap', email: EMAIL, password: PW, name: 'Install Owner' });
const O = (await api('auth.php', { action: 'login', email: EMAIL, password: PW })).token;
if (!O) crash(new Error('no owner'));

/* ── A person at a browser ── */
const browser = await pw.chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
/* What reached the loudspeaker: chunks started, whether any had sound in it, and chunks cut off. */
const ears = () => {
  window.__ears = { started: 0, loud: 0, cut: 0, mics: [] };
  const start = AudioBufferSourceNode.prototype.start, halt = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.start = function (...a) { window.__ears.started++; if (this.buffer?.getChannelData(0).some(v => Math.abs(v) > 0.1)) window.__ears.loud++; return start.apply(this, a); };
  AudioBufferSourceNode.prototype.stop = function (...a) { window.__ears.cut++; return halt.apply(this, a); };
  const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async c => { const s = await get(c); window.__ears.mics.push(...s.getTracks()); return s; };
};
class Person {
  static async at(s, { width = 1280, height = 820, path: to = '/', before } = {}) {
    const me = new Person(); me.s = s;
    const email = `${s}@talk.test`;
    const reg = await api('auth.php', { action: 'register', email, password: PW, name: 'Sam Lee', businessName: `Shop ${s}` });
    if (!reg.success) throw new Error(`register: ${reg.error}`);
    me.acct = reg.user.accountId;
    await api('replies.php', { token: reg.token, action: 'save_key', accountId: me.acct, apiKey: keyFor(s), provider: 'gemini' });
    /* An address each: the lock takes ten tries from one. */
    me.ctx = await browser.newContext({ viewport: { width, height }, extraHTTPHeaders: { 'CF-Connecting-IP': `10.9.1.${ip++}` } });
    await me.ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
    await me.ctx.addInitScript(ears);
    const p = me.p = await me.ctx.newPage();
    me.errors = []; p.on('pageerror', e => me.errors.push(String(e)));
    /* The lock's own page, then the sign-in, as a person does. */
    await p.goto(`${B}/login`);
    await p.fill('#user', GATE.split(':')[0]); await p.fill('#password', GATE.split(':')[1]);
    await Promise.all([p.waitForNavigation(), p.keyboard.press('Enter')]);
    await p.evaluate(async ([email, password, acct]) => {
      const r = await fetch('/api/auth.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'login', email, password }) }).then(x => x.json());
      localStorage.setItem('crm_session', JSON.stringify({ token: r.token, backend: 'php', user: r.user }));
      localStorage.setItem('crm_active_account', acct);
    }, [email, PW, me.acct]);
    if (before) await before(p);
    await p.goto(`${B}${to}`);
    return me;
  }
  async press() { await this.p.getByRole('button', { name: 'Talk live' }).first().click({ timeout: 20_000 }).catch(async e => { await this.shot(`${this.s}-no-button`); throw e; }); }
  tag(ms = 20_000) { return this.p.locator('.pt-live-tag').first().waitFor({ timeout: ms }).then(() => true, () => false); }
  says(re, ms = 15_000) { return this.p.getByText(re).first().waitFor({ timeout: ms }).then(() => true, () => false); }
  ears() { return this.p.evaluate(() => ({ ...window.__ears, mics: window.__ears.mics.filter(t => t.readyState === 'live').length })); }
  row() { return rows(this.acct); }
  /** Nothing in flight: see where the scenarios are closed. */
  async quiet() { let last = Date.now(); const on = () => { last = Date.now(); }; this.p.on('request', on); this.p.on('requestfinished', on); await until(() => Date.now() - last > 900, 8000); this.p.off('request', on); this.p.off('requestfinished', on); }
  shot(n) { return SHOTS ? this.p.screenshot({ path: path.join(SHOTS, `talk-${n}.png`) }) : null; }
}

const scenarios = {
  async works() {
    const me = await Person.at('works');
    await me.press();
    ok('works: the window says Live once Google has answered', await me.tag());
    ok('works: Protron speaks, and it is sound, not silence', await until(async () => (await me.ears()).loud > 0, 10_000));
    ok('works: one microphone is open, not two', (await me.ears()).mics === 1, await me.ears());
    ok('works: its words are on screen', await me.says(/What shall we work on/));
    ok('works: the microphone reaches Google and is answered', await me.says(/I can hear you clearly/, 20_000), of('works').audio);
    await me.shot('works');
    const r = me.row();
    ok('works: one attempt, on the line, with the model that answered', r.length === 1 && r[0].via === 'line' && r[0].opened_at && r[0].ready_at && r[0].model.includes('live-9'), r);
    await me.quiet();
    await me.p.reload();
    ok('works: leaving ends it, on the record and at Google', await until(() => me.row()[0].why === 'page left' && of('works').sockets[0].readyState === 3, 10_000), me.row());
    return me;
  },
  async phone() {
    const me = await Person.at('phone', { width: 390 });
    /* A phone's home screen has no Talk live button: the app's own ways in send this. */
    await me.p.waitForLoadState('networkidle');
    await me.p.evaluate(() => window.dispatchEvent(new CustomEvent('pc-protron-open', { detail: { talk: true } })));
    ok('phone: it connects and speaks at 390 wide', await me.tag() && await until(async () => (await me.ears()).loud > 0, 10_000));
    ok('phone: nothing is wider than the screen', await me.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await me.shot('phone');
    return me;
  },
  async oldmodel() {
    const me = await Person.at('oldmodel');
    await me.press();
    ok('oldmodel: the newest model refuses, the next one answers', await me.tag() && me.row()[0].model.includes('live-8'), [of('oldmodel').setups, me.row()]);
    return me;
  },
  async interrupt() {
    const me = await Person.at('interrupt');
    await me.press(); await me.tag();
    ok('interrupt: speaking over Protron stops its voice at once', await until(async () => (await me.ears()).cut > 0, 15_000), await me.ears());
    ok('interrupt: no second listener starts behind the live one', (await me.ears()).mics === 1, await me.ears());
    ok('interrupt: and it answers what was said', await me.says(/I can hear you clearly/));
    return me;
  },
  async line() {
    /* The line itself is cut: the first socket dies before it opens. */
    const me = await Person.at('line', { before: async p => { let n = 0; await p.context().routeWebSocket(/api\/live\.php/, ws => { if (n++ === 0) ws.close({ code: 4000 }); else ws.connectToServer(); }); } });
    await me.press();
    ok('line: a cut line is tried again another way, by itself', await me.tag());
    const r = await until(() => { const x = me.row(); return x.length === 2 && x[1].ready_at && x[0].page_said ? x : null; }, 10_000) ?? me.row();
    ok('line: both tries are on the record, the first with what the page saw', r.length === 2 && r[0].via === 'line' && /closed/.test(r[0].page_said) && r[1].via === 'worker' && r[1].ready_at, r);
    return me;
  },
  async refuses() {
    const me = await Person.at('refuses');
    await me.press();
    ok('refuses: a used-up key is said in plain words, turn by turn goes on', await me.says(/turn by turn instead/, 25_000));
    ok('refuses: and it never says Live', await me.p.locator('.pt-live-tag').count() === 0);
    ok('refuses: Google\'s reason is on the record', /quota/.test(me.row()[0]?.why ?? ''), me.row());
    await me.shot('refuses');
    return me;
  },
  async silent() {
    const me = await Person.at('silent');
    await me.press();
    await sleep(3000);
    ok('silent: while Google says nothing the window says Connecting, not Live', await me.says(/Connecting/) && await me.p.locator('.pt-live-tag').count() === 0);
    ok('silent: it gives up by itself and says so', await me.says(/turn by turn instead/, 60_000), me.row());
    return me;
  },
  async drops() {
    const me = await Person.at('drops');
    await me.press(); await me.tag();
    ok('drops: Google hanging up mid-talk is reconnected once by itself', await until(() => me.row().length === 2 && me.row()[1].ready_at, 20_000) && await me.tag(), me.row());
    await me.p.getByRole('button', { name: 'Back to chat' }).click();
    ok('drops: the customer is told in plain words', await me.says(/connection dropped for a moment/));
    return me;
  },
  async goaway() {
    const me = await Person.at('goaway');
    await me.press(); await me.tag();
    await sleep(2500);
    ok('goaway: "time is nearly up" does not say it ended over a voice still on', await me.p.locator('.pt-live-tag').count() === 1 && !(await me.p.getByText(/conversation has ended/).count()));
    of('goaway').sockets[0].close(1000, 'time');
    ok('goaway: when Google does close, it says so and lets the microphone go', await me.says(/conversation (has )?ended/) && (await until(async () => (await me.ears()).mics === 0, 5000)), await me.ears());
    return me;
  },
  /* The owner's laptop (2026-12-24): 1340 x 550 inside the browser, building a business workspace while talking. */
  async laptop() {
    const me = await Person.at('laptop', { width: 1340, height: 550, path: '/autopilot' }), p = me.p;
    await p.getByRole('button', { name: /New business workspace|Start your first business workspace/i }).first().click({ timeout: 20_000 });
    const d = p.getByRole('dialog', { name: 'New business workspace' });
    await d.waitFor();
    const manual = d.getByRole('button', { name: /rather describe it myself/ });
    if (await manual.waitFor({ timeout: 4000 }).then(() => true, () => false)) await manual.click();
    const beside = await p.evaluate(() => { const [c, n] = ['.np-card', '.np-foot .wz-cta'].map(s => document.querySelector(s).getBoundingClientRect()), d = document.querySelector('.pt-panel[data-dock="1"], .pt-rail').getBoundingClientRect(); return { card: c.right, next: n.right, dock: d.left }; });
    ok('laptop: before the talk, the wizard stands beside the docked Protron, Next and all', beside.card <= beside.dock && beside.next <= beside.dock, beside);
    await me.shot('laptop-docked');
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('pc-protron-open', { detail: { talk: true } })));
    ok('laptop: the talk is a slim bar, and Live', await p.locator('.pt-bar .pt-live-tag').waitFor({ timeout: 20_000 }).then(() => true, () => false));
    /* Boxes on screen, and which of them the bar is over. */
    const over = () => p.evaluate(() => {
      const b = document.querySelector('.pt-panel').getBoundingClientRect(), main = document.querySelector('.np-main').getBoundingClientRect();
      const hit = [...document.querySelectorAll('.np-foot button, .np-head button')].filter(e => { const x = e.getBoundingClientRect(); return x.width && x.left < b.right && x.right > b.left && x.top < b.bottom && x.bottom > b.top; }).map(e => e.innerText.trim());
      return { hit, bar: [Math.round(b.width), Math.round(b.height)], intoWork: Math.round(main.bottom - b.top), work: Math.round(main.height), card: Math.round(document.querySelector('.np-card').getBoundingClientRect().height), wide: document.documentElement.scrollWidth <= innerWidth + 1 };
    });
    let o = await over();
    ok('laptop: the bar covers no button, and next to none of the work', !o.hit.length && o.bar[1] <= 76 && o.intoWork <= 14 && o.wide, o);
    ok('laptop: the work has at least 72% of the window\'s height', o.work >= 0.72 * 550 && o.card <= 550, o);
    await me.shot('laptop-describe');
    for (const [w, h] of [[1040, 560], [1280, 600], [1536, 700]]) {
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(250);
      const x = await over();
      ok(`laptop: clear of every button at ${w}x${h} too`, !x.hit.length && x.intoWork <= 14 && x.wide, x);
    }
    await p.setViewportSize({ width: 1340, height: 550 });
    await d.locator('textarea').first().fill('Find new customers for my coffee company in Virginia and book tasting appointments with cafes.');
    await d.locator('.np-foot .wz-cta').click();
    await p.waitForTimeout(700); await me.shot('laptop-understanding');
    await until(() => d.locator('.np-foot .wz-cta').isEnabled(), 40_000, 'the understanding');
    await me.shot('laptop-understood');
    await d.locator('.np-foot .wz-cta').click();
    await d.locator('.np-q').first().waitFor({ timeout: 15_000 });
    await p.waitForTimeout(600);
    o = await over();
    ok('laptop: the questions page is clear of it too', !o.hit.length && o.intoWork <= 14, o);
    ok('laptop: the page under it scrolls with the wheel', await p.evaluate(() => { const m = document.querySelector('.np-main'); return m.scrollHeight <= m.clientHeight; }) || await (async () => { await p.mouse.move(400, 300); await p.mouse.wheel(0, 200); await p.waitForTimeout(300); return p.evaluate(() => document.querySelector('.np-main').scrollTop > 0); })());
    await me.shot('laptop-questions');
    /* Moved by hand, and still there after the full window and back. */
    const at = () => p.locator('.pt-panel').boundingBox();
    const a = await at();
    await p.mouse.move(a.x + 120, a.y + 12); await p.mouse.down(); await p.mouse.move(a.x + 20, a.y - 200, { steps: 6 }); await p.mouse.up();
    const m = await at();
    ok('laptop: the bar is moved by dragging', Math.abs(m.x - (a.x - 100)) < 4 && Math.abs(m.y - (a.y - 212)) < 4, { a, m });
    await p.getByRole('button', { name: 'Open the full talk window' }).click();
    const w = await at();
    ok('laptop: the full window fits the screen, and the talk goes on', w.y >= 0 && w.y + w.height <= 550 && await p.locator('.pt-live-tag').count() === 1 && me.row().length === 1, w);
    ok('laptop: its name is not under its buttons', await p.evaluate(() => { const n = document.querySelector('.pt-title b'); const g = document.createRange(); g.selectNodeContents(n); return g.getBoundingClientRect().right <= document.querySelector('.pt-head-bar .pt-icon').getBoundingClientRect().left; }));
    await p.waitForTimeout(500); await me.shot('laptop-window');
    await p.getByRole('button', { name: 'Shrink to a slim bar' }).click();
    const back = await at();
    ok('laptop: back to the bar, where it was left', Math.abs(back.x - m.x) < 3 && Math.abs(back.y - m.y) < 3, { m, back });
    await p.getByRole('button', { name: 'End live talk' }).click();
    ok('laptop: End ends it', await until(() => me.row()[0].ended_at, 8000));
    return me;
  },
  async laptopmap() {
    const me = await Person.at('laptopmap', { width: 1340, height: 550 });
    await me.press();
    ok('laptopmap: on the map it is a slim bar as well', await me.p.locator('.pt-bar .pt-live-tag').waitFor({ timeout: 20_000 }).then(() => true, () => false));
    const o = await me.p.evaluate(() => { const [a, b] = ['.pt-bar', '.ps-ask'].map(s => document.querySelector(s).getBoundingClientRect()); return { bar: a.bottom, ask: b.top }; });
    ok('laptopmap: it stands above the ask bar', o.bar <= o.ask, o);
    await me.shot('laptop-map');
    return me;
  },
  async nomic() {
    const me = await Person.at('nomic', { before: p => p.context().addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')); }) });
    await me.press();
    ok('nomic: a blocked microphone is said, and recorded', await me.says(/microphone is blocked/) && await until(() => me.row()[0]?.via === 'page' && /refused/.test(me.row()[0].page_said), 5000), me.row());
    return me;
  },
};

const names = Object.keys(scenarios).filter(n => !process.env.ONLY || process.env.ONLY.split(',').includes(n));
/* Three browsers at a time: enough to be quick, few enough that a wait is never this machine's fault. */
const queue = [...names];
await Promise.all([1, 2, 3].map(async () => {
  for (let n = queue.shift(); n; n = queue.shift()) {
    try { const me = await scenarios[n](); ok(`${n}: no page errors`, !me.errors.length, me.errors.slice(0, 3));
      /* Local wrangler quits ("Network connection lost") when a browser leaves mid-request: quiet first, and closed only at the end. */
      await me.quiet(); await me.p.goto('about:blank'); }
    catch (e) { ok(`${n} ran to the end`, false, String(e).slice(0, 400)); }
  }
}));

if (!process.env.ONLY) {
  const socket = (t, headers = {}) => new Promise(r => { const q = http.request(`${B}/api/live.php?ticket=${t}`, { headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', ...headers } }); q.on('upgrade', (x, s) => { s.destroy(); r(101); }); q.on('response', x => { x.resume(); r(x.statusCode); }); q.on('error', () => r(0)); q.end(); });
  ok('lock: a made-up ticket opens nothing', await socket('0'.repeat(32)) === 403);
  ok('lock: no ticket does not pass the lock', await socket('') === 401);
  const t = await api('live.php', { action: 'ticket', token: O, accountId: 'acct-once', mode: 'assist' });
  ok('lock: a ticket opens once, and only once', await socket(t.ticket) === 101 && await socket(t.ticket) === 403);

  /* The site's own check: Google hears nothing first, so it fails and says at which step; then it passes. */
  const check = () => db.prepare("SELECT * FROM crm_live_attempts WHERE via = 'check' ORDER BY created_at").all();
  const tick = () => fetch(`${B}/__scheduled?cron=${encodeURIComponent('* * * * *')}`, { headers: lock }).catch(() => {});
  const real = Date.now();
  pool = 'deaf';
  void tick(); void tick();
  const failed = await until(() => check().find(c => c.ended_at), 60_000);
  ok('check: a Google that does not hear is a failure, named', failed?.why === 'Protron did not hear' && /spoke 1\.0 s/.test(failed.page_said), failed);
  ok('check: two ticks at once make one check', check().length === 1, check());
  await tick(); await sleep(1500);
  ok('check: it does not try again at once', check().length === 1);
  pool = 'talks';
  await fetch(`${B}/cdn-cgi/local/explorer/api/d1/database`).then(r => r.json()).then(async d => {
    const r = await fetch(`${B}/cdn-cgi/local/explorer/api/d1/database/${d.result.find(x => !/lead/i.test(JSON.stringify(x))).uuid}/raw`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sql: "UPDATE crm_live_attempts SET created_at = ? WHERE via = 'check'", params: [new Date(real - 6 * 60_000).toISOString()] }) }).then(x => x.json());
    if (!r.success) throw new Error(JSON.stringify(r).slice(0, 300));
  });
  void tick();
  const passed = await until(() => check().find(c => c.why === 'ok'), 60_000);
  ok('check: it speaks, hears itself and is answered, through the site\'s own address', passed && /^by address; spoke 1\.0 s .*heard “Can you hear me\?”; answered 1\.0 s/.test(passed.page_said), check());
  await tick(); await sleep(1500);
  ok('check: once passed it is not run again', check().length === 2, check().length);
}

await browser.close(); stop(); mock.close();
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
