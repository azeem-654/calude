/**
 * /api/estimates.php — the rate library and saved steel estimates
 * (docs/CONSTRUCTION-PLAN.md, Release 3; the engine is lib/estimating.ts).
 *
 * Every action names a workspace (`accountId`) and is checked with
 * `workspaceAccess` — the session existing is not permission. A saved
 * estimate's figures are computed here from the inputs and the library as
 * stored, never taken from the request: the browser's preview is a courtesy,
 * and a quote (Release 4) will be built from these rows.
 *
 * Actions: rates_get, rates_save, list, get, save, delete.
 */
import { body, fail, json } from '../lib/http';
import { nowIso, userFromToken, workspaceAccess, type Env } from '../lib/db';
import { EMPTY_LIBRARY, cleanInputs, cleanLibrary, estimate, presetById, type RateLibrary } from '../lib/estimating';

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, n);
const newId = () => `est_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

async function library(env: Env, accountId: string): Promise<{ lib: RateLibrary; updatedAt: string; updatedBy: string }> {
  const row = await env.DB.prepare('SELECT data, updated_at, updated_by FROM crm_estimate_rates WHERE account_id = ?')
    .bind(accountId).first<{ data: string; updated_at: string; updated_by: string }>();
  if (!row) return { lib: EMPTY_LIBRARY, updatedAt: '', updatedBy: '' };
  let parsed: unknown = null;
  try { parsed = JSON.parse(row.data); } catch { /* a damaged row reads as empty, never as someone's guess */ }
  return { lib: cleanLibrary(parsed), updatedAt: row.updated_at, updatedBy: row.updated_by };
}

interface Row {
  id: string; title: string; client: string; contact_id: string; preset: string; inputs: string; rates: string;
  result: string; steel_kg: number | null; subtotal: number; status: string; created_by: string; created_at: string; updated_at: string;
}
const shape = (r: Row, full: boolean) => ({
  id: r.id, title: r.title, client: r.client, contactId: r.contact_id, preset: r.preset,
  steelKg: r.steel_kg, subtotal: r.subtotal, status: r.status, createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at,
  ...(full ? { inputs: JSON.parse(r.inputs), rates: JSON.parse(r.rates), result: JSON.parse(r.result) } : {}),
});

export async function handleEstimates(req: Request, env: Env): Promise<Response> {
  const d = await body<Record<string, unknown>>(req);
  const action = String(d.action ?? '');
  const user = await userFromToken(env.DB, d.token as string | undefined);
  if (!user) return fail('Sign in again.', 401, { code: 'signed_out' });

  const accountId = clip(d.accountId, 120);
  if (!accountId || !/^[\w.:@-]{1,120}$/.test(accountId)) return fail('Name the workspace.', 400);
  const access = await workspaceAccess(env.DB, user, accountId);
  if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403, { code: access.code ?? 'not_yours' });
  /* A client login sees its agency's work; it does not set prices or save estimates. */
  const canEdit = user.role === 'agency';

  if (action === 'rates_get') {
    const l = await library(env, accountId);
    return json({ success: true, library: l.lib, updatedAt: l.updatedAt, updatedBy: l.updatedBy });
  }

  if (action === 'rates_save') {
    if (!canEdit) return fail('Only the business can change its rates.', 403, { code: 'not_allowed' });
    const lib = cleanLibrary(d.library);
    /* Dates are the server's: a rate edited now is dated today, one left alone keeps its date. */
    const prev = (await library(env, accountId)).lib;
    const today = nowIso().slice(0, 10);
    for (const group of ['allowances', 'rates'] as const) {
      const cur = lib[group] as Record<string, { v: number | null; at: string }>;
      const old = prev[group] as Record<string, { v: number | null; at: string } | undefined>;
      for (const k of Object.keys(cur)) cur[k] = { v: cur[k].v, at: old[k] && old[k]!.v === cur[k].v ? old[k]!.at : today };
    }
    lib.transport = lib.transport.map(t => {
      const o = prev.transport.find(p => p.city.toLowerCase() === t.city.toLowerCase());
      return { ...t, at: o && o.perTrip === t.perTrip ? o.at : today };
    });
    await env.DB.prepare(
      `INSERT INTO crm_estimate_rates (account_id, data, updated_at, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT(account_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    ).bind(accountId, JSON.stringify(lib), nowIso(), user.email).run();
    return json({ success: true, library: lib });
  }

  if (action === 'list') {
    const { results } = await env.DB.prepare(
      'SELECT * FROM crm_estimates WHERE account_id = ? ORDER BY updated_at DESC LIMIT 200',
    ).bind(accountId).all<Row>();
    return json({ success: true, estimates: (results ?? []).map(r => shape(r, false)) });
  }

  const id = clip(d.id, 40);

  if (action === 'get') {
    const r = await env.DB.prepare('SELECT * FROM crm_estimates WHERE id = ? AND account_id = ?').bind(id, accountId).first<Row>();
    if (!r) return fail('That estimate is not in this workspace.', 404, { code: 'not_found' });
    return json({ success: true, estimate: shape(r, true) });
  }

  if (action === 'save') {
    if (!canEdit) return fail('Only the business can save estimates.', 403, { code: 'not_allowed' });
    const preset = presetById(d.preset);
    if (!preset) return fail('Choose what is being built.', 200, { field: 'est.preset' });
    const title = clip(d.title, 120);
    if (!title) return fail('Give the estimate a name, such as the client and the building.', 200, { field: 'est.title' });
    const inputs = cleanInputs(d.inputs);
    /* A saved estimate is priced with the library as it is now, and keeps it. */
    const lib = (await library(env, accountId)).lib;
    const result = estimate(preset.id, inputs, lib);
    if (result.needs.length) return fail(`Fill in: ${result.needs.join(', ')}.`, 200, { field: 'est.inputs' });
    const now = nowIso();
    if (id) {
      /* An update keeps its id only inside this workspace: the WHERE refuses a foreign row. */
      const upd = await env.DB.prepare(
        `UPDATE crm_estimates SET title = ?, client = ?, contact_id = ?, preset = ?, inputs = ?, rates = ?, result = ?, steel_kg = ?, subtotal = ?, updated_at = ?
         WHERE id = ? AND account_id = ? AND status = 'preliminary'`,
      ).bind(title, clip(d.client, 120), clip(d.contactId, 80), preset.id, JSON.stringify(inputs), JSON.stringify(lib), JSON.stringify(result),
        result.steelKg, result.subtotal, now, id, accountId).run();
      if (!upd.meta?.changes) return fail('That estimate is not in this workspace, or it is with the engineer or approved and is fixed.', 404, { code: 'not_found' });
      return json({ success: true, id, result });
    }
    const nid = newId();
    await env.DB.prepare(
      `INSERT INTO crm_estimates (id, account_id, title, client, contact_id, preset, inputs, rates, result, steel_kg, subtotal, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'preliminary', ?, ?, ?)`,
    ).bind(nid, accountId, title, clip(d.client, 120), clip(d.contactId, 80), preset.id, JSON.stringify(inputs), JSON.stringify(lib), JSON.stringify(result),
      result.steelKg, result.subtotal, user.email, now, now).run();
    return json({ success: true, id: nid, result });
  }

  if (action === 'delete') {
    if (!canEdit) return fail('Only the business can delete estimates.', 403, { code: 'not_allowed' });
    const del = await env.DB.prepare("DELETE FROM crm_estimates WHERE id = ? AND account_id = ? AND status = 'preliminary'").bind(id, accountId).run();
    if (!del.meta?.changes) return fail('That estimate is not in this workspace, or it is with the engineer or approved and is kept.', 404, { code: 'not_found' });
    return json({ success: true });
  }

  return fail('Unknown action.', 400);
}
