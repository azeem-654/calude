/**
 * Quotations (docs/CONSTRUCTION-PLAN.md, Release 4).
 *
 *   /api/quotes.php      — signed-in. JSON actions: list, get, save, send,
 *                          approve, mark_sent, mark_declined; and
 *                          GET ?action=pdf&accountId=&id= (Bearer) for the PDF.
 *   /api/quote-view.php  — the client's link, no session: the token is the
 *                          permission. GET ?t= (the quote), &pdf=1, &drawing=1;
 *                          POST { t, action: accept | question | call }.
 *
 * ── The rules this file keeps ──
 *
 * - No quote without an approved design (the job's `approved` BOQ, priced
 *   from the estimate's stored rates with the engineer's final weight).
 * - Every figure is lib/construction.ts priceQuote run here; the browser's
 *   preview is a courtesy. `internal` (cost, margin, discount) is never in
 *   anything the public route returns or the PDF prints.
 * - Sending runs the owner's limits first. Outside them the quote is held
 *   and the reviewer is told; only the reviewer or the workspace owner
 *   releases it. With no limits set, every quote is held.
 * - Versions are rows. The client's link shows the newest version that was
 *   sent; sending a new one supersedes the older ones, so an old price can
 *   no longer be accepted.
 * - Acceptance is refused after the validity date, on anything but the
 *   newest sent version, and twice. It records name, time, IP and browser.
 */
import { bearer, body, fail, json } from '../lib/http';
import { nowIso, userFromToken, workspaceAccess, type Env, type SessionUser } from '../lib/db';
import { canSend, deliver, fromAddressOf } from '../lib/deliver';
import { loadMailbox } from './mailbox';
import { ownerEmailOf } from '../lib/allowanceStore';
import { rateLimit } from '../lib/rateLimit';
import { presetById, type Estimate, type PresetId } from '../lib/estimating';
import {
  cleanMilestones, cleanSettings, holdReasons, isExpired, priceQuote, validUntil,
  type ClientFigures, type ConstructionSettings, type InternalFigures, type QuoteTerms, type QuoteView,
} from '../lib/construction';
import { quotePdf } from '../lib/quotePdf';
import { sendWhatsApp, waWindowOpen } from './whatsapp';
import { waDigits } from '../lib/whatsapp';
import { createProjectFromQuote } from './siteProjects';
import { moveDealForQuote, nextFollowup, stopFollowups } from './quoteFollowups';

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, n);
const rid = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
const money = (n: number) => `Rs ${Math.round(n).toLocaleString('en-US')}`;
const emailOk = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
type Rec = Record<string, unknown>;

export async function loadSettings(env: Env, accountId: string): Promise<ConstructionSettings> {
  const row = await env.DB.prepare('SELECT data FROM crm_construction_settings WHERE account_id = ?').bind(accountId).first<{ data: string }>();
  let parsed: unknown = null;
  try { parsed = row ? JSON.parse(row.data) : null; } catch { /* a damaged row reads as empty */ }
  return cleanSettings(parsed);
}

export interface JobRow {
  id: string; account_id: string; estimate_id: string; title: string; client_name: string; client_phone: string; client_email: string;
  status: string; due_at: string; brief: string; prelim_steel_kg: number | null; final_steel_kg: number | null; drawing_version: number;
  approved: string; engineer_name: string; engineer_pec: string; decided_by: string; decided_at: string; note: string;
  created_by: string; created_at: string; updated_at: string;
}
export interface QuoteRow {
  id: string; account_id: string; job_id: string; number: string; version: number; link_token: string; status: string;
  client_name: string; client_phone: string; client_email: string; city: string; margin_pct: number; discount_pct: number; total: number;
  internal: string; client: string; terms: string; held_reasons: string; approved_by: string; sent_at: string; sent_via: string;
  valid_until: string; accepted_at: string; accepted_name: string; accepted_ip: string; accepted_ua: string;
  created_by: string; created_at: string; updated_at: string;
  /** Reminders sent so far, why they ended ('' = running or not started), and the last one (migration 0119). */
  followups: number; followup_stop: string; last_followup_at: string;
}

async function event(env: Env, accountId: string, quoteId: string, kind: string, detail: string, by: string): Promise<void> {
  await env.DB.prepare('INSERT INTO crm_quote_events (id, account_id, quote_id, kind, detail, by_who, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(rid('qe'), accountId, quoteId, kind, detail.slice(0, 1000), by.slice(0, 200), nowIso()).run();
}

export function viewOf(r: QuoteRow, hasDrawing: boolean): QuoteView {
  const client = JSON.parse(r.client) as ClientFigures;
  const terms = JSON.parse(r.terms) as QuoteTerms;
  return {
    number: r.number, version: r.version, status: r.status, title: terms.title, structure: terms.structure,
    issuedAt: r.sent_at || r.created_at, validUntil: r.valid_until, expired: r.status === 'sent' && isExpired(r.valid_until, nowIso()),
    client: { name: r.client_name, phone: r.client_phone, email: r.client_email, city: r.city },
    company: terms.company, engineer: terms.engineer, figures: client,
    scope: terms.scope, exclusions: terms.exclusions, terms: terms.terms, urduSummary: terms.urduSummary, hasDrawing,
    accepted: r.accepted_at ? { name: r.accepted_name, at: r.accepted_at, ip: r.accepted_ip } : null,
  };
}

/** The approved drawing a client may open: a PDF or picture of the signed version (never a DWG). */
export async function clientDrawing(env: Env, accountId: string, jobId: string): Promise<{ r2_key: string; name: string; mime: string } | null> {
  return env.DB.prepare(
    `SELECT f.r2_key, f.name, f.mime FROM crm_design_files f JOIN crm_design_jobs j ON j.id = f.job_id AND j.account_id = f.account_id
     WHERE f.account_id = ? AND f.job_id = ? AND j.status = 'approved' AND f.version = j.drawing_version
       AND f.mime IN ('application/pdf', 'image/png', 'image/jpeg') ORDER BY f.mime = 'application/pdf' DESC, f.at LIMIT 1`,
  ).bind(accountId, jobId).first<{ r2_key: string; name: string; mime: string }>();
}

/* ── Making a version ── */

type Made = { ok: true; id: string } | { ok: false; error: string; field?: string };

/**
 * Create a quote's first version from an approved design job, or the next
 * version of an existing quote (`familyId` = any version's id). A draft that
 * is still the newest version is changed in place instead.
 */
export async function saveQuote(env: Env, accountId: string, job: JobRow, d: Rec, by: string, familyId = ''): Promise<Made> {
  if (job.status !== 'approved' || !job.approved) return { ok: false, error: 'The engineer has not approved this design, so it cannot be quoted yet.', field: 'q.job' };
  const settings = await loadSettings(env, accountId);
  if (!settings.company.name) return { ok: false, error: 'Add your company name and letterhead details in Construction settings first — the quote is printed on them.', field: 'q.job' };
  const approved = JSON.parse(job.approved) as Estimate;
  const est = await env.DB.prepare('SELECT preset, inputs FROM crm_estimates WHERE id = ? AND account_id = ?').bind(job.estimate_id, accountId).first<{ preset: PresetId; inputs: string }>();
  const milestones = Array.isArray(d.milestones) ? cleanMilestones(d.milestones) : settings.quote.milestones;
  const margin = d.marginPct === undefined || d.marginPct === '' ? settings.quote.defaultMarginPct : d.marginPct;
  const priced = priceQuote(approved, margin, d.discountPct, milestones, settings);
  if (!priced.ok) return { ok: false, error: priced.error, field: priced.field };

  const name = clip(d.clientName ?? job.client_name, 120);
  const phone = clip(d.clientPhone ?? job.client_phone, 40);
  const email = clip(d.clientEmail ?? job.client_email, 200).toLowerCase();
  if (!name) return { ok: false, error: 'Who is the quote for? Give the client’s name.', field: 'q.clientName' };
  if (email && !emailOk(email)) return { ok: false, error: 'That email address does not look right.', field: 'q.clientEmail' };
  if (phone && waDigits(phone).length < 8) return { ok: false, error: 'Give the WhatsApp number with its country code, such as +92 300 1234567.', field: 'q.clientPhone' };
  let city = '';
  try { city = clip((JSON.parse(est?.inputs ?? '{}') as { city?: string }).city, 60); } catch { /* none */ }

  const terms: QuoteTerms = {
    company: settings.company,
    engineer: { name: job.engineer_name, pec: job.engineer_pec, drawingVersion: job.drawing_version, approvedAt: job.decided_at },
    structure: presetById(est?.preset)?.label ?? '', title: job.title, validityDays: settings.quote.validityDays, milestones,
    scope: clip(d.scope ?? settings.quote.scope, 3000), exclusions: clip(d.exclusions ?? settings.quote.exclusions, 3000),
    terms: clip(d.terms ?? settings.quote.terms, 5000), urduSummary: settings.quote.urduSummary,
  };
  const now = nowIso();
  const vals = [name, phone, email, city, priced.internal.marginPct, priced.internal.discountPct, priced.client.total,
    JSON.stringify(priced.internal), JSON.stringify(priced.client), JSON.stringify(terms)] as const;

  if (familyId) {
    const fam = await env.DB.prepare('SELECT number, link_token FROM crm_quotes WHERE id = ? AND account_id = ? AND job_id = ?').bind(familyId, accountId, job.id).first<{ number: string; link_token: string }>();
    if (!fam) return { ok: false, error: 'That quote is not in this workspace.' };
    const newest = await env.DB.prepare('SELECT id, version, status FROM crm_quotes WHERE account_id = ? AND number = ? ORDER BY version DESC LIMIT 1').bind(accountId, fam.number).first<{ id: string; version: number; status: string }>();
    if (newest && (newest.status === 'draft' || newest.status === 'held')) {
      await env.DB.prepare(
        `UPDATE crm_quotes SET status = 'draft', client_name = ?, client_phone = ?, client_email = ?, city = ?, margin_pct = ?, discount_pct = ?, total = ?,
         internal = ?, client = ?, terms = ?, held_reasons = '[]', updated_at = ? WHERE id = ? AND account_id = ?`,
      ).bind(...vals, now, newest.id, accountId).run();
      await event(env, accountId, newest.id, 'edited', `Total ${money(priced.client.total)}`, by);
      return { ok: true, id: newest.id };
    }
    if (newest?.status === 'accepted') return { ok: false, error: 'This quote has been accepted. Make a new quote rather than a new version of an accepted one.' };
    const id = rid('qt');
    await env.DB.prepare(
      `INSERT INTO crm_quotes (id, account_id, job_id, number, version, link_token, status, client_name, client_phone, client_email, city, margin_pct, discount_pct, total, internal, client, terms, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, accountId, job.id, fam.number, (newest?.version ?? 0) + 1, fam.link_token, ...vals, by, now, now).run();
    await event(env, accountId, id, 'created', `Version ${(newest?.version ?? 0) + 1}, total ${money(priced.client.total)}`, by);
    return { ok: true, id };
  }

  const year = now.slice(0, 4);
  const count = await env.DB.prepare('SELECT COUNT(DISTINCT number) AS n FROM crm_quotes WHERE account_id = ? AND number LIKE ?').bind(accountId, `Q-${year}-%`).first<{ n: number }>();
  const id = rid('qt');
  const token = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  /* Two quotes started in the same instant would take the same number; the
     unique index refuses the second, which then takes the next. */
  for (let n = (count?.n ?? 0) + 1, tries = 0; tries < 5; n++, tries++) {
    const number = `Q-${year}-${String(n).padStart(4, '0')}`;
    try {
      await env.DB.prepare(
        `INSERT INTO crm_quotes (id, account_id, job_id, number, version, link_token, status, client_name, client_phone, client_email, city, margin_pct, discount_pct, total, internal, client, terms, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, accountId, job.id, number, token, ...vals, by, now, now).run();
      await event(env, accountId, id, 'created', `Version 1, total ${money(priced.client.total)}`, by);
      return { ok: true, id };
    } catch (e) {
      if (!/UNIQUE/i.test(String(e))) throw e;
    }
  }
  return { ok: false, error: 'Could not number the quote. Try again.' };
}

/* ── Sending ── */

export interface SendOutcome { status: string; held: string[]; channels: { email: string; whatsapp: string } }

/** Tell the business something (a held quote, an acceptance, a question) — the reviewer if named, else the owner. */
export async function tellBusiness(env: Env, accountId: string, s: ConstructionSettings, subject: string, html: string, replyTo?: string): Promise<string> {
  const mb = await loadMailbox(env, accountId);
  if (!canSend(mb)) return 'not told by email: no mailbox that can send is connected';
  const to = s.reviewer.email || (await ownerEmailOf(env, accountId)) || '';
  if (!to) return 'not told by email: no address to tell';
  const from = fromAddressOf(mb);
  if (!from) return 'not told by email: the mailbox has no from address';
  const r = await deliver(mb, { fromName: mb.from.name || s.company.name || 'Quotations', fromEmail: from, to, subject, html, ...(replyTo ? { replyTo } : {}) });
  return r.ok ? `told ${to} by email` : `not told by email: ${r.error}`;
}

async function deliverQuote(env: Env, r: QuoteRow, s: ConstructionSettings, origin: string, by: string, validDay: string): Promise<{ email: string; whatsapp: string; any: boolean }> {
  const link = `${origin}/q/${r.link_token}`;
  const company = s.company.name || 'us';
  const first = r.client_name.split(/\s+/)[0] || r.client_name;
  const out = { email: 'no email address', whatsapp: 'no WhatsApp number', any: false };

  if (r.client_email) {
    const mb = await loadMailbox(env, r.account_id);
    const from = canSend(mb) ? fromAddressOf(mb) : '';
    if (!canSend(mb) || !from) out.email = 'not sent: no mailbox that can send is connected';
    else {
      const view = viewOf({ ...r, status: 'sent', sent_at: nowIso(), valid_until: validDay }, false);
      const pdf = quotePdf(view);
      let bin = '';
      for (let i = 0; i < pdf.length; i += 0x8000) bin += String.fromCharCode(...pdf.subarray(i, i + 0x8000));
      const html = `<p>Dear ${esc(r.client_name)},</p><p>Thank you for your enquiry. Your quotation <strong>${esc(r.number)}</strong> for ${esc(view.title)} is attached, for a total of <strong>${esc(money(r.total))}</strong> including taxes. It is valid until ${esc(validDay)}.</p>`
        + `<p><a href="${esc(link)}" style="display:inline-block;padding:11px 22px;background:#17191c;color:#fff;border-radius:8px;text-decoration:none;font-weight:700">View and accept online</a></p>`
        + `<p>You can also ask a question or ask us to call you from the same page.</p><p>${esc(company)}</p>`;
      const sent = await deliver(mb, {
        fromName: mb.from.name || company, fromEmail: from, to: r.client_email, subject: `Quotation ${r.number} from ${company}`, html,
        replyTo: mb.from.replyTo || s.company.email || undefined,
        attachments: [{ filename: `${r.number}-v${r.version}.pdf`, mime: 'application/pdf', base64: btoa(bin) }],
      });
      out.email = sent.ok ? 'sent' : `not sent: ${sent.error}`;
      out.any ||= sent.ok;
    }
  }

  const phone = waDigits(r.client_phone);
  if (phone.length >= 8) {
    let w;
    if (await waWindowOpen(env, r.account_id, phone)) {
      w = await sendWhatsApp(env, r.account_id, phone, { text: `Assalam-o-Alaikum ${first}, your quotation ${r.number} from ${company} is ready: ${money(r.total)} including taxes, valid until ${validDay}. View, download or accept it here: ${link}` }, by);
    } else if (s.quote.waTemplate && s.quote.waLanguage) {
      w = await sendWhatsApp(env, r.account_id, phone, { template: s.quote.waTemplate, language: s.quote.waLanguage, params: [first, link] }, by);
    } else {
      w = { ok: false as const, error: 'more than 24 hours since they last wrote and no quote template is chosen in Construction settings' };
    }
    out.whatsapp = w.ok ? 'sent' : `not sent: ${w.error}`;
    out.any ||= w.ok;
  }
  return out;
}

/**
 * Send a draft, or release a held one (`release` names who approved it). Runs the limits unless released; a cleared quote is delivered, and
 * goes to 'sent' only when a channel took it — otherwise 'ready', with the
 * link to share by hand.
 */
export async function sendQuote(env: Env, accountId: string, id: string, by: string, origin: string, release = ''): Promise<{ ok: true; outcome: SendOutcome } | { ok: false; error: string }> {
  const r = await env.DB.prepare('SELECT * FROM crm_quotes WHERE id = ? AND account_id = ?').bind(id, accountId).first<QuoteRow>();
  if (!r) return { ok: false, error: 'That quote is not in this workspace.' };
  const newest = await env.DB.prepare('SELECT id FROM crm_quotes WHERE account_id = ? AND number = ? ORDER BY version DESC LIMIT 1').bind(accountId, r.number).first<{ id: string }>();
  if (newest?.id !== r.id) return { ok: false, error: 'A newer version of this quote exists. Send that one.' };
  const s = await loadSettings(env, accountId);

  if (!release) {
    if (r.status !== 'draft') return { ok: false, error: r.status === 'held' ? 'This quote is held for approval.' : 'Only a draft can be sent.' };
    const est = await env.DB.prepare('SELECT e.preset FROM crm_estimates e JOIN crm_design_jobs j ON j.estimate_id = e.id AND j.account_id = e.account_id WHERE j.id = ? AND j.account_id = ?')
      .bind(r.job_id, accountId).first<{ preset: PresetId }>();
    const internal = JSON.parse(r.internal) as InternalFigures;
    const reasons = holdReasons({ actualMarginPct: internal.actualMarginPct, discountPct: internal.discountPct, total: r.total, city: r.city, preset: est?.preset ?? 'peb' }, s.limits);
    if (reasons.length) {
      await env.DB.prepare("UPDATE crm_quotes SET status = 'held', held_reasons = ?, updated_at = ? WHERE id = ? AND account_id = ?").bind(JSON.stringify(reasons), nowIso(), id, accountId).run();
      await event(env, accountId, id, 'held', reasons.join(' '), by);
      const appLink = `${origin}/quotations?open=${encodeURIComponent(id)}`;
      const told = await tellBusiness(env, accountId, s, `Quote ${r.number} is waiting for your approval`,
        `<p>Quote <strong>${esc(r.number)}</strong> (version ${r.version}) for ${esc(r.client_name)}, ${esc(money(r.total))}, was held:</p><ul>${reasons.map(x => `<li>${esc(x)}</li>`).join('')}</ul><p><a href="${esc(appLink)}">Open it to approve or change it</a></p>`);
      let wa = 'no reviewer WhatsApp number';
      const rp = waDigits(s.reviewer.phone);
      if (rp.length >= 8) {
        const w = await sendWhatsApp(env, accountId, rp, { text: `Quote ${r.number} for ${r.client_name} (${money(r.total)}) is held for your approval: ${reasons.join(' ')} ${appLink}` }, 'quote rules');
        wa = w.ok ? 'told the reviewer on WhatsApp' : `reviewer not told on WhatsApp: ${w.error}`;
      }
      await event(env, accountId, id, 'reviewer', `${told}; ${wa}`, 'quote rules');
      return { ok: true, outcome: { status: 'held', held: reasons, channels: { email: told, whatsapp: wa } } };
    }
  } else if (r.status !== 'held') {
    /* Approval releases a quote the rules held; a draft goes through the rules first. */
    return { ok: false, error: 'Only a quote held for approval can be approved. Send a draft first.' };
  }

  const now = nowIso();
  const validDay = validUntil(now, (JSON.parse(r.terms) as QuoteTerms).validityDays);
  const sent = await deliverQuote(env, r, s, origin, by, validDay);
  const status = sent.any ? 'sent' : 'ready';
  const via = [sent.email === 'sent' && 'email', sent.whatsapp === 'sent' && 'whatsapp'].filter(Boolean).join(',');
  await env.DB.prepare('UPDATE crm_quotes SET status = ?, approved_by = ?, sent_at = ?, sent_via = ?, valid_until = ?, updated_at = ? WHERE id = ? AND account_id = ?')
    .bind(status, release || r.approved_by, sent.any ? now : '', via, sent.any ? validDay : '', now, id, accountId).run();
  if (release) await event(env, accountId, id, 'approved', `Approved by ${release}`, release);
  await event(env, accountId, id, sent.any ? 'sent' : 'not_sent', `Email: ${sent.email}. WhatsApp: ${sent.whatsapp}.`, by);
  if (sent.any) {
    await supersedeOlder(env, accountId, r.number, r.version);
    await event(env, accountId, id, 'deal', await moveDealForQuote(env, { ...r, status: 'sent' }, s, 'sent'), 'pipeline');
  }
  return { ok: true, outcome: { status, held: [], channels: { email: sent.email, whatsapp: sent.whatsapp } } };
}

async function supersedeOlder(env: Env, accountId: string, number: string, version: number): Promise<void> {
  await env.DB.prepare("UPDATE crm_quotes SET status = 'superseded', updated_at = ? WHERE account_id = ? AND number = ? AND version < ? AND status IN ('draft', 'held', 'ready', 'sent')")
    .bind(nowIso(), accountId, number, version).run();
}

/* ── /api/quotes.php ── */

const shape = (r: QuoteRow, full: boolean) => ({
  id: r.id, jobId: r.job_id, number: r.number, version: r.version, status: r.status,
  clientName: r.client_name, clientPhone: r.client_phone, clientEmail: r.client_email, city: r.city,
  marginPct: r.margin_pct, discountPct: r.discount_pct, total: r.total, heldReasons: JSON.parse(r.held_reasons || '[]') as string[],
  approvedBy: r.approved_by, sentAt: r.sent_at, sentVia: r.sent_via, validUntil: r.valid_until,
  expired: r.status === 'sent' && isExpired(r.valid_until, nowIso()),
  accepted: r.accepted_at ? { name: r.accepted_name, at: r.accepted_at, ip: r.accepted_ip } : null,
  createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at,
  ...(full ? { internal: JSON.parse(r.internal) as InternalFigures, figures: JSON.parse(r.client) as ClientFigures, terms: JSON.parse(r.terms) as QuoteTerms, linkPath: `/q/${r.link_token}` } : {}),
});

const pdfResponse = (bytes: Uint8Array, name: string) => new Response(bytes, {
  headers: {
    'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name.replace(/[^\w.-]/g, '_')}"`,
    'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
  },
});

async function access(env: Env, user: SessionUser | null, accountId: string): Promise<Response | null> {
  if (!user) return fail('Sign in again.', 401, { code: 'signed_out' });
  if (!accountId || !/^[\w.:@-]{1,120}$/.test(accountId)) return fail('Name the workspace.', 400);
  const a = await workspaceAccess(env.DB, user, accountId);
  return a.ok ? null : fail(a.message ?? 'That workspace is not yours.', 403, { code: a.code ?? 'not_yours' });
}

export async function handleQuotes(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const origin = (env.APP_ORIGIN || url.origin).replace(/\/$/, '');

  if (req.method === 'GET') {
    if (url.searchParams.get('action') !== 'pdf') return fail('Unknown action.', 400);
    const user = await userFromToken(env.DB, bearer(req, url));
    const accountId = clip(url.searchParams.get('accountId'), 120);
    const denied = await access(env, user, accountId);
    if (denied) return denied;
    const r = await env.DB.prepare('SELECT * FROM crm_quotes WHERE id = ? AND account_id = ?').bind(clip(url.searchParams.get('id'), 40), accountId).first<QuoteRow>();
    if (!r) return fail('That quote is not in this workspace.', 404, { code: 'not_found' });
    return pdfResponse(quotePdf(viewOf(r, false)), `${r.number}-v${r.version}.pdf`);
  }

  const d = await body<Rec>(req);
  const action = String(d.action ?? '');
  const user = await userFromToken(env.DB, d.token as string | undefined);
  const accountId = clip(d.accountId, 120);
  const denied = await access(env, user, accountId);
  if (denied || !user) return denied ?? fail('Sign in again.', 401);
  const canEdit = user.role === 'agency';
  const id = clip(d.id, 40);

  if (action === 'list') {
    const { results } = await env.DB.prepare('SELECT * FROM crm_quotes WHERE account_id = ? ORDER BY updated_at DESC LIMIT 300').bind(accountId).all<QuoteRow>();
    return json({ success: true, quotes: (results ?? []).map(r => shape(r, false)) });
  }

  if (action === 'get') {
    const r = await env.DB.prepare('SELECT * FROM crm_quotes WHERE id = ? AND account_id = ?').bind(id, accountId).first<QuoteRow>();
    if (!r) return fail('That quote is not in this workspace.', 404, { code: 'not_found' });
    const { results } = await env.DB.prepare('SELECT kind, detail, by_who AS byWho, at FROM crm_quote_events WHERE account_id = ? AND quote_id = ? ORDER BY at DESC LIMIT 100').bind(accountId, id).all();
    const s = await loadSettings(env, accountId);
    return json({
      success: true, quote: shape(r, true), events: results ?? [],
      followUp: { sent: r.followups, of: s.followUp.days.length, days: s.followUp.days, stopped: r.followup_stop, next: nextFollowup(r, s) },
    });
  }

  if (action === 'save') {
    if (!canEdit) return fail('Only the business can make quotes.', 403, { code: 'not_allowed' });
    let jobId = clip(d.jobId, 40);
    if (id) {
      const fam = await env.DB.prepare('SELECT job_id FROM crm_quotes WHERE id = ? AND account_id = ?').bind(id, accountId).first<{ job_id: string }>();
      if (!fam) return fail('That quote is not in this workspace.', 404, { code: 'not_found' });
      jobId = fam.job_id;
    }
    const job = await env.DB.prepare('SELECT * FROM crm_design_jobs WHERE id = ? AND account_id = ?').bind(jobId, accountId).first<JobRow>();
    if (!job) return fail('Choose an approved design to quote.', 200, { field: 'q.job' });
    const made = await saveQuote(env, accountId, job, d, user.email, id);
    if (!made.ok) return fail(made.error, 200, made.field ? { field: made.field } : {});
    return json({ success: true, id: made.id });
  }

  if (action === 'send') {
    if (!canEdit) return fail('Only the business can send quotes.', 403, { code: 'not_allowed' });
    const r = await sendQuote(env, accountId, id, user.email, origin);
    return r.ok ? json({ success: true, ...r.outcome }) : fail(r.error);
  }

  if (action === 'approve') {
    const s = await loadSettings(env, accountId);
    const isReviewer = !!s.reviewer.email && s.reviewer.email === user.email.toLowerCase();
    if (!canEdit && !isReviewer) return fail('Only the reviewer named in Construction settings, or the business owner, can approve a held quote.', 403, { code: 'not_allowed' });
    const r = await sendQuote(env, accountId, id, user.email, origin, user.email);
    return r.ok ? json({ success: true, ...r.outcome }) : fail(r.error);
  }

  if (action === 'mark_sent' || action === 'mark_declined') {
    if (!canEdit) return fail('Only the business can change a quote.', 403, { code: 'not_allowed' });
    const r = await env.DB.prepare('SELECT * FROM crm_quotes WHERE id = ? AND account_id = ?').bind(id, accountId).first<QuoteRow>();
    if (!r) return fail('That quote is not in this workspace.', 404, { code: 'not_found' });
    const now = nowIso();
    if (action === 'mark_sent') {
      if (r.status !== 'ready') return fail('Only a quote that is approved but was not delivered can be marked as sent.');
      const validDay = validUntil(now, (JSON.parse(r.terms) as QuoteTerms).validityDays);
      await env.DB.prepare("UPDATE crm_quotes SET status = 'sent', sent_at = ?, sent_via = 'by hand', valid_until = ?, updated_at = ? WHERE id = ? AND account_id = ?").bind(now, validDay, now, id, accountId).run();
      await event(env, accountId, id, 'sent', 'The link was shared by hand.', user.email);
      await supersedeOlder(env, accountId, r.number, r.version);
      await event(env, accountId, id, 'deal', await moveDealForQuote(env, r, await loadSettings(env, accountId), 'sent'), 'pipeline');
    } else {
      if (r.status !== 'sent') return fail('Only a sent quote can be marked as declined.');
      await env.DB.prepare("UPDATE crm_quotes SET status = 'declined', updated_at = ? WHERE id = ? AND account_id = ?").bind(now, id, accountId).run();
      await event(env, accountId, id, 'declined', clip(d.reason, 300) || 'Marked declined.', user.email);
      await stopFollowups(env, accountId, id, 'the client declined', user.email);
    }
    return json({ success: true });
  }

  if (action === 'followup_stop') {
    if (!canEdit) return fail('Only the business can change a quote.', 403, { code: 'not_allowed' });
    const r = await env.DB.prepare('SELECT status, followup_stop FROM crm_quotes WHERE id = ? AND account_id = ?').bind(id, accountId).first<{ status: string; followup_stop: string }>();
    if (!r) return fail('That quote is not in this workspace.', 404, { code: 'not_found' });
    if (r.status !== 'sent' || r.followup_stop) return fail('Reminders are not running on this quote.');
    const why = clip(d.reason, 200);
    await stopFollowups(env, accountId, id, why ? `${why} (stopped by ${user.email})` : `stopped by ${user.email}`, user.email);
    return json({ success: true });
  }

  return fail('Unknown action.', 400);
}

/* ── /api/quote-view.php — the client's link ── */

const TOKEN = /^[0-9a-f]{32}$/;
const ipOf = (req: Request) => req.headers.get('CF-Connecting-IP') ?? '';

async function newestSent(env: Env, token: string): Promise<QuoteRow | null> {
  return env.DB.prepare("SELECT * FROM crm_quotes WHERE link_token = ? AND status IN ('sent', 'accepted', 'declined') ORDER BY version DESC LIMIT 1").bind(token).first<QuoteRow>();
}

export async function handleQuoteView(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const gone = () => fail('This quotation link is not valid, or the quotation has been withdrawn.', 404, { code: 'not_found' });

  if (req.method === 'GET') {
    const token = clip(url.searchParams.get('t'), 40).toLowerCase();
    if (!TOKEN.test(token)) return gone();
    const v = await rateLimit(env, { what: 'quote-view', who: ipOf(req) || token, max: 120, windowSeconds: 3600 });
    if (!v.allowed) return fail('Too many requests. Try again in a while.', 429);
    const r = await newestSent(env, token);
    if (!r) return gone();
    const drawing = await clientDrawing(env, r.account_id, r.job_id);
    if (url.searchParams.get('pdf') === '1') return pdfResponse(quotePdf(viewOf(r, !!drawing)), `${r.number}-v${r.version}.pdf`);
    if (url.searchParams.get('drawing') === '1') {
      if (!drawing || !env.VIDEO) return fail('No drawing is attached to this quotation.', 404);
      const obj = await env.VIDEO.get(drawing.r2_key);
      if (!obj) return fail('No drawing is attached to this quotation.', 404);
      return new Response(obj.body, {
        headers: {
          'Content-Type': drawing.mime, 'Content-Disposition': `attachment; filename="${drawing.name.replace(/[^\w.-]/g, '_')}"`,
          'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Cache-Control': 'private, no-store',
        },
      });
    }
    /* "Opened" once every six hours at most, so a client re-reading the page is not a stream of events. */
    const recent = await env.DB.prepare("SELECT 1 AS n FROM crm_quote_events WHERE account_id = ? AND quote_id = ? AND kind = 'opened' AND at > ? LIMIT 1")
      .bind(r.account_id, r.id, new Date(Date.now() - 6 * 3600_000).toISOString()).first();
    if (!recent) await event(env, r.account_id, r.id, 'opened', 'The client opened the link.', 'client');
    return json({ success: true, quote: viewOf(r, !!drawing) });
  }

  const d = await body<Rec>(req);
  const token = clip(d.t, 40).toLowerCase();
  if (!TOKEN.test(token)) return gone();
  const v = await rateLimit(env, { what: 'quote-act', who: `${token}:${ipOf(req)}`, max: 10, windowSeconds: 3600 });
  if (!v.allowed) return fail('Too many requests. Try again in a while.', 429);
  const r = await newestSent(env, token);
  if (!r) return gone();
  const s = await loadSettings(env, r.account_id);
  const action = String(d.action ?? '');
  const appLink = `${(env.APP_ORIGIN || url.origin).replace(/\/$/, '')}/quotations?open=${encodeURIComponent(r.id)}`;

  if (action === 'accept') {
    if (r.status === 'accepted') return fail('This quotation has already been accepted.', 200, { code: 'already' });
    if (r.status !== 'sent') return fail('This quotation can no longer be accepted. Contact us for a new one.', 200, { code: 'closed' });
    if (isExpired(r.valid_until, nowIso())) return fail(`This quotation expired on ${r.valid_until}. Ask us for an updated one.`, 200, { code: 'expired' });
    const name = clip(d.name, 120);
    if (name.length < 2) return fail('Type your full name to accept.', 200, { field: 'qv.name' });
    if (d.agree !== true) return fail('Tick the box to confirm you accept the quotation and its terms.', 200, { field: 'qv.agree' });
    const now = nowIso();
    /* The status in the WHERE makes a double press (two tabs) accept once. */
    const upd = await env.DB.prepare(
      "UPDATE crm_quotes SET status = 'accepted', accepted_at = ?, accepted_name = ?, accepted_ip = ?, accepted_ua = ?, updated_at = ? WHERE id = ? AND status = 'sent'",
    ).bind(now, name, ipOf(req).slice(0, 64), clip(req.headers.get('User-Agent'), 300), now, r.id).run();
    if (!upd.meta?.changes) return fail('This quotation has already been accepted.', 200, { code: 'already' });
    await event(env, r.account_id, r.id, 'accepted', `Accepted by ${name} from ${ipOf(req) || 'an unknown address'}.`, 'client');
    const told = await tellBusiness(env, r.account_id, s, `Accepted: quote ${r.number} by ${name}`,
      `<p><strong>${esc(name)}</strong> accepted quote <strong>${esc(r.number)}</strong> (version ${r.version}) for ${esc(money(r.total))}.</p><p><a href="${esc(appLink)}">Open the quote</a></p>`);
    await event(env, r.account_id, r.id, 'told', told, 'quote link');
    await stopFollowups(env, r.account_id, r.id, 'the client accepted', 'quote link');
    await event(env, r.account_id, r.id, 'deal', await moveDealForQuote(env, r, s, 'won'), 'pipeline');
    /* Accepted is won: the project starts, with its first milestone invoice (Release 5). A failure here
       never undoes the acceptance — the business can start it from the project tracker. */
    const proj = await createProjectFromQuote(env, r.account_id, r.id, 'client acceptance', (env.APP_ORIGIN || url.origin).replace(/\/$/, ''))
      .catch(e => ({ ok: false as const, error: String(e).slice(0, 200) }));
    await event(env, r.account_id, r.id, 'project', proj.ok ? `Project started${proj.notes.length ? `: ${proj.notes.join('; ')}` : '.'}` : `Project not started: ${proj.error}`, 'quote link');
    return json({ success: true });
  }

  if (action === 'question' || action === 'call') {
    const text = clip(d.text, 2000);
    const phone = clip(d.phone, 40);
    if (action === 'question' && text.length < 3) return fail('Write your question.', 200, { field: 'qv.question' });
    if (action === 'call' && waDigits(phone).length < 8) return fail('Give a number we can call, with its country code.', 200, { field: 'qv.phone' });
    const detail = action === 'question' ? text : `Call ${phone}${text ? ` — ${text}` : ''}`;
    await event(env, r.account_id, r.id, action, detail, 'client');
    await stopFollowups(env, r.account_id, r.id, action === 'question' ? 'they asked a question on the quote’s page' : 'they asked for a call on the quote’s page', 'quote link');
    const told = await tellBusiness(env, r.account_id, s, action === 'question' ? `Question on quote ${r.number}` : `Call requested on quote ${r.number}`,
      `<p>${esc(r.client_name)} ${action === 'question' ? 'asked' : 'asked for a call'} about quote <strong>${esc(r.number)}</strong>:</p><p>${esc(detail)}</p><p><a href="${esc(appLink)}">Open the quote</a></p>`,
      r.client_email || undefined);
    await event(env, r.account_id, r.id, 'told', told, 'quote link');
    return json({ success: true });
  }

  return fail('Unknown action.', 400);
}
