/**
 * The customer journey's pure rules (worker/src/lib/callJourney.ts,
 * callScripts.ts, callSegments.ts): when calls are due, whether they may be
 * placed, the TwiML, the sums, what counts as a yes, and a price nobody said.
 *
 *   npm run test:calljourney
 */
import {
  LATE_MS, amountsIn, bookingCallTimes, clearYes, cleanCallSettings, customerRoomTwiml, demoSlot, gateProblem, lateness, backToAiTwiml, ownerRoomTwiml,
  priceServiceQuote, readNotes, sayWhen, type GateFacts,
} from '../src/lib/callJourney.ts';
import { wallToUtc } from '../src/lib/bookingTime.ts';
import { SCRIPT_FNS, bookingBlock, scriptPrompt, type ScriptFacts, type ScriptKind } from '../src/lib/callScripts.ts';
import { Segmenter, linesOf, wavOf } from '../src/lib/callSegments.ts';
import { verbsOf } from '../src/lib/webLine.ts';
import { arrivalTimes } from '../src/lib/callJourney.ts';
import { mulawEncode } from '../src/lib/mulaw.ts';
import { callPrompt, callTools } from '../src/lib/voiceCall.ts';
import { DEFAULT_SETTINGS } from '../src/lib/callJourney.ts';

let bad = 0, good = 0;
const ok = (name: string, cond: unknown, detail = '') => { if (cond) good++; else { bad++; console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`); } };
const at = (s: string) => Date.parse(s);

/* ── Due times ── */
{
  const start = at('2026-12-24T11:00:00Z');
  const t = bookingCallTimes(start, start - 600_000);
  ok('the alert is two minutes before', t.alert === start - 120_000);
  ok('the connecting call is at the time itself', t.connect === start);
  const soon = bookingCallTimes(start, start - 60_000);
  ok('a booking a minute away alerts now, never in the past', soon.alert === start - 60_000);
  /* The same wall clock either side of a clock change is a different instant. */
  const before = wallToUtc('2027-03-13', '16:00', 'America/New_York')!, after = wallToUtc('2027-03-14', '16:00', 'America/New_York')!;
  ok('4 pm across the spring change is 23 hours later', after - before === 23 * 3_600_000);
  ok('its alert is still 3:58 pm there', sayWhen(bookingCallTimes(after, before).alert, 'America/New_York', before).endsWith('3:58 pm'));
  const autumn = wallToUtc('2027-11-07', '16:00', 'America/New_York')! - wallToUtc('2027-11-06', '16:00', 'America/New_York')!;
  ok('and 25 hours in autumn', autumn === 25 * 3_600_000);
  ok('early, due and missed', lateness(1000, 999) === 'early' && lateness(1000, 1000) === 'due' && lateness(1000, 1000 + LATE_MS) === 'due' && lateness(1000, 1001 + LATE_MS) === 'missed');
  for (let s = 0; s < 60; s += 7) {
    const now = at('2026-12-24T06:00:00Z') + s * 1000, d = demoSlot(now) - now;
    ok(`a demo slot is 2.5 to 3.5 minutes away (:${s})`, d >= 150_000 && d <= 210_000 && demoSlot(now) % 60_000 === 0, String(d));
  }
  ok('one offered in a conversation leaves time to choose it', demoSlot(60_000, 240_000) === 300_000);
  ok('today, tomorrow and a named day', sayWhen(at('2026-12-24T11:00:00Z'), 'Asia/Karachi', at('2026-12-24T06:00:00Z')) === 'today at 4:00 pm'
    && sayWhen(at('2026-12-25T11:00:00Z'), 'Asia/Karachi', at('2026-12-24T06:00:00Z')) === 'tomorrow at 4:00 pm'
    && /^Monday 28 December at 4:00 pm$/.test(sayWhen(at('2026-12-28T11:00:00Z'), 'Asia/Karachi', at('2026-12-24T06:00:00Z'))));
}

/* ── Who may be called ── */
{
  const base: GateFacts = { purpose: 'customer_intro', optedOut: false, onDnc: false, consents: ['marketing'], timezone: 'America/New_York', stopped: false, atMs: at('2026-12-24T18:00:00Z') };
  const code = (f: Partial<GateFacts>) => gateProblem({ ...base, ...f })?.code ?? 'ok';
  ok('with consent, at 1 pm: allowed', code({}) === 'ok');
  ok('no consent: refused', code({ consents: [] }) === 'no_consent');
  ok('consent to service calls is not consent to a sales call', code({ consents: ['service'] }) === 'no_consent');
  ok('nor the other way round', code({ purpose: 'customer_connect' }) === 'no_consent' && code({ purpose: 'customer_connect', consents: ['service'] }) === 'ok');
  ok('the owner needs no consent from themself', code({ purpose: 'owner_alert', consents: [] }) === 'ok');
  ok('but the owner keeps their hours too', code({ purpose: 'owner_alert', consents: [], atMs: at('2026-12-24T04:00:00Z') }) === 'hours');
  ok('STOP, do-not-call and a stopped customer', code({ optedOut: true }) === 'opted_out' && code({ onDnc: true }) === 'dnc' && code({ stopped: true }) === 'stopped');
  ok('an unknown time zone is a refusal', code({ timezone: '' }) === 'no_timezone' && code({ timezone: 'Mars/Base' }) === 'no_timezone');
  const ny = (t: string) => code({ atMs: wallToUtc('2026-12-24', t, 'America/New_York')! });
  ok('8:00 and 20:59 yes, 7:59 and 21:00 no', ny('08:00') === 'ok' && ny('20:59') === 'ok' && ny('07:59') === 'hours' && ny('21:00') === 'hours');
  ok('the hours are the called person’s, not ours', code({ timezone: 'America/Los_Angeles', atMs: at('2026-12-24T15:30:00Z') }) === 'hours' && code({ atMs: at('2026-12-24T15:30:00Z') }) === 'ok');
}

/* ── TwiML ── */
{
  const o = { origin: 'https://t.example/', meetingId: 'meet-1', room: 'r-abc', token: 'strm-1.2.x', say: 'Hold "on" <now>', maxSeconds: 3600 };
  const own = ownerRoomTwiml(o), cust = customerRoomTwiml(o), back = backToAiTwiml(o.origin, 'tok');
  ok('the listener starts before the room, on both tracks', own.indexOf('<Start><Stream name="notes"') < own.indexOf('<Dial') && own.includes('track="both_tracks"'));
  ok('the stream has no query string', !/Stream[^>]*url="[^"]*\?/.test(own + back));
  ok('both legs carry on to their own address when the room ends', own.includes('w=owner" method="POST"') && cust.includes('w=customer" method="POST"'));
  ok('either one leaving ends the room', own.includes('endConferenceOnExit="true"') && cust.includes('endConferenceOnExit="true"'));
  ok('nobody records', !/record/i.test(own + cust));
  ok('what is said is escaped, and & in addresses too', own.includes('Hold &quot;on&quot; &lt;now&gt;') && own.includes('m=meet-1&amp;w=owner') && !/&(?!amp;|quot;|lt;|gt;|apos;)/.test(own + cust + back));
  ok('coming back stops the listener first', back.indexOf('<Stop><Stream name="notes"/></Stop>') > 0 && back.indexOf('<Stop>') < back.indexOf('<Connect>'));
  ok('every address has webhook in it, for the testing lock', (own + cust + back).match(/\/api\/[a-z-]+\.php/g)!.every(u => u.includes('webhook')));
}

/* ── Sums ── */
{
  const p = priceServiceQuote([{ item: 'New roof', price: 12000 }], 30, 'USD');
  ok('30% of $12,000 is $3,600', p.ok && p.totalCents === 1_200_000 && p.advanceCents === 360_000);
  const q = priceServiceQuote([{ item: 'Tiles', qty: 3, price: 19.99 }, { item: 'Labour', qty: 1.5, price: 100 }], 33.33, 'USD');
  ok('lines and rounding', q.ok && q.totalCents === 20_997 && q.advanceCents === 6998, JSON.stringify(q));
  const y = priceServiceQuote([{ item: 'Roof', price: 12000 }], 30, 'JPY');
  ok('a currency without cents', y.ok && y.totalCents === 12000 && y.advanceCents === 3600);
  ok('no price is a refusal, not zero', !priceServiceQuote([{ item: 'Roof', price: '' }], 30, 'USD').ok && !priceServiceQuote([{ item: 'Roof', price: 0 }], 30, 'USD').ok);
  ok('nor a negative one, nor an advance over 100', !priceServiceQuote([{ item: 'Roof', price: -5 }], 30, 'USD').ok && !priceServiceQuote([{ item: 'Roof', price: 5 }], 101, 'USD').ok);
  ok('a total sent by a browser is ignored', (priceServiceQuote([{ item: 'Roof', price: 10, amountCents: 1, totalCents: 1 }], 0, 'USD') as { totalCents: number }).totalCents === 1000);
}

/* ── What was heard ── */
{
  const say = (t: string, n: number) => ok(`“${t}” names ${n}`, amountsIn(t).includes(n), JSON.stringify(amountsIn(t)));
  say('it will be $12,000 all in', 12000); say('twelve thousand dollars', 12000); say('12k then', 12000); say('twelve thousand five hundred', 12500);
  say('one hundred and fifty', 150); say('1.2 lakh', 120000); say('twenty five hundred', 2500); say('12 500', 500);
  const talk = '[00:10] Owner: A new roof would be 12000 dollars.\n[00:15] Customer: OK, 12000 works. Start on 4 January.';
  const raw = (o: object) => JSON.stringify({ work: 'New roof', price: 12000, price_words: 'OK, 12000 works.', currency: 'USD', start_date: '2027-01-04', advance_percent: 30, next_step: '', other: '', ...o });
  const n = readNotes(raw({}), talk, 'USD');
  ok('a price said out loud is kept', n.price === 12000 && n.startDate === '2027-01-04' && n.advancePct === 30);
  ok('a price the words do not name is dropped', readNotes(raw({ price: 15000 }), talk, 'USD').price === null);
  ok('a price whose words were never said is dropped', readNotes(raw({ price_words: 'We agree on 12000 now' }), talk, 'USD').price === null);
  ok('no price is null, never zero', readNotes(raw({ price: null, price_words: '' }), talk, 'USD').price === null && readNotes(raw({ price: 0 }), talk, 'USD').price === null);
  ok('an impossible date is dropped', readNotes(raw({ start_date: '2027-02-30' }), talk, 'USD').startDate === '');
  ok('nonsense from the model is empty notes, not a crash', readNotes('sorry', talk, 'USD').price === null && readNotes('sorry', talk, 'EUR').currency === 'EUR');
  for (const y of ['Yes, send it.', 'yeah go ahead', 'Go ahead', 'haan bhej do', 'ji bilkul', 'ہاں بھیج دو', 'हाँ', 'OK']) ok(`yes: ${y}`, clearYes(y));
  for (const x of ['', 'No', 'yes but don’t send it yet'.replace('’', "'"), 'not now', 'wait', 'hmm', 'what was the price', 'نہیں', 'nahi abhi nahi']) ok(`not a yes: ${x || '(silence)'}`, !clearYes(x));
}

/* ── The calls around the job ── */
{
  const tz = 'America/Chicago', far = arrivalTimes('2027-01-04', tz, 'Asia/Karachi', at('2026-12-24T03:00:00Z'));
  ok('the day before, at ten', far.day === at('2027-01-03T16:00:00Z'));
  ok('an hour before the team, at eight where the customer is', far.hour === at('2027-01-04T14:00:00Z'));
  ok('the owner is asked at five where they are', far.done === at('2027-01-04T12:00:00Z'));
  const late = arrivalTimes('2027-01-04', tz, tz, at('2027-01-04T15:00:00Z'));
  ok('moments that have passed get no call', late.day === null && late.hour === null && late.done !== null);
}

/* ── A web phone follows the same instructions Twilio is given ── */
{
  const v = verbsOf('<Response><Say>You &amp; me</Say><Pause length="2"/><Hangup/></Response>');
  ok('spoken words, a pause, the end', JSON.stringify(v) === JSON.stringify([{ v: 'say', text: 'You & me' }, { v: 'pause', seconds: 2 }, { v: 'hangup' }]), JSON.stringify(v));
  ok('nothing it does not know is guessed at', verbsOf('<Response><Record/></Response>').length === 0);
}

/* ── The words the AI is given ── */
{
  const f: ScriptFacts = { settings: { ...DEFAULT_SETTINGS, company: 'Blue Ridge Electric', services: 'Panel upgrades' }, owner: 'Sam', customer: 'Dana', need: 'a panel upgrade', when: 'today at 4:00 pm', now: '1:00 pm' };
  const kinds: ScriptKind[] = ['owner_booked', 'owner_alert', 'customer_connect', 'readback', 'noanswer', 'quote_followup', 'arrival_day', 'arrival_hour', 'owner_job_done', 'customer_review'];
  for (const k of kinds) {
    const p = scriptPrompt(k as 'readback', f);
    ok(`${k}: says it is an AI, and has a way to end`, /AI assistant/.test(p) && SCRIPT_FNS[k].some(t => (t as { name: string }).name === 'end_call'));
    ok(`${k}: nothing about roofing`, !/roof/i.test(p + JSON.stringify(SCRIPT_FNS[k])));
  }
  for (const k of ['customer_intro', 'customer_connect', 'quote_followup', 'arrival_day', 'arrival_hour', 'customer_review', 'customer_again'] as const) ok(`${k}: can stop the calls`, SCRIPT_FNS[k].some(t => (t as { name: string }).name === 'mark_do_not_call'));
  ok('the connecting call asks before it listens', /I will listen and take notes\. Is that OK\?/.test(scriptPrompt('customer_connect', f)));
  ok('the review is asked of everyone and never for a reward', /happy or not/.test(scriptPrompt('customer_review', f)) && /Never offer anything in return/.test(scriptPrompt('customer_review', f)));
  ok('every tool waits for its answer', Object.values(SCRIPT_FNS).flat().every(t => (t as { behavior?: string }).behavior === 'BLOCKING'));
  const voice = { id: 'v', name: 'Front desk', agent_id: '', phone_number: '', greeting: 'Hi there', objectives: '[]', transfer_to: '', record_calls: 0, consent_text: '', status: 'live' };
  const p = { voice, agent: null, articles: [], direction: 'outbound' as const, open: true, canTransfer: false };
  ok('an ordinary agent still may not offer a time', /Never offer or confirm an appointment time/.test(callPrompt(p)));
  const free = callPrompt({ ...p, agent: { ...(p.agent ?? {}), instructions: 'TAKE A MESSAGE' } as never, booking: bookingBlock({ ...f, free: ['today at 4 PM'] }, true) });
  ok('a booking call is told today’s free time and nothing of the receptionist’s', /free today: today at 4 PM/.test(free) && !free.includes('TAKE A MESSAGE'), free);
  const b = callPrompt({ ...p, booking: bookingBlock(f, true) });
  ok('one that books offers only real times', !/Never offer or confirm/.test(b) && /Offer only free times you were given above or check_slots returned/.test(b) && /AI assistant at Blue Ridge Electric/.test(b));
  const names = (callTools(true, SCRIPT_FNS.customer_intro)[0] as { functionDeclarations: { name: string }[] }).functionDeclarations.map(x => x.name);
  ok('no tool is declared twice', new Set(names).size === names.length && names.includes('transfer_to_person'));
}

/* ── Settings ── */
{
  const e = (v: Record<string, unknown>) => { const r = cleanCallSettings({ company: 'A', ...v }); return r.error === undefined ? '' : r.field; };
  ok('each refusal names its box', e({ company: '' }) === 'cj.company' && e({ ownerPhone: '0300' }) === 'cj.ownerPhone' && e({ ownerTimezone: 'X' }) === 'cj.ownerTimezone' && e({ advancePct: 120 }) === 'cj.advancePct' && e({ reviewLink: 'http://x' }) === 'cj.reviewLink' && e({ validDays: 0 }) === 'cj.validDays');
  ok('spaces in a phone are fine', e({ ownerPhone: '+92 300 123-4567' }) === '');
}

/* ── Cutting the audio ── */
{
  const tone = (ms: number, loud: boolean) => { const n = ms * 8, b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = mulawEncode(loud ? Math.round(8000 * Math.sin(i / 3)) : 0); return b; };
  const s = new Segmenter('owner');
  const out = []; let t = 0;
  const feed = (ms: number, loud: boolean) => { const b = tone(ms, loud); for (let i = 0; i < b.length; i += 160) { out.push(...s.push(b.slice(i, i + 160), t)); t += 20; } };
  feed(1000, false); feed(1500, true); feed(1000, false); feed(80, true); feed(1000, false); feed(600, true);
  out.push(...s.end());
  ok('two pieces: the click is dropped, the last words are not', out.length === 2, String(out.length));
  ok('a piece begins just before the voice', out[0].startMs >= 780 && out[0].startMs <= 1000, String(out[0]?.startMs));
  ok('the second keeps its own time', Math.abs(out[1].startMs - 4400) < 60, String(out[1]?.startMs));
  const w = wavOf(out[0].audio);
  ok('a real WAV', new TextDecoder().decode(w.slice(0, 4)) === 'RIFF' && w.length === 44 + out[0].audio.length * 2);
  const l = linesOf('```json\n[{"i":2,"text":"Yes, 12000."},{"i":1,"text":"The price is 12000"},{"i":9,"text":"ghost"}]\n```'.replace(/```json|```/g, ''), [{ who: 'owner', startMs: 61_000 }, { who: 'customer', startMs: 64_000 }, { who: 'owner', startMs: 65_000 }]);
  ok('lines in the order spoken, with names, and no ghosts', l.join('|') === '[01:01] Owner: The price is 12000|[01:04] Customer: Yes, 12000.', l.join('|'));
}

console.log(`${good} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
