/**
 * The side panel's hands: the current tab, reading it, acting in it.
 *
 * page.ts is injected into the tab's top frame on demand (chrome.scripting,
 * the isolated world, so the page's own scripts cannot see or call it); each
 * call then runs a small function in that same world that hands over to it.
 */
import { hostOf } from '../../src/services/protron/browserAgent';
import type { Outcome, PageApi, PageReading } from './page';

export interface TabInfo { id: number; windowId: number; url: string; title: string; host: string; active: boolean }

const info = (t: chrome.tabs.Tab): TabInfo => {
  const url = t.url || t.pendingUrl || '';
  return { id: t.id ?? -1, windowId: t.windowId, url, title: t.title ?? '', host: hostOf(url), active: t.active };
};

/** The tab in front of the customer in the window this panel belongs to. */
export async function currentTab(): Promise<TabInfo | null> {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  return t?.id != null ? info(t) : null;
}

export async function windowTabs(): Promise<TabInfo[]> {
  return (await chrome.tabs.query({ currentWindow: true })).filter(t => t.id != null).map(info);
}

export async function tabById(id: number): Promise<TabInfo | null> {
  try { return info(await chrome.tabs.get(id)); } catch { return null; }
}

/** Waits for a tab to finish loading (or gives up after a while — a slow page is read as it is). */
export function settled(tabId: number, ms = 15000): Promise<void> {
  return new Promise(resolve => {
    let done = false;
    const finish = () => { if (done) return; done = true; chrome.tabs.onUpdated.removeListener(on); clearTimeout(timer); setTimeout(resolve, 400); };
    const on = (id: number, ch: { status?: string }) => { if (id === tabId && ch.status === 'complete') finish(); };
    const timer = setTimeout(finish, ms);
    chrome.tabs.onUpdated.addListener(on);
    chrome.tabs.get(tabId).then(t => { if (t.status === 'complete') finish(); }, finish);
  });
}

type Method = 'read' | 'fill' | 'press' | 'scroll' | 'attach';

/** Calls page.ts in the tab, injecting it first if this page has not got it yet. */
async function inPage<R>(tabId: number, method: Method, args: unknown[]): Promise<R> {
  const call = (m: string, a: unknown[]) => {
    const p = (globalThis as { __protronPage?: PageApi }).__protronPage;
    if (!p) return { missing: true };
    return Promise.resolve((p as unknown as Record<string, (...x: unknown[]) => unknown>)[m](...a)).then(value => ({ value }));
  };
  let [r] = await chrome.scripting.executeScript({ target: { tabId }, func: call, args: [method, args] });
  if ((r?.result as { missing?: boolean } | undefined)?.missing) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['page.js'] });
    [r] = await chrome.scripting.executeScript({ target: { tabId }, func: call, args: [method, args] });
  }
  const res = r?.result as { value?: R } | undefined;
  if (!res || !('value' in res)) throw new Error('The page did not answer.');
  return res.value as R;
}

export const readPage = (tabId: number) => inPage<PageReading>(tabId, 'read', []);
export const fillBox = (tabId: number, key: string, value: string) => inPage<Outcome>(tabId, 'fill', [key, value]);
export const pressControl = (tabId: number, label: string, approved: boolean) => inPage<Outcome>(tabId, 'press', [label, approved]);
export const scrollPage = (tabId: number, to: string) => inPage<Outcome>(tabId, 'scroll', [to]);
export const attachFile = (tabId: number, key: string, file: { name: string; type: string; b64: string }) => inPage<Outcome>(tabId, 'attach', [key, file]);

/** Pages that are pictures (Sheets, Figma, canvas apps): the shape says almost nothing, so a screenshot goes too. */
export function wantsScreenshot(r: PageReading | null, host: string, url: string): boolean {
  if (host === 'docs.google.com' && /\/spreadsheets\//.test(url)) return true;
  if (!r) return true;
  const s = r.shape;
  return s.fields.length === 0 && s.buttons.length < 3 && r.text.length < 300;
}

/** The visible part of the tab as a JPEG, at most 1280 wide: base64 without the data: prefix. */
export async function screenshot(windowId: number): Promise<{ mime: 'image/jpeg'; data: string } | null> {
  try {
    const url = await chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 60 });
    const bmp = await createImageBitmap(await (await fetch(url)).blob());
    const scale = Math.min(1, 1280 / bmp.width);
    if (scale === 1) return { mime: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) };
    const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.6 });
    return { mime: 'image/jpeg', data: await toBase64(blob) };
  } catch { return null; }
}

export async function toBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}
