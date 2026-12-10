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
import { allowedOrigin, ApiError, loadAuth, pairFinish } from './api';

const openOnClick = () => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
chrome.runtime.onInstalled.addListener(() => { void openOnClick(); });
void openOnClick();

chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
  const from = allowedOrigin(sender.origin || sender.url || '');
  if (!from) { reply({ ok: false, error: 'Not allowed.' }); return; }
  const m = (msg && typeof msg === 'object' ? msg : {}) as { type?: unknown; code?: unknown; apiBase?: unknown };

  /* The app asks whether the extension is installed, to show "Connect this browser" or "Install". */
  if (m.type === 'pc-ping') {
    void loadAuth().then(a => reply({ ok: true, version: chrome.runtime.getManifest().version, paired: !!a && a.apiBase === from }));
    return true;
  }

  if (m.type === 'pc-pair') {
    const base = allowedOrigin(String(m.apiBase ?? ''));
    if (!base || base !== from) { reply({ ok: false, error: 'That pairing did not come from the Protected Central page it names.' }); return; }
    if (typeof m.code !== 'string') { reply({ ok: false, error: 'No code.' }); return; }
    pairFinish(base, m.code).then(
      a => reply({ ok: true, workspace: a.workspace.name }),
      (e: unknown) => reply({ ok: false, error: e instanceof ApiError ? e.message : 'Pairing failed.', code: e instanceof ApiError ? e.code : 'failed' }),
    );
    return true; // the reply is sent later
  }

  reply({ ok: false, error: 'Unknown message.' });
});
