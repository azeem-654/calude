/**
 * The steel estimating engine (docs/CONSTRUCTION-PLAN.md, Release 3).
 *
 * Pure: the app imports it for the live preview while somebody types, and the
 * Worker runs it again on save (routes/estimates.ts), so a saved estimate is
 * always the server's arithmetic, never a number the browser sent. Same inputs
 * and same library = the same BOQ, to the rupee — nothing here reads a clock,
 * a random number or the network.
 *
 * ── What it knows, and what it is told ──
 * It knows geometry (areas, frame count, member run lengths) and one physical
 * constant, the density of steel. Everything that is a judgement — how many kg
 * of steel a portal frame takes per m², purlin spacing, plate thickness — and
 * every price is the owner's or the engineer's entry in the rate library. With
 * a value missing, the line still shows its quantity and says "needs your
 * rate" instead of guessing: an estimate built on a number nobody chose is the
 * plausible-looking failure CLAUDE.md forbids, and a quote sent from it would
 * be a promise in somebody else's money.
 *
 * Every result carries PRELIMINARY: a preliminary design is not an engineered
 * one. Release 3's design jobs make the registered engineer approve it before
 * a quote exists.
 */

export const PRELIMINARY = 'Preliminary — needs engineer approval';

/** Steel, kg per m³. A physical constant, not an assumption. */
export const STEEL_DENSITY = 7850;
const FT = 0.3048;            // m per ft
const SQFT_PER_M2 = 10.7639;

export type PresetId = 'peb' | 'truss-shed' | 'poultry-shed' | 'canopy' | 'mezzanine' | 'tank-round' | 'tank-rect';

export interface PresetMeta {
  id: PresetId;
  label: string;
  kind: 'building' | 'canopy' | 'mezzanine' | 'tank-round' | 'tank-rect';
  /** The inputs this preset asks for, in the order shown. */
  inputs: (keyof EstimateInputs)[];
}

export const PRESETS: PresetMeta[] = [
  { id: 'peb', label: 'Portal frame building (PEB)', kind: 'building', inputs: ['span', 'length', 'bay', 'eave', 'slope', 'walls', 'crane', 'craneDays', 'city'] },
  { id: 'truss-shed', label: 'Truss shed', kind: 'building', inputs: ['span', 'length', 'bay', 'eave', 'slope', 'walls', 'city'] },
  { id: 'poultry-shed', label: 'Poultry shed', kind: 'building', inputs: ['span', 'length', 'bay', 'eave', 'slope', 'walls', 'city'] },
  { id: 'canopy', label: 'Cantilever canopy', kind: 'canopy', inputs: ['span', 'length', 'bay', 'eave', 'city'] },
  { id: 'mezzanine', label: 'Mezzanine floor', kind: 'mezzanine', inputs: ['span', 'length', 'eave', 'city'] },
  { id: 'tank-round', label: 'Cylindrical water tank', kind: 'tank-round', inputs: ['litres', 'tankHeight', 'tankRoof', 'city'] },
  { id: 'tank-rect', label: 'Rectangular tank', kind: 'tank-rect', inputs: ['span', 'length', 'tankHeight', 'tankRoof', 'city'] },
];

export const presetById = (id: unknown): PresetMeta | undefined => PRESETS.find(p => p.id === id);

/** Feet for lengths (how buildings are asked for in Pakistan), litres for a tank. */
export interface EstimateInputs {
  /** Width across the frames, or a canopy's projection, or a tank's width (ft). */
  span: number;
  /** Along the building (ft). */
  length: number;
  /** Frame spacing (ft). */
  bay: number;
  /** Eave height, or a canopy's / mezzanine's height (ft). */
  eave: number;
  /** Roof slope as 1 in N (10 = 1:10). */
  slope: number;
  /** Side and gable walls clad too. */
  walls: boolean;
  crane: boolean;
  /** Days of crane hire for erection. */
  craneDays: number;
  /** Tank capacity (litres). */
  litres: number;
  /** Tank height (ft). */
  tankHeight: number;
  /** Tank has a steel roof. */
  tankRoof: boolean;
  /** For transport, matched to the library's city list. */
  city: string;
}

export const INPUT_LABEL: Record<keyof EstimateInputs, string> = {
  span: 'Width / span (ft)', length: 'Length (ft)', bay: 'Bay spacing (ft)', eave: 'Eave height (ft)', slope: 'Roof slope (1 in …)',
  walls: 'Walls clad too', crane: 'Overhead crane', craneDays: 'Crane hire for erection (days)',
  litres: 'Capacity (litres)', tankHeight: 'Tank height (ft)', tankRoof: 'Steel roof on the tank', city: 'City',
};

export const BLANK_INPUTS: EstimateInputs = {
  span: 0, length: 0, bay: 0, eave: 0, slope: 0, walls: true, crane: false, craneDays: 0,
  litres: 0, tankHeight: 0, tankRoof: true, city: '',
};

/* ── The rate library ──────────────────────────────────────────────────── */

/** One dated number. `null` = not set yet. */
export interface Dated { v: number | null; at: string }

export const ALLOWANCE_KEYS = [
  'kgm2.peb', 'kgm2.truss-shed', 'kgm2.poultry-shed', 'kgm2.canopy', 'kgm2.mezzanine', 'kgm2.crane',
  'purlinSpacingFt', 'girtSpacingFt', 'purlinKgPerM',
  'plateShellMm', 'plateBottomMm', 'plateRoofMm', 'tonnesPerTrip',
] as const;
export const RATE_KEYS = [
  'steelPerKg', 'fabricationPerKg', 'paintPerKg', 'erectionPerKg',
  'roofSheetPerSqft', 'wallSheetPerSqft', 'deckPerSqft', 'cranePerDay', 'consumablesPct',
] as const;
export type AllowanceKey = typeof ALLOWANCE_KEYS[number];
export type RateKey = typeof RATE_KEYS[number];

export const LIBRARY_LABEL: Record<AllowanceKey | RateKey, string> = {
  'kgm2.peb': 'Primary steel, portal frame building (kg per m² of floor)',
  'kgm2.truss-shed': 'Primary steel, truss shed (kg per m² of floor)',
  'kgm2.poultry-shed': 'Primary steel, poultry shed (kg per m² of floor)',
  'kgm2.canopy': 'Steel, cantilever canopy (kg per m² of roof)',
  'kgm2.mezzanine': 'Steel, mezzanine (kg per m² of floor)',
  'kgm2.crane': 'Extra primary steel for a crane (kg per m² of floor)',
  purlinSpacingFt: 'Purlin spacing (ft)',
  girtSpacingFt: 'Girt spacing (ft)',
  purlinKgPerM: 'Purlin / girt section weight (kg per metre)',
  plateShellMm: 'Tank shell plate (mm)',
  plateBottomMm: 'Tank bottom plate (mm)',
  plateRoofMm: 'Tank roof plate (mm)',
  tonnesPerTrip: 'Steel per truck trip (tonnes)',
  steelPerKg: 'Steel (PKR per kg)',
  fabricationPerKg: 'Fabrication (PKR per kg)',
  paintPerKg: 'Paint (PKR per kg of steel)',
  erectionPerKg: 'Erection (PKR per kg)',
  roofSheetPerSqft: 'Roof sheeting (PKR per sq ft)',
  wallSheetPerSqft: 'Wall sheeting (PKR per sq ft)',
  deckPerSqft: 'Mezzanine deck (PKR per sq ft)',
  cranePerDay: 'Crane hire (PKR per day)',
  consumablesPct: 'Bolts and consumables (% of steel and fabrication)',
};

export interface RateLibrary {
  currency: 'PKR';
  allowances: Partial<Record<AllowanceKey, Dated>>;
  rates: Partial<Record<RateKey, Dated>>;
  /** Transport per truck trip, by city. */
  transport: { city: string; perTrip: number; at: string }[];
}

export const EMPTY_LIBRARY: RateLibrary = { currency: 'PKR', allowances: {}, rates: {}, transport: [] };

const num = (v: unknown, max = 1e12): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
};
const date = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '');

/** A library as stored or as sent: unknown keys dropped, numbers checked, nothing negative. */
export function cleanLibrary(raw: unknown): RateLibrary {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pick = <K extends string>(keys: readonly K[], src: unknown): Partial<Record<K, Dated>> => {
    const o = (src && typeof src === 'object' ? src : {}) as Record<string, unknown>;
    const out: Partial<Record<K, Dated>> = {};
    for (const k of keys) {
      const e = o[k] as { v?: unknown; at?: unknown } | undefined;
      if (!e || typeof e !== 'object') continue;
      const v = e.v === null || e.v === '' ? null : num(e.v);
      if (v === null && e.v !== null && e.v !== '') continue;
      out[k] = { v, at: date(e.at) };
    }
    return out;
  };
  const transport = (Array.isArray(r.transport) ? r.transport : []).slice(0, 200).flatMap(t => {
    const o = (t ?? {}) as Record<string, unknown>;
    const city = String(o.city ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, 60);
    const perTrip = num(o.perTrip);
    return city && perTrip !== null ? [{ city, perTrip, at: date(o.at) }] : [];
  });
  return { currency: 'PKR', allowances: pick(ALLOWANCE_KEYS, r.allowances), rates: pick(RATE_KEYS, r.rates), transport };
}

/** Inputs as sent: every number checked and bounded, unknowns dropped. */
export function cleanInputs(raw: unknown): EstimateInputs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const n = (k: keyof EstimateInputs, max: number) => num(r[k], max) ?? 0;
  return {
    span: n('span', 2000), length: n('length', 5000), bay: n('bay', 200), eave: n('eave', 300), slope: n('slope', 100),
    walls: r.walls !== false, crane: r.crane === true, craneDays: Math.round(n('craneDays', 365)),
    litres: n('litres', 1e8), tankHeight: n('tankHeight', 200), tankRoof: r.tankRoof !== false,
    city: String(r.city ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, 60),
  };
}

/* ── The estimate ──────────────────────────────────────────────────────── */

export interface BoqLine {
  key: string;
  item: string;
  qty: number;
  unit: string;
  /** null when the rate is not in the library. */
  rate: number | null;
  amount: number | null;
  note?: string;
}

export interface Estimate {
  label: typeof PRELIMINARY;
  preset: PresetId;
  /** Geometry, rounded for showing. */
  quantities: { key: string; label: string; value: number; unit: string }[];
  /** Total steel (kg), or null while an allowance it needs is missing. */
  steelKg: number | null;
  lines: BoqLine[];
  /** Sum of the priced lines. */
  subtotal: number;
  /** Lines with no rate, named — a total over them would understate the job. */
  missing: string[];
  /** Inputs the preset needs that are zero or blank. */
  needs: string[];
  notes: string[];
}

const r0 = (n: number) => Math.round(n);
const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * `opts.steelKg` is the engineer's approved weight (a design job's final
 * tonnage): it replaces the computed weight in every steel-driven line, so a
 * quote is priced on what the engineer signed, not on the preliminary
 * allowance. Geometry and the other lines are unchanged.
 */
export function estimate(presetId: PresetId, rawInputs: EstimateInputs, lib: RateLibrary, opts: { steelKg?: number } = {}): Estimate {
  const preset = presetById(presetId) ?? PRESETS[0];
  const i = cleanInputs(rawInputs);
  const A = (k: AllowanceKey) => lib.allowances[k]?.v ?? null;
  const R = (k: RateKey) => lib.rates[k]?.v ?? null;

  const needs = preset.inputs.filter(k => {
    if (k === 'walls' || k === 'crane' || k === 'tankRoof' || k === 'city') return false;
    if (k === 'craneDays') return false;
    if (k === 'slope' && preset.kind !== 'building') return false;
    return !(i[k] as number > 0);
  }).map(k => INPUT_LABEL[k]);

  const quantities: Estimate['quantities'] = [];
  const q = (key: string, label: string, value: number, unit: string) => quantities.push({ key, label, value, unit });
  const lines: BoqLine[] = [];
  const missing: string[] = [];
  const notes: string[] = [];
  const line = (key: string, item: string, qty: number, unit: string, rate: number | null, rateName: string, note?: string) => {
    const amount = rate === null ? null : r0(qty * rate);
    if (rate === null && qty > 0) missing.push(rateName);
    lines.push({ key, item, qty: unit === 'sq ft' ? r0(qty) : r1(qty), unit, rate, amount, ...(note ? { note } : {}) });
  };

  let steelKg: number | null = null;
  let roofSqft = 0;
  let wallSqft = 0;
  let deckSqft = 0;

  if (preset.kind === 'building' || preset.kind === 'canopy' || preset.kind === 'mezzanine') {
    const floorFt2 = i.span * i.length;
    const floorM2 = floorFt2 / SQFT_PER_M2;
    q('floor', preset.kind === 'canopy' ? 'Covered area' : 'Floor area', r0(floorFt2), 'sq ft');

    let primary: number | null = null;
    const allowanceKey = `kgm2.${preset.id}` as AllowanceKey;
    const perM2 = A(allowanceKey);
    if (perM2 === null) missing.push(LIBRARY_LABEL[allowanceKey]);
    else primary = floorM2 * perM2;
    if (preset.kind === 'building' && i.crane) {
      const c = A('kgm2.crane');
      if (c === null) { missing.push(LIBRARY_LABEL['kgm2.crane']); primary = null; } else if (primary !== null) primary += floorM2 * c;
    }

    let secondary = 0;
    let secondaryKnown = true;
    if (preset.kind === 'building') {
      const frames = i.bay > 0 ? Math.ceil(i.length / i.bay) + 1 : 0;
      const half = i.span / 2;
      const rise = i.slope > 0 ? half / i.slope : 0;
      const rafter = Math.sqrt(half * half + rise * rise);
      roofSqft = 2 * rafter * i.length;
      wallSqft = i.walls ? 2 * i.length * i.eave + 2 * (i.span * i.eave + i.span * rise / 2) : 0;
      q('frames', 'Frames', frames, 'no.');
      q('rise', 'Roof rise at the ridge', r1(rise), 'ft');
      q('roof', 'Roof sheeting area', r0(roofSqft), 'sq ft');
      if (i.walls) q('walls', 'Wall sheeting area', r0(wallSqft), 'sq ft');

      const ps = A('purlinSpacingFt'); const gs = A('girtSpacingFt'); const kgm = A('purlinKgPerM');
      if (ps === null || ps <= 0) { missing.push(LIBRARY_LABEL.purlinSpacingFt); secondaryKnown = false; }
      if (i.walls && (gs === null || gs <= 0)) { missing.push(LIBRARY_LABEL.girtSpacingFt); secondaryKnown = false; }
      if (kgm === null) { missing.push(LIBRARY_LABEL.purlinKgPerM); secondaryKnown = false; }
      if (secondaryKnown && ps && kgm !== null) {
        const purlinLines = 2 * (Math.ceil(rafter / ps) + 1);
        const purlinFt = purlinLines * i.length;
        const girtFt = i.walls && gs ? Math.ceil(i.eave / gs) * 2 * (i.length + i.span) : 0;
        q('purlins', 'Purlin run', r0(purlinFt), 'ft');
        if (i.walls) q('girts', 'Girt run', r0(girtFt), 'ft');
        secondary = (purlinFt + girtFt) * FT * kgm;
      }
    } else if (preset.kind === 'canopy') {
      roofSqft = floorFt2;
      const cols = i.bay > 0 ? Math.ceil(i.length / i.bay) + 1 : 0;
      q('columns', 'Columns', cols, 'no.');
    } else {
      deckSqft = floorFt2;
    }
    steelKg = primary !== null && secondaryKnown ? primary + secondary : null;
    notes.push('Foundations, anchor bolts and civil works are not in this estimate: the engineer designs them from the site.');
  } else {
    /* Tanks: plate areas from the shape, weight from thickness × density. */
    const hM = i.tankHeight * FT;
    let shellM2 = 0; let bottomM2 = 0; let roofM2 = 0;
    if (preset.kind === 'tank-round') {
      const vM3 = i.litres / 1000;
      const d = hM > 0 ? Math.sqrt((4 * vM3) / (Math.PI * hM)) : 0;
      shellM2 = Math.PI * d * hM;
      bottomM2 = Math.PI * d * d / 4;
      roofM2 = i.tankRoof ? bottomM2 : 0;
      q('diameter', 'Diameter', r1(d / FT), 'ft');
    } else {
      const l = i.length * FT; const w = i.span * FT;
      shellM2 = 2 * (l + w) * hM;
      bottomM2 = l * w;
      roofM2 = i.tankRoof ? bottomM2 : 0;
      q('capacity', 'Capacity', r0(l * w * hM * 1000), 'litres');
    }
    q('shell', 'Shell plate', r1(shellM2 * SQFT_PER_M2), 'sq ft');
    q('bottom', 'Bottom plate', r1(bottomM2 * SQFT_PER_M2), 'sq ft');
    if (roofM2) q('roofPlate', 'Roof plate', r1(roofM2 * SQFT_PER_M2), 'sq ft');
    const sh = A('plateShellMm'); const bo = A('plateBottomMm'); const ro = A('plateRoofMm');
    if (sh === null) missing.push(LIBRARY_LABEL.plateShellMm);
    if (bo === null) missing.push(LIBRARY_LABEL.plateBottomMm);
    if (roofM2 && ro === null) missing.push(LIBRARY_LABEL.plateRoofMm);
    steelKg = sh !== null && bo !== null && (!roofM2 || ro !== null)
      ? (shellM2 * sh + bottomM2 * bo + roofM2 * (ro ?? 0)) / 1000 * STEEL_DENSITY
      : null;
    notes.push('Plate thicknesses are the engineer’s: a taller tank needs a thicker lower shell, which this preliminary weight does not grade.');
  }

  if (opts.steelKg && opts.steelKg > 0) {
    steelKg = opts.steelKg;
    notes.push('Steel weight is the engineer’s approved figure, not the preliminary allowance.');
  }
  if (steelKg !== null) {
    steelKg = r0(steelKg);
    q('steel', 'Total steel', r1(steelKg / 1000), 'tonnes');
    line('steel', 'Structural steel supply', steelKg, 'kg', R('steelPerKg'), LIBRARY_LABEL.steelPerKg);
    line('fabrication', 'Fabrication', steelKg, 'kg', R('fabricationPerKg'), LIBRARY_LABEL.fabricationPerKg);
    line('paint', 'Surface preparation and paint', steelKg, 'kg', R('paintPerKg'), LIBRARY_LABEL.paintPerKg);
    const pct = R('consumablesPct');
    const sRate = R('steelPerKg'); const fRate = R('fabricationPerKg');
    if (pct === null) missing.push(LIBRARY_LABEL.consumablesPct);
    lines.push({
      key: 'consumables', item: 'Bolts and consumables', qty: pct ?? 0, unit: '% of steel + fabrication',
      rate: pct, amount: pct !== null && sRate !== null && fRate !== null ? r0(steelKg * (sRate + fRate) * pct / 100) : null,
    });
    line('erection', 'Erection', steelKg, 'kg', R('erectionPerKg'), LIBRARY_LABEL.erectionPerKg);
  } else {
    notes.push('Steel weight needs the allowances named below; until then only the areas are measured.');
  }
  if (roofSqft > 0) line('roofSheet', 'Roof sheeting', roofSqft, 'sq ft', R('roofSheetPerSqft'), LIBRARY_LABEL.roofSheetPerSqft);
  if (wallSqft > 0) line('wallSheet', 'Wall sheeting', wallSqft, 'sq ft', R('wallSheetPerSqft'), LIBRARY_LABEL.wallSheetPerSqft);
  if (deckSqft > 0) line('deck', 'Mezzanine deck', deckSqft, 'sq ft', R('deckPerSqft'), LIBRARY_LABEL.deckPerSqft);
  if (preset.kind === 'building' && i.crane && i.craneDays > 0) line('crane', 'Crane hire', i.craneDays, 'days', R('cranePerDay'), LIBRARY_LABEL.cranePerDay);

  if (steelKg !== null && i.city) {
    const tpt = A('tonnesPerTrip');
    const city = lib.transport.find(t => t.city.toLowerCase() === i.city.toLowerCase());
    if (tpt === null || tpt <= 0) missing.push(LIBRARY_LABEL.tonnesPerTrip);
    else {
      const trips = Math.max(1, Math.ceil(steelKg / 1000 / tpt));
      line('transport', `Transport to ${i.city}`, trips, 'trips', city ? city.perTrip : null, `Transport to ${i.city} (PKR per trip)`);
    }
  }

  const subtotal = lines.reduce((s, l) => s + (l.amount ?? 0), 0);
  return { label: PRELIMINARY, preset: preset.id, quantities, steelKg, lines, subtotal, missing: [...new Set(missing)], needs, notes };
}

/** "Rs 1,234,567" — whole rupees, grouped the way the rest of the app groups. */
export const pkr = (n: number) => `Rs ${Math.round(n).toLocaleString('en-US')}`;
