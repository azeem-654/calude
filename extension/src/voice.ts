/**
 * Voice in the side panel: the microphone in, Protron's voice out.
 *
 * A side panel cannot show Chrome's microphone prompt, so the first time the
 * customer presses the mic, permission.html opens in a tab and asks once;
 * after that the extension's origin has the permission and the panel records
 * directly. Recording stops by itself after ~1.8 s of quiet once speech has
 * started (a loudness gate measured against the room), or when the mic is
 * pressed again.
 */
import { toBase64 } from './browser';

export async function micAllowed(): Promise<boolean> {
  try {
    const p = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    return p.state === 'granted';
  } catch { return false; }
}

export function askForMic(): void {
  void chrome.tabs.create({ url: chrome.runtime.getURL('permission.html'), active: true });
}

export interface Recording { stop(): void; done: Promise<{ mime: string; audio: string } | null> }

/*
 * When to stop by itself (local test B, 2026-12-14: "I did not catch that"
 * every time). It used to stop 1.4 s after the first sample above a fixed
 * 0.02 — so the click of pressing the mic counted as speech, and recording
 * ended before the customer had said a word. Now:
 *  - the first 400 ms only measure the room (the click falls in it), and
 *    "loud" is well above that room's level, never below LOUD_MIN;
 *  - speech is at least SPEECH_MS of loud frames, not one sample;
 *  - after speech, QUIET_MS of quiet ends it;
 *  - pressing the mic again sends what was recorded, judged or not — the
 *    customer knows they spoke even when the gate does not.
 */
const SETTLE_MS = 400;
const SPEECH_MS = 300;
const QUIET_MS = 1800;
const NOTHING_SAID_MS = 10000;
const LONGEST_MS = 60000;
const LOUD_MIN = 0.012;
const FRAME_MS = 80;

/** Starts recording; `onLevel` gets 0..1 for the button's glow. Resolves null when nothing was said. */
export async function record(onLevel: (lvl: number) => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
  const rec = new MediaRecorder(stream, { mimeType: mime });
  const chunks: Blob[] = [];
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const ctx = new AudioContext();
  const an = ctx.createAnalyser();
  an.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Float32Array(an.fftSize);
  const started = Date.now();
  let spoke = false, lastLoud = 0, timer = 0, loudMs = 0, byHand = false;
  let floor = 0, floorN = 0;

  const done = new Promise<{ mime: string; audio: string } | null>(resolve => {
    rec.onstop = async () => {
      clearInterval(timer);
      stream.getTracks().forEach(t => t.stop());
      void ctx.close();
      onLevel(0);
      const long = Date.now() - started > 700;
      if (!chunks.length || !(spoke || (byHand && long))) { resolve(null); return; }
      const blob = new Blob(chunks, { type: 'audio/webm' });
      resolve({ mime: 'audio/webm', audio: await toBase64(blob) });
    };
  });
  const stop = () => { if (rec.state !== 'inactive') rec.stop(); };
  timer = window.setInterval(() => {
    an.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    const rms = Math.sqrt(sum / buf.length);
    onLevel(Math.min(1, rms * 8));
    const now = Date.now();
    if (now - started < SETTLE_MS) { floor += rms; floorN++; return; }
    const loud = Math.max(LOUD_MIN, (floorN ? floor / floorN : 0) * 3);
    if (rms > loud) {
      loudMs += FRAME_MS;
      if (loudMs >= SPEECH_MS) { spoke = true; lastLoud = now; }
    } else if (!spoke) loudMs = Math.max(0, loudMs - FRAME_MS / 2);
    if ((spoke && now - lastLoud > QUIET_MS) || (!spoke && now - started > NOTHING_SAID_MS) || now - started > LONGEST_MS) stop();
  }, FRAME_MS);
  rec.start(250);
  return { stop: () => { byHand = true; stop(); }, done };
}

/* ── Speaking ── */

let out: AudioContext | null = null;
let playing: AudioBufferSourceNode | null = null;

export function stopSpeaking(): void {
  try { playing?.stop(); } catch { /* already ended */ }
  playing = null;
  speechSynthesis?.cancel();
}

/** Plays base64 PCM16 mono at `rate`; resolves when it ends. */
export async function playPcm(b64: string, rate: number): Promise<void> {
  stopSpeaking();
  const bin = atob(b64);
  const n = Math.floor(bin.length / 2);
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
    if (v >= 0x8000) v -= 0x10000;
    f[i] = v / 0x8000;
  }
  out ??= new AudioContext();
  if (out.state === 'suspended') await out.resume();
  const ab = out.createBuffer(1, n, rate || 24000);
  ab.copyToChannel(f, 0);
  const src = out.createBufferSource();
  src.buffer = ab;
  src.connect(out.destination);
  playing = src;
  await new Promise<void>(r => { src.onended = () => r(); src.start(); });
  if (playing === src) playing = null;
}

/** When the account has no AI voice: the browser's own. */
export function speakWithBrowser(text: string): void {
  stopSpeaking();
  try { speechSynthesis.speak(new SpeechSynthesisUtterance(text)); } catch { /* no voices */ }
}
