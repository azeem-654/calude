/**
 * Quotation pricing, the approval rules and the PDF
 * (worker/src/lib/construction.ts, lib/pdf.ts, lib/quotePdf.ts).
 *
 *   npm run test:quotes
 *
 * Worked by hand: margin is a share of the price, the discount comes off the
 * price, supply and erection carry their own tax, milestones add up to the
 * total to the rupee. A limit left blank holds the quote; a tax rate left
 * blank stops it. The PDF is a well-formed file that prints the client's
 * figures and nothing of the cost or margin.
 */
import {
  EMPTY_SETTINGS, cleanSettings, holdReasons, isExpired, priceQuote, validUntil,
  type ConstructionSettings, type QuoteView,
} from '../worker/src/lib/construction';
import { cleanLibrary, estimate, type Estimate } from '../worker/src/lib/estimating';
import { PdfDoc, textWidth, wrap } from '../worker/src/lib/pdf';
import { quotePdf } from '../worker/src/lib/quotePdf';
import { DEFAULT_FOLLOWUP_DAYS, cleanDays, dueStep, moveClientDeal } from '../worker/src/lib/quoteFollowup';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d: unknown = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${JSON.stringify(d).slice(0, 400)}`}`); };

/* An approved BOQ, as a design job stores it. */
const approved: Estimate = {
  label: 'Preliminary — needs engineer approval', preset: 'peb', steelKg: 10000, subtotal: 3_550_000, missing: [], needs: [], notes: [],
  quantities: [{ key: 'floor', label: 'Floor area', value: 6000, unit: 'sq ft' }, { key: 'steel', label: 'Total steel', value: 10, unit: 'tonnes' }],
  lines: [
    { key: 'steel', item: 'Structural steel supply', qty: 10000, unit: 'kg', rate: 300, amount: 3_000_000 },
    { key: 'erection', item: 'Erection', qty: 10000, unit: 'kg', rate: 50, amount: 500_000 },
    { key: 'transport', item: 'Transport to Lahore', qty: 2, unit: 'trips', rate: 25_000, amount: 50_000 },
    { key: 'roofSheet', item: 'Roof sheeting', qty: 0, unit: 'sq ft', rate: null, amount: null },
  ],
};
/* Test inputs, not the app's: the app has no tax rates of its own. */
const S: ConstructionSettings = cleanSettings({
  ...EMPTY_SETTINGS,
  company: { name: 'Test Steel (Pvt) Ltd', address: 'Plot 1, Lahore', ntn: '1234567-8', strn: '32-77' },
  tax: { supplyPct: 18, servicePct: 16, serviceProvince: 'Punjab' },
  limits: { minMarginPct: 18, maxDiscountPct: 10, autoSendCapPkr: 10_000_000 },
});
const MS = [{ label: 'Advance with order', pct: 40 }, { label: 'On delivery of steel', pct: 40 }, { label: 'On completion', pct: 20 }];

console.log('\nPricing (hand-worked)');
const p = priceQuote(approved, 20, 5, MS, S);
ok('prices', p.ok, p);
if (p.ok) {
  ok('steel: 3,000,000 ÷ 0.8 × 0.95 = 3,562,500', p.client.lines[0].amount === 3_562_500, p.client.lines[0]);
  ok('erection is a service: 593,750', p.client.lines[1].part === 'service' && p.client.lines[1].amount === 593_750, p.client.lines[1]);
  ok('transport is supply: 59,375', p.client.lines[2].part === 'supply' && p.client.lines[2].amount === 59_375, p.client.lines[2]);
  ok('an unpriced zero line is left out', p.client.lines.length === 3);
  ok('supply 3,621,875 and services 593,750', p.client.supply === 3_621_875 && p.client.service === 593_750, p.client);
  ok('18% on goods = 651,938; 16% on services = 95,000', p.client.supplyTax === 651_938 && p.client.serviceTax === 95_000, p.client);
  ok('total 4,962,563', p.client.total === 4_962_563, p.client.total);
  ok('milestones 1,985,025 + 1,985,025 + 992,513 = the total', p.client.milestones.map(m => m.amount).join() === '1985025,1985025,992513'
    && p.client.milestones.reduce((t, m) => t + m.amount, 0) === p.client.total, p.client.milestones);
  ok('cost 3,550,000; before discount 4,437,500', p.internal.cost === 3_550_000 && p.internal.beforeDiscount === 4_437_500, p.internal);
  ok('margin left after discount 15.8%', p.internal.actualMarginPct === 15.8, p.internal);
  ok('the client figures carry no cost or margin', !/cost|margin|discount/i.test(JSON.stringify(p.client)), Object.keys(p.client));

  console.log('\nApproval rules');
  const base = { actualMarginPct: p.internal.actualMarginPct, discountPct: 5, total: p.client.total, city: 'Lahore', preset: 'peb' as const };
  ok('15.8% is under an 18% minimum: held, and says why', holdReasons(base, S.limits).length === 1 && /15.8%.*18%/.test(holdReasons(base, S.limits)[0]), holdReasons(base, S.limits));
  ok('inside every limit: no reasons', holdReasons({ ...base, actualMarginPct: 20 }, S.limits).length === 0);
  ok('discount over the limit', holdReasons({ ...base, actualMarginPct: 20, discountPct: 12 }, S.limits).some(r => /12%.*10%/.test(r)));
  ok('total over the cap', holdReasons({ ...base, actualMarginPct: 20, total: 12_000_000 }, S.limits).some(r => /over the Rs 10,000,000/.test(r)));
  ok('a blocked city (any case)', holdReasons({ ...base, actualMarginPct: 20 }, { ...S.limits, blockedCities: ['lahore'] }).some(r => /Lahore/.test(r)));
  ok('a scope not quoted automatically', holdReasons({ ...base, actualMarginPct: 20 }, { ...S.limits, allowedPresets: ['canopy'] }).some(r => /not a scope/.test(r)));
  ok('no limits set: every quote is held', holdReasons({ ...base, actualMarginPct: 60 }, EMPTY_SETTINGS.limits).some(r => /not all set/.test(r)));
}

{
  const withPct = { ...approved, lines: [...approved.lines, { key: 'consumables', item: 'Bolts and consumables', qty: 5, unit: '% of steel + fabrication', rate: 5, amount: 150_000 }] };
  const r = priceQuote(withPct, 20, 0, MS, S);
  ok('a percentage line is one lot to the client', r.ok && r.client.lines.some(l => l.item === 'Bolts and consumables' && l.qty === 1 && l.unit === 'lot'));
}

console.log('\nWhat stops a quote');
ok('no tax rate set: refused, never assumed', !priceQuote(approved, 20, 0, MS, { ...S, tax: { ...S.tax, supplyPct: null } }).ok);
ok('a line with no rate: refused and named', (() => { const r = priceQuote({ ...approved, missing: ['Roof sheeting (PKR per sq ft)'] }, 20, 0, MS, S); return !r.ok && /Roof sheeting/.test(r.error); })());
ok('milestones not adding to 100%: refused on their box', (() => { const r = priceQuote(approved, 20, 0, MS.slice(0, 2), S); return !r.ok && r.field === 'q.milestones'; })());
ok('no margin: refused on its box', (() => { const r = priceQuote(approved, '', 0, MS, S); return !r.ok && r.field === 'q.margin'; })());
ok('a 95% margin is refused', !priceQuote(approved, 95, 0, MS, S).ok);
ok('a blank discount is no discount', (() => { const r = priceQuote(approved, 20, '', MS, S); return r.ok && r.internal.discountPct === 0; })());

console.log('\nSettings');
const blank = cleanSettings({});
ok('blank tax and limits stay blank (null), never 0', blank.tax.supplyPct === null && blank.limits.minMarginPct === null && blank.limits.autoSendCapPkr === null);
ok('validity defaults to the spec’s 10 days', blank.quote.validityDays === 10);
ok('a bad email is dropped; a bad preset is dropped', cleanSettings({ engineer: { email: 'nope' }, limits: { allowedPresets: ['peb', 'castle'] } }).engineer.email === '' && cleanSettings({ limits: { allowedPresets: ['peb', 'castle'] } }).limits.allowedPresets.join() === 'peb');
ok('engineer email is kept lower-case', cleanSettings({ engineer: { email: 'Eng@X.PK' } }).engineer.email === 'eng@x.pk');

console.log('\nValidity');
ok('10 days from 12 Dec is 22 Dec', validUntil('2026-12-12T10:00:00Z', 10) === '2026-12-22');
ok('still valid on the last day, expired the next', !isExpired('2026-12-22', '2026-12-22T23:59:00Z') && isExpired('2026-12-22', '2026-12-23T00:00:01Z'));

console.log('\nThe engineer’s weight');
const lib = cleanLibrary({ allowances: { 'kgm2.peb': { v: 30 }, purlinSpacingFt: { v: 5 }, girtSpacingFt: { v: 5 }, purlinKgPerM: { v: 4 } }, rates: { steelPerKg: { v: 300 }, erectionPerKg: { v: 40 } } });
const inputs = { span: 60, length: 100, bay: 20, eave: 20, slope: 10, walls: true, crane: false, craneDays: 0, litres: 0, tankHeight: 0, tankRoof: true, city: '' };
const pre = estimate('peb', inputs, lib);
const fin = estimate('peb', inputs, lib, { steelKg: 12345 });
ok('the final weight replaces the computed one in the steel lines', fin.steelKg === 12345 && fin.lines.find(l => l.key === 'steel')?.amount === 12345 * 300 && pre.steelKg !== 12345, [pre.steelKg, fin.steelKg]);
ok('…and says so', fin.notes.some(n => /approved figure/.test(n)));
ok('geometry is unchanged', JSON.stringify(fin.quantities.filter(q => q.key !== 'steel')) === JSON.stringify(pre.quantities.filter(q => q.key !== 'steel')));

console.log('\nPDF');
ok('Helvetica widths: "Rs 1,000" measures as the metrics say', Math.abs(textWidth('Rs 1,000', 10) - (722 + 500 + 278 + 556 + 278 + 556 * 3) / 100) < 0.01, textWidth('Rs 1,000', 10));
ok('wrap keeps every line inside the width', wrap('The engineer designs foundations, anchor bolts and civil works from the site survey.', 10, 120).every(l => textWidth(l, 10) <= 120));
ok('a word longer than a line is cut, not lost', wrap('x'.repeat(80), 10, 50).join('') === 'x'.repeat(80));

if (p.ok) {
  const view: QuoteView = {
    number: 'Q-2026-0001', version: 2, status: 'sent', title: 'Warehouse for Ali (Pvt) Ltd', structure: 'Portal frame PEB',
    issuedAt: '2026-12-12T10:00:00Z', validUntil: '2026-12-22', expired: false,
    client: { name: 'Ali Raza', phone: '+92 300 0000000', email: 'ali@example.test', city: 'Lahore' },
    company: S.company, engineer: { name: 'A. Khan', pec: 'CIVIL/12345', drawingVersion: 3, approvedAt: '2026-12-11T09:00:00Z' },
    figures: p.client, scope: 'Design, supply and erection of a pre-engineered building (see the approved drawing). '.repeat(30),
    exclusions: 'Civil works, foundations and anchor bolts.', terms: 'Prices in PKR. (Brackets) and \\ backslashes must not break the file. Urdu: بند کرو', urduSummary: 'خلاصہ',
    hasDrawing: true, accepted: { name: 'Ali Raza', at: '2026-12-13T08:00:00Z', ip: '203.0.113.9' },
  };
  const bytes = quotePdf(view);
  const s = new TextDecoder('latin1').decode(bytes);
  ok('starts %PDF-1.4 and ends %%EOF', s.startsWith('%PDF-1.4') && s.trimEnd().endsWith('%%EOF'));
  const xref = Number(/startxref\n(\d+)/.exec(s)?.[1]);
  ok('startxref points at the xref table', s.slice(xref, xref + 4) === 'xref', xref);
  const offsets = [...s.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]));
  ok('every xref offset points at its object', offsets.length > 5 && offsets.every((o, i) => s.slice(o).startsWith(`${i + 1} 0 obj`)), offsets.slice(0, 6));
  const lengthsRight = [...s.matchAll(/<< \/Length (\d+) >>\nstream\n/g)].every(m => s.slice(m.index! + m[0].length + Number(m[1]), m.index! + m[0].length + Number(m[1]) + 10) === '\nendstream');
  ok('every stream is exactly its stated length', lengthsRight);
  ok('a long scope runs onto a second page', (s.match(/\/Type \/Page /g) ?? []).length >= 2, (s.match(/\/Type \/Page /g) ?? []).length);
  ok('prints the total, both tax lines, NTN, the engineer and the acceptance', ['Rs 4,962,563', 'Sales tax on goods at 18%', 'Sales tax on services \\(Punjab\\) at 16%', 'NTN 1234567-8', 'PEC No. CIVIL/12345', 'Accepted online by Ali Raza', '203.0.113.9'].every(t => s.includes(t)),
    ['Rs 4,962,563', 'Sales tax on goods at 18%', 'NTN 1234567-8', 'PEC No. CIVIL/12345', 'Accepted online by Ali Raza'].filter(t => !s.includes(t)));
  ok('brackets and backslashes are escaped', s.includes('\\(Brackets\\)') && s.includes('\\\\ backslashes'));
  ok('Urdu (outside the built-in fonts) prints as ?, never as broken bytes', s.includes('Urdu: ??? ???'));
  ok('nothing of cost or margin is printed', !/3,550,000|Margin|margin|Cost\b/.test(s));
  const blankDoc = new PdfDoc('x').bytes();
  ok('an empty document is still a valid file', new TextDecoder('latin1').decode(blankDoc).includes('/Count 1'));
}

console.log('\nFollow-ups: the schedule and the deal');
{
  ok('settings default to the spec\'s days, switched on', EMPTY_SETTINGS.followUp.on && cleanSettings({}).followUp.days.join() === '1,3,7,14,30');
  ok('days typed as text are cleaned: sorted, unique, 1–90, at most eight', cleanDays('7, 3, 3, 0, 200, 1') .join() === '1,3,7' && cleanDays([1,2,3,4,5,6,7,8,9,10]).length === 8);
  ok('blank days mean the spec\'s five, never an empty schedule', cleanDays('').join() === DEFAULT_FOLLOWUP_DAYS.join() && cleanDays([]).length === 5);
  ok('switching off is kept', cleanSettings({ followUp: { on: false } }).followUp.on === false);
  const sent = '2026-12-01T10:00:00.000Z', day = 86_400_000, t0 = Date.parse(sent);
  ok('nothing due before day 1', dueStep(sent, [1, 3, 7], 0, t0 + day - 1000) === 0);
  ok('day 1 is due on the day', dueStep(sent, [1, 3, 7], 0, t0 + day) === 1);
  ok('…and not twice', dueStep(sent, [1, 3, 7], 1, t0 + day + 5000) === 0);
  ok('a run missed for a week sends only the latest due, never three at once', dueStep(sent, [1, 3, 7], 0, t0 + 8 * day) === 3);
  ok('after the last step nothing more', dueStep(sent, [1, 3, 7], 3, t0 + 60 * day) === 0);
  ok('an unreadable send time sends nothing', dueStep('', [1], 0, Date.now()) === 0);

  const pipes = (dealStage: number, extra: Record<string, unknown> = {}) => JSON.stringify([{ id: 'p1', name: 'Construction enquiries', stages: ['New', 'Quote sent', 'Won', 'In production'].map((n, i) => ({
    id: `s${i}`, name: n, deals: i === dealStage ? [{ id: 'd1', title: 'Warehouse', contactId: 'c1', contactPhone: '+92 300 1234567', createdAt: '2026-11-01', status: 'active', value: 0, ...extra }] : [],
  })) }]);
  const who = { contactIds: [], phone: '0300-1234567', email: '' };
  let m = moveClientDeal(pipes(0), 'p1', 's1', who, sent, 'Quote Q-1 sent');
  ok('the client\'s deal (matched by phone) moves New → Quote sent', m.ok && m.from === 'New' && m.to === 'Quote sent', m);
  const after = m.ok ? JSON.parse(m.next)[0].stages : [];
  ok('…out of New, into Quote sent, with the change dated and noted', after[0].deals.length === 0 && after[1].deals[0].lastStageChangedAt === sent && after[1].deals[0].activity[0].text === 'Quote Q-1 sent');
  m = moveClientDeal(pipes(1), 'p1', 's2', { contactIds: ['c1'], phone: '', email: '' }, sent, 'accepted', { value: 4_962_563 });
  const won = m.ok ? JSON.parse(m.next)[0].stages[2].deals[0] : null;
  ok('acceptance moves it to Won and marks it won at the accepted total', m.ok && won.status === 'won' && won.probability === 100 && won.value === 4_962_563, won);
  m = moveClientDeal(pipes(3), 'p1', 's2', { contactIds: ['c1'], phone: '', email: '' }, sent, 'late');
  ok('a deal already further on is never pulled back', !m.ok && /already at In production/.test(m.why), m);
  m = moveClientDeal(pipes(0, { status: 'lost' }), 'p1', 's1', { contactIds: ['c1'], phone: '', email: '' }, sent, 'x');
  ok('a closed deal is not touched', !m.ok && /no open deal/.test(m.why), m);
  m = moveClientDeal(pipes(0), 'p1', 's1', { contactIds: ['someone-else'], phone: '0311 0000000', email: 'x@y.z' }, sent, 'x');
  ok('another client\'s deal is not moved', !m.ok, m);
  ok('a missing pipeline or stage says so', !moveClientDeal(pipes(0), 'nope', 's1', who, sent, 'x').ok && !moveClientDeal(pipes(0), 'p1', 'gone', who, sent, 'x').ok);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
