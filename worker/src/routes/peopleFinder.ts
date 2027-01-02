/**
 * /api/people-finder.php — the owner's key for the supplier of business people
 * (Icypeas, lib/people.ts): who has a job at a company now, and their work
 * address. Campaigns ask it when a company's own website does not say.
 *
 * Install owner only, like the email verifier beside it on Platform services.
 * The key is encrypted and never returned. The same card shows what people cost
 * this month, and what was spared because they are kept (lib/peopleKnown.ts).
 */
import { userFromToken, type Env } from '../lib/db';
import { BUDGET } from '../lib/emailVerify';
import { body, fail, json } from '../lib/http';
import { SUPPLIER, installPeopleKey, markPeopleKey, peoplePrice, removePeopleKey, savePeopleKey, savePeoplePrice, testPeopleKey } from '../lib/people';
import { LIST_PRICE, peopleCosts } from '../lib/peopleKnown';
import { CREDIT } from '../lib/allowances';

export async function peopleFinderState(env: Env) {
  const [k, price] = await Promise.all([installPeopleKey(env), peoplePrice(env)]);
  return {
    name: SUPPLIER, set: !!k, status: k?.status ?? 'none', lastError: k?.lastError ?? '', updatedAt: k?.updatedAt ?? null,
    budget: BUDGET.people, costs: { ...(await peopleCosts(env, price || LIST_PRICE)), typed: price > 0, sells: CREDIT.email },
  };
}

export async function handlePeopleFinder(req: Request, env: Env): Promise<Response> {
  const d = await body<{ token?: string; action?: string; apiKey?: string; price?: unknown }>(req);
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
  if (act === 'price') {
    if (!await installPeopleKey(env)) return fail('No people finder is connected yet.', 200, { field: 'people.key' });
    const cents = Math.round(Number(String(d.price ?? '').replace(/[$,\s]/g, '').trim() || NaN) * 100);
    if (!(cents >= 10 && cents <= 50_000)) return fail('Type what you pay for 1,000 credits, in US dollars, between 0.10 and 500.', 200, { field: 'people.price' });
    await savePeoplePrice(env, cents);
    return state();
  }
  if (act === 'remove') { await removePeopleKey(env); return state(); }
  return fail(`"${act}" is not something this endpoint does.`);
}
