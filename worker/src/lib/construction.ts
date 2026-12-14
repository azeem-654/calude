/**
 * Construction settings, quotation pricing and the approval rules
 * (docs/CONSTRUCTION-PLAN.md, Releases 3 and 4). Pure code: the app imports
 * it for the live preview, the Worker runs it again for anything saved or
 * sent, so a figure the client sees is always the Worker's.
 *
 * ── No invented numbers, here too ──
 *
 * Tax rates, margins, limits and payment milestones are the owner's. A tax
 * rate left blank stops a quote ("set it first") rather than assuming
 * today's federal rate: rates change by budget and by province, and a quote
 * with the wrong tax on it is a quote the business has to honour. The one
 * default is the spec's own: a quote is valid for 10 days.
 *
 * ── Margin means margin ──
 *
 * Margin is a share of the selling price before tax (price = cost ÷ (1 −
 * margin)), the way the owner will read "20% margin" — not a markup on cost.
 * The discount comes off the price, and the margin the rules check is the
 * one left after the discount.
 */
import { PRESETS, presetById, type Estimate, type PresetId } from './estimating';
import { DEFAULT_FOLLOWUP_DAYS, cleanDays } from './quoteFollowup';

export const DEFAULT_VALIDITY_DAYS = 10;

export interface Milestone { label: string; pct: number }

export interface ConstructionSettings {
  company: { name: string; address: string; phone: string; email: string; ntn: string; strn: string };
  /** The registered engineer who signs designs: only this login may approve one. */
  engineer: { name: string; pec: string; email: string };
  /** Who decides a held quote (besides the workspace owner) and is told about it. */
  reviewer: { name: string; email: string; phone: string };
  tax: { supplyPct: number | null; servicePct: number | null; serviceProvince: string };
  quote: {
    validityDays: number;
    defaultMarginPct: number | null;
    milestones: Milestone[];
    scope: string;
    exclusions: string;
    terms: string;
    /** The owner's own Urdu words, shown on the client's page. Never machine-made. */
    urduSummary: string;
    /** When the engineer approves, make the quote and send it if it is inside the limits. */
    autoQuote: boolean;
    /** A Meta-approved utility template for a quote outside the 24-hour window: {{1}} name, {{2}} link. */
    waTemplate: string;
    waLanguage: string;
  };
  limits: {
    minMarginPct: number | null;
    maxDiscountPct: number | null;
    autoSendCapPkr: number | null;
    blockedCities: string[];
    /** Empty = every kind of structure. */
    allowedPresets: PresetId[];
  };
  /** How clients pay milestone invoices (Release 5). No gateway: bank transfer and Raast, matched. */
  payment: {
    bankName: string; accountTitle: string; accountNumber: string; iban: string; raastId: string;
    instructions: string;
    /** Days from issue to due. Blank = due when issued — never an assumed credit period. */
    dueDays: number | null;
  };
  /** The project tracker (Release 5). */
  site: {
    /** The site supervisor's login: marks stages done and uploads photos on every project unless one names another. */
    supervisorName: string; supervisorEmail: string;
    /** The stages a new project starts with. Blank = the spec's eight. */
    stages: string[];
    /** The spec's rule: the next stage waits while its milestone is unpaid. */
    stopWhenUnpaid: boolean;
    /** A Meta-approved utility template for updates outside the 24-hour window: {{1}} name, {{2}} portal link. */
    waTemplate: string;
    waLanguage: string;
  };
  /** Reminders after a quote is sent, and the deal it moves (lib/quoteFollowup.ts; the cron is routes/quoteFollowups.ts). */
  followUp: {
    /** The spec's rule, on by default: reminders until the client replies, accepts, declines or says STOP. */
    on: boolean;
    /** Days after sending. Blank = the spec's 1, 3, 7, 14 and 30. */
    days: number[];
    /** A Meta-approved utility template for a reminder outside the 24-hour window: {{1}} name, {{2}} the quote's link. */
    waTemplate: string;
    waLanguage: string;
    /** The client's deal moves to `sentStageId` when a quote goes out and `wonStageId` when it is accepted. Blank = the Steel construction snapshot's, if installed. */
    pipelineId: string; sentStageId: string; wonStageId: string;
  };
}

/** The spec's stages (Feature Spec → Construction project tracker). Labels, not figures; the owner changes them. */
export const DEFAULT_STAGES = ['Drawings final', 'Material ordered', 'Fabrication', 'Painting', 'Dispatch', 'Erection', 'Snag list', 'Handover'];

/** Can a client be told how to pay? A bank account (title + number or IBAN) or a Raast ID. */
export const hasPaymentDetails = (p: ConstructionSettings['payment']) => !!p.raastId || (!!p.accountTitle && !!(p.iban || p.accountNumber));

export const EMPTY_SETTINGS: ConstructionSettings = {
  company: { name: '', address: '', phone: '', email: '', ntn: '', strn: '' },
  engineer: { name: '', pec: '', email: '' },
  reviewer: { name: '', email: '', phone: '' },
  tax: { supplyPct: null, servicePct: null, serviceProvince: '' },
  quote: {
    validityDays: DEFAULT_VALIDITY_DAYS, defaultMarginPct: null, milestones: [], scope: '', exclusions: '', terms: '',
    urduSummary: '', autoQuote: false, waTemplate: '', waLanguage: '',
  },
  limits: { minMarginPct: null, maxDiscountPct: null, autoSendCapPkr: null, blockedCities: [], allowedPresets: [] },
  payment: { bankName: '', accountTitle: '', accountNumber: '', iban: '', raastId: '', instructions: '', dueDays: null },
  site: { supervisorName: '', supervisorEmail: '', stages: [], stopWhenUnpaid: true, waTemplate: '', waLanguage: '' },
  followUp: { on: true, days: [...DEFAULT_FOLLOWUP_DAYS], waTemplate: '', waLanguage: '', pipelineId: '', sentStageId: '', wonStageId: '' },
};

const str = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, n);
const email = (v: unknown) => { const s = str(v, 200).toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : ''; };
/** A number in range, or null when blank — never 0 for "not set". */
const numOrNull = (v: unknown, min: number, max: number): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null;
};

export function cleanMilestones(raw: unknown): Milestone[] {
  return (Array.isArray(raw) ? raw : []).slice(0, 12).map(m => {
    const r = (m ?? {}) as Record<string, unknown>;
    return { label: str(r.label, 120), pct: numOrNull(r.pct, 0, 100) ?? 0 };
  }).filter(m => m.label || m.pct);
}
export const milestoneTotal = (ms: Milestone[]) => Math.round(ms.reduce((s, m) => s + m.pct, 0) * 100) / 100;

export function cleanSettings(raw: unknown): ConstructionSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Record<string, unknown>>;
  const c = r.company ?? {}, e = r.engineer ?? {}, v = r.reviewer ?? {}, t = r.tax ?? {}, q = r.quote ?? {}, l = r.limits ?? {};
  const p = r.payment ?? {}, st = r.site ?? {}, fu = r.followUp ?? {};
  const days = numOrNull(q.validityDays, 1, 365);
  const due = numOrNull(p.dueDays, 0, 180);
  return {
    company: { name: str(c.name, 160), address: str(c.address, 400), phone: str(c.phone, 40), email: email(c.email), ntn: str(c.ntn, 40), strn: str(c.strn, 40) },
    engineer: { name: str(e.name, 120), pec: str(e.pec, 40), email: email(e.email) },
    reviewer: { name: str(v.name, 120), email: email(v.email), phone: str(v.phone, 40) },
    tax: { supplyPct: numOrNull(t.supplyPct, 0, 50), servicePct: numOrNull(t.servicePct, 0, 50), serviceProvince: str(t.serviceProvince, 60) },
    quote: {
      validityDays: days === null ? DEFAULT_VALIDITY_DAYS : Math.round(days),
      defaultMarginPct: numOrNull(q.defaultMarginPct, 0, 89),
      milestones: cleanMilestones(q.milestones),
      scope: str(q.scope, 3000), exclusions: str(q.exclusions, 3000), terms: str(q.terms, 5000), urduSummary: str(q.urduSummary, 2000),
      autoQuote: q.autoQuote === true,
      waTemplate: str(q.waTemplate, 120), waLanguage: str(q.waLanguage, 20),
    },
    limits: {
      minMarginPct: numOrNull(l.minMarginPct, 0, 89),
      maxDiscountPct: numOrNull(l.maxDiscountPct, 0, 100),
      autoSendCapPkr: numOrNull(l.autoSendCapPkr, 0, 1e13),
      blockedCities: (Array.isArray(l.blockedCities) ? l.blockedCities : []).map(x => str(x, 60)).filter(Boolean).slice(0, 50),
      allowedPresets: (Array.isArray(l.allowedPresets) ? l.allowedPresets : []).filter(x => presetById(x)).slice(0, PRESETS.length) as PresetId[],
    },
    payment: {
      bankName: str(p.bankName, 120), accountTitle: str(p.accountTitle, 160),
      accountNumber: str(p.accountNumber, 40).replace(/\s+/g, ' '), iban: str(p.iban, 40).replace(/\s+/g, '').toUpperCase(),
      raastId: str(p.raastId, 60), instructions: str(p.instructions, 1000),
      dueDays: due === null ? null : Math.round(due),
    },
    site: {
      supervisorName: str(st.supervisorName, 120), supervisorEmail: email(st.supervisorEmail),
      stages: (Array.isArray(st.stages) ? st.stages : []).map(x => str(x, 80)).filter(Boolean).slice(0, 30),
      stopWhenUnpaid: st.stopWhenUnpaid !== false,
      waTemplate: str(st.waTemplate, 120), waLanguage: str(st.waLanguage, 20),
    },
    followUp: {
      on: fu.on !== false,
      days: cleanDays(fu.days),
      waTemplate: str(fu.waTemplate, 120), waLanguage: str(fu.waLanguage, 20),
      pipelineId: str(fu.pipelineId, 80), sentStageId: str(fu.sentStageId, 80), wonStageId: str(fu.wonStageId, 80),
    },
  };
}

/* ── Pricing a quote ─────────────────────────────────────────────────────── */

/** Lines that are a service (provincial sales tax); everything else is supply of goods (federal). */
export const SERVICE_KEYS = new Set(['erection', 'crane']);

export interface ClientLine { item: string; qty: number; unit: string; amount: number; part: 'supply' | 'service' }
export interface ClientFigures {
  lines: ClientLine[];
  supply: number;
  service: number;
  supplyTaxPct: number;
  supplyTax: number;
  serviceTaxPct: number;
  serviceTax: number;
  serviceProvince: string;
  total: number;
  milestones: (Milestone & { amount: number })[];
  steelKg: number | null;
  quantities: Estimate['quantities'];
}
export interface InternalFigures { cost: number; marginPct: number; discountPct: number; actualMarginPct: number; beforeDiscount: number }

export type Priced =
  | { ok: true; client: ClientFigures; internal: InternalFigures }
  | { ok: false; error: string; field: string };

export function priceQuote(approved: Estimate, marginPct: unknown, discountPct: unknown, milestones: Milestone[], s: ConstructionSettings): Priced {
  if (approved.missing.length) return { ok: false, error: `These have no rate yet, so the total would be short: ${approved.missing.join(', ')}. Set them in the rate library and approve the design again.`, field: 'q.margin' };
  const m = numOrNull(marginPct, 0, 89);
  if (m === null) return { ok: false, error: 'Set the margin: a share of the price before tax, from 0 to 89%.', field: 'q.margin' };
  const d = discountPct === '' || discountPct === undefined || discountPct === null ? 0 : numOrNull(discountPct, 0, 100);
  if (d === null) return { ok: false, error: 'The discount is a percentage from 0 to 100.', field: 'q.discount' };
  if (s.tax.supplyPct === null || s.tax.servicePct === null) {
    return { ok: false, error: 'Set both sales tax rates in Construction settings first (supply of steel, and erection as a service). A quote is never sent with a guessed tax.', field: 'q.margin' };
  }
  if (!milestones.length || milestoneTotal(milestones) !== 100) return { ok: false, error: 'The payment milestones must add up to 100%.', field: 'q.milestones' };
  if (milestones.some(x => !x.label)) return { ok: false, error: 'Name every payment milestone (for example "Advance with order").', field: 'q.milestones' };

  const priced = approved.lines.filter(l => (l.amount ?? 0) > 0);
  if (!priced.length) return { ok: false, error: 'The approved design has nothing priced in it.', field: 'q.margin' };
  const cost = priced.reduce((t, l) => t + (l.amount ?? 0), 0);
  let beforeDiscount = 0;
  const lines: ClientLine[] = priced.map(l => {
    const price = (l.amount ?? 0) / (1 - m / 100);
    beforeDiscount += price;
    /* A line priced as a percentage (bolts and consumables) is one lot to the client: "5 % of steel" is our working, not their quantity. */
    const pct = l.unit.startsWith('%');
    return { item: l.item, qty: pct ? 1 : l.qty, unit: pct ? 'lot' : l.unit, amount: Math.round(price * (1 - d / 100)), part: SERVICE_KEYS.has(l.key) ? 'service' : 'supply' };
  });
  const supply = lines.filter(l => l.part === 'supply').reduce((t, l) => t + l.amount, 0);
  const service = lines.filter(l => l.part === 'service').reduce((t, l) => t + l.amount, 0);
  const supplyTax = Math.round(supply * s.tax.supplyPct / 100);
  const serviceTax = Math.round(service * s.tax.servicePct / 100);
  const total = supply + service + supplyTax + serviceTax;
  const net = supply + service;
  let left = total;
  const ms = milestones.map((x, i) => {
    const amount = i === milestones.length - 1 ? left : Math.round(total * x.pct / 100);
    left -= amount;
    return { ...x, amount };
  });
  return {
    ok: true,
    client: {
      lines, supply, service, supplyTaxPct: s.tax.supplyPct, supplyTax, serviceTaxPct: s.tax.servicePct, serviceTax,
      serviceProvince: s.tax.serviceProvince, total, milestones: ms, steelKg: approved.steelKg, quantities: approved.quantities,
    },
    internal: {
      cost, marginPct: m, discountPct: d, beforeDiscount: Math.round(beforeDiscount),
      actualMarginPct: net > 0 ? Math.round(((net - cost) / net) * 1000) / 10 : 0,
    },
  };
}

/* ── The approval rules ──────────────────────────────────────────────────── */

/**
 * Why a quote may not go out on its own — empty when it may. A limit left
 * blank does not mean "no limit": with nothing to compare against, a person
 * decides every quote until the owner sets them.
 */
export function holdReasons(q: { actualMarginPct: number; discountPct: number; total: number; city: string; preset: PresetId }, l: ConstructionSettings['limits']): string[] {
  const out: string[] = [];
  if (l.minMarginPct === null || l.maxDiscountPct === null || l.autoSendCapPkr === null) {
    out.push('Your approval limits are not all set (Construction settings), so a person approves every quote until they are.');
  }
  if (l.minMarginPct !== null && q.actualMarginPct < l.minMarginPct) out.push(`Margin after discount is ${q.actualMarginPct}%, under your minimum of ${l.minMarginPct}%.`);
  if (l.maxDiscountPct !== null && q.discountPct > l.maxDiscountPct) out.push(`Discount of ${q.discountPct}% is over your limit of ${l.maxDiscountPct}%.`);
  if (l.autoSendCapPkr !== null && q.total > l.autoSendCapPkr) out.push(`Total of Rs ${q.total.toLocaleString('en-US')} is over the Rs ${l.autoSendCapPkr.toLocaleString('en-US')} you allow to go out on its own.`);
  if (q.city && l.blockedCities.some(c => c.toLowerCase() === q.city.toLowerCase())) out.push(`${q.city} is on your list of cities a person must approve.`);
  if (l.allowedPresets.length && !l.allowedPresets.includes(q.preset)) out.push(`${presetById(q.preset)?.label ?? q.preset} is not a scope you quote automatically.`);
  return out;
}

/** Whole days from today: the date a quote sent now stops being acceptable (end of that day, UTC). */
export function validUntil(fromIso: string, days: number): string {
  const d = new Date(fromIso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const isExpired = (validUntilDay: string, nowIso: string) => !!validUntilDay && nowIso.slice(0, 10) > validUntilDay;

/* ── What the client sees ────────────────────────────────────────────────── */

/**
 * One quote version as the client's page and the PDF show it. Built from
 * the row's `client` figures and `terms` snapshot only, so neither can show
 * cost, margin or discount.
 */
export interface QuoteView {
  number: string;
  version: number;
  status: string;
  title: string;
  structure: string;
  issuedAt: string;
  validUntil: string;
  expired: boolean;
  client: { name: string; phone: string; email: string; city: string };
  company: ConstructionSettings['company'];
  engineer: { name: string; pec: string; drawingVersion: number; approvedAt: string };
  figures: ClientFigures;
  scope: string;
  exclusions: string;
  terms: string;
  urduSummary: string;
  hasDrawing: boolean;
  accepted: { name: string; at: string; ip: string } | null;
}

/** The snapshot a quote keeps of the words and names it was sent with. */
export interface QuoteTerms {
  company: ConstructionSettings['company'];
  engineer: QuoteView['engineer'];
  structure: string;
  title: string;
  validityDays: number;
  milestones: Milestone[];
  scope: string;
  exclusions: string;
  terms: string;
  urduSummary: string;
}
