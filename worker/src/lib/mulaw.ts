/**
 * Telephone audio ⇄ Gemini Live audio. Pure, no imports: `npm run test:voicecalls`.
 *
 * A phone call through Twilio Media Streams is 8 kHz G.711 μ-law, one byte a
 * sample, in 20 ms frames of base64. Gemini Live takes 16-bit little-endian
 * PCM at 16 kHz and speaks 16-bit PCM at 24 kHz. So each direction is a codec
 * change and a rate change:
 *
 *   caller → Gemini   μ-law 8k  → PCM16 8k  → PCM16 16k   (`MulawUp`)
 *   Gemini → caller   PCM16 24k → PCM16 8k  → μ-law 8k    (`MulawDown`)
 *
 * Both are classes because audio arrives in chunks and the arithmetic spans
 * chunk edges: interpolation needs the previous chunk's last sample, and a
 * 24k chunk whose length is not a multiple of three leaves samples for the
 * next. Done statelessly, every 20 ms frame would click at its boundary —
 * fifty clicks a second is a buzz the caller hears under every word.
 *
 * Quality is telephone quality on purpose. The 3:1 decimation averages each
 * group of three samples, a box filter whose first null sits at 8 kHz: crude
 * next to a polyphase filter, inaudible on a phone line that cuts at 3.4 kHz.
 */

const BIAS = 0x84;
const CLIP = 32635;

/** One μ-law byte → a 16-bit sample (G.711). */
export function mulawDecode(u: number): number {
  const v = ~u & 0xff;
  const sign = v & 0x80;
  const exponent = (v >> 4) & 0x07;
  const mantissa = v & 0x0f;
  const sample = (((mantissa << 3) + BIAS) << exponent) - BIAS;
  return sign ? -sample : sample;
}

/** One 16-bit sample → a μ-law byte (G.711). */
export function mulawEncode(sample: number): number {
  let s = Math.max(-32768, Math.min(32767, Math.round(sample)));
  const sign = s < 0 ? 0x80 : 0;
  if (sign) s = -s;
  if (s > CLIP) s = CLIP;
  s += BIAS;
  let exponent = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exponent > 0; exponent--, mask >>= 1) { /* find the top bit */ }
  const mantissa = (s >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

/* 256 entries: decoding is a lookup, since it runs 8,000 times a second a call. */
const DECODE = new Int16Array(256);
for (let i = 0; i < 256; i++) DECODE[i] = mulawDecode(i);

/** Caller → Gemini: μ-law 8 kHz bytes in, PCM16 16 kHz samples out. */
export class MulawUp {
  private prev = 0;

  push(mulaw: Uint8Array): Int16Array {
    const out = new Int16Array(mulaw.length * 2);
    let prev = this.prev;
    for (let i = 0; i < mulaw.length; i++) {
      const x = DECODE[mulaw[i]];
      /* The midpoint between the last sample and this one, then this one:
         linear interpolation, carried across chunk edges by `prev`. */
      out[2 * i] = (prev + x) >> 1;
      out[2 * i + 1] = x;
      prev = x;
    }
    this.prev = prev;
    return out;
  }
}

/** Gemini → caller: PCM16 24 kHz little-endian bytes in, μ-law 8 kHz bytes out. */
export class MulawDown {
  /* Samples (0–2) waiting for a group of three, and an odd byte waiting for its pair. */
  private held: number[] = [];
  private oddByte = -1;

  push(pcmLE: Uint8Array): Uint8Array {
    let bytes = pcmLE;
    if (this.oddByte >= 0) {
      bytes = new Uint8Array(pcmLE.length + 1);
      bytes[0] = this.oddByte;
      bytes.set(pcmLE, 1);
      this.oddByte = -1;
    }
    const whole = bytes.length - (bytes.length % 2);
    if (whole < bytes.length) this.oddByte = bytes[bytes.length - 1];
    const view = new DataView(bytes.buffer, bytes.byteOffset, whole);
    const n = whole / 2;
    const all = new Int16Array(this.held.length + n);
    all.set(this.held);
    for (let i = 0; i < n; i++) all[this.held.length + i] = view.getInt16(i * 2, true);
    const groups = Math.floor(all.length / 3);
    const out = new Uint8Array(groups);
    for (let g = 0; g < groups; g++) out[g] = mulawEncode((all[3 * g] + all[3 * g + 1] + all[3 * g + 2]) / 3);
    /* Fewer than three left over: kept for the next chunk. */
    this.held = Array.from(all.subarray(groups * 3));
    return out;
  }
}

/** PCM16 samples → little-endian bytes. */
export function pcm16ToBytes(pcm: Int16Array): Uint8Array {
  const out = new Uint8Array(pcm.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < pcm.length; i++) view.setInt16(i * 2, pcm[i], true);
  return out;
}

export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  /* In slices: String.fromCharCode(...all) overflows the stack on a long chunk. */
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
