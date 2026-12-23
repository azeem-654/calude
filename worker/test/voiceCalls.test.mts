/**
 * AI phone calls, the pure parts: the audio conversion between a phone line
 * and Gemini Live (lib/mulaw.ts), and the stream token, TwiML and prompt
 * (lib/voiceCall.ts). `npm run test:voicecalls` (no network).
 */
import { assistantBody, secretMatches, vapiOutcome, vapiSeconds, vapiTranscript } from '../src/lib/voiceVapi';
import { findSipPassword, mayAskAgain, metaCallingSettings, metaSipUri, permissionNow, sipDomainName, sipUserNumber } from '../src/lib/waCalling';
import { MulawDown, MulawUp, b64ToBytes, bytesToB64, mulawDecode, mulawEncode, pcm16ToBytes } from '../src/lib/mulaw';
import {
  callPrompt, callTools, minutesOf, outcomeFor, parseStreamToken, sayHangupTwiml, signStreamToken,
  streamTokenValid, streamTwiml, streamUrl, transferTwiml, xml,
} from '../src/lib/voiceCall';

const out: string[] = [];
const ok = (n: string, p: boolean, d: unknown = '') => out.push(`${p ? 'PASS' : 'FAIL'}  ${n}${p ? '' : ` — ${JSON.stringify(d).slice(0, 300)}`}`);

/* ── μ-law ── */
ok('silence decodes to 0 (0xFF and 0x7F)', mulawDecode(0xff) === 0 && mulawDecode(0x7f) === 0);
ok('0 encodes to 0xFF', mulawEncode(0) === 0xff);
ok('the loudest codes are ±32124', mulawDecode(0x80) === 32124 && mulawDecode(0x00) === -32124, [mulawDecode(0x80), mulawDecode(0x00)]);
let roundTrip = true;
for (let u = 0; u < 256; u++) if (u !== 0x7f && mulawEncode(mulawDecode(u)) !== u) { roundTrip = false; break; }
ok('every code survives decode → encode (but −0, which is +0)', roundTrip);
let worst = 0;
for (let x = -32000; x <= 32000; x += 97) worst = Math.max(worst, Math.abs(mulawDecode(mulawEncode(x)) - x) / Math.max(256, Math.abs(x)));
ok('encoding error stays under 7% of the sample (μ-law is logarithmic)', worst < 0.07, worst);
ok('out-of-range samples clip instead of wrapping', mulawDecode(mulawEncode(40000)) > 30000 && mulawDecode(mulawEncode(-40000)) < -30000);

/* ── 8 kHz μ-law → 16 kHz PCM ── */
const tone8k = new Uint8Array(800);
for (let i = 0; i < tone8k.length; i++) tone8k[i] = mulawEncode(8000 * Math.sin(2 * Math.PI * 440 * i / 8000));
const whole = new MulawUp().push(tone8k);
ok('upsampling doubles the samples', whole.length === 1600);
ok('every odd output sample is the decoded input sample', [...tone8k].every((u, i) => whole[2 * i + 1] === mulawDecode(u)));
const chunked = new MulawUp();
const parts: Int16Array[] = [];
for (let i = 0; i < tone8k.length; i += 160) parts.push(chunked.push(tone8k.subarray(i, i + 160)));
const joined = Int16Array.from(parts.flatMap(p => [...p]));
ok('20 ms frames give exactly what one long chunk gives (no click at frame edges)', joined.length === whole.length && joined.every((v, i) => v === whole[i]));
const flat = new MulawUp().push(new Uint8Array(160).fill(mulawEncode(1000)));
ok('a constant stays constant after the first sample', flat.slice(2).every(v => v === flat[3]));

/* ── 24 kHz PCM → 8 kHz μ-law ── */
const n24 = 2400;
const tone24 = new Int16Array(n24);
for (let i = 0; i < n24; i++) tone24[i] = Math.round(10000 * Math.sin(2 * Math.PI * 300 * i / 24000));
const bytes24 = pcm16ToBytes(tone24);
const down = new MulawDown().push(bytes24);
ok('downsampling takes a third of the samples', down.length === 800, down.length);
const peak = Math.max(...[...down].map(u => Math.abs(mulawDecode(u))));
ok('a 300 Hz tone keeps its loudness (within 10%)', peak > 9000 && peak < 11000, peak);
const odd = new MulawDown();
const oddParts: number[] = [];
/* Chunk sizes that split samples (odd byte counts) and groups of three. */
for (let i = 0, k = 0, sizes = [7, 1, 13, 2, 401, 999, 3]; i < bytes24.length; k++) {
  const size = sizes[k % sizes.length];
  oddParts.push(...odd.push(bytes24.subarray(i, i + size)));
  i += size;
}
ok('any chunking — split samples, split groups — gives the same audio', oddParts.length === down.length && oddParts.every((v, i) => v === down[i]), [oddParts.length, down.length]);
ok('an empty chunk is harmless', new MulawDown().push(new Uint8Array(0)).length === 0);

ok('base64 round-trips binary audio', (() => { const b = new Uint8Array(70_000).map((_, i) => (i * 37) & 255); const r = b64ToBytes(bytesToB64(b)); return r.length === b.length && r.every((v, i) => v === b[i]); })());

/* ── The stream token ── */
const secret = 'a'.repeat(64);
const exp = Date.now() + 60_000;
const tok = await signStreamToken(secret, 'call-abc-123', 'acct-1', exp);
ok('a token parses into its parts', parseStreamToken(tok)?.sessionId === 'call-abc-123' && parseStreamToken(tok)?.exp === exp);
ok('a fresh token for its workspace is valid', await streamTokenValid(secret, tok, 'acct-1'));
ok('…not for another workspace', !(await streamTokenValid(secret, tok, 'acct-2')));
ok('…not under another install secret', !(await streamTokenValid('b'.repeat(64), tok, 'acct-1')));
ok('…not once expired', !(await streamTokenValid(secret, tok, 'acct-1', exp + 1)));
const [sid, e, sig] = tok.split('.');
ok('…not with its expiry pushed back', !(await streamTokenValid(secret, `${sid}.${Number(e) + 3_600_000}.${sig}`, 'acct-1')));
ok('…not naming another call', !(await streamTokenValid(secret, `call-xyz-999.${e}.${sig}`, 'acct-1')));
ok('…not with a flipped signature', !(await streamTokenValid(secret, `${sid}.${e}.${sig.replace(/^./, c => (c === '0' ? '1' : '0'))}`, 'acct-1')));
ok('junk is not a token', parseStreamToken('') === null && parseStreamToken('x.y.z') === null && parseStreamToken(`a.${e}.${sig}<x>`) === null);

/* ── TwiML ── */
ok('the stream address is wss on the app host', streamUrl('https://testing.protectedcentral.com/') === 'wss://testing.protectedcentral.com/api/voice-stream-webhook.php');
const twiml = streamTwiml('https://app.example.com', tok);
ok('the answer connects a bidirectional stream and passes the token as a Parameter (Twilio drops query strings)',
  /<Connect><Stream url="wss:\/\/app\.example\.com\/api\/voice-stream-webhook\.php"><Parameter name="t" value="[^"]+"\/><\/Stream><\/Connect>/.test(twiml) && !twiml.includes('?t='), twiml);
ok('spoken text is escaped', sayHangupTwiml('Tom & Jerry <b>"hi"</b>').includes('Tom &amp; Jerry &lt;b&gt;&quot;hi&quot;&lt;/b&gt;') && sayHangupTwiml('x').includes('<Hangup/>'));
ok('a transfer dials the number', transferTwiml('+15551234567').includes('<Dial>+15551234567</Dial>'));
ok('xml() escapes all five', xml(`<&>"'`) === '&lt;&amp;&gt;&quot;&apos;');

/* ── The instructions ── */
const voice = { id: 'v1', name: 'Front desk', agent_id: 'a1', phone_number: '+15550000000', greeting: 'Thanks for calling Acme Plumbing.', objectives: '["Find out what the problem is","Take a callback number"]', transfer_to: '', record_calls: 1, consent_text: 'This call may be recorded.', status: 'live' };
const agent = { name: 'Ava', personality: 'friendly', instructions: 'Be brief.', business_info: 'Acme Plumbing fixes boilers in Leeds.', fallback: 'Let me get someone to call you back.' };
const p = callPrompt({ voice, agent, articles: [{ title: 'Call-out fee', body: 'Our call-out fee is £60.' }], direction: 'inbound', open: true, canTransfer: false });
ok('the prompt carries the business, the knowledge, the objectives, the greeting and the recording notice',
  p.includes('Acme Plumbing fixes boilers in Leeds.') && p.includes('£60') && p.includes('Take a callback number') && p.includes('Thanks for calling Acme Plumbing.') && p.includes('This call may be recorded.'));
ok('it says it is an AI and forbids invented prices and appointment times', /You are an AI assistant/.test(p) && /Never invent prices/.test(p) && /Never offer or confirm an appointment time/.test(p));
ok('without a transfer number it takes a message instead', !p.includes('transfer_to_person') && /take a message/.test(p));
const pt = callPrompt({ voice: { ...voice, transfer_to: '+15551112222' }, agent, articles: [], direction: 'outbound', open: false, canTransfer: true });
ok('an outbound prompt knows it placed the call; with a number it may transfer', /You placed this call/.test(pt) && pt.includes('transfer_to_person') && /currently CLOSED/.test(pt));
const big = callPrompt({ voice, agent: null, articles: Array.from({ length: 40 }, (_, i) => ({ title: `T${i}`, body: 'x'.repeat(3000) })), direction: 'inbound', open: true, canTransfer: false });
ok('knowledge is capped, so a large library cannot crowd out the rules', big.length < 14_000 && big.includes('RULES'), big.length);
ok('with no notice written, none is said', !callPrompt({ voice: { ...voice, consent_text: '' }, agent, articles: [], direction: 'inbound', open: true, canTransfer: false }).includes('Straight after the greeting'));
const tools = JSON.stringify(callTools(false));
ok('tools: end_call always, transfer only with a number', tools.includes('end_call') && !tools.includes('transfer_to_person') && JSON.stringify(callTools(true)).includes('transfer_to_person'));

/* ── Endings ── */
ok('Twilio statuses map to outcomes; in-progress is not an ending', outcomeFor('completed') === 'completed' && outcomeFor('no-answer') === 'no answer' && outcomeFor('busy') === 'busy' && outcomeFor('canceled') === 'cancelled' && outcomeFor('in-progress') === '');
ok('minutes are whole minutes started', minutesOf(0) === 0 && minutesOf(1) === 1 && minutesOf(60) === 1 && minutesOf(61) === 2 && minutesOf(-5) === 0);

/* ── WhatsApp calls (lib/waCalling.ts) ── */
ok('a SIP caller is read as their number', sipUserNumber('sip:+923001234567@wa.meta.vc') === '+923001234567' && sipUserNumber('sips:923001234567@x.sip.twilio.com;transport=tls') === '+923001234567');
ok('a SIP address with no number is "withheld", not a guess', sipUserNumber('sip:wa-user-abc@wa.meta.vc') === '' && sipUserNumber('') === '');
ok('Meta\'s address for a person is TLS on wa.meta.vc', metaSipUri('+92 300 1234567') === 'sip:+923001234567@wa.meta.vc;transport=tls');
ok('a SIP domain name is Twilio-shaped and lower case', /^pcwa-[a-z0-9]{1,16}\.sip\.twilio\.com$/.test(sipDomainName('AbC123')));
{
  const on = metaCallingSettings('pcwa-x.sip.twilio.com', true) as { calling: { status: string; sip: { status: string; servers: { hostname: string; port: string }[]; srtp_key_exchange_protocol: string }; audio: { additional_codecs: string[] } } };
  ok('switching on: calling and SIP on, TLS port 5061, SDES keys, G.711 offered', on.calling.status === 'ENABLED' && on.calling.sip.status === 'ENABLED' && on.calling.sip.servers[0].hostname === 'pcwa-x.sip.twilio.com' && on.calling.sip.servers[0].port === '5061' && on.calling.sip.srtp_key_exchange_protocol === 'SDES' && on.calling.audio.additional_codecs.includes('PCMU'));
  const off = metaCallingSettings('', false) as { calling: { status: string; sip: { status: string } } };
  ok('switching off: both off', off.calling.status === 'DISABLED' && off.calling.sip.status === 'DISABLED');
}
ok('Meta\'s SIP password is found wherever the answer nests it', findSipPassword({ calling: { sip: { servers: [{ hostname: 'h', sip_user_password: 'pw-1' }] } } }) === 'pw-1' && findSipPassword({ data: [] }) === '');
const t0 = Date.parse('2026-12-14T10:00:00Z');
ok('no permission row: ask first', !permissionNow(null, t0).ok);
ok('asked but not answered: not yet', !permissionNow({ status: 'asked', permanent: 0, expires_at: '', asked_at: '2026-12-14T09:00:00Z' }, t0).ok);
ok('a seven-day yes works until it runs out', permissionNow({ status: 'granted', permanent: 0, expires_at: '2026-12-20T00:00:00Z', asked_at: '' }, t0).ok && !permissionNow({ status: 'granted', permanent: 0, expires_at: '2026-12-13T00:00:00Z', asked_at: '' }, t0).ok);
ok('a permanent yes does not expire', permissionNow({ status: 'granted', permanent: 1, expires_at: '', asked_at: '' }, t0).ok);
ok('a no is a no', !permissionNow({ status: 'declined', permanent: 0, expires_at: '', asked_at: '' }, t0).ok);
ok('one request a day', !mayAskAgain(null, ['2026-12-14T02:00:00Z'], t0).ok && mayAskAgain(null, ['2026-12-12T02:00:00Z'], t0).ok);
ok('two requests a week', !mayAskAgain(null, ['2026-12-12T02:00:00Z', '2026-12-10T02:00:00Z'], t0).ok);

/* ── Vapi (lib/voiceVapi.ts) ── */
{
  const voice = { id: 'v1', name: 'Ayesha', agent_id: '', phone_number: '', greeting: '', objectives: '[]', transfer_to: '', record_calls: 0, consent_text: '', status: 'live' };
  const b = assistantBody({ voice, agent: null, articles: [], model: 'openai/some-model', origin: 'https://app.x', secret: 's3cret', accountId: 'acct1' }) as Record<string, any>;
  ok('Vapi assistant: recording off, our webhook with the secret, the owner\'s model', b.artifactPlan.recordingEnabled === false && b.server.url === 'https://app.x/api/vapi-webhook.php' && b.server.headers['X-Vapi-Secret'] === 's3cret' && b.model.provider === 'openai' && b.model.model === 'some-model');
  ok('Vapi assistant: no transfer tool without an E.164 transfer number; a model-made greeting when none is set', !b.model.tools.some((t: any) => t.type === 'transferCall') && b.firstMessageMode === 'assistant-speaks-first-with-model-generated-message');
  const say = (v: Record<string, unknown>) => assistantBody({ voice: { ...voice, ...v }, agent: null, articles: [], model: 'openai/some-model', origin: 'https://app.x', secret: 's', accountId: 'a' }) as Record<string, any>;
  const both = say({ greeting: 'Hello, Acme Roofing.', consent_text: 'This call is written down.' });
  ok('Vapi assistant: the opening line itself says AI and the notice, once', both.firstMessage === 'Hello, Acme Roofing. I am an AI assistant. This call is written down.' && !both.model.messages[0].content.includes('Straight after the greeting'), both.firstMessage);
  ok('Vapi assistant: a greeting that already says AI is not made to say it twice', say({ greeting: 'Hello, this is the AI assistant at Acme.' }).firstMessage === 'Hello, this is the AI assistant at Acme.');
  ok('Vapi assistant: with no greeting written, the model is told to say it is an AI first', /very first sentence, say that you are an AI/.test(b.model.messages[0].content));
  ok('Vapi assistant: the prompt speaks of its own tools, not the Twilio bridge\'s', !/end_call|transfer_to_person/.test(b.model.messages[0].content));
}
ok('Vapi outcomes in the call log\'s words', vapiOutcome('customer-ended-call') === 'completed' && vapiOutcome('assistant-forwarded-call') === 'transferred' && vapiOutcome('exceeded-max-duration') === 'time limit' && vapiOutcome('customer-busy') === 'busy' && vapiOutcome('pipeline-error-openai-llm-failed') === 'failed');
ok('Vapi seconds from its own stamps; 0 when either is missing', vapiSeconds('2026-12-14T10:00:00Z', '2026-12-14T10:02:05Z') === 125 && vapiSeconds('', '2026-12-14T10:00:00Z') === 0);
ok('Vapi transcript as Caller/Agent lines', vapiTranscript({ artifact: { messages: [{ role: 'system', message: 'x' }, { role: 'bot', message: 'Hi' }, { role: 'user', message: 'Hello' }] } }) === 'Agent: Hi\nCaller: Hello');
ok('the webhook secret compares exactly', secretMatches('abc', 'abc') && !secretMatches('abd', 'abc') && !secretMatches('', 'abc') && !secretMatches('abcd', 'abc'));

console.log(out.join('\n'));
const failed = out.filter(l => l.startsWith('FAIL')).length;
console.log(`\n${out.length - failed}/${out.length} passed`);
if (failed) process.exit(1);
