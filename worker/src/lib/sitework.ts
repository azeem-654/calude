/**
 * Milestone billing and payment matching for site projects
 * (docs/CONSTRUCTION-PLAN.md, Release 5). Pure code, so the arithmetic and
 * the matcher are tested without a Worker (test/sitework.test.mts).
 *
 * ── An invoice is the quote's milestone, to the rupee ──
 *
 * The accepted quote already fixed each milestone's amount (the last one
 * takes the rounding, so they add up to the total). An invoice keeps that
 * amount and splits it into supply, services and their two sales taxes in
 * the quote's own proportions; the last invoice takes what is left of each
 * part, so across all invoices every part adds up to the quote exactly.
 *
 * ── Matching is cautious ──
 *
 * Only a line that names the invoice number AND pays exactly what is owed is
 * applied without a person. An amount that merely equals one open invoice,
 * or a line naming an invoice but paying a different amount, is a
 * suggestion someone confirms. Money credited to the wrong invoice unlocks
 * the wrong stage of the wrong client's building.
 */
import type { ClientFigures } from './construction';

export interface InvoiceSplit { seq: number; label: string; pct: number; amount: number; supply: number; service: number; supplyTax: number; serviceTax: number }

export function splitMilestones(f: Pick<ClientFigures, 'milestones' | 'supply' | 'service' | 'supplyTax' | 'serviceTax' | 'total'>): InvoiceSplit[] {
  const ms = f.milestones;
  const used = { supply: 0, service: 0, supplyTax: 0, serviceTax: 0, amount: 0 };
  return ms.map((m, i) => {
    const last = i === ms.length - 1;
    const amount = last ? f.total - used.amount : m.amount;
    let service, supplyTax, serviceTax, supply;
    if (last) {
      service = f.service - used.service;
      supplyTax = f.supplyTax - used.supplyTax;
      serviceTax = f.serviceTax - used.serviceTax;
      supply = f.supply - used.supply;
    } else {
      const share = f.total > 0 ? amount / f.total : 0;
      service = Math.round(f.service * share);
      supplyTax = Math.round(f.supplyTax * share);
      serviceTax = Math.round(f.serviceTax * share);
      supply = amount - service - supplyTax - serviceTax;   // takes this invoice's rounding
    }
    used.amount += amount; used.supply += supply; used.service += service; used.supplyTax += supplyTax; used.serviceTax += serviceTax;
    return { seq: i, label: m.label, pct: m.pct, amount, supply, service, supplyTax, serviceTax };
  });
}

/* ── The payment gate ── */

export interface GateInvoice { number: string; status: string; amount: number; paidAmount: number; gatePosition: number | null }

/**
 * The unpaid invoice that stops work on the stage at `position`, or null.
 * An invoice gates its stage and every stage after it: otherwise the
 * supervisor could skip the held stage and carry on.
 */
export function blockingInvoice(position: number, invoices: GateInvoice[], stopWhenUnpaid: boolean): GateInvoice | null {
  if (!stopWhenUnpaid) return null;
  return invoices
    .filter(i => (i.status === 'issued' || i.status === 'part_paid') && i.gatePosition !== null && i.gatePosition <= position)
    .sort((a, b) => (a.gatePosition ?? 0) - (b.gatePosition ?? 0))[0] ?? null;
}

/* ── Bank statements ── */

export interface StatementLine { date: string; description: string; amount: number; hash: string }

/** Split one CSV line, honouring quotes ("1,250,000.00" stays one cell). */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',' || ch === ';' || ch === '\t') { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** "1,250,000.00", "Rs. 1,250,000", "(500)" → a number; "" or junk → null. */
export function amountOf(s: string): number | null {
  const t = s.replace(/rs\.?|pkr|cr\.?$|\s/gi, '').replace(/,/g, '');
  if (!t || t === '-') return null;
  const neg = /^\(.*\)$/.test(t) || t.startsWith('-');
  const n = Number(t.replace(/[()]/g, '').replace(/^-/, ''));
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** A statement date as YYYY-MM-DD. Pakistani banks write day first; a date we cannot read stays as written. */
export function dateOf(s: string): string {
  const t = s.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(t);
  if (m) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  m = /^(\d{1,2})[\s/-]([a-z]{3})[a-z]*[\s/-](\d{2,4})$/i.exec(t);
  if (m && MONTHS[m[2].toLowerCase()]) { const y = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${y}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  return t.slice(0, 20);
}

async function sha(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The money IN from a bank's CSV export. Finds the header row by its words
 * (date; description / narration / particulars / details / remarks; credit /
 * deposit, or a single amount column where money in is positive). Debits are
 * dropped. Two identical lines on one day (two equal transfers) keep both:
 * the hash counts how many times the same line has appeared.
 */
export async function parseStatement(csv: string): Promise<{ ok: true; lines: StatementLine[]; skipped: number } | { ok: false; error: string }> {
  const rows = csv.replace(/^﻿/, '').split(/\r?\n/).map(cells).filter(r => r.some(c => c));
  const find = (r: string[], re: RegExp) => r.findIndex(c => re.test(c.toLowerCase()));
  let h = -1, di = -1, ti = -1, ci = -1, ai = -1;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const r = rows[i];
    const d = find(r, /^(value |txn |transaction |posting )?date/);
    const t = find(r, /desc|narration|particular|detail|remark|reference/);
    const c = find(r, /credit|deposit|money in|cr\.?$/);
    const a = find(r, /^amount/);
    if (d >= 0 && t >= 0 && (c >= 0 || a >= 0)) { h = i; di = d; ti = t; ci = c; ai = a; break; }
  }
  if (h < 0) return { ok: false, error: 'Could not find the columns. The statement needs a header row with a date, a description (or narration) and a credit (or amount) column. Save it from your bank as CSV.' };
  const seen = new Map<string, number>();
  const lines: StatementLine[] = [];
  let skipped = 0;
  for (const r of rows.slice(h + 1)) {
    const raw = ci >= 0 ? amountOf(r[ci] ?? '') : amountOf(r[ai] ?? '');
    if (raw === null || raw <= 0) { skipped++; continue; }
    const date = dateOf(r[di] ?? '');
    const description = (r[ti] ?? '').replace(/\s+/g, ' ').slice(0, 300);
    const amount = Math.round(raw);
    const key = `${date}|${amount}|${description.toLowerCase()}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    lines.push({ date, description, amount, hash: await sha(`${key}|${n}`) });
  }
  if (lines.length > 2000) return { ok: false, error: 'That statement has more than 2,000 credits. Upload a shorter period.' };
  return { ok: true, lines, skipped };
}

/* ── Matching a payment to an invoice ── */

export interface OpenInvoice { id: string; number: string; outstanding: number }
export interface Match { invoiceId: string; sure: boolean; why: string }

/** INV-2026-0003, "inv 2026 0003", "INV20260003" — the forms a payer types in a transfer's reference. */
export function mentions(text: string, number: string): boolean {
  const m = /^INV-(\d{4})-(\d{4,})$/.exec(number);
  if (!m) return false;
  return new RegExp(`inv\\W*${m[1]}\\W*${m[2]}(?!\\d)`, 'i').test(text);
}

export function matchPayment(amount: number, text: string, open: OpenInvoice[]): Match | null {
  const named = open.filter(i => mentions(text, i.number));
  if (named.length === 1) {
    const i = named[0];
    if (amount === i.outstanding) return { invoiceId: i.id, sure: true, why: `Names ${i.number} and pays exactly what is owed.` };
    return { invoiceId: i.id, sure: false, why: `Names ${i.number}, but pays Rs ${amount.toLocaleString('en-US')} against Rs ${i.outstanding.toLocaleString('en-US')} owed.` };
  }
  if (named.length > 1) return null;
  const same = open.filter(i => i.outstanding === amount);
  if (same.length === 1) return { invoiceId: same[0].id, sure: false, why: `The amount equals what ${same[0].number} owes, but the reference does not name it.` };
  return null;
}
