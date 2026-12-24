/**
 * Talk live, tried by the testing site itself against the real Google.
 *
 * The mock tests (test/talkLive.e2e.mjs) prove our half with a stand-in. Only
 * a talk on the real key, from Cloudflare, proves Google's half, and that was
 * waiting on somebody pressing the button and telling us what they heard
 * (owner, 2026-12-24: two rounds of that, and the record stayed empty). So the
 * minute cron holds one short talk of its own: a ticket, the socket through
 * the site's own address, Protron's spoken greeting, and then that greeting
 * played back to it as the microphone. "Heard" is Google's own transcript of it.
 *
 * It costs one short live talk on the operator's key, so it runs once per
 * REVISION and, only if that failed, up to twice more. Change REVISION to ask
 * again. Testing only: live binds no LIVE_LINES. Nothing of any customer's is
 * in it, and the result is a row in crm_live_attempts with via = 'check'.
 */
import { nowIso, type Env } from './db';
import { handleLive, newTicket } from '../routes/live';

const REVISION = '1';
const TRIES = 3, APART_MS = 5 * 60_000;
/** The whole talk, however it goes. */
const LIMIT_MS = 50_000;
const FRAME = 1_600;   // 100 ms at 16 kHz

/** 24 kHz speech as the 16 kHz a microphone sends. */
export function toMic(pcm: Int16Array): Int16Array {
  const out = new Int16Array(Math.floor(pcm.length * 2 / 3));
  for (let i = 0; i < out.length; i++) {
    const at = i * 1.5, j = Math.floor(at), next = pcm[Math.min(j + 1, pcm.length - 1)];
    out[i] = Math.round(pcm[j] + (next - pcm[j]) * (at - j));
  }
  return out;
}

const b64 = (a: Int16Array): string => {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** The site's own address first, as a browser comes; past it when a Worker may not call itself. */
async function openSocket(env: Env, ctx: ExecutionContext): Promise<{ ws: WebSocket; by: string } | { error: string }> {
  let said = '';
  for (const by of ['address', 'inside'] as const) {
    const url = `${(env.APP_ORIGIN ?? 'https://local').replace(/\/$/, '')}/api/live.php?ticket=${await newTicket(env, '', 'assist', 'line')}`;
    const init = { headers: { Upgrade: 'websocket' } };
    /* Raced, never aborted: an abort signal goes on holding the socket, and cut the talk at ten seconds. */
    try {
      const r = by === 'address' ? await Promise.race([fetch(url, init), sleep(10_000).then(() => { throw new Error('no answer'); })]) : await handleLive(new Request(url, init), env, ctx);
      if (r.webSocket) { r.webSocket.accept(); return { ws: r.webSocket, by: said ? `${by} (address: ${said})` : by }; }
      said = `HTTP ${r.status}`;
    } catch (e) { said = String(e instanceof Error ? e.message : e).slice(0, 60); }
  }
  return { error: `the socket did not open: ${said}` };
}

interface Seen { ready: boolean; error: string; pcm: Int16Array[]; said: string; heard: string; turns: number; answer: number; answered: string }

async function talk(env: Env, ctx: ExecutionContext): Promise<{ why: string; note: string }> {
  const opened = await openSocket(env, ctx);
  if ('error' in opened) return { why: opened.error, note: '' };
  const { ws, by } = opened;
  const s: Seen = { ready: false, error: '', pcm: [], said: '', heard: '', turns: 0, answer: 0, answered: '' };
  let playing = false;
  ws.addEventListener('message', ev => {
    let m: { pc?: { ready?: boolean; error?: string }; serverContent?: { turnComplete?: boolean; inputTranscription?: { text?: string }; outputTranscription?: { text?: string }; modelTurn?: { parts?: { inlineData?: { data?: string } }[] } } };
    try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data)) as typeof m; } catch { return; }
    if (m.pc?.ready) s.ready = true;
    if (m.pc?.error) s.error ||= m.pc.error;
    const c = m.serverContent;
    if (!c) return;
    s.heard += c.inputTranscription?.text ?? '';
    if (playing) s.answered += c.outputTranscription?.text ?? ''; else s.said += c.outputTranscription?.text ?? '';
    for (const p of c.modelTurn?.parts ?? []) {
      if (!p.inlineData?.data) continue;
      const bytes = Uint8Array.from(atob(p.inlineData.data), x => x.charCodeAt(0));
      if (playing) s.answer += bytes.length >> 1; else s.pcm.push(new Int16Array(bytes.buffer, 0, bytes.length >> 1));
    }
    if (c.turnComplete) s.turns++;
  });
  let shut = false;
  ws.addEventListener('close', () => { shut = true; });
  const t0 = Date.now(), left = () => Date.now() - t0 < LIMIT_MS;
  const until = async (f: () => boolean, ms: number) => { const by2 = Date.now() + ms; while (!f() && !shut && !s.error && left() && Date.now() < by2) await sleep(100); return f(); };
  const done = (why: string) => {
    try { ws.close(1000, 'check over'); } catch { /* closed */ }
    const q = (x: string) => `“${x.trim().replace(/\s+/g, ' ').slice(0, 45)}”`;
    const samples = s.pcm.reduce((n, p) => n + p.length, 0);
    return { why: why === 'ok' ? why : `${why}${s.error ? `: ${s.error}` : shut ? ': closed' : ''}`, note: `by ${by}; spoke ${(samples / 24_000).toFixed(1)} s ${q(s.said)}; heard ${q(s.heard)}; answered ${(s.answer / 24_000).toFixed(1)} s ${q(s.answered)}` };
  };

  ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text: 'This is an automatic check of the voice line. Nobody is here and there is nothing to do. Say this one sentence and nothing else: "Hello Protron, can you hear me clearly today?"' }] }], turnComplete: true } }));
  if (!await until(() => s.ready, 25_000)) return done('Google was not ready');
  if (!await until(() => s.turns > 0 && s.pcm.length > 0, 15_000)) return done('Protron did not speak');

  /* Its own words, back at the speed a person says them, then quiet: the quiet is what ends a turn. */
  playing = true;
  const voice = new Int16Array(s.pcm.reduce((n, p) => n + p.length, 0));
  s.pcm.reduce((n, p) => { voice.set(p, n); return n + p.length; }, 0);
  const mic = toMic(voice).subarray(0, 8 * 16_000);
  for (let i = 0; !shut && !s.error && left() && (i < mic.length || !(s.heard && s.answer)) && i < mic.length + 12 * 16_000; i += FRAME) {
    const frame = new Int16Array(FRAME);
    frame.set(mic.subarray(i, i + FRAME));
    try { ws.send(JSON.stringify({ realtimeInput: { audio: { data: b64(frame), mimeType: 'audio/pcm;rate=16000' } } })); } catch { break; }
    await sleep(100);
  }
  if (!s.heard) return done('Protron did not hear');
  if (!s.answer) return done('Protron heard but did not answer');
  return done('ok');
}

let settled = false;

/** From the minute cron. Quick to say no: once it has passed, one flag in this isolate. */
export async function runLiveCheck(env: Env, ctx: ExecutionContext): Promise<string | null> {
  if (!env.LIVE_LINES || settled) return null;
  const { results } = await env.DB.prepare("SELECT why, created_at FROM crm_live_attempts WHERE id LIKE ? AND via = 'check' ORDER BY created_at DESC")
    .bind(`check-${REVISION}-%`).all<{ why: string; created_at: string }>();
  if (results.some(r => r.why === 'ok') || results.length >= TRIES) { settled = true; return null; }
  if (results[0] && Date.now() - Date.parse(results[0].created_at) < APART_MS) return null;
  /* Two ticks at once: the id is the lock. */
  const id = `check-${REVISION}-${results.length + 1}`;
  const mine = await env.DB.prepare("INSERT OR IGNORE INTO crm_live_attempts (id, account_id, mode, via, created_at) VALUES (?, '', 'assist', 'check', ?)").bind(id, nowIso()).run();
  if (!mine.meta.changes) return null;
  const r = await talk(env, ctx).catch(e => ({ why: `fault: ${String(e)}`, note: '' }));
  await env.DB.prepare('UPDATE crm_live_attempts SET why = ?, page_said = ?, ended_at = ? WHERE id = ?').bind(r.why.slice(0, 200), r.note.slice(0, 300), nowIso(), id).run();
  return r.why;
}
