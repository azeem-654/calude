/**
 * Vapi: its server messages, and the voice screen's Vapi actions
 * (lib/voiceVapi.ts says why Vapi and how it is set up).
 *
 *   POST /api/vapi-webhook.php   Vapi's server messages. "webhook" in the path
 *                                passes the testing site's lock untouched.
 *   POST /api/voice.php          vapi_sync, vapi_import_number, vapi_free_number,
 *                                vapi_use_twilio, web_test — dispatched from
 *                                routes/voiceCalls.ts after its workspace check.
 *
 * ── Who is believed ──
 *
 * A message counts only with the install's secret in X-Vapi-Secret (set on
 * every assistant and number this app makes; nothing a browser holds can
 * change them, because no public key is issued). Anything that moves money —
 * the end-of-call report that meters minutes, a tool that writes to a
 * workspace — is then read back from Vapi with the private key
 * (GET /call/{id}), and the workspace is the one owning the call's assistant
 * or number in our own rows: never `metadata` from the message.
 */
import { body, fail, json } from '../lib/http';
import { nowIso, type Env, type SessionUser } from '../lib/db';
import { E164, loadSmsConfig } from '../lib/sms';
import {
  assistantBody, loadVapi, numberServer, secretMatches, vapi, vapiOutcome, vapiSeconds, vapiTranscript,
  type VapiInstall,
} from '../lib/voiceVapi';
import { type Article, type VoiceAgentRow, type AiAgentRow } from '../lib/voiceCall';
import { voiceNumbers } from '../lib/voiceTwilio';
import { check as allowanceCheck, refusalBody } from '../lib/allowanceStore';
import { recordEvent, rid } from '../lib/engagement';
import { rateLimit } from '../lib/rateLimit';
import { settle } from './voiceCalls';

type Rec = Record<string, unknown>;
const s = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);
const SORRY = 'Thank you for calling. Nobody can take your call just now. Please try again later. Goodbye.';

type AgentRow = VoiceAgentRow & { account_id: string; provider: string; vapi_assistant_id: string; vapi_phone_number_id: string; vapi_synced_at: string };

async function articlesOf(env: Env, accountId: string): Promise<Article[]> {
  const { results } = await env.DB.prepare("SELECT title, body FROM crm_kb_articles WHERE account_id = ? AND status = 'published' ORDER BY updated_at DESC LIMIT 25").bind(accountId).all<Article>();
  return results ?? [];
}

/** Create or update the voice agent's assistant on Vapi. */
export async function syncAssistant(env: Env, v: VapiInstall, accountId: string, voice: AgentRow, origin: string): Promise<{ ok: true; id: string } | { ok: false; error: string; field?: string }> {
  if (!v.model) return { ok: false, error: 'The owner has not chosen the Vapi model yet (Settings → Platform services → Vapi).' };
  const agent = voice.agent_id ? await env.DB.prepare('SELECT * FROM crm_ai_agents WHERE id = ? AND account_id = ?').bind(voice.agent_id, accountId).first<AiAgentRow>() : null;
  const payload = assistantBody({ voice, agent, articles: await articlesOf(env, accountId), model: v.model, origin, secret: v.webhookSecret, accountId });
  let r = voice.vapi_assistant_id
    ? await vapi(env, v.privateKey, `/assistant/${encodeURIComponent(voice.vapi_assistant_id)}`, { method: 'PATCH', body: payload })
    : await vapi(env, v.privateKey, '/assistant', { method: 'POST', body: payload });
  /* Deleted on Vapi's side: make it again rather than leave the agent pointing at nothing. */
  if (!r.ok && r.status === 404 && voice.vapi_assistant_id) r = await vapi(env, v.privateKey, '/assistant', { method: 'POST', body: payload });
  const id = s(r.data.id, 80);
  if (!r.ok || !id) return { ok: false, error: r.error || 'Vapi did not return the assistant.' };
  await env.DB.prepare('UPDATE crm_voice_agents SET vapi_assistant_id = ?, vapi_synced_at = ?, updated_at = ? WHERE id = ? AND account_id = ?')
    .bind(id, nowIso(), nowIso(), voice.id, accountId).run();
  return { ok: true, id };
}

/* ── The voice screen's Vapi actions ── */

export async function handleVapiActions(env: Env, x: { act: string; accountId: string; user: SessionUser; d: Rec; origin: string; voice: AgentRow | null }): Promise<Response> {
  const { act, accountId, d, origin, voice } = x;
  if (x.user.role !== 'agency') return fail('Only the business can change how its voice agents take calls.', 403, { code: 'not_allowed' });
  if (!voice) return fail('Choose a saved voice agent first.', 404);
  const v = await loadVapi(env);
  if (!v) return fail('Vapi is not set up on this install. The owner adds the Vapi key in Settings → Platform services.', 200, { code: 'vapi_off' });
  if (!/^https:\/\//.test(origin)) return fail('This install has no https address for Vapi to report calls to. Nothing was changed.');

  if (act === 'vapi_sync') {
    const r = await syncAssistant(env, v, accountId, voice, origin);
    return r.ok ? json({ success: true, message: `${voice.name} is ready on Vapi. Give it a number next.` }) : fail(r.error);
  }

  if (act === 'vapi_import_number' || act === 'vapi_free_number') {
    if (!voice.vapi_assistant_id) return fail('Prepare this voice agent on Vapi first.', 200, { field: 'vapiNumber' });
    let payload: Rec;
    if (act === 'vapi_import_number') {
      const creds = await loadSmsConfig(env, accountId).catch(() => null);
      if (!creds?.accountSid || !creds.authToken) return fail('Connect Twilio first (Settings → Email & SMS): Vapi answers your Twilio number with its account.', 200, { field: 'vapiNumber' });
      const list = await voiceNumbers(creds);
      if (!list.ok) return fail(list.error, 200, { field: 'vapiNumber' });
      const n = list.numbers.find(z => z.sid === s(d.sid, 40));
      if (!n) return fail('That number is not on your Twilio account.', 200, { field: 'vapiNumber' });
      /* Vapi points the Twilio number at itself; the screen asked first and said so. */
      payload = { provider: 'twilio', number: n.number, twilioAccountSid: creds.accountSid, twilioAuthToken: creds.authToken, name: `${voice.name}`.slice(0, 40), server: numberServer(origin, v.webhookSecret) };
    } else {
      const area = s(d.areaCode, 3);
      if (!/^\d{3}$/.test(area)) return fail('Give a three-digit US area code, such as 415. Free Vapi numbers are US only and answer calls only.', 200, { field: 'vapiArea' });
      payload = { provider: 'vapi', numberDesiredAreaCode: area, name: `${voice.name} test`.slice(0, 40), server: numberServer(origin, v.webhookSecret) };
    }
    const r = await vapi(env, v.privateKey, '/phone-number', { method: 'POST', body: payload });
    const id = s(r.data.id, 80);
    if (!r.ok || !id) return fail(r.error || 'Vapi did not add the number.', 200, { field: act === 'vapi_free_number' ? 'vapiArea' : 'vapiNumber' });
    const number = s(r.data.number, 40);
    await env.DB.prepare("UPDATE crm_voice_agents SET provider = 'vapi', vapi_phone_number_id = ?, phone_number = ?, updated_at = ? WHERE id = ? AND account_id = ?")
      .bind(id, number, nowIso(), voice.id, accountId).run();
    return json({ success: true, number, message: number ? `${number} now rings ${voice.name} on Vapi.` : `The number is on Vapi; it may take a minute to be assigned.` });
  }

  if (act === 'vapi_use_twilio') {
    /* Back to the Twilio bridge: the Twilio number must be pointed here again with "Use this number". */
    await env.DB.prepare("UPDATE crm_voice_agents SET provider = 'twilio', updated_at = ? WHERE id = ? AND account_id = ?").bind(nowIso(), voice.id, accountId).run();
    return json({ success: true, message: 'This agent is back on Twilio. Choose its Twilio number again so calls come here.' });
  }

  if (act === 'web_test') {
    if (!voice.vapi_assistant_id) return fail('Prepare this voice agent on Vapi first.');
    const lim = await rateLimit(env, { what: 'voice-web-test', who: accountId, max: 10, windowSeconds: 3600 });
    if (!lim.allowed) return fail('That is ten browser tests this hour. Try again later.', 429);
    const room = await allowanceCheck(env, accountId, 'voice_minutes', 1);
    if (!room.ok) return fail(room.message, 402, refusalBody(room));
    const maxSeconds = Math.max(60, Math.min(15, typeof room.left === 'number' && room.left >= 0 ? room.left : 15) * 60);
    const sessionId = rid('call');
    const now = nowIso();
    await env.DB.prepare(
      `INSERT INTO crm_voice_sessions (id, account_id, voice_agent_id, direction, status, started_by, channel, provider, created_at, updated_at)
       VALUES (?,?,?, 'outbound', 'queued', ?, 'web', 'vapi', ?,?)`,
    ).bind(sessionId, accountId, voice.id, x.user.email, now, now).run();
    /* A web call made here, with the private key: the browser gets a room link, never a key. */
    const r = await vapi(env, v.privateKey, '/call', {
      method: 'POST',
      body: {
        assistantId: voice.vapi_assistant_id, name: `test ${sessionId}`.slice(0, 40),
        /* The transport a server may open with the private key. The room link
           ('daily') was refused on the first real account (2026-12-24, HTTP 400
           asking for a phone number): that kind needs a public key. */
        transport: { provider: 'vapi.websocket', audioFormat: { format: 'pcm_s16le', container: 'raw', sampleRate: 16000 } },
        assistantOverrides: { maxDurationSeconds: maxSeconds, metadata: { accountId, sessionId, voiceAgentId: voice.id } },
      },
    });
    const t = (r.data.transport ?? {}) as Rec;
    const url = s(t.websocketCallUrl, 500);
    const id = s(r.data.id, 80);
    if (!r.ok || !id || !/^wss:\/\//.test(url)) {
      await env.DB.prepare("UPDATE crm_voice_sessions SET status = 'ended', outcome = 'not placed', ended_at = ?, updated_at = ? WHERE id = ?").bind(now, now, sessionId).run();
      return fail(r.error || 'Vapi did not open a browser call.');
    }
    await env.DB.prepare("UPDATE crm_voice_sessions SET provider_ref = ?, status = 'ringing', updated_at = ? WHERE id = ?").bind(id, nowIso(), sessionId).run();
    return json({ success: true, id: sessionId, url, maxMinutes: Math.round(maxSeconds / 60) });
  }

  return fail(`"${act}" is not something this endpoint does.`, 400);
}

/* ── POST /api/vapi-webhook.php ── */

interface Owner { accountId: string; voice: AgentRow }

/** The workspace a call belongs to: by its assistant or number in OUR rows. */
async function ownerOf(env: Env, call: Rec): Promise<Owner | null> {
  const assistantId = s(call.assistantId, 80);
  const numberId = s(call.phoneNumberId, 80);
  const voice = assistantId
    ? await env.DB.prepare('SELECT * FROM crm_voice_agents WHERE vapi_assistant_id = ? LIMIT 1').bind(assistantId).first<AgentRow>()
    : numberId ? await env.DB.prepare('SELECT * FROM crm_voice_agents WHERE vapi_phone_number_id = ? LIMIT 1').bind(numberId).first<AgentRow>() : null;
  return voice ? { accountId: voice.account_id, voice } : null;
}

const callerOf = (call: Rec) => { const n = s(((call.customer ?? {}) as Rec).number, 40).replace(/[\s().-]/g, ''); return E164.test(n) ? n : ''; };

export async function handleVapiWebhook(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const v = await loadVapi(env);
  if (!v || !secretMatches(req.headers.get('X-Vapi-Secret') ?? '', v.webhookSecret)) return new Response('not signed', { status: 401 });
  const d = await body<{ message?: Rec }>(req);
  const m = (d.message ?? {}) as Rec;
  const type = s(m.type, 60);
  const call = (m.call ?? {}) as Rec;
  const callId = s(call.id, 80);
  const now = nowIso();

  /* Inbound: a number with no assistant asks which one answers. Never silence: a refusal still speaks. */
  if (type === 'assistant-request') {
    const numberId = s(call.phoneNumberId ?? (m.phoneNumber as Rec | undefined)?.id, 80);
    const voice = numberId ? await env.DB.prepare('SELECT * FROM crm_voice_agents WHERE vapi_phone_number_id = ? LIMIT 1').bind(numberId).first<AgentRow>() : null;
    const sorry = (why: string, accountId = '') => {
      if (accountId) void recordEvent(env, accountId, { kind: 'voice.refused', refId: callId, summary: `A call from ${callerOf(call) || 'a withheld number'} was not answered: ${why}`.slice(0, 400) }).catch(() => undefined);
      const [provider, ...rest] = v.model.split('/');
      return json(v.model
        ? { assistant: { firstMessage: SORRY, maxDurationSeconds: 15, model: { provider, model: rest.join('/'), messages: [{ role: 'system', content: 'Say goodbye politely and end the call.' }], tools: [{ type: 'endCall' }] }, artifactPlan: { recordingEnabled: false } } }
        : { error: SORRY });
    };
    if (!voice?.vapi_assistant_id || voice.provider !== 'vapi') return sorry('no voice agent answers this number');
    if (voice.status !== 'live') return sorry('the voice agent is a draft', voice.account_id);
    const room = await allowanceCheck(env, voice.account_id, 'voice_minutes', 1);
    if (!room.ok) return sorry(room.message, voice.account_id);
    if (callId) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO crm_voice_sessions (id, account_id, voice_agent_id, provider_ref, direction, from_number, to_number, status, channel, provider, created_at, updated_at)
         VALUES (?,?,?,?, 'inbound', ?,?, 'ringing', 'phone', 'vapi', ?,?)`,
      ).bind(rid('call'), voice.account_id, voice.id, callId, callerOf(call), voice.phone_number, now, now).run();
    }
    return json({ assistantId: voice.vapi_assistant_id });
  }

  if (!callId) return json({ success: true });

  if (type === 'status-update') {
    const st = s(m.status, 20).toLowerCase();
    if (['queued', 'ringing', 'in-progress', 'forwarding'].includes(st)) {
      await env.DB.prepare("UPDATE crm_voice_sessions SET status = ?, updated_at = ? WHERE provider_ref = ? AND provider = 'vapi' AND status != 'ended'").bind(st, now, callId).run();
    }
    return json({ success: true });
  }

  if (type === 'end-of-call-report' || type === 'tool-calls') {
    /* Read back from Vapi: what the report says is not what gets counted. */
    const r = await vapi(env, v.privateKey, `/call/${encodeURIComponent(callId)}`);
    if (!r.ok) return type === 'tool-calls' ? json({ results: [] }) : new Response('could not confirm the call', { status: 502 });
    const real = r.data;
    const owner = await ownerOf(env, real);
    if (!owner) return json(type === 'tool-calls' ? { results: [] } : { success: true });

    if (type === 'tool-calls') {
      const list = Array.isArray(m.toolCallList) ? m.toolCallList as Rec[] : [];
      const results: { toolCallId: string; result: string }[] = [];
      for (const tc of list.slice(0, 5)) {
        const fn = (tc.function ?? {}) as Rec;
        let args: Rec = {};
        try { args = typeof fn.arguments === 'string' ? JSON.parse(fn.arguments) as Rec : (fn.arguments ?? {}) as Rec; } catch { args = {}; }
        if (s(fn.name, 40) === 'take_message') {
          await recordEvent(env, owner.accountId, {
            kind: 'voice.message', refId: callId,
            summary: `Message from ${s(args.name, 80) || 'a caller'}${s(args.phone, 40) ? ` (${s(args.phone, 40)})` : ''}: ${s(args.message, 600)}`.slice(0, 800),
          });
          results.push({ toolCallId: s(tc.id, 80), result: 'The message is saved for the team.' });
        } else results.push({ toolCallId: s(tc.id, 80), result: 'That is not something this assistant can do.' });
      }
      return json({ results });
    }

    /* end-of-call-report: the session row, made now if the call began elsewhere (Vapi's dashboard). */
    let row = await env.DB.prepare('SELECT id FROM crm_voice_sessions WHERE account_id = ? AND provider_ref = ?').bind(owner.accountId, callId).first<{ id: string }>();
    if (!row) {
      const id = rid('call');
      const outbound = s(real.type, 40) === 'outboundPhoneCall';
      await env.DB.prepare(
        `INSERT INTO crm_voice_sessions (id, account_id, voice_agent_id, provider_ref, direction, from_number, to_number, status, channel, provider, created_at, updated_at)
         VALUES (?,?,?,?, ?, ?,?, 'in-progress', ?, 'vapi', ?,?)`,
      ).bind(id, owner.accountId, owner.voice.id, callId, outbound ? 'outbound' : 'inbound', outbound ? owner.voice.phone_number : callerOf(real), outbound ? callerOf(real) : owner.voice.phone_number,
        ['webCall', 'vapi.websocketCall'].includes(s(real.type, 40)) ? 'web' : 'phone', now, now).run();
      row = { id };
    }
    await settle(env, owner.accountId, row.id, { durationS: vapiSeconds(real.startedAt, real.endedAt), outcome: vapiOutcome(s(real.endedReason, 120)), transcript: vapiTranscript(real) });
    return json({ success: true });
  }

  return json({ success: true });
}
