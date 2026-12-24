/**
 * Web phones: the customer journey's calls carried to two web pages instead of
 * two telephone numbers.
 *
 * ── Why this exists ──
 *
 * A telephone provider can refuse an account, or not reach a country, and the
 * journey — the booking call, the alert, the three-way call, the read-back,
 * the quotation — is worth showing and testing without one. So this plays the
 * telephone company: it rings a page, carries its sound, joins two of them in
 * a room, and follows the same call instructions Twilio is given. Everything
 * above it (the queue, the AI's words and tools, the notes, the quotation) is
 * the code a phone call runs, not a copy of it.
 *
 * It is not a telephone call and no screen says it is: the journey is marked
 * as using web phones, and the call log says "web phone".
 *
 * ── Why a Durable Object ──
 *
 * Two people's sockets must meet in one place to hear each other. Two requests
 * to a Worker land wherever they land; one journey's line is one object.
 * It keeps nothing: when it restarts (a deploy) the pages come back by
 * themselves, and a call that was on is over, as on a dropped line.
 */
import { DurableObject } from 'cloudflare:workers';
import { nowIso, useWrapKey, type Env } from './db';
import { adoptTwilioBase } from './voiceTwilio';
import { adoptStripeBase } from './payments/stripe';
import { rid } from './engagement';
import { b64ToBytes, bytesToB64 } from './mulaw';
import { check as allowanceCheck } from './allowanceStore';
import { liveKeys } from './callGate';
import { loadCallSettings, loadJourney, loadMeeting, callOrigin } from './callQueue';
import { streamSecret } from './voice';
import { signStreamToken, streamTwiml, INBOUND_TOKEN_MS } from './voiceCall';
import { bridge, settle } from '../routes/voiceCalls';
import { meetingTwiml } from '../routes/callJourney';
import { newToken, verbsOf, type Side, type WebDial } from './webLine';

const RING_MS = 40_000;
/** A page that drops (a phone changing from Wi-Fi to mobile data) has this long to come back before its call ends. */
const GONE_MS = 8_000;
const other = (s: Side): Side => (s === 'owner' ? 'customer' : 'owner');

/** One end of the audio stream the bridge believes is Twilio's: the four things it uses of a WebSocket. */
class StreamEnd {
  private on: Record<string, ((ev: { data?: unknown }) => void)[]> = {};
  peer!: StreamEnd;
  closed = false;
  addEventListener(what: string, f: (ev: { data?: unknown }) => void) { (this.on[what] ??= []).push(f); }
  emit(what: string, data?: unknown) { for (const f of this.on[what] ?? []) f({ data }); }
  send(data: string) { if (!this.closed && !this.peer.closed) this.peer.emit('message', data); }
  /** Why the far end closed it, when it said. */
  why = '';
  close(_code?: number, why = '') {
    if (this.closed) return;
    this.peer.why = why;
    this.closed = true; this.peer.closed = true;
    queueMicrotask(() => { this.emit('close'); this.peer.emit('close'); });
  }
  static pair(): [StreamEnd, StreamEnd] { const a = new StreamEnd(), b = new StreamEnd(); a.peer = b; b.peer = a; return [a, b]; }
}

interface Leg {
  sid: string; side: Side; accountId: string; sessionId: string; twiml: string; from: string;
  state: 'ringing' | 'live' | 'over'; gen: number; liveAt: number;
  ai: StreamEnd | null; notes: StreamEnd | null; notesAt: number;
  inRoom: boolean; endRoom: (() => void) | null; said: (() => void) | null;
  timers: Set<ReturnType<typeof setTimeout>>;
  /** Why no conversation could start, for the call log. */
  failed?: string;
}
/** How the bridge refuses a stream before any conversation (routes/voiceCalls.ts). */
const NO_START = /^(no start|bad token|wrong |token used|error)/;

export class CallLine extends DurableObject<Env> {
  private pages: Partial<Record<Side, WebSocket>> = {};
  private legs: Partial<Record<Side, Leg>> = {};
  private texts: Record<Side, { body: string; at: string }[]> = { owner: [], customer: [] };
  private gone: Partial<Record<Side, ReturnType<typeof setTimeout>>> = {};

  /* An object runs in an isolate of its own, where the Worker's fetch and
     scheduled entries (index.ts) have prepared nothing: without the wrap key no
     stream token could be checked, and every call ended as it was answered. */
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    adoptTwilioBase(env.TWILIO_BASE);
    adoptStripeBase(env.STRIPE_BASE);
    void ctx.blockConcurrencyWhile(() => useWrapKey(env));
  }

  /* ── The pages ── */

  /** Only routes/webPhone.ts asks, after it has checked the link's token. */
  async fetch(req: Request): Promise<Response> {
    const side = req.headers.get('X-Line-Side') === 'owner' ? 'owner' : 'customer';
    const journeyId = req.headers.get('X-Line-Journey') ?? '', accountId = req.headers.get('X-Line-Account') ?? '';
    const pair = new WebSocketPair();
    const page = pair[1];
    page.accept();
    /* The newest page has the phone: opening the link again must not leave it ringing somewhere forgotten. */
    try { this.pages[side]?.close(4000, 'opened elsewhere'); } catch { /* gone */ }
    this.pages[side] = page;
    { const g = this.gone[side]; if (g) clearTimeout(g); }
    page.addEventListener('message', ev => { this.heard(side, ev.data as string | ArrayBuffer, journeyId, accountId); });
    const left = () => {
      if (this.pages[side] !== page) return;
      delete this.pages[side];
      this.gone[side] = setTimeout(() => { const l = this.legs[side]; if (l && !this.pages[side]) this.hang(l, l.state === 'ringing' ? 'no answer' : 'completed'); }, GONE_MS);
    };
    page.addEventListener('close', left);
    page.addEventListener('error', left);
    const l = this.legs[side];
    this.tell(side, { t: 'hello', texts: this.texts[side], call: l && l.state !== 'over' ? { sid: l.sid, state: l.state, from: l.from } : null });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private tell(side: Side, m: Record<string, unknown>) { try { this.pages[side]?.send(JSON.stringify(m)); } catch { /* closing */ } }

  private heard(side: Side, data: string | ArrayBuffer, journeyId: string, accountId: string) {
    const leg = this.legs[side];
    if (typeof data !== 'string') {
      if (!leg || leg.state !== 'live' || data.byteLength > 4_000) return;
      const them = this.legs[other(side)];
      if (leg.inRoom && them?.inRoom) {
        try { this.pages[other(side)]?.send(data); } catch { /* closing */ }
        const own = side === 'owner' ? leg : them;
        own.notes?.send(JSON.stringify({ event: 'media', media: { track: side === 'owner' ? 'inbound' : 'outbound', timestamp: String(Date.now() - own.notesAt), payload: bytesToB64(new Uint8Array(data)) } }));
      } else leg.ai?.send(JSON.stringify({ event: 'media', media: { track: 'inbound', payload: bytesToB64(new Uint8Array(data)) } }));
      return;
    }
    let m: { t?: string; sid?: string; name?: string };
    try { m = JSON.parse(data) as typeof m; } catch { return; }
    if (m.t === 'ping') { this.tell(side, { t: 'pong' }); return; }
    if (m.t === 'call' && (!leg || leg.state === 'over')) { this.ctx.waitUntil(this.ringBusiness(side, journeyId, accountId)); return; }
    /* Everything else is about the call that is on now, by name: a late press must not touch the next one. */
    if (!leg || leg.state === 'over' || m.sid !== leg.sid) return;
    if (m.t === 'answer' && leg.state === 'ringing') this.answer(leg);
    else if (m.t === 'hangup') this.hang(leg, leg.state === 'ringing' ? 'busy' : 'completed');
    else if (m.t === 'said') leg.said?.();
    else if (m.t === 'mark') leg.ai?.send(JSON.stringify({ event: 'mark', mark: { name: String(m.name ?? '') } }));
  }

  /* ── What the rest of the app asks for (lib/webLine.ts) ── */

  async state(): Promise<{ owner: boolean; customer: boolean }> { return { owner: !!this.pages.owner, customer: !!this.pages.customer }; }

  async text(side: Side, body: string): Promise<boolean> {
    if (!this.pages[side]) return false;
    const t = { body: body.slice(0, 1_500), at: nowIso() };
    this.texts[side] = [...this.texts[side], t].slice(-30);
    this.tell(side, { t: 'text', ...t });
    return true;
  }

  async dial(o: WebDial): Promise<{ ok: boolean; sid: string; error: string }> {
    const who = o.side === 'owner' ? 'The owner’s' : 'The customer’s';
    if (!this.pages[o.side]) return { ok: false, sid: '', error: `${who} web phone is not switched on. Open its link and press “Switch on this phone”.` };
    const now = this.legs[o.side];
    if (now && now.state !== 'over') return { ok: false, sid: '', error: `${who} web phone is on another call.` };
    const leg = this.leg(o);
    this.tell(o.side, { t: 'ring', sid: leg.sid, from: o.from });
    this.later(leg, RING_MS, () => { if (leg.state === 'ringing') this.hang(leg, 'no answer'); });
    return { ok: true, sid: leg.sid, error: '' };
  }

  async redirect(sid: string, twiml: string): Promise<{ ok: boolean; error: string }> {
    const leg = Object.values(this.legs).find(l => l.sid === sid && l.state === 'live');
    if (!leg) return { ok: false, error: 'That call has ended.' };
    this.ctx.waitUntil(this.run(leg, twiml));
    return { ok: true, error: '' };
  }

  /* ── A call ── */

  private leg(o: WebDial): Leg {
    const l: Leg = {
      sid: `WL|${o.journeyId}|${newToken()}`, side: o.side, accountId: o.accountId, sessionId: o.sessionId, twiml: o.twiml, from: o.from,
      state: 'ringing', gen: 0, liveAt: 0, ai: null, notes: null, notesAt: 0, inRoom: false, endRoom: null, said: null, timers: new Set(),
    };
    this.legs[o.side] = l;
    return l;
  }
  private later(leg: Leg, ms: number, f: () => void) { const id = setTimeout(() => { leg.timers.delete(id); f(); }, ms); leg.timers.add(id); }

  private answer(leg: Leg) {
    leg.state = 'live'; leg.liveAt = Date.now();
    this.tell(leg.side, { t: 'live', sid: leg.sid });
    this.ctx.waitUntil(this.run(leg, leg.twiml));
  }

  /** Follow one set of instructions to its end, or until another set replaces it. */
  private async run(leg: Leg, twiml: string): Promise<void> {
    const gen = ++leg.gen;
    const on = () => leg.gen === gen && leg.state === 'live';
    this.unplug(leg);
    this.leaveRoom(leg);
    try {
      for (const v of verbsOf(twiml)) {
        if (!on()) return;
        if (v.v === 'say') await this.say(leg, v.text);
        else if (v.v === 'pause') await new Promise<void>(r => this.later(leg, v.seconds * 1000, r));
        else if (v.v === 'hangup') break;
        else if (v.v === 'number') await this.say(leg, 'This web phone cannot be put through to a telephone number.');
        else if (v.v === 'unlisten') this.unlisten(leg);
        else if (v.v === 'listen') { leg.notesAt = Date.now(); leg.notes = this.stream(leg, v.token); }
        else if (v.v === 'connect') await this.talk(leg, v.token);
        else if (v.v === 'room') {
          await this.room(leg, v.limit);
          if (!on()) return;
          const m = await loadMeeting(this.env, leg.accountId, v.meetingId);
          const next = m ? await meetingTwiml(this.env, m, v.what, { callSid: leg.sid, over: false }) : '';
          if (on() && next) return await this.run(leg, next);
        }
      }
    } catch (e) { console.log(`[line] ${leg.sid}: ${String(e)}`); }
    if (on()) this.hang(leg, leg.failed || 'completed');
  }

  private say(leg: Leg, text: string): Promise<void> {
    return new Promise(done => {
      const over = () => { leg.said = null; done(); };
      leg.said = over;
      this.tell(leg.side, { t: 'say', sid: leg.sid, text });
      /* A browser with no voice of its own never answers; the words are on its screen. */
      this.later(leg, 1_500 + text.length * 75, over);
    });
  }

  /** Open one of the call's streams: the AI's conversation, or the listener that takes the notes. The token says which. */
  private stream(leg: Leg, token: string): StreamEnd {
    const [mine, theirs] = StreamEnd.pair();
    void bridge(theirs as unknown as WebSocket, this.env, p => this.ctx.waitUntil(p));
    const streamSid = `WS${newToken()}`;
    mine.send(JSON.stringify({ event: 'start', streamSid, start: { streamSid, callSid: leg.sid, customParameters: { t: token } } }));
    return mine;
  }

  private talk(leg: Leg, token: string): Promise<void> {
    return new Promise(done => {
      const ai = this.stream(leg, token);
      leg.ai = ai;
      ai.addEventListener('close', () => { if (leg.ai === ai) leg.ai = null; if (NO_START.test(ai.why)) { leg.failed = `the AI could not join (${ai.why})`; console.log(`[line] ${leg.sid}: ${leg.failed}`); } done(); });
      ai.addEventListener('message', ev => {
        if (leg.ai !== ai) return;
        const m = JSON.parse(String(ev.data)) as { event?: string; media?: { payload?: string }; mark?: { name?: string }; who?: string; text?: string };
        if (m.event === 'media' && m.media?.payload) { try { this.pages[leg.side]?.send(b64ToBytes(m.media.payload)); } catch { /* closing */ } }
        else if (m.event === 'clear') this.tell(leg.side, { t: 'clear' });
        else if (m.event === 'mark') this.tell(leg.side, { t: 'mark', sid: leg.sid, name: m.mark?.name });
        else if (m.event === 'caption') this.tell(leg.side, { t: 'caption', who: m.who, text: m.text });
      });
    });
  }

  /* ── The room the two of them meet in ── */

  private room(leg: Leg, limitSeconds: number): Promise<void> {
    return new Promise(done => {
      leg.inRoom = true;
      leg.endRoom = () => { leg.endRoom = null; done(); };
      const them = this.legs[other(leg.side)];
      const both = !!them?.inRoom;
      this.tell(leg.side, { t: 'room', both });
      if (both) this.tell(other(leg.side), { t: 'room', both: true });
      const alone = () => {
        if (!leg.inRoom || this.legs[other(leg.side)]?.inRoom) return;
        this.tell(leg.side, { t: 'say', sid: leg.sid, text: 'Please stay on the line. Your customer will be with you shortly.' });
        this.later(leg, 20_000, alone);
      };
      if (leg.side === 'owner') {
        this.later(leg, 12_000, alone);
        this.later(leg, limitSeconds * 1000, () => { if (leg.inRoom) this.leaveRoom(leg); });
      }
    });
  }

  /** Either of them leaving ends it for both, as `endConferenceOnExit` does. */
  private leaveRoom(leg: Leg) {
    if (!leg.inRoom) return;
    leg.inRoom = false;
    const them = this.legs[other(leg.side)];
    leg.endRoom?.();
    if (them?.inRoom && them.state === 'live') { them.inRoom = false; them.endRoom?.(); }
  }

  private unplug(leg: Leg) { const ai = leg.ai; leg.ai = null; ai?.close(); this.tell(leg.side, { t: 'clear' }); }
  private unlisten(leg: Leg) { const n = leg.notes; leg.notes = null; if (n) { n.send(JSON.stringify({ event: 'stop' })); n.close(); } }

  private hang(leg: Leg, outcome: string) {
    if (leg.state === 'over') return;
    const seconds = leg.liveAt ? (Date.now() - leg.liveAt) / 1000 : 0;
    leg.state = 'over'; leg.gen++;
    leg.timers.forEach(clearTimeout); leg.timers.clear();
    leg.said?.();
    this.unplug(leg);
    this.leaveRoom(leg);
    this.unlisten(leg);
    this.tell(leg.side, { t: 'ended', sid: leg.sid, outcome });
    this.ctx.waitUntil(settle(this.env, leg.accountId, leg.sessionId, { durationS: seconds, outcome }).catch(e => console.log(`[line] settle ${leg.sid}: ${String(e)}`)));
  }

  /** The page's holder rings the business: the voice agent answers, as it does on a phone. */
  private async ringBusiness(side: Side, journeyId: string, accountId: string): Promise<void> {
    const no = (why: string) => this.tell(side, { t: 'refused', why });
    try {
      if (side !== 'customer') return;
      const [j, s] = [await loadJourney(this.env, accountId, journeyId), await loadCallSettings(this.env, accountId)];
      const voiceId = j?.voice_agent_id || s.voiceAgentId;
      if (!j || !voiceId) return no('No AI agent is set up to answer.');
      const room = await allowanceCheck(this.env, accountId, 'voice_minutes', 1);
      if (!room.ok || !(await liveKeys(this.env, accountId)).length) return no('Nobody can take your call just now. Please try again later.');
      if (this.legs[side] && this.legs[side]!.state !== 'over') return;
      const sessionId = rid('call'), now = nowIso();
      const leg = this.leg({ journeyId, accountId, sessionId, side, twiml: '', from: s.company || 'The business' });
      await this.env.DB.prepare(
        `INSERT INTO crm_voice_sessions (id, account_id, voice_agent_id, person_id, provider_ref, direction, from_number, to_number, status, channel, provider, journey_id, created_at, updated_at)
         VALUES (?,?,?,?,?, 'inbound', ?, '', 'ringing', 'webphone', 'web', ?, ?, ?)`,
      ).bind(sessionId, accountId, voiceId, j.person_id, leg.sid, j.phone, j.id, now, now).run();
      this.tell(side, { t: 'ring', sid: leg.sid, from: leg.from, out: true });
      leg.twiml = streamTwiml(callOrigin(this.env), await signStreamToken(await streamSecret(this.env), sessionId, accountId, Date.now() + INBOUND_TOKEN_MS));
      this.answer(leg);
    } catch (e) { console.log(`[line] inbound: ${String(e)}`); no('The call could not be started. Please try again.'); }
  }
}
