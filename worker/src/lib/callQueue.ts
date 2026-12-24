/**
 * Calls placed at a time, and the three-way call they lead to.
 *
 * ── The clock ──
 *
 * The main cron runs every five minutes, which is no use for "3:58". The
 * every-minute cron (index.ts VIDEO_CRON) runs `runCallQueue` beside Video
 * Studio, each in its own waitUntil so neither can stop the other. A run
 * watches the queue for its minute and dials on the second a job is due.
 * Claiming is one UPDATE that only succeeds on a waiting row, so two runs
 * that overlap cannot both dial, and a job cancelled while it was being
 * waited for is simply no longer there to claim.
 *
 * ── Late ──
 *
 * A job more than ten minutes past its promised time is not placed. It is
 * marked missed and the owner is told: a "your customer is ready" at 4:25 is
 * worse than an apology.
 *
 * ── One phone, one call ──
 *
 * A number that is on a call of ours now is never rung: the job waits a few
 * seconds and looks again. The connecting call also waits until the owner is
 * really on the line — a customer must not answer to an empty room.
 */
import { nowIso, type Env } from './db';
import { recordEvent, rid } from './engagement';
import { pushToWorkspace } from './push';
import { deliver, canSend, fromAddressOf } from './deliver';
import { ownerEmailOf } from './allowanceStore';
import { loadSmsConfig, sendSms } from './sms';
import { announce, redirectCall } from './voiceTwilio';
import { streamSecret } from './voice';
import { signStreamToken, type VoiceAgentRow } from './voiceCall';
import { checkCall, dialCall } from './callGate';
import { isWebCall, moveWebCall, textWebPhone, type Side } from './webLine';
import {
  MEETING_MAX_MS, PURPOSES, backToAiTwiml, bookingCallTimes, isPurpose, lateness, ownerRoomTwiml, readSettings, sayWhen,
  type CallSettings, type Purpose, type Step,
} from './callJourney';

/* ── Rows ──────────────────────────────────────────────────────────────── */

export interface JourneyRow {
  id: string; account_id: string; voice_agent_id: string; person_id: string; name: string; phone: string; email: string; timezone: string;
  need: string; source: string; demo: number; owner_phone: string; owner_tz: string; status: string; booking_id: string; booking_at: string;
  /** 'web': its two phones are web pages (lib/webPhone.ts), opened by these tokens. */
  line: string; owner_line: string; customer_line: string;
  quote_id: string; steps: string; stopped_at: string; stopped_by: string; created_by: string; created_at: string; updated_at: string;
}
export interface JobRow {
  id: string; account_id: string; journey_id: string; purpose: string; person_id: string; booking_id: string; quote_id: string; to_number: string;
  due_at: string; try_at: string; status: string; attempts: number; last_error: string; session_id: string; unique_key: string; created_at: string; updated_at: string;
}
export interface MeetingRow {
  id: string; account_id: string; journey_id: string; booking_id: string; room: string; max_seconds: number; warned_at: string;
  owner_session_id: string; owner_sid: string; customer_session_id: string; customer_sid: string; conference_sid: string;
  owner_joined_at: string; customer_joined_at: string; notes_ok: number; ended_at: string; ended_by: string; back_at: string;
  transcript: string; notes: string; notes_state: string; notes_error: string; created_at: string; updated_at: string;
}
export interface StreamRow { id: string; account_id: string; session_id: string; meeting_id: string; kind: string; used_at: string; created_at: string }

const MAX_ATTEMPTS = 3;
const iso = (ms: number) => new Date(ms).toISOString();
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
export const callOrigin = (env: Env) => (env.APP_ORIGIN ?? '').trim().replace(/\/+$/, '');

export async function loadCallSettings(env: Env, accountId: string): Promise<CallSettings> {
  const row = await env.DB.prepare('SELECT data FROM crm_call_settings WHERE account_id = ?').bind(accountId).first<{ data: string }>();
  return readSettings(row?.data);
}
export const loadJourney = (env: Env, accountId: string, id: string) =>
  env.DB.prepare('SELECT * FROM crm_journeys WHERE id = ? AND account_id = ?').bind(id, accountId).first<JourneyRow>();
export const loadMeeting = (env: Env, accountId: string, id: string) =>
  env.DB.prepare('SELECT * FROM crm_meetings WHERE id = ? AND account_id = ?').bind(id, accountId).first<MeetingRow>();

/** Who the owner is for this customer: a rehearsal names its own phone, everyone else has the settings'. */
export const ownerOf = (j: JourneyRow | null, s: CallSettings) => ({ phone: j?.owner_phone || s.ownerPhone, timezone: j?.owner_tz || s.ownerTimezone, name: s.ownerName || 'the owner' });

/** A step happened. Written once: the first time is the true one. */
export async function markStep(env: Env, accountId: string, journeyId: string, step: Step, at = nowIso()): Promise<void> {
  if (!journeyId) return;
  await env.DB.prepare(`UPDATE crm_journeys SET steps = json_set(steps, '$.${step}', ?), updated_at = ? WHERE id = ? AND account_id = ? AND json_extract(steps, '$.${step}') IS NULL`)
    .bind(at, at, journeyId, accountId).run();
}

/** Tell the owner in the app: the timeline and their phone; by email too when it is something that did not happen. */
export async function tellOwner(
  env: Env, accountId: string, j: JourneyRow | null, title: string, body: string, byEmail = false,
  /** Given while somebody is on the line: the app is told now, and the email leaves behind the call. */
  later?: (p: Promise<unknown>) => void,
): Promise<void> {
  const route = '/engagement?tab=voice&view=journey';
  await recordEvent(env, accountId, { kind: 'call.notice', personId: j?.person_id ?? '', refId: j?.id ?? '', summary: `${title}: ${body}` });
  await pushToWorkspace(env, accountId, { kind: 'message', title, body, route, tag: j?.id ?? 'calls' }).catch(() => undefined);
  if (!byEmail) return;
  const mailing = mailOwner(env, accountId, title, body, route);
  if (later) later(mailing); else await mailing;
}

async function mailOwner(env: Env, accountId: string, title: string, body: string, route: string): Promise<void> {
  try {
    /* Loaded here: routes/mailbox reads far more than a queue run needs to start. */
    const { loadMailbox } = await import('../routes/mailbox');
    const [mb, to] = [await loadMailbox(env, accountId), await ownerEmailOf(env, accountId)];
    if (!to || !canSend(mb)) return;
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    await deliver(mb, { fromName: mb.from.name || 'Calls', fromEmail: fromAddressOf(mb), to, subject: title, html: `<p>${esc(body)}</p><p><a href="${callOrigin(env)}${route.replace('&', '&amp;')}">Open the customer journey</a></p>` });
  } catch { /* the timeline has it */ }
}

/** A text to either side: over the phone network, or onto the page of a web phone. Whether they agreed to texts is the caller's to check. */
export async function textPerson(env: Env, j: JourneyRow, side: Side, words: string): Promise<{ ok: boolean; error: string }> {
  if (j.line === 'web') return (await textWebPhone(env, j.id, side, words)) ? { ok: true, error: '' } : { ok: false, error: 'the web phone is not switched on' };
  const creds = await loadSmsConfig(env, j.account_id).catch(() => null);
  if (!creds) return { ok: false, error: 'no text sender is set up' };
  return sendSms(env, creds, side === 'owner' ? j.owner_phone : j.phone, words, j.account_id);
}

/* ── Putting calls in the queue ────────────────────────────────────────── */

export async function enqueue(env: Env, o: { accountId: string; journey: JourneyRow; purpose: Purpose; to: string; dueMs: number; key: string; bookingId?: string; quoteId?: string }): Promise<string> {
  const id = rid('job');
  const now = nowIso();
  /* The unique key is what keeps one call per purpose and booking: a second
     request finds the first row. Only a cancelled or still waiting row takes
     the new time; one already placed is never placed again. */
  await env.DB.prepare(
    `INSERT INTO crm_call_jobs (id, account_id, journey_id, purpose, person_id, booking_id, quote_id, to_number, due_at, try_at, unique_key, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(account_id, unique_key) DO UPDATE SET due_at = excluded.due_at, try_at = excluded.try_at, to_number = excluded.to_number,
       status = 'waiting', attempts = 0, last_error = '', updated_at = excluded.updated_at WHERE crm_call_jobs.status IN ('waiting', 'cancelled')`,
  ).bind(id, o.accountId, o.journey.id, o.purpose, o.journey.person_id, o.bookingId ?? '', o.quoteId ?? '', o.to, iso(o.dueMs), iso(o.dueMs), o.key, now, now).run();
  const row = await env.DB.prepare('SELECT id FROM crm_call_jobs WHERE account_id = ? AND unique_key = ?').bind(o.accountId, o.key).first<{ id: string }>();
  return row?.id ?? id;
}

/** The alert and the connecting call for a booking. The start is in the key, so a moved booking gets new calls and the old time keeps its history. */
export async function scheduleBookingCalls(env: Env, j: JourneyRow, bookingId: string, startMs: number): Promise<void> {
  const s = await loadCallSettings(env, j.account_id);
  const owner = ownerOf(j, s);
  const t = bookingCallTimes(startMs, Date.now());
  const at = iso(startMs);
  if (owner.phone) await enqueue(env, { accountId: j.account_id, journey: j, purpose: 'owner_alert', to: owner.phone, dueMs: t.alert, key: `owner_alert:${bookingId}:${at}`, bookingId });
  await enqueue(env, { accountId: j.account_id, journey: j, purpose: 'customer_connect', to: j.phone, dueMs: t.connect, key: `customer_connect:${bookingId}:${at}`, bookingId });
}

export async function bookingCallsCancelled(env: Env, accountId: string, bookingId: string): Promise<void> {
  await env.DB.prepare("UPDATE crm_call_jobs SET status = 'cancelled', last_error = 'The booking was cancelled.', updated_at = ? WHERE account_id = ? AND booking_id = ? AND status = 'waiting'")
    .bind(nowIso(), accountId, bookingId).run();
}

/** Called wherever a booking is moved (routes/booking.ts, or the owner on the phone). A booking no journey made has no calls, and this does nothing. */
export async function bookingCallsMoved(env: Env, accountId: string, bookingId: string, startMs: number): Promise<void> {
  if (!Number.isFinite(startMs)) return;
  const j = await env.DB.prepare("SELECT * FROM crm_journeys WHERE account_id = ? AND booking_id = ? AND stopped_at = ''").bind(accountId, bookingId).first<JourneyRow>();
  if (!j) return;
  await env.DB.prepare("UPDATE crm_call_jobs SET status = 'cancelled', last_error = 'The booking was moved.', updated_at = ? WHERE account_id = ? AND booking_id = ? AND status = 'waiting' AND purpose IN ('owner_alert', 'customer_connect')")
    .bind(nowIso(), accountId, bookingId).run();
  await env.DB.prepare('UPDATE crm_journeys SET booking_at = ?, updated_at = ? WHERE id = ?').bind(iso(startMs), nowIso(), j.id).run();
  await scheduleBookingCalls(env, j, bookingId, startMs);
}

/* ── Placing one ───────────────────────────────────────────────────────── */

const again = (env: Env, job: JobRow, afterMs: number, why: string) =>
  env.DB.prepare("UPDATE crm_call_jobs SET status = 'waiting', try_at = ?, last_error = ?, updated_at = ? WHERE id = ? AND status = 'calling'")
    .bind(iso(Date.now() + afterMs), why.slice(0, 300), nowIso(), job.id).run();
const close = (env: Env, job: Pick<JobRow, 'id'>, status: 'done' | 'failed' | 'missed', why = '') =>
  env.DB.prepare("UPDATE crm_call_jobs SET status = ?, last_error = ?, updated_at = ? WHERE id = ? AND status IN ('waiting', 'calling')").bind(status, why.slice(0, 300), nowIso(), job.id).run();

/** The three-way call this customer's owner is waiting in now, if any. */
export const openMeeting = (env: Env, accountId: string, journeyId: string) =>
  env.DB.prepare("SELECT * FROM crm_meetings WHERE account_id = ? AND journey_id = ? AND ended_at = '' AND owner_joined_at != '' ORDER BY created_at DESC LIMIT 1").bind(accountId, journeyId).first<MeetingRow>();

/** Whether one of our calls with this number is going on. Bounded by age: a report that never came must not block a number for ever. */
async function onACall(env: Env, accountId: string, phone: string): Promise<boolean> {
  return !!(await env.DB.prepare("SELECT 1 AS n FROM crm_voice_sessions WHERE account_id = ? AND (to_number = ? OR from_number = ?) AND status != 'ended' AND created_at > ? LIMIT 1")
    .bind(accountId, phone, phone, iso(Date.now() - 80 * 60_000)).first());
}

async function gaveUp(env: Env, job: JobRow, j: JourneyRow | null, status: 'failed' | 'missed', why: string): Promise<void> {
  await close(env, job, status, why);
  const label = isPurpose(job.purpose) ? PURPOSES[job.purpose].label : job.purpose;
  /* The owner may be listening to hold music for this very call. */
  if (job.purpose === 'customer_connect' && j) {
    const m = await openMeeting(env, job.account_id, j.id);
    if (m && await bringOwnerBack(env, m, 'noanswer')) return;
  }
  await tellOwner(env, job.account_id, j, status === 'missed' ? 'A call was missed' : 'A call was not placed', `${label} (${j?.name || job.to_number}): ${why}`, true);
}

/** Claim a waiting job and place its call. Returns what became of it, for the log and for "Call now". */
export async function placeJob(env: Env, jobId: string): Promise<{ ok: boolean; says: string }> {
  const claimed = await env.DB.prepare("UPDATE crm_call_jobs SET status = 'calling', attempts = attempts + 1, updated_at = ? WHERE id = ? AND status = 'waiting'").bind(nowIso(), jobId).run();
  if ((claimed.meta?.changes ?? 0) !== 1) return { ok: false, says: 'That call is already being placed.' };
  const job = await env.DB.prepare('SELECT * FROM crm_call_jobs WHERE id = ?').bind(jobId).first<JobRow>();
  if (!job) return { ok: false, says: 'That call is gone.' };
  const j = await loadJourney(env, job.account_id, job.journey_id);
  try {
    if (!j || !isPurpose(job.purpose)) { await close(env, job, 'failed', 'Its customer is gone.'); return { ok: false, says: 'That customer is gone.' }; }
    if (lateness(Date.parse(job.due_at), Date.now()) === 'missed') {
      const why = job.last_error ? `it was due ${job.due_at.slice(11, 16)} UTC and could not be placed in time. ${job.last_error}` : `it was due ${job.due_at.slice(11, 16)} UTC and the queue did not reach it in time.`;
      await gaveUp(env, job, j, 'missed', why);
      return { ok: false, says: why };
    }
    const { pointless } = await import('./callLater');
    const moot = await pointless(env, job);
    if (moot) { await close(env, job, 'done', moot); return { ok: false, says: `Not called: ${moot}` }; }
    const s = await loadCallSettings(env, job.account_id);
    const owner = ownerOf(j, s);
    const purpose = job.purpose;
    const waitToTry = async (ms: number, why: string) => {
      await again(env, job, ms, why);
      await env.DB.prepare('UPDATE crm_call_jobs SET attempts = MAX(0, attempts - 1) WHERE id = ?').bind(job.id).run();
      return { ok: false, says: why };
    };
    let meeting: MeetingRow | null = null;
    if (purpose === 'customer_connect') {
      meeting = await openMeeting(env, job.account_id, j.id);
      if (!meeting) return await waitToTry(4_000, 'Waiting for you to say “go ahead”.');
    }
    if (await onACall(env, job.account_id, job.to_number)) return await waitToTry(4_000, 'That phone is on another call.');
    const web = j.line === 'web';
    const voice = await env.DB.prepare('SELECT * FROM crm_voice_agents WHERE id = ? AND account_id = ?')
      .bind(j.voice_agent_id || s.voiceAgentId, job.account_id).first<VoiceAgentRow & { provider: string }>();
    const ask = {
      accountId: job.account_id, voice: voice ?? null, to: job.to_number, origin: callOrigin(env),
      ...(web ? { web: { journeyId: j.id, side: PURPOSES[purpose].to, from: s.company || 'Your AI assistant' } } : {}),
      journey: { purpose, timezone: PURPOSES[purpose].to === 'owner' ? owner.timezone : j.timezone, stopped: !!j.stopped_at },
    };
    /* Joining two people, listening and coming back are Twilio's: a Vapi agent's
       calls cannot do them (docs/claude/platform.md), and saying so beats a call that dies halfway. */
    if (!web && voice && voice.provider !== 'twilio') {
      const why = 'This voice agent’s number is on Vapi. The customer journey needs its number on Twilio.';
      await gaveUp(env, job, j, 'failed', why);
      return { ok: false, says: why };
    }
    const c = await checkCall(env, ask);
    if (!c.ok) {
      if (c.later) return await waitToTry(60_000, c.says);
      await gaveUp(env, job, j, 'failed', c.says);
      return { ok: false, says: c.says };
    }
    const d = await dialCall(env, { ...ask, by: 'the call queue', left: c.left, purpose, journeyId: j.id, jobId: job.id, personId: j.person_id });
    if (!d.ok && job.attempts < 2 && purpose !== 'customer_intro' && purpose !== 'customer_again' && /Could not reach Twilio|HTTP (429|5\d\d)/.test(d.error)) {
      /* The wire, not a refusal. Once more, for calls somebody is waiting for; a
         first sales call is not risked twice, since a lost answer may still have rung. */
      await again(env, job, 4_000, d.error);
      return { ok: false, says: d.error };
    }
    /* A page that is closed or busy is a moment's trouble: it rings when it is back, until the call is too late to make. */
    if (!d.ok && web && /web phone is (not switched on|on another call)/.test(d.error)) return await waitToTry(4_000, `${d.error} It will ring as soon as it is ready.`);
    if (!d.ok) { await gaveUp(env, job, j, 'failed', d.error); return { ok: false, says: d.error }; }
    if (meeting) await env.DB.prepare('UPDATE crm_meetings SET customer_session_id = ?, updated_at = ? WHERE id = ?').bind(d.sessionId, nowIso(), meeting.id).run();
    return { ok: true, says: `Calling ${job.to_number}.` };
  } catch (e) {
    const why = `Something went wrong placing the call: ${String(e).slice(0, 160)}`;
    await gaveUp(env, job, j, 'failed', why);
    return { ok: false, says: why };
  }
}

/* ── The minute ────────────────────────────────────────────────────────── */

const POLL_MS = 4_000;

export async function runCallQueue(env: Env, budgetMs = 57_000): Promise<{ placed: number; looked: number }> {
  const end = Date.now() + budgetMs;
  let placed = 0, looked = 0;
  await sweep(env).catch(e => console.log(`[calls] sweep: ${String(e)}`));
  while (Date.now() < end) {
    looked++;
    const { results } = await env.DB.prepare("SELECT id, try_at FROM crm_call_jobs WHERE status = 'waiting' AND try_at <= ? ORDER BY try_at LIMIT 10")
      .bind(iso(end)).all<{ id: string; try_at: string }>();
    const due = (results ?? []).filter(r => Date.parse(r.try_at) <= Date.now());
    if (due.length) {
      /* Together: one slow dial must not make the next customer's call late. */
      const done = await Promise.all(due.map(r => placeJob(env, r.id).catch(e => { console.log(`[calls] ${r.id}: ${String(e)}`); return { ok: false }; })));
      placed += done.filter(d => d.ok).length;
      continue;
    }
    const next = results?.length ? Date.parse(results[0].try_at) - Date.now() : Infinity;
    await sleep(Math.max(5, Math.min(POLL_MS, next, end - Date.now())));
  }
  return { placed, looked };
}

/** What a missed report leaves behind: a claim that never dialled, and a long meeting that needs its warning. */
async function sweep(env: Env): Promise<void> {
  const stale = await env.DB.prepare("SELECT * FROM crm_call_jobs WHERE status = 'calling' AND session_id = '' AND updated_at < ? LIMIT 10").bind(iso(Date.now() - 3 * 60_000)).all<JobRow>();
  for (const job of stale.results ?? []) await gaveUp(env, job, await loadJourney(env, job.account_id, job.journey_id), 'failed', 'The call was interrupted before it was dialled.');
  /* A call whose end Twilio never reported. */
  const lost = await env.DB.prepare("SELECT id, account_id FROM crm_call_jobs WHERE status = 'calling' AND session_id != '' AND updated_at < ? LIMIT 10").bind(iso(Date.now() - 90 * 60_000)).all<{ id: string }>();
  for (const job of lost.results ?? []) await close(env, job, 'done', 'Its end was never reported.');
  const open = await env.DB.prepare("SELECT * FROM crm_meetings WHERE ended_at = '' AND customer_joined_at != '' AND warned_at = '' AND conference_sid != '' LIMIT 20").all<MeetingRow>();
  for (const m of open.results ?? []) {
    const left = Date.parse(m.owner_joined_at) + m.max_seconds * 1000 - Date.now();
    if (left > 150_000) continue;
    const first = await env.DB.prepare("UPDATE crm_meetings SET warned_at = ? WHERE id = ? AND warned_at = ''").bind(nowIso(), m.id).run();
    const creds = (first.meta?.changes ?? 0) === 1 ? await loadSmsConfig(env, m.account_id).catch(() => null) : null;
    if (creds) await announce(creds, m.conference_sid, `${callOrigin(env)}/api/call-meeting-webhook.php?m=${encodeURIComponent(m.id)}&w=warn`);
  }
}

/* ── The three-way call ────────────────────────────────────────────────── */

/** A token for one more stream on a call already going on: its own row, so it is single-use like the first. */
export async function mintStream(env: Env, o: { accountId: string; sessionId: string; meetingId: string; kind: 'notes' | 'readback' | 'noanswer' }): Promise<string> {
  const id = rid('strm');
  await env.DB.prepare('INSERT INTO crm_call_streams (id, account_id, session_id, meeting_id, kind, created_at) VALUES (?,?,?,?,?,?)')
    .bind(id, o.accountId, o.sessionId, o.meetingId, o.kind, nowIso()).run();
  return signStreamToken(await streamSecret(env), id, o.accountId, Date.now() + 2 * 60_000);
}

/** The owner said go ahead: a room, a listener on their leg, and the TwiML that puts them in it. */
export async function openRoom(env: Env, o: { journey: JourneyRow; bookingId: string; sessionId: string; callSid: string; minutesLeft: number; startMs: number }): Promise<{ twiml: string; meetingId: string }> {
  const { journey: j } = o;
  const meetingId = rid('meet');
  const now = nowIso();
  /* Nothing personal in the name: Twilio keeps it in its logs. */
  const room = `r-${[...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('')}`;
  const maxSeconds = Math.min(MEETING_MAX_MS / 1000, o.minutesLeft >= 0 ? Math.max(120, o.minutesLeft * 60) : MEETING_MAX_MS / 1000);
  await env.DB.batch([
    env.DB.prepare("UPDATE crm_meetings SET ended_at = ?, ended_by = 'replaced' WHERE account_id = ? AND journey_id = ? AND ended_at = ''").bind(now, j.account_id, j.id),
    env.DB.prepare(`INSERT INTO crm_meetings (id, account_id, journey_id, booking_id, room, max_seconds, owner_session_id, owner_sid, owner_joined_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(meetingId, j.account_id, j.id, o.bookingId, room, maxSeconds, o.sessionId, o.callSid, now, now, now),
  ]);
  const token = await mintStream(env, { accountId: j.account_id, sessionId: o.sessionId, meetingId, kind: 'notes' });
  const s = await loadCallSettings(env, j.account_id);
  const early = o.startMs - Date.now() > 45_000;
  return {
    meetingId,
    twiml: ownerRoomTwiml({
      origin: callOrigin(env), meetingId, room, token, maxSeconds,
      say: early
        ? `Thank you. Please stay on the line. I will call ${j.name || 'your customer'} ${sayWhen(o.startMs, ownerOf(j, s).timezone, Date.now())} and join you.`
        : `Thank you. Please stay on the line while I call ${j.name || 'your customer'}.`,
    }),
  };
}

/**
 * Take the owner back for the AI, once. Two things can notice that the
 * customer has gone — the owner's own <Dial action>, and the conference's
 * leave report as a fallback — and `back_at` lets only the first act.
 */
export async function claimBack(env: Env, m: MeetingRow, kind: 'readback' | 'noanswer'): Promise<string> {
  const now = nowIso();
  const won = await env.DB.prepare("UPDATE crm_meetings SET back_at = ?, ended_at = CASE WHEN ended_at = '' THEN ? ELSE ended_at END, ended_by = CASE WHEN ended_by = '' THEN ? ELSE ended_by END, updated_at = ? WHERE id = ? AND back_at = ''")
    .bind(now, now, kind === 'readback' ? 'customer' : 'nobody joined', now, m.id).run();
  if ((won.meta?.changes ?? 0) !== 1) return '';
  return backToAiTwiml(callOrigin(env), await mintStream(env, { accountId: m.account_id, sessionId: m.owner_session_id, meetingId: m.id, kind }));
}

/** The same, for when nobody is asking us for TwiML: redirect the owner's call. */
export async function bringOwnerBack(env: Env, m: MeetingRow, kind: 'readback' | 'noanswer'): Promise<boolean> {
  const live = await env.DB.prepare("SELECT 1 AS n FROM crm_voice_sessions WHERE id = ? AND account_id = ? AND status != 'ended'").bind(m.owner_session_id, m.account_id).first();
  if (!live) return false;
  const web = isWebCall(m.owner_sid);
  const creds = web ? null : await loadSmsConfig(env, m.account_id).catch(() => null);
  if (!web && !creds?.authToken) return false;
  const twiml = await claimBack(env, m, kind);
  if (!twiml) return false;
  if (web) return (await moveWebCall(env, m.owner_sid, twiml)).ok;
  return (await redirectCall(creds!, m.owner_sid, twiml)).ok;
}

/* ── When a journey's call ends ────────────────────────────────────────── */

/** Called once per call, when it is settled (routes/voiceCalls.ts settle). */
export async function afterCall(env: Env, accountId: string, sessionId: string): Promise<void> {
  const x = await env.DB.prepare('SELECT id, purpose, journey_id, job_id, outcome, stream_at, joined_at FROM crm_voice_sessions WHERE id = ? AND account_id = ?')
    .bind(sessionId, accountId).first<{ id: string; purpose: string; journey_id: string; job_id: string; outcome: string; stream_at: string; joined_at: string }>();
  if (!x?.purpose || !x.journey_id) return;
  const j = await loadJourney(env, accountId, x.journey_id);
  const job = x.job_id ? await env.DB.prepare('SELECT * FROM crm_call_jobs WHERE id = ? AND account_id = ?').bind(x.job_id, accountId).first<JobRow>() : null;
  if (!j) return;
  const reached = !!x.stream_at && x.outcome !== 'voicemail';
  const who = j.name || j.phone;
  const said = x.outcome === 'voicemail' ? 'Voicemail answered.' : x.outcome === 'busy' ? 'The line was busy.' : 'Nobody answered.';

  /* The owner's leg ended while they were in the room: they hung up. */
  const mine = await env.DB.prepare("SELECT * FROM crm_meetings WHERE account_id = ? AND owner_session_id = ? ORDER BY created_at DESC LIMIT 1").bind(accountId, sessionId).first<MeetingRow>();
  if (mine && !mine.back_at) {
    const now = nowIso();
    await env.DB.prepare("UPDATE crm_meetings SET ended_at = ?, ended_by = 'owner', updated_at = ? WHERE id = ? AND ended_at = ''").bind(now, now, mine.id).run();
    if (!mine.customer_joined_at && job && job.attempts < MAX_ATTEMPTS && lateness(Date.parse(j.booking_at), Date.now()) !== 'missed') {
      /* They were cut off before the customer came: ring them again. */
      await env.DB.prepare("UPDATE crm_call_jobs SET status = 'waiting', session_id = '', try_at = ?, last_error = 'You were cut off while waiting.', updated_at = ? WHERE id = ?").bind(iso(Date.now() + 5_000), now, job.id).run();
      return;
    }
  }

  if (x.purpose === 'owner_alert' && job?.status === 'calling' && !mine) {
    const decided = /moved|cancelled/.test(x.outcome);
    if (!decided && job.attempts < MAX_ATTEMPTS) {
      await env.DB.prepare("UPDATE crm_call_jobs SET status = 'waiting', session_id = '', try_at = ?, last_error = ?, updated_at = ? WHERE id = ?")
        .bind(iso(Date.now() + 15_000), reached ? 'The call ended before you said go ahead.' : said, nowIso(), job.id).run();
      return;
    }
    if (!decided) {
      await close(env, job, 'failed', reached ? 'You did not say go ahead.' : said);
      await tellOwner(env, accountId, j, 'Your customer is waiting', `I rang you ${job.attempts} times for your call with ${who} and could not connect you.`, true);
      return;
    }
  }
  if (x.purpose === 'customer_connect' && !x.joined_at) {
    const refused = /not now|do not call/.test(x.outcome);
    if (job) await close(env, job, 'failed', refused ? 'The customer could not talk.' : said);
    const m = await openMeeting(env, accountId, j.id);
    if (m && await bringOwnerBack(env, m, 'noanswer')) return;
    await tellOwner(env, accountId, j, 'Your customer was not connected', `${who}: ${refused ? 'they could not talk now.' : said}`, true);
    return;
  }
  if (job) await close(env, job, reached ? 'done' : 'failed', reached ? '' : said);
  if (x.purpose === 'customer_intro' || x.purpose === 'customer_again') {
    if (reached) await markStep(env, accountId, j.id, x.purpose === 'customer_intro' ? 'called' : 'again');
    if (x.purpose === 'customer_again' && x.outcome !== 'do not call') await (await import('./callLater')).monthlyCall(env, j);
    else await tellOwner(env, accountId, j, 'No answer', `${who}: ${said}`);
  } else if (!reached) {
    await tellOwner(env, accountId, j, PURPOSES[x.purpose as Purpose]?.label ?? 'A call', `${who}: ${said}`);
  }
}
