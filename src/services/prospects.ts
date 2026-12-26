/**
 * Finding businesses to approach, from the browser's side.
 *
 * Everything real happens on the Worker (/api/prospects.php): the Google Maps
 * key is the install owner's and never comes near a page, and Overpass and
 * most business websites send no CORS headers anyway.
 */
import { API_BASE } from './apiBase';
import { sessionToken } from './auth';
import { getActiveAccountId } from './tenancy';

/**
 * 'free': business directories — OpenStreetMap's data through Geoapify (or
 * Overpass when it cannot); 'auto' asks for that first. 'register': verified
 * business directories — the official company register (Companies House).
 */
export type ProspectSource = 'free' | 'google' | 'osm' | 'register';

/**
 * What each source is called on screen. The word "free" is not a source's name.
 *
 * `library` is not a source anybody searches: it is the install owner's
 * licensed data, a few of whom a project's daily prospecting may be given
 * (worker/src/prospectFinderTick.ts). Named for what it is — never "found on
 * the web", and never the word "directory" on a customer's screen.
 */
export const SOURCE_NAME: Record<ProspectSource | 'library', string> = {
  free: 'Business directories',
  osm: 'Business directories',
  register: 'Verified business directories',
  google: 'Google Maps',
  library: 'Business contacts database',
};

export interface Prospect {
  ref: string;
  source?: ProspectSource;
  /** Google's place id — the one part of a Google answer that may be kept. */
  placeId?: string;
  name: string;
  phone: string;
  website: string;
  email: string;
  address: string;
  category: string;
  lat: number;
  lon: number;
  /** Two-letter country, when the source says. */
  country?: string;
  /** From the business index: Overture doubts it still exists, or the address was last refreshed on `seen`. */
  doubt?: 'closed' | 'older';
  seen?: string;
  rating?: number | null;
  ratingCount?: number | null;
  mapsUrl?: string;
  temporarilyClosed?: boolean;
  /** From the company register: its number, its public page, when it was formed, and its serving officers. */
  companyNumber?: string;
  registerUrl?: string;
  incorporated?: string;
  officers?: { name: string; role: string }[];
  /** When this row was fetched from its source — stamped on the client from the answer's `fetchedAt`. */
  foundAt?: string;
  /** From the install owner's own Lead library (their licensed files), not a directory search. */
  library?: boolean;
}

/** What to say about a row the business index is less sure of; null for the rest. */
export function doubtOf(p: Pick<Prospect, 'doubt' | 'seen'>): { label: string; why: string } | null {
  if (p.doubt === 'closed') return { label: 'May have closed', why: 'The directory is not sure this business still exists. The address is more likely to bounce.' };
  if (p.doubt === 'older') {
    const year = (p.seen ?? '').slice(0, 4);
    return { label: year ? `Email from ${year}` : 'Older email', why: `This address was last refreshed ${year ? `in ${year}` : 'some time ago'}, so it is more likely to bounce.` };
  }
  return null;
}

export interface Contactable {
  emails: string[];
  /** true accepts mail, false does not, null the check did not run. */
  mx: boolean | null;
  /** Named people Hunter saw published on the web for this site's domain (`findPeople`). */
  people?: FoundPerson[];
  /** Whether the site answered when it was read — the plainest sign the business is still trading. */
  live?: boolean;
  /** When the site was read. */
  checkedAt?: string;
  /** What the business says it does, in its own words (its page description) — read on a fresh visit only. */
  about?: string;
}

/** One address Hunter found published on a page — never one it inferred. */
export interface FoundPerson {
  email: string;
  name: string;
  position: string;
  type: 'personal' | 'generic';
  sources: number;
  confidence: number;
}

/**
 * How far an address was checked, and what that found.
 *
 * `domain_ok` is the free checks' best answer — the domain takes mail; the
 * mailbox itself was not asked. Only a connected verifier says `valid`.
 */
export type CheckStatus = 'valid' | 'domain_ok' | 'risky' | 'invalid' | 'unknown';
export interface Verdict {
  email: string;
  status: CheckStatus;
  reason: string;
  level: 'basic' | 'mailbox';
  provider: string;
  role: boolean;
  free: boolean;
  disposable: boolean;
  checkedAt: string;
}

export interface VerifierAvailability {
  available: boolean;
  provider: string;
  providerName?: string;
  /** Hunter can also search the web for published addresses. */
  finds: boolean;
  /** `no_verifier` or `trial_ended` when not available. */
  code: string;
  left?: { verify: number; find: number };
}

async function call(action: string, extra: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    const r = await fetch(`${API_BASE}/api/prospects.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, token: sessionToken(), accountId: getActiveAccountId(), ...extra }),
    });
    return await r.json() as Record<string, unknown>;
  } catch {
    return { success: false, error: 'Could not reach the server.' };
  }
}

export interface GoogleAvailability {
  available: boolean;
  /** Whether the owner has set the Geoapify key the free directory reads first. */
  geoapify: boolean;
  /** `no_key` (the owner has not set one) or `trial_ended`; empty when available or unknown. */
  code: string;
  error: string;
  verifier: VerifierAvailability;
  /** Verified business directories (the company register): on, or why not. */
  register: { available: boolean; code: string; error: string };
}

/** Can this workspace search Google Maps right now? Spends nothing. */
export async function googleAvailability(): Promise<GoogleAvailability | null> {
  const d = await call('status', {});
  if (d.success !== true) return null;
  const g = (d.google ?? {}) as { available?: boolean; code?: string; error?: string };
  const f = (d.free ?? {}) as { geoapify?: boolean };
  const v = (d.verifier ?? {}) as Partial<VerifierAvailability>;
  return {
    available: g.available === true, geoapify: f.geoapify === true, code: String(g.code ?? ''), error: String(g.error ?? ''),
    register: (() => { const r = (d.register ?? {}) as { available?: boolean; code?: string; error?: string }; return { available: r.available === true, code: String(r.code ?? ''), error: String(r.error ?? '') }; })(),
    verifier: { available: v.available === true, provider: String(v.provider ?? ''), providerName: v.providerName, finds: v.finds === true, code: String(v.code ?? ''), left: v.left },
  };
}

export interface SearchResult {
  /** When the source answered (the server's clock). */
  fetchedAt: string;
  /** Which map answered — the free directory can answer from OpenStreetMap's own servers. */
  source: ProspectSource | '';
  prospects: Prospect[];
  cached: boolean;
  attribution: string;
  nextPageToken: string;
  error: string;
  /** The server's name for the refusal — `no_key`, `trial_ended`, `places_budget`, … */
  code: string;
  /** The box a refusal is about (`prospects.trade`, `prospects.place`), or empty. */
  field: string;
  /** What the server changed about the question, in its words — a whole state searched at its largest town. */
  note?: string;
  /** The day the business details were published (`2026-12-16`), when they come from our own index. */
  asOf?: string;
  /** The place it searched, in full: "Kent" is in England and in Washington state. */
  where?: string;
}

/** `2026-12-16` → "16 Dec 2026". A date with no time, so read as UTC or it slips a day in the Americas. */
export const dayOf = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export async function searchProspects(
  q: { source: ProspectSource | 'auto'; trade?: string; place?: string; query?: string; pageToken?: string; fresh?: boolean },
): Promise<SearchResult> {
  const d = await call('search', q);
  const at = String(d.fetchedAt ?? '') || new Date().toISOString();
  return {
    fetchedAt: at,
    source: (['free', 'google', 'osm', 'register'].includes(String(d.source)) ? d.source : '') as ProspectSource | '',
    /* Every row carries the moment it was fetched, so the screen can show it per row. */
    prospects: ((d.prospects as Prospect[]) ?? []).map(p => ({ ...p, foundAt: p.foundAt ?? at })),
    cached: d.cached === true,
    attribution: String(d.attribution ?? ''),
    nextPageToken: String(d.nextPageToken ?? ''),
    error: d.success === true ? '' : String(d.error ?? 'Search failed.'),
    code: String(d.code ?? ''),
    field: String(d.field ?? ''),
    note: String(d.note ?? ''),
    asOf: /^\d{4}-\d\d-\d\d$/.test(String(d.asOf ?? '')) ? String(d.asOf) : '',
    where: String(d.where ?? ''),
  };
}

/** Published contact details for up to eight at a time. The server caps it too. */
export async function lookupContacts(websites: string[], fresh = false):
Promise<{ contacts: Record<string, Contactable>; error: string }> {
  const d = await call('contacts', { websites, fresh });
  return {
    contacts: (d.contacts as Record<string, Contactable>) ?? {},
    error: d.success === true ? '' : String(d.error ?? 'Lookup failed.'),
  };
}

export interface VerifyResult {
  verdicts: Record<string, Verdict>;
  deep: { asked: boolean; ran: number; provider: string; skipped: number; code: string; error: string };
  error: string;
}

/** Twenty at a time; the server caps it too. `deep` asks the owner's verifier as well. */
export async function verifyEmails(emails: string[], deep: boolean, fresh = false): Promise<VerifyResult> {
  const d = await call('verify', { emails: emails.slice(0, 20), deep, fresh });
  return {
    verdicts: (d.verdicts as Record<string, Verdict>) ?? {},
    deep: (d.deep as VerifyResult['deep']) ?? { asked: deep, ran: 0, provider: '', skipped: 0, code: '', error: '' },
    error: d.success === true ? '' : String(d.error ?? 'The check failed.'),
  };
}

export interface PeopleResult {
  people: Record<string, FoundPerson[]>;
  searched: number;
  skipped: number;
  code: string;
  error: string;
}

/** Hunter's domain search for up to five sites. Spends the owner's credits, so it is only ever asked for. */
export async function findPeople(websites: string[]): Promise<PeopleResult> {
  const d = await call('people', { websites: websites.slice(0, 5) });
  if (d.success !== true) return { people: {}, searched: 0, skipped: websites.length, code: String(d.code ?? ''), error: String(d.error ?? 'The search failed.') };
  return {
    people: (d.people as Record<string, FoundPerson[]>) ?? {},
    searched: Number(d.searched ?? 0), skipped: Number(d.skipped ?? 0), code: String(d.code ?? ''), error: String(d.error ?? ''),
  };
}
