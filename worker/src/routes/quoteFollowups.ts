/**
 * Quote follow-ups and the client's deal (docs/CONSTRUCTION-PLAN.md,
 * Release 4; the spec: "WhatsApp and email reminders on days 1, 3, 7, 14 and
 * 30 after a quote is sent, stopping when the client accepts, replies or
 * sends STOP, and moving the deal's pipeline stage on acceptance").
 *
 * `runQuoteFollowups` runs in the five-minute cron (index.ts, beside the site
 * work). Each reminder is claimed on the row before it is sent, so two
 * overlapping runs send it once; a run missed for days sends only the latest
 * one due. Before each, the reasons to stop are checked afresh — a reminder
 * to somebody who answered yesterday is the thing this must never do.
 *
 * "They replied" is what this deployment can actually see: a WhatsApp message
 * from their number, a question or call request on the quote's page, an email
 * from their address to a hosted mailbox or one the reply engine read. A reply
 * to an outside mailbox nobody lets us read is invisible, so the quote has a
 * "Stop reminders" button, and says which of these it watches.
 */
import { dataGet, dataUpdate, nowIso, type Env } from '../lib/db';
import { canSend, deliver, fromAddressOf } from '../lib/deliver';
import { loadMailbox } from './mailbox';
import { isSuppressed, unsubscribeUrl, withUnsubscribe } from '../lib/suppression';
import { isExpired, type ConstructionSettings, type QuoteTerms } from '../lib/construction';
import { SNAPSHOT_PIPELINE, SNAPSHOT_SENT, SNAPSHOT_WON, dueStep, moveClientDeal } from '../lib/quoteFollowup';
import { samePhone } from '../lib/leadHook';
import { loadWaConfig, waDigits } from '../lib/whatsapp';
import { sendWhatsApp, waWindowOpen } from './whatsapp';
import { loadSettings, type QuoteRow } from './quotes';

const rid = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
const money = (n: number) => `Rs ${Math.round(n).toLocaleString('en-US')}`;

async function event(env: Env, accountId: string, quoteId: string, kind: string, detail: string, by: string): Promise<void> {
  await env.DB.prepare('INSERT INTO crm_quote_events (id, account_id, quote_id, kind, detail, by_who, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(rid('qe'), accountId, quoteId, kind, detail.slice(0, 1000), by.slice(0, 200), nowIso()).run();
}

/** End a quote's reminders, once, with the reason shown on it. */
export async function stopFollowups(env: Env, accountId: string, quoteId: string, reason: string, by: string): Promise<boolean> {
  const r = await env.DB.prepare("UPDATE crm_quotes SET followup_stop = ? WHERE id = ? AND account_id = ? AND followup_stop = ''")
    .bind(reason.slice(0, 300), quoteId, accountId).run();
  if (!r.meta?.changes) return false;
  await event(env, accountId, quoteId, 'followup_stop', `Reminders stopped: ${reason}`, by);
  return true;
}

/**
 * Why the reminders should stop now, or '' to carry on. Checked before every
 * reminder, newest evidence first; each check looks only after `sent_at`, so
 * a conversation before the quote does not count as an answer to it.
 */
export async function reasonToStop(env: Env, r: QuoteRow): Promise<string> {
  const phone = waDigits(r.client_phone);
  if (phone.length >= 8) {
    const c = await env.DB.prepare('SELECT status FROM crm_whatsapp_consent WHERE account_id = ? AND phone = ?').bind(r.account_id, phone).first<{ status: string }>();
    if (c?.status === 'out') return 'they asked not to be messaged (STOP on WhatsApp)';
    const wrote = await env.DB.prepare("SELECT 1 AS n FROM crm_whatsapp_messages WHERE account_id = ? AND phone = ? AND direction = 'in' AND at > ? LIMIT 1")
      .bind(r.account_id, phone, r.sent_at).first();
    if (wrote) return 'they replied on WhatsApp';
  }
  const asked = await env.DB.prepare("SELECT kind FROM crm_quote_events WHERE account_id = ? AND quote_id = ? AND kind IN ('question', 'call') AND at > ? LIMIT 1")
    .bind(r.account_id, r.id, r.sent_at).first<{ kind: string }>();
  if (asked) return asked.kind === 'call' ? 'they asked for a call on the quote’s page' : 'they asked a question on the quote’s page';
  const email = r.client_email.trim().toLowerCase();
  if (email) {
    if (await isSuppressed(env, r.account_id, email)) return 'their email address unsubscribed or bounced';
    const hosted = await env.DB.prepare('SELECT 1 AS n FROM crm_hosted_messages WHERE account_id = ? AND lower(from_addr) = ? AND received_at > ? LIMIT 1')
      .bind(r.account_id, email, r.sent_at).first().catch(() => null);
    const read = hosted ? null : await env.DB.prepare('SELECT 1 AS n FROM crm_reply_drafts WHERE account_id = ? AND lower(to_email) = ? AND created_at > ? LIMIT 1')
      .bind(r.account_id, email, r.sent_at).first().catch(() => null);
    if (hosted || read) return 'they replied by email';
  }
  if (phone.length < 8 && !email) return 'there is no email address or WhatsApp number to remind';
  return '';
}

/* ── The client's deal ── */

/**
 * Move the client's deal for this quote: to "Quote sent" when it goes out, to
 * "Won" when accepted. Returns a line for the quote's history — including why
 * nothing moved, because a board that silently disagrees with the quote is
 * how a won job gets chased as a lead.
 */
export async function moveDealForQuote(env: Env, r: QuoteRow, s: ConstructionSettings, kind: 'sent' | 'won'): Promise<string> {
  const fu = s.followUp;
  const pipelineId = fu.pipelineId || SNAPSHOT_PIPELINE;
  const stageId = kind === 'sent' ? fu.sentStageId || (pipelineId === SNAPSHOT_PIPELINE ? SNAPSHOT_SENT : '') : fu.wonStageId || (pipelineId === SNAPSHOT_PIPELINE ? SNAPSHOT_WON : '');
  if (!stageId) return `Deal not moved: no ${kind === 'sent' ? '“quote sent”' : '“won”'} stage is chosen in Construction settings → Follow-ups.`;

  /* The client's contacts: the estimate's own, and any with their phone or email. */
  const est = await env.DB.prepare('SELECT e.contact_id FROM crm_estimates e JOIN crm_design_jobs j ON j.estimate_id = e.id AND j.account_id = e.account_id WHERE j.id = ? AND j.account_id = ?')
    .bind(r.job_id, r.account_id).first<{ contact_id: string }>();
  const ids = new Set<string>(est?.contact_id ? [est.contact_id] : []);
  let contacts: Record<string, unknown>[] = [];
  try { contacts = JSON.parse((await dataGet(env.DB, r.account_id, 'crm_contacts')) || '[]') as Record<string, unknown>[]; } catch { contacts = []; }
  const email = r.client_email.trim().toLowerCase();
  for (const c of Array.isArray(contacts) ? contacts : []) {
    if ((email && String(c.email ?? '').toLowerCase() === email) || (r.client_phone && samePhone(String(c.phone ?? ''), r.client_phone))) ids.add(String(c.id));
  }

  let out = '';
  const note = kind === 'sent' ? `Quote ${r.number} sent (${money(r.total)})` : `Quote ${r.number} accepted (${money(r.total)})`;
  await dataUpdate(env.DB, r.account_id, 'crm_pipelines', cur => {
    const m = moveClientDeal(cur, pipelineId, stageId, { contactIds: [...ids], phone: r.client_phone, email }, nowIso(), note, kind === 'won' ? { value: r.total } : undefined);
    if (m.ok) { out = `Deal moved from ${m.from} to ${m.to}${kind === 'won' ? ' and marked won' : ''}.`; return m.next; }
    out = pipelineId === SNAPSHOT_PIPELINE && m.why.startsWith('that pipeline')
      ? 'Deal not moved: the Steel construction pipeline is not installed, and no other pipeline is chosen in Construction settings → Follow-ups.'
      : `Deal not moved: ${m.why}.`;
    return null;
  });
  return out || 'Deal not moved: the pipelines could not be saved.';
}

/* ── The cron ── */

/** Days left of the plan, for the quote screen: when the next reminder goes, or why none will. */
export function nextFollowup(r: Pick<QuoteRow, 'status' | 'sent_at' | 'followups' | 'followup_stop'>, s: ConstructionSettings): string {
  if (r.status !== 'sent' || !r.sent_at) return '';
  if (r.followup_stop) return '';
  if (!s.followUp.on) return 'off';
  const d = s.followUp.days[r.followups];
  return d === undefined ? '' : new Date(Date.parse(r.sent_at) + d * 86_400_000).toISOString();
}

export async function runQuoteFollowups(env: Env): Promise<{ sent: number; stopped: number; notes: string[] }> {
  const out = { sent: 0, stopped: 0, notes: [] as string[] };
  const origin = (env.APP_ORIGIN || '').replace(/\/$/, '');
  if (!origin) { out.notes.push('APP_ORIGIN is not set, so no quote links can be sent'); return out; }
  try {
    /* 91 days covers the longest schedule the settings allow (90). */
    const since = new Date(Date.now() - 91 * 86_400_000).toISOString();
    const { results } = await env.DB.prepare("SELECT * FROM crm_quotes WHERE status = 'sent' AND followup_stop = '' AND sent_at != '' AND sent_at > ? ORDER BY sent_at LIMIT 300")
      .bind(since).all<QuoteRow>();
    const settings = new Map<string, ConstructionSettings>();
    const now = Date.now();
    let budget = 25;
    for (const r of results ?? []) {
      if (budget <= 0) break;
      let s = settings.get(r.account_id);
      if (!s) { s = await loadSettings(env, r.account_id); settings.set(r.account_id, s); }
      if (!s.followUp.on) continue;
      const step = dueStep(r.sent_at, s.followUp.days, r.followups, now);
      if (!step) continue;
      budget--;

      const why = await reasonToStop(env, r);
      if (why) { if (await stopFollowups(env, r.account_id, r.id, why, 'follow-ups')) out.stopped++; continue; }

      /* Claim the step first: the WHERE makes a second, overlapping run a no-op. */
      const claim = await env.DB.prepare("UPDATE crm_quotes SET followups = ?, last_followup_at = ? WHERE id = ? AND account_id = ? AND followups = ? AND status = 'sent' AND followup_stop = ''")
        .bind(step, nowIso(), r.id, r.account_id, r.followups).run();
      if (!claim.meta?.changes) continue;

      const told = await remind(env, r, s, origin);
      const total = s.followUp.days.length;
      await event(env, r.account_id, r.id, 'followup', `Reminder ${step} of ${total} (day ${s.followUp.days[step - 1]}). Email: ${told.email}. WhatsApp: ${told.whatsapp}.`, 'follow-ups');
      out.sent++;
      if (step >= total) await stopFollowups(env, r.account_id, r.id, `all ${total} reminders were sent`, 'follow-ups');
    }
  } catch (e) {
    out.notes.push(String(e).slice(0, 300));
  }
  return out;
}

async function remind(env: Env, r: QuoteRow, s: ConstructionSettings, origin: string): Promise<{ email: string; whatsapp: string }> {
  const out = { email: 'no email address', whatsapp: 'no WhatsApp number' };
  const link = `${origin}/q/${r.link_token}`;
  const company = s.company.name || 'us';
  const first = r.client_name.split(/\s+/)[0] || r.client_name;
  const title = (JSON.parse(r.terms) as QuoteTerms).title || 'your building';
  /* After its validity the quote cannot be accepted (quote-view refuses), so
     the reminder offers a fresh price instead of a button that will fail. */
  const expired = isExpired(r.valid_until, nowIso());
  const line = expired
    ? `Your quotation ${r.number} for ${title} expired on ${r.valid_until}. If you are still planning it, reply and we will send an updated price.`
    : `A reminder about quotation ${r.number} for ${title}: ${money(r.total)} including taxes, valid until ${r.valid_until}. You can view it, ask a question or accept it online.`;
  try {
    if (r.client_email) {
      const mb = await loadMailbox(env, r.account_id);
      const from = canSend(mb) ? fromAddressOf(mb) : '';
      if (!canSend(mb) || !from) out.email = 'not sent: no mailbox that can send is connected';
      else {
        const unsub = await unsubscribeUrl(env, r.account_id, r.client_email);
        const html = withUnsubscribe(`<p>Dear ${esc(r.client_name)},</p><p>${esc(line)}</p>`
          + `<p><a href="${esc(link)}" style="display:inline-block;padding:11px 22px;background:#17191c;color:#fff;border-radius:8px;text-decoration:none;font-weight:700">${expired ? 'See the quotation' : 'View and accept online'}</a></p><p>${esc(company)}</p>`, unsub);
        const sent = await deliver(mb, {
          fromName: mb.from.name || company, fromEmail: from, to: r.client_email, subject: expired ? `Quotation ${r.number}: an updated price?` : `Reminder: quotation ${r.number} from ${company}`,
          html, replyTo: mb.from.replyTo || s.company.email || undefined, ...(unsub ? { unsubscribeUrl: unsub } : {}),
        });
        out.email = sent.ok ? 'sent' : `not sent: ${sent.error}`;
      }
    }
    const phone = waDigits(r.client_phone);
    if (phone.length >= 8) {
      if (await waWindowOpen(env, r.account_id, phone)) {
        const w = await sendWhatsApp(env, r.account_id, phone, { text: `Assalam-o-Alaikum ${first}, ${line.charAt(0).toLowerCase()}${line.slice(1)} ${link}\nReply STOP to stop these messages.` }, 'follow-ups');
        out.whatsapp = w.ok ? 'sent' : `not sent: ${w.error}`;
      } else if (s.followUp.waTemplate && s.followUp.waLanguage) {
        const w = await sendWhatsApp(env, r.account_id, phone, { template: s.followUp.waTemplate, language: s.followUp.waLanguage, params: [first, link] }, 'follow-ups');
        out.whatsapp = w.ok ? 'sent by template' : `not sent: ${w.error}`;
      } else {
        /* Name the first thing missing: "not connected" before "no template". */
        out.whatsapp = (await loadWaConfig(env, r.account_id))
          ? 'not sent: more than 24 hours since they last wrote and no reminder template is chosen in Construction settings → Follow-ups'
          : 'not sent: WhatsApp is not connected for this workspace';
      }
    }
  } catch (e) {
    out.whatsapp = `not sent: ${String(e).slice(0, 200)}`;
  }
  return out;
}
