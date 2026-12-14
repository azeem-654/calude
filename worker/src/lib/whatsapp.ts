/**
 * WhatsApp Business Platform — the official Cloud API, per workspace
 * (docs/CONSTRUCTION-PLAN.md, Release 1; docs/PROTRON-ROADMAP.md item 5).
 *
 * Only the official API: driving WhatsApp Web or a personal number breaks
 * WhatsApp's terms and gets numbers banned (PROTRON-ROADMAP.md, "WhatsApp,
 * plainly"). Each workspace connects its own Meta app and number, so messages
 * are billed to the customer's own Meta account — nothing here costs the
 * operator per message, which is why there is no allowance meter.
 *
 * ── Secrets ──
 * The access token and the app secret are encrypted at rest with the same
 * install key as SMS credentials, and never returned to a browser — not even a
 * tail. A blank field on save keeps the stored one; changing either clears the
 * verified stamp, so "Connected" always means the current pair was checked.
 *
 * ── The webhook ──
 * Public (Meta calls it), so nothing it carries is believed until the
 * X-Hub-Signature-256 HMAC verifies with the app secret of a workspace that
 * claims the phone number id it names. Every claimant's secret is tried, not
 * the first row's — two workspaces can name the same number id, and only the
 * one holding the app's secret owns what arrives (the same rule as SMS,
 * lib/smsInbound.ts).
 */
import { decryptSecret, encryptSecret } from './crypto';
import { installSecret, nowIso, type Env } from './db';

/* The Graph API version is Meta's, not a model id: pinned so a payload shape
   cannot change under us; raise it deliberately. */
export const GRAPH = 'https://graph.facebook.com/v21.0';
const SECRET_KEY = 'mailbox_key'; // the install key mailbox and SMS credentials use

export interface WaConfig {
  accountId: string;
  phoneNumberId: string;
  wabaId: string;
  displayNumber: string;
  verifyToken: string;
  accessToken: string;
  appSecret: string;
  verifiedAt: string;
  /** Where a new enquiry's deal goes, as the lead webhook does it. Blank = no deal. */
  pipelineId: string;
  stageId: string;
}

interface Row {
  account_id: string; phone_number_id: string; waba_id: string; display_number: string; verify_token: string;
  access_token: string; app_secret: string; verified_at: string | null; pipeline_id: string; stage_id: string;
}

const fromRow = async (env: Env, r: Row): Promise<WaConfig> => {
  const key = await installSecret(env.DB, SECRET_KEY);
  const dec = async (s: string) => (s ? decryptSecret(key, s).catch(() => '') : '');
  return {
    accountId: r.account_id, phoneNumberId: r.phone_number_id, wabaId: r.waba_id, displayNumber: r.display_number,
    verifyToken: r.verify_token, accessToken: await dec(r.access_token), appSecret: await dec(r.app_secret),
    verifiedAt: r.verified_at ?? '', pipelineId: r.pipeline_id, stageId: r.stage_id,
  };
};

export async function loadWaConfig(env: Env, accountId: string): Promise<WaConfig | null> {
  const r = await env.DB.prepare('SELECT * FROM crm_whatsapp_config WHERE account_id = ?').bind(accountId).first<Row>();
  return r ? fromRow(env, r) : null;
}

export async function encryptWa(env: Env, plain: string): Promise<string> {
  return plain ? encryptSecret(await installSecret(env.DB, SECRET_KEY), plain) : '';
}

/* ── Phone numbers ── */

/** WhatsApp ids are digits with the country code and no "+". */
export const waDigits = (p: string) => p.replace(/\D/g, '').replace(/^00/, '');

/* ── Words that end a conversation ──
   English and Urdu (Roman and script), as the spec asks: "STOP or band karo
   ends sequences". Whole message only, so "don't stop the work" is not one. */
const STOP_WORDS = new Set(['stop', 'unsubscribe', 'stop all', 'cancel', 'end', 'quit', 'band karo', 'band kro', 'bnd karo', 'band', 'بند کرو', 'بند کریں', 'بند']);
const START_WORDS = new Set(['start', 'unstop', 'shuru karo', 'شروع کرو']);
const norm = (t: string) => t.trim().toLowerCase().replace(/[.!?،۔\s]+$/u, '').replace(/\s+/g, ' ');
export const isWaStop = (t: string) => STOP_WORDS.has(norm(t));
export const isWaStart = (t: string) => START_WORDS.has(norm(t));

/* ── Signatures ── */

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

/** Meta's `X-Hub-Signature-256: sha256=<hex>` over the raw body, keyed with the app secret. Constant-time compare. */
export async function waSigned(appSecret: string, rawBody: string, header: string): Promise<boolean> {
  if (!appSecret || !header.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const want = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
  const given = header.slice(7).toLowerCase();
  if (given.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

/* ── The webhook's payload ── */

export interface WaInbound {
  from: string; name: string; id: string; at: string; type: string; text: string; mediaId: string;
  /** Their answer to "may we call you on WhatsApp?" (an interactive call_permission_reply). */
  callPermission?: { accepted: boolean; permanent: boolean; expiresAt: string };
}
export interface WaStatus { id: string; status: string; recipient: string; error: string }

/** Pull messages and delivery statuses out of one webhook body, for the number id it names. */
export function readWebhook(body: unknown): { phoneNumberId: string; messages: WaInbound[]; statuses: WaStatus[] }[] {
  const out: { phoneNumberId: string; messages: WaInbound[]; statuses: WaStatus[] }[] = [];
  const entries = (body as { entry?: unknown[] })?.entry;
  for (const e of Array.isArray(entries) ? entries : []) {
    const changes = (e as { changes?: unknown[] })?.changes;
    for (const c of Array.isArray(changes) ? changes : []) {
      const v = (c as { value?: Record<string, unknown> })?.value;
      if (!v || typeof v !== 'object') continue;
      const phoneNumberId = String((v.metadata as { phone_number_id?: unknown } | undefined)?.phone_number_id ?? '');
      if (!phoneNumberId) continue;
      const names = new Map<string, string>();
      for (const ct of Array.isArray(v.contacts) ? v.contacts as Record<string, unknown>[] : []) {
        names.set(String(ct.wa_id ?? ''), String((ct.profile as { name?: unknown } | undefined)?.name ?? '').slice(0, 120));
      }
      const messages: WaInbound[] = [];
      for (const m of Array.isArray(v.messages) ? v.messages as Record<string, unknown>[] : []) {
        const type = String(m.type ?? '');
        const from = waDigits(String(m.from ?? ''));
        const id = String(m.id ?? '').slice(0, 200);
        if (!from || !id) continue;
        const part = (m[type] ?? {}) as Record<string, unknown>;
        const text = type === 'text' ? String(part.body ?? '')
          : type === 'button' ? String(part.text ?? '')
          : type === 'interactive' ? String(((part.button_reply ?? part.list_reply) as { title?: unknown } | undefined)?.title ?? '')
          : String(part.caption ?? '');
        const ts = Number(m.timestamp);
        const cpr = type === 'interactive' && part.type === 'call_permission_reply' ? (part.call_permission_reply ?? {}) as Record<string, unknown> : null;
        const exp = Number(cpr?.expiration_timestamp);
        messages.push({
          ...(cpr ? { callPermission: {
            accepted: cpr.response === 'accept', permanent: cpr.is_permanent === true,
            expiresAt: Number.isFinite(exp) && exp > 0 ? new Date(exp * 1000).toISOString() : '',
          } } : {}),
          from, name: names.get(from) ?? '', id, type,
          at: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : nowIso(),
          text: text.slice(0, 4000), mediaId: String(part.id ?? '').slice(0, 200),
        });
      }
      const statuses: WaStatus[] = [];
      for (const s of Array.isArray(v.statuses) ? v.statuses as Record<string, unknown>[] : []) {
        const err = Array.isArray(s.errors) ? (s.errors[0] as { title?: unknown; message?: unknown } | undefined) : undefined;
        statuses.push({ id: String(s.id ?? '').slice(0, 200), status: String(s.status ?? '').slice(0, 20), recipient: waDigits(String(s.recipient_id ?? '')), error: String(err?.message ?? err?.title ?? '').slice(0, 300) });
      }
      out.push({ phoneNumberId, messages, statuses });
    }
  }
  return out;
}

/** What an inbound message reads as in the inbox when it is not text. */
export function describeInbound(m: WaInbound): string {
  if (m.callPermission) return m.callPermission.accepted ? `[Agreed to WhatsApp calls${m.callPermission.permanent ? '' : ' for 7 days'}]` : '[Declined WhatsApp calls]';
  if (m.text && (m.type === 'text' || m.type === 'button' || m.type === 'interactive')) return m.text;
  const what: Record<string, string> = { image: 'a photo', document: 'a document', audio: 'a voice note', video: 'a video', location: 'a location', sticker: 'a sticker', contacts: 'a contact card' };
  const kind = what[m.type] ?? `a ${m.type || 'message'}`;
  return `[Sent ${kind}${m.text ? `: ${m.text}` : ''} — open WhatsApp Manager to see it; saving media here comes later]`;
}

/* ── Calling Meta ── */

export interface GraphAnswer { ok: boolean; status: number; data: Record<string, unknown>; error: string }

export async function graph(token: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<GraphAnswer> {
  try {
    const r = await fetch(`${GRAPH}/${path}`, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    });
    const data = await r.json().catch(() => ({})) as Record<string, unknown>;
    const err = (data.error ?? {}) as { message?: unknown; error_user_msg?: unknown };
    return { ok: r.ok && !data.error, status: r.status, data, error: r.ok ? '' : String(err.error_user_msg ?? err.message ?? `Meta answered HTTP ${r.status}`).slice(0, 300) };
  } catch (e) {
    return { ok: false, status: 0, data: {}, error: e instanceof Error ? `Could not reach Meta: ${e.message}` : 'Could not reach Meta.' };
  }
}

/** Free text: only inside the 24 hours after the customer last wrote. */
export const sendText = (c: WaConfig, to: string, body: string) =>
  graph(c.accessToken, `${encodeURIComponent(c.phoneNumberId)}/messages`, { method: 'POST', body: { messaging_product: 'whatsapp', recipient_type: 'individual', to: waDigits(to), type: 'text', text: { preview_url: false, body } } });

/** A picture by its public link (Meta fetches it), with a caption. Same 24-hour rule as text. */
export const sendImage = (c: WaConfig, to: string, link: string, caption: string) =>
  graph(c.accessToken, `${encodeURIComponent(c.phoneNumberId)}/messages`, { method: 'POST', body: { messaging_product: 'whatsapp', recipient_type: 'individual', to: waDigits(to), type: 'image', image: { link, caption: caption.slice(0, 1024) } } });

/** An approved template, with its body's {{1}}, {{2}}… filled in order. */
export const sendTemplate = (c: WaConfig, to: string, name: string, language: string, params: string[]) =>
  graph(c.accessToken, `${encodeURIComponent(c.phoneNumberId)}/messages`, {
    method: 'POST',
    body: {
      messaging_product: 'whatsapp', to: waDigits(to), type: 'template',
      template: { name, language: { code: language }, ...(params.length ? { components: [{ type: 'body', parameters: params.map(text => ({ type: 'text', text })) }] } : {}) },
    },
  });

/**
 * "May we call you on WhatsApp?" — the free-form request, only inside the
 * 24-hour window (outside it, a template with a call-permission button).
 * Meta allows one a day and two a week per person (WhatsApp Calling docs).
 */
export const sendCallPermission = (c: WaConfig, to: string, body: string) =>
  graph(c.accessToken, `${encodeURIComponent(c.phoneNumberId)}/messages`, {
    method: 'POST',
    body: { messaging_product: 'whatsapp', recipient_type: 'individual', to: waDigits(to), type: 'interactive', interactive: { type: 'call_permission_request', action: { name: 'call_permission_request' }, body: { text: body.slice(0, 1024) } } },
  });

export const WINDOW_MS = 24 * 3600 * 1000;
