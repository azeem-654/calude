/**
 * The testing site's lock: a username and password in front of every page,
 * file and API call on the staging Worker, and nothing a search engine may index.
 *
 * ── Why a lock and not only "noindex" ──
 *
 * testing.protectedcentral.com carries unreleased screens, a TESTING banner and
 * the marketing site's copy at its root. A `noindex` keeps it out of search
 * results only for crawlers that honour it, and only after they have been told;
 * anybody with the address still saw everything. A lock answers both: a crawler
 * gets a 401 (never indexed) and a person needs the password.
 *
 * ── A page of its own, and a cookie after it ──
 *
 * The lock runs before the bundle is served (staging sets
 * `run_worker_first: true` in wrangler.jsonc; the live Worker does not, so
 * static files there never reach this code), so it cannot be broken by a
 * bundle that fails to load. It used to be HTTP Basic: the browser's own
 * pop-up. Since 2026-12-14 (owner: the cloud-browser test session's browser
 * cannot answer that pop-up, so the docked Protron could not be tested) a
 * page navigation gets a small sign-in page of the lock's own, served from
 * here — plain HTML, no bundle, no script — that posts to `/__gate`. Nothing
 * answers with `WWW-Authenticate` any more, so no browser shows the pop-up; a
 * script may still send Basic credentials up front (`curl -u`), checked the
 * same way. After the first correct answer a cookie stands in for it, so a
 * phone does not ask again after every browser restart and a WebSocket or
 * beacon still gets through. The form takes 10 tries per address in 15
 * minutes, and only from the testing site's own page.
 *
 * ── Where the password lives ──
 *
 * Only a hash is committed (`STAGING_GATE_HASH` in the staging vars):
 * `sha256(key)` where `key = sha256("gate:" + user + ":" + password)`. The key
 * is also the cookie, so a browser that answered once holds something only the
 * password produces, and the committed hash — one step further on — cannot be
 * replayed as a cookie. The password is random and long enough that the hash
 * gives nothing away. The owner changes it by adding the Worker secret
 * `STAGING_GATE` = `user:password` on `crmpro-staging`, which wins over the
 * hash; changing either signs every browser out of the lock, because the
 * cookie is derived from it.
 *
 * ── What is let through ──
 *
 * `robots.txt` (so crawlers read "Disallow: /" rather than a 401 they may
 * retry), and signed webhooks: Stripe, Creem and Twilio cannot type a password,
 * and their requests are proved by signature already (index.ts leaves the same
 * paths without the cookie swap). Likewise `/api/video-file.php`: the
 * FFmpeg engine and Whisper fetch recordings and upload results through its
 * links, which are HMAC-signed and short-lived and checked by the route
 * before anything else (routes/videoFile.ts) — behind the lock every video
 * on the testing site stopped at "ffprobe exited 1: 401 Unauthorized".
 * And `/api/problem-fix.php` (2026-11-25): the Claude Code cloud session that
 * fixes a reported problem fetches the report and reports back there, and
 * cannot type a password. Every action on it still needs a session, the
 * email button's HMAC or that one report's key (routes/problemFix.ts).
 */
import type { Env } from './db';
import { rateLimit } from './rateLimit';

const COOKIE = 'pc_gate';

const enc = new TextEncoder();
async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
/** Equal-length hex strings compared without an early exit. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

const keyFor = (pair: string) => sha256Hex(`gate:${pair}`);

/** The hash the lock checks against, or null when this Worker has no lock (live). */
async function expected(env: Env): Promise<string | null> {
  if (env.STAGING_GATE && env.STAGING_GATE.includes(':')) return sha256Hex(await keyFor(env.STAGING_GATE));
  return env.STAGING_GATE_HASH && /^[0-9a-f]{64}$/.test(env.STAGING_GATE_HASH) ? env.STAGING_GATE_HASH : null;
}

export function gateActive(env: Env): boolean {
  return !!(env.STAGING_GATE || env.STAGING_GATE_HASH);
}

const NOINDEX = 'noindex, nofollow, noarchive';

/**
 * Null to carry on (and `setCookie` to add to the answer), or the response
 * that ends the request here.
 */
export async function stagingGate(req: Request, env: Env, url: URL): Promise<{ stop: Response } | { setCookie: string | null } | null> {
  if (!gateActive(env)) return null;
  if (url.pathname === '/robots.txt') {
    return { stop: new Response('User-agent: *\nDisallow: /\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': NOINDEX } }) };
  }
  if (url.pathname.startsWith('/api/') && /webhook|sms-inbound/.test(url.pathname)) return { setCookie: null };
  if (url.pathname === '/api/video-file.php' || url.pathname === '/api/problem-fix.php') return { setCookie: null };
  /* A web phone and the quotation it shows: the customer on the other phone has
     no password to give. Both answer only to a 128-bit link of their own, are
     rate-limited, and show that one customer's calls or quotation
     (routes/webPhone.ts, routes/callJourney.ts handleServiceQuote). */
  if (url.pathname === '/api/web-phone.php' || url.pathname === '/api/service-quote.php') return { setCookie: null };
  /* Talk live's socket (routes/live.ts): it opens only on a one-time ticket, and
     the ticket was given to a signed-in page already past this lock. A refusal
     here would reach the page as a close with no words. */
  if (url.pathname === '/api/live.php' && (req.headers.get('Upgrade') ?? '').toLowerCase() === 'websocket' && /^[0-9a-f]{32}$/.test(url.searchParams.get('ticket') ?? '')) return { setCookie: null };
  /* Protron for Chrome (routes/extension.ts): the extension cannot carry the
     lock's cookie, and every call there needs a device token (or, for
     pair_finish — sent with X-PC-Extension: 1 — a one-time code a tester
     already past the lock made, rate-limited per address) — and the app's own
     actions still need a session, which the lock already let through. */
  if (url.pathname === '/api/extension.php' && (/^Bearer\s+pcx_/i.test(req.headers.get('Authorization') ?? '') || req.headers.get('X-PC-Extension') === '1')) return { setCookie: null };

  const want = await expected(env);
  /* A lock with an unreadable setting stays shut: open by mistake is the failure that matters. */
  if (!want) return { stop: refuse('The testing site is locked and its password is not set up correctly.') };

  const cookie = (req.headers.get('Cookie') ?? '').split(/;\s*/).find(c => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? '';
  if (/^[0-9a-f]{64}$/.test(cookie) && same(await sha256Hex(cookie), want)) return { setCookie: null };

  const auth = req.headers.get('Authorization') ?? '';
  if (/^Basic\s+/i.test(auth)) {
    let pair = '';
    try { pair = new TextDecoder().decode(Uint8Array.from(atob(auth.replace(/^Basic\s+/i, '').trim()), c => c.charCodeAt(0))); } catch { pair = ''; }
    const key = pair ? await keyFor(pair) : '';
    if (key && same(await sha256Hex(key), want)) return { setCookie: gateCookie(key) };
  }

  /* The lock's own sign-in page posts here. */
  if (url.pathname === GATE_PATH && req.method === 'POST') return { stop: await answerForm(req, env, want) };
  return { stop: wantsPage(req, url) ? signInPage(nextOf(`${url.pathname}${url.search}`), '') : refuse('This is a private testing site. Open it in a browser and sign in to its lock first.') };
}

const GATE_PATH = '/__gate';
const gateCookie = (key: string) => `${COOKIE}=${key}; Path=/; Max-Age=${30 * 86400}; HttpOnly; Secure; SameSite=Lax`;

/** A person opening a page (not a script, a file or an API call): they get the sign-in page. */
function wantsPage(req: Request, url: URL): boolean {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (url.pathname.startsWith('/api/') || /\.[a-z0-9]{1,8}$/i.test(url.pathname)) return false;
  const mode = req.headers.get('Sec-Fetch-Mode');
  return mode ? mode === 'navigate' : /text\/html/.test(req.headers.get('Accept') ?? '');
}

/** Where to go after signing in: a path on this site only — never "//elsewhere" or a full address. Pure — tested. */
export function nextOf(raw: string): string {
  const n = String(raw ?? '').slice(0, 500);
  return /^\/(?![\/\\])[^\s]*$/.test(n) && !n.startsWith(GATE_PATH) ? n : '/';
}

async function answerForm(req: Request, env: Env, want: string): Promise<Response> {
  /* From this site's own page only: a form on another site cannot try passwords through a visitor's browser. */
  const origin = req.headers.get('Origin');
  const site = req.headers.get('Sec-Fetch-Site');
  let fromHere = site ? site === 'same-origin' : true;
  if (origin) { try { fromHere = fromHere && new URL(origin).host === new URL(req.url).host; } catch { fromHere = false; } }
  if (!fromHere) return refuse('This sign-in must come from the testing site itself.');

  let form: FormData | null = null;
  try { form = await req.formData(); } catch { form = null; }
  const user = String(form?.get('user') ?? '').trim().slice(0, 200);
  const password = String(form?.get('password') ?? '').slice(0, 500);
  const next = nextOf(String(form?.get('next') ?? '/'));

  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
  const lim = await rateLimit(env, { what: 'staging-gate', who: ip, max: 10, windowSeconds: 900 });
  if (!lim.allowed) return signInPage(next, `Too many tries. Wait ${Math.max(1, Math.ceil(lim.retryAfter / 60))} minutes and try again.`, 429);

  const key = user && password ? await keyFor(`${user}:${password}`) : '';
  if (!key || !same(await sha256Hex(key), want)) return signInPage(next, 'That username and password are not right.');
  return new Response(null, {
    status: 303,
    headers: { Location: next, 'Set-Cookie': gateCookie(key), 'Cache-Control': 'no-store', 'X-Robots-Tag': NOINDEX },
  });
}

const esc = (t: string) => t.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** The lock's sign-in page: no script, no outside files, nothing from the app. Still a 401, so nothing indexes it. */
function signInPage(next: string, error: string, status = 401): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Private testing site</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f5f7;font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#17191c;padding:16px;box-sizing:border-box}
main{width:100%;max-width:360px;background:#fff;border:1px solid #e6e9f0;border-radius:16px;padding:24px;box-sizing:border-box}
h1{font-size:19px;margin:0 0 6px}p{margin:0 0 16px;color:#64748b;font-size:13.5px}label{display:block;font-size:13px;font-weight:600;margin:12px 0 4px}
input{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d6dae3;border-radius:10px;font:inherit}
button{margin-top:18px;width:100%;padding:11px;border:0;border-radius:10px;background:#17191c;color:#fff;font:inherit;font-weight:700;cursor:pointer}
.err{color:#b42318;margin:0 0 4px;font-size:13.5px}</style></head>
<body><main><h1>Private testing site</h1><p>This is Protected Central's testing site. Enter the testing username and password to go on.</p>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}<form method="post" action="${GATE_PATH}"><input type="hidden" name="next" value="${esc(next)}">
<label for="user">Username</label><input id="user" name="user" autocomplete="username" required autofocus>
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required>
<button type="submit">Open the testing site</button></form></main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': NOINDEX, 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    },
  });
}

/* No WWW-Authenticate: it is what makes a browser show its pop-up, which the sign-in page replaces. */
function refuse(text: string): Response {
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Private</title><p style="font:16px system-ui;margin:3em auto;max-width:32em">${text}</p>`, {
    status: 401,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': NOINDEX,
    },
  });
}

/** The answer, marked as not for any index, with the lock's cookie when one was just earned. */
export function markGated(res: Response, setCookie: string | null): Response {
  /* A WebSocket upgrade cannot be re-wrapped, and has nothing to index. */
  if (res.status === 101 || (res as Response & { webSocket?: unknown }).webSocket) return res;
  const out = new Response(res.body, res);
  out.headers.set('X-Robots-Tag', NOINDEX);
  if (setCookie) out.headers.append('Set-Cookie', setCookie);
  return out;
}
