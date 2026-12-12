/**
 * What kind of business a workspace is, what it wants first, and which modules
 * its menus show (owner's request E1, 2026-12-11).
 *
 * A plumber signing up met twenty-odd modules — funnels, a blog engine, a shop,
 * a video studio — and could not see the three they came for. So a new account
 * is asked two one-tap questions (Onboarding/BusinessSetup.tsx) and the menus
 * start with the modules that business uses. Settings → Features has a switch
 * for every one.
 *
 * ── Hidden is never removed ──
 * A hidden module is only left out of the top bar, the "More" panel and the
 * phone Menu. Its address still works, search still finds it, and opening it
 * by a link switches it back on (`revealPath`, called on every route change),
 * because a link somebody followed is a stronger signal than a guess made at
 * sign-up. Nothing is deleted or switched off on the server.
 *
 * ── Existing accounts ──
 * No record means everything shown — today's app. Only an account just made
 * on the sign-up form in this browser is asked (`markAskBusiness`), so nobody
 * who already works here finds their menu shrunk overnight.
 *
 * Kept in `crm_business_setup`, a per-workspace key, so it follows the login
 * to another device through the ordinary sync (serverData.ts). This file must
 * not import the session module: navModel.ts reads it, and Protron's tests load
 * navModel without a browser session.
 */

export type BusinessType = 'home-services' | 'construction' | 'health' | 'beauty' | 'professional' | 'shop' | 'agency' | 'other';
export type Goal = 'customers' | 'replies' | 'booking' | 'social';

export const BUSINESS_TYPES: { id: BusinessType; label: string; hint: string }[] = [
  { id: 'home-services', label: 'Home services', hint: 'Plumbing, HVAC, roofing, cleaning, landscaping' },
  { id: 'construction', label: 'Construction', hint: 'Steel buildings, sheds, tanks, fabrication, contracting' },
  { id: 'health', label: 'Health', hint: 'Clinic, dentist, physio, therapy' },
  { id: 'beauty', label: 'Beauty & wellness', hint: 'Salon, spa, barber, fitness' },
  { id: 'professional', label: 'Professional services', hint: 'Accounting, legal, consulting, real estate' },
  { id: 'shop', label: 'Shop or restaurant', hint: 'Retail, online store, café, restaurant' },
  { id: 'agency', label: 'Agency', hint: 'I run marketing for other businesses' },
  { id: 'other', label: 'Something else', hint: 'Show me everything' },
];

export const GOALS: { id: Goal; label: string }[] = [
  { id: 'customers', label: 'More customers' },
  { id: 'replies', label: 'Faster replies' },
  { id: 'booking', label: 'Online booking' },
  { id: 'social', label: 'Social posts' },
];

/** At most two goals: "what first" stops meaning anything when it is all four. */
export const MAX_GOALS = 2;

/**
 * Never hidden: where you land, the thing that does the work, the people, the
 * inbox, and the two screens needed to change anything — including bringing a
 * module back.
 */
export const ALWAYS_SHOWN = new Set(['/', '/autopilot', '/contacts', '/conversations', '/settings', '/billing']);

/**
 * What each kind of business starts without. Chosen by what that business
 * does not do (a salon has no sales pipeline, a shop no booking page), not by
 * what we would like it to try — the switch is one tap away either way.
 */
const START_HIDDEN: Record<BusinessType, string[]> = {
  'home-services': ['/funnels', '/blog-automation', '/video-studio', '/sell', '/estimating', '/design-reviews', '/quotations', '/project-tracker'],
  construction: ['/funnels', '/blog-automation', '/video-studio', '/sell'],
  health: ['/funnels', '/pipelines', '/video-studio', '/sell', '/jobs', '/estimating', '/design-reviews', '/quotations', '/project-tracker'],
  beauty: ['/funnels', '/pipelines', '/blog-automation', '/jobs', '/estimating', '/design-reviews', '/quotations', '/project-tracker'],
  professional: ['/video-studio', '/sell', '/jobs', '/estimating', '/design-reviews', '/quotations', '/project-tracker'],
  shop: ['/pipelines', '/scheduling', '/jobs', '/funnels', '/estimating', '/design-reviews', '/quotations', '/project-tracker'],
  agency: [],
  other: [],
};

/** What a goal needs on the menu, whatever the business type would hide. */
const GOAL_SHOWS: Record<Goal, string[]> = {
  customers: ['/funnels', '/marketing', '/prospecting'],
  replies: ['/engagement', '/conversations'],
  booking: ['/scheduling', '/calendar'],
  social: ['/social-creator', '/video-studio'],
};

/*
 * ── Words and starting defaults per kind of business ──
 * The plan's second step (owner, 2026-12-11): a dentist adds a patient, a
 * salon a client, a plumber a customer — and a plumber's booking page should
 * offer a free estimate at the house, not a "30 Minute Meeting" on video.
 * Only the noun for the people on the Contacts screen changes; the menu still
 * says Contacts, so search, Protron and the help pages keep one name for it.
 * No type chosen (every account made before today, Skip, "Something else")
 * keeps today's words exactly.
 */
export interface BusinessProfile {
  /** The people they serve: singular, lower case. */
  person: string;
  people: string;
  /** The booking page they start with; null leaves the default alone (a shop takes no bookings). */
  booking: { title: string; duration: number; description: string; location: string } | null;
  /** One box the quick Add form shows after Name, Email and Phone — the one this business always asks. */
  quickField: 'address' | 'company' | null;
}

export const BUSINESS_PROFILES: Record<BusinessType, BusinessProfile> = {
  'home-services': {
    person: 'customer', people: 'customers', quickField: 'address',
    booking: { title: 'Free estimate', duration: 60, description: 'Pick a time for us to come out, look at the job and give you a price.', location: 'At your address' },
  },
  construction: {
    person: 'client', people: 'clients', quickField: 'address',
    booking: { title: 'Site visit', duration: 60, description: 'Pick a time for our engineer to visit the site, take measurements and talk through the building you need.', location: 'At your site' },
  },
  health: {
    person: 'patient', people: 'patients', quickField: null,
    booking: { title: 'Appointment', duration: 30, description: 'Book an appointment with us.', location: 'At our practice' },
  },
  beauty: {
    person: 'client', people: 'clients', quickField: null,
    booking: { title: 'Appointment', duration: 45, description: 'Book your next appointment.', location: 'At our studio' },
  },
  professional: {
    person: 'client', people: 'clients', quickField: 'company',
    booking: { title: 'Consultation', duration: 30, description: 'Book a consultation to talk through what you need.', location: 'Video Call' },
  },
  shop: { person: 'customer', people: 'customers', quickField: null, booking: null },
  agency: {
    person: 'client', people: 'clients', quickField: 'company',
    booking: { title: 'Strategy call', duration: 30, description: 'Book a call to talk about your marketing.', location: 'Video Call' },
  },
  other: { person: 'contact', people: 'contacts', quickField: null, booking: null },
};

/** The chosen kind of business's profile, or null when none was chosen. */
export function businessProfile(): BusinessProfile | null {
  const t = loadBusinessSetup()?.businessType;
  return t && t !== 'other' ? BUSINESS_PROFILES[t] : null;
}

/** The app's own starting booking page (AppContext's defaultSchedule), untouched. */
const STOCK_BOOKING_TITLE = '30 Minute Meeting';
const STOCK_BOOKING_DESCRIPTION = 'Schedule a meeting with me.';

/**
 * The booking settings to apply for this kind of business — only while the
 * booking page is still the app's stock one. Somebody who has already named
 * their page keeps it, so "Use its starting set" later never overwrites work.
 */
export function bookingDefaultsFor(type: BusinessType, current: { title?: string; description?: string; duration?: number }):
  { title: string; duration: number; description: string; location: string } | null {
  const b = BUSINESS_PROFILES[type].booking;
  if (!b) return null;
  const stock = (current.title ?? '') === STOCK_BOOKING_TITLE && (current.description ?? '') === STOCK_BOOKING_DESCRIPTION
    && (current.duration ?? 30) === 30;
  return stock ? b : null;
}

export interface BusinessSetup {
  businessType: BusinessType | '';
  goals: Goal[];
  /** Module paths left out of the menus. */
  hidden: string[];
  /** True when they pressed Skip: asked once, today's app kept. */
  skipped?: boolean;
  at: string;
}

const KEY = 'crm_business_setup';
export const BUSINESS_SETUP_EVENT = 'pc-business-setup';

export function loadBusinessSetup(): BusinessSetup | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as BusinessSetup | null;
    return v && typeof v === 'object' && Array.isArray(v.hidden) ? v : null;
  } catch { return null; }
}

export function saveBusinessSetup(v: BusinessSetup): void {
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* storage off: today's app stays */ }
  try { window.dispatchEvent(new CustomEvent(BUSINESS_SETUP_EVENT)); } catch { /* no window in tests */ }
}

/** The modules a new business of this type, wanting these things, starts without. */
export function defaultHidden(type: BusinessType, goals: Goal[]): string[] {
  const keep = new Set(goals.flatMap(g => GOAL_SHOWS[g]));
  return START_HIDDEN[type].filter(p => !keep.has(p) && !ALWAYS_SHOWN.has(p));
}

/** Whether this module is left out of the menus. */
export function isHidden(path: string): boolean {
  const base = path.split('?')[0];
  if (ALWAYS_SHOWN.has(base)) return false;
  return !!loadBusinessSetup()?.hidden.includes(base);
}

export function setHidden(path: string, hidden: boolean): void {
  const cur = loadBusinessSetup() ?? { businessType: '', goals: [], hidden: [], at: new Date().toISOString() };
  const base = path.split('?')[0];
  if (ALWAYS_SHOWN.has(base)) return;
  const next = new Set(cur.hidden);
  if (hidden) next.add(base); else next.delete(base);
  saveBusinessSetup({ ...cur, hidden: [...next] });
}

/**
 * Opened by a link or a search: put it back on the menu. Called on every
 * route change, so it must be cheap when nothing is hidden.
 */
export function revealPath(pathname: string): void {
  const cur = loadBusinessSetup();
  if (!cur?.hidden.length) return;
  const hit = cur.hidden.find(p => pathname === p || pathname.startsWith(`${p}/`));
  if (hit) setHidden(hit, false);
}

/*
 * "Ask this browser's next new account" — set by the sign-up form, read by
 * Onboarding/BusinessSetup.tsx. Not `crm_`: it exists before there is a
 * workspace to scope it to, like the referral code. A day is plenty: the
 * questions open on the first screen after sign-up.
 */
const ASK_KEY = 'pc_ask_business';
export function markAskBusiness(): void {
  try { localStorage.setItem(ASK_KEY, String(Date.now())); } catch { /* storage off: not asked */ }
}
export function askBusinessPending(): boolean {
  try {
    const at = Number(localStorage.getItem(ASK_KEY) || 0);
    return at > 0 && Date.now() - at < 86_400_000;
  } catch { return false; }
}
export function clearAskBusiness(): void {
  try { localStorage.removeItem(ASK_KEY); } catch { /* nothing to clear */ }
}

/** Said they are an agency: the agency screens belong in their menus (navModel.runsClients). */
export function saidAgency(): boolean {
  return loadBusinessSetup()?.businessType === 'agency';
}
