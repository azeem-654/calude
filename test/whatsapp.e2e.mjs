/**
 * WhatsApp Business Platform, end to end against a real Worker and a fresh D1
 * (worker/src/routes/whatsapp.ts). Meta is played by this script: it signs
 * webhook bodies with the app secret the workspace saved, exactly as Meta
 * would (X-Hub-Signature-256, HMAC-SHA256 over the raw body).
 *
 *   VITE_BASE=/ npm run build   (not needed: API only)
 *   npm run test:whatsapp       (self-contained: wrangler :8871, fresh D1)
 *
 * What it proves:
 *   - the settings refuse what is missing on the box that is missing it, and
 *     never return the token or the app secret;
 *   - Meta's subscription check answers only a verify token a workspace holds;
 *   - a signed message becomes a contact, a WhatsApp thread in the Inbox and a
 *     deal on the chosen stage; Meta's retry of it changes nothing;
 *   - an unsigned or wrongly signed body does nothing; when two workspaces
 *     claim one number id, only the one whose secret signed it receives it;
 *   - STOP and "band karo" opt the number out, and nothing is then sent to it;
 *     only START from the number lifts that;
 *   - free text outside 24 hours, an unapproved template and a marketing
 *     template without a recorded opt-in are refused before Meta is called;
 *   - another workspace reads and changes none of it.
 */
import { execSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 8871, B = `http://localhost:${PORT}`;
const persist = path.resolve('.wrangler-whatsapp');
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`.slice(0, 500)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

fs.rmSync(persist, { recursive: true, force: true });
execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to ${persist}`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
const wr = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--inspector-port', '9371', '--persist-to', persist, '--var', `APP_ORIGIN:${B}`], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
const stop = () => { try { process.kill(-wr.pid, 'SIGTERM'); } catch { /* */ } };
process.on('exit', stop);
process.on('unhandledRejection', e => { console.log('CRASH', String(e), '\n--- worker log ---\n', wlog.slice(-3000)); stop(); process.exit(1); });
for (let i = 0; i < 90; i++) { try { const r = await fetch(`${B}/api/data.php`, { method: 'POST', body: '{"action":"ping"}' }); if (r.ok) break; } catch { /* */ } await sleep(1000); }
let ipN = 1;
const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.9.1.${ipN++ % 250}` }, body: JSON.stringify(body) }).then(r => r.json().catch(() => ({})));
const d1 = sql => JSON.parse(execSync(`npx wrangler d1 execute crmpro --local --persist-to ${persist} --json --command ${JSON.stringify(sql.replace(/\s+/g, ' '))}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0]?.results ?? [];

const reg = async (email, biz) => {
  await api('auth.php', { action: 'register', email, password: 'Sup3rSecret!23-wa', name: 'Test Person', businessName: biz });
  const r = await api('auth.php', { action: 'login', email, password: 'Sup3rSecret!23-wa' });
  return { token: r.token, acct: r.user?.accountId };
};
const A = await reg('a@wa.test', 'Al Test Steel');
const Bz = await reg('b@wa.test', 'Other Co');
ok('two workspaces signed in', !!A.token && !!Bz.token && A.acct !== Bz.acct, [A, Bz]);
const wa = (who, action, extra = {}) => api('whatsapp.php', { token: who.token, accountId: who.acct, action, ...extra });

/* A pipeline for deals, written the way the app syncs it. */
await api('data.php', { action: 'put', token: A.token, accountId: A.acct, key: 'crm_pipelines', value: JSON.stringify([{ id: 'p1', name: 'Construction enquiries', stages: [{ id: 's1', name: 'New', color: '#6366f1', deals: [] }] }]) });

console.log('\nSettings');
let r = await wa(A, 'config_save', { phoneNumberId: 'abc' });
ok('a phone number id that is not digits is refused on its box', r.field === 'wa.phoneNumberId', r);
r = await wa(A, 'config_save', { phoneNumberId: '1234567890' });
ok('a first connection without a token is refused on its box', r.field === 'wa.accessToken', r);
r = await wa(A, 'config_save', { phoneNumberId: '1234567890', accessToken: 'EAAG-test-token' });
ok('…and without the app secret, on its box', r.field === 'wa.appSecret', r);
const SECRET_A = 'app-secret-of-a';
r = await wa(A, 'config_save', { phoneNumberId: '1234567890', wabaId: '99887766', accessToken: 'EAAG-test-token', appSecret: SECRET_A, pipelineId: 'p1', stageId: 's1' });
ok('saved with a verify token', r.success && /^pcwa_/.test(r.verifyToken), r);
const VERIFY = r.verifyToken;
r = await wa(A, 'config_get');
const blob = JSON.stringify(r);
ok('the token and the secret are never returned', r.config?.hasToken && r.config?.hasSecret && !blob.includes('EAAG-test-token') && !blob.includes(SECRET_A), blob.slice(0, 300));
ok('…nor stored in the clear', !JSON.stringify(d1(`SELECT access_token, app_secret FROM crm_whatsapp_config WHERE account_id = '${A.acct}'`)).includes('EAAG-test-token'));
ok('the webhook address is shown', r.webhookUrl === `${B}/api/whatsapp-webhook.php`, r.webhookUrl);
r = await wa(A, 'config_save', { phoneNumberId: '1234567890', wabaId: '99887766', pipelineId: 'p1', stageId: 's1' });
ok('a blank token and secret keep the stored ones', r.success && d1(`SELECT access_token FROM crm_whatsapp_config WHERE account_id = '${A.acct}'`)[0]?.access_token?.length > 20, r);

console.log("\nMeta's subscription check");
let g = await fetch(`${B}/api/whatsapp-webhook.php?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=4242`);
ok('the right verify token gets the challenge back', g.status === 200 && await g.text() === '4242');
g = await fetch(`${B}/api/whatsapp-webhook.php?hub.mode=subscribe&hub.verify_token=pcwa_wrong&hub.challenge=4242`);
ok('a wrong one is refused', g.status === 403);

console.log('\nMessages in');
const msg = (id, from, text, name = 'Imran Khan', number = '1234567890') => ({
  object: 'whatsapp_business_account',
  entry: [{ id: '99887766', changes: [{ field: 'messages', value: {
    messaging_product: 'whatsapp', metadata: { display_phone_number: '15550001111', phone_number_id: number },
    contacts: [{ profile: { name }, wa_id: from }],
    messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }],
  } }] }],
});
const post = (payload, secret) => {
  const raw = JSON.stringify(payload);
  const headers = { 'Content-Type': 'application/json' };
  if (secret) headers['X-Hub-Signature-256'] = `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;
  /* One retry on a dropped connection: Node may reuse a keep-alive socket the
     local server has already closed. A real failure fails twice. */
  const once = () => fetch(`${B}/api/whatsapp-webhook.php`, { method: 'POST', headers: { ...headers, Connection: 'close' }, body: raw }).then(async x => ({ status: x.status, data: await x.json().catch(() => ({})) }));
  return once().catch(() => sleep(300).then(once)).catch(e => { console.log('POST FAILED', String(e.cause ?? e)); return { status: 0, data: {} }; });
};
const FROM = '923001234567';
let p = await post(msg('wamid.1', FROM, 'Assalam o alaikum, 60 x 100 shed chahiye Lahore mein'), SECRET_A);
ok('a signed message is taken', p.status === 200 && p.data.handled === 1, p);
const contacts = () => JSON.parse(d1(`SELECT v FROM crm_data WHERE account_id = '${A.acct}' AND k = 'crm_contacts'`)[0]?.v || '[]');
const threads = () => JSON.parse(d1(`SELECT v FROM crm_data WHERE account_id = '${A.acct}' AND k = 'crm_conversations'`)[0]?.v || '[]');
const deals = () => JSON.parse(d1(`SELECT v FROM crm_data WHERE account_id = '${A.acct}' AND k = 'crm_pipelines'`)[0]?.v || '[]')[0]?.stages[0]?.deals ?? [];
ok('…the sender is a contact with their WhatsApp name and number', contacts().some(c => c.name === 'Imran Khan' && c.phone === `+${FROM}` && c.tags.includes('whatsapp')), contacts());
ok('…the message is a WhatsApp thread in the Inbox, unread', threads().some(t => t.id === `wa-${FROM}` && t.channel === 'whatsapp' && t.unread === 1 && t.messages[0].content.includes('shed')), threads());
ok('…and a deal on the chosen stage', deals().length === 1 && deals()[0].contactName === 'Imran Khan', deals());
ok('…writing first allows replies, not marketing', d1(`SELECT status FROM crm_whatsapp_consent WHERE account_id = '${A.acct}' AND phone = '${FROM}'`)[0]?.status === 'replies');
p = await post(msg('wamid.1', FROM, 'Assalam o alaikum, 60 x 100 shed chahiye Lahore mein'), SECRET_A);
ok("Meta's retry is answered 200", p.status === 200, p);
ok("Meta's retry of the same message changes nothing", threads().find(t => t.id === `wa-${FROM}`)?.messages.length === 1 && contacts().length === 1 && deals().length === 1);
p = await post(msg('wamid.2', FROM, 'Price batain'), SECRET_A);
ok('a second message joins the same thread and opens no second deal', threads().find(t => t.id === `wa-${FROM}`)?.messages.length === 2 && deals().length === 1);

console.log('\nSignatures');
p = await post(msg('wamid.x1', '923009999999', 'forged'), null);
ok('an unsigned body is refused', p.status === 401);
p = await post(msg('wamid.x2', '923009999999', 'forged'), 'not-the-secret');
ok('a body signed with another secret does nothing', p.status === 200 && p.data.handled === 0 && !contacts().some(c => c.phone === '+923009999999'), p);
/* B claims the same number id with its own secret: A's signed message still reaches only A. */
await wa(Bz, 'config_save', { phoneNumberId: '1234567890', accessToken: 'EAAG-b', appSecret: 'secret-of-b' });
p = await post(msg('wamid.3', '923005555555', 'Hello from a new client'), SECRET_A);
ok("two claimants: the message goes to the workspace whose secret signed it", contacts().some(c => c.phone === '+923005555555')
  && !d1(`SELECT v FROM crm_data WHERE account_id = '${Bz.acct}' AND k = 'crm_contacts'`)[0]?.v?.includes('923005555555'), p);

console.log('\nSending');
r = await wa(A, 'send', { to: FROM, text: 'Thank you' });
ok('nothing is sent before the connection is checked with Meta', r.code === 'not_verified', r);
d1(`UPDATE crm_whatsapp_config SET verified_at = '2026-12-12T00:00:00Z' WHERE account_id = '${A.acct}'`);
r = await wa(A, 'send', { to: '923001112222', text: 'Hello' });
ok('free text to a number that never wrote is refused (outside 24 hours)', r.code === 'outside_window' && r.field === 'wa.text', r);
r = await wa(A, 'send', { to: FROM, text: '' });
ok('an empty message is refused on its box', r.field === 'wa.text', r);
d1(`INSERT INTO crm_whatsapp_templates (account_id, name, language, category, status, body, params, synced_at) VALUES
  ('${A.acct}', 'welcome', 'en', 'UTILITY', 'APPROVED', 'Hi {{1}}, thanks for asking about {{2}}.', 2, '2026-12-12'),
  ('${A.acct}', 'price_update', 'en', 'MARKETING', 'APPROVED', 'This month steel is {{1}}.', 1, '2026-12-12'),
  ('${A.acct}', 'draft_one', 'en', 'UTILITY', 'PENDING', 'Draft', 0, '2026-12-12')`);
r = await wa(A, 'send_template', { to: FROM, name: 'draft_one', language: 'en' });
ok('an unapproved template is refused', r.field === 'wa.template' && /approved/i.test(r.error), r);
r = await wa(A, 'send_template', { to: FROM, name: 'price_update', language: 'en', params: ['up'] });
ok('a marketing template without a recorded opt-in is refused', r.code === 'no_optin', r);
r = await wa(A, 'send_template', { to: FROM, name: 'welcome', language: 'en', params: ['Imran'] });
ok('a template missing a value is refused on the values', r.field === 'wa.params', r);
r = await wa(A, 'send_template', { to: FROM, name: 'welcome', language: 'en', params: ['Imran', 'a shed'] });
ok('a complete utility template reaches Meta (refused there: the test token is not real)', r.code === 'meta_refused', r);
r = await wa(A, 'consent_set', { phone: FROM, status: 'in' });
ok('an opt-in needs to say where it came from', r.field === 'wa.consentSource', r);

console.log('\nSTOP');
p = await post(msg('wamid.4', FROM, 'Band karo'), SECRET_A);
ok('"band karo" opts the number out', d1(`SELECT status FROM crm_whatsapp_consent WHERE account_id = '${A.acct}' AND phone = '${FROM}'`)[0]?.status === 'out');
r = await wa(A, 'send', { to: FROM, text: 'Are you sure?' });
ok('…and nothing is sent to it, even inside 24 hours', r.code === 'opted_out', r);
r = await wa(A, 'consent_set', { phone: FROM, status: 'in', source: 'phone call' });
p = await post(msg('wamid.5', FROM, 'STOP'), SECRET_A);
ok('STOP in English too', d1(`SELECT status FROM crm_whatsapp_consent WHERE account_id = '${A.acct}' AND phone = '${FROM}'`)[0]?.status === 'out');
p = await post(msg('wamid.6', FROM, 'start'), SECRET_A);
ok('START from the number itself lifts it', d1(`SELECT status FROM crm_whatsapp_consent WHERE account_id = '${A.acct}' AND phone = '${FROM}'`)[0]?.status === 'in');

console.log('\nWhatsApp calls');
{
  /* Checked with Meta, as "Check with Meta" leaves it (Meta itself is not reachable from a test). */
  d1(`UPDATE crm_whatsapp_config SET verified_at = '2026-12-14T09:00:00Z', display_number = '+92 42 1111111' WHERE account_id = '${A.acct}'`);
  r = await wa(A, 'calling_get');
  ok('calling is off to begin with, with the business number known', r.success && r.enabled === false && r.businessNumber === '+92421111111', r);
  r = await wa(A, 'calling_enable', { voiceAgentId: 'nope' });
  ok('switching on needs a voice agent of this workspace, on its box', !r.success && r.field === 'wa.callAgent', r);
  const now = new Date().toISOString();
  d1(`INSERT INTO crm_voice_agents (id, account_id, name, transfer_to, status, created_at, updated_at) VALUES ('va-a', '${A.acct}', 'Ayesha', '+924211112222', 'live', '${now}', '${now}')`);
  r = await wa(A, 'calling_enable', { voiceAgentId: 'va-a' });
  ok('…and Twilio connected first, saying so', !r.success && /Twilio/.test(r.error) && r.field === 'wa.callAgent', r);
  r = await api('whatsapp.php', { token: Bz.token, accountId: A.acct, action: 'calling_enable', voiceAgentId: 'va-a' });
  ok("B cannot switch on A's calling", r.code === 'not_yours', r);

  const CALLER = '923005556666';
  r = await wa(A, 'call', { to: CALLER });
  ok('calling out is refused until calling is on', !r.success && r.field === 'wa.callAgent', r);
  /* As calling_enable leaves it once Meta and Twilio have both agreed. */
  const SD = 'SD' + 'a'.repeat(32);
  d1(`UPDATE crm_whatsapp_config SET call_agent_id = 'va-a', sip_domain = 'pcwa-test.sip.twilio.com', sip_domain_sid = '${SD}', calling_at = '${now}' WHERE account_id = '${A.acct}'`);
  r = await wa(A, 'call', { to: CALLER });
  ok('no permission yet: refused before anything rings, saying why', !r.success && r.code === 'no_permission' && /permission/i.test(r.error), r);
  r = await wa(A, 'call_permission_ask', { to: CALLER });
  ok('asking outside 24 hours without a template is refused, naming the template', !r.success && /template/i.test(r.error), r);

  /* Their answer arrives as an interactive reply on the signed webhook. */
  const reply = (id, response, permanent) => ({ object: 'whatsapp_business_account', entry: [{ id: '99887766', changes: [{ field: 'messages', value: {
    messaging_product: 'whatsapp', metadata: { display_phone_number: '15550001111', phone_number_id: '1234567890' }, contacts: [{ profile: { name: 'Bilal' }, wa_id: CALLER }],
    messages: [{ from: CALLER, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'interactive', interactive: { type: 'call_permission_reply', call_permission_reply: { response, is_permanent: permanent, response_source: 'user_action' } } }],
  } }] }] });
  p = await post(reply('wamid.cp1', 'accept', false), 'some-other-secret');
  ok('an unsigned-by-A permission reply records nothing', !d1(`SELECT status FROM crm_whatsapp_call_permissions WHERE account_id = '${A.acct}' AND phone = '${CALLER}'`).length);
  p = await post(reply('wamid.cp2', 'accept', false), SECRET_A);
  const perm = d1(`SELECT * FROM crm_whatsapp_call_permissions WHERE account_id = '${A.acct}' AND phone = '${CALLER}'`)[0];
  ok('a signed "Allow" is recorded for seven days', perm?.status === 'granted' && perm.permanent === 0 && Math.abs(Date.parse(perm.expires_at) - Date.now() - 7 * 86_400_000) < 120_000, perm);
  ok('…and shows in the Inbox thread', threads().find(t => t.id === `wa-${CALLER}`)?.lastMessage === '[Agreed to WhatsApp calls for 7 days]', threads().find(t => t.id === `wa-${CALLER}`));
  r = await wa(A, 'call_permission_ask', { to: CALLER });
  ok('asking again after they agreed says they already have', !r.success && /already agreed/.test(r.error), r);
  r = await wa(A, 'call', { to: CALLER });
  ok('with permission, the call goes as far as Twilio — not connected here, and it says so', !r.success && /Twilio/.test(r.error) && r.code !== 'no_permission', r);
  d1(`UPDATE crm_whatsapp_call_permissions SET expires_at = '2020-01-01T00:00:00Z' WHERE account_id = '${A.acct}' AND phone = '${CALLER}'`);
  r = await wa(A, 'call', { to: CALLER });
  ok('an expired seven-day permission is refused', r.code === 'no_permission' && /run out/.test(r.error), r);
  p = await post(reply('wamid.cp3', 'reject', false), SECRET_A);
  r = await wa(A, 'call', { to: CALLER });
  ok('"Decline" is recorded and respected', r.code === 'no_permission' && /declined/.test(r.error), r);

  /* A WhatsApp call arriving through the SIP domain, signed by A's Twilio. */
  const sidA = 'AC' + '3'.repeat(32);
  await api('sms-send.php', { action: 'save', token: A.token, accountId: A.acct, accountSid: sidA, authToken: 'tw-tok-a', from: '+924211110000' });
  const sign = (url, tok, f) => crypto.createHmac('sha1', tok).update(url + Object.keys(f).sort().map(k => k + f[k]).join('')).digest('base64');
  const hookUrl = `${B}/api/voice-webhook.php`;
  const callForm = { AccountSid: sidA, CallSid: 'CA' + 'b'.repeat(32), SipDomainSid: SD, To: 'sip:+92421111111@pcwa-test.sip.twilio.com', From: `sip:+${CALLER}@wa.meta.vc` };
  const ring = (f, tok) => fetch(hookUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': sign(hookUrl, tok, f), Connection: 'close' }, body: new URLSearchParams(f).toString() });
  let res = await ring(callForm, 'tw-tok-wrong');
  ok('a WhatsApp call signed with another token is refused', res.status === 403);
  res = await ring(callForm, 'tw-tok-a');
  const twiml = await res.text();
  const sess = d1(`SELECT * FROM crm_voice_sessions WHERE account_id = '${A.acct}' AND provider_ref = '${callForm.CallSid}'`)[0];
  const refusedEv = d1(`SELECT summary FROM crm_engage_events WHERE account_id = '${A.acct}' AND kind = 'voice.refused'`).map(e => e.summary).join(' | ');
  ok('a signed WhatsApp call is recognised by its SIP domain: answered by the stream, or refused politely with the reason',
    (twiml.includes('<Stream') && sess?.channel === 'whatsapp' && sess.from_number === `+${CALLER}` && sess.to_number === '+92421111111')
    || (twiml.includes('<Say>') && /WhatsApp call from \+923005556666/.test(refusedEv)), `${twiml.slice(0, 160)} ${refusedEv}`);

  /* How a finished WhatsApp call is logged: on the contact and the open deal. */
  const CS = 'CA' + 'c'.repeat(32);
  d1(`INSERT INTO crm_voice_sessions (id, account_id, voice_agent_id, provider_ref, direction, from_number, to_number, status, channel, created_at, updated_at) VALUES ('call_wa1', '${A.acct}', 'va-a', '${CS}', 'inbound', '+${FROM}', '+92421111111', 'in-progress', 'whatsapp', '${now}', '${now}')`);
  const stUrl = `${B}/api/voice-status-webhook.php?a=${encodeURIComponent(A.acct)}`;
  const stForm = { AccountSid: sidA, CallSid: CS, CallStatus: 'completed', CallDuration: '125' };
  await fetch(stUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': sign(stUrl, 'tw-tok-a', stForm), Connection: 'close' }, body: new URLSearchParams(stForm).toString() });
  const who = contacts().find(c => c.phone === `+${FROM}`);
  ok('the call is on the contact\'s activity', (who?.activities ?? []).some(a => a.type === 'call' && /AI answered a WhatsApp call from \+923001234567 — 2 min, completed/.test(a.description)), who?.activities?.slice(0, 2));
  const dealNow = deals().find(dl => dl.contactId === who?.id);
  ok('…and on their open deal', (dealNow?.activity ?? []).some(a => /WhatsApp call/.test(a.text)), dealNow);
}

console.log('\nAnother workspace');
for (const act of ['config_get', 'config_save', 'templates', 'messages', 'send', 'consent_set', 'calling_get', 'calling_disable', 'call_permission_ask', 'call']) {
  r = await api('whatsapp.php', { token: Bz.token, accountId: A.acct, action: act, phoneNumberId: '1', accessToken: 'x', appSecret: 'y', to: FROM, phone: FROM, text: 'x', status: 'out', source: 'x' });
  ok(`B cannot ${act} on A's WhatsApp`, r.code === 'not_yours' && !JSON.stringify(r).includes(VERIFY), r);
}
ok("A's settings are untouched", d1(`SELECT pipeline_id FROM crm_whatsapp_config WHERE account_id = '${A.acct}'`)[0]?.pipeline_id === 'p1');

stop();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) console.log(wlog.split('\n').filter(l => /error|Error/.test(l)).slice(-10).join('\n'));
process.exit(fail ? 1 : 0);
