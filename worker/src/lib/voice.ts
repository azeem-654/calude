/**
 * AI voice: the provider interface, and the one provider behind it.
 *
 * ── History ──
 *
 * Until 2026-12-10 this file was an interface with an empty provider list,
 * on purpose: a voice agent that appeared configured and silently answered
 * nothing is worse than a screen that says a provider is needed. The data
 * model, the screens and this interface were built first so that adding a
 * provider would be one file and one line, not a rearrangement.
 *
 * ── Twilio, on the workspace's own account ──
 *
 * The provider is Twilio Voice with the Twilio credentials the workspace
 * already connected for SMS (lib/voiceTwilio.ts). Twilio carries the call and
 * streams its audio to this Worker; the AI that speaks is Gemini Live on the
 * install's AI keys, the same model choice and voice as Protron's live talk
 * (routes/live.ts). routes/voiceCalls.ts is the bridge between them.
 *
 * "Available" is now per workspace, not per install: the provider exists
 * everywhere, but a workspace without Twilio credentials cannot place or take
 * a call, and every screen and route says exactly that.
 */
import { installSecret, type Env } from './db';
import { loadSmsConfig } from './sms';
import { OUTBOUND_TOKEN_MS, signStreamToken, streamTwiml } from './voiceCall';
import { placeCall, redirectCall } from './voiceTwilio';
import { loadVapi, vapi } from './voiceVapi';

export interface VoiceSessionInput {
  accountId: string;
  voiceAgentId: string;
  toNumber?: string;
  fromNumber?: string;
  /** The AI agent whose knowledge and rules the voice agent speaks with. */
  agentId: string;
  /** The call-log row this call writes to; the stream token names it. */
  sessionId: string;
  /** The app's own https origin — where Twilio streams the audio and reports the ending. */
  origin: string;
  /** The longest this call may run, in seconds (the plan's minutes left). Vapi only; Twilio's bridge cuts it itself. */
  maxSeconds?: number;
}

export interface VoiceResult {
  ok: boolean;
  /** The provider's own id for the call, stored so a webhook can be matched. */
  ref?: string;
  error?: string;
}

export interface VoiceProvider {
  readonly id: string;
  readonly label: string;
  /** What the owner has to supply before this can be switched on. */
  readonly needs: string[];
  startSession(env: Env, input: VoiceSessionInput): Promise<VoiceResult>;
  endSession(env: Env, accountId: string, ref: string): Promise<VoiceResult>;
  /** Providers sign their callbacks differently; each one knows its own. */
  verifyWebhook(env: Env, accountId: string, req: Request, form: FormData): Promise<boolean>;
}

/** The secret stream tokens are signed with (lib/voiceCall.ts). */
export const streamSecret = (env: Env) => installSecret(env.DB, 'voice_stream');

const NOT_CONNECTED = 'Twilio is not connected to this workspace. Add your Twilio Account SID and auth token in Settings → Email & SMS, then come back.';

const twilio: VoiceProvider = {
  id: 'twilio',
  label: 'Twilio (your own account)',
  needs: ['A Twilio account connected in Settings → Email & SMS', 'A Twilio phone number with voice'],

  async startSession(env, input) {
    const creds = await loadSmsConfig(env, input.accountId);
    if (!creds?.accountSid || !creds.authToken) return { ok: false, error: NOT_CONNECTED };
    if (!/^https:\/\//.test(input.origin)) return { ok: false, error: 'This install has no https address for Twilio to stream the call to (APP_ORIGIN).' };
    const token = await signStreamToken(await streamSecret(env), input.sessionId, input.accountId, Date.now() + OUTBOUND_TOKEN_MS);
    const r = await placeCall(creds, {
      to: input.toNumber ?? '', from: input.fromNumber ?? '',
      twiml: streamTwiml(input.origin, token),
      statusUrl: `${input.origin}/api/voice-status-webhook.php?a=${encodeURIComponent(input.accountId)}`,
    });
    return r.ok ? { ok: true, ref: r.sid } : { ok: false, error: r.error };
  },

  async endSession(env, accountId, ref) {
    const creds = await loadSmsConfig(env, accountId);
    if (!creds?.authToken) return { ok: false, error: NOT_CONNECTED };
    const r = await redirectCall(creds, ref, '<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
    return r.ok ? { ok: true, ref } : { ok: false, error: r.error };
  },

  async verifyWebhook(env, accountId, req, form) {
    const given = req.headers.get('X-Twilio-Signature') ?? '';
    if (!given) return false;
    const creds = await loadSmsConfig(env, accountId);
    if (!creds?.authToken) return false;
    /* The same HMAC as the SMS webhooks — one implementation of Twilio's scheme. */
    const { twilioSigned } = await import('../routes/misc');
    return twilioSigned(creds.authToken, given, req.url, env.APP_ORIGIN, form);
  },
};

/**
 * Vapi (lib/voiceVapi.ts): the install's one Vapi account, an assistant per
 * voice agent. The call is Vapi's end to end; its server messages come to
 * /api/vapi-webhook.php, which settles it exactly as a Twilio call is settled.
 */
const vapiProvider: VoiceProvider = {
  id: 'vapi',
  label: 'Vapi (the install’s account)',
  needs: ['The owner’s Vapi private key and model in Settings → Platform services', 'The voice agent prepared on Vapi', 'A number: the workspace’s Twilio number imported into Vapi, or a free US test number'],

  async startSession(env, input) {
    const v = await loadVapi(env);
    if (!v) return { ok: false, error: 'Vapi is not set up on this install. The owner adds the Vapi key in Settings → Platform services.' };
    const row = await env.DB.prepare('SELECT vapi_assistant_id, vapi_phone_number_id FROM crm_voice_agents WHERE id = ? AND account_id = ?')
      .bind(input.voiceAgentId, input.accountId).first<{ vapi_assistant_id: string; vapi_phone_number_id: string }>();
    if (!row?.vapi_assistant_id) return { ok: false, error: 'Prepare this voice agent on Vapi first.' };
    if (!row.vapi_phone_number_id) return { ok: false, error: 'Give this voice agent a number on Vapi first — calls go out from it.' };
    const r = await vapi(env, v.privateKey, '/call', {
      method: 'POST',
      body: {
        assistantId: row.vapi_assistant_id, phoneNumberId: row.vapi_phone_number_id, customer: { number: input.toNumber ?? '' },
        name: `call ${input.sessionId}`.slice(0, 40),
        assistantOverrides: { ...(input.maxSeconds ? { maxDurationSeconds: input.maxSeconds } : {}), metadata: { accountId: input.accountId, sessionId: input.sessionId, voiceAgentId: input.voiceAgentId } },
      },
    });
    const id = String(r.data.id ?? '');
    return r.ok && id ? { ok: true, ref: id } : { ok: false, error: r.error || 'Vapi did not start the call.' };
  },

  async endSession(env, _accountId, ref) {
    const v = await loadVapi(env);
    if (!v) return { ok: false, error: 'Vapi is not set up on this install.' };
    const c = await vapi(env, v.privateKey, `/call/${encodeURIComponent(ref)}`);
    const control = String(((c.data.monitor ?? {}) as Record<string, unknown>).controlUrl ?? '');
    if (!c.ok || !/^https:\/\//.test(control)) return { ok: false, error: c.error || 'Vapi gave no way to end that call; it may already have ended.' };
    try {
      const r = await fetch(control, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'end-call' }) });
      return r.ok ? { ok: true, ref } : { ok: false, error: `Vapi refused to end the call (HTTP ${r.status}).` };
    } catch (e) {
      return { ok: false, error: `Could not reach Vapi: ${e instanceof Error ? e.message : String(e)}` };
    }
  },

  /* Vapi's messages are JSON with a header secret, checked in routes/vapiWebhook.ts — never a Twilio-style form. */
  async verifyWebhook() { return false; },
};

export const PROVIDERS: Record<string, VoiceProvider> = { twilio, vapi: vapiProvider };

export const voiceProviders = (): { id: string; label: string; needs: string[] }[] =>
  Object.values(PROVIDERS).map(p => ({ id: p.id, label: p.label, needs: p.needs }));

const providerOf = async (env: Env, accountId: string, voiceAgentId: string) => {
  const row = await env.DB.prepare('SELECT provider FROM crm_voice_agents WHERE id = ? AND account_id = ?')
    .bind(voiceAgentId, accountId).first<{ provider: string }>();
  return row?.provider ? PROVIDERS[row.provider] : undefined;
};

export async function startVoiceSession(env: Env, input: VoiceSessionInput): Promise<VoiceResult> {
  const p = await providerOf(env, input.accountId, input.voiceAgentId);
  if (!p) return { ok: false, error: 'This voice agent has no phone number connected yet. Choose your Twilio number on it first.' };
  return p.startSession(env, input);
}

export async function endVoiceSession(env: Env, accountId: string, voiceAgentId: string, ref: string): Promise<VoiceResult> {
  const p = await providerOf(env, accountId, voiceAgentId);
  if (!p) return { ok: false, error: 'This voice agent has no provider.' };
  return p.endSession(env, accountId, ref);
}

/** What a screen should say about voice for this workspace. */
export async function voiceStatus(env: Env, accountId: string) {
  const creds = accountId ? await loadSmsConfig(env, accountId).catch(() => null) : null;
  const connected = !!(creds?.accountSid && creds.authToken);
  return {
    available: connected,
    twilioConnected: connected,
    providers: voiceProviders(),
    message: connected ? '' : NOT_CONNECTED,
  };
}
