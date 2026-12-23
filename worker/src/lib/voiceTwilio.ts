/**
 * Twilio Voice, on the workspace's own Twilio account — the same Account SID
 * and auth token SMS already uses (lib/sms.ts `loadSmsConfig`, encrypted at
 * rest, never sent to a browser). One account, one bill, one place the
 * customer manages their numbers; a second credential for the same account
 * would only be a second thing to get wrong.
 *
 * Twilio carries the call and its audio; the AI on the other end is Gemini
 * Live on the install's AI keys, bridged by routes/voiceCalls.ts. So Twilio's
 * per-minute charges land on the customer's Twilio bill, and the AI's land on
 * the operator — which is why calls are metered (`voice_minutes`).
 */
import type { SmsCredentials } from './sms';
import { E164 } from './sms';

/* A test points this at a stand-in (index.ts adopts it from TWILIO_BASE); unset in production. */
let API = 'https://api.twilio.com/2010-04-01';
export const adoptTwilioBase = (base: string | undefined): void => { if (base) API = `${base.replace(/\/+$/, '')}/2010-04-01`; };
export const twilioApi = (): string => API;
const auth = (c: SmsCredentials) => 'Basic ' + btoa(`${c.accountSid}:${c.authToken}`);

export interface VoiceNumber {
  sid: string;
  number: string;
  friendly: string;
  voice: boolean;
  /** Where Twilio sends this number's calls now — shown so the owner can see whether it points here. */
  voiceUrl: string;
}

/** The account's own numbers. Buys nothing, changes nothing. */
export async function voiceNumbers(creds: SmsCredentials): Promise<{ ok: boolean; numbers: VoiceNumber[]; error: string }> {
  try {
    const r = await fetch(`${API}/Accounts/${creds.accountSid}/IncomingPhoneNumbers.json?PageSize=100`, { headers: { Authorization: auth(creds) } });
    if (r.status === 401) return { ok: false, numbers: [], error: 'Twilio rejected the saved Account SID and auth token. Check them in Settings → Email & SMS.' };
    if (!r.ok) return { ok: false, numbers: [], error: `Twilio would not list the numbers (HTTP ${r.status}).` };
    type Row = { sid?: string; phone_number?: string; friendly_name?: string; voice_url?: string; capabilities?: { voice?: boolean } };
    const data = await r.json<{ incoming_phone_numbers?: Row[] }>().catch(() => ({}) as { incoming_phone_numbers?: Row[] });
    return {
      ok: true, error: '',
      numbers: (data.incoming_phone_numbers ?? []).filter(n => n.sid && n.phone_number).map(n => ({
        sid: n.sid!, number: n.phone_number!, friendly: n.friendly_name ?? n.phone_number!,
        voice: n.capabilities?.voice !== false, voiceUrl: n.voice_url ?? '',
      })),
    };
  } catch (e) {
    return { ok: false, numbers: [], error: `Could not reach Twilio: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/**
 * Point one of the account's numbers at this install: its incoming calls to
 * the voice webhook, and its call-status reports to ours. This replaces what
 * the number did before — the screen asks first and says so.
 */
export async function pointNumber(creds: SmsCredentials, sid: string, voiceUrl: string, statusUrl: string): Promise<{ ok: boolean; error: string }> {
  if (!/^PN[0-9a-f]{32}$/i.test(sid)) return { ok: false, error: 'That is not one of this account’s numbers.' };
  if (!/^https:\/\//.test(voiceUrl)) return { ok: false, error: 'This install has no https address to give Twilio (APP_ORIGIN is not set).' };
  try {
    const r = await fetch(`${API}/Accounts/${creds.accountSid}/IncomingPhoneNumbers/${sid}.json`, {
      method: 'POST',
      headers: { Authorization: auth(creds), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ VoiceUrl: voiceUrl, VoiceMethod: 'POST', StatusCallback: statusUrl, StatusCallbackMethod: 'POST' }),
    });
    if (r.ok) return { ok: true, error: '' };
    const data = await r.json<{ message?: string }>().catch(() => ({}) as { message?: string });
    return { ok: false, error: `Twilio refused the change (HTTP ${r.status}): ${data.message ?? 'no reason given'}` };
  } catch (e) {
    return { ok: false, error: `Could not reach Twilio: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Place one call that runs `twiml` when answered. */
export async function placeCall(creds: SmsCredentials, o: { to: string; from: string; twiml: string; statusUrl: string }): Promise<{ ok: boolean; sid: string; error: string }> {
  if (!E164.test(o.to)) return { ok: false, sid: '', error: `"${o.to}" is not a phone number in international format, e.g. +15551234567.` };
  if (!E164.test(o.from)) return { ok: false, sid: '', error: 'This voice agent has no Twilio number to call from yet.' };
  const form = new URLSearchParams({ To: o.to, From: o.from, Twiml: o.twiml, Timeout: '30' });
  if (/^https:\/\//.test(o.statusUrl)) {
    form.set('StatusCallback', o.statusUrl);
    form.set('StatusCallbackMethod', 'POST');
    form.append('StatusCallbackEvent', 'completed');
  }
  try {
    const r = await fetch(`${API}/Accounts/${creds.accountSid}/Calls.json`, {
      method: 'POST',
      headers: { Authorization: auth(creds), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    });
    const data = await r.json<{ sid?: string; message?: string }>().catch(() => ({}) as { sid?: string; message?: string });
    if (r.ok && data.sid) return { ok: true, sid: data.sid, error: '' };
    return { ok: false, sid: '', error: `Twilio refused the call (HTTP ${r.status}): ${data.message ?? 'no reason given'}` };
  } catch (e) {
    return { ok: false, sid: '', error: `Could not reach Twilio: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Give a call in progress new TwiML — a transfer, or a hang-up. */
export async function redirectCall(creds: SmsCredentials, callSid: string, twiml: string): Promise<{ ok: boolean; error: string }> {
  if (!/^CA[0-9a-f]{32}$/i.test(callSid)) return { ok: false, error: 'No call to change.' };
  try {
    const r = await fetch(`${API}/Accounts/${creds.accountSid}/Calls/${callSid}.json`, {
      method: 'POST',
      headers: { Authorization: auth(creds), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ Twiml: twiml }),
    });
    return r.ok ? { ok: true, error: '' } : { ok: false, error: `Twilio refused (HTTP ${r.status}).` };
  } catch (e) {
    return { ok: false, error: `Could not reach Twilio: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Say something to everybody in a conference: Twilio fetches `url` for the TwiML and plays it. */
export async function announce(creds: SmsCredentials, conferenceSid: string, url: string): Promise<boolean> {
  if (!/^CF[0-9a-f]{32}$/i.test(conferenceSid)) return false;
  const r = await fetch(`${API}/Accounts/${creds.accountSid}/Conferences/${conferenceSid}.json`, {
    method: 'POST', headers: { Authorization: auth(creds), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ AnnounceUrl: url, AnnounceMethod: 'POST' }),
  }).catch(() => null);
  return !!r?.ok;
}

/* ── WhatsApp calls over SIP (routes/whatsappCalls.ts) ─────────────────────
 *
 * Meta delivers a WhatsApp call as a SIP INVITE over TLS to one server per
 * number. A SIP domain on the workspace's own Twilio is that server: Twilio
 * answers the INVITE, challenges it with digest auth (Meta answers with the
 * password it generated for the number), and asks our voice webhook what to
 * do — the same TwiML and media stream as a phone call. Nothing about the
 * audio bridge changes.
 */

export interface SipSetup { domainName: string; voiceUrl: string; statusUrl: string; username: string; password: string }
type TwilioRow = { sid?: string; domain_name?: string; message?: string; code?: number };

async function twilioPost(creds: SmsCredentials, path: string, form: Record<string, string>): Promise<{ ok: boolean; status: number; data: TwilioRow }> {
  const r = await fetch(`${API}/Accounts/${creds.accountSid}/${path}`, {
    method: 'POST', headers: { Authorization: auth(creds), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form),
  });
  return { ok: r.ok, status: r.status, data: await r.json<TwilioRow>().catch(() => ({}) as TwilioRow) };
}

/**
 * Make (or update) the SIP domain WhatsApp calls arrive on, with TLS and
 * SRTP required, and the one credential Meta authenticates with. Returns the
 * domain's sid and full name. Re-running replaces the credential list, so a
 * password Meta reset is picked up by pressing the button again.
 */
export async function ensureSipDomain(creds: SmsCredentials, o: SipSetup, existingSid = ''): Promise<{ ok: true; sid: string; domain: string } | { ok: false; error: string }> {
  try {
    const domainForm = {
      FriendlyName: 'WhatsApp calls (AI voice agent)', VoiceUrl: o.voiceUrl, VoiceMethod: 'POST',
      VoiceStatusCallbackUrl: o.statusUrl, VoiceStatusCallbackMethod: 'POST', Secure: 'true', SipRegistration: 'false',
    };
    let d = existingSid && /^SD[0-9a-f]{32}$/i.test(existingSid)
      ? await twilioPost(creds, `SIP/Domains/${existingSid}.json`, domainForm)
      : await twilioPost(creds, 'SIP/Domains.json', { ...domainForm, DomainName: o.domainName });
    if (!d.ok && existingSid) d = await twilioPost(creds, 'SIP/Domains.json', { ...domainForm, DomainName: o.domainName });
    if (d.status === 401) return { ok: false, error: 'Twilio rejected the saved Account SID and auth token. Check them in Settings → Email & SMS.' };
    if (!d.ok || !d.data.sid) return { ok: false, error: `Twilio would not make the SIP domain (HTTP ${d.status}): ${d.data.message ?? 'no reason given'}` };
    const sid = d.data.sid;
    const list = await twilioPost(creds, 'SIP/CredentialLists.json', { FriendlyName: `WhatsApp ${o.username} ${Date.now()}`.slice(0, 64) });
    if (!list.ok || !list.data.sid) return { ok: false, error: `Twilio would not make the credential list (HTTP ${list.status}): ${list.data.message ?? 'no reason given'}` };
    const cred = await twilioPost(creds, `SIP/CredentialLists/${list.data.sid}/Credentials.json`, { Username: o.username, Password: o.password });
    if (!cred.ok) return { ok: false, error: `Twilio would not store Meta's SIP login (HTTP ${cred.status}): ${cred.data.message ?? 'no reason given'}` };
    const map = await twilioPost(creds, `SIP/Domains/${sid}/Auth/Calls/CredentialListMappings.json`, { CredentialListSid: list.data.sid });
    /* 409: a list is already mapped (an earlier run) — the new one is added beside it, which is what we want. */
    if (!map.ok && map.status !== 409) return { ok: false, error: `Twilio would not require the login on the domain (HTTP ${map.status}): ${map.data.message ?? 'no reason given'}` };
    return { ok: true, sid, domain: d.data.domain_name ?? o.domainName };
  } catch (e) {
    return { ok: false, error: `Could not reach Twilio: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/**
 * A business-initiated WhatsApp call: Twilio dials Meta's SIP address for the
 * person, authenticating as the business number with Meta's password, and
 * runs `twiml` (the media stream) when they answer.
 */
export async function placeSipCall(creds: SmsCredentials, o: { toUri: string; from: string; username: string; password: string; twiml: string; statusUrl: string }): Promise<{ ok: boolean; sid: string; error: string }> {
  if (!/^sip:\+\d{8,15}@wa\.meta\.vc;transport=tls$/.test(o.toUri)) return { ok: false, sid: '', error: 'That is not a WhatsApp number in international format.' };
  const form = new URLSearchParams({ To: o.toUri, From: o.from, Twiml: o.twiml, Timeout: '45', SipAuthUsername: o.username, SipAuthPassword: o.password });
  if (/^https:\/\//.test(o.statusUrl)) {
    form.set('StatusCallback', o.statusUrl);
    form.set('StatusCallbackMethod', 'POST');
    form.append('StatusCallbackEvent', 'completed');
  }
  try {
    const r = await fetch(`${API}/Accounts/${creds.accountSid}/Calls.json`, { method: 'POST', headers: { Authorization: auth(creds), 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
    const data = await r.json<{ sid?: string; message?: string }>().catch(() => ({}) as { sid?: string; message?: string });
    if (r.ok && data.sid) return { ok: true, sid: data.sid, error: '' };
    return { ok: false, sid: '', error: `Twilio refused the call (HTTP ${r.status}): ${data.message ?? 'no reason given'}` };
  } catch (e) {
    return { ok: false, sid: '', error: `Could not reach Twilio: ${e instanceof Error ? e.message : String(e)}` };
  }
}
