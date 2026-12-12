/**
 * Milestone invoices, statement matching, the payment gate and the invoice
 * and receipt PDFs (worker/src/lib/sitework.ts, lib/sitePdf.ts,
 * lib/construction.ts payment/site settings).
 *
 *   npm run test:sitework
 *
 * Worked by hand: every invoice is its milestone to the rupee, and across
 * all invoices supply, services and both taxes add up to the quote exactly.
 * Only a line naming the invoice AND paying what is owed is "sure". An
 * unpaid invoice holds its stage and every later one.
 */
import { DEFAULT_STAGES, EMPTY_SETTINGS, cleanSettings, hasPaymentDetails } from '../worker/src/lib/construction';
import { amountOf, blockingInvoice, dateOf, matchPayment, mentions, parseStatement, splitMilestones } from '../worker/src/lib/sitework';
import { invoicePdf, receiptPdf, type InvoiceView } from '../worker/src/lib/sitePdf';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d: unknown = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${JSON.stringify(d).slice(0, 400)}`}`); };

console.log('Milestone invoices');
/* A quote: supply 1,000,001, services 333,333, taxes at 18% and 16%. */
const supply = 1_000_001, service = 333_333, supplyTax = Math.round(supply * 0.18), serviceTax = Math.round(service * 0.16);
const total = supply + service + supplyTax + serviceTax;
const ms = [{ label: 'Advance', pct: 40 }, { label: 'Delivery', pct: 40 }, { label: 'Completion', pct: 20 }];
let left = total;
const milestones = ms.map((m, i) => { const amount = i === ms.length - 1 ? left : Math.round(total * m.pct / 100); left -= amount; return { ...m, amount }; });
const inv = splitMilestones({ milestones, supply, service, supplyTax, serviceTax, total });
ok('one invoice per milestone, in order', inv.length === 3 && inv.map(i => i.label).join() === 'Advance,Delivery,Completion', inv);
ok('each invoice is its milestone to the rupee', inv.every((x, i) => x.amount === milestones[i].amount), [inv, milestones]);
ok('each invoice\'s parts add up to its amount', inv.every(x => x.supply + x.service + x.supplyTax + x.serviceTax === x.amount), inv);
const sum = (k: 'supply' | 'service' | 'supplyTax' | 'serviceTax' | 'amount') => inv.reduce((t, x) => t + x[k], 0);
ok('across invoices, supply, services and both taxes equal the quote exactly', sum('supply') === supply && sum('service') === service && sum('supplyTax') === supplyTax && sum('serviceTax') === serviceTax && sum('amount') === total,
  { s: sum('supply'), sv: sum('service'), st: sum('supplyTax'), svt: sum('serviceTax') });
ok('the 40% invoice carries 40% of the services (to the rupee)', Math.abs(inv[0].service - service * milestones[0].amount / total) <= 0.5, inv[0]);
const one = splitMilestones({ milestones: [{ label: 'All', pct: 100, amount: total }], supply, service, supplyTax, serviceTax, total });
ok('a single 100% milestone is the whole quote', one.length === 1 && one[0].supply === supply && one[0].serviceTax === serviceTax);

console.log('\nThe payment gate');
const gates = [
  { number: 'INV-2026-0001', status: 'paid', amount: 10, paidAmount: 10, gatePosition: 0 },
  { number: 'INV-2026-0002', status: 'issued', amount: 10, paidAmount: 0, gatePosition: 3 },
  { number: 'INV-2026-0003', status: 'scheduled', amount: 10, paidAmount: 0, gatePosition: 1 },
];
ok('a paid invoice holds nothing', blockingInvoice(0, gates, true) === null && blockingInvoice(2, gates, true) === null);
ok('an unpaid invoice holds its stage', blockingInvoice(3, gates, true)?.number === 'INV-2026-0002');
ok('…and every stage after it (no skipping the held stage)', blockingInvoice(6, gates, true)?.number === 'INV-2026-0002');
ok('a scheduled (not issued) invoice holds nothing', blockingInvoice(1, gates, true) === null);
ok('a part-paid invoice still holds', blockingInvoice(4, [{ ...gates[1], status: 'part_paid', paidAmount: 5 }], true)?.number === 'INV-2026-0002');
ok('with the stop rule off, nothing is held', blockingInvoice(6, gates, false) === null);

console.log('\nBank statements');
ok('amounts: commas, Rs, brackets', amountOf('1,250,000.00') === 1250000 && amountOf('Rs. 5,000') === 5000 && amountOf('(500)') === -500 && amountOf('') === null && amountOf('abc') === null);
ok('dates: day first, month names, ISO', dateOf('05/12/2026') === '2026-12-05' && dateOf('5-Dec-2026') === '2026-12-05' && dateOf('2026-12-05') === '2026-12-05' && dateOf('05.12.26') === '2026-12-05');
const csv = [
  'Meezan Bank Statement,,,,',
  'Account,0101-0000000,,,',
  'Transaction Date,Narration,Debit,Credit,Balance',
  '01/12/2026,"IBFT FROM ALI RAZA INV-2026-0001","","1,234,567.00","2,000,000"',
  '02/12/2026,Electricity bill,15000,,1985000',
  '03/12/2026,RAAST P2P ALI inv 2026 0002,,500000,2485000',
  '03/12/2026,RAAST P2P ALI inv 2026 0002,,500000,2985000',
  '04/12/2026,Cash deposit,,777,2985777',
].join('\n');
const st = await parseStatement(csv);
ok('finds the header below the bank\'s preamble and keeps only money in', st.ok && st.lines.length === 4 && st.skipped === 1, st);
if (st.ok) {
  ok('reads date, description and amount', st.lines[0].date === '2026-12-01' && st.lines[0].amount === 1234567 && /INV-2026-0001/.test(st.lines[0].description), st.lines[0]);
  ok('two identical transfers on one day stay two lines', st.lines[1].hash !== st.lines[2].hash);
  const again = await parseStatement(csv);
  ok('the same statement uploaded again gives the same hashes (so nothing is counted twice)', again.ok && again.lines.every((l, i) => l.hash === st.lines[i].hash));
}
const single = await parseStatement('Date,Description,Amount\n2026-12-01,Transfer in,5000\n2026-12-02,ATM,-2000\n');
ok('a single signed amount column: only positives', single.ok && single.lines.length === 1 && single.lines[0].amount === 5000, single);
const bad = await parseStatement('foo,bar\n1,2');
ok('no header row: a clear refusal, not a guess', !bad.ok && /header/.test(bad.error), bad);

console.log('\nMatching');
const open = [{ id: 'a', number: 'INV-2026-0001', outstanding: 1234567 }, { id: 'b', number: 'INV-2026-0002', outstanding: 1000000 }, { id: 'c', number: 'INV-2026-0012', outstanding: 777 }];
ok('reference forms', mentions('IBFT inv-2026-0001', 'INV-2026-0001') && mentions('INV20260001 ali', 'INV-2026-0001') && mentions('inv 2026 0001', 'INV-2026-0001') && !mentions('INV-2026-00012', 'INV-2026-0001'));
let m = matchPayment(1234567, 'IBFT FROM ALI RAZA INV-2026-0001', open);
ok('names the invoice and pays exactly what is owed: sure', m?.invoiceId === 'a' && m.sure === true, m);
m = matchPayment(500000, 'RAAST inv 2026 0002', open);
ok('names the invoice but pays part: a suggestion, not money', m?.invoiceId === 'b' && m.sure === false, m);
m = matchPayment(777, 'Cash deposit', open);
ok('only the amount matches one invoice: a suggestion', m?.invoiceId === 'c' && m.sure === false, m);
m = matchPayment(1000000, 'Transfer', [...open, { id: 'd', number: 'INV-2026-0005', outstanding: 1000000 }]);
ok('the amount matches two invoices: no match (a person places it)', m === null, m);
m = matchPayment(1, 'INV-2026-0001 and INV-2026-0002', open);
ok('naming two invoices: no match', m === null, m);
ok('nothing matches: unmatched', matchPayment(42, 'Salary', open) === null);

console.log('\nSettings');
const s = cleanSettings({ payment: { accountTitle: 'Al Test Steel', iban: 'pk36 scbl 0000 0011 2345 6702', dueDays: '7' }, site: { stages: ['Fabrication', '', 'Erection'], supervisorEmail: 'SUP@x.test', stopWhenUnpaid: false } });
ok('IBAN cleaned, due days kept, blank stages dropped, email lowercased', s.payment.iban === 'PK36SCBL0000001123456702' && s.payment.dueDays === 7 && s.site.stages.join() === 'Fabrication,Erection' && s.site.supervisorEmail === 'sup@x.test' && s.site.stopWhenUnpaid === false, s);
ok('the stop rule is on unless turned off; due days blank is null, not 0', cleanSettings({}).site.stopWhenUnpaid === true && cleanSettings({}).payment.dueDays === null);
ok('a way to pay: a titled account or a Raast ID', hasPaymentDetails(s.payment) && hasPaymentDetails({ ...EMPTY_SETTINGS.payment, raastId: '03001234567' }) && !hasPaymentDetails({ ...EMPTY_SETTINGS.payment, iban: 'PK00' }) && !hasPaymentDetails(EMPTY_SETTINGS.payment));
ok('the spec\'s eight stages are the default', DEFAULT_STAGES.length === 8 && DEFAULT_STAGES[0] === 'Drawings final' && DEFAULT_STAGES[7] === 'Handover');

console.log('\nPDFs');
const view: InvoiceView = {
  number: 'INV-2026-0001', issuedAt: '2026-12-12T09:00:00Z', dueOn: '2026-12-19', status: 'issued', label: 'Advance', pct: 40,
  amount: inv[0].amount, supply: inv[0].supply, service: inv[0].service, supplyTax: inv[0].supplyTax, serviceTax: inv[0].serviceTax,
  supplyTaxPct: 18, serviceTaxPct: 16, serviceProvince: 'Punjab', paidAmount: 0,
  project: { number: 'P-2026-0001', title: 'Warehouse, Ali', siteAddress: 'Sundar Estate, Lahore', quoteNumber: 'Q-2026-0001', contractTotal: total },
  client: { name: 'Ali Raza', phone: '+92 300 1234567', email: 'ali@example.test' },
  company: { name: 'Al Test Steel (Pvt) Ltd', address: 'Lahore', phone: '', email: '', ntn: '1234567-8', strn: '32-77' },
  pay: s.payment,
};
const text = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
const ip = text(invoicePdf(view));
const money = (n: number) => `Rs ${n.toLocaleString('en-US')}`;
ok('the invoice is a PDF', ip.startsWith('%PDF-1.4') && ip.trimEnd().endsWith('%%EOF'));
ok('it prints the number, amount, both tax lines, NTN and how to pay with the reference', [view.number, money(view.amount), 'Sales tax on goods at 18%', 'Sales tax on services at 16% \\(Punjab\\)', 'NTN 1234567-8', 'PK36SCBL0000001123456702', `Write ${view.number} as the reference`].every(x => ip.includes(x)),
  [view.number, money(view.amount)].map(x => [x, ip.includes(x)]));
ok('it does not call itself a sales tax invoice', !/SALES TAX INVOICE/i.test(ip));
const rp = text(receiptPdf({ invoice: { ...view, paidAmount: 500000 }, payment: { id: 'pm_abcdefgh12345678', amount: 500000, receivedOn: '2026-12-13', method: 'Raast', reference: 'TXN1' }, balanceAfter: view.amount - 500000 }));
ok('the receipt prints the amount received and what is still due', rp.includes(money(500000)) && rp.includes(money(view.amount - 500000)) && rp.includes('Still due on this invoice'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
