/**
 * Writing down every send, at the moment it is attempted.
 *
 * ── Why this is one function and not an inline insert ──
 *
 * There are four places mail or SMS leaves this app — the sequence tick, the
 * campaign batch, engagement notifications and the digest — and the value of
 * this table is entirely that they all write the same shape. Four inline
 * inserts would drift into four ideas of what `status` means within a month,
 * and the first question anybody asks of a delivery log is a comparison across
 * all of them.
 *
 * ── Why it never throws ──
 *
 * A log entry must never be the reason a message fails to send. If the write
 * fails the mail has already gone, and losing the record of a delivery is bad;
 * losing the delivery because the record failed would be worse.
 */
import { nowIso, type Env } from './db';

export interface LogEntry {
  channel?: 'email' | 'sms';
  source?: 'sequence' | 'campaign' | 'engagement' | 'automation' | 'manual';
  sourceId?: string;
  sourceName?: string;
  stepIndex?: number;
  contactId?: string;
  recipient: string;
  subject?: string;
  /** `suppressed` is the person's own opt-out, not a fault to chase. */
  status: 'sent' | 'failed' | 'suppressed';
  detail?: string;
  sentFrom?: string;
  /** The provider's id for the message (a Twilio SID), so its status callback can find this row (S-2). */
  providerRef?: string;
}

export async function logDelivery(env: Env, accountId: string, e: LogEntry): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO crm_delivery_log
       (id, account_id, channel, source, source_id, source_name, step_index,
        contact_id, recipient, subject, status, detail, sent_from, created_at, provider_ref)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(
      `dl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      accountId,
      e.channel ?? 'email',
      e.source ?? 'manual',
      String(e.sourceId ?? '').slice(0, 80),
      String(e.sourceName ?? '').slice(0, 200),
      Math.max(0, Math.round(e.stepIndex ?? 0)),
      String(e.contactId ?? '').slice(0, 80),
      String(e.recipient ?? '').slice(0, 200),
      String(e.subject ?? '').slice(0, 300),
      e.status,
      /* Truncated, not summarised. An SMTP refusal is the most useful string on
         this table and paraphrasing it would lose the code somebody needs. */
      String(e.detail ?? '').slice(0, 600),
      String(e.sentFrom ?? '').slice(0, 200),
      nowIso(),
      String(e.providerRef ?? '').slice(0, 80),
    ).run();
  } catch {
    /* See the note at the top: the message has already gone. */
  }
}

/**
 * Delete rows from the log, having first counted what each prospect was sent
 * (`crm_email_totals`), so "emails sent" on a workspace's Overview does not
 * fall when a send turns 30 days old. One batch: a count without its delete
 * would be added again tomorrow. `where` is ours, never a request's.
 */
export async function dropSends(env: Env, where: string, ...binds: unknown[]): Promise<number> {
  const [, gone] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO crm_email_totals (account_id, recipient, source_id, sent, first_at, last_at)
       SELECT account_id, lower(recipient), source_id, COUNT(*), MIN(created_at), MAX(created_at) FROM crm_delivery_log
        WHERE ${where} AND channel = 'email' AND status IN ('sent', 'delivered')
          AND EXISTS (SELECT 1 FROM crm_project_prospects p WHERE p.account_id = crm_delivery_log.account_id AND p.email = lower(crm_delivery_log.recipient))
        GROUP BY account_id, lower(recipient), source_id
       ON CONFLICT(account_id, recipient, source_id) DO UPDATE SET sent = sent + excluded.sent,
         first_at = MIN(first_at, excluded.first_at), last_at = MAX(last_at, excluded.last_at)`,
    ).bind(...binds),
    env.DB.prepare(`DELETE FROM crm_delivery_log WHERE ${where}`).bind(...binds),
  ]);
  return gone.meta?.changes ?? 0;
}

/**
 * Trim the log.
 *
 * Kept generous — ten thousand rows per workspace — because the question this
 * answers is usually asked weeks after the send, and a log that only covers
 * last Tuesday is a log that is never the one you need. Called from the cron.
 */
export async function pruneDeliveryLog(env: Env): Promise<void> {
  try {
    await dropSends(env, `id IN (
         SELECT id FROM crm_delivery_log
         WHERE account_id IN (SELECT DISTINCT account_id FROM crm_delivery_log)
         ORDER BY created_at DESC LIMIT -1 OFFSET 10000
       )`);
  } catch { /* housekeeping is never worth failing a tick over */ }
}
