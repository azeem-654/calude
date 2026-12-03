/**
 * The phone's Back button closes the panel on top instead of leaving the
 * screen (mobile audit 2026-12-03, #1: a contact opened from Contacts could
 * not be closed with Back; only going Home got rid of it).
 *
 * Opening pushes one history entry at the same address, tagged with how many
 * panels deep it is. Back pops it, and only the panel whose entry is gone
 * closes — so a dialog inside a panel closes first, then the panel. Closing
 * with the panel's own button takes the entry back off, so the next Back
 * leaves the screen as it should rather than doing nothing.
 *
 * The entry keeps the router's own state (`usr`, `key`, `idx`) so React
 * Router sees a pop to the same location and leaves the screen mounted. A
 * hash or `?panel=` address was rejected: it would re-render the route, and
 * a shared link would open somebody else's panel state.
 */
import { useEffect, useRef } from 'react';

let seq = 0;

function depthNow(): number {
  const s = window.history.state as { pcBackDepth?: number } | null;
  return typeof s?.pcBackDepth === 'number' ? s.pcBackDepth : 0;
}

export function useBackClose(open: boolean, onClose: () => void, enabled = true): void {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open || !enabled) return;
    const mark = `pcb${++seq}`;
    const depth = depthNow() + 1;
    try { window.history.pushState({ ...(window.history.state ?? {}), pcBack: mark, pcBackDepth: depth }, ''); } catch { return; }
    let popped = false;
    const onPop = () => {
      if (depthNow() >= depth) return;   // a panel above this one was closed
      popped = true;
      close.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (popped) return;
      /* Closed by its own button: take the entry back off, unless something
         was opened or navigated to on top of it since. Deferred a tick so a
         remount (React's development double effect) pushes its own entry
         first and this one is left alone. */
      setTimeout(() => {
        const s = window.history.state as { pcBack?: string } | null;
        if (s?.pcBack === mark) window.history.back();
      }, 0);
    };
  }, [open, enabled]);
}
