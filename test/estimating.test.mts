/**
 * The steel estimating engine (worker/src/lib/estimating.ts).
 *
 *   npm run test:estimating
 *
 * The spec's "done when": the same inputs always give the same BOQ, and a rate
 * change reaches new estimates only. Plus the house rule: with a rate or an
 * allowance missing the line says so — no number is made up — and every
 * result is labelled preliminary.
 */
import {
  BLANK_INPUTS, EMPTY_LIBRARY, PRELIMINARY, PRESETS, STEEL_DENSITY, cleanInputs, cleanLibrary, estimate,
  type EstimateInputs, type RateLibrary,
} from '../worker/src/lib/estimating';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d: unknown = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${JSON.stringify(d).slice(0, 400)}`}`); };
const near = (a: number | null, b: number, tol = 0.5) => a !== null && Math.abs(a - b) <= tol;

const at = '2026-12-12';
const d = (v: number) => ({ v, at });
const LIB: RateLibrary = cleanLibrary({
  allowances: {
    'kgm2.peb': d(30), 'kgm2.crane': d(5), purlinSpacingFt: d(5), girtSpacingFt: d(5), purlinKgPerM: d(4),
    plateShellMm: d(6), plateBottomMm: d(8), plateRoofMm: d(5), tonnesPerTrip: d(20),
  },
  rates: {
    steelPerKg: d(300), fabricationPerKg: d(60), paintPerKg: d(20), erectionPerKg: d(40),
    roofSheetPerSqft: d(250), wallSheetPerSqft: d(220), cranePerDay: d(50000), consumablesPct: d(5),
  },
  transport: [{ city: 'Lahore', perTrip: 60000, at }],
});

/* 60 ft span × 100 ft long, 20 ft bays, 20 ft eave, 1:10 slope, walls clad. */
const SHED: EstimateInputs = { ...BLANK_INPUTS, span: 60, length: 100, bay: 20, eave: 20, slope: 10, walls: true, city: 'Lahore' };

console.log('\nA portal frame building, worked by hand');
const e = estimate('peb', SHED, LIB);
ok('labelled preliminary', e.label === PRELIMINARY && PRELIMINARY.includes('engineer'));
const q = (k: string) => e.quantities.find(x => x.key === k)?.value;
ok('6 frames for 100 ft at 20 ft bays', q('frames') === 6, q('frames'));
ok('3 ft rise at the ridge (30 ft half span at 1:10)', q('rise') === 3, q('rise'));
const rafter = Math.sqrt(30 * 30 + 3 * 3);
ok('roof area = 2 × rafter × length', q('roof') === Math.round(2 * rafter * 100), q('roof'));
ok('wall area = sides + gables with their triangles', q('walls') === Math.round(2 * 100 * 20 + 2 * (60 * 20 + 60 * 3 / 2)), q('walls'));
/* Primary: 6000 sq ft = 557.4 m² × 30 kg. Purlins: 2 × (ceil(30.15/5)+1 = 8) = 16 lines × 100 ft. Girts: ceil(20/5)=4 × 2 × 160 ft. */
const primary = 6000 / 10.7639 * 30;
const secondary = (16 * 100 + 4 * 2 * 160) * 0.3048 * 4;
ok('steel = floor m² × allowance + purlins and girts × kg/m', near(e.steelKg, Math.round(primary + secondary)), { got: e.steelKg, want: primary + secondary });
const steel = e.lines.find(l => l.key === 'steel');
ok('steel supply line = kg × rate', steel?.amount === Math.round(e.steelKg! * 300), steel);
const cons = e.lines.find(l => l.key === 'consumables');
ok('consumables = % of steel and fabrication', cons?.amount === Math.round(e.steelKg! * 360 * 0.05), cons);
ok('trucks to Lahore = tonnes ÷ 20, rounded up', e.lines.find(l => l.key === 'transport')?.qty === Math.ceil(e.steelKg! / 20000), e.lines.find(l => l.key === 'transport'));
ok('nothing is missing with a full library', e.missing.length === 0 && e.needs.length === 0, e);
ok('the subtotal is the sum of the lines', e.subtotal === e.lines.reduce((s, l) => s + (l.amount ?? 0), 0));

console.log('\nThe same inputs give the same BOQ');
ok('twice, identical', JSON.stringify(estimate('peb', SHED, LIB)) === JSON.stringify(e));
ok('after a round trip through JSON, identical', JSON.stringify(estimate('peb', cleanInputs(JSON.parse(JSON.stringify(SHED))), cleanLibrary(JSON.parse(JSON.stringify(LIB))))) === JSON.stringify(e));

console.log('\nA rate change reaches new estimates only');
const frozen = JSON.parse(JSON.stringify(LIB)) as RateLibrary;
const dearer = cleanLibrary({ ...LIB, rates: { ...LIB.rates, steelPerKg: d(320) } });
ok('a new estimate uses the new rate', estimate('peb', SHED, dearer).subtotal > e.subtotal);
ok('the saved library still gives the saved total', estimate('peb', SHED, frozen).subtotal === e.subtotal);

console.log('\nNothing is made up');
const bare = estimate('peb', SHED, EMPTY_LIBRARY);
ok('no allowance → no steel weight', bare.steelKg === null);
ok('…but the areas are still measured', (bare.quantities.find(x => x.key === 'roof')?.value ?? 0) > 0);
ok('…and the missing allowance is named', bare.missing.some(m => m.includes('portal frame')), bare.missing);
ok('…and the subtotal is zero, not a guess', bare.subtotal === 0);
const noSteelRate = estimate('peb', SHED, cleanLibrary({ ...LIB, rates: { ...LIB.rates, steelPerKg: { v: null, at } } }));
ok('a missing rate leaves its line unpriced and named', noSteelRate.lines.find(l => l.key === 'steel')?.amount === null && noSteelRate.missing.some(m => m.startsWith('Steel (PKR')));
ok('an unknown city is unpriced, not free', estimate('peb', { ...SHED, city: 'Gilgit' }, LIB).missing.some(m => m.includes('Gilgit')));
ok('a crane without its allowance stops the weight', estimate('peb', { ...SHED, crane: true }, cleanLibrary({ ...LIB, allowances: { ...LIB.allowances, 'kgm2.crane': { v: null, at } } })).steelKg === null);
ok('missing inputs are named', estimate('peb', { ...BLANK_INPUTS }, LIB).needs.length >= 4);

console.log('\nTanks');
/* 100,000 litres, 10 ft high: d = sqrt(4 × 100 / (π × 3.048)). */
const t = estimate('tank-round', { ...BLANK_INPUTS, litres: 100000, tankHeight: 10, tankRoof: true }, LIB);
const h = 3.048, dia = Math.sqrt(400 / (Math.PI * h));
const kg = (Math.PI * dia * h * 6 + Math.PI * dia * dia / 4 * 8 + Math.PI * dia * dia / 4 * 5) / 1000 * STEEL_DENSITY;
ok('cylindrical tank steel = plate areas × thickness × 7850', near(t.steelKg, Math.round(kg)), { got: t.steelKg, want: kg });
const rt = estimate('tank-rect', { ...BLANK_INPUTS, span: 10, length: 20, tankHeight: 8, tankRoof: false }, LIB);
ok('rectangular tank reports its capacity', (rt.quantities.find(x => x.key === 'capacity')?.value ?? 0) > 0);
ok('no roof → no roof plate asked for', !rt.missing.some(m => m.includes('roof')));

console.log('\nCleaning what is sent');
ok('negative and absurd numbers are dropped', cleanInputs({ span: -5, length: 1e9 }).span === 0 && cleanInputs({ length: 1e9 }).length === 0);
ok('unknown library keys are dropped', !('bogus' in (cleanLibrary({ rates: { bogus: d(1) } }).rates as Record<string, unknown>)));
ok('every preset produces an estimate without throwing', PRESETS.every(p => { try { estimate(p.id, SHED, LIB); return true; } catch { return false; } }));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
