/**
 * Typing into Google Sheets, like a person at the keyboard.
 *
 * Sheets draws its grid on a canvas and ignores synthetic DOM events, so a
 * content script cannot type into it. chrome.debugger can: its
 * Input.insertText / Input.dispatchKeyEvent are trusted input, as if typed.
 * Chrome shows "Protron for Chrome started debugging this browser" while it
 * is attached — that bar is Chrome's, and it is honest, so it stays; we
 * attach only for the write and detach straight after.
 *
 * The path: click the Name Box (#t-name-box), type the start cell + Enter,
 * then each row's cells with Tab between and Enter at the row's end (Sheets
 * brings Enter back to the column the row started in). It is slow and can
 * miss — docs/PROTRON-ROADMAP.md prefers the official Google Sheets
 * connection; this is the in-browser fallback.
 */
import type { Outcome } from './page';

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

const KEYS: Record<string, { code: string; vk: number; text?: string }> = {
  Enter: { code: 'Enter', vk: 13, text: '\r' },
  Tab: { code: 'Tab', vk: 9 },
};

export async function sheetWrite(tabId: number, range: string, rows: string[][]): Promise<Outcome> {
  const target = { tabId };
  const label = `cells from ${range}`;
  try {
    await chrome.debugger.attach(target, '1.3');
  } catch (e) {
    return { ok: false, label, message: `I could not take the keyboard in this sheet (${e instanceof Error ? e.message : 'Chrome said no'}) — usually because DevTools is open on it or another extension is debugging it. Close that and ask again, or connect Google Sheets in Protected Central.` };
  }
  const send = <T = unknown>(method: string, params?: Record<string, unknown>) => chrome.debugger.sendCommand<T>(target, method, params);
  const key = async (name: keyof typeof KEYS) => {
    const k = KEYS[name];
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, ...(k.text ? { text: k.text, unmodifiedText: k.text } : {}) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
  };
  let typed = 0;
  const total = rows.reduce((n, r) => n + r.length, 0);
  try {
    const box = await send<{ result?: { value?: { x: number; y: number } | null } }>('Runtime.evaluate', {
      expression: `(() => { const b = document.querySelector('#t-name-box'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
      returnByValue: true,
    });
    const at = box.result?.value;
    if (!at) return { ok: false, label, message: 'I could not find the cell-name box on this page — is this a Google Sheets spreadsheet that has finished loading?' };
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
    }
    await sleep(150);
    /* Clicking the Name Box selects what is in it; typing replaces it. */
    await send('Input.insertText', { text: range });
    await key('Enter');
    await sleep(250);
    for (const row of rows) {
      for (let c = 0; c < row.length; c++) {
        /* A newline or a tab inside a cell would move the cursor, so they become spaces. */
        const text = row[c].replace(/[\r\n\t]+/g, ' ');
        if (text) await send('Input.insertText', { text });
        await key(c === row.length - 1 ? 'Enter' : 'Tab');
        typed++;
        await sleep(35);
      }
    }
    return { ok: true, label, message: `Typed ${typed} cells (${rows.length} rows) starting at ${range}. Check them on the sheet — typing into Sheets can miss.` };
  } catch (e) {
    return { ok: false, label, message: `I stopped after ${typed} of ${total} cells: ${e instanceof Error ? e.message : 'the sheet stopped answering'}.` };
  } finally {
    await chrome.debugger.detach(target).catch(() => undefined);
  }
}
