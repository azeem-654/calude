/**
 * Milestone invoices and payment receipts as PDFs (docs/CONSTRUCTION-PLAN.md,
 * Release 5), on the same letterhead as the quotation (lib/quotePdf.ts).
 *
 * Titled "Invoice", not "Sales Tax Invoice": an FBR sales tax invoice has
 * rules this does not claim to meet (the buyer's registration, and for some
 * businesses the FBR's point-of-sale integration). It shows the two tax
 * lines the accepted quote carried, so the money adds up, and no more.
 */
import { A4, PdfDoc, wrap } from './pdf';
import type { ConstructionSettings } from './construction';

const M = 48, RIGHT = A4.w - M;
const INK = '#111827', MUTED = '#4b5563', RULE = '#d1d5db', BAND = '#f3f4f6';
const money = (n: number) => `Rs ${Math.round(n).toLocaleString('en-US')}`;
const day = (iso: string) => {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

export interface InvoiceView {
  number: string; issuedAt: string; dueOn: string; status: string;
  label: string; pct: number; amount: number; supply: number; service: number; supplyTax: number; serviceTax: number;
  supplyTaxPct: number; serviceTaxPct: number; serviceProvince: string; paidAmount: number;
  project: { number: string; title: string; siteAddress: string; quoteNumber: string; contractTotal: number };
  client: { name: string; phone: string; email: string };
  company: ConstructionSettings['company'];
  pay: ConstructionSettings['payment'];
}

export interface ReceiptView {
  invoice: InvoiceView;
  payment: { id: string; amount: number; receivedOn: string; method: string; reference: string };
  balanceAfter: number;
}

function letterhead(doc: PdfDoc, c: ConstructionSettings['company'], title: string, right: string[]): number {
  let y = M;
  doc.text(M, y + 14, c.name || title, { size: 18, bold: true });
  y += 30;
  const contact = [c.address, [c.phone, c.email].filter(Boolean).join(' · ')].filter(Boolean);
  for (const l of contact) for (const w of wrap(l, 8.5, 300)) { doc.text(M, y, w, { size: 8.5, color: MUTED }); y += 11; }
  const reg = [c.ntn && `NTN ${c.ntn}`, c.strn && `STRN ${c.strn}`].filter(Boolean).join(' · ');
  if (reg) { doc.text(M, y, reg, { size: 8.5, color: MUTED }); y += 11; }
  doc.text(RIGHT, M + 12, title.toUpperCase(), { size: 13, bold: true, align: 'right', color: MUTED });
  right.forEach((l, i) => doc.text(RIGHT, M + 28 + i * 13, l, { size: 9, align: 'right', bold: i === right.length - 1 }));
  y = Math.max(y, M + 28 + right.length * 13) + 8;
  doc.line(M, y, RIGHT, y, 1, INK);
  return y + 20;
}

function parties(doc: PdfDoc, y: number, v: InvoiceView): number {
  doc.text(M, y, 'Bill to', { size: 8.5, color: MUTED });
  doc.text(300, y, 'Project', { size: 8.5, color: MUTED });
  y += 13;
  const left = [v.client.name, v.client.phone, v.client.email].filter(Boolean);
  const right = [...wrap(v.project.title, 10, RIGHT - 300, true), `${v.project.number} · accepted quotation ${v.project.quoteNumber}`, ...wrap(v.project.siteAddress, 9, RIGHT - 300)].filter(Boolean);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    if (left[i]) doc.text(M, y, left[i], { size: 10, bold: i === 0 });
    if (right[i]) doc.text(300, y, right[i], { size: i === 0 ? 10 : 9, bold: i === 0, color: i === 0 ? INK : MUTED });
    y += 13;
  }
  return y + 10;
}

export function invoicePdf(v: InvoiceView): Uint8Array {
  const doc = new PdfDoc(`Invoice ${v.number}`);
  let y = letterhead(doc, v.company, 'Invoice', [v.number, `Date: ${day(v.issuedAt)}`, `Due: ${day(v.dueOn)}`]);
  y = parties(doc, y, v);

  doc.rect(M, y, RIGHT - M, 30, BAND);
  doc.text(M + 10, y + 13, `Payment milestone: ${v.label} (${v.pct}% of the contract)`, { size: 9.5, bold: true });
  doc.text(M + 10, y + 24, `Contract total ${money(v.project.contractTotal)} including taxes`, { size: 8.5, color: MUTED });
  y += 48;

  const row = (a: string, b: string, o: { bold?: boolean; color?: string } = {}) => {
    doc.text(M + 4, y, a, { size: 10, bold: o.bold, color: o.color });
    doc.text(RIGHT - 4, y, b, { size: 10, bold: o.bold, align: 'right', color: o.color });
    y += 16;
  };
  if (v.supply) { row('Supply of goods (steel, sheeting, transport)', money(v.supply)); row(`Sales tax on goods at ${v.supplyTaxPct}%`, money(v.supplyTax), { color: MUTED }); }
  if (v.service) { row('Erection and services', money(v.service)); row(`Sales tax on services at ${v.serviceTaxPct}%${v.serviceProvince ? ` (${v.serviceProvince})` : ''}`, money(v.serviceTax), { color: MUTED }); }
  y += 4;
  doc.rect(M, y - 4, RIGHT - M, 24, INK);
  doc.text(M + 10, y + 12, 'Amount of this invoice', { size: 11, bold: true, color: '#ffffff' });
  doc.text(RIGHT - 10, y + 12, money(v.amount), { size: 11, bold: true, color: '#ffffff', align: 'right' });
  y += 36;
  if (v.paidAmount > 0) {
    row('Received so far', money(v.paidAmount));
    row('Balance due', money(Math.max(0, v.amount - v.paidAmount)), { bold: true });
  }
  if (v.status === 'paid') { y += 4; doc.text(M + 4, y, 'PAID IN FULL — thank you.', { size: 12, bold: true, color: '#047857' }); y += 20; }

  /* How to pay */
  y += 8;
  doc.text(M, y, 'How to pay', { size: 11.5, bold: true }); y += 6;
  doc.line(M, y, RIGHT, y, 0.6, RULE); y += 16;
  const p = v.pay;
  const lines: [string, string][] = [];
  if (p.accountTitle) lines.push(['Account title', p.accountTitle]);
  if (p.bankName) lines.push(['Bank', p.bankName]);
  if (p.accountNumber) lines.push(['Account number', p.accountNumber]);
  if (p.iban) lines.push(['IBAN', p.iban]);
  if (p.raastId) lines.push(['Raast ID', p.raastId]);
  for (const [k, val] of lines) { doc.text(M + 4, y, k, { size: 9.5, color: MUTED }); doc.text(170, y, val, { size: 10, bold: true }); y += 15; }
  y += 4;
  for (const l of wrap(`Write ${v.number} as the reference of your transfer, so it is matched to this invoice.`, 9.5, RIGHT - M)) { doc.text(M + 4, y, l, { size: 9.5, bold: true }); y += 13; }
  for (const l of wrap(p.instructions, 9, RIGHT - M)) { doc.text(M + 4, y, l, { size: 9, color: MUTED }); y += 12; }

  doc.text(A4.w / 2, A4.h - 28, `${v.company.name || 'Invoice'} · ${v.number}`, { size: 7.5, color: MUTED, align: 'center' });
  return doc.bytes();
}

export function receiptPdf(r: ReceiptView): Uint8Array {
  const v = r.invoice;
  const doc = new PdfDoc(`Receipt for ${v.number}`);
  let y = letterhead(doc, v.company, 'Payment receipt', [`For invoice ${v.number}`, `Received: ${day(r.payment.receivedOn)}`]);
  y = parties(doc, y, v);
  const row = (a: string, b: string, bold = false) => { doc.text(M + 4, y, a, { size: 10, color: bold ? INK : MUTED, bold }); doc.text(RIGHT - 4, y, b, { size: 10, bold, align: 'right' }); y += 17; };
  row('Milestone', `${v.label} (${v.pct}%)`);
  row('Invoice amount', money(v.amount));
  row('Paid by', r.payment.method || '—');
  if (r.payment.reference) row('Reference', r.payment.reference.slice(0, 60));
  y += 4;
  doc.rect(M, y - 4, RIGHT - M, 24, INK);
  doc.text(M + 10, y + 12, 'Amount received', { size: 11, bold: true, color: '#ffffff' });
  doc.text(RIGHT - 10, y + 12, money(r.payment.amount), { size: 11, bold: true, color: '#ffffff', align: 'right' });
  y += 36;
  row(r.balanceAfter > 0 ? 'Still due on this invoice' : 'This invoice is paid in full', r.balanceAfter > 0 ? money(r.balanceAfter) : '', true);
  doc.line(M, y, RIGHT, y, 0.5, RULE);
  doc.text(A4.w / 2, A4.h - 28, `${v.company.name || 'Receipt'} · receipt ${r.payment.id.slice(-8)} · ${v.number}`, { size: 7.5, color: MUTED, align: 'center' });
  return doc.bytes();
}
