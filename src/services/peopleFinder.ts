/**
 * The install owner's key for the supplier of business people
 * (worker/src/routes/peopleFinder.ts). Sent once, to be stored; it never comes back.
 */
import { API_BASE } from './apiBase';
import { sessionToken } from './auth';

/** This month. Money in US cents. */
export interface PeopleCosts {
  found: number; rows: number; saved: number; credits: number; cents: number; spared: number; each: number;
  /** Cents for 1,000 credits, and whether the owner typed it. */ per1000: number; typed: boolean;
  /** What a customer pays for one email. */ sells: number;
  mailed: number; eachMail: number | null; stored: { people: number; addresses: number };
  customers: { owner: string; found: number; saved: number; cents: number }[];
}
export interface PeopleFinderState {
  success: boolean; error?: string; field?: string;
  name?: string; set?: boolean; status?: string; lastError?: string; budget?: { day: number; month: number }; costs?: PeopleCosts;
  tested?: { ok: boolean; error: string };
}
export async function peopleFinder(action: 'status' | 'save' | 'test' | 'remove' | 'price', typed = ''): Promise<PeopleFinderState> {
  try {
    const r = await fetch(`${API_BASE}/api/people-finder.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: sessionToken(), action, ...(typed ? { [action === 'price' ? 'price' : 'apiKey']: typed } : {}) }),
    });
    return await r.json() as PeopleFinderState;
  } catch {
    return { success: false, error: 'Could not reach the server.' };
  }
}
