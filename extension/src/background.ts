/**
 * The service worker: opens the side panel from the toolbar button, and takes
 * the app's pairing message.
 *
 * Pairing (docs/claude/extension.md): Settings → Integrations → Protron for
 * Chrome → "Connect this browser" mints an 8-character code and sends it here
 * with chrome.runtime.sendMessage(EXTENSION_ID, { type: 'pc-pair', code, apiBase }).
 * Only the pages manifest.json's externally_connectable names can send it,
 * and this file checks again: the sender must be one of those origins and
 * apiBase must be that same origin — a code minted on testing is traded on
 * testing, and no page can point the extension at a server of its choosing.
 * The token that comes back is stored here and the page gets only { ok }.
 */
import { allowedOrigin, ApiError, loadAuth, pairFinish, saveAuth, type Auth } from './api';

const openOnClick = () => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
chrome.runtime.onInstalled.addListener(() => { void openOnClick(); });
void openOnClick();

/*
 * The workspace's name as the app shows it ("Main Workspace") lives in the
 * app's own browser storage, not on the server, so the server's `hello` often
 * has none and the panel's header showed only the person (local test A,
 * 2026-12-14). The app's page says it; it is kept only for the very
 * workspace this browser is paired to, from that same site — a label, never
 * a permission.
 */
async function nameWorkspace(a: Auth, accountId: unknown, name: unknown): Promise<void> {
  const n = typeof name === 'string' ? name.replace(/[^\P{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  if (!n || typeof accountId !== 'string' || accountId !== a.workspace.id || a.workspace.label === n) return;
  await saveAuth({ ...a, workspace: { ...a.workspace, label: n } });
}

chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
  const from = allowedOrigin(sender.origin || sender.url || '');
  if (!from) { reply({ ok: false, error: 'Not allowed.' }); return; }
  const m = (msg && typeof msg === 'object' ? msg : {}) as { type?: unknown; code?: unknown; apiBase?: unknown; accountId?: unknown; workspaceName?: unknown };

  /* The app asks whether the extension is installed, to show "Connect this browser" or "Install" — and says its workspace's name. */
  if (m.type === 'pc-ping') {
    void loadAuth().then(async a => {
      const paired = !!a && a.apiBase === from;
      if (paired && a) await nameWorkspace(a, m.accountId, m.workspaceName);
      reply({ ok: true, version: chrome.runtime.getManifest().version, paired });
    });
    return true;
  }

  if (m.type === 'pc-pair') {
    const base = allowedOrigin(String(m.apiBase ?? ''));
    if (!base || base !== from) { reply({ ok: false, error: 'That pairing did not come from the Protected Central page it names.' }); return; }
    if (typeof m.code !== 'string') { reply({ ok: false, error: 'No code.' }); return; }
    pairFinish(base, m.code).then(
      async a => { await nameWorkspace(a, m.accountId, m.workspaceName); reply({ ok: true, workspace: a.workspace.name }); },
      (e: unknown) => reply({ ok: false, error: e instanceof ApiError ? e.message : 'Pairing failed.', code: e instanceof ApiError ? e.code : 'failed' }),
    );
    return true; // the reply is sent later
  }

  reply({ ok: false, error: 'Unknown message.' });
});
