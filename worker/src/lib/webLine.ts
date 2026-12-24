/**
 * Reaching a web phone (lib/webPhone.ts) from the code that places calls.
 *
 * Kept apart from the line itself so that the call queue and the audio bridge
 * can ask for a call, a redirect or a text without loading the line, which
 * loads them. A web call's reference is `WL|<journey>|<hex>`: the journey names
 * the line that carries it, and nothing of Twilio's looks like it.
 */
import type { Env } from './db';

export type Side = 'owner' | 'customer';
export interface WebDial { journeyId: string; accountId: string; sessionId: string; side: Side; twiml: string; from: string }
export interface WebLine {
  dial(o: WebDial): Promise<{ ok: boolean; sid: string; error: string }>;
  redirect(sid: string, twiml: string): Promise<{ ok: boolean; error: string }>;
  text(side: Side, body: string): Promise<boolean>;
  state(): Promise<{ owner: boolean; customer: boolean }>;
}

/** How long a phone's link works. A rehearsal is over in minutes; the rest is for coming back to it. */
export const LINK_MS = 3 * 86_400_000;
export const isWebCall = (sid: string): boolean => /^WL\|[A-Za-z0-9_-]{4,80}\|[0-9a-f]{32}$/.test(sid);
export const webReady = (env: Env): boolean => !!env.CALL_LINES;
export const newToken = (): string => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

export function lineOf(env: Env, journeyId: string): WebLine | null {
  const ns = env.CALL_LINES;
  /* An object stays for good in the data centre it was first opened from, and
     Google answers its AI only from countries it serves. Left to chance, one
     customer's line could reach the AI and the next one's never could
     (2026-12-24). Only the first call for a customer heeds the hint. */
  return ns ? ns.get(ns.idFromName(journeyId), { locationHint: 'weur' }) as unknown as WebLine : null;
}

export async function moveWebCall(env: Env, sid: string, twiml: string): Promise<{ ok: boolean; error: string }> {
  const line = isWebCall(sid) ? lineOf(env, sid.split('|')[1]) : null;
  if (!line) return { ok: false, error: 'No call to change.' };
  return line.redirect(sid, twiml).catch(e => ({ ok: false, error: String(e) }));
}

/** A text message shown on the web phone's page. False when that page is not open: nothing was delivered. */
export async function textWebPhone(env: Env, journeyId: string, side: Side, body: string): Promise<boolean> {
  return (await lineOf(env, journeyId)?.text(side, body).catch(() => false)) ?? false;
}

export const webPhoneLink = (origin: string, token: string): string => `${origin}/api/web-phone.php?t=${token}`;

/* ── The call instructions a line can follow ───────────────────────────────
 *
 * The journey speaks to every carrier in TwiML (lib/callJourney.ts,
 * lib/voiceCall.ts). A line reads back only what those files write, so this is
 * a reader of our own strings and not of TwiML at large. Pure:
 * `npm run test:calljourney`.
 */
export type Verb =
  | { v: 'say'; text: string } | { v: 'pause'; seconds: number } | { v: 'hangup' } | { v: 'number' }
  | { v: 'connect'; token: string } | { v: 'listen'; token: string } | { v: 'unlisten' }
  | { v: 'room'; what: string; meetingId: string; limit: number };

const plain = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function verbsOf(twiml: string): Verb[] {
  const out: Verb[] = [];
  const re = /<Say>([\s\S]*?)<\/Say>|<Pause length="(\d+)"\/>|<(Hangup)\/>|<Connect><Stream[^>]*><Parameter name="t" value="([^"]*)"\/><\/Stream><\/Connect>|<Start><Stream[^>]*><Parameter name="t" value="([^"]*)"\/><\/Stream><\/Start>|<(Stop)>[\s\S]*?<\/Stop>|<Dial([^>]*)>([\s\S]*?)<\/Dial>/g;
  for (const m of twiml.matchAll(re)) {
    if (m[1] !== undefined) out.push({ v: 'say', text: plain(m[1]) });
    else if (m[2]) out.push({ v: 'pause', seconds: Number(m[2]) });
    else if (m[3]) out.push({ v: 'hangup' });
    else if (m[4]) out.push({ v: 'connect', token: plain(m[4]) });
    else if (m[5]) out.push({ v: 'listen', token: plain(m[5]) });
    else if (m[6]) out.push({ v: 'unlisten' });
    else if (m[7] !== undefined) {
      const action = plain(/action="([^"]*)"/.exec(m[7])?.[1] ?? '');
      const q = new URLSearchParams(action.split('?')[1] ?? '');
      if (/<Conference/.test(m[8] ?? '') && q.get('m')) out.push({ v: 'room', what: q.get('w') ?? '', meetingId: q.get('m')!, limit: Number(/timeLimit="(\d+)"/.exec(m[7])?.[1] ?? 3600) });
      else out.push({ v: 'number' });
    }
  }
  return out;
}
