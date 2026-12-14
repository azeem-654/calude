/**
 * WhatsApp Business Platform routes (lib/whatsapp.ts; docs/CONSTRUCTION-PLAN.md).
 *
 *   /api/whatsapp.php          — signed-in: settings, templates, sending, consent.
 *                                Every action names a workspace and is checked
 *                                with workspaceAccess; a client login reads only.
 *   /api/whatsapp-webhook.php  — Meta's: GET answers the subscription check,
 *                                POST carries messages and delivery statuses.
 *                                Nothing is believed before the signature
 *                                verifies (the path contains "webhook", so the
 *                                raw body reaches us untouched and the testing
 *                                site's lock lets Meta through, like SMS).
 *
 * Sending follows WhatsApp's own rules rather than hoping Meta refuses:
 * free text only within 24 hours of the customer's last message; outside it,
 * an APPROVED template; a marketing template only to a number with a recorded
 * opt-in; nothing at all to a number that wrote STOP or "band karo".
 */
import { body, fail, json } from '../lib/http';
import { dataUpdate, nowIso, userFromToken, workspaceAccess, type Env } from '../lib/db';
import {
  WINDOW_MS, describeInbound, encryptWa, graph, isWaStart, isWaStop, loadWaConfig, readWebhook, sendCallPermission, sendImage, sendTemplate, sendText,
  waDigits, waSigned, type WaConfig, type WaInbound,
} from '../lib/whatsapp';
import { addDeals, upsertContacts, type Lead } from '../lib/leadHook';
import { handleWhatsAppCalling, recordCallPermission } from './whatsappCalls';

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, n);
const rid = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
type Rec = Record<string, unknown>;

/* ── The inbox: the synced `crm_conversations` document ── */

/** Add one message to the number's WhatsApp thread, making the thread if it is new. Null when the document is not a list. */
export function appendToThread(current: string | null, t: { phone: string; name: string; contactId: string; id: string; text: string; at: string; from: 'contact' | 'agent' }): string | null {
  let list: Rec[];
  try { list = JSON.parse(current || '[]') as Rec[]; } catch { return null; }
  if (!Array.isArray(list)) return null;
  const tid = `wa-${t.phone}`;
  let thread = list.find(c => c.id === tid);
  if (!thread) {
    thread = { id: tid, contactId: t.contactId, contactName: t.name || `+${t.phone}`, channel: 'whatsapp', lastMessage: '', lastMessageTime: t.at, unread: 0, status: 'open', messages: [] };
    list.unshift(thread);
  }
  const msgs = Array.isArray(thread.messages) ? thread.messages as Rec[] : [];
  if (msgs.some(m => m.id === t.id)) return null;
  thread.messages = [...msgs, { id: t.id, content: t.text, sender: t.from, timestamp: t.at, type: 'whatsapp' }].slice(-500);
  thread.lastMessage = t.text.slice(0, 200);
  thread.lastMessageTime = t.at;
  if (t.from === 'contact') { thread.unread = Number(thread.unread ?? 0) + 1; thread.status = 'open'; }
  if (t.contactId && !thread.contactId) thread.contactId = t.contactId;
  if (t.name && String(thread.contactName ?? '').startsWith('+')) thread.contactName = t.name;
  /* Newest thread first, as the inbox lists them. */
  list.splice(list.indexOf(thread), 1);
  list.unshift(thread);
  return JSON.stringify(list);
}

async function consentOf(env: Env, accountId: string, phone: string): Promise<{ status: string; source: string; at: string } | null> {
  return env.DB.prepare('SELECT status, source, at FROM crm_whatsapp_consent WHERE account_id = ? AND phone = ?')
    .bind(accountId, phone).first<{ status: string; source: string; at: string }>();
}
async function setConsent(env: Env, accountId: string, phone: string, status: 'in' | 'replies' | 'out', source: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO crm_whatsapp_consent (account_id, phone, status, source, at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(account_id, phone) DO UPDATE SET status = excluded.status, source = excluded.source, at = excluded.at`,
  ).bind(accountId, phone, status, source.slice(0, 200), nowIso()).run();
}

async function lastInboundAt(env: Env, accountId: string, phone: string): Promise<string> {
  const r = await env.DB.prepare("SELECT MAX(at) AS at FROM crm_whatsapp_messages WHERE account_id = ? AND phone = ? AND direction = 'in'")
    .bind(accountId, phone).first<{ at: string | null }>();
  return r?.at ?? '';
}

async function logOut(env: Env, accountId: string, phone: string, metaId: string, kind: string, text: string, template: string, by: string): Promise<void> {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO crm_whatsapp_messages (id, account_id, phone, direction, kind, body, template, status, sent_by, at) VALUES (?, ?, ?, 'out', ?, ?, ?, 'sent', ?, ?)",
  ).bind(metaId, accountId, phone, kind, text.slice(0, 4000), template, by, nowIso()).run();
}

/* ── Sending: one door for every server-side WhatsApp message ── */

export type WaMessage = { text: string } | { image: string; caption: string } | { callPermission: string } | { template: string; language: string; params: unknown[] };
export type WaSent = { ok: true; id: string } | { ok: false; error: string; code: string; field?: string };

/**
 * Send one message by WhatsApp's own rules, or say exactly why not: not
 * connected, STOP, outside the 24-hour window (text), a template not synced,
 * not approved, or marketing without a recorded opt-in. The Inbox reply box
 * and quotations (routes/quotes.ts) both come through here, so a quote can
 * never reach a number that wrote STOP.
 */
export async function sendWhatsApp(env: Env, accountId: string, phone: string, msg: WaMessage, by: string): Promise<WaSent> {
  const cfg = await loadWaConfig(env, accountId);
  if (!cfg) return { ok: false, error: 'WhatsApp is not connected for this workspace (Settings → Integrations → WhatsApp).', code: 'not_connected' };
  if (!cfg.verifiedAt) return { ok: false, error: 'Check the connection first (Settings → Integrations → WhatsApp → Check with Meta).', code: 'not_verified' };
  if (phone.length < 8) return { ok: false, error: 'Give a WhatsApp number with its country code, such as +92 300 1234567.', code: 'bad_number', field: 'wa.to' };
  const consent = await consentOf(env, accountId, phone);
  if (consent?.status === 'out') return { ok: false, error: 'This number asked not to be messaged (STOP). Nothing was sent.', code: 'opted_out', field: 'wa.to' };

  let r; let text: string; let template = '';
  if ('image' in msg) {
    const last = await lastInboundAt(env, accountId, phone);
    if (!last || Date.now() - Date.parse(last) > WINDOW_MS) {
      return { ok: false, error: 'More than 24 hours since they last wrote, so WhatsApp allows only an approved template now.', code: 'outside_window' };
    }
    text = `[photo] ${msg.caption}`.trim();
    r = await sendImage(cfg, phone, msg.image, msg.caption);
  } else if ('callPermission' in msg) {
    const last = await lastInboundAt(env, accountId, phone);
    if (!last || Date.now() - Date.parse(last) > WINDOW_MS) {
      return { ok: false, error: 'More than 24 hours since they last wrote, so the call request must go as an approved template with a call-permission button.', code: 'outside_window' };
    }
    text = `[asked permission to call] ${msg.callPermission}`.trim();
    r = await sendCallPermission(cfg, phone, msg.callPermission);
  } else if ('text' in msg) {
    text = msg.text.slice(0, 4096).trim();
    if (!text) return { ok: false, error: 'Write the message.', code: 'empty', field: 'wa.text' };
    const last = await lastInboundAt(env, accountId, phone);
    if (!last || Date.now() - Date.parse(last) > WINDOW_MS) {
      return { ok: false, error: 'More than 24 hours since they last wrote, so WhatsApp allows only an approved template now.', code: 'outside_window', field: 'wa.text' };
    }
    r = await sendText(cfg, phone, text);
  } else {
    const t = await env.DB.prepare('SELECT category, status, body, params FROM crm_whatsapp_templates WHERE account_id = ? AND name = ? AND language = ?')
      .bind(accountId, msg.template, msg.language).first<{ category: string; status: string; body: string; params: number }>();
    if (!t) return { ok: false, error: 'That template is not in your synced list. Press Sync templates first.', code: 'no_template', field: 'wa.template' };
    if (t.status !== 'APPROVED') return { ok: false, error: `Meta has not approved that template (it is ${t.status.toLowerCase() || 'unknown'}).`, code: 'not_approved', field: 'wa.template' };
    if (t.category === 'MARKETING' && consent?.status !== 'in') {
      return { ok: false, error: 'A marketing template needs their recorded opt-in. Record where they agreed, or use a utility template.', code: 'no_optin', field: 'wa.template' };
    }
    const params = msg.params.map(p => clip(p, 300));
    if (params.length < t.params || params.slice(0, t.params).some(p => !p)) return { ok: false, error: `This template needs ${t.params} value${t.params === 1 ? '' : 's'} filled in.`, code: 'params', field: 'wa.params' };
    r = await sendTemplate(cfg, phone, msg.template, msg.language, params.slice(0, t.params));
    text = t.body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => params[Number(n) - 1] ?? '');
    template = `${msg.template}:${msg.language}`;
  }
  if (!r.ok) return { ok: false, error: `Meta did not send it: ${r.error}`, code: 'meta_refused' };
  const mid = String(((r.data.messages as Rec[] | undefined)?.[0] ?? {}).id ?? rid('wa'));
  await logOut(env, accountId, phone, mid, template ? 'template' : 'image' in msg ? 'image' : 'callPermission' in msg ? 'call_permission' : 'text', text, template, by);
  await dataUpdate(env.DB, accountId, 'crm_conversations', cur => appendToThread(cur, { phone, name: '', contactId: '', id: mid, text, at: nowIso(), from: 'agent' }));
  return { ok: true, id: mid };
}

/** Has this number written within WhatsApp's 24-hour window? */
export async function waWindowOpen(env: Env, accountId: string, phone: string): Promise<boolean> {
  const last = await lastInboundAt(env, accountId, phone);
  return !!last && Date.now() - Date.parse(last) <= WINDOW_MS;
}

/* ── /api/whatsapp.php ── */

export async function handleWhatsApp(req: Request, env: Env): Promise<Response> {
  const d = await body<Rec>(req);
  const action = String(d.action ?? '');
  const user = await userFromToken(env.DB, d.token as string | undefined);
  if (!user) return fail('Sign in again.', 401, { code: 'signed_out' });
  const accountId = clip(d.accountId, 120);
  if (!accountId || !/^[\w.:@-]{1,120}$/.test(accountId)) return fail('Name the workspace.', 400);
  const access = await workspaceAccess(env.DB, user, accountId);
  if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403, { code: access.code ?? 'not_yours' });
  const canEdit = user.role === 'agency';
  const origin = (env.APP_ORIGIN || new URL(req.url).origin).replace(/\/$/, '');

  if (action === 'config_get') {
    const c = await loadWaConfig(env, accountId);
    return json({
      success: true, webhookUrl: `${origin}/api/whatsapp-webhook.php`,
      config: c ? {
        phoneNumberId: c.phoneNumberId, wabaId: c.wabaId, displayNumber: c.displayNumber, verifyToken: c.verifyToken,
        hasToken: !!c.accessToken, hasSecret: !!c.appSecret, verifiedAt: c.verifiedAt, pipelineId: c.pipelineId, stageId: c.stageId,
      } : null,
    });
  }

  if (!canEdit && action !== 'templates' && action !== 'messages' && action !== 'calling_get') return fail('Only the business can change or send WhatsApp messages.', 403, { code: 'not_allowed' });

  if (action === 'config_save') {
    const phoneNumberId = clip(d.phoneNumberId, 40);
    if (!/^\d{6,30}$/.test(phoneNumberId)) return fail('Paste the Phone number ID from WhatsApp Manager → API setup (digits only).', 200, { field: 'wa.phoneNumberId' });
    const wabaId = clip(d.wabaId, 40);
    if (wabaId && !/^\d{6,30}$/.test(wabaId)) return fail('The WhatsApp Business Account ID is digits only.', 200, { field: 'wa.wabaId' });
    const prev = await loadWaConfig(env, accountId);
    const token = clip(d.accessToken, 1000);
    const secret = clip(d.appSecret, 200);
    /* A blank box keeps what is stored; a first connection needs both. */
    if (!token && !prev?.accessToken) return fail('Paste the access token (a permanent System User token).', 200, { field: 'wa.accessToken' });
    if (!secret && !prev?.appSecret) return fail('Paste the App secret (Meta app → App settings → Basic). Without it no message Meta sends us can be trusted.', 200, { field: 'wa.appSecret' });
    const changed = !prev || phoneNumberId !== prev.phoneNumberId || (!!token && token !== prev.accessToken) || (!!secret && secret !== prev.appSecret);
    const verifyToken = prev?.verifyToken || `pcwa_${crypto.randomUUID().replace(/-/g, '')}`;
    await env.DB.prepare(
      `INSERT INTO crm_whatsapp_config (account_id, phone_number_id, waba_id, display_number, verify_token, access_token, app_secret, verified_at, pipeline_id, stage_id, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(account_id) DO UPDATE SET phone_number_id = excluded.phone_number_id, waba_id = excluded.waba_id, display_number = excluded.display_number,
         access_token = excluded.access_token, app_secret = excluded.app_secret, verified_at = excluded.verified_at,
         pipeline_id = excluded.pipeline_id, stage_id = excluded.stage_id, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    ).bind(
      accountId, phoneNumberId, wabaId, changed ? '' : prev!.displayNumber, verifyToken,
      token ? await encryptWa(env, token) : (await env.DB.prepare('SELECT access_token FROM crm_whatsapp_config WHERE account_id = ?').bind(accountId).first<{ access_token: string }>())?.access_token ?? '',
      secret ? await encryptWa(env, secret) : (await env.DB.prepare('SELECT app_secret FROM crm_whatsapp_config WHERE account_id = ?').bind(accountId).first<{ app_secret: string }>())?.app_secret ?? '',
      changed ? null : prev!.verifiedAt || null, clip(d.pipelineId, 80), clip(d.stageId, 80), nowIso(), user.email,
    ).run();
    return json({ success: true, verifyToken, verified: !changed && !!prev?.verifiedAt });
  }

  const cfg = await loadWaConfig(env, accountId);
  if (!cfg) return fail('WhatsApp is not connected for this workspace. Connect it in Settings → Integrations → WhatsApp.', 200, { code: 'not_connected' });

  if (action === 'check') {
    const r = await graph(cfg.accessToken, `${encodeURIComponent(cfg.phoneNumberId)}?fields=display_phone_number,verified_name`);
    if (!r.ok) {
      const field = r.status === 401 || /token/i.test(r.error) ? 'wa.accessToken' : 'wa.phoneNumberId';
      return fail(`Meta did not accept this connection: ${r.error}`, 200, { field });
    }
    const display = clip(r.data.display_phone_number, 40);
    await env.DB.prepare('UPDATE crm_whatsapp_config SET verified_at = ?, display_number = ? WHERE account_id = ?').bind(nowIso(), display, accountId).run();
    return json({ success: true, displayNumber: display, name: clip(r.data.verified_name, 120) });
  }

  if (action === 'templates_sync') {
    if (!cfg.wabaId) return fail('Add the WhatsApp Business Account ID to read your templates.', 200, { field: 'wa.wabaId' });
    const r = await graph(cfg.accessToken, `${encodeURIComponent(cfg.wabaId)}/message_templates?fields=name,language,status,category,components&limit=200`);
    if (!r.ok) return fail(`Meta did not list the templates: ${r.error}`, 200, { field: 'wa.wabaId' });
    const now = nowIso();
    const rows = (Array.isArray(r.data.data) ? r.data.data as Rec[] : []).slice(0, 500);
    const stmts = [env.DB.prepare('DELETE FROM crm_whatsapp_templates WHERE account_id = ?').bind(accountId)];
    for (const t of rows) {
      const comps = Array.isArray(t.components) ? t.components as Rec[] : [];
      const bodyText = String(comps.find(c => c.type === 'BODY')?.text ?? '');
      const params = new Set(bodyText.match(/\{\{\d+\}\}/g) ?? []).size;
      stmts.push(env.DB.prepare('INSERT OR REPLACE INTO crm_whatsapp_templates (account_id, name, language, category, status, body, params, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(accountId, clip(t.name, 120), clip(t.language, 20), clip(t.category, 30), clip(t.status, 30), bodyText.slice(0, 2000), params, now));
    }
    await env.DB.batch(stmts);
    return json({ success: true, count: rows.length });
  }

  if (action === 'templates') {
    const { results } = await env.DB.prepare('SELECT name, language, category, status, body, params, synced_at AS syncedAt FROM crm_whatsapp_templates WHERE account_id = ? ORDER BY name').bind(accountId).all();
    return json({ success: true, templates: results ?? [] });
  }

  /* WhatsApp calls answered by the AI voice agent (routes/whatsappCalls.ts). */
  if (action.startsWith('calling_') || action === 'call_permission_ask' || action === 'call') {
    return handleWhatsAppCalling(env, { action, accountId, user, cfg, d, origin });
  }

  const phone = waDigits(clip(d.to ?? d.phone, 40));

  if (action === 'messages') {
    if (phone.length < 8) return fail('Give a WhatsApp number with its country code.', 200, { field: 'wa.to' });
    const { results } = await env.DB.prepare('SELECT id, direction, kind, body, template, status, error, at FROM crm_whatsapp_messages WHERE account_id = ? AND phone = ? ORDER BY at DESC LIMIT 200').bind(accountId, phone).all();
    return json({ success: true, messages: results ?? [], consent: await consentOf(env, accountId, phone) });
  }

  if (phone.length < 8) return fail('Give a WhatsApp number with its country code, such as +92 300 1234567.', 200, { field: 'wa.to' });

  if (action === 'consent_set') {
    const status = d.status === 'out' ? 'out' : 'in';
    const source = clip(d.source, 200);
    if (status === 'in' && !source) return fail('Say where they agreed to hear from you (a form, a call, in person) — the record needs it.', 200, { field: 'wa.consentSource' });
    await setConsent(env, accountId, phone, status, status === 'out' ? (source || `Marked by ${user.email}`) : `${source} (recorded by ${user.email})`);
    return json({ success: true });
  }

  if (action === 'send' || action === 'send_template') {
    const r = await sendWhatsApp(env, accountId, phone, action === 'send'
      ? { text: String(d.text ?? '') }
      : { template: clip(d.name, 120), language: clip(d.language, 20), params: Array.isArray(d.params) ? d.params : [] }, user.email);
    if (!r.ok) return fail(r.error, 200, { code: r.code, ...(r.field ? { field: r.field } : {}) });
    return json({ success: true, id: r.id });
  }

  return fail('Unknown action.', 400);
}

/* ── /api/whatsapp-webhook.php ── */

async function receive(env: Env, cfg: WaConfig, m: WaInbound): Promise<void> {
  const acct = cfg.accountId;
  /* Meta retries a delivery it is unsure of: the message id makes the second one a no-op. */
  const ins = await env.DB.prepare(
    "INSERT OR IGNORE INTO crm_whatsapp_messages (id, account_id, phone, direction, kind, body, status, at) VALUES (?, ?, ?, 'in', ?, ?, 'received', ?)",
  ).bind(m.id, acct, m.from, m.type, m.text, m.at).run();
  if (!ins.meta?.changes) return;

  if (m.callPermission) await recordCallPermission(env, acct, m.from, m.callPermission);
  if (isWaStop(m.text)) await setConsent(env, acct, m.from, 'out', 'They wrote STOP on WhatsApp');
  else if (isWaStart(m.text)) await setConsent(env, acct, m.from, 'in', 'They wrote START on WhatsApp');
  else {
    /* Writing first allows replies, not marketing: 'in' is only ever an opt-in somebody recorded. */
    const c = await consentOf(env, acct, m.from);
    if (!c) await setConsent(env, acct, m.from, 'replies', 'Wrote to you first on WhatsApp');
  }

  /* The sender becomes (or updates) a contact, and a deal when the settings name a stage. */
  const lead: Lead = {
    email: '', phone: `+${m.from}`, name: m.name, firstName: '', lastName: '', company: '', jobTitle: '', website: '', address: '',
    tags: ['whatsapp'], notes: '', dealTitle: '', dealValue: 0, custom: {},
  };
  let contactId = '';
  let applied: ReturnType<typeof upsertContacts> = null;
  await dataUpdate(env.DB, acct, 'crm_contacts', cur => {
    applied = upsertContacts(cur, [lead], 'WhatsApp', nowIso(), () => rid('c'));
    return applied?.next ?? null;
  });
  const done = applied as ReturnType<typeof upsertContacts>;
  if (done?.applied[0]) {
    contactId = done.applied[0].contactId;
    if (cfg.pipelineId && cfg.stageId) {
      await dataUpdate(env.DB, acct, 'crm_pipelines', cur => addDeals(cur, done.applied, { tags: [], pipelineId: cfg.pipelineId, stageId: cfg.stageId, keepOthers: false }, 'WhatsApp', nowIso(), () => rid('d'))?.next ?? null);
    }
  }
  await dataUpdate(env.DB, acct, 'crm_conversations', cur => appendToThread(cur, { phone: m.from, name: m.name, contactId, id: m.id, text: describeInbound(m), at: m.at, from: 'contact' }));
}

export async function handleWhatsAppWebhook(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === 'GET') {
    /* Meta's subscription check: echo the challenge only for a verify token a workspace holds. */
    const token = url.searchParams.get('hub.verify_token') ?? '';
    if (url.searchParams.get('hub.mode') !== 'subscribe' || !token.startsWith('pcwa_')) return new Response('Forbidden', { status: 403 });
    const row = await env.DB.prepare('SELECT 1 AS x FROM crm_whatsapp_config WHERE verify_token = ?').bind(token).first();
    if (!row) return new Response('Forbidden', { status: 403 });
    return new Response(clip(url.searchParams.get('hub.challenge'), 200), { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const raw = await req.text();
  if (raw.length > 1_000_000) return new Response('Too large', { status: 413 });
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return new Response('Bad JSON', { status: 400 }); }
  const sig = req.headers.get('X-Hub-Signature-256') ?? '';
  if (!sig) return new Response('Unsigned', { status: 401 });

  let handled = 0;
  for (const block of readWebhook(parsed)) {
    const { results } = await env.DB.prepare('SELECT account_id FROM crm_whatsapp_config WHERE phone_number_id = ? LIMIT 20').bind(block.phoneNumberId).all<{ account_id: string }>();
    let owner: WaConfig | null = null;
    for (const r of results ?? []) {
      const c = await loadWaConfig(env, r.account_id);
      if (c && await waSigned(c.appSecret, raw, sig)) { owner = c; break; }
    }
    if (!owner) continue;
    for (const m of block.messages.slice(0, 50)) { await receive(env, owner, m); handled++; }
    for (const s of block.statuses.slice(0, 100)) {
      await env.DB.prepare("UPDATE crm_whatsapp_messages SET status = ?, error = ? WHERE id = ? AND account_id = ? AND direction = 'out'")
        .bind(s.status, s.error, s.id, owner.accountId).run();
      handled++;
    }
  }
  /* 200 even when nothing matched: Meta retries anything else for days, and a
     body no workspace could verify is not going to verify on the retry. */
  return json({ success: true, handled });
}
