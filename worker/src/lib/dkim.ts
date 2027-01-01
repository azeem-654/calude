/**
 * Signing our own emails (DKIM, RFC 6376), so that whichever server hands them
 * over, the one that receives them can check they are the domain's own. The
 * sending network (lib/sendNetwork.ts) makes a key for each of its domains,
 * puts the public half in its DNS, and signs here. Replacing the outgoing
 * server then changes nothing about who an email is from.
 */
const b64 = (b: ArrayBuffer) => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const enc = new TextEncoder();
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;

export const SELECTOR = 'pc1';
export const dkimRecord = (pub: string) => `v=DKIM1; k=rsa; p=${pub}`;

export async function dkimPair(): Promise<{ key: string; pub: string }> {
  const k = await crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['sign', 'verify']) as CryptoKeyPair;
  return { key: b64(await crypto.subtle.exportKey('pkcs8', k.privateKey) as ArrayBuffer), pub: b64(await crypto.subtle.exportKey('spki', k.publicKey) as ArrayBuffer) };
}

/** Relaxed, as the standard has it: what a server on the way may change without changing the email. */
export const relaxedHeader = (name: string, value: string) => `${name.toLowerCase().trim()}:${value.replace(/\r\n/g, '').replace(/[ \t]+/g, ' ').trim()}`;
export const relaxedBody = (body: string) => {
  const t = body.split('\r\n').map(l => l.replace(/[ \t]+/g, ' ').replace(/ $/, '')).join('\r\n').replace(/(\r\n)+$/, '');
  return t ? `${t}\r\n` : '';
};

/* Not Message-ID: some servers write their own over it, and a signature that covered it would then be broken on every email. */
const SIGNED = ['from', 'to', 'subject', 'date', 'reply-to', 'in-reply-to', 'references', 'mime-version', 'content-type', 'list-unsubscribe', 'list-unsubscribe-post'];

/** The message with its signature on top. `mime` has CRLF line ends and a blank line after the headers. */
export async function dkimSign(mime: string, domain: string, key: string, selector = SELECTOR, now = Date.now()): Promise<string> {
  const cut = mime.indexOf('\r\n\r\n');
  const head = mime.slice(0, cut), body = mime.slice(cut + 4);
  const fields = head.split(/\r\n(?![ \t])/).map(l => { const i = l.indexOf(':'); return [l.slice(0, i), l.slice(i + 1)] as const; });
  const used = SIGNED.flatMap(n => { const f = fields.find(([k]) => k.toLowerCase() === n); return f ? [f] : []; });
  const bh = b64(await crypto.subtle.digest('SHA-256', enc.encode(relaxedBody(body))));
  const start = `v=1; a=rsa-sha256; c=relaxed/relaxed; d=${domain}; s=${selector}; t=${Math.floor(now / 1000)}; h=${used.map(([k]) => k.toLowerCase()).join(':')}; bh=${bh}; b=`;
  const data = [...used.map(([k, v]) => relaxedHeader(k, v)), relaxedHeader('dkim-signature', start)].join('\r\n');
  const priv = await crypto.subtle.importKey('pkcs8', bytes(key), RSA, false, ['sign']);
  const sig = b64(await crypto.subtle.sign(RSA.name, priv, enc.encode(data)));
  return `DKIM-Signature: ${start}${sig.replace(/(.{70})/g, '$1\r\n\t')}\r\n${mime}`;
}
