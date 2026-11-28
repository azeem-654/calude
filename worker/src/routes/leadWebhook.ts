/**
 * POST /api/lead-webhook.php?key=… — where another tool sends leads.
 *
 * No session: the secret in the address is the credential, stored here only
 * as a hash (migration 0112). The address names exactly one business
 * workspace, so nothing in the body can point a lead at another one. Its
 * name contains "webhook" on purpose: index.ts leaves such requests without
 * a cookie session, and the testing site's lock lets them through
 * (lib/stagingGate.ts) — a sender cannot type a password.
 *
 * Accepts JSON (one object, or a list of up to 100 — the Google Sheets
 * script sends new rows in one go), a form post, or a query string. Answers
 * what it did with each record, so a sender's own log is useful.
 */
import { fail, json } from '../lib/http';
import { dataUpdate, nowIso, type Env } from '../lib/db';
import { rateLimit } from '../lib/rateLimit';
import { trialForWorkspace } from '../lib/trial';
import {
  addDeals, cleanMapping, cleanSettings, flatten, MAX_RECORDS, readLead, upsertContacts, type Lead,
} from '../lib/leadHook';

export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const newId = () => `c-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
const MAX_BODY = 256 * 1024;

interface HookRow { id: string; account_id: string; name: string; mapping: string; settings: string; enabled: number }

async function readBody(req: Request, url: URL): Promise<unknown[] | { problem: string }> {
  const type = (req.headers.get('Content-Type') ?? '').toLowerCase();
  const text = req.method === 'GET' ? '' : await req.text();
  if (text.length > MAX_BODY) return { problem: 'That request is too large. Send at most 100 records of ordinary size at a time.' };
  let data: unknown;
  if (type.includes('application/x-www-form-urlencoded') || (!text.trim() && req.method === 'GET')) {
    const params = new URLSearchParams(text || url.search);
    params.delete('key');
    data = Object.fromEntries(params.entries());
  } else if (type.includes('multipart/form-data')) {
    try {
      const form = await new Request(req.url, { method: 'POST', headers: req.headers, body: text }).formData();
      data = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string'));
    } catch { return { problem: 'The form could not be read.' }; }
  } else {
    try { data = JSON.parse(text); } catch { return { problem: 'The body is not valid JSON. Send a JSON object, a list of them, or a form post.' }; }
  }
  /* A wrapper some senders use: {"data": [...]}, {"records": [...]}, {"rows": [...]}. */
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const o = data as Record<string, unknown>;
    for (const k of ['records', 'rows', 'data', 'leads', 'contacts']) {
      if (Array.isArray(o[k]) && Object.keys(o).length <= 3) { data = o[k]; break; }
    }
  }
  const list = Array.isArray(data) ? data : [data];
  const records = list.filter(x => x && typeof x === 'object' && !Array.isArray(x));
  if (!records.length) return { problem: 'Nothing to read: send a JSON object with the lead\'s fields.' };
  if (records.length > MAX_RECORDS) return { problem: `Send at most ${MAX_RECORDS} records at a time.` };
  return records;
}

async function log(env: Env, hook: HookRow, status: string, contactId: string, detail: string, at: string): Promise<void> {
  await env.DB.prepare('INSERT INTO crm_inbound_hook_log (id, hook_id, account_id, at, status, contact_id, detail) VALUES (?,?,?,?,?,?,?)')
    .bind(crypto.randomUUID(), hook.id, hook.account_id, at, status, contactId, detail.slice(0, 400)).run().catch(() => {});
}

export async function handleLeadWebhook(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST' && req.method !== 'GET') return fail('Send the lead with POST.', 405);
  const url = new URL(req.url);
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
  const key = (url.searchParams.get('key') ?? req.headers.get('X-Hook-Key') ?? (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')).trim();

  /* Guessing addresses is slowed per network before anything is looked up. */
  if (!/^phk_[A-Za-z0-9_-]{30,80}$/.test(key)) {
    await rateLimit(env, { what: 'hook-bad', who: ip, max: 30, windowSeconds: 600 });
    return fail('This webhook address is not valid. Copy it again from Settings → Webhooks & Sheets.', 401, { code: 'bad_key' });
  }
  const hook = await env.DB.prepare('SELECT id, account_id, name, mapping, settings, enabled FROM crm_inbound_hooks WHERE key_hash = ?')
    .bind(await sha256Hex(key)).first<HookRow>().catch(() => null);
  if (!hook) {
    const v = await rateLimit(env, { what: 'hook-bad', who: ip, max: 30, windowSeconds: 600 });
    if (!v.allowed) return fail('Too many wrong webhook addresses from this network. Try again later.', 429);
    return fail('This webhook address is not valid any more — it may have been replaced or deleted. Copy the current one from Settings → Webhooks & Sheets.', 401, { code: 'bad_key' });
  }
  if (!hook.enabled) return fail('This webhook is switched off in Settings → Webhooks & Sheets.', 403, { code: 'paused' });

  const limit = await rateLimit(env, { what: 'hook', who: hook.id, max: 120, windowSeconds: 60 });
  if (!limit.allowed) return fail(`Too many requests to this webhook — at most 120 a minute. Try again in ${Math.max(1, limit.retryAfter)} seconds, or send records in batches.`, 429, { code: 'rate_limited' });

  /* The same line every other cost draws: an ended trial stops here. */
  const trial = await trialForWorkspace(env, hook.account_id).catch(() => null);
  if (trial?.kind === 'ended') return fail('The free trial on this account has ended, so new leads are not being taken. Choose a plan to start again.', 402, { code: 'trial_ended' });

  const now = nowIso();
  const records = await readBody(req, url);
  if ('problem' in records) { await log(env, hook, 'refused', '', records.problem, now); return fail(records.problem, 400, { code: 'bad_body' }); }

  /* The first record, kept for the mapping screen — even one that is refused
     below, because a refusal is exactly when somebody needs to see the
     field names that arrived. */
  const sample = JSON.stringify(flatten(records[0])).slice(0, 4000);
  await env.DB.prepare('UPDATE crm_inbound_hooks SET sample = ?, sample_at = ?, received = received + ?, last_at = ? WHERE id = ?')
    .bind(sample, now, records.length, now, hook.id).run();

  let mapping, settings;
  try { mapping = cleanMapping(JSON.parse(hook.mapping || '{}')); } catch { mapping = cleanMapping({}); }
  try { settings = cleanSettings(JSON.parse(hook.settings || '{}')); } catch { settings = cleanSettings({}); }

  const leads: Lead[] = [];
  const results: { index: number; status: string; contactId?: string; problem?: string }[] = [];
  records.forEach((r, index) => {
    const lead = readLead(r, mapping, settings);
    if ('problem' in lead) results.push({ index, status: 'refused', problem: lead.problem });
    else { leads.push(lead); results.push({ index, status: 'pending' }); }
  });
  for (const r of results) if (r.status === 'refused') await log(env, hook, 'refused', '', r.problem ?? '', now);

  let applied: ReturnType<typeof upsertContacts> = null;
  if (leads.length) {
    const ok = await dataUpdate(env.DB, hook.account_id, 'crm_contacts', cur => {
      applied = upsertContacts(cur, leads, hook.name, now, newId);
      return applied ? applied.next : null;
    });
    if (!ok || !applied) {
      await log(env, hook, 'failed', '', 'The contact list was busy or could not be read; the sender should try again.', now);
      return fail('The contact list could not be saved just now. Send the same records again — they are matched by email or phone, so nothing is duplicated.', 503, { code: 'busy' });
    }
  }
  const done = (applied as ReturnType<typeof upsertContacts>)?.applied ?? [];
  let i = 0;
  for (const r of results) {
    if (r.status !== 'pending') continue;
    const a = done[i++];
    r.status = a.status; r.contactId = a.contactId;
    await log(env, hook, a.status, a.contactId, `${a.name || a.lead.email || a.lead.phone}${a.lead.email && a.name ? ` <${a.lead.email}>` : ''}`, now);
  }

  /* Deals second, on their own compare-and-swap: a contact saved without its
     deal is reported as such rather than the whole delivery failing. */
  let deals = 0;
  let dealProblem = '';
  if (done.length && settings.pipelineId) {
    let missing = '';
    const ok = await dataUpdate(env.DB, hook.account_id, 'crm_pipelines', cur => {
      const r = addDeals(cur, done, settings, hook.name, now, newId);
      deals = r?.added ?? 0; missing = r?.missing ?? '';
      return r && r.added ? r.next : null;
    });
    if (missing) dealProblem = missing;
    else if (!ok) dealProblem = 'The contacts were saved, but the deals could not be added just now.';
    if (dealProblem) await log(env, hook, 'failed', '', dealProblem, now);
  }

  /* Only the newest 50 lines per address are kept. */
  await env.DB.prepare(
    `DELETE FROM crm_inbound_hook_log WHERE hook_id = ?1 AND id NOT IN
       (SELECT id FROM crm_inbound_hook_log WHERE hook_id = ?1 ORDER BY at DESC LIMIT 50)`,
  ).bind(hook.id).run().catch(() => {});

  const created = results.filter(r => r.status === 'created').length;
  const updated = results.filter(r => r.status === 'updated').length;
  const refused = results.filter(r => r.status === 'refused').length;
  return json({
    success: refused < results.length,
    created, updated, refused, deals,
    ...(dealProblem ? { warning: dealProblem } : {}),
    results,
    message: `${created} created, ${updated} updated${refused ? `, ${refused} refused` : ''}${deals ? `, ${deals} deal${deals === 1 ? '' : 's'} added` : ''}.`,
  }, refused === results.length ? 400 : 200);
}
