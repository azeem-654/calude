/**
 * Downloads inside the Android app (build-4 audit, failure 5).
 *
 * The web app saves a file the browser way: an `<a download>` pointing at a
 * `blob:` or `data:` address, clicked, and the address revoked a moment
 * later. A WebView has no download manager of its own, so "Download PNG" in
 * the Graphics Designer saved nothing. From build 5 the shell
 * (mobile/customer/android/.../ShellDownloads.java) exposes
 * `window.PCShellFiles.save(base64, name, mime)`, which writes the file to
 * the phone's Pictures or Downloads (Android 10+) or opens the share sheet.
 *
 * This hands every such click to it. The blob is read here, at the click,
 * because most callers revoke the address straight after `a.click()` — the
 * shell's own DownloadListener (its fallback) would find it gone. Callers
 * mostly never attach the anchor to the page, so a document listener alone
 * would miss them; `HTMLAnchorElement.prototype.click` is wrapped as well.
 * Ordinary http(s) downloads are left to the shell's DownloadListener.
 * Nothing changes in a browser, or in an older app without the bridge.
 */

type ShellFiles = { save: (base64: string, name: string, mime: string) => void; failed?: (why: string) => void };

const bridge = (): ShellFiles | null => {
  const w = window as unknown as { PCShellFiles?: ShellFiles };
  return w.PCShellFiles && typeof w.PCShellFiles.save === 'function' ? w.PCShellFiles : null;
};

/** The anchor's file, if it is a blob:/data: download the shell should take. */
function handOff(a: HTMLAnchorElement): boolean {
  const shell = bridge();
  if (!shell || !a.hasAttribute('download')) return false;
  const href = a.href || '';
  if (!href.startsWith('blob:') && !href.startsWith('data:')) return false;
  const name = a.getAttribute('download') || 'download';
  /* fetch() takes hold of the blob now, so a revoke after the click is harmless. */
  fetch(href)
    .then(r => r.blob())
    .then(b => new Promise<void>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => {
        const s = String(fr.result);
        shell.save(s.slice(s.indexOf(',') + 1), name, b.type || 'application/octet-stream');
        resolve();
      };
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(b);
    }))
    .catch(e => shell.failed?.(String(e)));
  return true;
}

let installed = false;

export function installNativeDownloads(): void {
  if (installed || typeof window === 'undefined' || !bridge()) return;
  installed = true;
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (handOff(this)) return;
    click.call(this);
  };
  /* Real taps on an anchor in the page (Video Studio's SRT / recording links). */
  document.addEventListener('click', e => {
    const a = (e.target as Element | null)?.closest?.('a[download]') as HTMLAnchorElement | null;
    if (a && handOff(a)) e.preventDefault();
  }, true);
}
