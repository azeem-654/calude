/**
 * The customer journey end to end: a real Worker and D1, with stand-ins for
 * Twilio (calls, conference, texts), Gemini (live voice, the notes) and
 * Stripe. `npm run test:calljourney:e2e` — self-contained.
 *
 * What it proves is our half: that each call is placed when it is due, with
 * the right TwiML, that the AI's tools do what they say and refuse what they
 * should, and that nothing is sent or paid twice. It is NOT proof that a real
 * phone rings or that Twilio really carries the owner's call on after the
 * customer hangs up; only a real call shows that.
 *
 * The scenarios are separate workspaces and run at the same time, so the
 * whole suite takes about as long as the longest. D1 takes minutes to build
 * on a slow disk: PC_CLEAN_DB may name a folder already migrated, which is
 * copied and never written to.
 */
import { execSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocket, WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT ?? 8890), MOCK = PORT + 1, B = `http://127.0.0.1:${PORT}`, SITE = 'https://calls.example';
const GATE = 'tester:gate-pass', SID = `AC${'a'.repeat(32)}`, TOKEN = 'twilio-test-token', WHSEC = 'whsec_test_123';
const persist = path.resolve(process.env.PC_TMP ?? '.', `.wrangler-calls-${PORT}`);
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else { fail++; } console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`}`.slice(0, 700)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 30_000, what = '') => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error(`waited ${ms / 1000}s for ${what}`); await sleep(150); } };

/* ── The stand-ins ── */
const hex = n => crypto.randomBytes(n).toString('hex');
const calls = [], texts = [], redirects = [], announced = [], checkouts = [], waiters = [];
let noted = {}, dropNext = '';
const companies = new Map(); // company → queue of AI sessions
const NOTE_WORDS = { owner: 'A new roof is 12000 dollars, starting 4 January 2027, 30 percent in advance.', customer: 'OK, 12000 dollars is fine.' };
const mock = http.createServer((req, res) => {
  let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
    const send = (o, s = 200) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    const u = new URL(req.url, 'http://x');
    const f = Object.fromEntries(new URLSearchParams(body));
    let m;
    if (u.pathname === `/2010-04-01/Accounts/${SID}/Calls.json`) {
      if (req.headers.authorization !== `Basic ${Buffer.from(`${SID}:${TOKEN}`).toString('base64')}`) return send({ message: 'Authenticate' }, 401);
      if (f.To === dropNext) { dropNext = ''; return req.socket.destroy(); }
      const c = { sid: `CA${hex(16)}`, to: f.To, from: f.From, twiml: f.Twiml, statusUrl: f.StatusCallback, at: Date.now(), taken: false };
      calls.push(c); return send({ sid: c.sid }, 201);
    }
    if ((m = u.pathname.match(/\/Calls\/(CA[0-9a-f]{32})\.json$/))) { redirects.push({ sid: m[1], twiml: f.Twiml, at: Date.now() }); return send({ sid: m[1] }); }
    if (u.pathname.endsWith('/Messages.json')) { texts.push({ to: f.To, body: f.Body }); return send({ sid: `SM${hex(16)}`, status: 'queued' }, 201); }
    if (/\/Conferences\/CF/.test(u.pathname)) { announced.push(f); return send({}); }
    if (u.pathname === '/v1/checkout/sessions') { const s = { id: `cs_test_${hex(8)}`, ...f }; checkouts.push(s); return send({ id: s.id, url: `https://checkout.stripe.test/${s.id}` }); }
    if (u.pathname === '/v1/account') return send({ id: 'acct_1', charges_enabled: true, business_profile: { name: 'Test' } });
    if (u.pathname.startsWith('/v1beta/models') && req.method === 'GET') return send({ models: [{ name: 'models/gemini-live-test', supportedGenerationMethods: ['bidiGenerateContent'] }, { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }] });
    if (u.pathname.includes(':generateContent')) {
      let parts = []; try { parts = JSON.parse(body).contents.flatMap(c => c.parts); } catch { /* */ }
      const said = parts.map(p => p.text || '').join('\n');
      const recs = [...said.matchAll(/Recording (\d+) \((owner|customer)\)/g)];
      let text;
      if (recs.length) { noted.audio = (noted.audio ?? 0) + parts.filter(p => p.inlineData || p.inline_data).length; text = JSON.stringify(recs.map(r => ({ i: Number(r[1]), text: NOTE_WORDS[r[2]] }))); }
      else { noted.prompts = (noted.prompts ?? 0) + 1; text = JSON.stringify({ work: 'New roof', price: 12000, price_words: 'OK, 12000 dollars is fine.', currency: 'USD', start_date: '2027-01-04', advance_percent: 30, next_step: 'Send the quotation', other: '' }); }
      return send({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5 } });
    }
    send({ error: { message: `no such thing ${req.method} ${u.pathname}` } }, 404);
  });
});
/* Node closes an idle connection after 5 s, just as the Worker picks it up again. */
mock.keepAliveTimeout = 120_000;
/* The live model: refuses the word "behavior" once, as an older model does, then does what the scenario says. */
let refusedBehavior = 0;
new WebSocketServer({ server: mock }).on('connection', ws => {
  const ai = { ws, system: '', tools: [], turns: [], answers: new Map(), n: 0,
    hears: t => ws.send(JSON.stringify({ serverContent: { inputTranscription: { text: t } } })),
    says: t => { ws.send(JSON.stringify({ serverContent: { outputTranscription: { text: t } } })); ws.send(JSON.stringify({ serverContent: { turnComplete: true } })); },
    tool: (name, args = {}) => new Promise((res, rej) => { const id = `f${++ai.n}`; const t = setTimeout(() => rej(new Error(`no answer to ${name}`)), 35_000); ai.answers.set(id, r => { clearTimeout(t); res(r); }); ws.send(JSON.stringify({ toolCall: { functionCalls: [{ id, name, args }] } })); }) };
  ws.on('message', raw => {
    const m = JSON.parse(String(raw));
    if (m.setup) {
      if (JSON.stringify(m.setup.tools).includes('"behavior"') && refusedBehavior < 1) { refusedBehavior++; return ws.close(1007, 'Unknown name "behavior"'); }
      ai.system = m.setup.systemInstruction.parts[0].text; ai.tools = m.setup.tools.flatMap(t => t.functionDeclarations.map(f => f.name));
      ws.send(JSON.stringify({ setupComplete: {} }));
      const co = [...companies.keys()].find(c => ai.system.includes(c));
      if (co) companies.get(co).push(ai);
    }
    if (m.clientContent) ai.turns.push(m.clientContent.turns[0].parts[0].text);
    for (const r of m.toolResponse?.functionResponses ?? []) ai.answers.get(r.id)?.(r.response);
  });
  ws.on('error', () => {});
});
await new Promise(r => mock.listen(MOCK, '127.0.0.1', r));

/* ── The Worker ── */
fs.rmSync(persist, { recursive: true, force: true });
if (process.env.PC_CLEAN_DB) fs.cpSync(process.env.PC_CLEAN_DB, persist, { recursive: true });
else execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to "${persist}"`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
const d1dir = path.join(persist, 'v3/d1/miniflare-D1DatabaseObject');
const file = fs.readdirSync(d1dir).filter(f => f.endsWith('.sqlite') && f !== 'metadata.sqlite').map(f => path.join(d1dir, f)).find(f => { const d = new DatabaseSync(f, { readOnly: true }); try { return d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'crm_call_jobs'").get(); } finally { d.close(); } });
const db = new DatabaseSync(file); db.exec('PRAGMA busy_timeout = 8000');
const all = (q, ...a) => db.prepare(q).all(...a), one = (q, ...a) => db.prepare(q).get(...a);
/* Read from the file, but write through wrangler: a second process writing locks the Worker out of its own database. */
let dbId = '';
const run = async (sql, ...params) => {
  const base = `${B}/cdn-cgi/local/explorer/api/d1/database`;
  dbId ||= (await fetch(base).then(r => r.json())).result.find(d => !/lead/i.test(JSON.stringify(d)))?.uuid;
  const r = await fetch(`${base}/${dbId}/raw`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sql, params }) }).then(x => x.json());
  if (!dbId || !r.success) throw new Error(`write (${dbId}): ${JSON.stringify(r.errors ?? r)}`);
};

const vars = { APP_ORIGIN: SITE, GEMINI_BASE: `http://127.0.0.1:${MOCK}`, TWILIO_BASE: `http://127.0.0.1:${MOCK}`, STRIPE_BASE: `http://127.0.0.1:${MOCK}`, AI_API_KEY: `AIzaCALLS${'x'.repeat(30)}`, STAGING_GATE: GATE };
/* Web phones are bound on testing only (env.staging), and running that environment would mean its database too: the plain configuration, with testing's line added. */
const cfg = path.resolve(`.wrangler-calls-${PORT}.jsonc`);
fs.writeFileSync(cfg, fs.readFileSync('wrangler.jsonc', 'utf8').replace(/^\{/m, '{ "durable_objects": { "bindings": [{ "name": "CALL_LINES", "class_name": "CallLine" }] }, "migrations": [{ "tag": "v1", "new_sqlite_classes": ["CallLine"] }],'));
const wr = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--config', cfg, '--local', '--ip', '127.0.0.1', '--port', String(PORT), '--inspector-port', String(PORT + 500), '--persist-to', persist, '--test-scheduled',
  ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
/* Only the tree this test started. */
const stop = () => { try { if (process.platform === 'win32') execSync(`taskkill /pid ${wr.pid} /T /F`, { stdio: 'ignore' }); else process.kill(-wr.pid, 'SIGTERM'); } catch { /* gone */ } fs.rmSync(cfg, { force: true }); };
const crash = e => { console.log('CRASH', e?.stack ?? String(e), '\n--- worker ---\n', wlog.split('\n').filter(l => !/ 20\d /.test(l)).slice(-40).join('\n')); stop(); process.exit(1); };
process.on('uncaughtException', crash); process.on('unhandledRejection', crash);

const lock = { Authorization: `Basic ${Buffer.from(GATE).toString('base64')}` };
let ip = 1;
const http1 = async (u, init) => { for (let i = 0; ; i++) { try { return await fetch(u, { ...init, headers: { Connection: 'close', ...init.headers } }); } catch (e) { if (i >= 2) throw e; await sleep(300); } } };
const api = (p, body, headers = lock) => http1(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.8.${(ip >> 8) & 255}.${ip++ & 255}`, ...headers }, body: JSON.stringify(body) }).then(async r => ({ http: r.status, ...await r.json().catch(() => ({})) }));
await until(async () => { try { return (await fetch(`${B}/api/data.php`, { method: 'POST', body: '{"action":"ping"}', headers: lock })).ok; } catch { return false; } }, 90_000, 'the Worker');

const sign = (url, form) => crypto.createHmac('sha1', TOKEN).update(url + Object.entries(form).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => k + v).join('')).digest('base64');
/** Twilio asks one of our addresses, given as it was written in the TwiML. */
const twilioPost = async (url, form, signature = sign(url, form)) => { const r = await http1(url.replace(SITE, B), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': signature }, body: new URLSearchParams(form).toString() }); return { status: r.status, text: await r.text() }; };
const plain = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const attr = (xml, tag, name) => plain(xml.match(new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`))?.[1] ?? '');

const PW = 'Sup3rSecret!23-calls';
await api('auth.php', { action: 'bootstrap', email: 'owner@calls.test', password: PW, name: 'Install Owner' });
const O = (await api('auth.php', { action: 'login', email: 'owner@calls.test', password: PW })).token;
await api('auth.php', { action: 'register', email: 'x@calls.test', password: PW, name: 'Stranger', businessName: 'Other Co' });
const X = await api('auth.php', { action: 'login', email: 'x@calls.test', password: PW });

/* A zone where it is the middle of the day now, and one where it is night: the calling hours are real here. */
const zoneAt = h => { const off = ((h - new Date().getUTCHours() + 36) % 24) - 12; return off === 0 ? 'Etc/UTC' : `Etc/GMT${off > 0 ? '-' : '+'}${Math.abs(off)}`; };
const DAY = zoneAt(14), NIGHT = zoneAt(2);

/* The cron: one minute's run after another, as Cloudflare does. */
let ticking = true;
const tick = (async () => { while (ticking) { void fetch(`${B}/__scheduled?cron=${encodeURIComponent('* * * * *')}`).catch(() => {}); for (let i = 0; i < 580 && ticking; i++) await sleep(100); } })();

let phoneN = 0;
class Shop {
  constructor(name) {
    this.acct = `acct-${name}`; this.company = `Company ${name} Ltd`; const n = String(++phoneN).padStart(2, '0');
    this.own = `+1555010${n}01`; this.cust = `+1555010${n}02`; this.line = `+1555010${n}09`;
    companies.set(this.company, []);
  }
  j(action, extra = {}, token = O) { return api('call-journey.php', { token, accountId: this.acct, action, ...extra }); }
  async open({ stripe = 'sk_' + 'test_abcdefghijklmnopqrstuvwx' } = {}) {
    const at = new Date().toISOString();
    await api('sms-send.php', { token: O, accountId: this.acct, action: 'save', accountSid: SID, authToken: TOKEN, from: this.line });
    await run('INSERT INTO crm_voice_agents (id, account_id, name, provider, phone_number, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', `voi-${this.acct}`, this.acct, 'Desk', 'twilio', this.line, 'live', at, at);
    if (stripe) {
      await api('storefront.php', { token: O, accountId: this.acct, action: 'save', provider: 'stripe', apiKey: stripe, webhookSecret: WHSEC, currency: 'USD' });
      await api('storefront.php', { token: O, accountId: this.acct, action: 'test' });
    }
    return this.j('settings_save', { settings: { company: this.company, services: 'Roofs', ownerName: 'Azeem', ownerPhone: this.own, ownerTimezone: DAY, voiceAgentId: `voi-${this.acct}`, currency: 'USD', advancePct: 30, validDays: 14 } });
  }
  demo(extra = {}) { return this.j('demo', { ownerPhone: this.own, ownerTimezone: DAY, name: 'Sara Khan', customerPhone: this.cust, customerTimezone: DAY, need: 'a new roof', agreed: true, textsOk: true, start: 'booking', ...extra }); }
  jobs(p = '') { return all('SELECT * FROM crm_call_jobs WHERE account_id = ? AND purpose LIKE ? ORDER BY due_at', this.acct, p || '%'); }
  /** Bring a waiting call forward, so a test does not wait out the real three minutes. */
  async due(purpose, inMs = 0) { const t = new Date(Date.now() + inMs).toISOString(); await run("UPDATE crm_call_jobs SET due_at = ?, try_at = ? WHERE account_id = ? AND purpose = ? AND status = 'waiting'", t, t, this.acct, purpose); return Date.parse(t); }
  next(to, ms = 25_000) { return until(() => { const c = calls.find(x => x.to === to && !x.taken); if (c) c.taken = true; return c; }, ms, `a call to ${to} (${this.acct})`).then(c => new Phone(this, c)); }
  steps() { return JSON.parse(one('SELECT steps FROM crm_journeys WHERE account_id = ? ORDER BY created_at DESC', this.acct).steps); }
  session(sid) { return one('SELECT * FROM crm_voice_sessions WHERE provider_ref = ?', sid); }
}

const openStream = (xml, callSid, sid = SID) => new Promise((res, rej) => {
  const s = new WebSocket(attr(xml, 'Stream', 'url').replace(SITE.replace('https', 'wss'), B.replace('http', 'ws')));
  s.closed = false; s.on('close', () => { s.closed = true; }); s.on('error', rej);
  s.on('open', () => { s.send(JSON.stringify({ event: 'connected' })); s.send(JSON.stringify({ event: 'start', streamSid: 'MZ1', start: { streamSid: 'MZ1', callSid, accountSid: sid, customParameters: { t: attr(xml, 'Parameter', 'value') } } })); res(s); });
});

/** A telephone that has been rung: answer it, and play out whatever TwiML the call is given. */
class Phone {
  constructor(shop, c) { this.shop = shop; this.c = c; this.sid = c.sid; this.xml = c.twiml; this.at = c.at; this.t0 = Date.now(); }
  async answer() { return this.stream(this.xml); }
  async stream(xml) { this.ws = await openStream(xml, this.sid); this.ai = await until(() => companies.get(this.shop.company).shift(), 20_000, 'the AI to join'); await until(() => this.ai.turns.length, 5_000, 'the opening'); return this.ai; }
  redirected(ms = 15_000) { return until(() => { const i = redirects.findIndex(r => r.sid === this.sid); return i >= 0 && redirects.splice(i, 1)[0].twiml; }, ms, 'new TwiML').then(x => { this.xml = x; return x; }); }
  async hangUp(status = 'completed') { try { this.ws?.close(); } catch { /* */ } const f = { CallSid: this.sid, CallStatus: status, CallDuration: String(Math.max(1, Math.round((Date.now() - this.t0) / 1000))) }; return twilioPost(this.c.statusUrl, f); }
}
const room = (xml, ev, sid, conf) => twilioPost(attr(xml, 'Conference', 'statusCallback'), { StatusCallbackEvent: ev, CallSid: sid, ConferenceSid: conf });

/** Owner alerted, says go ahead, waits; customer rung, says `yes`, joined. */
async function connect(s, { notes = true } = {}) {
  await s.due('owner_alert');
  const owner = await s.next(s.own);
  const oa = await owner.answer();
  oa.hears('Yes, go ahead.');
  await oa.tool('connect_now');
  const roomXml = await owner.redirected();
  const listenWs = await openStream(roomXml, owner.sid); const began = Date.now();
  const conf = `CF${hex(16)}`;
  await room(roomXml, 'participant-join', owner.sid, conf);
  const want = await s.due('customer_connect', 3_000);
  const cust = await s.next(s.cust);
  const ca = await cust.answer();
  ca.hears(notes ? 'Yes, that is fine.' : 'No notes please, but connect me.');
  const joined = await ca.tool('join_call', { notes_ok: notes });
  const custXml = await cust.redirected();
  await room(roomXml, 'participant-join', cust.sid, conf);
  return { owner, cust, oa, ca, roomXml, custXml, listenWs, began, conf, joined, want };
}
/** Speech on one track of the listening stream: a loud tone, then silence. */
const talk = (c, track) => { const at = Date.now() - c.began; for (let i = 0; i < 110; i++) { const loud = i < 60; const b = Buffer.alloc(160, 0xff); if (loud) for (let k = 0; k < 160; k++) b[k] = Math.sin((i * 160 + k) / 3) > 0 ? 0x9f : 0x1f; c.listenWs.send(JSON.stringify({ event: 'media', media: { track, timestamp: String(at + i * 20), payload: b.toString('base64') } })); } };

/* ── The scenarios ── */

async function whole() {
  const s = new Shop('whole'); const say = (n, c, d) => ok(`[whole] ${n}`, c, d);
  const st = await s.open(); say('set-up is saved and says what is ready', st.success && st.checks.find(c => c.key === 'pay').ok && st.checks.find(c => c.key === 'agent').ok, st);
  const locked = await api('call-journey.php', { token: O, accountId: s.acct, action: 'status' }, {}); say('the testing lock still covers the app’s own address', locked.http === 401 || locked.http === 403, locked);
  let r = await s.demo({ start: 'call' }); say('a demo starts with the booking call', r.success && !!r.id, r);
  const id = r.id;
  const intro = await s.next(s.cust); const ai = await intro.answer();
  say('the booking call says it is an AI and may offer only real times', /AI assistant at Company whole Ltd/.test(ai.system) && /Offer only free times you were given/.test(ai.system) && ai.tools.includes('book_slot'), ai.tools);
  const slots = await ai.tool('check_slots', { date: 'today' }); say('one real time, about five minutes away', slots.ok && slots.times.length === 1, slots);
  r = await ai.tool('book_slot', { date: slots.date, time: '03:00', name: 'Sara Khan' }); say('a time that was not offered is refused', r.ok === false && !one('SELECT 1 AS n FROM crm_bookings WHERE account_id = ?', s.acct), r);
  r = await ai.tool('book_slot', { date: slots.date, time: slots.times[0].time, name: 'Sara Khan', notes: 'A new roof', text_ok: true });
  say('the offered time is booked and confirmed by text', r.ok && /text message/.test(r.confirmation) && texts.some(t => t.to === s.cust && /booked for/.test(t.body)), r);
  const again = await ai.tool('book_slot', { date: slots.date, time: slots.times[0].time, name: 'Sara Khan' }); say('booking twice on one call is refused', again.ok === false && all('SELECT id FROM crm_bookings WHERE account_id = ?', s.acct).length === 1, again);
  const j = s.jobs(); const bookAt = Date.parse(one('SELECT booking_at FROM crm_journeys WHERE id = ?', id).booking_at);
  say('alert two minutes before, connection at the time', Date.parse(j.find(x => x.purpose === 'owner_alert').due_at) === bookAt - 120_000 && Date.parse(j.find(x => x.purpose === 'customer_connect').due_at) === bookAt, j);
  const booked = await s.next(s.own); const ba = await booked.answer(); say('the owner is told at once that somebody booked', /booked a call with you/.test(ba.system)); ba.hears('Thanks'); await booked.hangUp();
  await intro.hangUp();

  const c = await connect(s); say('the customer is rung at the exact second it is due', c.cust.at - c.want >= -50 && c.cust.at - c.want < 2_500, `${c.cust.at - c.want} ms`);
  say('the owner’s room has a listener on both tracks', /both_tracks/.test(c.roomXml) && /<Conference/.test(c.roomXml) && c.joined.ok, c.joined);
  say('both are in the same room', c.roomXml.match(/>(r-[0-9a-f]+)</)[1] === c.custXml.match(/>(r-[0-9a-f]+)</)?.[1]);
  await sleep(2_600); talk(c, 'inbound'); await sleep(1_500); talk(c, 'outbound'); await sleep(800);

  /* The customer hangs up: Twilio ends the owner's <Dial> and asks its action address. */
  await c.cust.hangUp(); c.listenWs.send(JSON.stringify({ event: 'stop' }));
  const actionUrl = attr(c.roomXml, 'Dial', 'action'); const f = { CallSid: c.owner.sid, CallStatus: 'in-progress', DialCallStatus: 'completed' };
  const bad = await twilioPost(actionUrl, f, 'bm90IHNpZ25lZA=='); say('an unsigned report is refused', bad.status === 403, bad.status);
  const back = await twilioPost(actionUrl, f); say('the owner’s call goes back to the AI', /<Stop><Stream name="notes"\/><\/Stop>/.test(back.text) && /<Connect>/.test(back.text), back.text);
  const twice = await twilioPost(actionUrl, f); say('and only once', !/<Connect>/.test(twice.text));
  c.owner.ws?.close(); const ra = await c.owner.stream(back.text);
  const reused = await openStream(back.text, c.owner.sid); await until(() => reused.closed, 5_000, 'a used token to be refused'); say('a stream token works once', true);
  const notes = await ra.tool('get_notes'); say('the read-back has the work, price, start and advance', notes.ok && /New roof for \$12,000/.test(notes.read_back) && /30% in advance, which is \$3,600/.test(notes.read_back) && /4 January/.test(notes.read_back) && !notes.missing.length, notes);
  r = await ra.tool('send_quotation'); say('nothing is sent without the owner’s words', r.ok === false && one('SELECT status FROM crm_service_quotes WHERE account_id = ?', s.acct).status === 'draft', r);
  ra.hears('Hmm, make it 12500.'); r = await ra.tool('update_quotation', { price: 12500 }); say('a correction is read back again', /\$12,500/.test(r.read_back) && /\$3,750/.test(r.read_back), r);
  r = await ra.tool('update_quotation', { price: 12000 });
  ra.hears('Yes, send it.'); r = await ra.tool('send_quotation'); say('a clear yes sends it', r.ok && /text message/.test(r.says), r);
  const q = one('SELECT * FROM crm_service_quotes WHERE account_id = ?', s.acct); const ap = JSON.parse(q.approval);
  say('who said yes, when and in what words is kept', /Yes, send it/.test(ap.words) && ap.via === 'call' && ap.who.includes(s.own) && !!ap.at, ap);
  await c.owner.hangUp();

  const v = await http1(`${B}/api/service-quote.php?t=${q.link_token}`, { headers: lock }).then(x => x.json()); say('the customer sees their quotation', v.success && v.quote.total === '$12,000' && v.quote.advance === '$3,600' && !('id' in v.quote), v);
  const t = q.link_token; const quote = (b) => api('service-quote.php', { t, ...b });
  say('it cannot be paid before it is accepted', !(await quote({ action: 'pay' })).success);
  r = await quote({ action: 'accept', name: '', agree: true }); say('accepting needs a name, and the refusal names the box', r.field === 'sv.name', r);
  r = await quote({ action: 'accept', name: 'Sara Khan', agree: true }); say('accepted', r.success && r.quote.status === 'accepted' && r.quote.payReady, r);
  r = await quote({ action: 'pay', amount: 1, advance_cents: 1 }); const ck = checkouts.at(-1);
  say('the payment is for the stored advance, whatever the browser says', r.success && ck['line_items[0][price_data][unit_amount]'] === '360000' && ck.success_url === `${SITE}/sq/${t}?paid=1`, { r, ck });
  await quote({ action: 'pay' }); say('asking again makes a fresh link for the same order', checkouts.at(-1).client_reference_id === ck.client_reference_id && all('SELECT id FROM crm_orders WHERE account_id = ?', s.acct).length === 1);
  const ev = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', data: { object: { id: ck.id, client_reference_id: ck.client_reference_id, payment_status: 'paid', amount_total: 360000, currency: 'usd', metadata: { orderId: ck.client_reference_id }, payment_intent: 'pi_1' } } });
  const hook = (secret) => { const ts = Math.floor(Date.now() / 1000); return http1(`${B}/api/storefront-webhook.php?ws=${s.acct}`, { method: 'POST', headers: { 'Stripe-Signature': `t=${ts},v1=${crypto.createHmac('sha256', secret).update(`${ts}.${ev}`).digest('hex')}` }, body: ev }).then(x => x.status); };
  say('a payment report signed by somebody else is refused', (await hook('whsec_wrong')) === 400 && !one('SELECT advance_paid_at FROM crm_service_quotes WHERE id = ?', q.id).advance_paid_at);
  await hook(WHSEC); const paidAt = one('SELECT advance_paid_at FROM crm_service_quotes WHERE id = ?', q.id).advance_paid_at; await sleep(20); await hook(WHSEC);
  const told = all("SELECT * FROM crm_engage_events WHERE account_id = ? AND summary LIKE '%Advance paid%'", s.acct).length;
  say('paid is recorded once though the report came twice', !!paidAt && one('SELECT advance_paid_at FROM crm_service_quotes WHERE id = ?', q.id).advance_paid_at === paidAt && told <= 1, { paidAt, told });
  say('the job is booked', one('SELECT status FROM crm_journeys WHERE id = ?', id).status === 'job booked');
  const mine = (await api('security.php', { token: O, action: 'export', accountId: s.acct })).export;
  say('downloading your data includes the calls, notes and quotation, and no page token', mine?.journeys?.length === 1 && mine.meetings?.[0]?.transcript && mine.service_quotes?.length === 1 && mine.voice_sessions?.length > 0 && !JSON.stringify(mine).includes(q.link_token), Object.keys(mine ?? {}));
  /* The same step without a processor: the owner's own word, never without how, and only once. */
  const paid = (how) => s.j('quote_paid', { id, quoteId: q.id, how });
  r = await paid('cash'); say('an advance already paid cannot be marked again', r.success === false, r);
  await run("UPDATE crm_service_quotes SET advance_paid_at = '' WHERE id = ?", q.id); await run("DELETE FROM crm_call_jobs WHERE quote_id = ? AND purpose LIKE 'arrival%'", q.id);
  r = await paid(''); say('how it was paid is asked for', r.field === 'sq.how', r);
  r = await paid('cheque'); const mk = one('SELECT advance_paid_at, send_note FROM crm_service_quotes WHERE id = ?', q.id);
  say('an advance paid another way books the job and plans the arrival calls', r.success && !!mk.advance_paid_at && /by cheque, by /.test(mk.send_note) && all("SELECT 1 FROM crm_call_jobs WHERE quote_id = ? AND purpose LIKE 'arrival%'", q.id).length === 2, { r, mk });
  say('every step so far is ticked', ['found', 'called', 'booked', 'connected', 'quoted', 'paid'].every(k => s.steps()[k]), s.steps());
  const os = s.session(c.owner.sid), cs = s.session(c.cust.sid);
  say('the two-person call is counted once', cs.joined_at && cs.metered_min <= 1 && os.metered_min >= 1, { owner: os.metered_min, cust: cs.metered_min });
  say('the whole conversation is on the owner’s call', /Back with the AI assistant/.test(os.transcript) && /Yes, send it/.test(os.transcript), os.transcript);
  const d = await s.j('get', { id }); say('the screen’s data holds the notes, transcript, quotation and yes', d.meeting.notes.price === 12000 && /Customer: OK, 12000/.test(d.meeting.transcript) && d.quotes[0].approval.words && d.calls.length === 4, { m: d.meeting, n: d.calls?.length });
  const pdf = await http1(`${B}/api/service-quote.php?t=${t}&pdf=1`, { headers: lock }); say('the PDF downloads', pdf.headers.get('content-type') === 'application/pdf' && (await pdf.text()).startsWith('%PDF'));
  r = await s.j('quote_save', { id, quoteId: q.id, quote: { title: 'x', lines: [{ item: 'x', qty: 1, price: 1 }] } }); say('an accepted quotation cannot be changed', !r.success, r);
  for (const [a, extra] of [['get', { id }], ['call_now', { id }], ['stop', { id }], ['quote_send', { id, quoteId: q.id, yes: true }], ['consent', { id, kind: 'marketing' }]]) { const own = await api('call-journey.php', { token: X.token, accountId: X.user.accountId, action: a, ...extra }); const direct = await s.j(a, extra, X.token); say(`a stranger cannot ${a}`, !own.success && !direct.success && direct.http === 403, { own, direct }); }
}

async function noNotes() {
  const s = new Shop('nonotes'); const say = (n, c, d) => ok(`[no notes] ${n}`, c, d);
  await s.open({ stripe: '' }); await s.demo({ textsOk: false });
  const before = noted.audio ?? 0;
  const c = await connect(s, { notes: false });
  say('they are connected without notes', c.joined.ok && /<Conference/.test(c.custXml));
  await until(() => c.listenWs.closed, 8_000, 'the listener to stop'); say('the listener is closed', true);
  await c.cust.hangUp();
  /* This time Twilio never asks the owner's action address: only the room reports the customer leaving. */
  await room(c.roomXml, 'participant-leave', c.cust.sid, c.conf);
  const xml = await c.owner.redirected(15_000); say('the fallback brings the owner back', /<Connect>/.test(xml));
  const ra = await c.owner.stream(xml);
  let r = await ra.tool('get_notes'); say('it says no notes were taken, and has no price', /did not agree to notes/.test(r.warning) && r.missing.includes('the price') && !r.read_back, r);
  ra.hears('Yes send it'); r = await ra.tool('send_quotation'); say('a quotation with no price is not sent', !r.ok && /no price/.test(r.says), r);
  r = await ra.tool('update_quotation', { work: 'Gutter repair', price: 800 }); say('the owner’s own figures are used', /Gutter repair for \$800/.test(r.read_back), r);
  ra.hears('Yes, send it'); r = await ra.tool('send_quotation'); say('nowhere to send it: said so, and it stays a draft', !r.ok && /not agreed to text/.test(r.says) && one('SELECT status FROM crm_service_quotes WHERE account_id = ?', s.acct).status === 'draft', r);
  say('no audio of that call went anywhere', one("SELECT transcript, notes FROM crm_meetings WHERE account_id = ?", s.acct).transcript === '', before);
  await c.owner.hangUp();
}

async function ownerFirst() {
  const s = new Shop('ownerfirst'); const say = (n, c, d) => ok(`[owner hangs up first] ${n}`, c, d);
  await s.open(); await s.demo();
  const c = await connect(s); await sleep(2_600); talk(c, 'outbound'); await sleep(500);
  c.listenWs.send(JSON.stringify({ event: 'stop' })); c.listenWs.close();
  const a = await twilioPost(attr(c.custXml, 'Dial', 'action'), { CallSid: c.cust.sid, CallStatus: 'in-progress' }); say('the customer hears a goodbye', /Thank you for your time/.test(a.text) && /<Hangup\/>/.test(a.text), a.text);
  const o = await twilioPost(attr(c.roomXml, 'Dial', 'action'), { CallSid: c.owner.sid, CallStatus: 'completed' }); say('nothing is said to a line that is gone', !/<Connect>/.test(o.text), o.text);
  await c.owner.hangUp(); await c.cust.hangUp();
  const q = await until(() => one("SELECT * FROM crm_service_quotes WHERE account_id = ? AND total_cents > 0", s.acct), 30_000, 'the draft');
  say('the draft quotation waits in the app, unsent', q.status === 'draft' && q.total_cents === 1_200_000, q);
}

async function nobody() {
  const s = new Shop('nobody'); const say = (n, c, d) => ok(`[no answer] ${n}`, c, d);
  await s.open(); await s.demo();
  dropNext = s.own; /* the line to Twilio drops as this call is placed */
  await s.due('owner_alert'); const owner = await s.next(s.own); say('a dropped connection to Twilio is tried once more', s.jobs('owner_alert')[0].attempts === 2, s.jobs()); const oa = await owner.answer();
  oa.hears('No, wait a moment'); let r = await oa.tool('connect_now'); say('“no, wait” does not connect', !r.ok, r);
  r = await oa.tool('connect_now'); say('nor does trying again without an answer', !r.ok, r);
  oa.hears('OK, go ahead'); r = await oa.tool('connect_now');
  say('a clear yes the second time does', r.ok, r); await owner.redirected();
  await s.due('customer_connect'); const cust = await s.next(s.cust); await cust.hangUp('no-answer');
  const xml = await owner.redirected(); const na = await owner.stream(xml); say('the owner is told, and offered another try', /did not answer|Nobody answered/i.test(na.system) && na.tools.includes('try_again'), na.system.slice(0, 500));
  r = await na.tool('try_again', { minutes: 10 }); const next = s.jobs('customer_connect').find(x => x.status === 'waiting');
  say('trying again moves both calls ten minutes on', r.ok && next && Math.abs(Date.parse(next.due_at) - Date.now() - 600_000) < 90_000, { r, next });
  await owner.hangUp();
  r = await s.j('stop', { id: one('SELECT id FROM crm_journeys WHERE account_id = ?', s.acct).id }); say('“stop all calls” cancels what is waiting', r.success && !s.jobs().some(x => x.status === 'waiting'), s.jobs());
}

async function voicemailAndNo() {
  const s = new Shop('voicemail'); const say = (n, c, d) => ok(`[voicemail, then no] ${n}`, c, d);
  await s.open(); await s.demo();
  await s.due('owner_alert'); let owner = await s.next(s.own); let oa = await owner.answer(); oa.hears('Yes'); await oa.tool('connect_now'); await owner.redirected();
  await s.due('customer_connect'); const cust = await s.next(s.cust); const ca = await cust.answer(); ca.hears('Please leave a message after the tone'); await ca.tool('voicemail_reached'); await ca.tool('end_call'); cust.ws.close(); await cust.hangUp();
  const na = await owner.stream(await owner.redirected()); say('voicemail is told as voicemail', /Voicemail/i.test(na.system), na.system.slice(0, 500));
  const r = await na.tool('try_again', {}); say('ten minutes when they do not say', r.ok, r); await owner.hangUp();
  await s.due('owner_alert'); owner = await s.next(s.own); oa = await owner.answer(); oa.hears('Cancel it please');
  const x = await oa.tool('cancel'); await owner.hangUp(); say('the owner can cancel: booking, calls and customer all told', x.ok && one('SELECT status FROM crm_bookings WHERE account_id = ?', s.acct).status === 'cancelled' && !s.jobs().some(y => y.status === 'waiting') && texts.some(t => t.to === s.cust && /cancelled/.test(t.body)), x);
}

async function gates() {
  const s = new Shop('gates'); const say = (n, c, d) => ok(`[who may be called] ${n}`, c, d);
  await s.open({ stripe: 'sk_' + 'live_abcdefghijklmnopqrstuvwx' });
  let r = await s.demo(); say('a demo is refused with a live payment key', !r.success && /live mode/.test(r.error), r);
  for (const [box, p] of [['cj.name', { name: '' }], ['cj.phone', { phone: '0300' }], ['cj.timezone', { timezone: '' }], ['cj.wording', { consents: ['marketing'], wording: '' }], ['cj.method', { consents: ['marketing'], method: '' }]]) { r = await s.j('save', { name: 'Lee', phone: s.cust, timezone: DAY, wording: 'I agree to calls by an AI assistant.', method: 'form', ...p }); say(`a refusal names its box: ${box}`, r.field === box, r); }
  const add = async (extra, phone) => (await s.j('save', { name: 'Lee', phone, timezone: DAY, ...extra })).id;
  const none = await add({}, '+15550199001'); r = await s.j('call_now', { id: none }); say('no consent, no call, and it says why', !r.success && /agree/i.test(r.error), r);
  const words = { consents: ['marketing'], wording: 'I agree to calls by an AI assistant.', method: 'Website form' };
  const night = await add({ ...words, timezone: NIGHT }, '+15550199002'); r = await s.j('call_now', { id: night }); say('not at night where they are', !r.success && /8|hours|21:00|9 pm/i.test(r.error), r);
  const only = await add({ ...words, consents: ['service'] }, '+15550199003'); r = await s.j('call_now', { id: only }); say('consent to service calls does not allow a sales call', !r.success, r);
  say('nothing was dialled for any of them', !calls.some(c => ['+15550199001', '+15550199002', '+15550199003'].includes(c.to)));
  const good = await add(words, s.cust); r = await s.j('call_now', { id: good }); say('with consent, in the day: called', r.success, r);
  const p = await s.next(s.cust); const ai = await p.answer();
  r = await ai.tool('check_slots', { date: 'tomorrow' }); say('no booking page: no invented times', !r.ok, r);
  await run("INSERT INTO crm_call_jobs (id, account_id, journey_id, purpose, person_id, to_number, due_at, try_at, unique_key, created_at, updated_at) VALUES ('job-later', ?, ?, 'customer_again', '', ?, '2027-05-01T10:00:00.000Z', '2027-05-01T10:00:00.000Z', 'later', ?, ?)", s.acct, good, s.cust, new Date().toISOString(), new Date().toISOString());
  r = await ai.tool('mark_do_not_call'); say('“do not call me” works at once and cancels what is waiting', r.ok && one("SELECT status FROM crm_call_jobs WHERE id = 'job-later'").status === 'cancelled' && !!one('SELECT 1 AS n FROM crm_rev_dnc WHERE account_id = ?', s.acct));
  await p.hangUp(); r = await s.j('call_now', { id: good }); say('and they are not called again', !r.success, r);
  /* Eleven minutes late. */
  const late = await add({ ...words }, '+15550199004'); const t = new Date(Date.now() - 11 * 60_000).toISOString(); const n1 = calls.length;
  await run("INSERT INTO crm_call_jobs (id, account_id, journey_id, purpose, person_id, to_number, due_at, try_at, unique_key, created_at, updated_at) VALUES ('job-late', ?, ?, 'customer_intro', '', '+15550199004', ?, ?, 'late', ?, ?)", s.acct, late, t, t, t, t);
  const j = await until(() => { const x = one("SELECT * FROM crm_call_jobs WHERE id = 'job-late'"); return x.status !== 'waiting' && x.status !== 'calling' && x; }, 20_000, 'the late call'); say('a call over ten minutes late is missed, not made', j.status === 'missed' && !calls.slice(n1).some(c => c.to === '+15550199004'), j);
}

/** A web phone: the page's half of routes/webPhone.ts, without the page. */
class Page {
  constructor(shop, link) { this.shop = shop; this.link = link.replace(SITE, B); this.got = []; this.bytes = 0; }
  async on() {
    this.ws = new WebSocket(this.link.replace('http', 'ws')); this.ws.binaryType = 'nodebuffer';
    this.ws.on('message', (d, bin) => { if (bin) { this.bytes += d.length; return; } const m = JSON.parse(String(d)); this.got.push(m); if (m.t === 'say') this.send({ t: 'said', sid: m.sid }); if (m.t === 'mark') this.send({ t: 'mark', sid: m.sid, name: m.name }); });
    await new Promise((res, rej) => { this.ws.on('open', res); this.ws.on('error', rej); }); await this.want('hello'); return this;
  }
  send(m) { this.ws.send(JSON.stringify(m)); }
  want(t, ms = 25_000, test = () => true) { return until(() => { const i = this.got.findIndex(m => m.t === t && test(m)); return i >= 0 && this.got.splice(i, 1)[0]; }, ms, `${t} on a web phone`); }
  async ai() { const a = await until(() => companies.get(this.shop.company).shift(), 20_000, 'the AI to join'); await until(() => a.turns.length, 5_000, 'the opening'); return a; }
  async answer() { const r = await this.want('ring'); this.sid = r.sid; this.send({ t: 'answer', sid: r.sid }); await this.want('live'); return this.ai(); }
  hangUp() { this.send({ t: 'hangup', sid: this.sid }); return this.want('ended'); }
  talk(ms) { for (let i = 0; i < ms / 20; i++) { const b = Buffer.alloc(160); for (let k = 0; k < 160; k++) b[k] = Math.sin((i * 160 + k) / 3) > 0 ? 0x9f : 0x1f; this.ws.send(b); } }
}

async function webPhones() {
  const s = new Shop('webphones'); const say = (n, c, d) => ok(`[web phones] ${n}`, c, d);
  await s.open(); const dialled = calls.length;
  let r = await s.demo({ line: 'web', ownerPhone: '', customerPhone: '', start: 'call' }); say('a rehearsal needs no telephone number', r.success, r);
  const id = r.id; let d = await s.j('get', { id });
  say('two private links, both off', d.phones && d.phones.owner.link !== d.phones.customer.link && !d.phones.owner.on && !d.phones.customer.on, d.phones);
  const pg = await http1(d.phones.customer.link.replace(SITE, B), { headers: {} }); const html = await pg.text();
  say('the page opens without the testing password', pg.status === 200 && /Switch on this phone/.test(html) && /nonce-/.test(pg.headers.get('content-security-policy')), pg.status);
  say('a wrong link opens nothing', (await http1(`${B}/api/web-phone.php?t=${'0'.repeat(32)}`, { headers: {} })).status === 404);
  r = await s.j('call_now', { id }); say('a phone that is off cannot be rung, and it says so', !r.success && /not switched on/.test(r.error), r);
  say('a try that rang nobody is not in the call log', all('SELECT id FROM crm_voice_sessions WHERE account_id = ?', s.acct).length === 0, all('SELECT status, outcome FROM crm_voice_sessions WHERE account_id = ?', s.acct));
  const cust = await new Page(s, d.phones.customer.link).on(), own = await new Page(s, d.phones.owner.link).on();
  d = await s.j('get', { id }); say('the screen sees both switched on', d.phones.owner.on && d.phones.customer.on, d.phones);

  /* Pressed again, or tried again by the queue the moment the page came on: one call either way. */
  await s.j('call_now', { id });
  let ai = await cust.answer(); say('by the same AI, with the same words', /AI assistant at Company webphones Ltd/.test(ai.system) && ai.tools.includes('book_slot'), ai.tools);
  ai.ws.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(9600, 40).toString('base64') } }] } } }));
  await until(() => cust.bytes > 500, 5_000, 'its voice'); say('its voice reaches the page', true);
  const slots = await ai.tool('check_slots', { date: 'today' }); r = await ai.tool('book_slot', { date: slots.date, time: slots.times[0].time, name: 'Sara Khan', text_ok: true }); say('a time is booked', r.ok, r);
  const sms = await cust.want('text'); say('the confirmation arrives on the page', /booked for/.test(sms.body), sms);
  await cust.hangUp();
  let oa = await own.answer(); say('the owner’s page is told of the booking', /booked a call with you/.test(oa.system)); await own.hangUp();

  await s.due('owner_alert'); oa = await own.answer(); oa.hears('Yes, go ahead.'); r = await oa.tool('connect_now'); say('the owner agrees and waits', r.ok, r);
  await own.want('room');
  await s.due('customer_connect', 1_000); const ca = await cust.answer(); ca.hears('Yes, that is fine.'); r = await ca.tool('join_call', { notes_ok: true }); say('the customer joins', r.ok, r);
  await own.want('room', 15_000, m => m.both); await cust.want('room', 15_000, m => m.both); say('both pages say they are together', true);
  const h0 = cust.bytes, o0 = own.bytes; own.talk(1_600); await sleep(1_800); cust.talk(1_600); await sleep(1_800);
  say('each hears the other', cust.bytes - h0 > 10_000 && own.bytes - o0 > 10_000, { c: cust.bytes - h0, o: own.bytes - o0 });
  await cust.hangUp(); const ra = await own.ai(); const notes = await ra.tool('get_notes'); say('the owner is back with the AI, and it read the notes', notes.ok && /\$12,000/.test(notes.read_back ?? ''), notes);
  ra.hears('Yes, send it.'); r = await ra.tool('send_quotation'); say('the quotation is sent', r.ok, r);
  const qt = await cust.want('text', 10_000, m => /quotation/.test(m.body)); say('and is on the customer’s page', /\/sq\/[0-9a-f]{32}/.test(qt.body), qt);
  await own.hangUp();

  const q = one('SELECT * FROM crm_service_quotes WHERE account_id = ?', s.acct);
  const fu = s.jobs('quote_followup'); say('three follow-ups wait: 1, 3 and 7 days', fu.length === 3 && fu.every(x => x.status === 'waiting') && [1, 3, 7].every((n, i) => Math.abs(Date.parse(fu[i].due_at) - Date.now() - n * 864e5) < 120_000), fu.map(x => x.due_at));
  r = await s.j('job_now', { id, jobId: fu[0].id }); say('a waiting call can be made now', r.success, r);
  ai = await cust.answer(); say('it asks about the quotation, and cannot change it', /sent you a quotation/.test(ai.system) && ai.tools.includes('quote_answer') && !ai.tools.includes('update_quotation'), ai.tools);
  ai.hears('Yes, it reached me.'); await sleep(200); ai.ws.close(1008, 'Operation is not implemented'); ai = await cust.ai();
  say('the AI’s line drops mid-call: another takes over, knowing what was said, and nobody is hung up on', /already under way/.test(ai.turns[0]) && /it reached me/.test(ai.turns[0]) && !cust.got.some(m => m.t === 'ended' && m.sid === cust.sid), ai.turns);
  ai.hears('Are you still there?'); await sleep(8500);
  say('an AI that says nothing for six seconds is asked again', ai.turns.some(t => /waiting for you/.test(t)), ai.turns);
  await sleep(6000); ai = await cust.ai();
  say('and still silent, it is replaced', /already under way/.test(ai.turns[0]) && !cust.got.some(m => m.t === 'ended' && m.sid === cust.sid), ai.turns);
  r = await ai.tool('quote_answer', { words: 'What roof do you use?', wants_owner: true }); say('their question goes to the owner', r.ok && !!one("SELECT 1 AS n FROM crm_engage_events WHERE account_id = ? AND summary LIKE '%What roof%'", s.acct), r);
  await cust.hangUp();
  const pub = b => api('service-quote.php', { t: q.link_token, ...b }, {});
  r = await pub({ action: 'accept', name: 'Sara Khan', agree: true }); say('the quotation opens and is accepted without the testing password', r.success, r);
  await until(() => s.jobs('quote_followup').every(x => x.status !== 'waiting'), 8_000, 'follow-ups to stop'); say('once accepted, nobody chases them', true);
  await pub({ action: 'pay' }); const ck = checkouts.findLast(c => c.success_url.includes(q.link_token));
  const ev = JSON.stringify({ id: 'evt_w', type: 'checkout.session.completed', data: { object: { id: ck.id, client_reference_id: ck.client_reference_id, payment_status: 'paid', amount_total: 360000, currency: 'usd', metadata: { orderId: ck.client_reference_id }, payment_intent: 'pi_w' } } }); const ts = Math.floor(Date.now() / 1000);
  await http1(`${B}/api/storefront-webhook.php?ws=${s.acct}`, { method: 'POST', headers: { 'Stripe-Signature': `t=${ts},v1=${crypto.createHmac('sha256', WHSEC).update(`${ts}.${ev}`).digest('hex')}` }, body: ev });
  const later = await until(() => { const l = ['arrival_day', 'arrival_hour', 'owner_job_done'].map(p => s.jobs(p)[0]); return l.every(Boolean) && l; }, 8_000, 'the calls around the job');
  say('paid: calls the day before, the hour before, and to the owner after', Date.parse(later[1].due_at) < Date.parse(later[2].due_at) && Date.parse(later[0].due_at) < Date.parse(later[1].due_at), later.map(x => x.due_at));
  await s.j('job_now', { id, jobId: later[0].id }); ai = await cust.answer(); say('the day-before call names the day of the work', /4 January/.test(ai.system), ai.system.slice(0, 600)); await cust.hangUp();
  await s.j('job_now', { id, jobId: later[2].id }); oa = await own.answer(); r = await oa.tool('job_finished', { finished: true, ask_review: true }); say('the owner says it is finished', r.ok, r); await own.hangUp();
  await until(() => s.jobs('customer_review').length, 8_000, 'the review call'); await s.due('customer_review'); ai = await cust.answer(); say('the customer is asked for a review', /review/i.test(ai.system)); await cust.hangUp();
  const m = s.jobs('customer_again')[0]; say('and a check-in waits a month ahead', m && Math.abs(Date.parse(m.due_at) - Date.now() - 30 * 864e5) < 1.5 * 864e5, m);
  r = await s.j('job_now', { id, jobId: m.id }); say('which needs their consent to sales calls', r.success || /agree/i.test(r.error), r);
  if (r.success) { ai = await cust.answer(); say('it asks for new work and referrals', /know anyone|referr|anyone else/i.test(ai.system), ai.system.slice(0, 900)); r = await ai.tool('save_referral', { name: 'Bilal', words: 'My cousin Bilal needs a roof' }); say('a referral reaches the owner', r.ok && !!one("SELECT 1 AS n FROM crm_engage_events WHERE account_id = ? AND summary LIKE '%Bilal%'", s.acct), r); await cust.hangUp(); }
  await sleep(300); cust.send({ t: 'call' }); await cust.want('ring', 10_000, x => x.out); await cust.want('live'); ai = await cust.ai(); say('the customer can ring the business', /Company webphones|AI assistant/.test(ai.system)); cust.sid = one("SELECT provider_ref FROM crm_voice_sessions WHERE account_id = ? AND direction = 'inbound' ORDER BY created_at DESC", s.acct).provider_ref; await cust.hangUp();
  await until(() => !one("SELECT 1 AS n FROM crm_voice_sessions WHERE account_id = ? AND ended_at IS NULL", s.acct), 10_000, 'calls to be closed').catch(() => {}); 
  say('every call is logged as a web phone, and no telephone was dialled', all('SELECT channel, provider FROM crm_voice_sessions WHERE account_id = ?', s.acct).every(x => x.channel === 'webphone' && x.provider === 'web') && calls.length >= dialled && !calls.some(c => c.from === s.line), calls.filter(c => c.from === s.line));
  own.ws.close(); cust.ws.close();
}

const started = Date.now();
const names = { webPhones, whole, noNotes, ownerFirst, nobody, voicemailAndNo, gates };
const only = (process.env.ONLY ?? '').split(',').filter(Boolean);
/* Three at a time: a local D1 on one disk is the bottleneck, and past that calls are late for the test's reasons, not ours. */
const todo = Object.entries(names).filter(([n]) => !only.length || only.includes(n));
const lane = async () => { for (let t; (t = todo.shift());) { const [n, f] = t; await f().catch(e => ok(`${n} ran to the end`, false, e.stack?.split('\n').slice(0, 3).join(' ') ?? String(e))); } };
await Promise.all([lane(), lane(), lane()]);
ticking = false; await tick;
ok('a model that refuses the word “behavior” is asked again without it', refusedBehavior === 1);
const errs = wlog.split('\n').filter(l => /Uncaught|\[calls\] tool|\[voice\] (?!upstream closed|no live)/.test(l)); ok('no errors in the Worker’s log', !errs.length, errs.slice(0, 5).join(' | '));
console.log(`\n${pass} passed, ${fail} failed, ${Math.round((Date.now() - started) / 1000)}s`);
if (fail && process.env.WLOG) fs.writeFileSync(process.env.WLOG, wlog);
db.close(); stop(); process.exit(fail ? 1 : 0);
