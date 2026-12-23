/**
 * Cutting a phone line's audio into the pieces somebody spoke. Pure.
 *
 * The three-way call is written down from two tracks, one per person. Each is
 * cut where that person stopped talking, and every piece keeps the moment it
 * began, so the transcript can put question and answer in order with the right
 * name on each. Sending fixed ten-second blocks instead would cut words in two
 * and lose who answered whom.
 *
 * Loudness is enough to find speech on a phone line: carriers send true
 * silence, or comfort noise far below a voice.
 */
import { mulawDecode, pcm16ToBytes } from './mulaw';

export interface Piece { who: 'owner' | 'customer'; startMs: number; endMs: number; audio: Uint8Array }

const RATE = 8000;
const FRAME = 160;              // 20 ms
const LOUD = 260;               // mean absolute sample; comfort noise sits under 60
const GAP_MS = 700;             // this much quiet ends a piece
const MIN_MS = 240;             // shorter is a click or a cough
const MAX_MS = 20_000;          // a long speech is cut here so notes keep up
const LEAD_FRAMES = 10;         // 200 ms kept from before the voice was loud enough

const DECODE = Int16Array.from({ length: 256 }, (_, u) => mulawDecode(u));

export class Segmenter {
  private lead: Uint8Array[] = [];
  private cur: Uint8Array[] = [];
  private startMs = 0;
  private loudMs = 0;
  private quietMs = 0;
  private on = false;
  private rest = new Uint8Array(0);
  constructor(private who: Piece['who']) {}

  /** One chunk of μ-law, and when it was heard (ms since the stream began). Returns the pieces it completed. */
  push(chunk: Uint8Array, atMs: number): Piece[] {
    const out: Piece[] = [];
    const all = this.rest.length ? new Uint8Array([...this.rest, ...chunk]) : chunk;
    let i = 0;
    for (; i + FRAME <= all.length; i += FRAME) {
      const f = all.slice(i, i + FRAME);
      const t = atMs + Math.round((i - this.rest.length) / 8);
      let sum = 0;
      for (let k = 0; k < FRAME; k++) sum += Math.abs(DECODE[f[k]]);
      const loud = sum / FRAME > LOUD;
      if (!this.on) {
        this.lead.push(f);
        if (this.lead.length > LEAD_FRAMES) this.lead.shift();
        if (!loud) continue;
        this.on = true;
        this.cur = this.lead;
        this.startMs = Math.max(0, t - (this.lead.length - 1) * 20);
        this.lead = [];
        this.loudMs = 20; this.quietMs = 0;
        continue;
      }
      this.cur.push(f);
      if (loud) { this.loudMs += 20; this.quietMs = 0; } else this.quietMs += 20;
      if (this.quietMs >= GAP_MS || this.cur.length * 20 >= MAX_MS) out.push(...this.end());
    }
    this.rest = all.slice(i);
    return out;
  }

  /** Whatever is being said now, as a piece: the call has ended. */
  end(): Piece[] {
    if (!this.on) return [];
    const frames = this.cur;
    const keep = this.loudMs >= MIN_MS;
    const startMs = this.startMs;
    this.on = false; this.cur = []; this.loudMs = 0; this.quietMs = 0;
    if (!keep) return [];
    const audio = new Uint8Array(frames.length * FRAME);
    frames.forEach((f, k) => audio.set(f, k * FRAME));
    return [{ who: this.who, startMs, endMs: startMs + frames.length * 20, audio }];
  }
}

/** μ-law 8 kHz as a WAV file of 16-bit samples, which every speech model reads. */
export function wavOf(mulaw: Uint8Array): Uint8Array {
  const pcm = new Int16Array(mulaw.length);
  for (let i = 0; i < mulaw.length; i++) pcm[i] = DECODE[mulaw[i]];
  const data = pcm16ToBytes(pcm);
  const out = new Uint8Array(44 + data.length);
  const v = new DataView(out.buffer);
  const tag = (at: number, s: string) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); v.setUint32(4, 36 + data.length, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, data.length, true);
  out.set(data, 44);
  return out;
}

export const stamp = (ms: number) => `${String(Math.floor(ms / 60_000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** The model's answer to a batch, as transcript lines in the order spoken. A piece it left out is left out. */
export function linesOf(raw: string, pieces: Pick<Piece, 'who' | 'startMs'>[]): string[] {
  let list: { i?: unknown; text?: unknown }[] = [];
  try {
    const v = JSON.parse(raw.slice(Math.min(...['[', '{'].map(c => (raw.indexOf(c) < 0 ? raw.length : raw.indexOf(c)))))) as unknown;
    list = (Array.isArray(v) ? v : (v as { pieces?: unknown }).pieces ?? []) as typeof list;
  } catch { return []; }
  const said = new Map<number, string>();
  for (const x of Array.isArray(list) ? list : []) {
    const t = String(x?.text ?? '').replace(/\s+/g, ' ').trim();
    if (t) said.set(Number(x?.i), t);
  }
  return pieces.map((p, i) => ({ p, t: said.get(i + 1) ?? '' })).filter(x => x.t)
    .sort((a, b) => a.p.startMs - b.p.startMs)
    .map(x => `[${stamp(x.p.startMs)}] ${x.p.who === 'owner' ? 'Owner' : 'Customer'}: ${x.t}`);
}
