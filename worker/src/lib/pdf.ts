/**
 * A small PDF writer for documents the Worker issues (quotations now;
 * invoices and certificates later — docs/CONSTRUCTION-PLAN.md).
 *
 * ── Why not a library ──
 *
 * The documents are text, rules and filled boxes on A4. The two PDF
 * libraries that run in a Worker add 300–700 KB to a bundle every route
 * shares, to draw what this does in a page of code. It uses the two built-in
 * Helvetica fonts, so nothing is embedded and a quote is a few KB.
 *
 * ── What it cannot do ──
 *
 * The built-in fonts are WinAnsi (Western European). Urdu, or any script
 * outside it, would need an embedded font and shaping; such characters print
 * as "?" here, which is why the Urdu summary lives on the client's web page,
 * not in the PDF. Images are not drawn.
 *
 * Positions are given from the top-left in points (A4 is 595 × 842), the way
 * a page is read; the writer turns them into PDF's bottom-up space.
 */

export const A4 = { w: 595, h: 842 };

/* Helvetica and Helvetica-Bold advance widths (per 1000 em) for ASCII 32–126,
   from the standard Adobe metrics; anything else is measured as a digit. */
const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015,
  667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611,
  278, 278, 278, 469, 556, 333,
  556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500,
  334, 260, 334, 584];
const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975,
  722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611,
  333, 278, 333, 584, 556, 333,
  556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500,
  389, 280, 389, 584];
/* The typographic characters WinAnsi places in 0x80–0x9F. */
const WIN: Record<string, [number, number]> = {
  '€': [0x80, 556], '…': [0x85, 1000], '‘': [0x91, 222], '’': [0x92, 222], '“': [0x93, 333], '”': [0x94, 333],
  '•': [0x95, 350], '–': [0x96, 556], '—': [0x97, 1000],
};

/** One character as its WinAnsi byte, or "?" when the built-in fonts cannot show it. */
function winByte(ch: string): number {
  const w = WIN[ch];
  if (w) return w[0];
  const c = ch.codePointAt(0) ?? 63;
  if (c === 9) return 32;
  if ((c >= 32 && c < 127) || (c >= 160 && c <= 255)) return c;
  return 63;
}

export function textWidth(s: string, size: number, bold = false): number {
  const t = bold ? W_BOLD : W_REG;
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    w += WIN[ch]?.[1] ?? (c >= 32 && c <= 126 ? t[c - 32] : 556);
  }
  return (w * size) / 1000;
}

/** Words onto lines no wider than `max`; a word longer than a line is cut. */
export function wrap(s: string, size: number, max: number, bold = false): string[] {
  const out: string[] = [];
  for (const para of s.replace(/\r/g, '').split('\n')) {
    let line = '';
    for (let word of para.split(/\s+/).filter(Boolean)) {
      while (textWidth(word, size, bold) > max) {
        let n = word.length;
        while (n > 1 && textWidth(word.slice(0, n), size, bold) > max) n--;
        if (line) { out.push(line); line = ''; }
        out.push(word.slice(0, n));
        word = word.slice(n);
      }
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size, bold) <= max) line = next;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

const pdfString = (s: string) => {
  let o = '';
  for (const ch of s) {
    const b = winByte(ch);
    o += b === 0x28 || b === 0x29 || b === 0x5c ? `\\${String.fromCharCode(b)}` : String.fromCharCode(b);
  }
  return `(${o})`;
};
const n2 = (n: number) => (Math.round(n * 100) / 100).toString();
const rgb = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const v = m ? parseInt(m[1], 16) : 0;
  return `${n2(((v >> 16) & 255) / 255)} ${n2(((v >> 8) & 255) / 255)} ${n2((v & 255) / 255)}`;
};

export interface TextOpts { size?: number; bold?: boolean; color?: string; align?: 'left' | 'right' | 'center' }

export class PdfDoc {
  private pages: string[][] = [];
  private cur: string[] = [];
  constructor(private title = '') { this.pages.push(this.cur); }

  newPage(): void { this.cur = []; this.pages.push(this.cur); }
  get pageCount(): number { return this.pages.length; }

  /** Text with its baseline at `y` from the top. `x` is the left, right or centre edge by `align`. */
  text(x: number, y: number, s: string, o: TextOpts = {}): void {
    const size = o.size ?? 10;
    const w = textWidth(s, size, o.bold);
    const left = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x;
    this.cur.push(`BT /${o.bold ? 'F2' : 'F1'} ${n2(size)} Tf ${rgb(o.color ?? '#111111')} rg ${n2(left)} ${n2(A4.h - y)} Td ${pdfString(s)} Tj ET`);
  }
  line(x1: number, y1: number, x2: number, y2: number, width = 0.5, color = '#cccccc'): void {
    this.cur.push(`${rgb(color)} RG ${n2(width)} w ${n2(x1)} ${n2(A4.h - y1)} m ${n2(x2)} ${n2(A4.h - y2)} l S`);
  }
  /** A filled box whose top-left corner is (x, y). */
  rect(x: number, y: number, w: number, h: number, fill: string): void {
    this.cur.push(`${rgb(fill)} rg ${n2(x)} ${n2(A4.h - y - h)} ${n2(w)} ${n2(h)} re f`);
  }

  /** The file. Every character is one byte (WinAnsi), so string offsets are byte offsets. */
  bytes(): Uint8Array {
    const objs: string[] = [];
    const add = (s: string) => { objs.push(s); return objs.length; };
    const catalog = add('');
    const pagesId = add('');
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const kids: number[] = [];
    for (const ops of this.pages) {
      const stream = ops.join('\n');
      const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`));
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    const info = add(`<< /Title ${pdfString(this.title)} /Producer (PDF writer) >>`);

    let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
    const offsets: number[] = [];
    objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const b = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) b[i] = out.charCodeAt(i) & 255;
    return b;
  }
}
