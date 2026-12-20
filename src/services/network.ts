/**
 * The sun dashboard's data: `POST /api/network.php` (worker/src/routes/network.ts).
 * One call returns every business workspace of the active account with the
 * services each uses and the work in them, plus per-service totals.
 */
import type { Network } from '../components/ProtronSun/types';
import { sessionToken } from './auth';
import { getActiveAccountId } from './tenancy';
import { API_BASE } from './apiBase';

export async function loadNetwork(): Promise<Network> {
  const r = await fetch(`${API_BASE}/api/network.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'get', token: sessionToken(), accountId: getActiveAccountId() }),
  });
  const d = await r.json() as { success?: boolean; network?: Network; message?: string };
  if (!d.success || !d.network) throw new Error(d.message || 'Could not load the network.');
  return d.network;
}
