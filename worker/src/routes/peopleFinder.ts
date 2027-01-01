/**
 * /api/people-finder.php — the owner's key for the supplier of business people
 * (Icypeas, lib/people.ts): who has a job at a company now, and their work
 * address. Campaigns ask it when a company's own website does not say.
 *
 * Install owner only, like the email verifier beside it on Platform services.
 * The key is encrypted and never returned.
 */
import { userFromToken, type Env } from '../lib/db';
import { BUDGET, monthTotals } from '../lib/emailVerify';
import { body, fail, json } from '../lib/http';
import { SUPPLIER, installPeopleKey, markPeopleKey, removePeopleKey, savePeopleKey, testPeopleKey } from '../lib/people';

export async function peopleFinderState(env: Env) {
  const k = await installPeopleKey(env);
  return {
    name: SUPPLIER, set: !!k, status: k?.status ?? 'none', lastError: k?.lastError ?? '', updatedAt: k?.updatedAt ?? null,
    month: (await monthTotals(env)).people, budget: BUDGET.people,
  };
}

export async function handlePeopleFinder(req: Request, env: Env): Promise<Response> {
  const d = await body<{ token?: string; action?: string; apiKey?: string }>(req);
  const user = await userFromToken(env.DB, d.token);
  if (!user) return fail('Sign in again. This needs a current session.', 401, { code: 'unauthorised' });
  if (user.role !== 'agency' || user.accountId) return fail('Only the owner of this installation connects the people finder.', 403, { code: 'not_owner' });
  const act = String(d.action ?? 'status');
  const state = async (tested?: { ok: boolean; error: string }) => json({ success: true, ...(tested ? { tested } : {}), ...(await peopleFinderState(env)) });

  if (act === 'status') return state();
  if (act === 'save') {
    const apiKey = String(d.apiKey ?? '').trim();
    if (!apiKey) return fail('Paste the API key first.', 200, { field: 'people.key' });
    if (!/^[\w.-]{16,300}$/.test(apiKey)) return fail(`That does not look like an ${SUPPLIER} API key. It is one long word, without spaces.`, 200, { field: 'people.key' });
    await savePeopleKey(env, apiKey);
    /* Proved at once, on a call that costs nothing. */
    const t = await testPeopleKey(env, apiKey);
    await markPeopleKey(env, t.ok, t.error);
    return state(t);
  }
  if (act === 'test') {
    const k = await installPeopleKey(env);
    if (!k) return fail('No people finder is connected yet.', 200, { field: 'people.key' });
    const t = await testPeopleKey(env, k.key);
    await markPeopleKey(env, t.ok, t.error);
    return state(t);
  }
  if (act === 'remove') { await removePeopleKey(env); return state(); }
  return fail(`"${act}" is not something this endpoint does.`);
}
