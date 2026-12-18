/**
 * The session in an HttpOnly cookie, where page scripts cannot read it.
 *
 * ── Why ──
 *
 * The session token lived in localStorage and was sent in every request body,
 * so any script that ever ran on the page — an injected one, a compromised
 * extension — could read it and sign in as the user from anywhere. The CSP and
 * DOMPurify make injection much harder; this makes it pointless for sessions.
 *
 * ── How, without touching sixty call sites ──
 *
 * The browser app now keeps the literal placeholder `"cookie"` where the token
 * used to be. Here, before any route runs, a JSON request carrying
 * `"token":"cookie"` has the placeholder swapped for the cookie's value, as
 * raw text, so the body is otherwise byte-for-byte what was sent. Routes keep
 * reading `d.token` exactly as before; scripts and tests that send a real
 * token keep working unchanged.
 *
 * ── CSRF ──
 *
 * A cookie is sent by the browser on its own, which a token in a body never
 * was. Two things stop another site using it: the cookie is `SameSite=Lax`,
 * so a cross-site POST does not carry it; and the swap only happens when the
 * request's Origin, if it has one, is this site. Webhooks are never touched.
 */

export const COOKIE = 'pc_session';
/* The cookie outlives any session it can carry — 400 days is the most a
   browser will keep one. When a session ends is the server's decision (30
   days after last use, lib/db.ts); a cookie that expired first would sign an
   active person out on a date fixed at sign-in, which is what the sliding
   session exists to stop. */
const MAX_AGE = 400 * 86_400;
const PLACEHOLDER = '"token":"cookie"';

/**
 * Every `pc_session` the browser sent, in its order.
 *
 * A browser can hold more than one cookie of this name — the same name under
 * another path or a parent domain is a separate cookie, and it sends the one
 * with the longer path, then the older one, first. Reading only the first
 * (as this did until 2026-12-18) meant one stale or empty copy hid the fresh
 * session every sign-in set beside it: the page signed in, asked "who am I?",
 * was told nobody, and signed out — again after every sign-in, and a restart
 * changes nothing because the cookie lasts 400 days.
 */
export function cookieTokens(req: Request): { sent: number; tokens: string[] } {
  const raw = req.headers.get('Cookie') ?? '';
  let sent = 0;
  const tokens: string[] = [];
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k !== COOKIE) continue;
    sent++;
    let val = '';
    try { val = decodeURIComponent(v.join('=')); } catch { val = ''; }
    if (/^[a-f0-9]{48}$/.test(val) && !tokens.includes(val)) tokens.push(val);
  }
  return { sent, tokens };
}

/** The first well-formed session cookie (an empty or garbled copy no longer stops the search). */
export function cookieToken(req: Request): string {
  return cookieTokens(req).tokens[0] ?? '';
}

/** Is this request from this site's own pages (or from no page at all)? */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('Origin');
  if (!origin || origin === 'null') return !origin;
  try { return new URL(origin).host === new URL(req.url).host; } catch { return false; }
}

/**
 * The request with `"token":"cookie"` replaced by the cookie's token. With
 * several session cookies, `live` (index.ts: a database lookup) picks the one
 * that is still a session, so a stale copy cannot hide the real one.
 */
export async function withCookieToken(req: Request, live?: (tokens: string[]) => Promise<string | null>): Promise<Request> {
  if (req.method !== 'POST') return req;
  if (!/application\/json/i.test(req.headers.get('Content-Type') ?? '')) return req;
  const { tokens } = cookieTokens(req);
  let token = tokens[0] ?? '';
  if (tokens.length > 1 && live) token = (await live(tokens).catch(() => null)) ?? token;
  if (!token) return req;
  const text = await req.clone().text();
  if (!text.includes(PLACEHOLDER)) return req;
  if (!sameOrigin(req)) return new Request(req, { body: text });
  const body = text.split(PLACEHOLDER).join(`"token":${JSON.stringify(token)}`);
  return new Request(req, { body });
}

export function setCookieHeader(token: string, secure: boolean): string {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

export function clearCookieHeader(secure: boolean): string {
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/**
 * After an auth.php answer: a response that issued a session sets the cookie;
 * a logout clears it. The JSON still carries the token for API clients and
 * tests that sent a real token; the browser app does not store it
 * (src/services/auth.ts).
 *
 * `scrub` (W-2): a request that came in on the cookie (`"token":"cookie"`),
 * and every adopt_cookie, gets the cookie and a JSON body whose token is the
 * placeholder again. Echoing the real token there handed page script the very
 * secret the HttpOnly cookie exists to keep from it.
 */
export async function withSessionCookie(req: Request, res: Response, action: string, scrub = false): Promise<Response> {
  const secure = new URL(req.url).protocol === 'https:';
  const stale = staleCopies(req, secure);
  /* Any auth.php answer to a request carrying two session cookies expires
     the stale kinds — the "who am I?" every page load asks included, since a
     stale copy is only *beside* the real one after the sign-in that set it. */
  const plain = () => {
    if (!stale.length) return res;
    const out = new Response(res.body, res);
    for (const c of stale) out.headers.append('Set-Cookie', c);
    return out;
  };
  if (action === 'logout') {
    const out = new Response(res.body, res);
    out.headers.append('Set-Cookie', clearCookieHeader(secure));
    return out;
  }
  if (!(res.headers.get('Content-Type') ?? '').includes('application/json')) return plain();
  let data: { success?: boolean; token?: string } = {};
  try { data = await res.clone().json(); } catch { return plain(); }
  if (!data.success || typeof data.token !== 'string' || !data.token || data.token === 'cookie') return plain();
  if (!scrub) {
    const out = new Response(res.body, res);
    for (const c of stale) out.headers.append('Set-Cookie', c);
    out.headers.append('Set-Cookie', setCookieHeader(data.token, secure));
    return out;
  }
  const headers = new Headers(res.headers);
  headers.delete('Content-Length');
  for (const c of stale) headers.append('Set-Cookie', c);
  headers.append('Set-Cookie', setCookieHeader(data.token, secure));
  return new Response(JSON.stringify({ ...data, token: 'cookie' }), { status: res.status, statusText: res.statusText, headers });
}

/**
 * When an auth.php request arrives carrying more than one session cookie, expire the
 * copies this site could have left beside its own: the same name on the API
 * paths (a cookie set without a Path defaults to the request's directory) and
 * on the parent domain. Only ever expiring — the fresh cookie is set after
 * these, on `Path=/` of this host alone.
 */
function staleCopies(req: Request, secure: boolean): string[] {
  if (cookieTokens(req).sent < 2) return [];
  const host = new URL(req.url).hostname;
  const tail = `; Max-Age=0; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  const out = [`${COOKIE}=; Path=/api${tail}`, `${COOKIE}=; Path=/api/${tail}`, `${COOKIE}=; Path=/api/auth.php${tail}`];
  const parts = host.split('.');
  if (parts.length > 2 && !/^\d+$/.test(parts[parts.length - 1])) out.push(`${COOKIE}=; Domain=${parts.slice(-2).join('.')}; Path=/${tail}`);
  return out;
}
