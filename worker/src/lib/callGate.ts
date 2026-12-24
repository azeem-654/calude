/**
 * The one door every AI phone call goes out through.
 *
 * "Call me to test", a call started from the customer journey, and a call the
 * cron places at 3:58 all ask `checkCall` and then `dialCall`, so a scheduled
 * call can never skip something the button checks. The journey's calls are
 * asked more than the button is: whether this person agreed to this kind of
 * call by an AI, whether they are on the do-not-call list, and what time it is
 * where they are (lib/callJourney.ts gateProblem decides; this reads).
 */
import { nowIso, type Env } from './db';
import { loadAiKey } from './ai';
import { poolKeysFor } from './aiPool';
import { isOpenRouterKey } from './openrouter';
import { check as allowanceCheck, refusalBody } from './allowanceStore';
import { rateLimit } from './rateLimit';
import { withinHours, type AgentConfig } from './agentBrain';
import { E164, isOptedOut } from './sms';
import { phoneKey } from './leadRevenue';
import { rid } from './engagement';
import { startVoiceSession, streamSecret, type VoiceResult } from './voice';
import { OUTBOUND_TOKEN_MS, signStreamToken, streamTwiml, type VoiceAgentRow } from './voiceCall';
import { lineOf, type Side } from './webLine';
import { gateProblem, isConsentKind, type ConsentKind, type Purpose } from './callJourney';

/** The keys the install can hold a live session on. Asks nothing of Google. */
export async function liveKeys(env: Env, accountId: string): Promise<string[]> {
  const first = await loadAiKey(env, accountId);
  return first ? poolKeysFor(first).filter(k => !isOpenRouterKey(k)) : [];
}

/* ── Do not call ───────────────────────────────────────────────────────── */

export async function onDoNotCall(env: Env, accountId: string, phone: string): Promise<boolean> {
  return !!(await env.DB.prepare('SELECT 1 AS n FROM crm_rev_dnc WHERE account_id = ? AND phone = ?').bind(accountId, phoneKey(phone)).first());
}

/** "Do not call me": on the list at once, every consent taken back, and every waiting call to them cancelled. */
export async function doNotCall(env: Env, accountId: string, phone: string, reason: string, by: string): Promise<void> {
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO crm_rev_dnc (account_id, phone, reason, added_by, added_at) VALUES (?, ?, ?, ?, ?)').bind(accountId, phoneKey(phone), reason.slice(0, 200), by.slice(0, 200), at),
    env.DB.prepare("UPDATE crm_call_consents SET revoked_at = ? WHERE account_id = ? AND phone = ? AND revoked_at = ''").bind(at, accountId, phone),
    env.DB.prepare("UPDATE crm_call_jobs SET status = 'cancelled', last_error = 'They asked not to be called.', updated_at = ? WHERE account_id = ? AND to_number = ? AND status = 'waiting'").bind(at, accountId, phone),
    env.DB.prepare("UPDATE crm_journeys SET status = 'stopped', stopped_at = ?, stopped_by = ?, updated_at = ? WHERE account_id = ? AND phone = ? AND stopped_at = ''").bind(at, 'the customer asked', at, accountId, phone),
  ]);
}

/* ── Consent ───────────────────────────────────────────────────────────── */

export async function consentsOf(env: Env, accountId: string, phone: string): Promise<ConsentKind[]> {
  const { results } = await env.DB.prepare("SELECT purpose FROM crm_call_consents WHERE account_id = ? AND phone = ? AND revoked_at = ''")
    .bind(accountId, phone).all<{ purpose: string }>();
  return (results ?? []).map(r => r.purpose).filter(isConsentKind);
}

export async function recordCallConsent(env: Env, accountId: string, o: { phone: string; purpose: ConsentKind; wording: string; method: string; place: string; by: string }): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO crm_call_consents (id, account_id, phone, purpose, wording, method, place, recorded_by, at, revoked_at) VALUES (?,?,?,?,?,?,?,?,?, '')
     ON CONFLICT(account_id, phone, purpose) DO UPDATE SET wording = excluded.wording, method = excluded.method, place = excluded.place,
       recorded_by = excluded.recorded_by, at = excluded.at, revoked_at = ''`,
  ).bind(rid('cc'), accountId, o.phone, o.purpose, o.wording.slice(0, 1000), o.method.slice(0, 80), o.place.slice(0, 200), o.by.slice(0, 200), nowIso()).run();
}

/* ── The checks ────────────────────────────────────────────────────────── */

export interface CallAsk {
  accountId: string;
  voice: (VoiceAgentRow & { provider: string }) | null;
  to: string;
  origin: string;
  viaVapi?: boolean;
  /** Carried to a web page instead of the telephone network (lib/webPhone.ts). */
  web?: { journeyId: string; side: Side; from: string };
  /** A journey's call: its purpose brings the consent, list and hours checks. Absent for "Call me to test". */
  journey?: { purpose: Purpose; timezone: string; stopped: boolean };
}
export type CallCheck =
  | { ok: true; left: number }
  | { ok: false; code: string; says: string; status: number; extra: Record<string, unknown>; /** Worth asking again in a minute. */ later?: boolean };

export async function checkCall(env: Env, a: CallAsk): Promise<CallCheck> {
  const no = (code: string, says: string, status = 200, extra: Record<string, unknown> = {}, later = false): CallCheck => ({ ok: false, code, says, status, extra, later });
  const { accountId, voice, to } = a;
  if (!voice) return no('no_agent', 'Choose a saved voice agent first.', 404);
  if (!E164.test(to)) return no('number', 'Enter the number in international format, e.g. +15551234567.', 200, { field: 'callTo' });
  if (!a.web && !a.viaVapi && (voice.provider !== 'twilio' || !E164.test(voice.phone_number))) return no('no_number', 'Choose this agent’s Twilio number first — calls go out from it.', 200, { field: 'voiceNumber' });
  if (a.viaVapi && !E164.test(voice.phone_number)) return no('no_number', 'Give this agent a number on Vapi first — calls go out from it. A free Vapi number answers calls only; import your Twilio number to call out.', 200, { field: 'vapiNumber' });
  const optedOut = await isOptedOut(env, accountId, to);
  if (optedOut) return no('opted_out', `${to} has asked this workspace to stop contacting them (they replied STOP), so it will not be called.`, 409, { field: 'callTo' });
  if (a.journey) {
    const problem = gateProblem({
      purpose: a.journey.purpose, optedOut, onDnc: await onDoNotCall(env, accountId, to), consents: await consentsOf(env, accountId, to),
      timezone: a.journey.timezone, stopped: a.journey.stopped, atMs: Date.now(),
    });
    if (problem) return no(problem.code, problem.says, 200, { code: problem.code });
  }
  const agent = voice.agent_id
    ? await env.DB.prepare('SELECT * FROM crm_ai_agents WHERE id = ? AND account_id = ?').bind(voice.agent_id, accountId).first<AgentConfig>()
    : null;
  if (agent && !withinHours(agent)) {
    return no('agent_hours', `It is outside ${agent.name}’s hours (${agent.hours_from}–${agent.hours_to}, ${agent.hours_days}, ${agent.timezone}). Calls go out only while it is open — change the hours on the AI agent if this is wrong.`);
  }
  /* Web phones ring only pages somebody opened, and one rehearsal is five or six calls. */
  const max = a.web ? 90 : 20;
  const lim = await rateLimit(env, { what: a.web ? 'web-phone-call' : 'voice-call', who: accountId, max, windowSeconds: 3600 });
  if (!lim.allowed) return no('hourly_limit', `That is ${max} calls this hour from this workspace. Try again in ${Math.ceil(lim.retryAfter / 60)} minutes.`, 429, {}, true);
  const room = await allowanceCheck(env, accountId, 'voice_minutes', 1);
  if (!room.ok) return no('minutes', room.message, 402, refusalBody(room));
  if (!a.viaVapi && !(await liveKeys(env, accountId)).length) return no('no_ai', 'Phone calls need a Google AI key that can hold a live conversation, and this install has none. Nothing was dialled.');
  if (!/^https:\/\//.test(a.origin)) return no('no_https', 'This install has no https address for the call to report back to. Nothing was dialled.');
  return { ok: true, left: typeof room.left === 'number' ? room.left : -1 };
}

async function ringWebPhone(env: Env, o: { journeyId: string; side: Side; from: string; accountId: string; sessionId: string; origin: string }): Promise<VoiceResult> {
  const line = lineOf(env, o.journeyId);
  if (!line) return { ok: false, error: 'Web phones are not available on this install.' };
  const token = await signStreamToken(await streamSecret(env), o.sessionId, o.accountId, Date.now() + OUTBOUND_TOKEN_MS);
  const r = await line.dial({ journeyId: o.journeyId, accountId: o.accountId, sessionId: o.sessionId, side: o.side, from: o.from, twiml: streamTwiml(o.origin, token) });
  return r.ok ? { ok: true, ref: r.sid } : { ok: false, error: r.error };
}

export interface Placed { ok: boolean; sessionId: string; error: string }

/** Write the call down, then dial. Only ever after `checkCall` said yes. */
export async function dialCall(env: Env, a: CallAsk & { by: string; left: number; purpose?: Purpose; journeyId?: string; jobId?: string; personId?: string }): Promise<Placed> {
  const voice = a.voice!;
  const sessionId = rid('call');
  const now = nowIso();
  await env.DB.prepare(
    `INSERT INTO crm_voice_sessions (id, account_id, voice_agent_id, person_id, direction, from_number, to_number, status, started_by, provider, channel, purpose, journey_id, job_id, created_at, updated_at)
     VALUES (?,?,?,?, 'outbound', ?,?, 'queued', ?, ?,?, ?,?,?, ?,?)`,
  ).bind(sessionId, a.accountId, voice.id, a.personId ?? '', a.web ? '' : voice.phone_number, a.to, a.by, a.web ? 'web' : a.viaVapi ? 'vapi' : 'twilio', a.web ? 'webphone' : 'phone', a.purpose ?? '', a.journeyId ?? '', a.jobId ?? '', now, now).run();
  /* Before Twilio is asked, so that a call which fails on the wire still finds its job. */
  if (a.jobId) await env.DB.prepare('UPDATE crm_call_jobs SET session_id = ?, updated_at = ? WHERE id = ? AND account_id = ?').bind(sessionId, now, a.jobId, a.accountId).run();
  const r = a.web ? await ringWebPhone(env, { ...a.web, accountId: a.accountId, sessionId, origin: a.origin }) : await startVoiceSession(env, {
    accountId: a.accountId, voiceAgentId: voice.id, toNumber: a.to, fromNumber: voice.phone_number,
    agentId: voice.agent_id, sessionId, origin: a.origin,
    /* The call is cut at the plan's minutes left (and fifteen), as the Twilio bridge cuts its own. */
    maxSeconds: Math.min(15, a.left >= 0 ? Math.max(1, a.left) : 15) * 60,
  });
  if (!r.ok) {
    /* A web phone whose page is closed is tried every few seconds until it is
       back. Nothing rang, so it is not a call: a hundred of these buried the
       real ones in the log. The job keeps why it is waiting. */
    if (a.web && a.jobId && /web phone is (not switched on|on another call)/.test(r.error ?? '')) {
      await env.DB.batch([
        env.DB.prepare("UPDATE crm_call_jobs SET session_id = '' WHERE id = ? AND session_id = ?").bind(a.jobId, sessionId),
        env.DB.prepare('DELETE FROM crm_voice_sessions WHERE id = ? AND account_id = ?').bind(sessionId, a.accountId),
      ]);
      return { ok: false, sessionId: '', error: r.error ?? '' };
    }
    await env.DB.prepare("UPDATE crm_voice_sessions SET status = 'ended', outcome = 'not placed', ended_at = ?, updated_at = ? WHERE id = ?").bind(now, now, sessionId).run();
    return { ok: false, sessionId, error: r.error ?? 'The call could not be placed.' };
  }
  await env.DB.prepare("UPDATE crm_voice_sessions SET provider_ref = CASE WHEN provider_ref = '' THEN ? ELSE provider_ref END, status = CASE WHEN status = 'queued' THEN 'ringing' ELSE status END, updated_at = ? WHERE id = ?")
    .bind(r.ref ?? '', nowIso(), sessionId).run();
  return { ok: true, sessionId, error: '' };
}
