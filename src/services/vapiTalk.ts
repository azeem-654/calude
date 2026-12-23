/**
 * A spoken conversation with a voice agent on Vapi, from the browser.
 *
 *   mic → AudioWorklet (public/live-mic-worklet.js, 16 kHz PCM) → socket
 *   socket → 16 kHz PCM → speaker, with what is said written as it happens
 *
 * The server opens the call with the install's private key (voice.php
 * `web_test`) and hands over only this one call's socket address, so no Vapi
 * key reaches the page. Vapi's own browser SDK is not used: it needs a public
 * key, and a public key lets a visitor rewrite the assistant.
 */
export type TalkState = 'connecting' | 'live' | 'ended' | 'error';
export interface TalkLine { who: 'agent' | 'you'; text: string }
export interface TalkHandlers { onState: (s: TalkState, why?: string) => void; onLine: (l: TalkLine) => void; onLevel?: (v: number) => void }

const RATE = 16_000;

export class VapiTalk {
  private ws: WebSocket | null = null;
  private mic: MediaStream | null = null;
  private micCtx: AudioContext | null = null;
  private outCtx: AudioContext | null = null;
  private playing = new Set<AudioBufferSourceNode>();
  private nextAt = 0;
  private stopped = false;
  private h: TalkHandlers;
  constructor(h: TalkHandlers) { this.h = h; }

  /** The microphone is asked for first: a call nobody can speak on would still be paid for. */
  async openMic(): Promise<boolean> {
    try {
      this.outCtx = new AudioContext({ sampleRate: RATE });
      void this.outCtx.resume();
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      this.micCtx = new AudioContext();
      await this.micCtx.audioWorklet.addModule(`${import.meta.env.BASE_URL}live-mic-worklet.js`);
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      this.fail(name === 'NotAllowedError' ? 'The microphone is blocked. Allow it from the icon beside the web address, then try again.'
        : name === 'NotFoundError' ? 'No microphone was found on this device.' : 'The microphone could not be opened.');
      return false;
    }
    /* Pressed "End" while the browser was still asking. */
    if (this.stopped) { this.close(); return false; }
    return true;
  }

  connect(url: string): void {
    if (this.stopped || !this.mic || !this.micCtx) return;
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    const node = new AudioWorkletNode(this.micCtx, 'live-mic');
    this.micCtx.createMediaStreamSource(this.mic).connect(node);
    node.port.onmessage = (ev: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
      this.h.onLevel?.(ev.data.level);
      if (ws.readyState === WebSocket.OPEN) ws.send(ev.data.pcm);
    };
    ws.onopen = () => this.h.onState('live');
    ws.onmessage = ev => { if (typeof ev.data === 'string') this.control(ev.data); else this.play(ev.data as ArrayBuffer); };
    ws.onclose = ev => {
      if (this.stopped) return;
      /* 1000/1005: the agent or the time limit ended it. Anything else was cut off, and says so. */
      if (ev.code === 1000 || ev.code === 1005) this.finish(); else this.fail('The connection to the voice service was lost.');
    };
  }

  private control(raw: string): void {
    let m: { type?: string; role?: string; status?: string; transcriptType?: string; transcript?: string };
    try { m = JSON.parse(raw) as typeof m; } catch { return; }
    if (m.type?.startsWith('transcript') && m.transcriptType === 'final' && m.transcript?.trim()) {
      this.h.onLine({ who: m.role === 'user' ? 'you' : 'agent', text: m.transcript.trim() });
    } else if (m.type === 'user-interrupted' || (m.type === 'speech-update' && m.role === 'user' && m.status === 'started')) this.hush();
    else if (m.type === 'status-update' && m.status === 'ended') this.finish();
  }

  private play(buf: ArrayBuffer): void {
    const ctx = this.outCtx;
    if (!ctx || this.stopped || buf.byteLength < 2) return;
    const pcm = new Int16Array(buf, 0, Math.floor(buf.byteLength / 2));
    const audio = ctx.createBuffer(1, pcm.length, RATE);
    const ch = audio.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
    const src = ctx.createBufferSource();
    src.buffer = audio;
    src.connect(ctx.destination);
    /* A small cushion after a gap, so uneven arrival is not heard as clicks. */
    if (this.nextAt < ctx.currentTime + 0.02) this.nextAt = ctx.currentTime + 0.12;
    src.start(this.nextAt);
    this.nextAt += audio.duration;
    this.playing.add(src);
    src.onended = () => this.playing.delete(src);
  }

  /** The caller started speaking: what is still queued must not be said over them. */
  private hush(): void {
    this.playing.forEach(s => { try { s.stop(); } catch { /* already ended */ } });
    this.playing.clear();
    this.nextAt = 0;
  }

  /** Let the last words be heard before the speaker is closed. */
  private finish(): void {
    if (this.stopped) return;
    this.stopped = true;
    const left = Math.min(6_000, Math.max(0, (this.nextAt - (this.outCtx?.currentTime ?? 0)) * 1_000));
    this.mic?.getTracks().forEach(t => t.stop());
    setTimeout(() => { this.close(); this.h.onState('ended'); }, left);
  }

  private fail(why: string): void {
    if (this.stopped) return;
    this.stopped = true;
    this.close();
    this.h.onState('error', why);
  }

  end(): void {
    if (this.stopped) return;
    this.stopped = true;
    try { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'end-call' })); } catch { /* closing */ }
    this.close();
    this.h.onState('ended');
  }

  private close(): void {
    this.hush();
    try { this.ws?.close(); } catch { /* gone */ }
    this.mic?.getTracks().forEach(t => t.stop());
    void this.micCtx?.close().catch(() => undefined);
    void this.outCtx?.close().catch(() => undefined);
    this.ws = null; this.mic = null; this.micCtx = null; this.outCtx = null;
  }
}
