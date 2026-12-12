/**
 * The quotation as a PDF (docs/CONSTRUCTION-PLAN.md, Release 4): letterhead
 * with NTN and STRN, the engineer's sign-off, the price split into supply
 * (federal sales tax) and erection (provincial sales tax), payment
 * milestones, validity, scope, exclusions and terms — and, once accepted,
 * who accepted it, when and from where.
 *
 * It reads a QuoteView only, which carries no cost or margin.
 */
import { A4, PdfDoc, wrap } from './pdf';
import type { QuoteView } from './construction';

const M = 48;                 // page margin
const RIGHT = A4.w - M;
const BOTTOM = A4.h - 56;
const INK = '#111827', MUTED = '#4b5563', RULE = '#d1d5db', BAND = '#f3f4f6';
const money = (n: number) => `Rs ${Math.round(n).toLocaleString('en-US')}`;
const day = (iso: string) => {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const qty = (n: number) => (Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: 1 }));

export function quotePdf(q: QuoteView): Uint8Array {
  const doc = new PdfDoc(`Quotation ${q.number}`);
  let y = M;

  const footer = () => doc.text(A4.w / 2, A4.h - 28, `${q.company.name || 'Quotation'} · ${q.number} v${q.version}`, { size: 7.5, color: MUTED, align: 'center' });
  const room = (h: number) => { if (y + h > BOTTOM) { footer(); doc.newPage(); y = M; } };
  const para = (s: string, size = 9.5, color = INK, bold = false) => {
    for (const l of wrap(s, size, RIGHT - M, bold)) { room(size + 4); doc.text(M, y, l, { size, color, bold }); y += size + 4; }
  };
  const heading = (s: string) => { room(34); y += 10; doc.text(M, y, s, { size: 11.5, bold: true }); y += 6; doc.line(M, y, RIGHT, y, 0.6, RULE); y += 14; };

  /* Letterhead */
  doc.text(M, y + 14, q.company.name || 'Quotation', { size: 18, bold: true });
  y += 30;
  const contact = [q.company.address, [q.company.phone, q.company.email].filter(Boolean).join(' · ')].filter(Boolean);
  for (const l of contact) for (const w of wrap(l, 8.5, 300)) { doc.text(M, y, w, { size: 8.5, color: MUTED }); y += 11; }
  const reg = [q.company.ntn && `NTN ${q.company.ntn}`, q.company.strn && `STRN ${q.company.strn}`].filter(Boolean).join(' · ');
  if (reg) { doc.text(M, y, reg, { size: 8.5, color: MUTED }); y += 11; }
  doc.text(RIGHT, M + 12, 'QUOTATION', { size: 13, bold: true, align: 'right', color: MUTED });
  doc.text(RIGHT, M + 28, `${q.number} · version ${q.version}`, { size: 9, align: 'right' });
  doc.text(RIGHT, M + 41, `Date: ${day(q.issuedAt)}`, { size: 9, align: 'right' });
  if (q.validUntil) doc.text(RIGHT, M + 54, `Valid until: ${day(q.validUntil)}`, { size: 9, bold: true, align: 'right' });
  y = Math.max(y, M + 64) + 8;
  doc.line(M, y, RIGHT, y, 1, INK);
  y += 20;

  /* To, and what */
  doc.text(M, y, 'To', { size: 8.5, color: MUTED });
  doc.text(300, y, 'For', { size: 8.5, color: MUTED });
  y += 13;
  const left = [q.client.name, q.client.phone, q.client.email, q.client.city].filter(Boolean);
  const right = wrap(`${q.title}${q.structure ? ` (${q.structure})` : ''}`, 10, RIGHT - 300, true);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    if (left[i]) doc.text(M, y, left[i], { size: 10, bold: i === 0 });
    if (right[i]) doc.text(300, y, right[i], { size: 10, bold: true });
    y += 13;
  }

  /* The engineer's sign-off */
  y += 8;
  doc.rect(M, y, RIGHT - M, 30, BAND);
  doc.text(M + 10, y + 13, `Design approved by Eng. ${q.engineer.name}${q.engineer.pec ? `, PEC No. ${q.engineer.pec}` : ''}`, { size: 9, bold: true });
  doc.text(M + 10, y + 24, `Drawing version ${q.engineer.drawingVersion}, approved ${day(q.engineer.approvedAt)}`, { size: 8.5, color: MUTED });
  y += 44;

  if (q.scope) { heading('Scope of work'); para(q.scope); }

  const quantities = q.figures.quantities.filter(x => ['floor', 'roof', 'walls', 'frames', 'diameter', 'capacity', 'steel'].includes(x.key));
  if (quantities.length) {
    heading('Key quantities');
    for (const x of quantities) { room(14); doc.text(M, y, x.label, { size: 9.5 }); doc.text(RIGHT, y, `${qty(x.value)} ${x.unit}`, { size: 9.5, align: 'right' }); y += 14; }
  }

  /* Price */
  heading('Price');
  const cols = { item: M, qty: 340, unit: 400, amount: RIGHT };
  const tableHead = () => {
    room(20);
    doc.rect(M, y - 10, RIGHT - M, 16, BAND);
    doc.text(cols.item + 4, y + 1, 'Item', { size: 8.5, bold: true });
    doc.text(cols.qty + 40, y + 1, 'Qty', { size: 8.5, bold: true, align: 'right' });
    doc.text(cols.unit + 4, y + 1, 'Unit', { size: 8.5, bold: true });
    doc.text(cols.amount - 4, y + 1, 'Amount', { size: 8.5, bold: true, align: 'right' });
    y += 18;
  };
  const row = (a: string, b: string, c: string, d: string, o: { bold?: boolean; color?: string } = {}) => {
    const lines = wrap(a, 9.5, cols.qty - cols.item - 10, o.bold);
    room(lines.length * 12 + 4);
    lines.forEach((l, i) => doc.text(cols.item + 4, y + i * 12, l, { size: 9.5, bold: o.bold, color: o.color }));
    if (b) doc.text(cols.qty + 40, y, b, { size: 9.5, align: 'right' });
    if (c) doc.text(cols.unit + 4, y, c, { size: 9.5 });
    doc.text(cols.amount - 4, y, d, { size: 9.5, bold: o.bold, align: 'right', color: o.color });
    y += lines.length * 12 + 4;
  };
  const f = q.figures;
  const group = (part: 'supply' | 'service', name: string, sub: number, taxPct: number, tax: number, taxName: string) => {
    const ls = f.lines.filter(l => l.part === part);
    if (!ls.length) return;
    room(20);
    doc.text(M, y, name, { size: 9.5, bold: true, color: MUTED });
    y += 14;
    tableHead();
    for (const l of ls) row(l.item, qty(l.qty), l.unit, money(l.amount));
    /* The rule sits between the last line's baseline and the subtotal's cap height. */
    y += 3;
    doc.line(cols.unit, y - 11, RIGHT, y - 11, 0.5, RULE);
    row(`Subtotal, ${name.toLowerCase()}`, '', '', money(sub), { bold: true });
    row(`${taxName} at ${taxPct}%`, '', '', money(tax), { color: MUTED });
    y += 6;
  };
  group('supply', 'Supply', f.supply, f.supplyTaxPct, f.supplyTax, 'Sales tax on goods');
  group('service', 'Erection and services', f.service, f.serviceTaxPct, f.serviceTax, `Sales tax on services${f.serviceProvince ? ` (${f.serviceProvince})` : ''}`);
  room(30);
  doc.rect(M, y - 4, RIGHT - M, 24, '#111827');
  doc.text(M + 10, y + 12, 'Total including taxes', { size: 11, bold: true, color: '#ffffff' });
  doc.text(RIGHT - 10, y + 12, money(f.total), { size: 11, bold: true, color: '#ffffff', align: 'right' });
  y += 34;

  heading('Payment milestones');
  for (const m of f.milestones) {
    const lines = wrap(m.label, 9.5, 330);
    room(lines.length * 12 + 4);
    lines.forEach((l, i) => doc.text(M, y + i * 12, l, { size: 9.5 }));
    doc.text(430, y, `${m.pct}%`, { size: 9.5, align: 'right' });
    doc.text(RIGHT, y, money(m.amount), { size: 9.5, align: 'right' });
    y += lines.length * 12 + 4;
  }

  if (q.exclusions) { heading('Exclusions'); para(q.exclusions); }
  if (q.terms) { heading('Terms'); para(q.terms); }
  if (q.validUntil) { y += 6; para(`This quotation is valid until ${day(q.validUntil)}.`, 9.5, INK, true); }

  /* Acceptance */
  heading('Acceptance');
  if (q.accepted) {
    para(`Accepted online by ${q.accepted.name} on ${new Date(q.accepted.at).toUTCString()}${q.accepted.ip ? ` from ${q.accepted.ip}` : ''}.`, 9.5, INK, true);
  } else {
    para('Accept online with the link sent with this quotation, or sign below and return it.', 9, MUTED);
    room(50); y += 30;
    doc.line(M, y, M + 200, y, 0.6, INK); doc.line(320, y, RIGHT, y, 0.6, INK);
    y += 12;
    doc.text(M, y, 'Name and signature', { size: 8, color: MUTED }); doc.text(320, y, 'Date', { size: 8, color: MUTED });
    y += 12;
  }
  footer();
  return doc.bytes();
}
