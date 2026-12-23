/**
 * Vapi as the second AI voice provider, end to end against a real Worker, a
 * fresh D1 and a stand-in for Vapi's API (worker/src/lib/voiceVapi.ts,
 * routes/vapiWebhook.ts).
 *
 *   npm run test:vapi     (self-contained: wrangler :8876, Vapi stand-in :8899)
 *
 * What it proves:
 *   - only the install owner sets the Vapi key; it is never returned; the
 *     model is required (nothing assumed);
 *   - a voice agent becomes an assistant with recording OFF, the install's
 *     secret on its webhook, the agent's own prompt and tools, the owner's model;
 *   - a free US number / web test / outbound call are made by the server with
 *     the private key — the browser gets a room link, never a key;
 *   - the webhook refuses anything without the secret; assistant-request
 *     answers a live agent and politely refuses a draft (never silence);
 *   - the end-of-call report is read back from Vapi: the minutes, duration and
 *     transcript are Vapi's, not the report's claims, metered once per call;
 *   - a report about a call that is not ours records nothing;
 *   - take_message is saved for the workspace that owns the call;
 *   - another workspace reaches none of it.
 */
import { execSync, spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 8876, B = `http://localhost:${PORT}`, MOCK = 8899;
const persist = path.resolve('.wrangler-vapi');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`.slice(0, 500)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rawFetch = globalThis.fetch;
globalThis.fetch = async (u, init = {}) => {
  const headers = new Headers(init.headers); headers.set('Connection', 'close');
  for (let i = 0; ; i++) { try { return await rawFetch(u, { ...init, headers }); } catch (e) { if (i >= 2) throw e; await sleep(400); } }
};

/* ── The stand-in for api.vapi.ai: records what it is asked, answers like Vapi ── */
const seen = [];
const calls = new Map();
const KEY = '11111111-2222-3333-4444-555555555555';
const mock = http.createServer((req, res) => {
  let raw = ''; req.on('data', c => { raw += c; });
  req.on('end', () => {
    const body = raw ? JSON.parse(raw) : null;
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
    const send = (code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { message: 'Invalid Key' });
    if (req.method === 'GET' && req.url.startsWith('/assistant?')) return send(200, []);
    if (req.method === 'POST' && req.url === '/assistant') return send(201, { id: 'asst_1', ...body });
    if (req.method === 'PATCH' && req.url.startsWith('/assistant/')) return send(200, { id: req.url.split('/')[2], ...body });
    if (req.method === 'POST' && req.url === '/phone-number') return send(201, { id: 'pn_1', number: '+14155550100', ...body });
    if (req.method === 'POST' && req.url === '/call') {
      if (body.transport && body.transport.provider !== 'vapi.websocket') return send(400, { message: 'Need Either phoneNumberId Or phoneNumber' });
      if (body.transport) return send(201, { id: 'call_web', type: 'vapi.websocketCall', transport: { provider: 'vapi.websocket', websocketCallUrl: 'wss://api.vapi.ai/call_web/transport' } });
      return send(201, { id: 'call_out', type: 'outboundPhoneCall', status: 'queued' });
    }
    if (req.method === 'GET' && req.url.startsWith('/call/')) {
      const c = calls.get(decodeURIComponent(req.url.split('/')[2]));
      return c ? send(200, c) : send(404, { message: 'Not found' });
    }
    send(404, { message: `stand-in has no ${req.method} ${req.url}` });
  });
}).listen(MOCK);

fs.rmSync(persist, { recursive: true, force: true });
execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to ${persist}`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
const wr = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--inspector-port', '9376', '--persist-to', persist, '--var', `APP_ORIGIN:https://app.example.test`, '--var', `VAPI_BASE:http://localhost:${MOCK}`], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
const stop = () => { try { process.kill(-wr.pid, 'SIGTERM'); } catch { /* */ } mock.close(); };
process.on('exit', stop);
process.on('uncaughtException', e => { console.log('CRASH', String(e), '\n--- worker log ---\n', wlog.slice(-3000)); stop(); process.exit(1); });
process.on('unhandledRejection', e => { console.log('CRASH', String(e), '\n--- worker log ---\n', wlog.slice(-3000)); stop(); process.exit(1); });
for (let i = 0; i < 90; i++) { try { const r = await fetch(`${B}/api/data.php`, { method: 'POST', body: '{"action":"ping"}' }); if (r.ok) break; } catch { /* */ } await sleep(1000); }
let ipN = 1;
const api = (p, body, headers = {}) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.9.6.${ipN++ % 250}`, ...headers }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
const d1 = sql => JSON.parse(execSync(`npx wrangler d1 execute crmpro --local --persist-to ${persist} --json --command ${JSON.stringify(sql.replace(/\s+/g, ' '))}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0]?.results ?? [];

const PW = 'Sup3rSecret!23-vp';
const boot = await api('auth.php', { action: 'bootstrap', email: 'owner@vp.test', name: 'Install Owner', password: PW });
const O = { token: boot.token };
const reg = async (email, biz) => {
  await api('auth.php', { action: 'register', email, password: PW, name: 'Test Person', businessName: biz });
  const r = await api('auth.php', { action: 'login', email, password: PW });
  return { token: r.token, acct: r.user?.accountId, email };
};
const A = await reg('a@vp.test', 'Al Test Steel');
const Bz = await reg('b@vp.test', 'Other Co');
ok('the install owner and two workspaces', !!O.token && !!A.token && !!Bz.token && A.acct !== Bz.acct);
const pl = (who, action, extra = {}) => api('platform.php', { token: who.token, action, ...extra });
const vc = (who, action, extra = {}, acct = who.acct) => api('voice.php', { token: who.token, accountId: acct, action, ...extra });

console.log('\nThe owner sets up Vapi');
let r = await pl(A, 'vapi_save', { privateKey: KEY, model: 'google/some-model' });
ok('a workspace owner cannot set the install\'s Vapi key', !r.success && r.code === 'not_owner', r);
r = await pl(O, 'vapi_save', { privateKey: 'pk_public_looking', model: 'google/x' });
ok('a key that is not a private key is refused on its box', r.field === 'vapi.privateKey', r);
r = await pl(O, 'vapi_save', { privateKey: KEY, model: '' });
ok('the model is required — nothing assumed — on its box', r.field === 'vapi.model', r);
r = await pl(O, 'vapi_save', { privateKey: KEY, model: 'google/some-model' });
ok('saved', r.success, r);
r = await pl(O, 'vapi_get');
ok('the key is never returned, not even a tail', r.success && r.vapi.hasKey && r.vapi.model === 'google/some-model' && !JSON.stringify(r).includes(KEY.slice(-6)), r);
ok('…nor stored in the clear', !JSON.stringify(d1(`SELECT credentials FROM crm_install_providers WHERE kind = 'vapi'`)).includes(KEY));
r = await pl(O, 'vapi_check');
ok('Check with Vapi lists one assistant with the key and changes nothing', r.success && seen.at(-1).method === 'GET' && seen.at(-1).auth === `Bearer ${KEY}`, r);

console.log('\nA voice agent on Vapi');
const now = new Date().toISOString();
d1(`INSERT INTO crm_voice_agents (id, account_id, name, provider, greeting, transfer_to, status, created_at, updated_at) VALUES ('va-a', '${A.acct}', 'Ayesha', 'twilio', 'Assalam-o-Alaikum, Al Test Steel.', '+924211112222', 'draft', '${now}', '${now}')`);
r = await vc(Bz, 'vapi_sync', { id: 'va-a' }, A.acct);
ok('another workspace cannot prepare A\'s agent', !r.success && r.status === 403, r);
r = await vc(Bz, 'vapi_sync', { id: 'va-a' });
ok('…nor by naming A\'s agent in its own workspace', !r.success && !d1(`SELECT vapi_assistant_id FROM crm_voice_agents WHERE id = 'va-a'`)[0].vapi_assistant_id, r);
r = await vc(A, 'vapi_sync', { id: 'va-a' });
const made = seen.findLast(x => x.method === 'POST' && x.url === '/assistant')?.body ?? {};
ok('prepared on Vapi; the assistant id is kept', r.success && d1(`SELECT vapi_assistant_id FROM crm_voice_agents WHERE id = 'va-a'`)[0].vapi_assistant_id === 'asst_1', r);
ok('recording is OFF', made.artifactPlan?.recordingEnabled === false, made.artifactPlan);
ok('the owner\'s model, split as Vapi wants it', made.model?.provider === 'google' && made.model?.model === 'some-model', made.model);
ok('the agent\'s own prompt (the phone rules, Urdu or English) and greeting', /Speak the caller's language/.test(made.model?.messages?.[0]?.content ?? '') && made.firstMessage === 'Assalam-o-Alaikum, Al Test Steel. I am an AI assistant.');
ok('tools: hang up, take a message, and transfer to the agent\'s number', ['endCall', 'function', 'transferCall'].every(t => made.model?.tools?.some(x => x.type === t)) && made.model.tools.find(x => x.type === 'transferCall').destinations[0].number === '+924211112222', made.model?.tools);
ok('Urdu-capable transcription (Gladia, several languages)', made.transcriber?.provider === 'gladia' && made.transcriber.languageBehaviour === 'automatic multiple languages');
const SECRET = made.server?.headers?.['X-Vapi-Secret'] ?? '';
ok('the webhook is ours, with the install\'s secret', made.server?.url === 'https://app.example.test/api/vapi-webhook.php' && SECRET.length >= 32);
r = await vc(A, 'vapi_sync', { id: 'va-a' });
ok('preparing again updates the same assistant', r.success && seen.at(-1).method === 'PATCH' && seen.at(-1).url === '/assistant/asst_1');

r = await vc(A, 'vapi_free_number', { id: 'va-a', areaCode: '41' });
ok('a free number needs a three-digit US area code, on its box', r.field === 'vapiArea', r);
r = await vc(A, 'vapi_free_number', { id: 'va-a', areaCode: '415' });
const pn = seen.findLast(x => x.url === '/phone-number')?.body ?? {};
const ag = d1(`SELECT provider, phone_number, vapi_phone_number_id FROM crm_voice_agents WHERE id = 'va-a'`)[0];
ok('a free US number is added; the agent is now on Vapi', r.success && ag.provider === 'vapi' && ag.phone_number === '+14155550100' && ag.vapi_phone_number_id === 'pn_1', { r, ag });
ok('…with no assistant on the number, so Vapi asks us first, with the secret', !pn.assistantId && pn.server?.headers?.['X-Vapi-Secret'] === SECRET && pn.provider === 'vapi', pn);

console.log('\nCalls the server makes');
r = await vc(A, 'web_test', { id: 'va-a' });
const sessWeb = d1(`SELECT * FROM crm_voice_sessions WHERE provider_ref = 'call_web'`)[0];
const webReq = seen.findLast(x => x.url === '/call')?.body ?? {};
ok('the browser test: the server opens a web call and hands back only that call\'s socket', r.success && r.url === 'wss://api.vapi.ai/call_web/transport' && !JSON.stringify(r).includes(KEY), r);
ok('…capped at the minutes left (15 at most), tagged with the workspace and session', webReq.assistantOverrides?.maxDurationSeconds <= 900 && webReq.assistantOverrides?.metadata?.accountId === A.acct && sessWeb?.channel === 'web' && sessWeb.provider === 'vapi', webReq);
r = await vc(A, 'call', { id: 'va-a', to: '+15557778888' });
const outReq = seen.findLast(x => x.url === '/call')?.body ?? {};
ok('"Call me": placed by Vapi from the agent\'s number, no Google key or Twilio needed', r.success && outReq.phoneNumberId === 'pn_1' && outReq.customer?.number === '+15557778888' && outReq.assistantId === 'asst_1', { r, outReq });
r = await vc(A, 'call', { id: 'va-a', to: '12345' });
ok('a number that is not international is refused on its box', r.field === 'callTo', r);

console.log('\nThe webhook');
const hook = (message, secret = SECRET) => fetch(`${B}/api/vapi-webhook.php`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(secret ? { 'X-Vapi-Secret': secret } : {}) }, body: JSON.stringify({ message }) })
  .then(async x => ({ status: x.status, data: await x.json().catch(() => ({})) }));
let h = await hook({ type: 'assistant-request', call: { id: 'call_in', phoneNumberId: 'pn_1', customer: { number: '+15551230000' } } }, '');
ok('no secret: refused', h.status === 401);
h = await hook({ type: 'assistant-request', call: { id: 'call_in', phoneNumberId: 'pn_1', customer: { number: '+15551230000' } } }, 'x'.repeat(SECRET.length));
ok('a wrong secret: refused', h.status === 401);
h = await hook({ type: 'assistant-request', call: { id: 'call_in', phoneNumberId: 'pn_1', customer: { number: '+15551230000' } } });
ok('a draft agent does not answer — but the caller hears a polite goodbye, never silence', !h.data.assistantId && /Nobody can take your call/.test(h.data.assistant?.firstMessage ?? ''), h.data);
/* Made live the way the owner does it: the form's Save, which sends no provider. */
const sv = await fetch(`${B}/api/engagement.php`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: A.token, accountId: A.acct, action: 'save_voice_agent', record: { id: 'va-a', name: 'Ayesha', greeting: 'Assalam-o-Alaikum, Al Test Steel.', transferTo: '+924211112222', phoneNumber: '', status: 'live' } }) }).then(x => x.json());
const kept = d1(`SELECT provider, phone_number, status FROM crm_voice_agents WHERE id = 'va-a'`)[0];
ok('saving the form keeps the agent on Vapi with its number', sv.success && kept.status === 'live' && kept.provider === 'vapi' && kept.phone_number === '+14155550100', { sv, kept });
h = await hook({ type: 'assistant-request', call: { id: 'call_in', phoneNumberId: 'pn_1', customer: { number: '+15551230000' } } });
const sessIn = d1(`SELECT * FROM crm_voice_sessions WHERE provider_ref = 'call_in'`)[0];
ok('live: Vapi is told which assistant answers, and the call is logged', h.data.assistantId === 'asst_1' && sessIn?.direction === 'inbound' && sessIn.from_number === '+15551230000' && sessIn.provider === 'vapi', { d: h.data, sessIn });

/* Vapi's own record of the call — what the report is checked against. */
const t0 = Date.now() - 200_000;
calls.set('call_in', { id: 'call_in', type: 'inboundPhoneCall', assistantId: 'asst_1', phoneNumberId: 'pn_1', customer: { number: '+15551230000' },
  startedAt: new Date(t0).toISOString(), endedAt: new Date(t0 + 125_000).toISOString(), endedReason: 'customer-ended-call',
  artifact: { messages: [{ role: 'bot', message: 'Assalam-o-Alaikum, Al Test Steel.' }, { role: 'user', message: 'Shed ka rate kya hai?' }] } });
h = await hook({ type: 'end-of-call-report', call: { id: 'call_in', metadata: { accountId: Bz.acct } }, durationSeconds: 99999, endedReason: 'customer-ended-call' });
const done = d1(`SELECT * FROM crm_voice_sessions WHERE provider_ref = 'call_in'`)[0];
ok('the report is read back from Vapi: 125 s and 3 minutes, not the 99,999 it claimed', h.status === 200 && done.status === 'ended' && done.duration_s === 125 && done.metered_min === 3, done);
ok('…the transcript in the call log\'s words', done.transcript === 'Agent: Assalam-o-Alaikum, Al Test Steel.\nCaller: Shed ka rate kya hai?', done.transcript);
ok('…on the workspace that owns the assistant, whatever the metadata says', done.account_id === A.acct);
await hook({ type: 'end-of-call-report', call: { id: 'call_in' } });
const used = d1(`SELECT COUNT(*) AS n FROM crm_usage WHERE meter = 'voice_minutes' AND ref = '${A.acct}:call:call_in'`)[0]?.n;
ok('delivered again: still one call, metered once', used === 1 && d1(`SELECT COUNT(*) AS n FROM crm_engage_events WHERE ref_id = '${done.id}' AND kind = 'voice.call'`)[0].n === 1, used);
calls.set('call_x', { id: 'call_x', type: 'inboundPhoneCall', assistantId: 'asst_somebody_else', startedAt: new Date(t0).toISOString(), endedAt: new Date(t0 + 60_000).toISOString() });
h = await hook({ type: 'end-of-call-report', call: { id: 'call_x', metadata: { accountId: A.acct } } });
ok('a report about a call that is not ours records nothing', h.status === 200 && !d1(`SELECT id FROM crm_voice_sessions WHERE provider_ref = 'call_x'`).length);
h = await hook({ type: 'end-of-call-report', call: { id: 'call_unknown' } });
ok('a call Vapi does not know is not counted', h.status === 502 && !d1(`SELECT id FROM crm_voice_sessions WHERE provider_ref = 'call_unknown'`).length, h.status);

calls.set('call_live', { id: 'call_live', type: 'inboundPhoneCall', assistantId: 'asst_1', status: 'in-progress' });
h = await hook({ type: 'tool-calls', call: { id: 'call_live' }, toolCallList: [{ id: 'tc1', type: 'function', function: { name: 'take_message', arguments: { name: 'Bilal', phone: '+923001112222', message: 'Call me about a 60x100 shed' } } }, { id: 'tc2', type: 'function', function: { name: 'delete_everything', arguments: {} } }] });
ok('take_message is saved for the workspace that owns the call', h.data.results?.[0]?.toolCallId === 'tc1' && d1(`SELECT summary FROM crm_engage_events WHERE account_id = '${A.acct}' AND kind = 'voice.message'`)[0]?.summary.includes('60x100 shed'), h.data);
ok('…and an unknown tool does nothing', /not something/.test(h.data.results?.[1]?.result ?? ''));
h = await hook({ type: 'status-update', status: 'in-progress', call: { id: 'call_out' } });
ok('status updates move the call log', d1(`SELECT status FROM crm_voice_sessions WHERE provider_ref = 'call_out'`)[0]?.status === 'in-progress');

console.log('\nAnother workspace');
for (const act of ['vapi_sync', 'vapi_free_number', 'vapi_import_number', 'vapi_use_twilio', 'web_test']) {
  r = await vc(Bz, act, { id: 'va-a', areaCode: '415' }, A.acct);
  ok(`B cannot ${act} on A's agent`, !r.success && r.status === 403, r);
}
r = await vc(A, 'sessions', {});
ok('A\'s call log shows its Vapi calls with their provider', r.success && r.sessions.some(x => x.provider === 'vapi' && x.channel === 'web'), r.sessions?.slice(0, 2));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log(wlog.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
stop();
fs.rmSync(persist, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
