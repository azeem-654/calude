/**
 * "Report a problem" from Protron: a picture of the screen, the customer's
 * own pictures and their words, sent to support by email
 * (worker/src/routes/supportReport.ts).
 *
 * ── Why the page draws itself rather than asking the browser ──
 *
 * The browser's own capture (`getDisplayMedia`) asks the customer to choose
 * a screen in a dialog they have never seen, and does not exist on phones.
 * Redrawing the page from its own DOM (modern-screenshot) needs no prompt and
 * works everywhere; what it can miss — a video frame, a picture from another
 * site — is why the customer can add their own screenshot as well. The
 * library is loaded only when the button is pressed.
 *
 * Anything marked `data-no-shot` (Protron's panel and launcher) is left out,
 * so the picture is of the app, not of the report being written.
 */
import { shrinkImage } from './chatImage';

const base = (): string => (import.meta.env.DEV ? 'http://localhost:8787' : '');

/** A JPEG data URL of what is on screen now, or an error in plain words. */
export async function captureScreen(): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  try {
    const { domToBlob } = await import('modern-screenshot');
    const root = document.documentElement;
    const w = window.innerWidth;
    const h = window.innerHeight;
    /* Cloning and styling every node is the slow part, and it blocks the page:
       on testing's Problem fixes it froze the tab for ~20 s and gave up. Nodes
       wholly outside the window are never in the picture, so they are not
       cloned (about half the time on the dashboard, measured 2026-11-28). A
       zero-size box is kept — `display: contents` wrappers and the like hold
       visible children. */
    const inView = (node: Node): boolean => {
      if (!(node instanceof Element)) return true;
      if (node.closest('[data-no-shot]')) return false;
      const r = node.getBoundingClientRect();
      if (!r.width && !r.height) return true;
      return r.bottom >= 0 && r.top <= h && r.right >= 0 && r.left <= w;
    };
    const blob = await Promise.race([
      domToBlob(root, {
        width: w,
        height: h,
        /* Only what is in view: the document is moved under the frame by how far it is scrolled. */
        style: { transform: `translate(${-window.scrollX}px, ${-window.scrollY}px)` },
        backgroundColor: getComputedStyle(document.body).backgroundColor || '#ffffff',
        /* One picture pixel per screen pixel: drawing at the device's 2–3× costs
           4–9× the work and the image is shrunk before sending anyway. */
        scale: 1,
        filter: inView,
        timeout: 8000,
      }),
      new Promise<null>(r => window.setTimeout(() => r(null), 15_000)),
    ]);
    if (!blob) return { ok: false, error: 'Taking the screenshot took too long. You can add one of your own instead.' };
    const shrunk = await shrinkImage(blob.type ? blob : new Blob([blob], { type: 'image/png' }));
    return { ok: true, dataUrl: shrunk.data };
  } catch {
    return { ok: false, error: 'This screen could not be captured. You can add a screenshot of your own instead.' };
  }
}

/** A picture the customer chose, made small enough to send. */
export async function preparePicture(file: File): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  try { return { ok: true, dataUrl: (await shrinkImage(file)).data }; } catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'That picture could not be read.' }; }
}

export interface ReportResult { ok: boolean; message: string; field?: string; partial?: boolean; fixId?: string; reference?: string }

export async function sendReport(r: { description: string; screenshot: string; pictures: string[]; audio?: string; audioMime?: string; kind?: 'bug' | 'improvement' | 'feature' }): Promise<ReportResult> {
  let token = 'cookie';
  try { token = (JSON.parse(localStorage.getItem('crm_session') || 'null') as { token?: string } | null)?.token || 'cookie'; } catch { /* signed out */ }
  let accountId = '';
  try { accountId = localStorage.getItem('crm_active_account') || ''; } catch { /* none */ }
  if (!accountId) return { ok: false, message: 'Sign in again, then send the report.' };
  try {
    const res = await fetch(`${base()}/api/support-report.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({
        token, accountId, kind: r.kind || 'bug',
        description: r.description, screenshot: r.screenshot || undefined, pictures: r.pictures,
        audio: r.audio || undefined, audioMime: r.audio ? r.audioMime : undefined,
        path: `${location.pathname}${location.search}`, pageTitle: document.title, viewport: `${window.innerWidth}×${window.innerHeight}`,
      }),
    });
    const j = await res.json().catch(() => null) as { success?: boolean; error?: string; field?: string; message?: string; sent?: string; fixId?: string; reference?: string } | null;
    if (!j) return { ok: false, message: `The report could not be sent (the server answered ${res.status}).` };
    if (!j.success) return { ok: false, message: j.error || 'The report could not be sent.', field: j.field };
    return { ok: true, message: j.message || 'Sent to our support team.', partial: j.sent === 'partial', fixId: j.fixId || '', reference: j.reference || '' };
  } catch {
    return { ok: false, message: 'The report could not be sent — check your connection and try again.' };
  }
}
