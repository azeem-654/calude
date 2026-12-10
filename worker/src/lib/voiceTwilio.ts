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

const API = 'https://api.twilio.com/2010-04-01';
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
