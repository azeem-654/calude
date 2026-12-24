/**
 * When the journey's later calls are due: following up a quotation, the day
 * and the hour before the team arrives, "is the job finished?", and the
 * monthly check-in. The words and tools are lib/callScripts.ts and
 * lib/callAfter.ts; this only puts the calls in the queue, and takes back the
 * ones that no longer make sense.
 *
 * Every one of them passes the same gate as the first call: consent for its
 * purpose, not on the do-not-call list, 08:00 to 21:00 where the person is.
 */
import { nowIso, type Env } from './db';
import { addDays, isZone, utcToWall, wallToUtc } from './bookingTime';
import { enqueue, loadCallSettings, loadJourney, ownerOf, type JobRow, type JourneyRow } from './callQueue';
import { FOLLOW_UP_DAYS, MONTH_DAYS, arrivalTimes } from './callJourney';
import type { QuoteRow } from './serviceQuotes';

/** The quotation went out: ask about it after 1, 3 and 7 days, at the same time of day. Nothing is asked once they answer. */
export async function followUpQuote(env: Env, q: QuoteRow): Promise<void> {
  const j = await loadJourney(env, q.account_id, q.journey_id);
  if (!j || j.stopped_at) return;
  for (const d of FOLLOW_UP_DAYS) {
    await enqueue(env, { accountId: q.account_id, journey: j, purpose: 'quote_followup', to: j.phone, dueMs: Date.now() + d * 86_400_000, key: `quote_followup:${q.id}:${d}`, quoteId: q.id });
  }
}

const dropFollowUps = (env: Env, q: Pick<QuoteRow, 'account_id' | 'journey_id'>, why: string) =>
  env.DB.prepare("UPDATE crm_call_jobs SET status = 'cancelled', last_error = ?, updated_at = ? WHERE account_id = ? AND journey_id = ? AND purpose = 'quote_followup' AND status = 'waiting'")
    .bind(why, nowIso(), q.account_id, q.journey_id).run();

/** They accepted: stop asking. With nothing to pay in advance the job is agreed now; otherwise when the advance arrives. */
export async function quoteAccepted(env: Env, q: QuoteRow): Promise<void> {
  await dropFollowUps(env, q, 'They accepted the quotation.');
  if (q.advance_cents <= 0) await jobAgreed(env, q);
}

/** The job is on: the calls before the team arrives, and the question to the owner at the end of the first day. */
export async function jobAgreed(env: Env, q: QuoteRow): Promise<void> {
  await dropFollowUps(env, q, 'The job is agreed.');
  const j = await loadJourney(env, q.account_id, q.journey_id);
  if (!j || j.stopped_at || !q.start_date) return;
  const owner = ownerOf(j, await loadCallSettings(env, q.account_id));
  const site = isZone(j.timezone) ? j.timezone : owner.timezone;
  if (!isZone(site)) return;
  const t = arrivalTimes(q.start_date, site, isZone(owner.timezone) ? owner.timezone : site, Date.now());
  const put = (purpose: 'arrival_day' | 'arrival_hour' | 'owner_job_done', to: string, dueMs: number | null) =>
    (dueMs === null || !to ? null : enqueue(env, { accountId: q.account_id, journey: j, purpose, to, dueMs, key: `${purpose}:${q.id}`, quoteId: q.id }));
  await put('arrival_day', j.phone, t.day);
  await put('arrival_hour', j.phone, t.hour);
  await put('owner_job_done', owner.phone, t.done);
}

/** A month from now, at an hour that suits. Goes out only if they agreed to sales calls; the gate says so when it does not. */
export async function monthlyCall(env: Env, j: JourneyRow): Promise<void> {
  if (j.stopped_at) return;
  const tz = isZone(j.timezone) ? j.timezone : 'UTC';
  const day = addDays(utcToWall(Date.now(), tz).date, MONTH_DAYS);
  await enqueue(env, { accountId: j.account_id, journey: j, purpose: 'customer_again', to: j.phone, dueMs: wallToUtc(day, '11:00', tz) ?? Date.now() + MONTH_DAYS * 86_400_000, key: `customer_again:${j.id}:${day}` });
}

/** Why a call that is due has nothing left to ask, or ''. Looked at just before dialling. */
export async function pointless(env: Env, job: JobRow): Promise<string> {
  if (job.purpose !== 'quote_followup') return '';
  const q = await env.DB.prepare('SELECT status, valid_until FROM crm_service_quotes WHERE id = ? AND account_id = ?').bind(job.quote_id, job.account_id).first<{ status: string; valid_until: string }>();
  if (!q) return 'That quotation is gone.';
  if (q.status === 'accepted') return 'They accepted the quotation.';
  if (q.status !== 'sent') return 'A newer quotation replaced this one.';
  return q.valid_until && q.valid_until < nowIso().slice(0, 10) ? 'The quotation has expired.' : '';
}
