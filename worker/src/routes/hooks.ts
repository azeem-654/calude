/**
 * /api/hooks.php — the Webhooks & Sheets screen's side of incoming webhooks
 * (routes/leadWebhook.ts receives them; lib/leadHook.ts reads them).
 *
 *   list     this business workspace's addresses, without their secrets
 *   create   a new address — the only answer that ever carries its secret
 *   update   name, field mapping, tags, pipeline and stage, on/off
 *   rotate   a new secret; the old address stops working at once
 *   delete   gone, with its log
 *   log      the last 50 deliveries
 *   preview  what the mapping makes of the last record received, saving nothing
 *
 * Every action names a workspace and every query is scoped to it, so an id
 * from another workspace reads as not found (test:security).
 */
import { origin, recordAuthEvent } from '../lib/audit';
import { body, fail, json, ok } from '../lib/http';
import { nowIso, userFromToken, workspaceAccess, type Env } from '../lib/db';
import { cleanMapping, cleanSettings, DEFAULT_SETTINGS, guessMapping, HOOK_TARGETS, readLead } from '../lib/leadHook';
import { sha256Hex } from './leadWebhook';

const ACCOUNT_OK = /^[A-Za-z0-9_.\-:]{1,64}$/;
/* Enough for one per tool a business uses; a list longer than this is a loop. */
const MAX_HOOKS = 10;

interface Req { token?: string; action?: string; accountId?: string; id?: string; name?: string; mapping?: unknown; settings?: unknown; enabled?: boolean }
interface Row { id: string; name: string; mapping: string; settings: string; enabled: number; sample: string; sample_at: string | null; received: number; last_at: string | null; created_at: string }

const parse = <T>(t: string, d: T): T => { try { return JSON.parse(t) as T; } catch { return d; } };

function view(r: Row) {
  const sample = parse<Record<string, string>>(r.sample || '{}', {});
  return {
    id: r.id, name: r.name, enabled: !!r.enabled,
    mapping: cleanMapping(parse(r.mapping, {})),
    settings: cleanSettings(parse(r.settings, DEFAULT_SETTINGS)),
    sample, sampleAt: r.sample_at,
    /* What would be guessed for the last record, so the screen can show
       "guessed" beside a box the customer never set. */
    guessed: guessMapping(Object.keys(sample)),
    received: r.received, lastAt: r.last_at, createdAt: r.created_at,
  };
}

/** The address: absolute, from the configured origin, or the request's own when a scheduled job is not involved. */
function addressFor(env: Env, req: Request, key: string): string {
  const base = (env.APP_ORIGIN ?? '').replace(/\/$/, '') || new URL(req.url).origin;
  return `${base}/api/lead-webhook.php?key=${key}`;
}

function newKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return `phk_${btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

export async function handleHooks(req: Request, env: Env): Promise<Response> {
  const d = await body<Req>(req);
  const user = await userFromToken(env.DB, d.token);
  if (!user) return fail('Sign in again — this action needs a current session.', 401, { code: 'unauthorised' });
  const accountId = String(d.accountId ?? '').trim();
  if (!ACCOUNT_OK.test(accountId)) return fail('Open a business workspace first.');
  const access = await workspaceAccess(env.DB, user, accountId);
  if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403, { code: access.code });
  const action = String(d.action ?? '');
  const id = String(d.id ?? '').trim().slice(0, 64);
  const where = origin(req);

  const one = async () => env.DB.prepare(
    'SELECT id, name, mapping, settings, enabled, sample, sample_at, received, last_at, created_at FROM crm_inbound_hooks WHERE id = ? AND account_id = ?',
  ).bind(id, accountId).first<Row>();

  if (action === 'list') {
    const { results } = await env.DB.prepare(
      'SELECT id, name, mapping, settings, enabled, sample, sample_at, received, last_at, created_at FROM crm_inbound_hooks WHERE account_id = ? ORDER BY created_at',
    ).bind(accountId).all<Row>();
    return json({ success: true, hooks: (results ?? []).map(view), targets: HOOK_TARGETS });
  }

  if (action === 'create') {
    const name = String(d.name ?? '').trim().slice(0, 60);
    if (!name) return fail('Give this webhook a name, such as the tool that will send to it.', 200, { field: 'hook.name' });
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM crm_inbound_hooks WHERE account_id = ?').bind(accountId).first<{ n: number }>();
    if (Number(n?.n ?? 0) >= MAX_HOOKS) return fail(`A business workspace can have ${MAX_HOOKS} webhooks. Delete one you no longer use first.`, 200, { field: 'hook.name' });
    const key = newKey();
    const hookId = `hook_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    await env.DB.prepare(
      'INSERT INTO crm_inbound_hooks (id, account_id, name, key_hash, mapping, settings, created_at) VALUES (?,?,?,?,?,?,?)',
    ).bind(hookId, accountId, name, await sha256Hex(key), '{}', JSON.stringify(cleanSettings(d.settings ?? DEFAULT_SETTINGS)), nowIso()).run();
    await recordAuthEvent(env, { email: user.email, kind: 'integration_connected', accountId, detail: `Made the incoming webhook "${name}"`, ...where });
    const row = await env.DB.prepare(
      'SELECT id, name, mapping, settings, enabled, sample, sample_at, received, last_at, created_at FROM crm_inbound_hooks WHERE id = ?',
    ).bind(hookId).first<Row>();
    /* The one time the secret leaves the server. */
    return json({ success: true, hook: row ? view(row) : null, address: addressFor(env, req, key) });
  }

  const row = id ? await one() : null;
  if (!row) return fail('That webhook was not found in this business workspace.', 404);

  if (action === 'update') {
    const name = d.name === undefined ? row.name : String(d.name).trim().slice(0, 60);
    if (!name) return fail('A webhook needs a name.', 200, { field: 'hook.name' });
    const mapping = d.mapping === undefined ? cleanMapping(parse(row.mapping, {})) : cleanMapping(d.mapping);
    const settings = d.settings === undefined ? cleanSettings(parse(row.settings, DEFAULT_SETTINGS)) : cleanSettings(d.settings);
    const enabled = d.enabled === undefined ? row.enabled : (d.enabled ? 1 : 0);
    await env.DB.prepare('UPDATE crm_inbound_hooks SET name = ?, mapping = ?, settings = ?, enabled = ? WHERE id = ? AND account_id = ?')
      .bind(name, JSON.stringify(mapping), JSON.stringify(settings), enabled, id, accountId).run();
    return json({ success: true, hook: view((await one())!) });
  }

  if (action === 'rotate') {
    const key = newKey();
    await env.DB.prepare('UPDATE crm_inbound_hooks SET key_hash = ? WHERE id = ? AND account_id = ?').bind(await sha256Hex(key), id, accountId).run();
    await recordAuthEvent(env, { email: user.email, kind: 'integration_connected', accountId, detail: `Replaced the address of the incoming webhook "${row.name}"`, ...where });
    return json({ success: true, address: addressFor(env, req, key), message: 'New address made. The old one stopped working just now.' });
  }

  if (action === 'delete') {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM crm_inbound_hook_log WHERE hook_id = ? AND account_id = ?').bind(id, accountId),
      env.DB.prepare('DELETE FROM crm_inbound_hooks WHERE id = ? AND account_id = ?').bind(id, accountId),
    ]);
    await recordAuthEvent(env, { email: user.email, kind: 'integration_removed', accountId, detail: `Deleted the incoming webhook "${row.name}"`, ...where });
    return ok({ message: 'Deleted. Anything still sending to it is refused.' });
  }

  if (action === 'log') {
    const { results } = await env.DB.prepare(
      'SELECT at, status, contact_id AS contactId, detail FROM crm_inbound_hook_log WHERE hook_id = ? AND account_id = ? ORDER BY at DESC LIMIT 50',
    ).bind(id, accountId).all();
    return json({ success: true, log: results ?? [] });
  }

  if (action === 'preview') {
    const sample = parse<Record<string, string>>(row.sample || '{}', {});
    if (!Object.keys(sample).length) return json({ success: true, preview: null, message: 'Nothing has been received yet. Send a test record first.' });
    const mapping = d.mapping === undefined ? cleanMapping(parse(row.mapping, {})) : cleanMapping(d.mapping);
    const settings = d.settings === undefined ? cleanSettings(parse(row.settings, DEFAULT_SETTINGS)) : cleanSettings(d.settings);
    /* The sample is already flat, and flattening a flat record is the record
       itself, so it reads exactly as the real one did. */
    return json({ success: true, preview: readLead(sample, mapping, settings) });
  }

  return fail(`"${action}" is not something this endpoint does.`);
}
