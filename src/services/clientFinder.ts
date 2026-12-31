/**
 * Protected Central as an AI client finder (docs/CLIENT-FINDER-PLAN.md):
 * the left menu, the one-box home and only the screens that find customers.
 *
 * Two questions make one answer: is the `client-finder` switch on here
 * (services/features.ts), and has this browser asked for the old layout back.
 * The second exists because everything else is only hidden, not removed — the
 * install owner still needs a way to it, and the browser tests of the hidden
 * modules run in the layout those modules are in.
 *
 * Read once, as the page loads: the menus are built from it when their module
 * is loaded, so a change takes a reload (`setClassicLayout` does it).
 *
 * Under Node there is no window storage, and the answer is the old layout: the
 * pure tests check every module's entry in the menus, and most are hidden here.
 */
import { featureReady } from './features';

const KEY = 'pc_classic_layout';

const asked = (() => { try { return window.localStorage.getItem(KEY) === '1'; } catch { return false; } })();
const storage = (() => { try { return !!window.localStorage; } catch { return false; } })();
const ON = storage && featureReady('client-finder') && !asked;

/** Whether this visitor sees the client finder's layout. */
export const clientFinder = (): boolean => ON;
/** Whether they would, had they not asked for the old one — draws the way back. */
export const classicChosen = (): boolean => storage && featureReady('client-finder') && asked;

export function setClassicLayout(on: boolean): void {
  try { if (on) window.localStorage.setItem(KEY, '1'); else window.localStorage.removeItem(KEY); } catch { return; }
  window.location.assign('/');
}
