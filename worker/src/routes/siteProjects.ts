/**
 * The project tracker, site photos, milestone billing and the client's
 * portal (docs/CONSTRUCTION-PLAN.md, Release 5).
 *
 *   /api/site-projects.php — signed-in. JSON actions: list, get, create,
 *       save, stages_save, stage_start, stage_done, stage_reopen,
 *       photo_delete, billing_save, issue, void, pay_record, statement,
 *       payments, pay_confirm, pay_reject.
 *       POST ?action=photo&accountId=&project=&stage=&lat=&lng=&acc=&note= (raw body, Bearer)
 *       GET  ?action=file|invoice_pdf|receipt_pdf&accountId=&id= (Bearer)
 *   /api/site-portal.php  — the client's link, no session: the token is the
 *       permission. GET ?t= (the project), &photo=, &invoice=, &receipt=,
 *       &contract=1, &drawing=1; POST ?t=&action=receipt (raw body).
 *
 * ── The rules this file keeps ──
 *
 * - A project is made when a client accepts a quote (routes/quotes.ts calls
 *   createProjectFromQuote), once per quote. Its invoices are the quote's
 *   milestones to the rupee (lib/sitework.ts splitMilestones).
 * - An invoice is issued only with a way to pay on it (a bank account or a
 *   Raast ID). There is no gateway: Stripe does not serve Pakistan, and a
 *   Pakistani one waits for the owner's choice (lib/payments, later).
 * - Money counts only when a person entered it, or a statement line names
 *   the invoice and pays exactly what is owed. Everything else waits for a
 *   person to confirm. A receipt photo from the client is a claim, never
 *   money.
 * - While a milestone is unpaid, its stage and every later one cannot be
 *   started or finished (if the owner keeps the spec's stop rule on).
 * - Only the business, or the login named as supervisor, moves stages and
 *   uploads photos. A supervisor (and any other non-business login) sees no
 *   money.
 * - The money belongs to the subscriber's own client paying them: nothing
 *   here touches routes/billing.ts or the operator's processor.
 */
import { bearer, body, fail, json } from '../lib/http';
import { nowIso, userFromToken, workspaceAccess, type Env, type SessionUser } from '../lib/db';
import { canSend, deliver, fromAddressOf } from '../lib/deliver';
import { loadMailbox } from './mailbox';
import { rateLimit } from '../lib/rateLimit';
import { DEFAULT_STAGES, hasPaymentDetails, type ClientFigures, type ConstructionSettings } from '../lib/construction';
import { blockingInvoice, matchPayment, parseStatement, splitMilestones, type GateInvoice, type OpenInvoice } from '../lib/sitework';
import { invoicePdf, receiptPdf, type InvoiceView } from '../lib/sitePdf';
import { quotePdf } from '../lib/quotePdf';
import { clientDrawing, loadSettings, tellBusiness, viewOf, type QuoteRow } from './quotes';
import { sendWhatsApp, waWindowOpen } from './whatsapp';
import { payFastReady, payLink } from './payfast';
import { waDigits } from '../lib/whatsapp';

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, n);
const rid = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
const money = (n: number) => `Rs ${Math.round(n).toLocaleString('en-US')}`;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TOKEN = /^[0-9a-f]{32}$/;
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;
type Rec = Record<string, unknown>;

export interface ProjectRow {
  id: string; account_id: string; number: string; quote_id: string; quote_number: string; job_id: string; title: string;
  client_name: string; client_phone: string; client_email: string; city: string; site_address: string; status: string;
  portal_token: string; supervisor_email: string; contract_total: number; last_client_update_at: string; handed_over_at: string;
  created_by: string; created_at: string; updated_at: string;
}
interface StageRow { id: string; account_id: string; project_id: string; position: number; label: string; status: string; started_at: string; done_at: string; done_by: string; note: string; updated_at: string }
interface PhotoRow { id: string; account_id: string; project_id: string; stage_id: string; r2_key: string; mime: string; bytes: number; lat: number | null; lng: number | null; accuracy_m: number | null; note: string; uploaded_by: string; at: string; notify: string; notify_detail: string }
export interface InvoiceRow {
  id: string; account_id: string; project_id: string; seq: number; number: string; label: string; pct: number; amount: number;
  supply: number; service: number; supply_tax: number; service_tax: number; supply_tax_pct: number; service_tax_pct: number; service_province: string;
  trigger_on: string; gate_stage_id: string; status: string; issued_at: string; due_on: string; paid_amount: number; paid_at: string;
  reminders: number; last_reminder_at: string; sent_via: string; note: string; created_at: string; updated_at: string;
}
interface PaymentRow {
  id: string; account_id: string; project_id: string; invoice_id: string; amount: number; received_on: string; method: string; reference: string;
  source: string; status: string; why: string; line_hash: string; raw: string; r2_key: string; mime: string; payer_name: string;
  confirmed_by: string; confirmed_at: string; created_by: string; created_at: string;
}

export async function event(env: Env, accountId: string, projectId: string, kind: string, detail: string, by: string): Promise<void> {
  await env.DB.prepare('INSERT INTO crm_site_events (id, account_id, project_id, kind, detail, by_who, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(rid('se'), accountId, projectId, kind, detail.slice(0, 1000), by.slice(0, 200), nowIso()).run();
}

const today = () => nowIso().slice(0, 10);
const addDays = (dayIso: string, n: number) => { const d = new Date(`${dayIso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** Pakistan time for what the client reads (the server keeps UTC). */
const pkt = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const hex32 = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

/** Sniffed by bytes: what a phone camera or a receipt scan gives (the app converts HEIC to JPEG before upload). */
function sniffImage(b: Uint8Array, allowPdf: boolean): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (allowPdf && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf';
  return null;
}

const fileResponse = (bodyIn: BodyInit, mime: string, name: string, inline = false) => new Response(bodyIn, {
  headers: {
    'Content-Type': mime, 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name.replace(/[^\w.-]/g, '_')}"`,
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Cache-Control': 'private, no-store',
  },
});

/** Take the next free number (P-2026-0001, INV-2026-0001): a clash on the unique index takes the one after. */
async function numbered(env: Env, accountId: string, table: string, prefix: string, write: (n: string) => Promise<void>): Promise<string | null> {
  const year = nowIso().slice(0, 4);
  const c = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE account_id = ? AND number LIKE ?`).bind(accountId, `${prefix}-${year}-%`).first<{ n: number }>();
  for (let n = (c?.n ?? 0) + 1, tries = 0; tries < 6; n++, tries++) {
    const num = `${prefix}-${year}-${String(n).padStart(4, '0')}`;
    try { await write(num); return num; } catch (e) { if (!/UNIQUE/i.test(String(e))) throw e; }
  }
  return null;
}

/* ── Telling the client ── */

interface Outbound { subject: string; html: string; waText: string; images?: { url: string; caption: string }[]; attachment?: { filename: string; bytes: Uint8Array } }
interface Told { email: string; whatsapp: string; any: boolean }

const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

/**
 * Email (with an attachment, if any) and WhatsApp: text and pictures inside
 * the 24-hour window, else the owner's update template with the portal
 * link, else an honest "not sent" saying why. Never throws.
 */
async function tellClient(env: Env, p: ProjectRow, s: ConstructionSettings, m: Outbound, by: string, origin: string): Promise<Told> {
  const out: Told = { email: 'no email address', whatsapp: 'no WhatsApp number', any: false };
  const company = s.company.name || 'us';
  try {
    if (p.client_email) {
      const mb = await loadMailbox(env, p.account_id);
      const from = canSend(mb) ? fromAddressOf(mb) : '';
      if (!canSend(mb) || !from) out.email = 'not sent: no mailbox that can send is connected';
      else {
        const r = await deliver(mb, {
          fromName: mb.from.name || company, fromEmail: from, to: p.client_email, subject: m.subject, html: m.html,
          replyTo: mb.from.replyTo || s.company.email || undefined,
          ...(m.attachment ? { attachments: [{ filename: m.attachment.filename, mime: 'application/pdf', base64: b64(m.attachment.bytes) }] } : {}),
        });
        out.email = r.ok ? 'sent' : `not sent: ${r.error}`;
        out.any ||= r.ok;
      }
    }
    const phone = waDigits(p.client_phone);
    if (phone.length >= 8) {
      if (await waWindowOpen(env, p.account_id, phone)) {
        const w = await sendWhatsApp(env, p.account_id, phone, { text: m.waText }, by);
        let pics = 0;
        if (w.ok) for (const img of m.images ?? []) { const x = await sendWhatsApp(env, p.account_id, phone, { image: img.url, caption: img.caption }, by); if (x.ok) pics++; }
        out.whatsapp = w.ok ? `sent${m.images?.length ? ` with ${pics} of ${m.images.length} photo${m.images.length === 1 ? '' : 's'}` : ''}` : `not sent: ${w.error}`;
        out.any ||= w.ok;
      } else if (s.site.waTemplate && s.site.waLanguage) {
        const first = p.client_name.split(/\s+/)[0] || p.client_name;
        const w = await sendWhatsApp(env, p.account_id, phone, { template: s.site.waTemplate, language: s.site.waLanguage, params: [first, `${origin}/c/${p.portal_token}`] }, by);
        out.whatsapp = w.ok ? 'sent by template with the portal link' : `not sent: ${w.error}`;
        out.any ||= w.ok;
      } else {
        out.whatsapp = 'not sent: more than 24 hours since they last wrote and no update template is chosen in Construction settings';
      }
    }
  } catch (e) {
    out.whatsapp = `not sent: ${String(e).slice(0, 200)}`;
  }
  return out;
}

export const portalUrl = (origin: string, p: ProjectRow) => `${origin}/c/${p.portal_token}`;
const photoUrl = (origin: string, p: ProjectRow, id: string) => `${origin}/api/site-portal.php?t=${p.portal_token}&photo=${id}`;
const caption = (stage: string, ph: PhotoRow) => [stage, pkt(ph.at), ph.lat !== null && ph.lng !== null ? `${ph.lat.toFixed(5)}, ${ph.lng.toFixed(5)}` : '', ph.note].filter(Boolean).join(' · ');

/* ── Invoices ── */

function invoiceView(p: ProjectRow, i: InvoiceRow, s: ConstructionSettings): InvoiceView {
  return {
    number: i.number, issuedAt: i.issued_at, dueOn: i.due_on, status: i.status, label: i.label, pct: i.pct, amount: i.amount,
    supply: i.supply, service: i.service, supplyTax: i.supply_tax, serviceTax: i.service_tax, supplyTaxPct: i.supply_tax_pct,
    serviceTaxPct: i.service_tax_pct, serviceProvince: i.service_province, paidAmount: i.paid_amount,
    project: { number: p.number, title: p.title, siteAddress: p.site_address, quoteNumber: p.quote_number, contractTotal: p.contract_total },
    client: { name: p.client_name, phone: p.client_phone, email: p.client_email },
    company: s.company, pay: s.payment,
  };
}

async function stagesOf(env: Env, accountId: string, projectId: string): Promise<StageRow[]> {
  const { results } = await env.DB.prepare('SELECT * FROM crm_site_stages WHERE account_id = ? AND project_id = ? ORDER BY position').bind(accountId, projectId).all<StageRow>();
  return results ?? [];
}
async function invoicesOf(env: Env, accountId: string, projectId: string): Promise<InvoiceRow[]> {
  const { results } = await env.DB.prepare('SELECT * FROM crm_site_invoices WHERE account_id = ? AND project_id = ? ORDER BY seq, created_at').bind(accountId, projectId).all<InvoiceRow>();
  return results ?? [];
}
function gates(stages: StageRow[], invoices: InvoiceRow[]): GateInvoice[] {
  const pos = new Map(stages.map(x => [x.id, x.position]));
  return invoices.map(i => ({ number: i.number, status: i.status, amount: i.amount, paidAmount: i.paid_amount, gatePosition: i.gate_stage_id ? pos.get(i.gate_stage_id) ?? null : null }));
}

/**
 * Issue one scheduled invoice: number, due date, the stage it holds, then
 * tell the client. Refused (and left scheduled, with the reason in `note`)
 * when there is no letterhead or no way to pay.
 */
async function issueInvoice(env: Env, p: ProjectRow, inv: InvoiceRow, s: ConstructionSettings, by: string, origin: string): Promise<{ ok: true; number: string; told: Told } | { ok: false; error: string; field?: string }> {
  if (inv.status !== 'scheduled') return { ok: false, error: 'Only an invoice that has not been issued can be issued.' };
  const why = !s.company.name ? 'Add your company name and letterhead in Construction settings first.'
    : !hasPaymentDetails(s.payment) ? 'Add how clients pay you (a bank account with its title, or a Raast ID) in Construction settings → Payments first. An invoice is never sent without a way to pay it.' : '';
  if (why) {
    await env.DB.prepare('UPDATE crm_site_invoices SET note = ?, updated_at = ? WHERE id = ? AND account_id = ?').bind(why, nowIso(), inv.id, p.account_id).run();
    return { ok: false, error: why, field: 'sp.issue' };
  }
  const stages = await stagesOf(env, p.account_id, p.id);
  /* Which stage waits for this money: the one after the stage that raised it; at the start, the first; raised by hand, the next not done. */
  let gate: StageRow | undefined;
  if (inv.trigger_on === 'start') gate = stages[0];
  else if (inv.trigger_on) { const at = stages.find(x => x.id === inv.trigger_on); gate = at ? stages.find(x => x.position > at.position) : undefined; }
  else gate = stages.find(x => x.status !== 'done');
  if (gate?.status === 'done') gate = undefined;
  const now = nowIso();
  const due = addDays(now.slice(0, 10), s.payment.dueDays ?? 0);
  let changed = 0;
  const number = await numbered(env, p.account_id, 'crm_site_invoices', 'INV', async n => {
    const r = await env.DB.prepare("UPDATE crm_site_invoices SET number = ?, status = 'issued', issued_at = ?, due_on = ?, gate_stage_id = ?, note = '', updated_at = ? WHERE id = ? AND account_id = ? AND status = 'scheduled'")
      .bind(n, now, due, gate?.id ?? '', now, inv.id, p.account_id).run();
    changed = r.meta?.changes ?? 0;
  });
  if (!number) return { ok: false, error: 'Could not number the invoice. Try again.' };
  if (!changed) return { ok: false, error: 'That invoice was issued a moment ago.' };
  const row = { ...inv, number, status: 'issued', issued_at: now, due_on: due, gate_stage_id: gate?.id ?? '' };
  const company = s.company.name;
  const first = p.client_name.split(/\s+/)[0] || p.client_name;
  const hold = s.site.stopWhenUnpaid && gate ? ` Work on ${gate.label} starts once it is paid.` : '';
  const payLine = [s.payment.raastId && `Raast ID ${s.payment.raastId}`, (s.payment.iban || s.payment.accountNumber) && `${s.payment.accountTitle}, ${s.payment.bankName ? `${s.payment.bankName}, ` : ''}${s.payment.iban || s.payment.accountNumber}`].filter(Boolean).join(' or ');
  /* Online only when the workspace's own PayFast account is connected and checked (routes/payfast.ts). */
  const online = await payFastReady(env, p.account_id) ? payLink(origin, p, inv.id) : '';
  const told = await tellClient(env, p, s, {
    subject: `Invoice ${number} from ${company}: ${row.label}`,
    html: `<p>Dear ${esc(p.client_name)},</p><p>Invoice <strong>${esc(number)}</strong> for <strong>${esc(row.label)}</strong> on ${esc(p.title)} is attached: <strong>${esc(money(row.amount))}</strong> including taxes, due by ${esc(due)}.${esc(hold)}</p>`
      + `<p>Pay to ${esc(payLine)}, and write <strong>${esc(number)}</strong> as the reference.${online ? ` Or <a href="${esc(online)}">pay online</a> by card, wallet or bank through PayFast.` : ''}</p>`
      + `<p><a href="${esc(portalUrl(origin, p))}">Your project page</a> has every invoice, the progress photos and the drawings. You can send us your payment receipt from there.</p><p>${esc(company)}</p>`,
    waText: `Assalam-o-Alaikum ${first}, invoice ${number} for ${row.label} is ${money(row.amount)} including taxes, due by ${due}.${hold} Pay to ${payLine} with reference ${number}.${online ? ` Or pay online: ${online}` : ''} Invoice, photos and receipts: ${portalUrl(origin, p)}`,
    attachment: { filename: `${number}.pdf`, bytes: invoicePdf(invoiceView(p, row, s)) },
  }, by, origin);
  const via = [told.email === 'sent' && 'email', told.whatsapp.startsWith('sent') && 'whatsapp'].filter(Boolean).join(',');
  await env.DB.prepare('UPDATE crm_site_invoices SET sent_via = ? WHERE id = ? AND account_id = ?').bind(via, inv.id, p.account_id).run();
  await event(env, p.account_id, p.id, 'invoice', `${number} issued for ${row.label}, ${money(row.amount)}, due ${due}${gate && s.site.stopWhenUnpaid ? `; holds ${gate.label}` : ''}. Email: ${told.email}. WhatsApp: ${told.whatsapp}.`, by);
  return { ok: true, number, told };
}

/** Issue every scheduled invoice raised by this moment ('start' or a stage just done). Reasons for any left scheduled are returned. */
async function raiseFor(env: Env, p: ProjectRow, trigger: string, s: ConstructionSettings, by: string, origin: string): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT * FROM crm_site_invoices WHERE account_id = ? AND project_id = ? AND trigger_on = ? AND status = 'scheduled' ORDER BY seq").bind(p.account_id, p.id, trigger).all<InvoiceRow>();
  const notes: string[] = [];
  for (const inv of results ?? []) {
    const r = await issueInvoice(env, p, inv, s, by, origin);
    notes.push(r.ok ? `${r.number} issued for ${inv.label}` : `${inv.label} not issued: ${r.error}`);
  }
  return notes;
}

/* ── Making a project ── */

/**
 * The accepted quote becomes a project: stages from the settings (or the
 * spec's eight), one scheduled invoice per milestone, the first raised at
 * the start. Once per quote; a second call returns the first project.
 */
export async function createProjectFromQuote(env: Env, accountId: string, quoteId: string, by: string, origin: string): Promise<{ ok: true; id: string; created: boolean; notes: string[] } | { ok: false; error: string }> {
  const q = await env.DB.prepare('SELECT * FROM crm_quotes WHERE id = ? AND account_id = ?').bind(quoteId, accountId).first<QuoteRow>();
  if (!q) return { ok: false, error: 'That quote is not in this workspace.' };
  if (q.status !== 'accepted') return { ok: false, error: 'A project starts from a quote the client has accepted.' };
  const had = await env.DB.prepare('SELECT id FROM crm_site_projects WHERE account_id = ? AND quote_number = ?').bind(accountId, q.number).first<{ id: string }>();
  if (had) return { ok: true, id: had.id, created: false, notes: [] };
  const s = await loadSettings(env, accountId);
  const fig = JSON.parse(q.client) as ClientFigures;
  const title = (JSON.parse(q.terms) as { title?: string }).title || q.number;
  const id = rid('sp');
  const now = nowIso();
  const number = await numbered(env, accountId, 'crm_site_projects', 'P', async n => {
    await env.DB.prepare(
      `INSERT INTO crm_site_projects (id, account_id, number, quote_id, quote_number, job_id, title, client_name, client_phone, client_email, city, status, portal_token, supervisor_email, contract_total, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, '', ?, ?, ?, ?)`,
    ).bind(id, accountId, n, q.id, q.number, q.job_id, title, q.client_name, q.client_phone, q.client_email, q.city, hex32(), q.total, by, now, now).run();
  }).catch(e => {
    /* The other caller (a double press) made it first. */
    if (/UNIQUE/i.test(String(e))) return 'taken';
    throw e;
  });
  if (number === 'taken' || !number) {
    const again = await env.DB.prepare('SELECT id FROM crm_site_projects WHERE account_id = ? AND quote_number = ?').bind(accountId, q.number).first<{ id: string }>();
    return again ? { ok: true, id: again.id, created: false, notes: [] } : { ok: false, error: 'Could not number the project. Try again.' };
  }
  const labels = s.site.stages.length ? s.site.stages : DEFAULT_STAGES;
  const stmts = labels.map((label, i) => env.DB.prepare('INSERT INTO crm_site_stages (id, account_id, project_id, position, label, status, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(rid('st'), accountId, id, i, label, 'pending', now));
  for (const x of splitMilestones(fig)) {
    stmts.push(env.DB.prepare(
      `INSERT INTO crm_site_invoices (id, account_id, project_id, seq, label, pct, amount, supply, service, supply_tax, service_tax, supply_tax_pct, service_tax_pct, service_province, trigger_on, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(rid('in'), accountId, id, x.seq, x.label, x.pct, x.amount, x.supply, x.service, x.supplyTax, x.serviceTax, fig.supplyTaxPct, fig.serviceTaxPct, fig.serviceProvince, x.seq === 0 ? 'start' : '', now, now));
  }
  await env.DB.batch(stmts);
  await event(env, accountId, id, 'created', `${number} started from accepted quote ${q.number} (${money(q.total)}).`, by);
  const p = await env.DB.prepare('SELECT * FROM crm_site_projects WHERE id = ? AND account_id = ?').bind(id, accountId).first<ProjectRow>();
  const notes = p ? await raiseFor(env, p, 'start', s, by, origin) : [];
  return { ok: true, id, created: true, notes };
}

/* ── Payments ── */

/**
 * Count a payment towards an invoice. The payment moves from suggested or
 * unmatched to matched only once (the status is in the WHERE), so a double
 * press or two people confirming cannot count it twice.
 */
export async function applyPayment(env: Env, accountId: string, paymentId: string, invoiceId: string, by: string, origin: string): Promise<{ ok: true; paid: boolean; number: string } | { ok: false; error: string }> {
  const inv = await env.DB.prepare('SELECT * FROM crm_site_invoices WHERE id = ? AND account_id = ?').bind(invoiceId, accountId).first<InvoiceRow>();
  if (!inv) return { ok: false, error: 'That invoice is not in this workspace.' };
  if (inv.status !== 'issued' && inv.status !== 'part_paid') return { ok: false, error: inv.status === 'paid' ? `${inv.number} is already paid in full.` : 'Only an issued invoice can take a payment.' };
  const now = nowIso();
  const pr = await env.DB.prepare("UPDATE crm_site_payments SET status = 'matched', invoice_id = ?, project_id = ?, confirmed_by = ?, confirmed_at = ? WHERE id = ? AND account_id = ? AND status IN ('suggested', 'unmatched')")
    .bind(inv.id, inv.project_id, by, now, paymentId, accountId).run();
  if (!pr.meta?.changes) return { ok: false, error: 'That payment has already been placed or rejected.' };
  const pay = await env.DB.prepare('SELECT * FROM crm_site_payments WHERE id = ? AND account_id = ?').bind(paymentId, accountId).first<PaymentRow>();
  if (!pay) return { ok: false, error: 'That payment is not in this workspace.' };
  await env.DB.prepare(
    `UPDATE crm_site_invoices SET paid_amount = paid_amount + ?, status = CASE WHEN paid_amount + ? >= amount THEN 'paid' ELSE 'part_paid' END,
     paid_at = CASE WHEN paid_amount + ? >= amount THEN ? ELSE paid_at END, updated_at = ? WHERE id = ? AND account_id = ?`,
  ).bind(pay.amount, pay.amount, pay.amount, now, now, inv.id, accountId).run();
  const after = await env.DB.prepare('SELECT * FROM crm_site_invoices WHERE id = ? AND account_id = ?').bind(inv.id, accountId).first<InvoiceRow>();
  const p = await env.DB.prepare('SELECT * FROM crm_site_projects WHERE id = ? AND account_id = ?').bind(inv.project_id, accountId).first<ProjectRow>();
  if (!after || !p) return { ok: true, paid: false, number: inv.number };
  const s = await loadSettings(env, accountId);
  const paid = after.status === 'paid';
  const balance = Math.max(0, after.amount - after.paid_amount);
  const over = after.paid_amount > after.amount ? ` Overpaid by ${money(after.paid_amount - after.amount)}.` : '';
  const stages = await stagesOf(env, accountId, p.id);
  const unlocked = paid && after.gate_stage_id ? stages.find(x => x.id === after.gate_stage_id)?.label : '';
  await event(env, accountId, p.id, 'payment', `${money(pay.amount)} counted to ${inv.number} (${pay.method || pay.source}${pay.reference ? `, ${pay.reference}` : ''}). ${paid ? `Paid in full.${unlocked ? ` ${unlocked} can go ahead.` : ''}` : `${money(balance)} still due.`}${over}`, by);
  const first = p.client_name.split(/\s+/)[0] || p.client_name;
  const told = await tellClient(env, p, s, {
    subject: `Payment received for ${inv.number}`,
    html: `<p>Dear ${esc(p.client_name)},</p><p>Thank you: we received <strong>${esc(money(pay.amount))}</strong> for invoice ${esc(inv.number)} (${esc(inv.label)}). ${paid ? 'It is now paid in full.' : `${esc(money(balance))} is still due on it.`}</p><p>Your receipt is attached. <a href="${esc(portalUrl(origin, p))}">Your project page</a> keeps every receipt.</p><p>${esc(s.company.name)}</p>`,
    waText: `Assalam-o-Alaikum ${first}, we received ${money(pay.amount)} for invoice ${inv.number}. ${paid ? 'It is paid in full, thank you.' : `${money(balance)} is still due.`} Receipt: ${portalUrl(origin, p)}`,
    attachment: { filename: `receipt-${inv.number}.pdf`, bytes: receiptPdf({ invoice: invoiceView(p, after, s), payment: { id: pay.id, amount: pay.amount, receivedOn: pay.received_on || now.slice(0, 10), method: pay.method, reference: pay.reference }, balanceAfter: balance }) },
  }, by, origin);
  await event(env, accountId, p.id, 'receipt', `Receipt for ${money(pay.amount)}. Email: ${told.email}. WhatsApp: ${told.whatsapp}.`, by);
  return { ok: true, paid, number: inv.number };
}

async function openInvoices(env: Env, accountId: string): Promise<(OpenInvoice & { projectId: string })[]> {
  const { results } = await env.DB.prepare("SELECT id, number, project_id, amount - paid_amount AS outstanding FROM crm_site_invoices WHERE account_id = ? AND status IN ('issued', 'part_paid')").bind(accountId).all<{ id: string; number: string; project_id: string; outstanding: number }>();
  return (results ?? []).map(r => ({ id: r.id, number: r.number, outstanding: r.outstanding, projectId: r.project_id }));
}

/* ── Shapes ── */

const projectShape = (p: ProjectRow) => ({
  id: p.id, number: p.number, quoteId: p.quote_id, quoteNumber: p.quote_number, title: p.title, clientName: p.client_name, clientPhone: p.client_phone,
  clientEmail: p.client_email, city: p.city, siteAddress: p.site_address, status: p.status, supervisorEmail: p.supervisor_email,
  contractTotal: p.contract_total, handedOverAt: p.handed_over_at, createdAt: p.created_at, updatedAt: p.updated_at, portalPath: `/c/${p.portal_token}`,
});
const photoShape = (x: PhotoRow) => ({ id: x.id, stageId: x.stage_id, at: x.at, lat: x.lat, lng: x.lng, accuracyM: x.accuracy_m, note: x.note, uploadedBy: x.uploaded_by, notify: x.notify, notifyDetail: x.notify_detail, bytes: x.bytes });
const invoiceShape = (i: InvoiceRow) => ({
  id: i.id, seq: i.seq, number: i.number, label: i.label, pct: i.pct, amount: i.amount, supply: i.supply, service: i.service, supplyTax: i.supply_tax,
  serviceTax: i.service_tax, triggerOn: i.trigger_on, gateStageId: i.gate_stage_id, status: i.status, issuedAt: i.issued_at, dueOn: i.due_on,
  paidAmount: i.paid_amount, paidAt: i.paid_at, reminders: i.reminders, sentVia: i.sent_via, note: i.note,
});
const paymentShape = (x: PaymentRow) => ({
  id: x.id, projectId: x.project_id, invoiceId: x.invoice_id, amount: x.amount, receivedOn: x.received_on, method: x.method, reference: x.reference,
  source: x.source, status: x.status, why: x.why, raw: x.raw, hasFile: !!x.r2_key, payerName: x.payer_name, confirmedBy: x.confirmed_by, confirmedAt: x.confirmed_at, createdAt: x.created_at,
});

async function gate(env: Env, user: SessionUser | null, accountId: string): Promise<Response | null> {
  if (!user) return fail('Sign in again.', 401, { code: 'signed_out' });
  if (!accountId || !/^[\w.:@-]{1,120}$/.test(accountId)) return fail('Name the workspace.', 400);
  const a = await workspaceAccess(env.DB, user, accountId);
  return a.ok ? null : fail(a.message ?? 'That workspace is not yours.', 403, { code: a.code ?? 'not_yours' });
}
const isSupervisor = (user: SessionUser, s: ConstructionSettings, p: ProjectRow | null) => {
  const me = user.email.toLowerCase();
  return (!!p?.supervisor_email && p.supervisor_email === me) || (!!s.site.supervisorEmail && s.site.supervisorEmail === me);
};

/* ── /api/site-projects.php ── */

export async function handleSiteProjects(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const origin = (env.APP_ORIGIN || url.origin).replace(/\/$/, '');
  const qa = url.searchParams.get('action') ?? '';

  /* Files and PDFs, with the session in the Authorization header. */
  if (req.method === 'GET') {
    const user = await userFromToken(env.DB, bearer(req, url));
    const accountId = clip(url.searchParams.get('accountId'), 120);
    const denied = await gate(env, user, accountId);
    if (denied || !user) return denied ?? fail('Sign in again.', 401);
    const id = clip(url.searchParams.get('id'), 40);
    if (qa === 'file') {
      const ph = await env.DB.prepare('SELECT r2_key, mime, id FROM crm_site_photos WHERE id = ? AND account_id = ?').bind(id, accountId).first<{ r2_key: string; mime: string; id: string }>()
        ?? (user.role === 'agency' ? await env.DB.prepare("SELECT r2_key, mime, id FROM crm_site_payments WHERE id = ? AND account_id = ? AND r2_key != ''").bind(id, accountId).first<{ r2_key: string; mime: string; id: string }>() : null);
      if (!ph || !env.VIDEO) return fail('That file is not in this workspace.', 404, { code: 'not_found' });
      const obj = await env.VIDEO.get(ph.r2_key);
      if (!obj) return fail('That file is missing from storage.', 404, { code: 'not_found' });
      return fileResponse(obj.body, ph.mime, `${ph.id}.${ph.mime === 'application/pdf' ? 'pdf' : ph.mime === 'image/png' ? 'png' : 'jpg'}`, ph.mime !== 'application/pdf');
    }
    if (qa === 'invoice_pdf' || qa === 'receipt_pdf') {
      if (user.role !== 'agency') return fail('Only the business sees invoices.', 403, { code: 'not_allowed' });
      const s = await loadSettings(env, accountId);
      const pay = qa === 'receipt_pdf' ? await env.DB.prepare("SELECT * FROM crm_site_payments WHERE id = ? AND account_id = ? AND status = 'matched'").bind(id, accountId).first<PaymentRow>() : null;
      const inv = await env.DB.prepare("SELECT * FROM crm_site_invoices WHERE id = ? AND account_id = ? AND number != ''").bind(pay ? pay.invoice_id : id, accountId).first<InvoiceRow>();
      const p = inv ? await env.DB.prepare('SELECT * FROM crm_site_projects WHERE id = ? AND account_id = ?').bind(inv.project_id, accountId).first<ProjectRow>() : null;
      if (!inv || !p || (qa === 'receipt_pdf' && !pay)) return fail('That document is not in this workspace.', 404, { code: 'not_found' });
      if (pay) return fileResponse(receiptPdf({ invoice: invoiceView(p, inv, s), payment: { id: pay.id, amount: pay.amount, receivedOn: pay.received_on || pay.confirmed_at.slice(0, 10), method: pay.method, reference: pay.reference }, balanceAfter: Math.max(0, inv.amount - inv.paid_amount) }), 'application/pdf', `receipt-${inv.number}.pdf`);
      return fileResponse(invoicePdf(invoiceView(p, inv, s)), 'application/pdf', `${inv.number}.pdf`);
    }
    return fail('Unknown action.', 400);
  }

  /* A site photo, as the raw body (no base64: a phone on mobile data pays for every byte). */
  if (qa === 'photo') {
    const field = 'sp.photo';
    const user = await userFromToken(env.DB, bearer(req, url));
    const accountId = clip(url.searchParams.get('accountId'), 120);
    const denied = await gate(env, user, accountId);
    if (denied || !user) return denied ?? fail('Sign in again.', 401);
    const p = await env.DB.prepare('SELECT * FROM crm_site_projects WHERE id = ? AND account_id = ?').bind(clip(url.searchParams.get('project'), 40), accountId).first<ProjectRow>();
    if (!p) return fail('That project is not in this workspace.', 404, { code: 'not_found' });
    const s = await loadSettings(env, accountId);
    if (user.role !== 'agency' && !isSupervisor(user, s, p)) return fail('Only the business or the site supervisor adds photos.', 403, { code: 'not_allowed' });
    const st = await env.DB.prepare('SELECT * FROM crm_site_stages WHERE id = ? AND account_id = ? AND project_id = ?').bind(clip(url.searchParams.get('stage'), 40), accountId, p.id).first<StageRow>();
    if (!st) return fail('Choose the stage the photo is for.', 200, { field });
    if (p.status !== 'active') return fail('This project is not active, so photos are not being added.', 200, { field });
    if (!env.VIDEO) return fail('Keeping photos needs file storage, which is not switched on for this install yet.', 200, { field, code: 'no_storage' });
    const v = await rateLimit(env, { what: 'site-photo', who: accountId, max: 300, windowSeconds: 3600 });
    if (!v.allowed) return fail('Too many photos in the last hour — try again later.', 429, { field });
    if (Number(req.headers.get('Content-Length') ?? '0') > PHOTO_MAX_BYTES) return fail('That photo is over 8 MB.', 200, { field });
    const buf = new Uint8Array(await req.arrayBuffer());
    if (!buf.length || buf.length > PHOTO_MAX_BYTES) return fail(buf.length ? 'That photo is over 8 MB.' : 'That photo is empty.', 200, { field });
    const mime = sniffImage(buf, false);
    if (!mime) return fail('Upload a JPEG or PNG photo.', 200, { field });
    const num = (k: string, lo: number, hi: number) => { const raw = url.searchParams.get(k); if (raw === null || raw === '') return null; const n = Number(raw); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
    const lat = num('lat', -90, 90), lng = num('lng', -180, 180);
    const both = lat !== null && lng !== null;
    const id = rid('ph');
    const key = `construction/${accountId}/site/${p.id}/${id}`;
    await env.VIDEO.put(key, buf, { httpMetadata: { contentType: mime } });
    await env.DB.prepare('INSERT INTO crm_site_photos (id, account_id, project_id, stage_id, r2_key, mime, bytes, lat, lng, accuracy_m, note, uploaded_by, at, notify) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, accountId, p.id, st.id, key, mime, buf.length, both ? lat : null, both ? lng : null, both ? num('acc', 0, 100000) : null, clip(url.searchParams.get('note'), 300), user.email, nowIso(), 'queued').run();
    await env.DB.prepare('UPDATE crm_site_projects SET updated_at = ? WHERE id = ? AND account_id = ?').bind(nowIso(), p.id, accountId).run();
    return json({ success: true, id, located: both });
  }

  const d = await body<Rec>(req);
  const action = String(d.action ?? '');
  const user = await userFromToken(env.DB, d.token as string | undefined);
  const accountId = clip(d.accountId, 120);
  const denied = await gate(env, user, accountId);
  if (denied || !user) return denied ?? fail('Sign in again.', 401);
  const canEdit = user.role === 'agency';
  const id = clip(d.id, 40);
  const s = await loadSettings(env, accountId);
  const loadP = (pid: string) => env.DB.prepare('SELECT * FROM crm_site_projects WHERE id = ? AND account_id = ?').bind(pid, accountId).first<ProjectRow>();
  const businessOnly = () => fail('Only the business can do that.', 403, { code: 'not_allowed' });

  if (action === 'list') {
    const { results } = await env.DB.prepare(
      `SELECT p.*, (SELECT COUNT(*) FROM crm_site_stages x WHERE x.account_id = p.account_id AND x.project_id = p.id) AS stages_total,
         (SELECT COUNT(*) FROM crm_site_stages x WHERE x.account_id = p.account_id AND x.project_id = p.id AND x.status = 'done') AS stages_done,
         (SELECT label FROM crm_site_stages x WHERE x.account_id = p.account_id AND x.project_id = p.id AND x.status != 'done' ORDER BY position LIMIT 1) AS current_stage,
         (SELECT COALESCE(SUM(amount - paid_amount), 0) FROM crm_site_invoices i WHERE i.account_id = p.account_id AND i.project_id = p.id AND i.status IN ('issued', 'part_paid')) AS outstanding
       FROM crm_site_projects p WHERE p.account_id = ? ORDER BY p.updated_at DESC LIMIT 300`,
    ).bind(accountId).all<ProjectRow & { stages_total: number; stages_done: number; current_stage: string | null; outstanding: number }>();
    /* Quotes accepted with no project yet (made before Release 5, or a failed start) — the business can start one. */
    const waiting = canEdit ? (await env.DB.prepare("SELECT q.id, q.number, q.client_name AS clientName, q.total, q.accepted_at AS acceptedAt FROM crm_quotes q WHERE q.account_id = ? AND q.status = 'accepted' AND NOT EXISTS (SELECT 1 FROM crm_site_projects p WHERE p.account_id = q.account_id AND p.quote_number = q.number) ORDER BY q.accepted_at DESC LIMIT 50").bind(accountId).all()).results ?? [] : [];
    return json({
      success: true, canEdit, isSupervisor: isSupervisor(user, s, null),
      projects: (results ?? []).map(p => ({ ...projectShape(p), stagesTotal: p.stages_total, stagesDone: p.stages_done, currentStage: p.current_stage ?? '', ...(canEdit ? { outstanding: p.outstanding } : {}) })),
      waiting,
    });
  }

  if (action === 'create') {
    if (!canEdit) return businessOnly();
    const r = await createProjectFromQuote(env, accountId, clip(d.quoteId, 40), user.email, origin);
    return r.ok ? json({ success: true, id: r.id, created: r.created, notes: r.notes }) : fail(r.error, 200, { field: 'sp.quote' });
  }

  if (action === 'payments') {
    if (!canEdit) return businessOnly();
    const { results } = await env.DB.prepare("SELECT * FROM crm_site_payments WHERE account_id = ? AND status IN ('suggested', 'unmatched') ORDER BY created_at DESC LIMIT 300").bind(accountId).all<PaymentRow>();
    const open = await openInvoices(env, accountId);
    const { results: projects } = await env.DB.prepare('SELECT id, number, title, client_name AS clientName FROM crm_site_projects WHERE account_id = ?').bind(accountId).all();
    return json({ success: true, payments: (results ?? []).map(paymentShape), open, projects: projects ?? [] });
  }

  if (action === 'statement') {
    if (!canEdit) return businessOnly();
    const csv = String(d.csv ?? '');
    if (!csv.trim()) return fail('Choose the statement file (CSV) first.', 200, { field: 'sp.statement' });
    if (csv.length > 2_000_000) return fail('That statement is too large. Upload a shorter period.', 200, { field: 'sp.statement' });
    const parsed = await parseStatement(csv);
    if (!parsed.ok) return fail(parsed.error, 200, { field: 'sp.statement' });
    let open = await openInvoices(env, accountId);
    const tally = { lines: parsed.lines.length, already: 0, applied: 0, suggested: 0, unmatched: 0, debitsSkipped: parsed.skipped };
    for (const l of parsed.lines) {
      const match = matchPayment(l.amount, l.description, open);
      const pid = rid('pm');
      const ins = await env.DB.prepare(
        `INSERT OR IGNORE INTO crm_site_payments (id, account_id, project_id, invoice_id, amount, received_on, method, reference, source, status, why, line_hash, raw, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'Bank transfer', ?, 'statement', ?, ?, ?, ?, ?, ?)`,
      ).bind(pid, accountId, match ? open.find(o => o.id === match.invoiceId)?.projectId ?? '' : '', match?.invoiceId ?? '', l.amount, DAY.test(l.date) ? l.date : '', l.description.slice(0, 120),
        match ? 'suggested' : 'unmatched', match?.why ?? '', l.hash, `${l.date} · ${l.description} · ${l.amount}`, user.email, nowIso()).run();
      if (!ins.meta?.changes) { tally.already++; continue; }
      if (match?.sure) {
        const a = await applyPayment(env, accountId, pid, match.invoiceId, 'statement match', origin);
        if (a.ok) { tally.applied++; open = await openInvoices(env, accountId); continue; }
      }
      if (match) tally.suggested++; else tally.unmatched++;
    }
    return json({ success: true, ...tally });
  }

  if (action === 'pay_confirm' || action === 'pay_reject') {
    if (!canEdit) return businessOnly();
    const pay = await env.DB.prepare('SELECT * FROM crm_site_payments WHERE id = ? AND account_id = ?').bind(id, accountId).first<PaymentRow>();
    if (!pay) return fail('That payment is not in this workspace.', 404, { code: 'not_found' });
    if (action === 'pay_reject') {
      const r = await env.DB.prepare("UPDATE crm_site_payments SET status = 'rejected', confirmed_by = ?, confirmed_at = ? WHERE id = ? AND account_id = ? AND status IN ('suggested', 'unmatched')").bind(user.email, nowIso(), id, accountId).run();
      if (!r.meta?.changes) return fail('That payment has already been placed or rejected.');
      if (pay.project_id) await event(env, accountId, pay.project_id, 'payment_rejected', `${money(pay.amount)} (${pay.source}) set aside: ${clip(d.reason, 200) || 'not this invoice'}.`, user.email);
      return json({ success: true });
    }
    const invoiceId = clip(d.invoiceId, 40) || pay.invoice_id;
    if (!invoiceId) return fail('Choose the invoice this payment is for.', 200, { field: 'sp.payInvoice' });
    const r = await applyPayment(env, accountId, id, invoiceId, user.email, origin);
    return r.ok ? json({ success: true, paid: r.paid, number: r.number }) : fail(r.error, 200, { field: 'sp.payInvoice' });
  }

  /* Everything below is about one project. */
  const p = await loadP(id);
  if (!p) return fail('That project is not in this workspace.', 404, { code: 'not_found' });
  const sup = isSupervisor(user, s, p);

  if (action === 'get') {
    const [stages, invoices, photos, events, payments] = await Promise.all([
      stagesOf(env, accountId, p.id), invoicesOf(env, accountId, p.id),
      env.DB.prepare('SELECT * FROM crm_site_photos WHERE account_id = ? AND project_id = ? ORDER BY at DESC LIMIT 500').bind(accountId, p.id).all<PhotoRow>(),
      env.DB.prepare('SELECT kind, detail, by_who AS byWho, at FROM crm_site_events WHERE account_id = ? AND project_id = ? ORDER BY at DESC LIMIT 150').bind(accountId, p.id).all(),
      canEdit ? env.DB.prepare('SELECT * FROM crm_site_payments WHERE account_id = ? AND project_id = ? ORDER BY created_at DESC').bind(accountId, p.id).all<PaymentRow>() : Promise.resolve({ results: [] as PaymentRow[] }),
    ]);
    const g = gates(stages, invoices);
    return json({
      success: true, canEdit, isSupervisor: sup, stopWhenUnpaid: s.site.stopWhenUnpaid, canInvoice: !!s.company.name && hasPaymentDetails(s.payment),
      project: projectShape(p),
      stages: stages.map(x => {
        const b = blockingInvoice(x.position, g, s.site.stopWhenUnpaid);
        return { id: x.id, position: x.position, label: x.label, status: x.status, startedAt: x.started_at, doneAt: x.done_at, doneBy: x.done_by, note: x.note, waitingFor: b && x.status !== 'done' ? (canEdit ? `${b.number} (${money(b.amount - b.paidAmount)} due)` : 'a payment') : '' };
      }),
      photos: (photos.results ?? []).map(photoShape),
      /* A supervisor reads the work, never the money: invoice, payment and reminder lines name amounts. */
      events: canEdit ? events.results ?? [] : (events.results ?? []).filter(x => ['stage', 'stages', 'status', 'handed_over'].includes(String((x as Rec).kind))),
      me: user.email.toLowerCase(),
      ...(canEdit ? { invoices: invoices.map(invoiceShape), payments: (payments.results ?? []).map(paymentShape) } : {}),
    });
  }

  if (action === 'save') {
    if (!canEdit) return businessOnly();
    const email = clip(d.clientEmail ?? p.client_email, 200).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('That email address does not look right.', 200, { field: 'sp.clientEmail' });
    const phone = clip(d.clientPhone ?? p.client_phone, 40);
    if (phone && waDigits(phone).length < 8) return fail('Give the WhatsApp number with its country code, such as +92 300 1234567.', 200, { field: 'sp.clientPhone' });
    const supEmail = clip(d.supervisorEmail ?? p.supervisor_email, 200).toLowerCase();
    if (supEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supEmail)) return fail('The supervisor’s email does not look right.', 200, { field: 'sp.supervisor' });
    const status = ['active', 'on_hold', 'cancelled'].includes(String(d.status)) ? String(d.status) : p.status;
    await env.DB.prepare('UPDATE crm_site_projects SET title = ?, client_name = ?, client_phone = ?, client_email = ?, site_address = ?, supervisor_email = ?, status = ?, updated_at = ? WHERE id = ? AND account_id = ?')
      .bind(clip(d.title ?? p.title, 160) || p.title, clip(d.clientName ?? p.client_name, 120) || p.client_name, phone, email, clip(d.siteAddress ?? p.site_address, 400), supEmail,
        p.status === 'handed_over' ? p.status : status, nowIso(), p.id, accountId).run();
    if (status !== p.status && p.status !== 'handed_over') await event(env, accountId, p.id, 'status', `Project ${status.replace('_', ' ')}.`, user.email);
    return json({ success: true });
  }

  if (action === 'stages_save') {
    if (!canEdit) return businessOnly();
    const stages = await stagesOf(env, accountId, p.id);
    const invoices = await invoicesOf(env, accountId, p.id);
    const want = (Array.isArray(d.stages) ? d.stages : []).slice(0, 30).map(x => ({ id: clip((x as Rec)?.id, 40), label: clip((x as Rec)?.label, 80) }));
    if (!want.length || want.some(x => !x.label)) return fail('Name every stage.', 200, { field: 'sp.stages' });
    const byId = new Map(stages.map(x => [x.id, x]));
    if (want.some(x => x.id && !byId.has(x.id))) return fail('A stage in that list is not part of this project.', 200, { field: 'sp.stages' });
    const kept = new Set(want.map(x => x.id).filter(Boolean));
    for (const x of stages) {
      if (kept.has(x.id)) continue;
      if (x.status !== 'pending') return fail(`${x.label} has started, so it stays.`, 200, { field: 'sp.stages' });
      if (invoices.some(i => i.status !== 'void' && (i.trigger_on === x.id || i.gate_stage_id === x.id))) return fail(`An invoice is raised at or held by ${x.label}. Change that first.`, 200, { field: 'sp.stages' });
    }
    const now = nowIso();
    const stmts = stages.filter(x => !kept.has(x.id)).map(x => env.DB.prepare('DELETE FROM crm_site_stages WHERE id = ? AND account_id = ?').bind(x.id, accountId));
    want.forEach((x, i) => {
      stmts.push(x.id
        ? env.DB.prepare('UPDATE crm_site_stages SET position = ?, label = ?, updated_at = ? WHERE id = ? AND account_id = ? AND project_id = ?').bind(i, x.label, now, x.id, accountId, p.id)
        : env.DB.prepare("INSERT INTO crm_site_stages (id, account_id, project_id, position, label, status, updated_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)").bind(rid('st'), accountId, p.id, i, x.label, now));
    });
    await env.DB.batch(stmts);
    await event(env, accountId, p.id, 'stages', `Stages: ${want.map(x => x.label).join(', ')}.`, user.email);
    return json({ success: true });
  }

  if (action === 'stage_start' || action === 'stage_done' || action === 'stage_reopen') {
    if (!canEdit && !sup) return fail('Only the business or the site supervisor moves stages.', 403, { code: 'not_allowed' });
    if (p.status !== 'active' && action !== 'stage_reopen') return fail(`This project is ${p.status.replace('_', ' ')}, so stages do not move.`, 200, { field: 'sp.stage' });
    const stages = await stagesOf(env, accountId, p.id);
    const st = stages.find(x => x.id === clip(d.stageId, 40));
    if (!st) return fail('That stage is not part of this project.', 404, { code: 'not_found' });
    const now = nowIso();
    if (action === 'stage_reopen') {
      if (!canEdit) return businessOnly();
      if (st.status !== 'done') return fail('Only a finished stage can be reopened.', 200, { field: 'sp.stage' });
      await env.DB.prepare("UPDATE crm_site_stages SET status = 'in_progress', done_at = '', done_by = '', updated_at = ? WHERE id = ? AND account_id = ?").bind(now, st.id, accountId).run();
      if (p.status === 'handed_over') await env.DB.prepare("UPDATE crm_site_projects SET status = 'active', handed_over_at = '', updated_at = ? WHERE id = ? AND account_id = ?").bind(now, p.id, accountId).run();
      await event(env, accountId, p.id, 'stage', `${st.label} reopened: ${clip(d.note, 300) || 'no reason given'}.`, user.email);
      return json({ success: true });
    }
    if (st.status === 'done') return fail(`${st.label} is already done.`, 200, { field: 'sp.stage' });
    const b = blockingInvoice(st.position, gates(stages, await invoicesOf(env, accountId, p.id)), s.site.stopWhenUnpaid);
    if (b) return fail(canEdit ? `${st.label} waits for payment of ${b.number} (${money(b.amount - b.paidAmount)} due). Record the payment, or turn off the stop rule in Construction settings.` : `${st.label} is on hold until the client pays the current invoice. The office will tell you when it is paid.`, 200, { field: 'sp.stage', code: 'unpaid' });
    const note = clip(d.note, 1000);
    if (action === 'stage_start') {
      if (st.status === 'in_progress') return json({ success: true });
      await env.DB.prepare("UPDATE crm_site_stages SET status = 'in_progress', started_at = ?, note = CASE WHEN ? != '' THEN ? ELSE note END, updated_at = ? WHERE id = ? AND account_id = ? AND status = 'pending'").bind(now, note, note, now, st.id, accountId).run();
      await event(env, accountId, p.id, 'stage', `${st.label} started.`, user.email);
      return json({ success: true });
    }
    const upd = await env.DB.prepare("UPDATE crm_site_stages SET status = 'done', started_at = CASE WHEN started_at = '' THEN ? ELSE started_at END, done_at = ?, done_by = ?, note = CASE WHEN ? != '' THEN ? ELSE note END, updated_at = ? WHERE id = ? AND account_id = ? AND status != 'done'")
      .bind(now, now, user.email, note, note, now, st.id, accountId).run();
    if (!upd.meta?.changes) return fail(`${st.label} is already done.`, 200, { field: 'sp.stage' });
    await event(env, accountId, p.id, 'stage', `${st.label} done${note ? `: ${note}` : ''}.`, user.email);
    const allDone = stages.every(x => x.id === st.id || x.status === 'done');
    if (allDone) {
      await env.DB.prepare("UPDATE crm_site_projects SET status = 'handed_over', handed_over_at = ?, updated_at = ? WHERE id = ? AND account_id = ?").bind(now, now, p.id, accountId).run();
      await event(env, accountId, p.id, 'handed_over', 'Every stage is done: the project is handed over.', user.email);
    }
    /* The client hears now, with this stage's photos not yet sent; the cron sends any uploaded later. */
    const { results: pics } = await env.DB.prepare("SELECT * FROM crm_site_photos WHERE account_id = ? AND project_id = ? AND stage_id = ? AND notify = 'queued' ORDER BY at DESC LIMIT 5").bind(accountId, p.id, st.id).all<PhotoRow>();
    const next = stages.find(x => x.position > st.position && x.status !== 'done');
    const first = p.client_name.split(/\s+/)[0] || p.client_name;
    const told = await tellClient(env, p, s, {
      subject: `${p.title}: ${st.label} is complete`,
      html: `<p>Dear ${esc(p.client_name)},</p><p><strong>${esc(st.label)}</strong> is complete on ${esc(p.title)}${note ? `: ${esc(note)}` : '.'}${next ? ` Next: ${esc(next.label)}.` : ' Every stage is now done.'}</p><p><a href="${esc(portalUrl(origin, p))}">See the photos and progress</a></p><p>${esc(s.company.name)}</p>`,
      waText: `Assalam-o-Alaikum ${first}, ${st.label} is complete on ${p.title}.${next ? ` Next: ${next.label}.` : ' Every stage is now done.'} Photos and progress: ${portalUrl(origin, p)}`,
      images: (pics ?? []).map(ph => ({ url: photoUrl(origin, p, ph.id), caption: caption(st.label, ph) })),
    }, user.email, origin);
    if (pics?.length) await env.DB.batch(pics.map(ph => env.DB.prepare("UPDATE crm_site_photos SET notify = ?, notify_detail = ? WHERE id = ? AND account_id = ? AND notify = 'queued'").bind(told.any ? 'sent' : 'not_sent', `${told.whatsapp}; email ${told.email}`.slice(0, 300), ph.id, accountId)));
    await env.DB.prepare('UPDATE crm_site_projects SET last_client_update_at = ?, updated_at = ? WHERE id = ? AND account_id = ?').bind(now, now, p.id, accountId).run();
    await event(env, accountId, p.id, 'client_update', `${st.label} update. Email: ${told.email}. WhatsApp: ${told.whatsapp}.`, user.email);
    const raised = await raiseFor(env, p, st.id, s, user.email, origin);
    return json({ success: true, handedOver: allDone, told, invoices: raised });
  }

  if (action === 'photo_delete') {
    const ph = await env.DB.prepare('SELECT * FROM crm_site_photos WHERE id = ? AND account_id = ? AND project_id = ?').bind(clip(d.photoId, 40), accountId, p.id).first<PhotoRow>();
    if (!ph) return fail('That photo is not in this project.', 404, { code: 'not_found' });
    if (!canEdit && !(sup && ph.uploaded_by === user.email)) return fail('Only the business, or whoever took it, removes a photo.', 403, { code: 'not_allowed' });
    await env.DB.prepare('DELETE FROM crm_site_photos WHERE id = ? AND account_id = ?').bind(ph.id, accountId).run();
    if (env.VIDEO) await env.VIDEO.delete(ph.r2_key).catch(() => undefined);
    return json({ success: true });
  }

  /* ── Money: the business only ── */
  if (!canEdit) return businessOnly();

  if (action === 'billing_save') {
    const stages = await stagesOf(env, accountId, p.id);
    const ids = new Set(stages.map(x => x.id));
    const want = (d.triggers && typeof d.triggers === 'object' ? d.triggers : {}) as Rec;
    const invoices = await invoicesOf(env, accountId, p.id);
    const stmts = [];
    for (const [invId, raw] of Object.entries(want)) {
      const inv = invoices.find(i => i.id === invId);
      if (!inv) return fail('An invoice in that list is not part of this project.', 200, { field: 'sp.billing' });
      const t = clip(raw, 40);
      if (t && t !== 'start' && !ids.has(t)) return fail('Choose a stage of this project.', 200, { field: 'sp.billing' });
      if (inv.status !== 'scheduled') continue;
      stmts.push(env.DB.prepare('UPDATE crm_site_invoices SET trigger_on = ?, updated_at = ? WHERE id = ? AND account_id = ?').bind(t, nowIso(), inv.id, accountId));
    }
    if (stmts.length) await env.DB.batch(stmts);
    return json({ success: true });
  }

  if (action === 'issue' || action === 'void') {
    const inv = await env.DB.prepare('SELECT * FROM crm_site_invoices WHERE id = ? AND account_id = ? AND project_id = ?').bind(clip(d.invoiceId, 40), accountId, p.id).first<InvoiceRow>();
    if (!inv) return fail('That invoice is not part of this project.', 404, { code: 'not_found' });
    if (action === 'issue') {
      const r = await issueInvoice(env, p, inv, s, user.email, origin);
      return r.ok ? json({ success: true, number: r.number, told: r.told }) : fail(r.error, 200, { field: r.field ?? 'sp.issue' });
    }
    if (inv.status !== 'issued' || inv.paid_amount > 0) return fail('Only an issued invoice with nothing paid on it can be cancelled.', 200, { field: 'sp.issue' });
    const now = nowIso();
    const r = await env.DB.prepare("UPDATE crm_site_invoices SET status = 'void', gate_stage_id = '', updated_at = ? WHERE id = ? AND account_id = ? AND status = 'issued' AND paid_amount = 0").bind(now, inv.id, accountId).run();
    if (!r.meta?.changes) return fail('That invoice changed a moment ago. Reload it.');
    /* The milestone is still owed: a fresh, unissued copy takes its place. */
    await env.DB.prepare(
      `INSERT INTO crm_site_invoices (id, account_id, project_id, seq, label, pct, amount, supply, service, supply_tax, service_tax, supply_tax_pct, service_tax_pct, service_province, trigger_on, created_at, updated_at)
       SELECT ?, account_id, project_id, seq, label, pct, amount, supply, service, supply_tax, service_tax, supply_tax_pct, service_tax_pct, service_province, trigger_on, ?, ? FROM crm_site_invoices WHERE id = ? AND account_id = ?`,
    ).bind(rid('in'), now, now, inv.id, accountId).run();
    await event(env, accountId, p.id, 'invoice_void', `${inv.number} cancelled: ${clip(d.reason, 200) || 'no reason given'}. The milestone waits to be issued again.`, user.email);
    return json({ success: true });
  }

  if (action === 'pay_record') {
    const inv = await env.DB.prepare('SELECT * FROM crm_site_invoices WHERE id = ? AND account_id = ? AND project_id = ?').bind(clip(d.invoiceId, 40), accountId, p.id).first<InvoiceRow>();
    if (!inv) return fail('Choose the invoice this payment is for.', 200, { field: 'sp.payInvoice' });
    const amount = Math.round(Number(d.amount));
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) return fail('Give the amount received, in rupees.', 200, { field: 'sp.payAmount' });
    const on = clip(d.receivedOn, 10);
    if (!DAY.test(on) || on > today()) return fail('Give the date the money arrived (not a future date).', 200, { field: 'sp.payDate' });
    const method = ['Bank transfer', 'Raast', 'Cheque', 'Cash', 'Wallet'].includes(String(d.method)) ? String(d.method) : 'Bank transfer';
    const pid = rid('pm');
    await env.DB.prepare("INSERT INTO crm_site_payments (id, account_id, project_id, invoice_id, amount, received_on, method, reference, source, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', 'suggested', ?, ?)")
      .bind(pid, accountId, p.id, inv.id, amount, on, method, clip(d.reference, 120), user.email, nowIso()).run();
    const r = await applyPayment(env, accountId, pid, inv.id, user.email, origin);
    if (!r.ok) { await env.DB.prepare('DELETE FROM crm_site_payments WHERE id = ? AND account_id = ?').bind(pid, accountId).run(); return fail(r.error, 200, { field: 'sp.payInvoice' }); }
    return json({ success: true, paid: r.paid, number: r.number });
  }

  return fail('Unknown action.', 400);
}

/* ── The cron: photo updates, invoice reminders, the weekly update ── */

/**
 * Runs every five minutes (index.ts, after campaign sends). Never throws.
 * - Photos queued since the last run go to the client (the spec: on the
 *   portal at once, on WhatsApp within five minutes).
 * - Reminders on the due date, three and seven days after (spec), once each;
 *   a missed run sends only the latest one due.
 * - A weekly progress note to a client who has heard nothing for seven days.
 */
export async function runSiteWork(env: Env): Promise<{ photos: number; reminders: number; weekly: number; notes: string[] }> {
  const out = { photos: 0, reminders: 0, weekly: 0, notes: [] as string[] };
  const origin = (env.APP_ORIGIN || '').replace(/\/$/, '');
  if (!origin) { out.notes.push('APP_ORIGIN is not set, so no links can be sent'); return out; }
  try {
    const { results: queued } = await env.DB.prepare(
      "SELECT ph.* FROM crm_site_photos ph JOIN crm_site_projects p ON p.id = ph.project_id AND p.account_id = ph.account_id WHERE ph.notify = 'queued' AND p.status IN ('active', 'handed_over') ORDER BY ph.at LIMIT 60",
    ).all<PhotoRow>();
    const byProject = new Map<string, PhotoRow[]>();
    for (const ph of queued ?? []) byProject.set(`${ph.account_id}|${ph.project_id}`, [...(byProject.get(`${ph.account_id}|${ph.project_id}`) ?? []), ph]);
    for (const [key, pics] of [...byProject].slice(0, 10)) {
      const [accountId, projectId] = key.split('|');
      const p = await env.DB.prepare('SELECT * FROM crm_site_projects WHERE id = ? AND account_id = ?').bind(projectId, accountId).first<ProjectRow>();
      if (!p) continue;
      const s = await loadSettings(env, accountId);
      const stages = new Map((await stagesOf(env, accountId, projectId)).map(x => [x.id, x.label]));
      const batch = pics.slice(0, 5);
      const first = p.client_name.split(/\s+/)[0] || p.client_name;
      const where = [...new Set(batch.map(ph => stages.get(ph.stage_id) ?? ''))].filter(Boolean).join(', ');
      const told = await tellClient(env, p, s, {
        subject: `${p.title}: new photos from site`,
        html: `<p>Dear ${esc(p.client_name)},</p><p>${batch.length} new photo${batch.length === 1 ? '' : 's'} from site (${esc(where)}).</p><p><a href="${esc(portalUrl(origin, p))}">See them on your project page</a></p><p>${esc(s.company.name)}</p>`,
        waText: `Assalam-o-Alaikum ${first}, new photos from site on ${p.title} (${where}). All progress: ${portalUrl(origin, p)}`,
        images: batch.map(ph => ({ url: photoUrl(origin, p, ph.id), caption: caption(stages.get(ph.stage_id) ?? '', ph) })),
      }, 'site updates', origin);
      await env.DB.batch(batch.map(ph => env.DB.prepare("UPDATE crm_site_photos SET notify = ?, notify_detail = ? WHERE id = ? AND account_id = ? AND notify = 'queued'").bind(told.any ? 'sent' : 'not_sent', `${told.whatsapp}; email ${told.email}`.slice(0, 300), ph.id, accountId)));
      await env.DB.prepare('UPDATE crm_site_projects SET last_client_update_at = ? WHERE id = ? AND account_id = ?').bind(nowIso(), p.id, accountId).run();
      await event(env, accountId, p.id, 'client_update', `${batch.length} photo${batch.length === 1 ? '' : 's'}. Email: ${told.email}. WhatsApp: ${told.whatsapp}.`, 'site updates');
      out.photos += batch.length;
    }

    const t = today();
    const { results: due } = await env.DB.prepare("SELECT * FROM crm_site_invoices WHERE status IN ('issued', 'part_paid') AND due_on != '' AND due_on <= ? AND reminders < 3 ORDER BY due_on LIMIT 25").bind(t).all<InvoiceRow>();
    for (const inv of due ?? []) {
      const level = t >= addDays(inv.due_on, 7) ? 3 : t >= addDays(inv.due_on, 3) ? 2 : 1;
      if (inv.reminders >= level) continue;
      /* Claim the reminder first, so two overlapping runs send it once. */
      const claim = await env.DB.prepare('UPDATE crm_site_invoices SET reminders = ?, last_reminder_at = ? WHERE id = ? AND account_id = ? AND reminders = ?').bind(level, nowIso(), inv.id, inv.account_id, inv.reminders).run();
      if (!claim.meta?.changes) continue;
      const p = await env.DB.prepare('SELECT * FROM crm_site_projects WHERE id = ? AND account_id = ?').bind(inv.project_id, inv.account_id).first<ProjectRow>();
      if (!p || p.status === 'cancelled') continue;
      const s = await loadSettings(env, inv.account_id);
      const gateLabel = inv.gate_stage_id ? (await env.DB.prepare('SELECT label FROM crm_site_stages WHERE id = ? AND account_id = ?').bind(inv.gate_stage_id, inv.account_id).first<{ label: string }>())?.label ?? '' : '';
      const left = money(inv.amount - inv.paid_amount);
      const when = level === 1 ? 'is due today' : `was due on ${inv.due_on}`;
      const hold = s.site.stopWhenUnpaid && gateLabel ? ` Work on ${gateLabel} is on hold until it is paid.` : '';
      const first = p.client_name.split(/\s+/)[0] || p.client_name;
      const told = await tellClient(env, p, s, {
        subject: `Reminder: invoice ${inv.number} ${when}`,
        html: `<p>Dear ${esc(p.client_name)},</p><p>Invoice <strong>${esc(inv.number)}</strong> (${esc(inv.label)}) ${esc(when)}: <strong>${esc(left)}</strong>.${esc(hold)}</p><p>If you have paid, send us the receipt from <a href="${esc(portalUrl(origin, p))}">your project page</a> and we will match it.</p><p>${esc(s.company.name)}</p>`,
        waText: `Assalam-o-Alaikum ${first}, invoice ${inv.number} ${when}: ${left}.${hold} Paid already? Send the receipt here: ${portalUrl(origin, p)}`,
      }, 'payment reminders', origin);
      await event(env, inv.account_id, p.id, 'reminder', `Reminder ${level} of 3 for ${inv.number}. Email: ${told.email}. WhatsApp: ${told.whatsapp}.`, 'payment reminders');
      out.reminders++;
    }

    const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString();
    const { results: quiet } = await env.DB.prepare("SELECT * FROM crm_site_projects WHERE status = 'active' AND created_at < ? AND (last_client_update_at = '' OR last_client_update_at < ?) LIMIT 10").bind(weekAgo, weekAgo).all<ProjectRow>();
    for (const p of quiet ?? []) {
      await env.DB.prepare('UPDATE crm_site_projects SET last_client_update_at = ? WHERE id = ? AND account_id = ?').bind(nowIso(), p.id, p.account_id).run();
      const s = await loadSettings(env, p.account_id);
      const stages = await stagesOf(env, p.account_id, p.id);
      const done = stages.filter(x => x.status === 'done').length;
      const now = stages.find(x => x.status !== 'done');
      const first = p.client_name.split(/\s+/)[0] || p.client_name;
      const line = `${done} of ${stages.length} stages done${now ? `; now on ${now.label}` : ''}.`;
      const told = await tellClient(env, p, s, {
        subject: `${p.title}: this week`, html: `<p>Dear ${esc(p.client_name)},</p><p>${esc(line)}</p><p><a href="${esc(portalUrl(origin, p))}">Your project page</a></p><p>${esc(s.company.name)}</p>`,
        waText: `Assalam-o-Alaikum ${first}, your weekly update on ${p.title}: ${line} ${portalUrl(origin, p)}`,
      }, 'weekly update', origin);
      await event(env, p.account_id, p.id, 'client_update', `Weekly update. Email: ${told.email}. WhatsApp: ${told.whatsapp}.`, 'weekly update');
      out.weekly++;
    }
  } catch (e) {
    out.notes.push(String(e).slice(0, 300));
  }
  return out;
}

/* ── /api/site-portal.php — the client's link ── */

const ipOf = (req: Request) => req.headers.get('CF-Connecting-IP') ?? '';

export async function handleSitePortal(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const token = clip(url.searchParams.get('t'), 40).toLowerCase();
  const gone = () => fail('This project link is not valid, or the project has been withdrawn.', 404, { code: 'not_found' });
  if (!TOKEN.test(token)) return gone();
  const p = await env.DB.prepare("SELECT * FROM crm_site_projects WHERE portal_token = ? AND status != 'cancelled'").bind(token).first<ProjectRow>();
  if (!p) return gone();
  const acct = p.account_id;

  if (req.method === 'GET') {
    /* Generous: a page of photos is one request per picture. */
    const v = await rateLimit(env, { what: 'site-portal', who: ipOf(req) || token, max: 600, windowSeconds: 3600 });
    if (!v.allowed) return fail('Too many requests. Try again in a while.', 429);
    const s = await loadSettings(env, acct);
    const photoId = clip(url.searchParams.get('photo'), 40);
    if (photoId) {
      const ph = await env.DB.prepare('SELECT r2_key, mime FROM crm_site_photos WHERE id = ? AND account_id = ? AND project_id = ?').bind(photoId, acct, p.id).first<{ r2_key: string; mime: string }>();
      const obj = ph && env.VIDEO ? await env.VIDEO.get(ph.r2_key) : null;
      if (!ph || !obj) return fail('That photo is not on this project.', 404);
      return fileResponse(obj.body, ph.mime, `${photoId}.${ph.mime === 'image/png' ? 'png' : 'jpg'}`, true);
    }
    const invId = clip(url.searchParams.get('invoice'), 40);
    if (invId) {
      const inv = await env.DB.prepare("SELECT * FROM crm_site_invoices WHERE id = ? AND account_id = ? AND project_id = ? AND status IN ('issued', 'part_paid', 'paid')").bind(invId, acct, p.id).first<InvoiceRow>();
      return inv ? fileResponse(invoicePdf(invoiceView(p, inv, s)), 'application/pdf', `${inv.number}.pdf`) : fail('That invoice is not on this project.', 404);
    }
    const recId = clip(url.searchParams.get('receipt'), 40);
    if (recId) {
      const pay = await env.DB.prepare("SELECT * FROM crm_site_payments WHERE id = ? AND account_id = ? AND project_id = ? AND status = 'matched'").bind(recId, acct, p.id).first<PaymentRow>();
      const inv = pay ? await env.DB.prepare('SELECT * FROM crm_site_invoices WHERE id = ? AND account_id = ?').bind(pay.invoice_id, acct).first<InvoiceRow>() : null;
      if (!pay || !inv) return fail('That receipt is not on this project.', 404);
      return fileResponse(receiptPdf({ invoice: invoiceView(p, inv, s), payment: { id: pay.id, amount: pay.amount, receivedOn: pay.received_on || pay.confirmed_at.slice(0, 10), method: pay.method, reference: pay.reference }, balanceAfter: Math.max(0, inv.amount - inv.paid_amount) }), 'application/pdf', `receipt-${inv.number}.pdf`);
    }
    if (url.searchParams.get('contract') === '1') {
      const q = await env.DB.prepare("SELECT * FROM crm_quotes WHERE id = ? AND account_id = ? AND status = 'accepted'").bind(p.quote_id, acct).first<QuoteRow>();
      return q ? fileResponse(quotePdf(viewOf(q, false)), 'application/pdf', `${q.number}-accepted.pdf`) : fail('The accepted quotation is not available.', 404);
    }
    const drawing = p.job_id ? await clientDrawing(env, acct, p.job_id) : null;
    if (url.searchParams.get('drawing') === '1') {
      const obj = drawing && env.VIDEO ? await env.VIDEO.get(drawing.r2_key) : null;
      return obj && drawing ? fileResponse(obj.body, drawing.mime, drawing.name) : fail('No drawing is attached to this project.', 404);
    }
    const [stages, invoices, photos, payments] = await Promise.all([
      stagesOf(env, acct, p.id), invoicesOf(env, acct, p.id),
      env.DB.prepare('SELECT * FROM crm_site_photos WHERE account_id = ? AND project_id = ? ORDER BY at DESC LIMIT 300').bind(acct, p.id).all<PhotoRow>(),
      env.DB.prepare("SELECT * FROM crm_site_payments WHERE account_id = ? AND project_id = ? AND status IN ('matched', 'suggested') AND (source = 'receipt' OR status = 'matched') ORDER BY created_at DESC").bind(acct, p.id).all<PaymentRow>(),
    ]);
    const g = gates(stages, invoices);
    const shown = invoices.filter(i => ['issued', 'part_paid', 'paid'].includes(i.status));
    return json({
      success: true,
      project: { number: p.number, title: p.title, clientName: p.client_name, siteAddress: p.site_address, city: p.city, status: p.status, contractTotal: p.contract_total, quoteNumber: p.quote_number, handedOverAt: p.handed_over_at },
      company: s.company,
      stages: stages.map(x => ({ id: x.id, label: x.label, status: x.status, doneAt: x.done_at, note: x.note, onHold: x.status !== 'done' && !!blockingInvoice(x.position, g, s.site.stopWhenUnpaid) })),
      photos: (photos.results ?? []).map(x => ({ id: x.id, stageId: x.stage_id, at: x.at, lat: x.lat, lng: x.lng, accuracyM: x.accuracy_m, note: x.note })),
      invoices: shown.map(i => ({ id: i.id, number: i.number, label: i.label, pct: i.pct, amount: i.amount, paidAmount: i.paid_amount, status: i.status, issuedAt: i.issued_at, dueOn: i.due_on })),
      upcoming: invoices.filter(i => i.status === 'scheduled').map(i => ({ label: i.label, pct: i.pct, amount: i.amount })),
      payments: (payments.results ?? []).map(x => ({ id: x.id, invoiceId: x.invoice_id, amount: x.amount, receivedOn: x.received_on, status: x.status, source: x.source })),
      pay: shown.some(i => i.status !== 'paid') ? s.payment : null,
      online: shown.some(i => i.status !== 'paid') && await payFastReady(env, acct),
      hasDrawing: !!drawing,
    });
  }

  /* A payment receipt from the client: a claim a person checks, never money. */
  if (url.searchParams.get('action') !== 'receipt') return fail('Unknown action.', 400);
  const field = 'cp.receipt';
  const v = await rateLimit(env, { what: 'site-receipt', who: `${token}:${ipOf(req)}`, max: 10, windowSeconds: 3600 });
  if (!v.allowed) return fail('Too many uploads. Try again in a while.', 429, { field });
  const inv = await env.DB.prepare("SELECT * FROM crm_site_invoices WHERE id = ? AND account_id = ? AND project_id = ? AND status IN ('issued', 'part_paid')").bind(clip(url.searchParams.get('invoice'), 40), acct, p.id).first<InvoiceRow>();
  if (!inv) return fail('Choose the invoice you paid.', 200, { field: 'cp.invoice' });
  const amount = Math.round(Number(url.searchParams.get('amount')));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) return fail('Give the amount you paid, in rupees.', 200, { field: 'cp.amount' });
  if (!env.VIDEO) return fail('Receipts cannot be uploaded on this install yet. Send it to us on WhatsApp instead.', 200, { field });
  if (Number(req.headers.get('Content-Length') ?? '0') > RECEIPT_MAX_BYTES) return fail('That file is over 10 MB.', 200, { field });
  const buf = new Uint8Array(await req.arrayBuffer());
  if (!buf.length || buf.length > RECEIPT_MAX_BYTES) return fail(buf.length ? 'That file is over 10 MB.' : 'Choose the receipt photo or PDF.', 200, { field });
  const mime = sniffImage(buf, true);
  if (!mime) return fail('Upload the receipt as a photo (JPEG or PNG) or a PDF.', 200, { field });
  const pid = rid('pm');
  const key = `construction/${acct}/receipts/${p.id}/${pid}`;
  await env.VIDEO.put(key, buf, { httpMetadata: { contentType: mime } });
  const ref = clip(url.searchParams.get('ref'), 120);
  await env.DB.prepare("INSERT INTO crm_site_payments (id, account_id, project_id, invoice_id, amount, received_on, method, reference, source, status, why, r2_key, mime, payer_name, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'receipt', 'suggested', ?, ?, ?, ?, 'client', ?)")
    .bind(pid, acct, p.id, inv.id, amount, DAY.test(clip(url.searchParams.get('on'), 10)) ? clip(url.searchParams.get('on'), 10) : '', ['Bank transfer', 'Raast', 'Wallet', 'Cheque'].includes(String(url.searchParams.get('method'))) ? String(url.searchParams.get('method')) : 'Bank transfer',
      ref, `The client says they paid ${money(amount)} for ${inv.number}. Check it against your bank before confirming.`, key, mime, p.client_name, nowIso()).run();
  await event(env, acct, p.id, 'receipt_uploaded', `Client sent a receipt: ${money(amount)} for ${inv.number}${ref ? `, reference ${ref}` : ''}. Waiting for you to check it.`, 'client');
  const s = await loadSettings(env, acct);
  const appLink = `${(env.APP_ORIGIN || url.origin).replace(/\/$/, '')}/project-tracker?payments=1`;
  const told = await tellBusiness(env, acct, s, `Receipt to check: ${money(amount)} for ${inv.number}`,
    `<p>${esc(p.client_name)} sent a payment receipt for <strong>${esc(inv.number)}</strong> (${esc(p.title)}): ${esc(money(amount))}${ref ? `, reference ${esc(ref)}` : ''}.</p><p>Check it against your bank, then <a href="${esc(appLink)}">confirm or set it aside</a>. Nothing is counted until you do.</p>`);
  await event(env, acct, p.id, 'told', told, 'project page');
  return json({ success: true });
}
