/**
 * Writing into Google Sheets from the side panel.
 *
 * Sheets draws its grid on a canvas, so a content script cannot simply fill
 * boxes. chrome.debugger can send trusted input (Input.insertText /
 * Input.dispatchKeyEvent) and run code in the page. Chrome shows "Protron for
 * Chrome started debugging this browser" while it is attached — that bar is
 * Chrome's, and it is honest, so it stays; we attach only for the write and
 * detach straight after.
 *
 * What went wrong first (local test E2, 2026-12-14): typing the whole block
 * with Tab between cells and Enter at each row's end said "Typed 12 cells"
 * when only 3 landed, in C1, E1 and G1. Enter never moved down a row, and the
 * first text typed into a newly entered cell was lost. So now:
 *
 *  1. Moving to a cell is never assumed. It goes through the Name Box
 *     (#t-name-box, typed like a person), and the Name Box is read back to
 *     prove the cursor is there; if it is not, the address
 *     (#gid=…&range=A1) is tried, then nothing is written.
 *  2. The block goes in as ONE paste of tab-separated text (a ClipboardEvent
 *     on the grid's focused input) — what Sheets does when a person pastes:
 *     every cell lands where it belongs, with no Enter or Tab to miss.
 *  3. If the paste did not land, each cell is written on its own: Name Box to
 *     that cell, the text as key presses, Tab to commit — no reliance on the
 *     cursor having moved.
 *  4. The area is read back (a copy of the block and a margin around it —
 *     or, when Sheets will not copy, the formula bar cell by cell) and the
 *     outcome says what is really there, including anything that went to the
 *     wrong place. It is "done" only when every cell reads back as written.
 *
 * The paste and copy routes were seen working on a real sheet by the local
 * session; this whole path still needs the E2/E3 check in a real browser.
 * docs/PROTRON-ROADMAP.md prefers the official Google Sheets connection;
 * this is the in-browser fallback.
 */
import type { Outcome } from './page';
import { blockOf, cellName, cellText, checkWrite, describeWrite, parseCell, parseTsv, toTsv } from './sheetGrid';

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

const KEYS: Record<string, { code: string; vk: number; text?: string }> = {
  Enter: { code: 'Enter', vk: 13, text: '\r' },
  Tab: { code: 'Tab', vk: 9 },
  Escape: { code: 'Escape', vk: 27 },
};

/** The element that really has the keyboard: Sheets keeps it inside a hidden same-origin iframe. */
const FOCUSED = `(() => { let t = document.activeElement; for (let i = 0; i < 3 && t && t.tagName === 'IFRAME'; i++) { const d = t.contentDocument; if (!d) break; t = d.activeElement || d.body; } return t || document; })()`;

/** Formula-bar reads are slow (a Name Box move each); past this many cells the read-back is a copy or nothing. */
const FORMULA_BAR_MAX = 60;

export async function sheetWrite(tabId: number, range: string, rows: string[][]): Promise<Outcome> {
  const target = { tabId };
  const start = parseCell(range);
  const block = start ? blockOf(start, rows) : range;
  const label = `cells at ${block}`;
  if (!start) return { ok: false, label, message: `“${range}” is not a cell like A1, so nothing was written.` };
  try {
    await chrome.debugger.attach(target, '1.3');
  } catch (e) {
    return { ok: false, label, message: `I could not take the keyboard in this sheet (${e instanceof Error ? e.message : 'Chrome said no'}) — usually because DevTools is open on it or another extension is debugging it. Close that and ask again, or connect Google Sheets in Protected Central.` };
  }
  const send = <T = unknown>(method: string, params?: Record<string, unknown>) => chrome.debugger.sendCommand<T>(target, method, params);
  const evaluate = async <T>(expression: string): Promise<T | null> => {
    const r = await send<{ result?: { value?: T } }>('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return (r.result?.value ?? null) as T | null;
  };
  const key = async (name: keyof typeof KEYS) => {
    const k = KEYS[name];
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, ...(k.text ? { text: k.text, unmodifiedText: k.text } : {}) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
  };
  /* One key press per character, as a person types: the first press is what puts a Sheets cell into editing. */
  const typeChars = async (text: string) => {
    for (const ch of text) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch, unmodifiedText: ch });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
    }
  };
  const nameBox = () => evaluate<string>(`(document.querySelector('#t-name-box') || {}).value || ''`);
  const isAt = async (a1: string) => (await nameBox() ?? '').replace(/\s+/g, '').toUpperCase() === a1;

  /** Puts the cursor on a cell or block and proves it from the Name Box. */
  const select = async (a1: string): Promise<boolean> => {
    const at = await evaluate<{ x: number; y: number }>(`(() => { const b = document.querySelector('#t-name-box'); if (!b) return null; b.focus(); b.select && b.select(); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    if (at) {
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
      await sleep(120);
      await evaluate(`(() => { const b = document.querySelector('#t-name-box'); b && b.select && b.select(); return 1; })()`);
      await send('Input.insertText', { text: a1 });
      await key('Enter');
      await sleep(350);
      if (await isAt(a1)) return true;
    }
    /* The sheet's own address selects a range too; keep the tab the customer is on (its gid). */
    await evaluate(`(() => { const m = /[#&?]gid=(\\d+)/.exec(location.href); location.hash = 'gid=' + (m ? m[1] : '0') + '&range=' + ${JSON.stringify(a1)}; return 1; })()`);
    await sleep(700);
    return isAt(a1);
  };

  /** The block as Sheets copies it (what a person would get with Ctrl+C), or null when Sheets did not answer the copy. */
  const copy = async (a1: string): Promise<string[][] | null> => {
    if (!(await select(a1))) return null;
    const got = await evaluate<{ answered: boolean; text: string }>(`(() => {
      const dt = new DataTransfer();
      const ev = new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true });
      ${FOCUSED}.dispatchEvent(ev);
      return { answered: dt.types.includes('text/plain'), text: dt.getData('text/plain') };
    })()`);
    await key('Escape');
    return got?.answered ? parseTsv(got.text) : null;
  };

  /** Cell by cell from the formula bar, for when copy is not answered. */
  const formulaBar = async (): Promise<string[][] | null> => {
    const out: string[][] = [];
    for (let r = 0; r < rows.length; r++) {
      out.push([]);
      for (let c = 0; c < rows[r].length; c++) {
        if (!(await select(cellName({ col: start.col + c, row: start.row + r })))) return null;
        out[r].push(await evaluate<string>(`(() => { const f = document.querySelector('#t-formula-bar-input .cell-input') || document.querySelector('#t-formula-bar-input'); return f ? (f.innerText || f.textContent || '').replace(/\\n$/, '') : ''; })()`) ?? '');
      }
    }
    return out;
  };

  /* The block plus a margin, so a write that drifts (as E2's did) is seen. */
  const area = blockOf(start, rows, 4, 3);
  const total = rows.reduce((n, r) => n + r.filter(v => cellText(v).trim()).length, 0);
  const readBack = async (): Promise<string[][] | null> => (await copy(area)) ?? (total <= FORMULA_BAR_MAX ? formulaBar() : null);
  let typed = 0;
  try {
    if (!(await evaluate<boolean>(`!!document.querySelector('#t-name-box')`))) {
      return { ok: false, label, message: 'I could not find the cell-name box on this page — is this a Google Sheets spreadsheet that has finished loading? Nothing was written.' };
    }
    const before = await copy(area);
    if (!(await select(cellName(start)))) {
      return { ok: false, label, message: `I could not move the cursor to ${cellName(start)} in this sheet, so nothing was written.` };
    }

    /* 2. One paste of the whole block. */
    await evaluate(`(() => {
      const dt = new DataTransfer();
      dt.setData('text/plain', ${JSON.stringify(toTsv(rows))});
      ${FOCUSED}.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      return 1;
    })()`);
    await sleep(1200);
    let how = 'pasted as one block';
    let after = await readBack();
    let check = after ? checkWrite(start, rows, after, before) : null;

    /* 3. Nothing from the paste landed (or it could not be read): each cell on its own. */
    if (!check || check.landed === 0) {
      how = 'typed cell by cell';
      for (let r = 0; r < rows.length; r++) {
        for (let c = 0; c < rows[r].length; c++) {
          const text = cellText(rows[r][c]);
          if (!text.trim()) continue;
          const cell = cellName({ col: start.col + c, row: start.row + r });
          if (!(await select(cell))) throw new Error(`I could not move the cursor to ${cell}`);
          await typeChars(text);
          await key('Tab');
          typed++;
          await sleep(60);
        }
      }
      await sleep(800);
      after = await readBack();
      check = after ? checkWrite(start, rows, after, before) : null;
    }

    await select(block).catch(() => false);
    if (!check) {
      return { ok: false, label, message: `I ${how === 'typed cell by cell' ? `typed ${typed} of ${total} cells` : 'pasted the block'} at ${block}, but I could not read the sheet back to check it — so I cannot say it worked. Look at ${block} on the sheet.` };
    }
    return { label, ...describeWrite(check, block, how) };
  } catch (e) {
    return { ok: false, label, message: `I stopped${typed ? ` after typing ${typed} of ${total} cells` : ''}: ${e instanceof Error ? e.message : 'the sheet stopped answering'}. Check ${block} on the sheet.` };
  } finally {
    await chrome.debugger.detach(target).catch(() => undefined);
  }
}
