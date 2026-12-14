/**
 * WhatsApp calls answered — and placed — by the AI voice agent
 * (docs/CONSTRUCTION-PLAN.md, Release 2; the spec: "answer calls to the
 * WhatsApp number with the existing Gemini Live voice agent in Urdu and
 * English, hand over to a person on request, and log each call on the contact
 * and deal. Ask permission by template before any call the business starts").
 *
 * Reached through /api/whatsapp.php (the workspace check and "only the
 * business changes it" are done there):
 *
 *   calling_get           what is set up, the voice agents to choose from
 *   calling_enable        Meta → SIP → a Twilio SIP domain → our voice webhook
 *   calling_disable       calls go back to ringing nobody here
 *   call_permission_ask   "may we call you on WhatsApp?" (free-form in 24 h, else a template)
 *   call                  ring a person who said yes, with the voice agent
 *
 * The call itself is the phone bridge, unchanged (routes/voiceCalls.ts): the
 * voice webhook recognises a WhatsApp call by its SIP domain, and `settle`
 * calls `logCallOnCrm` here to put it on the contact and the deal.
 *
 * Not tried against a real WhatsApp call yet: Meta's SIP to Twilio's secure
 * SIP domain is built from both sides' documentation. Every step that can
 * fail says what failed; nothing claims calls work until a test call does.
 */
import { fail, json } from '../lib/http';
import { dataUpdate, nowIso, type Env, type SessionUser } from '../lib/db';
import { E164, loadSmsConfig } from '../lib/sms';
import { graph, waDigits, type WaConfig } from '../lib/whatsapp';
import { ensureSipDomain, placeSipCall } from '../lib/voiceTwilio';
import { metaCallingSettings, metaSipUri, findSipPassword, mayAskAgain, permissionNow, sipDomainName, type Permission } from '../lib/waCalling';
import { signStreamToken, streamTwiml, OUTBOUND_TOKEN_MS } from '../lib/voiceCall';
import { streamSecret } from '../lib/voice';
import { check as allowanceCheck, refusalBody } from '../lib/allowanceStore';
import { rateLimit } from '../lib/rateLimit';
import { withinHours, type AgentConfig } from '../lib/agentBrain';
import { rid } from '../lib/engagement';
import { samePhone, upsertContacts, type Lead } from '../lib/leadHook';
import { liveKeys } from './voiceCalls';
import { sendWhatsApp } from './whatsapp';

type Rec = Record<string, unknown>;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, n);

interface CallingRow { call_agent_id: string; sip_domain: string; sip_domain_sid: string; calling_at: string }
const callingOf = (env: Env, accountId: string) =>
  env.DB.prepare('SELECT call_agent_id, sip_domain, sip_domain_sid, calling_at FROM crm_whatsapp_config WHERE account_id = ?').bind(accountId).first<CallingRow>();

const permissionOf = (env: Env, accountId: string, phone: string) =>
  env.DB.prepare('SELECT status, permanent, expires_at, asked_at FROM crm_whatsapp_call_permissions WHERE account_id = ? AND phone = ?').bind(accountId, phone).first<Permission>();

/** Their answer, from the webhook (routes/whatsapp.ts receive). A temporary yes is seven days. */
export async function recordCallPermission(env: Env, accountId: string, phone: string, cp: { accepted: boolean; permanent: boolean; expiresAt: string }): Promise<void> {
  const now = nowIso();
  const expires = cp.accepted && !cp.permanent ? cp.expiresAt || new Date(Date.now() + 7 * 86_400_000).toISOString() : '';
  await env.DB.prepare(
    `INSERT INTO crm_whatsapp_call_permissions (account_id, phone, status, permanent, expires_at, answered_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(account_id, phone) DO UPDATE SET status = excluded.status, permanent = excluded.permanent, expires_at = excluded.expires_at, answered_at = excluded.answered_at`,
  ).bind(accountId, phone, cp.accepted ? 'granted' : 'declined', cp.permanent ? 1 : 0, expires, now).run();
}

/** Meta's SIP password for the number, read fresh each time it is needed — never stored here. */
async function sipPassword(cfg: WaConfig): Promise<{ ok: true; password: string } | { ok: false; error: string }> {
  const r = await graph(cfg.accessToken, `${encodeURIComponent(cfg.phoneNumberId)}/settings?include_sip_credentials=true`);
  if (!r.ok) return { ok: false, error: `Meta would not give the SIP login: ${r.error}` };
  const password = findSipPassword(r.data);
  return password ? { ok: true, password } : { ok: false, error: 'Meta did not return a SIP password for this number. Check that calling and SIP are enabled for it in WhatsApp Manager.' };
}

const businessNumber = (cfg: WaConfig) => { const d = waDigits(cfg.displayNumber); return d.length >= 8 ? `+${d}` : ''; };

export async function handleWhatsAppCalling(env: Env, x: { action: string; accountId: string; user: SessionUser; cfg: WaConfig; d: Rec; origin: string }): Promise<Response> {
  const { action, accountId, user, cfg, d, origin } = x;
  const row = await callingOf(env, accountId);

  if (action === 'calling_get') {
    const { results: agents } = await env.DB.prepare('SELECT id, name, status FROM crm_voice_agents WHERE account_id = ? ORDER BY updated_at DESC LIMIT 50').bind(accountId).all<{ id: string; name: string; status: string }>();
    const creds = await loadSmsConfig(env, accountId).catch(() => null);
    return json({
      success: true, enabled: !!row?.calling_at, enabledAt: row?.calling_at ?? '', agentId: row?.call_agent_id ?? '', sipDomain: row?.sip_domain ?? '',
      agents: agents ?? [], twilioConnected: !!(creds?.accountSid && creds.authToken), businessNumber: businessNumber(cfg),
    });
  }

  if (!cfg.verifiedAt) return fail('Check the WhatsApp connection first (Check with Meta).', 200, { field: 'wa.phoneNumberId' });
  const creds = await loadSmsConfig(env, accountId).catch(() => null);

  if (action === 'calling_enable') {
    const agentId = clip(d.voiceAgentId, 80);
    const agent = agentId ? await env.DB.prepare('SELECT id, name, status FROM crm_voice_agents WHERE id = ? AND account_id = ?').bind(agentId, accountId).first<{ id: string; name: string; status: string }>() : null;
    if (!agent) return fail('Choose the voice agent that answers WhatsApp calls (Customer Support → Voice).', 200, { field: 'wa.callAgent' });
    if (!creds?.accountSid || !creds.authToken) return fail('WhatsApp calls reach the AI through your Twilio account. Connect Twilio in Settings → Email & SMS first.', 200, { field: 'wa.callAgent' });
    if (!/^https:\/\//.test(origin)) return fail('This install has no https address for calls to reach (APP_ORIGIN).');
    const number = businessNumber(cfg);
    if (!number) return fail('Press Check with Meta first, so the business number is known.', 200, { field: 'wa.phoneNumberId' });

    /* 1. Meta: calling on, SIP to our domain. 2. Meta's password. 3. Twilio: the domain, requiring that password.
       A failure after step 1 turns Meta's calling back off, so calls never ring a domain that does not exist. */
    const domain = row?.sip_domain || sipDomainName(crypto.randomUUID().replace(/-/g, '').slice(0, 12));
    const on = await graph(cfg.accessToken, `${encodeURIComponent(cfg.phoneNumberId)}/settings`, { method: 'POST', body: metaCallingSettings(domain, true) });
    if (!on.ok) return fail(`Meta did not switch calling on: ${on.error}. WhatsApp calling needs a messaging limit of at least 2,000 a day on this number.`, 200, { field: 'wa.callAgent' });
    const undo = () => graph(cfg.accessToken, `${encodeURIComponent(cfg.phoneNumberId)}/settings`, { method: 'POST', body: metaCallingSettings(domain, false) });
    const pw = await sipPassword(cfg);
    if (!pw.ok) { await undo(); return fail(`${pw.error} Calling was switched back off.`); }
    const t = await ensureSipDomain(creds, {
      domainName: domain, voiceUrl: `${origin}/api/voice-webhook.php`, statusUrl: `${origin}/api/voice-status-webhook.php?a=${encodeURIComponent(accountId)}`,
      username: number, password: pw.password,
    }, row?.sip_domain_sid ?? '');
    if (!t.ok) { await undo(); return fail(`${t.error} Calling was switched back off at Meta.`); }
    await env.DB.prepare('UPDATE crm_whatsapp_config SET call_agent_id = ?, sip_domain = ?, sip_domain_sid = ?, calling_at = ? WHERE account_id = ?')
      .bind(agent.id, t.domain, t.sid, nowIso(), accountId).run();
    return json({
      success: true, sipDomain: t.domain,
      message: `WhatsApp calls to ${number} now go to ${agent.name}${agent.status === 'live' ? '' : ' — switch the agent to live so it answers'}. Meta says the call button can take up to 7 days to appear for everyone. Make a test call from your own WhatsApp.`,
    });
  }

  if (action === 'calling_disable') {
    const off = await graph(cfg.accessToken, `${encodeURIComponent(cfg.phoneNumberId)}/settings`, { method: 'POST', body: metaCallingSettings(row?.sip_domain ?? '', false) });
    await env.DB.prepare("UPDATE crm_whatsapp_config SET call_agent_id = '', calling_at = '' WHERE account_id = ?").bind(accountId).run();
    return off.ok ? json({ success: true }) : fail(`Stopped answering here, but Meta did not switch calling off: ${off.error}. Switch it off in WhatsApp Manager.`);
  }

  const phone = waDigits(clip(d.to, 40));
  if (phone.length < 8) return fail('Give a WhatsApp number with its country code, such as +92 300 1234567.', 200, { field: 'wa.callTo' });
  const perm = await permissionOf(env, accountId, phone);

  if (action === 'call_permission_ask') {
    const { results: asked } = await env.DB.prepare("SELECT at FROM crm_whatsapp_messages WHERE account_id = ? AND phone = ? AND direction = 'out' AND sent_by LIKE 'call request%' AND at > ?")
      .bind(accountId, phone, new Date(Date.now() - 7 * 86_400_000).toISOString()).all<{ at: string }>();
    const may = mayAskAgain(perm, (asked ?? []).map(a => a.at));
    if (!may.ok) return fail(may.why, 200, { field: 'wa.callTo' });
    const name = clip(d.name, 120), language = clip(d.language, 20);
    const r = name
      ? await sendWhatsApp(env, accountId, phone, { template: name, language, params: Array.isArray(d.params) ? d.params : [] }, `call request (${user.email})`)
      : await sendWhatsApp(env, accountId, phone, { callPermission: clip(d.text, 1000) || 'May we call you on WhatsApp about your enquiry?' }, `call request (${user.email})`);
    if (!r.ok) return fail(r.code === 'outside_window' ? `${r.error} Choose your approved call-request template.` : r.error, 200, { code: r.code, field: r.field ?? 'wa.callTo' });
    await env.DB.prepare(
      `INSERT INTO crm_whatsapp_call_permissions (account_id, phone, status, asked_at) VALUES (?, ?, 'asked', ?)
       ON CONFLICT(account_id, phone) DO UPDATE SET asked_at = excluded.asked_at, status = CASE WHEN status = 'declined' THEN 'asked' ELSE status END`,
    ).bind(accountId, phone, nowIso()).run();
    return json({ success: true, message: 'Asked. When they tap Allow, you can call them from here.' });
  }

  if (action === 'call') {
    if (!row?.calling_at || !row.sip_domain) return fail('Switch on "AI answers WhatsApp calls" first — calls go out the same way.', 200, { field: 'wa.callAgent' });
    const p = permissionNow(perm);
    if (!p.ok) return fail(p.why, 200, { code: 'no_permission', field: 'wa.callTo' });
    const consent = await env.DB.prepare('SELECT status FROM crm_whatsapp_consent WHERE account_id = ? AND phone = ?').bind(accountId, phone).first<{ status: string }>();
    if (consent?.status === 'out') return fail('This number asked not to be contacted (STOP). Nothing was dialled.', 200, { field: 'wa.callTo' });
    if (!creds?.accountSid || !creds.authToken) return fail('Twilio is not connected (Settings → Email & SMS).');
    const voice = await env.DB.prepare('SELECT * FROM crm_voice_agents WHERE id = ? AND account_id = ?').bind(row.call_agent_id, accountId).first<{ id: string; agent_id: string }>();
    if (!voice) return fail('The voice agent chosen for WhatsApp calls is gone. Choose another.', 200, { field: 'wa.callAgent' });
    const agent = voice.agent_id ? await env.DB.prepare('SELECT * FROM crm_ai_agents WHERE id = ? AND account_id = ?').bind(voice.agent_id, accountId).first<AgentConfig>() : null;
    if (agent && !withinHours(agent)) return fail(`It is outside ${agent.name}’s hours, so no call goes out. Change the hours on the AI agent if this is wrong.`);
    const lim = await rateLimit(env, { what: 'voice-call', who: accountId, max: 20, windowSeconds: 3600 });
    if (!lim.allowed) return fail(`That is 20 calls this hour from this workspace. Try again in ${Math.ceil(lim.retryAfter / 60)} minutes.`, 429);
    const room = await allowanceCheck(env, accountId, 'voice_minutes', 1);
    if (!room.ok) return fail(room.message, 402, refusalBody(room));
    if (!(await liveKeys(env, accountId)).length) return fail('Calls need a Google AI key that can hold a live conversation, and this install has none. Nothing was dialled.');
    const pw = await sipPassword(cfg);
    if (!pw.ok) return fail(pw.error);

    const number = businessNumber(cfg);
    const sessionId = rid('call');
    const now = nowIso();
    await env.DB.prepare(
      `INSERT INTO crm_voice_sessions (id, account_id, voice_agent_id, direction, from_number, to_number, status, started_by, channel, created_at, updated_at)
       VALUES (?,?,?, 'outbound', ?,?, 'queued', ?, 'whatsapp', ?,?)`,
    ).bind(sessionId, accountId, voice.id, number, `+${phone}`, user.email, now, now).run();
    const token = await signStreamToken(await streamSecret(env), sessionId, accountId, Date.now() + OUTBOUND_TOKEN_MS);
    const r = await placeSipCall(creds, {
      toUri: metaSipUri(phone), from: `sip:${number}@${row.sip_domain}`, username: number, password: pw.password,
      twiml: streamTwiml(origin, token), statusUrl: `${origin}/api/voice-status-webhook.php?a=${encodeURIComponent(accountId)}`,
    });
    if (!r.ok) {
      await env.DB.prepare("UPDATE crm_voice_sessions SET status = 'ended', outcome = 'not placed', ended_at = ?, updated_at = ? WHERE id = ?").bind(now, now, sessionId).run();
      return fail(r.error);
    }
    await env.DB.prepare("UPDATE crm_voice_sessions SET provider_ref = ?, status = 'ringing', updated_at = ? WHERE id = ?").bind(r.sid, nowIso(), sessionId).run();
    return json({ success: true, id: sessionId, message: `Calling +${phone} on WhatsApp.` });
  }

  return fail('Unknown action.', 400);
}

/* ── Logging a WhatsApp call on the contact and the deal ── */

/**
 * The spec: "log each call on the contact and deal". The engagement timeline
 * already has it (voiceCalls.ts settle); this puts the same line where the
 * team works — the contact's activity, and the activity of each of their open
 * deals. A caller who never wrote becomes a contact, as a first message does.
 */
export async function logCallOnCrm(env: Env, accountId: string, phone: string, summary: string): Promise<void> {
  if (!E164.test(phone)) return;
  const now = nowIso();
  let contactId = '';
  await dataUpdate(env.DB, accountId, 'crm_contacts', cur => {
    let list: Rec[];
    try { list = JSON.parse(cur || '[]') as Rec[]; } catch { return null; }
    if (!Array.isArray(list)) return null;
    let c = list.find(x => samePhone(String(x.phone ?? ''), phone));
    if (!c) {
      const lead: Lead = { email: '', phone, name: '', firstName: '', lastName: '', company: '', jobTitle: '', website: '', address: '', tags: ['whatsapp'], notes: '', dealTitle: '', dealValue: 0, custom: {} };
      const made = upsertContacts(cur, [lead], 'WhatsApp call', now, () => rid('c'));
      if (!made) return null;
      list = JSON.parse(made.next) as Rec[];
      c = list.find(x => String(x.id) === made.applied[0]?.contactId);
      if (!c) return null;
    }
    contactId = String(c.id);
    c.activities = [{ id: rid('a'), type: 'call', description: summary, timestamp: now }, ...(Array.isArray(c.activities) ? c.activities as Rec[] : [])].slice(0, 200);
    c.lastActivity = now;
    return JSON.stringify(list);
  });
  await dataUpdate(env.DB, accountId, 'crm_pipelines', cur => {
    let pipes: Rec[];
    try { pipes = JSON.parse(cur || '[]') as Rec[]; } catch { return null; }
    if (!Array.isArray(pipes)) return null;
    let touched = 0;
    for (const p of pipes) for (const st of Array.isArray(p.stages) ? p.stages as Rec[] : []) for (const deal of Array.isArray(st.deals) ? st.deals as Rec[] : []) {
      if ((deal.status ?? 'active') !== 'active') continue;
      if ((contactId && String(deal.contactId) === contactId) || (deal.contactPhone && samePhone(String(deal.contactPhone), phone))) {
        deal.activity = [{ id: rid('da'), text: summary.slice(0, 200), timestamp: now }, ...(Array.isArray(deal.activity) ? deal.activity as Rec[] : [])].slice(0, 50);
        touched++;
      }
    }
    return touched ? JSON.stringify(pipes) : null;
  });
}
