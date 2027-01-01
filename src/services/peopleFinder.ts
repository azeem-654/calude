/**
 * The install owner's key for the supplier of business people
 * (worker/src/routes/peopleFinder.ts). Sent once, to be stored; it never comes back.
 */
import { API_BASE } from './apiBase';
import { sessionToken } from './auth';

export interface PeopleFinderState {
  success: boolean; error?: string; field?: string;
  name?: string; set?: boolean; status?: string; lastError?: string; month?: number; budget?: { day: number; month: number };
  tested?: { ok: boolean; error: string };
}
export async function peopleFinder(action: 'status' | 'save' | 'test' | 'remove', apiKey = ''): Promise<PeopleFinderState> {
  try {
    const r = await fetch(`${API_BASE}/api/people-finder.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: sessionToken(), action, ...(apiKey ? { apiKey } : {}) }),
    });
    return await r.json() as PeopleFinderState;
  } catch {
    return { success: false, error: 'Could not reach the server.' };
  }
}
