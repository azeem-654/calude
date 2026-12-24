/**
 * Simple quotations: customer, lines, total, advance, start date. For any
 * service business, and separate from routes/quotes.ts, whose quotes come
 * from an engineer's approved design — nothing here can make, change or send
 * one of those.
 *
 * Rules kept here:
 * - Every sum is priceServiceQuote's (lib/callJourney.ts), worked out here.
 * - Nothing is sent without `approval`: who said yes, when, and their words.
 * - A sent quotation is never edited. A change makes the next version, on the
 *   same link; sending it closes the older one.
 * - The advance goes to the business's own processor (routes/storefront.ts
 *   createPayLink), from an order this file writes from the stored quotation.
 */
import { nowIso, type Env } from './db';
import { rid } from './engagement';
import { canSend, deliver, fromAddressOf } from './deliver';
import { hasConsent } from './smsConsent';
import { A4, PdfDoc, wrap } from './pdf';
import { isDay, minorUnits, money, priceServiceQuote, type MeetingNotes, type QuoteLine } from './callJourney';
import { followUpQuote, jobAgreed, quoteAccepted } from './callLater';
import { loadCallSettings, loadJourney, markStep, tellOwner, textPerson, callOrigin, type JourneyRow } from './callQueue';
import { loadMailbox } from '../routes/mailbox';

export interface QuoteRow {
  id: string; account_id: string; journey_id: string; number: string; version: number; link_token: string; status: string;
  customer_name: string; customer_phone: string; customer_email: string; title: string; currency: string; lines: string; total_cents: number;
  advance_pct: number; advance_cents: number; start_date: string; valid_days: number; valid_until: string; terms: string; company: string;
  approval: string; sent_at: string; sent_via: string; send_note: string; accepted_at: string; accepted_name: string; accepted_ip: string;
  order_id: string; advance_paid_at: string; demo: number; created_by: string; created_at: string; updated_at: string;
}
export interface Approval { who: string; at: string; words: string; via: 'call' | 'app'; sessionId?: string }

const clip = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;

export const loadQuote = (env: Env, accountId: string, id: string) =>
  env.DB.prepare('SELECT * FROM crm_service_quotes WHERE id = ? AND account_id = ?').bind(id, accountId).first<QuoteRow>();
export const quoteLink = (env: Env, q: Pick<QuoteRow, 'link_token'>) => `${callOrigin(env)}/sq/${q.link_token}`;
const linesOf = (q: QuoteRow): QuoteLine[] => { try { return JSON.parse(q.lines) as QuoteLine[]; } catch { return []; } };

export interface QuoteInput {
  id?: string; title?: unknown; lines?: unknown; currency?: unknown; advancePct?: unknown; startDate?: unknown; validDays?: unknown; terms?: unknown;
  customerName?: unknown; customerEmail?: unknown; customerPhone?: unknown;
}
export type Saved = { ok: true; quote: QuoteRow } | { ok: false; error: string; field: string };

/**
 * Save a draft. `allowUnpriced` is for the draft made from call notes when no
 * price was clearly said: it is kept with a zero total, and cannot be sent
 * until somebody gives one.
 */
export async function saveQuote(env: Env, j: JourneyRow, i: QuoteInput, by: string, allowUnpriced = false): Promise<Saved> {
  const accountId = j.account_id;
  const s = await loadCallSettings(env, accountId);
  const cur = i.id ? await loadQuote(env, accountId, String(i.id)) : null;
  if (i.id && !cur) return { ok: false, error: 'That quotation is not in this workspace.', field: '' };
  if (cur?.status === 'accepted') return { ok: false, error: 'The customer has accepted this quotation, so it can no longer change. Make a new one.', field: '' };
  const currency = (clip(i.currency ?? cur?.currency ?? s.currency, 3) || 'USD').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: 'Use a three-letter currency, such as USD.', field: 'sq.currency' };
  const email = clip(i.customerEmail ?? cur?.customer_email ?? j.email, 200).toLowerCase();
  if (email && !EMAIL.test(email)) return { ok: false, error: 'That email address is not complete.', field: 'sq.customerEmail' };
  const start = clip(i.startDate ?? cur?.start_date ?? '', 10);
  if (start && !isDay(start)) return { ok: false, error: 'Choose the start date from the calendar.', field: 'sq.startDate' };
  const days = Number(i.validDays ?? cur?.valid_days ?? s.validDays);
  if (!Number.isInteger(days) || days < 1 || days > 365) return { ok: false, error: 'A quotation is valid for 1 to 365 days.', field: 'sq.validDays' };
  const rawLines = i.lines ?? (cur ? linesOf(cur).map(l => ({ item: l.item, qty: l.qty, price: l.unitCents / minorUnits(cur.currency) })) : []);
  const pct = i.advancePct ?? cur?.advance_pct ?? s.advancePct;
  const p = priceServiceQuote(rawLines, pct, currency);
  let priced: { lines: QuoteLine[]; totalCents: number; advancePct: number; advanceCents: number };
  if (p.ok) priced = p;
  else if (allowUnpriced && p.field === 'sq.lines') {
    const items = (Array.isArray(rawLines) ? rawLines as Record<string, unknown>[] : []).filter(l => clip(l.item, 300));
    priced = { lines: items.map(l => ({ item: clip(l.item, 300), qty: 1, unitCents: 0, amountCents: 0 })), totalCents: 0, advancePct: Math.min(100, Math.max(0, Number(pct) || 0)), advanceCents: 0 };
  } else return p;

  const now = nowIso();
  const title = clip(i.title ?? cur?.title ?? priced.lines[0]?.item ?? '', 200) || priced.lines[0]?.item || 'Quotation';
  const vals = [
    clip(i.customerName ?? cur?.customer_name ?? j.name, 120), clip(i.customerPhone ?? cur?.customer_phone ?? j.phone, 40), email, title, currency,
    JSON.stringify(priced.lines), priced.totalCents, priced.advancePct, priced.advanceCents, start, days, clip(i.terms ?? cur?.terms ?? s.terms, 5000),
    JSON.stringify({ name: s.company, phone: s.ownerPhone, owner: s.ownerName }),
  ] as const;

  if (cur?.status === 'draft') {
    /* `approval` cleared: a yes was to what it said then. */
    await env.DB.prepare(
      `UPDATE crm_service_quotes SET customer_name = ?, customer_phone = ?, customer_email = ?, title = ?, currency = ?, lines = ?, total_cents = ?, advance_pct = ?,
         advance_cents = ?, start_date = ?, valid_days = ?, terms = ?, company = ?, approval = '', updated_at = ? WHERE id = ? AND account_id = ? AND status = 'draft'`,
    ).bind(...vals, now, cur.id, accountId).run();
    return { ok: true, quote: (await loadQuote(env, accountId, cur.id))! };
  }

  const id = rid('sq');
  const token = cur?.link_token ?? [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  const insert = (number: string, version: number) => env.DB.prepare(
    `INSERT INTO crm_service_quotes (id, account_id, journey_id, number, version, link_token, customer_name, customer_phone, customer_email, title, currency, lines, total_cents, advance_pct, advance_cents, start_date, valid_days, terms, company, demo, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(id, accountId, j.id, number, version, token, ...vals, j.demo ? 1 : 0, by, now, now).run();
  if (cur) {
    const newest = await env.DB.prepare('SELECT id, version, status FROM crm_service_quotes WHERE account_id = ? AND number = ? ORDER BY version DESC LIMIT 1').bind(accountId, cur.number).first<{ id: string; version: number; status: string }>();
    if (newest && newest.status === 'draft') return saveQuote(env, j, { ...i, id: newest.id }, by, allowUnpriced);
    await insert(cur.number, (newest?.version ?? cur.version) + 1);
  } else {
    const year = now.slice(0, 4);
    const n = await env.DB.prepare('SELECT COUNT(DISTINCT number) AS n FROM crm_service_quotes WHERE account_id = ? AND number LIKE ?').bind(accountId, `SQ-${year}-%`).first<{ n: number }>();
    /* Two started in the same instant take the same number: the unique index refuses the second, which takes the next. */
    for (let k = (n?.n ?? 0) + 1, tries = 0; ; k++, tries++) {
      try { await insert(`SQ-${year}-${String(k).padStart(4, '0')}`, 1); break; } catch (e) { if (tries >= 5) throw e; }
    }
  }
  await env.DB.prepare('UPDATE crm_journeys SET quote_id = ?, updated_at = ? WHERE id = ? AND account_id = ?').bind(id, now, j.id, accountId).run();
  return { ok: true, quote: (await loadQuote(env, accountId, id))! };
}

/** The draft a call's notes make. An item nobody clearly said is left empty, to be asked for. */
export const draftFromNotes = (env: Env, j: JourneyRow, n: MeetingNotes, by: string): Promise<Saved> =>
  saveQuote(env, j, {
    title: n.work || j.need || 'The work agreed on the call',
    lines: [{ item: n.work || j.need || 'The work agreed on the call', qty: 1, price: n.price ?? '' }],
    currency: n.currency, startDate: n.startDate, ...(n.advancePct !== null ? { advancePct: n.advancePct } : {}),
  }, by, true);

/** What is still missing before it can go, in the owner's words. */
export function missingFrom(q: QuoteRow): string[] {
  const out: string[] = [];
  if (q.total_cents <= 0) out.push('the price');
  if (!q.start_date) out.push('the start date');
  return out;
}

export function readBack(q: QuoteRow, today = nowIso().slice(0, 10)): string {
  const day = q.start_date ? new Date(`${q.start_date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', ...(q.start_date.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}) }) : '';
  if (q.total_cents <= 0) return `You agreed: ${q.title}. I did not hear a clear price. What is the total price?`;
  return `You agreed ${q.title} for ${money(q.total_cents, q.currency)}${day ? `, starting ${day}` : ''}${q.advance_cents ? `, with ${q.advance_pct}% in advance, which is ${money(q.advance_cents, q.currency)}` : ', with nothing in advance'}. Should I send the quotation?`;
}

/** Send it. Only with an approval, and only once for each version. */
export async function sendQuote(env: Env, accountId: string, id: string, approval: Approval, later?: (p: Promise<unknown>) => void): Promise<{ ok: boolean; says: string }> {
  const q = await loadQuote(env, accountId, id);
  if (!q) return { ok: false, says: 'That quotation is not in this workspace.' };
  if (q.status !== 'draft') return { ok: false, says: 'This version has already been sent.' };
  if (q.total_cents <= 0) return { ok: false, says: 'It has no price yet, so it was not sent.' };
  const now = nowIso();
  const validUntil = new Date(Date.now() + q.valid_days * 86_400_000).toISOString().slice(0, 10);
  const claimed = await env.DB.prepare("UPDATE crm_service_quotes SET status = 'sending', approval = ?, valid_until = ?, updated_at = ? WHERE id = ? AND account_id = ? AND status = 'draft'")
    .bind(JSON.stringify(approval).slice(0, 2000), validUntil, now, id, accountId).run();
  if ((claimed.meta?.changes ?? 0) !== 1) return { ok: false, says: 'It is already being sent.' };

  const link = quoteLink(env, q);
  let company = '';
  try { company = (JSON.parse(q.company) as { name?: string }).name ?? ''; } catch { /* unnamed */ }
  const total = money(q.total_cents, q.currency);
  const via: string[] = [];
  const problems: string[] = [];
  const byEmail = async () => {
    if (q.customer_email) {
      const mb = await loadMailbox(env, accountId).catch(() => null);
      if (!canSend(mb)) problems.push('no mailbox is set up to send email');
      else {
        const first = q.customer_name.split(/\s+/)[0] || 'there';
        const html = `<p>Hi ${esc(first)},</p><p>Here is your quotation from <strong>${esc(company)}</strong> for ${esc(q.title)}: <strong>${esc(total)}</strong>.</p>`
          + (q.advance_cents ? `<p>To start, ${esc(q.advance_pct)}% (${esc(money(q.advance_cents, q.currency))}) is paid in advance. You can accept and pay on the same page.</p>` : '')
          + `<p><a href="${esc(link)}" style="display:inline-block;padding:11px 22px;background:#17191c;color:#fff;border-radius:8px;text-decoration:none;font-weight:700">See the quotation</a></p><p>It is valid until ${esc(validUntil)}.</p>`;
        const r = await deliver(mb, { fromName: mb.from.name || company, fromEmail: fromAddressOf(mb), to: q.customer_email, subject: `Quotation ${q.number} from ${company || 'us'}: ${total}`, html, replyTo: mb.from.replyTo || undefined });
        if (r.ok) via.push(`email to ${q.customer_email}`); else problems.push(`the email was refused (${r.error.slice(0, 120)})`);
      }
    } else problems.push('there is no email address');
  };
  const byText = async () => {
    if (q.customer_phone && await hasConsent(env, accountId, q.customer_phone)) {
      const jr = await loadJourney(env, accountId, q.journey_id);
      /* The quotation's own number: the owner may have corrected it since. */
      const r = jr ? await textPerson(env, { ...jr, phone: q.customer_phone }, 'customer', `${company}: your quotation ${q.number} for ${total} is ready. See it and accept: ${link} Reply STOP to opt out.`) : { ok: false, error: 'that customer is gone' };
      if (r.ok) via.push('text message'); else problems.push(`the text was not sent (${String(r.error).slice(0, 120)})`);
    } else problems.push('they have not agreed to text messages');
  };
  const mailing = byEmail().catch(e => { problems.push(`the email failed (${String(e).slice(0, 120)})`); });
  await byText();
  /* The owner is on the telephone: once the text is with the customer, a slow
     mail server is not waited for. What came of the email is written on the
     quotation when it is known. */
  const waiting = later && via.length
    ? !(await Promise.race([mailing.then(() => true), new Promise<boolean>(r => setTimeout(() => r(false), 2_500))])) : (await mailing, false);

  if (!via.length) {
    /* Nothing reached the customer: back to a draft, with the reason, rather than "sent". */
    await env.DB.prepare("UPDATE crm_service_quotes SET status = 'draft', send_note = ?, updated_at = ? WHERE id = ?").bind(`Not sent: ${problems.join('; ')}.`.slice(0, 500), nowIso(), id).run();
    return { ok: false, says: `It was not sent: ${problems.join(' and ')}.` };
  }
  const note = () => (problems.length ? `Sent by ${via.join(' and ')} only: ${problems.join('; ')}.` : '').slice(0, 500);
  await env.DB.batch([
    env.DB.prepare("UPDATE crm_service_quotes SET status = 'sent', sent_at = ?, sent_via = ?, send_note = ?, updated_at = ? WHERE id = ?").bind(nowIso(), via.join(', '), note(), nowIso(), id),
    env.DB.prepare("UPDATE crm_service_quotes SET status = 'superseded', updated_at = ? WHERE account_id = ? AND number = ? AND id != ? AND status = 'sent'").bind(nowIso(), accountId, q.number, id),
  ]);
  await markStep(env, accountId, q.journey_id, 'quoted');
  await followUpQuote(env, q);
  if (waiting) later?.(mailing.then(() => env.DB.prepare('UPDATE crm_service_quotes SET sent_via = ?, send_note = ?, updated_at = ? WHERE id = ?').bind(via.join(', '), note(), nowIso(), id).run()).catch(() => null));
  return { ok: true, says: `Quotation ${q.number} for ${total} was sent by ${via.join(' and by ')}.${waiting ? ' The email is on its way too.' : ''}` };
}

/* ── The customer's side ───────────────────────────────────────────────── */

/** The newest version the business sent on this link. */
export const quoteByToken = (env: Env, token: string) =>
  env.DB.prepare("SELECT * FROM crm_service_quotes WHERE link_token = ? AND status IN ('sent', 'accepted') ORDER BY version DESC LIMIT 1").bind(token).first<QuoteRow>();
export const quoteExpired = (q: QuoteRow, today = nowIso().slice(0, 10)) => q.status === 'sent' && !!q.valid_until && q.valid_until < today;

/** What the customer's page gets: their quotation and nothing about the workspace. */
export function customerView(q: QuoteRow, payReady: boolean) {
  let company = { name: '', phone: '' };
  try { const c = JSON.parse(q.company) as { name?: string; phone?: string }; company = { name: c.name ?? '', phone: c.phone ?? '' }; } catch { /* unnamed */ }
  return {
    number: q.number, version: q.version, status: q.status, expired: quoteExpired(q), company, customer: q.customer_name, title: q.title,
    lines: linesOf(q).map(l => ({ item: l.item, qty: l.qty, unit: money(l.unitCents, q.currency), amount: money(l.amountCents, q.currency) })),
    total: money(q.total_cents, q.currency), advancePct: q.advance_pct, advance: q.advance_cents ? money(q.advance_cents, q.currency) : '',
    startDate: q.start_date, validUntil: q.valid_until, terms: q.terms, issuedAt: q.sent_at,
    acceptedAt: q.accepted_at, acceptedName: q.accepted_name, advancePaid: !!q.advance_paid_at, payReady: payReady && q.advance_cents > 0 && !q.advance_paid_at, demo: !!q.demo,
  };
}

export async function acceptQuote(env: Env, q: QuoteRow, name: string, ip: string, later?: (p: Promise<unknown>) => void): Promise<boolean> {
  const now = nowIso();
  const done = await env.DB.prepare("UPDATE crm_service_quotes SET status = 'accepted', accepted_at = ?, accepted_name = ?, accepted_ip = ?, updated_at = ? WHERE id = ? AND status = 'sent'")
    .bind(now, name.slice(0, 120), ip.slice(0, 64), now, q.id).run();
  if ((done.meta?.changes ?? 0) !== 1) return false;
  await quoteAccepted(env, q);
  await tellOwner(env, q.account_id, await loadJourney(env, q.account_id, q.journey_id), 'Quotation accepted', `${name} accepted ${q.number} for ${money(q.total_cents, q.currency)}.`, true, later);
  return true;
}

/** The order the advance is paid on, written once from the stored quotation. */
export async function advanceOrder(env: Env, q: QuoteRow): Promise<string> {
  if (q.order_id) return q.order_id;
  const id = rid('ord');
  const now = nowIso();
  const won = await env.DB.prepare("UPDATE crm_service_quotes SET order_id = ?, updated_at = ? WHERE id = ? AND order_id = ''").bind(id, now, q.id).run();
  if ((won.meta?.changes ?? 0) !== 1) return (await loadQuote(env, q.account_id, q.id))?.order_id ?? '';
  await env.DB.prepare(
    `INSERT INTO crm_orders (id, account_id, contact_id, email, items, total_cents, currency, status, channel, placed_at, updated_at) VALUES (?,?,?,?,?,?,?, 'pending', 'quotation', ?, ?)`,
  ).bind(id, q.account_id, '', q.customer_email, JSON.stringify([{ name: `Advance ${q.advance_pct}% — quotation ${q.number}`, qty: 1, priceCents: q.advance_cents }]), q.advance_cents, q.currency, now, now).run();
  return id;
}

/** The processor says an order was paid (routes/storefront.ts, on the delivery that really moved it). Most orders are not an advance. */
export async function advancePaid(env: Env, accountId: string, orderId: string): Promise<void> {
  const now = nowIso();
  const won = await env.DB.prepare("UPDATE crm_service_quotes SET advance_paid_at = ?, updated_at = ? WHERE account_id = ? AND order_id = ? AND order_id != '' AND advance_paid_at = ''").bind(now, now, accountId, orderId).run();
  if ((won.meta?.changes ?? 0) !== 1) return;
  const q = await env.DB.prepare('SELECT * FROM crm_service_quotes WHERE account_id = ? AND order_id = ?').bind(accountId, orderId).first<QuoteRow>();
  if (q) await afterAdvance(env, q);
}

export const PAID_BY = ['bank transfer', 'cash', 'cheque', 'card, taken by you'] as const;

/**
 * The owner says the advance reached them outside this app. Their word, so it is
 * written down as theirs, and it is never counted as money a processor reported.
 */
export async function advancePaidBy(env: Env, q: QuoteRow, how: string, by: string, later?: (p: Promise<unknown>) => void): Promise<boolean> {
  const now = nowIso();
  const note = `The advance was recorded as paid by ${how}, by ${by}.`;
  const won = await env.DB.prepare("UPDATE crm_service_quotes SET advance_paid_at = ?, send_note = substr(trim(send_note || ' ' || ?), 1, 700), updated_at = ? WHERE id = ? AND account_id = ? AND status = 'accepted' AND advance_cents > 0 AND advance_paid_at = ''")
    .bind(now, note, now, q.id, q.account_id).run();
  if ((won.meta?.changes ?? 0) !== 1) return false;
  await afterAdvance(env, q, how, later);
  return true;
}

async function afterAdvance(env: Env, q: QuoteRow, how = '', later?: (p: Promise<unknown>) => void): Promise<void> {
  const accountId = q.account_id, now = nowIso();
  await markStep(env, accountId, q.journey_id, 'paid');
  await jobAgreed(env, q);
  await env.DB.prepare("UPDATE crm_journeys SET status = 'job booked', updated_at = ? WHERE id = ? AND account_id = ? AND status = 'active'").bind(now, q.journey_id, accountId).run();
  await tellOwner(env, accountId, await loadJourney(env, accountId, q.journey_id), 'Advance paid', `${q.customer_name || 'The customer'} paid ${money(q.advance_cents, q.currency)} on ${q.number}${how ? ` by ${how}` : ''}. The job is booked${q.start_date ? ` for ${q.start_date}` : ''}.`, true, later);
}

/* ── The PDF ───────────────────────────────────────────────────────────── */

const M = 48, RIGHT = A4.w - 48, BOTTOM = A4.h - 56;
const INK = '#111827', MUTED = '#4b5563', RULE = '#d1d5db';

export function serviceQuotePdf(q: QuoteRow): Uint8Array {
  const v = customerView(q, false);
  const doc = new PdfDoc(`Quotation ${q.number}`);
  let y = M;
  const footer = () => doc.text(A4.w / 2, A4.h - 28, `${v.company.name || 'Quotation'} · ${q.number} v${q.version}`, { size: 7.5, color: MUTED, align: 'center' });
  const room = (h: number) => { if (y + h > BOTTOM) { footer(); doc.newPage(); y = M; } };
  const para = (s: string) => { for (const l of wrap(s, 9.5, RIGHT - M)) { room(14); doc.text(M, y, l, { size: 9.5, color: INK }); y += 13.5; } };
  const heading = (s: string) => { room(34); y += 12; doc.text(M, y, s, { size: 11.5, bold: true }); y += 6; doc.line(M, y, RIGHT, y, 0.6, RULE); y += 15; };

  for (const l of wrap(v.company.name || 'Quotation', 18, 300, true)) { doc.text(M, y + 14, l, { size: 18, bold: true }); y += 22; }
  if (v.company.phone) { doc.text(M, y + 8, v.company.phone, { size: 8.5, color: MUTED }); y += 12; }
  doc.text(RIGHT, M + 12, q.demo ? 'QUOTATION (DEMO)' : 'QUOTATION', { size: 13, bold: true, align: 'right', color: MUTED });
  doc.text(RIGHT, M + 28, `${q.number} · version ${q.version}`, { size: 9, align: 'right' });
  if (q.sent_at) doc.text(RIGHT, M + 41, `Date: ${q.sent_at.slice(0, 10)}`, { size: 9, align: 'right' });
  if (q.valid_until) doc.text(RIGHT, M + 54, `Valid until: ${q.valid_until}`, { size: 9, bold: true, align: 'right' });
  y = Math.max(y, M + 64) + 10;
  doc.line(M, y, RIGHT, y, 1, INK); y += 20;
  doc.text(M, y, 'To', { size: 8.5, color: MUTED }); y += 13;
  for (const [n, l] of [q.customer_name, q.customer_phone, q.customer_email].filter(Boolean).entries()) { doc.text(M, y, l, { size: 10, bold: n === 0 }); y += 13; }

  heading('Price');
  doc.text(M, y, 'Item', { size: 8.5, color: MUTED }); doc.text(390, y, 'Quantity', { size: 8.5, color: MUTED, align: 'right' });
  doc.text(470, y, 'Price', { size: 8.5, color: MUTED, align: 'right' }); doc.text(RIGHT, y, 'Amount', { size: 8.5, color: MUTED, align: 'right' }); y += 15;
  for (const l of v.lines) {
    const w = wrap(l.item, 9.5, 270);
    room(w.length * 13 + 6);
    doc.text(390, y, String(l.qty), { size: 9.5, align: 'right' }); doc.text(470, y, l.unit, { size: 9.5, align: 'right' }); doc.text(RIGHT, y, l.amount, { size: 9.5, align: 'right' });
    for (const t of w) { doc.text(M, y, t, { size: 9.5 }); y += 13; }
    y += 4;
  }
  room(50); doc.line(M, y, RIGHT, y, 0.6, RULE); y += 16;
  doc.text(M, y, 'Total', { size: 11, bold: true }); doc.text(RIGHT, y, v.total, { size: 11, bold: true, align: 'right' }); y += 17;
  if (v.advance) { doc.text(M, y, `To pay in advance (${q.advance_pct}%)`, { size: 9.5 }); doc.text(RIGHT, y, v.advance, { size: 9.5, align: 'right' }); y += 14; }
  if (q.start_date) { doc.text(M, y, 'Work starts', { size: 9.5 }); doc.text(RIGHT, y, q.start_date, { size: 9.5, align: 'right' }); y += 14; }
  if (q.terms) { heading('Terms'); for (const p of q.terms.split(/\n+/)) para(p); }
  if (q.accepted_at) { heading('Accepted'); para(`Accepted by ${q.accepted_name} on ${q.accepted_at.slice(0, 16).replace('T', ' ')} UTC.`); }
  if (q.advance_paid_at) para(`Advance of ${v.advance} paid on ${q.advance_paid_at.slice(0, 10)}.`);
  footer();
  return doc.bytes();
}
