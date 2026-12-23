/**
 * Vapi as a second AI voice provider (docs/claude/platform.md → Vapi).
 *
 *   caller ⇄ Vapi (its own speech, model and telephony) ⇄ /api/vapi-webhook.php
 *
 * Unlike Twilio, where this Worker is the audio bridge to Gemini Live, Vapi
 * runs the whole conversation; this app keeps one assistant per voice agent in
 * sync, imports the workspace's Twilio number (or a free US test number), and
 * learns what happened from Vapi's server messages.
 *
 * ── One Vapi account for the install ──
 *
 * Vapi has no sub-accounts, so the owner's private key (Settings → Platform
 * services, `crm_install_providers` kind `vapi`, encrypted) serves every
 * workspace: each voice agent gets its own assistant, tagged with its
 * workspace, and every minute is charged to that workspace's `voice_minutes`
 * because the operator pays Vapi for all of them.
 *
 * ── No public key, on purpose ──
 *
 * Vapi's browser SDK starts calls with a public key, and a public key lets the
 * caller override the assistant — its webhook address included. So no public
 * key is ever issued: the server creates every call, the browser test as a web
 * call whose room link the page opens. Nothing a browser sends can change an
 * assistant, and the webhook secret never leaves the server.
 *
 * ── Nothing invented ──
 *
 * The model is the owner's choice ("provider/model" as Vapi names it), never
 * a default written here (CLAUDE.md: never hard-code a model id). Recording is
 * off; transcripts are kept, as for Twilio calls. The transcriber is Gladia
 * on "automatic multiple languages", which lists Urdu.
 */
import { decryptSecret, encryptSecret } from './crypto';
import { installSecret, nowIso, type Env } from './db';
import { callPrompt, type AiAgentRow, type Article, type VoiceAgentRow } from './voiceCall';

const KIND = 'vapi';
const SECRET_KEY = 'mailbox_key'; // the install key other install-wide credentials use
export const vapiBase = (env: Env) => (env.VAPI_BASE || 'https://api.vapi.ai').replace(/\/+$/, '');

export interface VapiInstall {
  privateKey: string;
  /** "provider/model", e.g. as Vapi's dashboard lists it. Required before any assistant is made. */
  model: string;
  /** Sent by Vapi on every server message (X-Vapi-Secret), generated here, never shown. */
  webhookSecret: string;
  status: string; lastError: string; updatedAt: string;
}

export async function loadVapi(env: Env): Promise<VapiInstall | null> {
  const row = await env.DB.prepare('SELECT credentials, status, last_error AS lastError, updated_at AS updatedAt FROM crm_install_providers WHERE kind = ?')
    .bind(KIND).first<{ credentials: string; status: string; lastError: string; updatedAt: string }>();
  if (!row?.credentials) return null;
  try {
    const c = JSON.parse(await decryptSecret(await installSecret(env.DB, SECRET_KEY), row.credentials)) as Partial<VapiInstall>;
    if (!c.privateKey || !c.webhookSecret) return null;
    return { privateKey: c.privateKey, model: c.model ?? '', webhookSecret: c.webhookSecret, status: row.status, lastError: row.lastError, updatedAt: row.updatedAt };
  } catch { return null; }
}

/** Save the owner's key and model. A blank key keeps the stored one; any change starts unverified. */
export async function saveVapi(env: Env, privateKey: string, model: string): Promise<{ ok: true } | { ok: false; field: string; error: string }> {
  const prev = await loadVapi(env);
  const key = privateKey.trim() || prev?.privateKey || '';
  if (!/^[0-9a-f-]{20,80}$/i.test(key)) return { ok: false, field: 'vapi.privateKey', error: 'Paste the private API key from dashboard.vapi.ai → API Keys (not the public key).' };
  const m = model.trim();
  if (!/^[a-z0-9-]{2,40}\/[\w.:-]{2,80}$/i.test(m)) return { ok: false, field: 'vapi.model', error: 'Name the model as provider/model, the way Vapi lists it (Assistants → Model), for example google/<model>.' };
  const webhookSecret = prev?.webhookSecret || crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
  const blob = await encryptSecret(await installSecret(env.DB, SECRET_KEY), JSON.stringify({ privateKey: key, model: m, webhookSecret }));
  await env.DB.prepare(
    `INSERT INTO crm_install_providers (kind, provider, credentials, status, last_error, updated_at) VALUES (?, 'vapi', ?, 'unknown', '', ?)
     ON CONFLICT(kind) DO UPDATE SET credentials = excluded.credentials, status = 'unknown', last_error = '', updated_at = excluded.updated_at`,
  ).bind(KIND, blob, nowIso()).run();
  return { ok: true };
}

export async function markVapi(env: Env, ok: boolean, error = ''): Promise<void> {
  await env.DB.prepare('UPDATE crm_install_providers SET status = ?, last_error = ?, updated_at = ? WHERE kind = ?')
    .bind(ok ? 'ok' : 'error', error.slice(0, 300), nowIso(), KIND).run();
}

/* ── Calling Vapi ── */

export interface VapiAnswer { ok: boolean; status: number; data: Record<string, unknown>; error: string }

export async function vapi(env: Env, key: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<VapiAnswer> {
  try {
    const r = await fetch(`${vapiBase(env)}${path}`, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Bearer ${key}`, ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const text = await r.text();
    let data: Record<string, unknown> = {};
    try { data = text ? JSON.parse(text) as Record<string, unknown> : {}; } catch { data = {}; }
    if (r.ok) return { ok: true, status: r.status, data, error: '' };
    const msg = Array.isArray(data.message) ? (data.message as unknown[]).join('; ') : String(data.message ?? data.error ?? text);
    return { ok: false, status: r.status, data, error: r.status === 401 ? 'Vapi refused the private key.' : `Vapi said (HTTP ${r.status}): ${msg.replace(/\s+/g, ' ').slice(0, 240)}` };
  } catch (e) {
    return { ok: false, status: 0, data: {}, error: `Could not reach Vapi: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/* ── The assistant a voice agent becomes ── */

export const webhookUrl = (origin: string) => `${origin.replace(/\/+$/, '')}/api/vapi-webhook.php`;
const MAX_CALL_S = 15 * 60;

/**
 * The assistant body for one voice agent: the same prompt as a Twilio call
 * (lib/voiceCall.ts callPrompt — business, knowledge, the rules, Urdu or
 * English), recording off, a hang-up tool, a transfer when the agent has an
 * E.164 number, and "take a message" answered by our webhook.
 */
export function assistantBody(o: {
  voice: VoiceAgentRow; agent: AiAgentRow | null; articles: Article[]; model: string; origin: string; secret: string; accountId: string;
}): Record<string, unknown> {
  const [provider, ...rest] = o.model.split('/');
  const canTransfer = /^\+[1-9]\d{7,14}$/.test(o.voice.transfer_to ?? '');
  /* Vapi speaks firstMessage word for word and then listens, so a notice left
     to the prompt came after the caller had already spoken, or never. What a
     caller must hear first (that this is an AI, and that the call is written
     down) is therefore in the opening line itself, and the prompt is not asked
     to say the notice a second time. */
  const greeting = (o.voice.greeting ?? '').trim();
  const notice = (o.voice.consent_text ?? '').trim();
  const saysAi = /\bAI\b|artificial intelligence|اے آئی|مصنوعی ذہانت/i.test(`${greeting} ${notice}`);
  const opening = greeting ? [greeting.slice(0, 500), saysAi ? '' : 'I am an AI assistant.', notice.slice(0, 400)].filter(Boolean).join(' ') : '';
  const system = callPrompt({ voice: opening ? { ...o.voice, consent_text: '' } : o.voice, agent: o.agent, articles: o.articles, direction: 'inbound', open: true, canTransfer })
    .replace('call end_call', 'end the call').replace('call transfer_to_person', 'transfer the call')
    + (opening ? '' : '\n\nIn your very first sentence, say that you are an AI assistant.');
  const tools: Record<string, unknown>[] = [
    { type: 'endCall' },
    {
      type: 'function', async: false,
      function: {
        name: 'take_message', description: 'Leave a message for the business: who called, how to reach them, and what it is about.',
        parameters: { type: 'object', properties: { name: { type: 'string' }, phone: { type: 'string' }, message: { type: 'string' } }, required: ['message'] },
      },
    },
  ];
  if (canTransfer) tools.push({ type: 'transferCall', destinations: [{ type: 'number', number: o.voice.transfer_to, message: 'Putting you through now.' }] });
  return {
    name: `${o.voice.name}`.slice(0, 40),
    ...(opening ? { firstMessage: opening } : { firstMessageMode: 'assistant-speaks-first-with-model-generated-message' }),
    model: { provider, model: rest.join('/'), messages: [{ role: 'system', content: system }], tools },
    transcriber: { provider: 'gladia', languageBehaviour: 'automatic multiple languages' },
    maxDurationSeconds: MAX_CALL_S,
    artifactPlan: { recordingEnabled: false, videoRecordingEnabled: false },
    server: { url: webhookUrl(o.origin), headers: { 'X-Vapi-Secret': o.secret } },
    serverMessages: ['status-update', 'end-of-call-report', 'tool-calls'],
    metadata: { accountId: o.accountId, voiceAgentId: o.voice.id, app: 'protected-central' },
  };
}

/** The phone-number settings: no assistant on it, so Vapi asks us first (assistant-request) and the allowance is checked before answering. */
export const numberServer = (origin: string, secret: string) => ({ url: webhookUrl(origin), headers: { 'X-Vapi-Secret': secret } });

/* ── Reading what Vapi reports ── */

/** Vapi's endedReason → the call log's outcome words (the Twilio ones where they mean the same). */
export function vapiOutcome(endedReason: string): string {
  const r = (endedReason || '').toLowerCase();
  if (!r) return 'completed';
  if (r.includes('transfer') || r.includes('forward')) return 'transferred';
  if (r.includes('exceeded-max-duration')) return 'time limit';
  if (r.includes('no-answer') || r.includes('did-not-answer')) return 'no answer';
  if (r.includes('busy')) return 'busy';
  if (r.includes('voicemail')) return 'voicemail';
  if (r.includes('error') || r.includes('failed') || r.includes('fault')) return 'failed';
  return 'completed';
}

/** Whole seconds between Vapi's start and end stamps; 0 when either is missing. */
export function vapiSeconds(startedAt: unknown, endedAt: unknown): number {
  const a = Date.parse(String(startedAt ?? '')), b = Date.parse(String(endedAt ?? ''));
  return Number.isFinite(a) && Number.isFinite(b) && b > a ? Math.round((b - a) / 1000) : 0;
}

/** "Caller:" / "Agent:" lines, as the Twilio bridge writes them, from Vapi's message list (or its plain transcript). */
export function vapiTranscript(call: Record<string, unknown>): string {
  const art = (call.artifact ?? {}) as Record<string, unknown>;
  const msgs = Array.isArray(art.messages) ? art.messages as Record<string, unknown>[] : [];
  const lines = msgs.filter(m => (m.role === 'user' || m.role === 'bot' || m.role === 'assistant') && String(m.message ?? '').trim())
    .map(m => `${m.role === 'user' ? 'Caller' : 'Agent'}: ${String(m.message).trim()}`);
  return (lines.length ? lines.join('\n') : String(art.transcript ?? call.transcript ?? '')).slice(0, 40_000);
}

/** Constant-time comparison of the X-Vapi-Secret header. */
export function secretMatches(given: string, want: string): boolean {
  if (!given || !want || given.length !== want.length) return false;
  let d = 0;
  for (let i = 0; i < want.length; i++) d |= given.charCodeAt(i) ^ want.charCodeAt(i);
  return d === 0;
}
