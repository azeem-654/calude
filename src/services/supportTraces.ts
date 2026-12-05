/**
 * What the help button and Customer Support leave in a tab, forgotten when the
 * person changes (owner's report, 2026-12-05: a customer saw the owner's own
 * support conversation).
 *
 * The help button inside the app is the install owner's widget, loaded once
 * per page. It keeps the conversation in memory and in sessionStorage, and the
 * tickets this browser raised in localStorage — all per *browser*, not per
 * person. On the app host a session that ends shows the sign-in screen without
 * a reload, and the phone apps keep storage for ever, so whoever signed in
 * next in that tab or on that phone was shown the last person's chat and
 * tickets. The in-memory support pulse and chat-picture cache are keyed by
 * workspace and safe on their own; they are dropped too so nothing of the
 * last person is even held.
 *
 * Called on sign-out, on a session the server has ended, and on a sign-in by
 * somebody other than the last person here (auth.ts).
 */

type Chat = { identify?: (who: null) => void };

export function forgetSupportTraces(): void {
  try { (window as unknown as { ProtectedCentralChat?: Chat }).ProtectedCentralChat?.identify?.(null); } catch { /* old widget */ }
  const sweep = (store: Storage, prefixes: string[]) => {
    try {
      const doomed: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k && prefixes.some(p => k.startsWith(p))) doomed.push(k);
      }
      doomed.forEach(k => store.removeItem(k));
    } catch { /* storage off */ }
  };
  sweep(window.localStorage, ['pc_tickets_', 'pc_fix_status', 'pc_fix_seen']);
  sweep(window.sessionStorage, ['pc_chat_']);
  /* Loaded on demand: auth.ts calls this, and pulling the support modules
     into the first chunk (and a cycle through auth) for a reset is not worth it. */
  void import('./supportPulse').then(m => m.resetSupportPulse()).catch(() => {});
  void import('./engagement').then(m => m.forgetChatFiles()).catch(() => {});
}
