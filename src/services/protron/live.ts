/**
 * Protron's real-time voice — speech in, speech out, over one live session.
 *
 * The wizard's first screens use it (ProtronIntake.tsx → LiveTalk, mode
 * `intake`), and so does the floating Protron's Talk mode (ProtronPanel.tsx,
 * mode `assist`) — the owner asked for both to be the same bot. The
 * session runs through /api/live.php (worker/src/routes/live.ts), which holds
 * the key, the model and the instructions; this file only moves audio and
 * reports what happened. The socket opens on a one-time ticket asked for with
 * an ordinary signed-in request, so a refusal is said in words, and it is
 * tried twice, by two ways, before the page is told it could not connect:
 *
 *   mic → AudioWorklet (public/live-mic-worklet.js, 16 kHz PCM) → socket
 *   socket → 24 kHz PCM chunks scheduled back to back → speakers
 *
 * Barge-in is the model's own: when the customer starts talking Gemini sends
 * `interrupted`, and every chunk still queued is stopped at once. The mouth
 * follows the measured loudness of what is playing (level.ts), never a timer.
 * Captions come from the session's own transcriptions.
 *
 * Tool calls (`set_business_details`, `finish_interview`)
 * are handed to the page, which answers them — the website reading goes back
 * in the answer, so Protron can suggest where the customers are.
 */
import { API_BASE } from '../apiBase';
import { getActiveAccountId } from '../tenancy';
import { emitVoiceLevel } from './level';

export type LiveState = 'idle' | 'connecting' | 'live' | 'ended' | 'error';

export interface LiveHandlers {
  onState: (s: LiveState, message?: string, code?: string) => void;
  /** A caption: `final` once the turn is over. */
  onCaption: (role: 'you' | 'protron', text: string, final: boolean) => void;
  /** Answer a tool call; the object goes back to the model. */
  onTool: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  /** Who is making sound now, for the face and the bars. */
  onActivity?: (who: 'you' | 'protron' | 'none', level: number) => void;
}

/** Can this browser hold a live session at all? */
export function liveSupported(): boolean {
  return typeof window !== 'undefined' && typeof WebSocket !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
    && typeof AudioWorkletNode !== 'undefined';
}

const b64 = (buf: ArrayBuffer): string => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

const unb64 = (s: string): Int16Array => {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return new Int16Array(out.buffer, 0, out.length >> 1);
};

/** The parts of the session's messages this file reads. */
interface LiveMessage {
  pc?: { ready?: boolean; error?: string; code?: string };
  serverContent?: {
    interrupted?: boolean;
    turnComplete?: boolean;
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    modelTurn?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] };
  };
  toolCall?: { functionCalls?: { id: string; name: string; args?: Record<string, unknown> }[] };
  /** Calls the model gave up on — the customer spoke while one was running. */
  toolCallCancellation?: { ids?: string[] };
}

export class LiveVoice {
  private ws: WebSocket | null = null;
  private mic: MediaStream | null = null;
  private micCtx: AudioContext | null = null;
  private outCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private playing = new Set<AudioBufferSourceNode>();
  private cancelled = new Set<string>();
  private nextAt = 0;
  private raf = 0;
  private youText = '';
  private botText = '';
  private stopped = false;
  private ready = false;
  private h: LiveHandlers;

  constructor(h: LiveHandlers) { this.h = h; }

  /**
   * Opens the mic and the session. `context` is the first user turn: what is
   * already known, as data. `mode` names which server-side instructions to use.
   */
  async start(context: string, mode: 'intake' | 'assist' = 'intake'): Promise<void> {
    this.stopped = false;
    this.ready = false;
    this.h.onState('connecting');
    const accountId = getActiveAccountId();
    if (!accountId) { this.h.onState('error', 'No workspace is active yet.'); return; }
    /* Everything up to the ticket happens in the browser alone, so our record
       showed nothing when it stalled there (owner, 2026-12-24: the window said
       "Live" and no attempt had reached us). Each step says so, both ways. */
    const stuck = (said: string, words: string) => {
      void this.ask({ action: 'note', accountId, mode, said });
      if (this.stopped) return;
      this.h.onState('error', words, 'mic');
      this.stop(true);
    };
    const why = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 120);
    const waiting = setTimeout(() => {
      if (this.stopped) return;
      this.h.onState('connecting', 'Waiting for your microphone. Choose Allow at the top of the browser.');
      void this.ask({ action: 'note', accountId, mode, said: 'still waiting for the microphone after 6 s' });
    }, 6_000);
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) {
      const none = e instanceof Error && e.name === 'NotFoundError';
      stuck(`microphone refused, ${why(e)}`, none ? 'No microphone was found on this computer. Plug one in, then press Talk live again.' : 'The microphone is blocked. Allow it in the browser’s address bar, then press Talk live again.');
      return;
    } finally { clearTimeout(waiting); }
    if (this.stopped) { this.release(); return; }
    this.h.onState('connecting');

    try {
      /* Playback first, inside the press, so the browser lets it make sound. */
      this.outCtx = new AudioContext({ sampleRate: 24000 });
      this.analyser = this.outCtx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.connect(this.outCtx.destination);

      this.micCtx = new AudioContext();
      /* A slow answer to the microphone question can outlive the press: ask again to be heard. */
      if (this.outCtx.state === 'suspended') void this.outCtx.resume().catch(() => undefined);
      await this.micCtx.audioWorklet.addModule(`${import.meta.env.BASE_URL}live-mic-worklet.js`);
      if (this.stopped) { this.release(); return; }
      const src = this.micCtx.createMediaStreamSource(this.mic);
      const node = new AudioWorkletNode(this.micCtx, 'live-mic');
      src.connect(node);
      /* Not to the speakers: a silent sink keeps the graph pulling. */
      const sink = this.micCtx.createGain();
      sink.gain.value = 0;
      node.connect(sink).connect(this.micCtx.destination);

      node.port.onmessage = (ev: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
        const ws = this.ws;
        if (!this.ready || !ws || ws.readyState !== WebSocket.OPEN) return;
        ws.send(JSON.stringify({ realtimeInput: { audio: { data: b64(ev.data.pcm), mimeType: 'audio/pcm;rate=16000' } } }));
        if (!this.playing.size && ev.data.level > 0.06) this.h.onActivity?.('you', ev.data.level);
      };
      this.meter();
    } catch (e) {
      stuck(`sound could not start, ${why(e)}`, 'This browser could not start the live microphone.');
      return;
    }
    await this.connect(accountId, mode, context, false);
  }

  /** One signed-in request to the live route; the answer's own words, or why there was none. */
  private async ask(body: Record<string, unknown>): Promise<{ success?: boolean; error?: string; ticket?: string }> {
    try {
      const r = await fetch(`${API_BASE}/api/live.php`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: API_BASE ? 'include' : 'same-origin',
        body: JSON.stringify({ token: 'cookie', ...body }), signal: AbortSignal.timeout(15_000),
      });
      if (!(r.headers.get('Content-Type') ?? '').includes('json')) return { error: r.status === 401 ? 'this site\'s lock wants you to sign in again. Reload the page' : `the server answered ${r.status}` };
      return await r.json() as { success?: boolean; error?: string; ticket?: string };
    } catch { return { error: 'the server could not be reached. Check your connection' }; }
  }

  /**
   * A ticket, then the socket. A socket that never opens says nothing about
   * why (close 1006), so the server is told what was seen, and the talk is
   * tried once more past the line that failed (`direct`).
   */
  private async connect(accountId: string, mode: 'intake' | 'assist', context: string, direct: boolean): Promise<void> {
    const failed = (reason: string) => {
      if (this.stopped) return;
      this.h.onState('error', `The live voice could not connect: ${reason.replace(/\.$/, '')}. Type your answers instead, or try again.`, 'connect');
      this.stop(true);
    };
    const t = await this.ask({ action: 'ticket', accountId, mode, direct });
    if (this.stopped) return;
    if (!t.success || !t.ticket) { failed(t.error ?? 'the server refused it'); return; }

    const host = API_BASE ? new URL(API_BASE).host : location.host;
    const secure = API_BASE ? API_BASE.startsWith('https') : location.protocol === 'https:';
    const ws = new WebSocket(`${secure ? 'wss' : 'ws'}://${host}/api/live.php?ticket=${t.ticket}`);
    this.ws = ws;
    let opened = false, over = false;
    const lost = (said: string) => {
      if (over || this.stopped) return;
      over = true;
      clearTimeout(slow);
      if (this.ws === ws) this.ws = null;
      try { ws.close(); } catch { /* closed */ }
      void this.ask({ action: 'trouble', accountId, ticket: t.ticket, said });
      if (!direct) { void this.connect(accountId, mode, context, true); return; }
      failed(opened ? 'the voice service did not answer in time' : 'the connection was closed twice before it opened. A VPN, a firewall or a browser extension can do that');
    };
    /* Neither open nor ready: a socket can hang without ever closing. */
    let slow = setTimeout(() => lost('not open after 10 s'), 10_000);

    ws.onopen = () => {
      opened = true;
      clearTimeout(slow);
      slow = setTimeout(() => lost('open, but not ready after 25 s'), 25_000);
      ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: context }] }], turnComplete: true } }));
    };
    ws.onmessage = async ev => {
      const raw = typeof ev.data === 'string' ? ev.data : await (ev.data as Blob).text();
      let m: LiveMessage;
      try { m = JSON.parse(raw) as LiveMessage; } catch { return; }
      if (m.pc) {
        if (m.pc.ready) { clearTimeout(slow); this.ready = true; this.h.onState('live'); }
        if (m.pc.error) { over = true; clearTimeout(slow); this.h.onState(m.pc.code === 'time' || m.pc.code === 'upstream_closed' ? 'ended' : 'error', String(m.pc.error), String(m.pc.code ?? '')); this.stop(true); }
        return;
      }
      const sc = m.serverContent;
      if (sc) {
        if (sc.interrupted) this.hush();
        if (sc.inputTranscription?.text) {
          this.youText += sc.inputTranscription.text;
          this.h.onCaption('you', this.youText.trim(), false);
        }
        for (const p of sc.modelTurn?.parts ?? []) {
          if (p.inlineData?.data && String(p.inlineData.mimeType ?? '').startsWith('audio/')) {
            if (this.youText) { this.h.onCaption('you', this.youText.trim(), true); this.youText = ''; }
            this.play(unb64(p.inlineData.data));
          }
        }
        if (sc.outputTranscription?.text) {
          this.botText += sc.outputTranscription.text;
          this.h.onCaption('protron', this.botText.trim(), false);
        }
        if (sc.turnComplete || sc.interrupted) {
          if (this.youText) { this.h.onCaption('you', this.youText.trim(), true); this.youText = ''; }
          if (this.botText) { this.h.onCaption('protron', this.botText.trim(), true); this.botText = ''; }
        }
      }
      /* Answering a call the model has cancelled is an error that ends the
         whole session ("Requested entity was not found") — the owner's
         2026-11-13 test: they spoke while Protron was working on screen. The
         work itself carries on; only the stale answer is not sent. */
      for (const id of m.toolCallCancellation?.ids ?? []) this.cancelled.add(id);
      if (m.toolCall?.functionCalls?.length) {
        const responses = await Promise.all(m.toolCall.functionCalls.map(async c => {
          let response: Record<string, unknown>;
          try { response = await this.h.onTool(c.name, c.args ?? {}); } catch (e) { response = { ok: false, error: String(e) }; }
          return { id: c.id, name: c.name, response };
        }));
        const live = responses.filter(r => !this.cancelled.has(r.id));
        for (const r of responses) this.cancelled.delete(r.id);
        if (live.length && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ toolResponse: { functionResponses: live } }));
      }
      /* `goAway` (Google: time is nearly up) is not the end: the socket's own close
         is. Treated as one, it said "ended" over a voice and a microphone still on. */
    };
    ws.onclose = ev => {
      if (over || this.stopped) return;
      if (!this.ready) { lost(`closed ${ev.code} ${opened ? 'before it was ready' : 'before it opened'}`); return; }
      over = true;
      this.h.onState('ended', 'The live conversation ended.');
      this.stop(true);
    };
  }

  /** A typed line while the session is open — sent as the customer's turn. */
  sendText(text: string): boolean {
    const t = text.trim();
    if (!t || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.hush();
    this.ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: t.slice(0, 2000) }] }], turnComplete: true } }));
    return true;
  }

  /**
   * Something the model should know without answering now (the customer moved
   * to another screen): added to the conversation with the turn left open.
   */
  sendContext(text: string): boolean {
    const t = text.trim();
    if (!t || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: t.slice(0, 3900) }] }], turnComplete: false } }));
    return true;
  }

  /** Is a session open and answering? */
  get active(): boolean { return !this.stopped && !!this.ws && this.ws.readyState === WebSocket.OPEN; }

  /** Queue one chunk right after the last, so speech is seamless. */
  private play(pcm: Int16Array) {
    const ctx = this.outCtx;
    if (!ctx || !this.analyser || !pcm.length) return;
    const buf = ctx.createBuffer(1, pcm.length, 24000);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.analyser);
    this.nextAt = Math.max(this.nextAt, ctx.currentTime + 0.04);
    src.start(this.nextAt);
    this.nextAt += buf.duration;
    this.playing.add(src);
    src.onended = () => { this.playing.delete(src); };
  }

  /** Barge-in: everything queued stops now. */
  private hush() {
    for (const s of this.playing) { try { s.stop(); } catch { /* done */ } }
    this.playing.clear();
    this.nextAt = 0;
  }

  private meter() {
    const data = new Uint8Array(256);
    const tick = () => {
      if (this.stopped || !this.analyser) return;
      this.analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) { const x = (v - 128) / 128; sum += x * x; }
      const lvl = this.playing.size ? Math.min(1, Math.sqrt(sum / data.length) * 4) : 0;
      emitVoiceLevel(lvl);
      if (this.playing.size) this.h.onActivity?.('protron', lvl);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private release() {
    this.mic?.getTracks().forEach(t => t.stop());
    this.mic = null;
    void this.micCtx?.close().catch(() => undefined);
    void this.outCtx?.close().catch(() => undefined);
    this.micCtx = null;
    this.outCtx = null;
    this.analyser = null;
  }

  /** Ends the session and frees the mic. `quiet` keeps the last state message. */
  stop(quiet = false) {
    if (this.stopped) return;
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    this.hush();
    emitVoiceLevel(0);
    this.h.onActivity?.('none', 0);
    try { this.ws?.close(1000, 'done'); } catch { /* closed */ }
    this.ws = null;
    this.release();
    if (!quiet) this.h.onState('idle');
  }
}
