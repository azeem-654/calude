/**
 * Sending a campaign of the client finder (`/api/client-sending.php`,
 * lib/clientSending.ts). Every action names its account and is checked against
 * it; an email's id is looked up together with its campaign and the account.
 *
 *   set       how it sends: signature, postal address, a day's limit, follow-ups
 *   start     the customer's yes to sending, with the same boxes
 *   pause     nothing more goes out, and nothing is lost
 *   mails     a page of a campaign's emails, by where they stand
 *   ok        these may go (the ones that were on the screen)
 *   edit      change one before it goes
 *   skip      not this one
 *   write     write the next ones while the page is open
 *   sent      what went out for a business workspace
 *   replies   what came back to it
 */
import { body, fail, json } from '../lib/http';
import { nowIso, userFromToken, workspaceAccess, type Env } from '../lib/db';
import { addLine, countOne, line, loadCampaign, sellerOf } from '../lib/clientCampaign';
import { campaignView, cleanBrief, type CampaignRow } from '../lib/clientCampaignPlan';
import { mailCounts, writeSome, type Mail } from '../lib/clientSending';
import { parse } from '../lib/clientSetupPlan';
import { boxes, roadOf } from '../lib/sendNetwork';
import { NO_MAILS, cleanSending, notReady, type MailView } from '../lib/sendNetworkPlan';

interface Req {
  token?: string; accountId?: string; action?: string; id?: string; projectId?: string; mail?: string; ids?: unknown; all?: boolean; before?: string; expect?: number;
  show?: string; offset?: number; sending?: Record<string, unknown>; subject?: string; body?: string;
}
const s = (v: unknown, n: number) => String(v ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, n);
const PAGE = 25;
/** What each list on the page holds. */
const SHOW: Record<string, string> = { read: "status = 'read'", ready: "status = 'ready'", later: "status = 'later'", sent: "status IN ('sent', 'unsure')", not: "status IN ('failed', 'stopped')" };
const COLS = 'm.id, m.campaign_id, m.prospect_id, m.step, m.to_email, m.to_name, m.subject, m.body, m.known, m.style, m.edited, m.status, m.due_at, m.zone, m.sent_at, m.bounced, m.error, m.created_at';
/** As the customer sees it. Which mailbox carried it is the operator's business, and nothing they could act on. */
const mailView = (m: Mail & { created_at: string; campaign?: string | null }): MailView => ({
  id: m.id, campaignId: m.campaign_id, campaign: m.campaign ?? '', step: m.step, to: m.to_name, email: m.to_email, subject: m.subject, body: m.body, known: parse<{ fact?: string }>(m.known || '{}', {}).fact ?? '',
  edited: !!m.edited, status: m.status, dueAt: m.due_at, zone: m.zone, sentAt: m.sent_at, bounced: !!m.bounced, error: m.error, createdAt: m.created_at,
});

export async function handleClientSending(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const d = await body<Req>(req);
  const user = await userFromToken(env.DB, d.token);
  if (!user) return fail('Sign in again — this action needs a current session.', 401, { code: 'unauthorised' });
  const accountId = s(d.accountId, 80);
  if (!accountId) return fail('A valid workspace is required.');
  const access = await workspaceAccess(env.DB, user, accountId);
  if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403, { code: access.code });
  const act = s(d.action, 20), now = nowIso();
  const offset = Math.max(0, Math.min(20_000, Math.round(Number(d.offset) || 0)));

  /* ── A business workspace: what went out, and what came back ── */
  if (act === 'sent' || act === 'replies') {
    const projectId = s(d.projectId, 80);
    if (!projectId || !await sellerOf(env, accountId, projectId)) return fail('That business workspace is not one of yours.', 403);
    if (act === 'replies') {
      const at = [accountId, projectId] as const;
      const [rows, sum] = await Promise.all([
        env.DB.prepare(`SELECT r.id, r.kind, r.from_email AS email, r.from_name AS fromName, r.subject, r.body, r.at, r.campaign_id AS campaignId, c.name AS campaign, p.name AS business, m.subject AS toSubject, m.body AS toBody
          FROM crm_client_replies r LEFT JOIN crm_client_campaigns c ON c.id = r.campaign_id AND c.account_id = r.account_id LEFT JOIN crm_project_prospects p ON p.id = r.prospect_id AND p.account_id = r.account_id
          LEFT JOIN crm_client_mails m ON m.id = r.mail_id AND m.account_id = r.account_id WHERE r.account_id = ? AND r.project_id = ? ORDER BY r.at DESC LIMIT ${PAGE} OFFSET ?`).bind(...at, offset).all<Record<string, string | null>>(),
        env.DB.prepare('SELECT COUNT(*) AS n FROM crm_client_replies WHERE account_id = ? AND project_id = ?').bind(...at).first<{ n: number }>(),
      ]);
      return json({ success: true, total: sum?.n ?? 0, replies: rows.results ?? [] });
    }
    const where = `m.account_id = ? AND m.project_id = ? AND ${d.show === 'not' ? "(m.status = 'failed' OR m.bounced = 1)" : "m.status IN ('sent', 'unsure')"}`;
    const [rows, sum] = await Promise.all([
      env.DB.prepare(`SELECT ${COLS}, c.name AS campaign, (SELECT COUNT(*) FROM crm_client_replies r WHERE r.prospect_id = m.prospect_id AND r.kind <> 'auto') AS answered
        FROM crm_client_mails m LEFT JOIN crm_client_campaigns c ON c.id = m.campaign_id AND c.account_id = m.account_id WHERE ${where} ORDER BY m.sent_at DESC, m.updated_at DESC LIMIT ${PAGE} OFFSET ?`).bind(accountId, projectId, offset).all<Mail & { created_at: string; campaign: string; answered: number }>(),
      env.DB.prepare(`SELECT COUNT(*) AS n FROM crm_client_mails m WHERE ${where}`).bind(accountId, projectId).first<{ n: number }>(),
    ]);
    return json({ success: true, total: sum?.n ?? 0, mails: (rows.results ?? []).map(m => ({ ...mailView(m), answered: m.answered > 0 })) });
  }

  /* ── One campaign of this account ── */
  const id = s(d.id, 80);
  const row = id ? await loadCampaign(env, id, accountId) : null;
  if (!row) return fail('That campaign is not in this account. It may have been deleted.', 404, { code: 'gone' });
  const one = async (extra: Record<string, unknown> = {}) => {
    const r = await loadCampaign(env, id, accountId);
    if (!r) return fail('That campaign was removed.', 404, { code: 'gone' });
    return json({ success: true, ...await campaignNow(env, r), ...extra });
  };

  if (act === 'set' || act === 'start') {
    const old = cleanSending(parse(row.sending, {}));
    const next = cleanSending({ ...old, ...(d.sending && typeof d.sending === 'object' ? d.sending : {}) });
    const on = act === 'start' || !!row.send_on;
    if (on) {
      const miss = notReady(next, cleanBrief(parse(row.brief, {})).offer);
      if (miss) return fail(miss.text, 200, { field: miss.field });
    }
    if (act === 'start') {
      if (row.status === 'stopped') return fail('This campaign is stopped. Start it again first.');
      if (!(await countOne(env, accountId, id)).approved) return fail('Nobody is approved yet. Approve people first, under People.', 200, { code: 'nobody' });
    }
    const batch = [env.DB.prepare("UPDATE crm_client_campaigns SET sending = ?, send_on = ?, send_why = '', send_lease = '', updated_at = ? WHERE id = ? AND account_id = ?").bind(JSON.stringify(next), on ? 1 : 0, now, id, accountId)];
    /* "Let me read them" and "send without me" also decide about the ones already written. */
    if (next.read !== old.read) batch.push(env.DB.prepare(`UPDATE crm_client_mails SET status = ?, updated_at = ? WHERE account_id = ? AND campaign_id = ? AND status = ?`).bind(next.read ? 'read' : 'ready', now, accountId, id, next.read ? 'ready' : 'read'));
    /* Fewer follow-ups than before: the ones not written yet and no longer wanted go. */
    if (next.follow.length < old.follow.length) batch.push(env.DB.prepare("DELETE FROM crm_client_mails WHERE account_id = ? AND campaign_id = ? AND step > ? AND status IN ('later', 'read', 'ready')").bind(accountId, id, next.follow.length));
    if (act === 'start' && !row.send_on) batch.push(addLine(env, row, line('you', 'Started sending.')));
    await env.DB.batch(batch);
    return one();
  }
  if (act === 'pause') {
    await env.DB.batch([env.DB.prepare("UPDATE crm_client_campaigns SET send_on = 0, send_why = '', updated_at = ? WHERE id = ? AND account_id = ?").bind(now, id, accountId), ...(row.send_on ? [addLine(env, row, line('you', 'Paused sending.'))] : [])]);
    return one();
  }
  if (act === 'write') {
    /* Kept going when the page is closed in the middle of it. */
    const work = writeSome(env, id, accountId);
    ctx.waitUntil(work.catch(() => undefined));
    return one({ wrote: await work });
  }

  const mine = 'account_id = ? AND campaign_id = ?';
  if (act === 'mails') {
    const show = String(d.show) in SHOW ? String(d.show) : 'read', where = `m.${mine.replace('AND ', 'AND m.')} AND m.${SHOW[show]}`;
    const [rows, sum] = await Promise.all([
      env.DB.prepare(`SELECT ${COLS} FROM crm_client_mails m WHERE ${where} ORDER BY ${show === 'sent' ? 'm.sent_at DESC' : show === 'not' ? 'm.updated_at DESC' : 'm.step DESC, m.created_at, m.id'} LIMIT ${PAGE} OFFSET ?`).bind(accountId, id, offset).all<Mail & { created_at: string }>(),
      env.DB.prepare(`SELECT COUNT(*) AS n, MAX(m.updated_at) AS last FROM crm_client_mails m WHERE ${where}`).bind(accountId, id).first<{ n: number; last: string | null }>(),
    ]);
    return json({ success: true, show, offset, total: sum?.n ?? 0, last: sum?.last ?? '', mails: (rows.results ?? []).map(mailView) });
  }
  if (act === 'ok' || act === 'skip') {
    const ids = (Array.isArray(d.ids) ? d.ids : []).map(x => s(x, 80)).slice(0, 80);
    const from = act === 'ok' ? "status = 'read'" : "status IN ('read', 'ready', 'later')";
    const to = act === 'ok' ? 'ready' : 'stopped', why = act === 'ok' ? '' : 'You chose not to send it';
    if (act === 'ok' && d.all) {
      /* One written since, or changed in another window, has not been read. */
      const where = `${mine} AND ${from}`, n = (await env.DB.prepare(`SELECT COUNT(*) AS n, SUM(updated_at > ?) AS late FROM crm_client_mails WHERE ${where}`).bind(s(d.before, 40), accountId, id).first<{ n: number; late: number | null }>());
      if (n?.late || n?.n !== Number(d.expect)) return fail('There are new ones since you opened this. Look again, then send them.', 200, { code: 'changed' });
      const r = await env.DB.prepare(`UPDATE crm_client_mails SET status = ?, updated_at = ? WHERE ${where} AND updated_at <= ?`).bind(to, now, accountId, id, s(d.before, 40)).run();
      return one({ changed: r.meta.changes });
    }
    if (!ids.length) return fail('Choose an email first.');
    const r = await env.DB.prepare(`UPDATE crm_client_mails SET status = ?, error = ?, updated_at = ? WHERE ${mine} AND ${from} AND id IN (${ids.map(() => '?').join(',')})`).bind(to, why, now, accountId, id, ...ids).run();
    return one({ changed: r.meta.changes });
  }
  if (act === 'edit') {
    const subject = s(d.subject, 120), text = String(d.body ?? '').replace(/\r/g, '').replace(/[^\P{Cc}\n]+/gu, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 3_000);
    if (subject.length < 2) return fail('Type a subject.', 200, { field: 'mail.subject' });
    if (text.length < 20) return fail('That is too short to send.', 200, { field: 'mail.body' });
    const gap = /\[[^\]]{2,40}\]|\{\{/.exec(text);
    if (gap) return fail(`"${gap[0]}" looks like a gap to fill in. Fill it in or take it out.`, 200, { field: 'mail.body' });
    const r = await env.DB.prepare(`UPDATE crm_client_mails SET subject = CASE WHEN step = 0 THEN ? ELSE subject END, body = ?, edited = 1, updated_at = ? WHERE ${mine} AND id = ? AND status IN ('read', 'ready')`).bind(subject, text, now, accountId, id, s(d.mail, 80)).run();
    return r.meta.changes ? one() : fail('That email has gone already, or was taken out.', 200, { code: 'changed' });
  }
  return fail('Unknown action.');
}

/** A campaign with its people, its emails and whether any can go: what every answer about one carries. */
export async function campaignNow(env: Env, r: CampaignRow) {
  const [people, mails, all] = await Promise.all([countOne(env, r.account_id, r.id), mailCounts(env, r.account_id, { campaign: r.id }), boxes(env)]);
  return { campaign: campaignView(r, people, mails.get(r.id) ?? NO_MAILS), road: roadOf(all) };
}
