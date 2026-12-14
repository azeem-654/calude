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
import { getActiveAccountId, loadSubAccounts } from './tenancy';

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

/** The active workspace's name as this app shows it ("Main Workspace") — it lives in the browser's registry, not on the server. */
function activeWorkspace(): { accountId: string; workspaceName: string } {
  const accountId = getActiveAccountId() ?? '';
  const name = loadSubAccounts().find(a => a.id === accountId)?.name ?? '';
  return { accountId, workspaceName: String(name).slice(0, 60) };
}

type Rt = { sendMessage?: (id: string, msg: unknown, cb: (r: unknown) => void) => void; lastError?: unknown };
const runtime = () => (window as unknown as { chrome?: { runtime?: Rt } }).chrome?.runtime;

function ask(rt: Rt, id: string, msg: unknown): Promise<Record<string, unknown> | null> {
  return new Promise(resolve => {
    const t = window.setTimeout(() => resolve(null), 4000);
    try {
      rt.sendMessage!(id, msg, r => {
        window.clearTimeout(t);
        void rt.lastError; // read, so Chrome does not log "Unchecked runtime.lastError"
        resolve(r && typeof r === 'object' ? r as Record<string, unknown> : null);
      });
    } catch { window.clearTimeout(t); resolve(null); }
  });
}

/**
 * Hands the code to the extension when it is installed in this browser —
 * Chrome lets a page message an extension only when the extension lists the
 * page's site (`externally_connectable`). `installed` false: no extension
 * answered, and the page shows the code to type instead. An extension that
 * answered but could not pair says why in `error`.
 */
export async function offerCodeToExtension(code: string): Promise<{ ok: boolean; installed: boolean; error?: string }> {
  const rt = runtime();
  if (!rt?.sendMessage) return { ok: false, installed: false };
  let error = '';
  for (const id of EXTENSION_IDS) {
    const r = await ask(rt, id, { type: 'pc-pair', code, apiBase: window.location.origin, ...activeWorkspace() });
    if (r?.ok === true) return { ok: true, installed: true };
    if (r && typeof r.error === 'string') error = r.error;
  }
  return error ? { ok: false, installed: true, error } : { ok: false, installed: false };
}

/**
 * Tells an installed, connected extension this workspace's name, so its side
 * panel's header names the workspace (local test A, 2026-12-14: it showed only
 * the person). The extension keeps it only for the workspace it is paired to.
 */
export async function tellExtensionWorkspace(): Promise<void> {
  const rt = runtime();
  if (!rt?.sendMessage) return;
  for (const id of EXTENSION_IDS) await ask(rt, id, { type: 'pc-ping', ...activeWorkspace() });
}
