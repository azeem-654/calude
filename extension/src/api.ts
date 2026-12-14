/**
 * Talking to Protected Central: /api/extension.php (docs/claude/extension.md).
 *
 * Shared by the service worker (pairing from the app's page) and the side
 * panel (everything else). The device token lives only in
 * chrome.storage.local and only ever travels in this file's Authorization
 * header — never to a web page, never in a URL. Requests carry no cookies
 * (`credentials: 'omit'`): the device token is not the session, and a
 * signed-in app tab in the same browser must not lend the extension its
 * cookie by accident.
 */

/** Where pairing may come from and where the extension may talk to. Kept equal to manifest.json's externally_connectable. */
export const APP_HOSTS: { origin: string; name: string }[] = [
  { origin: 'https://app.protectedcentral.com', name: 'Protected Central' },
  { origin: 'https://testing.protectedcentral.com', name: 'Testing site' },
];

/** http://localhost:port or 127.0.0.1 — a developer's own Worker (`wrangler dev`). */
export const isLocalOrigin = (o: string): boolean => /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(o);

/** The origin of an address when it is one the extension may pair with, else ''. */
export function allowedOrigin(raw: string): string {
  let o = '';
  try { o = new URL(raw).origin; } catch { return ''; }
  if (APP_HOSTS.some(h => h.origin === o) || isLocalOrigin(o)) return o;
  return '';
}

export interface Auth {
  apiBase: string;
  token: string;
  deviceId: string;
  user: { name: string; email: string };
  /** `label`: the workspace's name as the app shows it, said by the app's page (background.ts nameWorkspace). */
  workspace: { id: string; name: string; label?: string };
}

export async function loadAuth(): Promise<Auth | null> {
  const { auth } = await chrome.storage.local.get('auth');
  const a = auth as Auth | undefined;
  return a && a.token && allowedOrigin(a.apiBase) ? a : null;
}

export const saveAuth = (a: Auth) => chrome.storage.local.set({ auth: a });
export const clearAuth = () => chrome.storage.local.remove('auth');

export class ApiError extends Error {
  code: string;
  /** The box a refusal is about (`fail(msg, 200, { field })`), e.g. 'code' on pair_finish. */
  field: string;
  constructor(message: string, code: string, field = '') { super(message); this.code = code; this.field = field; }
}

/** A plain-words message for a failure that never reached the server's own words. */
function networkWords(e: unknown): string {
  if (e instanceof DOMException && e.name === 'AbortError') return 'Stopped.';
  return 'I could not reach Protected Central — check the internet connection and try again.';
}

export async function post<T = Record<string, unknown>>(apiBase: string, token: string | null, action: string, body: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${apiBase}/api/extension.php`, {
      method: 'POST',
      credentials: 'omit',
      /* X-PC-Extension: with the Bearer token it is what lets the extension's calls past the testing site's password lock. */
      headers: { 'Content-Type': 'application/json', 'X-PC-Extension': '1', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ action, ...body }),
      signal,
    });
  } catch (e) {
    throw new ApiError(networkWords(e), e instanceof DOMException && e.name === 'AbortError' ? 'aborted' : 'network');
  }
  let data: Record<string, unknown> = {};
  try { data = await res.json(); } catch { /* an HTML error page — handled below */ }
  if (res.status === 401 || data.code === 'unauthorised') {
    throw new ApiError(String(data.error || 'This browser is no longer connected to Protected Central.'), 'unauthorised');
  }
  if (!res.ok || data.success === false) {
    const msg = String(data.error || data.message || (res.status === 404 ? 'Protected Central does not offer Protron for Chrome on this address yet.' : `Protected Central answered with an error (${res.status}).`));
    throw new ApiError(msg, String(data.code || (res.ok ? 'refused' : `http_${res.status}`)), typeof data.field === 'string' ? data.field : '');
  }
  return data as T;
}

/** A short name for this browser, shown in Settings → Protron for Chrome. */
export function deviceName(): string {
  const p = ((navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || '').toLowerCase();
  const os = /mac/.test(p) ? 'Mac' : /win/.test(p) ? 'Windows' : /cros|chrome ?os/.test(p) ? 'ChromeOS' : /linux/.test(p) ? 'Linux' : /android/.test(p) ? 'Android' : 'this computer';
  return `Chrome on ${os}`;
}

/** Normalises a typed code to the app's form, K7QX-29MD. */
export function normaliseCode(raw: string): string {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

interface PairResult { token: string; deviceId: string; user: Auth['user']; workspace: Auth['workspace'] }

/** Trades the app's 8-character code for this browser's own token, and keeps it. */
export async function pairFinish(apiBase: string, code: string): Promise<Auth> {
  const origin = allowedOrigin(apiBase);
  if (!origin) throw new ApiError('That is not a Protected Central address.', 'bad_host');
  const c = normaliseCode(code);
  if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(c)) throw new ApiError('The code is 8 letters and numbers, like K7QX-29MD.', 'bad_code');
  const r = await post<PairResult>(origin, null, 'pair_finish', { code: c, name: deviceName() });
  if (!r.token || typeof r.token !== 'string') throw new ApiError('Protected Central did not hand over a connection. Ask for a new code and try again.', 'bad_reply');
  const auth: Auth = {
    apiBase: origin, token: r.token, deviceId: String(r.deviceId ?? ''),
    user: { name: String(r.user?.name ?? ''), email: String(r.user?.email ?? '') },
    workspace: { id: String(r.workspace?.id ?? ''), name: String(r.workspace?.name ?? '') },
  };
  await saveAuth(auth);
  return auth;
}
