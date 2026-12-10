/**
 * The app's side of Protron for Chrome (docs/claude/extension.md): pairing a
 * browser, the browsers paired, and what Protron did in them.
 *
 * The device token never passes through this page: the page gets a short
 * one-time code, and hands only the code to the extension, which trades it
 * for its token with the server itself.
 */
import { API_BASE } from './apiBase';
import { getSession } from './auth';
import { getActiveAccountId } from './tenancy';

/** The extension's id while it is loaded by hand (its manifest `key` pins it); the Web Store's id joins it when published. */
export const EXTENSION_IDS = ['ffdkknoffkdhbhamagmjhiojnflbodjo', ...String(import.meta.env.VITE_PROTRON_CHROME_ID ?? '').split(',').map(s => s.trim()).filter(Boolean)];

export interface Reply { success: boolean; error?: string; code?: string; [k: string]: unknown }

async function call(action: string, extra: Record<string, unknown> = {}): Promise<Reply> {
  const accountId = getActiveAccountId();
  if (!accountId) return { success: false, error: 'No workspace is active yet.' };
  try {
    const r = await fetch(`${API_BASE}/api/extension.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: getSession()?.token, accountId, action, ...extra }),
    });
    return await r.json() as Reply;
  } catch (e) {
    return { success: false, error: `Could not reach the server: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export interface PairedBrowser { id: string; name: string; createdAt: string; lastSeenAt: string | null }
export interface BrowserStep { at: string; host: string; action: string; label: string; outcome: string; approvedBy: string }
export interface BrowserRun { id: string; goal: string; status: string; summary: string; steps: number; startedAt: string; updatedAt: string; items: BrowserStep[] }

export const startPairing = () => call('pair_start');
export const listBrowsers = () => call('devices');
export const disconnectBrowser = (deviceId: string) => call('revoke', { deviceId });
export const listRuns = () => call('runs');

/**
 * Hands the code to the extension when it is installed in this browser —
 * Chrome lets a page message an extension only when the extension lists the
 * page's site (`externally_connectable`). Resolves false when there is no
 * extension to answer; the page then shows the code to type instead.
 */
export function offerCodeToExtension(code: string): Promise<boolean> {
  const rt = (window as unknown as { chrome?: { runtime?: { sendMessage?: (id: string, msg: unknown, cb: (r: unknown) => void) => void; lastError?: unknown } } }).chrome?.runtime;
  if (!rt?.sendMessage) return Promise.resolve(false);
  const tryOne = (id: string) => new Promise<boolean>(resolve => {
    const t = window.setTimeout(() => resolve(false), 4000);
    try {
      rt.sendMessage!(id, { type: 'pc-pair', code, apiBase: window.location.origin }, r => {
        window.clearTimeout(t);
        void rt.lastError; // read, so Chrome does not log "Unchecked runtime.lastError"
        resolve(!!(r && typeof r === 'object' && (r as { ok?: unknown }).ok === true));
      });
    } catch { window.clearTimeout(t); resolve(false); }
  });
  return EXTENSION_IDS.reduce<Promise<boolean>>((p, id) => p.then(ok => ok || tryOne(id)), Promise.resolve(false));
}
