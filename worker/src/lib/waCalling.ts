/**
 * WhatsApp calls — the pure half (routes/whatsappCalls.ts is the rest;
 * `npm run test:whatsapp` covers both).
 *
 * The path: Meta → SIP over TLS (SRTP keyed by SDES, G.711 offered) → a SIP
 * domain on the workspace's Twilio → our voice webhook → the same media
 * stream and Gemini Live bridge as a phone call (routes/voiceCalls.ts).
 * Why SIP and not Meta's WebRTC: a Worker cannot terminate WebRTC media, and
 * Twilio already turns a SIP call into the stream the bridge speaks.
 */

/** Meta's SIP address for a person (business-initiated calls). */
export const metaSipUri = (e164: string) => `sip:+${e164.replace(/\D/g, '')}@wa.meta.vc;transport=tls`;

/**
 * The phone number in a SIP URI's user part — "sip:+923001234567@wa.meta.vc"
 * → "+923001234567". '' when there is none (Meta may send a WhatsApp user id
 * instead of a number for some users; that caller is then "withheld").
 */
export function sipUserNumber(uri: string): string {
  const m = /^sips?:(\+?\d{8,15})@/i.exec(String(uri ?? '').trim());
  return m ? `+${m[1].replace(/^\+/, '')}` : '';
}

/** A Twilio SIP domain name nobody else has: Twilio's names are global. */
export const sipDomainName = (rand: string) => `pcwa-${rand.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16)}.sip.twilio.com`;

/**
 * What Meta's /settings is sent to route calls to our SIP domain. Field
 * names from Meta's WhatsApp Calling docs (call settings, SIP); SDES because
 * Twilio's secure SIP keys SRTP that way, and G.711 because the bridge
 * speaks μ-law — Meta transcodes from Opus.
 */
export function metaCallingSettings(hostname: string, on: boolean): Record<string, unknown> {
  return on
    ? {
      calling: {
        status: 'ENABLED', call_icon_visibility: 'DEFAULT', callback_permission_status: 'ENABLED',
        sip: { status: 'ENABLED', servers: [{ hostname, port: '5061' }], srtp_key_exchange_protocol: 'SDES' },
        audio: { additional_codecs: ['PCMU', 'PCMA'] },
      },
    }
    : { calling: { status: 'DISABLED', sip: { status: 'DISABLED', servers: [] } } };
}

/** Meta's generated SIP password, wherever in the settings answer it sits. '' when absent. */
export function findSipPassword(v: unknown, depth = 0): string {
  if (!v || typeof v !== 'object' || depth > 6) return '';
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (k === 'sip_user_password' && typeof x === 'string' && x) return x;
    const inner = findSipPassword(x, depth + 1);
    if (inner) return inner;
  }
  return '';
}

export interface Permission { status: string; permanent: number; expires_at: string; asked_at: string }

/** May the business ring this person on WhatsApp now? */
export function permissionNow(p: Permission | null, now = Date.now()): { ok: boolean; why: string } {
  if (!p || p.status === 'asked') return { ok: false, why: p ? 'They have not answered the call request yet.' : 'Ask their permission first — WhatsApp does not allow a business to call without it.' };
  if (p.status === 'declined') return { ok: false, why: 'They declined WhatsApp calls. Ask again only if they ask you to call.' };
  if (!p.permanent && (!p.expires_at || Date.parse(p.expires_at) <= now)) return { ok: false, why: 'Their seven-day permission has run out. Ask again.' };
  return { ok: true, why: '' };
}

/** Meta's limit: one request a day and two a week to the same person (reset by a connected call). */
export function mayAskAgain(p: Permission | null, askedTimes: string[], now = Date.now()): { ok: boolean; why: string } {
  const day = askedTimes.filter(t => now - Date.parse(t) < 86_400_000).length;
  const week = askedTimes.filter(t => now - Date.parse(t) < 7 * 86_400_000).length;
  if (p && permissionNow(p, now).ok) return { ok: false, why: 'They have already agreed — you can call.' };
  if (day >= 1) return { ok: false, why: 'WhatsApp allows one call request a day to the same person. Try tomorrow.' };
  if (week >= 2) return { ok: false, why: 'WhatsApp allows two call requests a week to the same person.' };
  return { ok: true, why: '' };
}
