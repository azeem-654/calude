/**
 * Cell arithmetic for Google Sheets writes (sheets.ts) — pure, so it is
 * tested (test/protron.test.mts, P23) without a browser or a sheet.
 *
 * Why it exists: on 2026-12-14 Protron said "Typed 12 cells" when only 3 had
 * landed, in the wrong cells. A write is now judged by reading the cells back
 * and comparing them with what was meant — these functions do the comparing.
 */

export interface Cell { col: number; row: number }

export function parseCell(a1: string): Cell | null {
  const m = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(a1.trim().toUpperCase());
  if (!m) return null;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { col, row: Number(m[2]) };
}

export function colName(col: number): string {
  let s = '';
  for (let n = col; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export const cellName = (c: Cell) => `${colName(c.col)}${c.row}`;

/** "A1:C4" for these rows from this start (the widest row sets the width). */
export function blockOf(start: Cell, rows: string[][], padCols = 0, padRows = 0): string {
  const w = Math.max(1, ...rows.map(r => r.length)) + padCols;
  const h = Math.max(1, rows.length) + padRows;
  return `${cellName(start)}:${cellName({ col: Math.min(start.col + w - 1, 18278), row: start.row + h - 1 })}`;
}

/** One cell's text as a person could type it: a tab or new line would move the cursor, so they become spaces. */
export const cellText = (v: string) => String(v ?? '').replace(/[\r\n\t]+/g, ' ');

/** Rows as tab-separated text for a paste. A cell that starts with a quote is quoted, or Sheets would read it as quoting. */
export function toTsv(rows: string[][]): string {
  return rows.map(r => r.map(v => {
    const t = cellText(v);
    return t.startsWith('"') ? `"${t.replace(/"/g, '""')}"` : t;
  }).join('\t')).join('\n');
}

/** Tab-separated text as Sheets copies it: quoted cells may hold tabs, new lines and doubled quotes. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', i = 0, quoted = false;
  const t = text.replace(/\r\n?/g, '\n');
  while (i < t.length) {
    const ch = t[i];
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i += 2; continue; }
      if (ch === '"') { quoted = false; i++; continue; }
      cell += ch; i++; continue;
    }
    if (ch === '"' && cell === '') { quoted = true; i++; continue; }
    if (ch === '\t') { row.push(cell); cell = ''; i++; continue; }
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
    cell += ch; i++;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** Same value, allowing for how Sheets shows numbers ("1,000" for 1000, "$5" for 5). */
export function sameValue(want: string, got: string): boolean {
  const a = cellText(want).trim(), b = String(got ?? '').trim();
  if (a === b) return true;
  const num = (s: string) => /^[-+]?[$£€₨]?\s?[\d,]*\.?\d+%?$/.test(s) ? Number(s.replace(/[$£€₨,%\s]/g, '')) : NaN;
  const x = num(a), y = num(b);
  return !Number.isNaN(x) && x === y;
}

export interface WriteCheck {
  /** Cells that hold what was meant. */
  landed: number;
  total: number;
  /** Meant to hold something, but empty. */
  empty: string[];
  /** Hold something else. */
  different: { cell: string; want: string; got: string }[];
  /** Outside the block, and changed by the write (what went to the wrong place). */
  strays: { cell: string; got: string }[];
}

/**
 * What a write really did. `before` and `after` are the same area read back
 * (starting at `start`, wider than the block so a write that drifted is
 * seen); `before` may be null when it could not be read first.
 */
export function checkWrite(start: Cell, rows: string[][], after: string[][], before: string[][] | null): WriteCheck {
  const at = (g: string[][] | null, r: number, c: number) => g?.[r]?.[c] ?? '';
  const out: WriteCheck = { landed: 0, total: 0, empty: [], different: [], strays: [] };
  rows.forEach((row, r) => row.forEach((want, c) => {
    const name = cellName({ col: start.col + c, row: start.row + r });
    const got = at(after, r, c);
    if (!cellText(want).trim()) return;
    out.total++;
    if (sameValue(want, got)) out.landed++;
    else if (!got.trim()) out.empty.push(name);
    else out.different.push({ cell: name, want: cellText(want).slice(0, 40), got: got.slice(0, 40) });
  }));
  const h = Math.max(after.length, before?.length ?? 0);
  for (let r = 0; r < h; r++) {
    const w = Math.max(after[r]?.length ?? 0, before?.[r]?.length ?? 0);
    for (let c = 0; c < w; c++) {
      if (r < rows.length && c < (rows[r]?.length ?? 0)) continue;
      const got = at(after, r, c);
      if (got.trim() && got !== at(before, r, c) && before) out.strays.push({ cell: cellName({ col: start.col + c, row: start.row + r }), got: got.slice(0, 40) });
    }
  }
  return out;
}

/** The customer's words for a checked write. Says only what the read-back showed. */
export function describeWrite(k: WriteCheck, block: string, how: string): { ok: boolean; message: string } {
  const ok = !k.empty.length && !k.different.length && !k.strays.length;
  if (ok) return { ok, message: `Wrote ${k.landed} cells at ${block} (${how}), and read them back from the sheet: all there.` };
  const parts = [`Read back from the sheet: only ${k.landed} of ${k.total} cells at ${block} hold what I meant to write.`];
  if (k.empty.length) parts.push(`Empty: ${k.empty.slice(0, 8).join(', ')}${k.empty.length > 8 ? ` and ${k.empty.length - 8} more` : ''}.`);
  for (const d of k.different.slice(0, 4)) parts.push(`${d.cell} shows “${d.got}”, not “${d.want}”.`);
  if (k.strays.length) parts.push(`Written outside the block: ${k.strays.slice(0, 4).map(s => `${s.cell} “${s.got}”`).join(', ')}.`);
  parts.push('Check the sheet before relying on it.');
  return { ok, message: parts.join(' ') };
}
