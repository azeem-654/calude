/**
 * Drawing helpers for the sun dashboard's canvas.
 *
 * Glows and glossy orbs are painted once into small offscreen canvases
 * ("sprites") and stamped with drawImage, which keeps hundreds of them smooth
 * on a phone. Nothing here animates a CSS filter or uses shadowBlur per frame.
 */

export type Ctx = CanvasRenderingContext2D;

export interface Palette { hi: string; mid: string; low: string; rim: string; glow: string }

export const PAL: Record<'rose' | 'violet' | 'teal' | 'gold' | 'cream' | 'slate', Palette> = {
  rose: { hi: '#ffe4ee', mid: '#f08db3', low: '#7d2a4e', rim: 'rgba(255,214,230,.75)', glow: '240,141,179' },
  violet: { hi: '#efe8ff', mid: '#a993ff', low: '#3f2a8a', rim: 'rgba(220,210,255,.8)', glow: '169,147,255' },
  teal: { hi: '#e6fff9', mid: '#4fe3c8', low: '#0b5247', rim: 'rgba(190,255,240,.7)', glow: '79,227,200' },
  gold: { hi: '#fff6e0', mid: '#ffc766', low: '#9c4f17', rim: 'rgba(255,232,190,.8)', glow: '255,199,102' },
  cream: { hi: '#fffaf0', mid: '#eedcbc', low: '#8a7556', rim: 'rgba(255,245,225,.6)', glow: '238,220,188' },
  slate: { hi: '#e9f1f0', mid: '#7f9994', low: '#26363a', rim: 'rgba(200,220,215,.45)', glow: '127,153,148' },
};

export const STATUS_COLOR = { good: '#34d399', watch: '#fbbf24', bad: '#fb7185' } as const;

function sprite(size: number, draw: (c: Ctx, s: number) => void): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d');
  if (c) draw(c, size);
  return cv;
}

const orbCache = new Map<string, HTMLCanvasElement>();
/**
 * A glossy orb with a soft halo and two thin ornament rings, like a lit glass
 * bead. The body fills the middle 40 % of the sprite; the rest is halo.
 */
export function orbSprite(p: Palette, ornate = false): HTMLCanvasElement {
  const key = p.mid + (ornate ? '+o' : '');
  const hit = orbCache.get(key);
  if (hit) return hit;
  const s = sprite(256, (c, n) => {
    const m = n / 2, r = n * 0.2;
    const halo = c.createRadialGradient(m, m, r * 0.6, m, m, m);
    halo.addColorStop(0, `rgba(${p.glow},.55)`); halo.addColorStop(0.35, `rgba(${p.glow},.16)`); halo.addColorStop(1, `rgba(${p.glow},0)`);
    c.fillStyle = halo; c.fillRect(0, 0, n, n);
    if (ornate) {
      c.strokeStyle = p.rim; c.lineWidth = 2;
      c.setLineDash([3, 5]); c.beginPath(); c.arc(m, m, r * 1.62, 0, Math.PI * 2); c.stroke();
      c.setLineDash([]); c.globalAlpha = 0.5; c.beginPath(); c.arc(m, m, r * 1.9, 0, Math.PI * 2); c.stroke(); c.globalAlpha = 1;
      for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; c.fillStyle = p.rim; c.beginPath(); c.arc(m + Math.cos(a) * r * 1.35, m + Math.sin(a) * r * 1.35, 1.6, 0, Math.PI * 2); c.fill(); }
    }
    c.strokeStyle = p.rim; c.lineWidth = 2.5; c.beginPath(); c.arc(m, m, r * 1.18, 0, Math.PI * 2); c.stroke();
    const body = c.createRadialGradient(m - r * 0.35, m - r * 0.42, r * 0.08, m, m, r);
    body.addColorStop(0, p.hi); body.addColorStop(0.5, p.mid); body.addColorStop(1, p.low);
    c.fillStyle = body; c.beginPath(); c.arc(m, m, r, 0, Math.PI * 2); c.fill();
    const spec = c.createRadialGradient(m - r * 0.32, m - r * 0.45, 0, m - r * 0.32, m - r * 0.45, r * 0.55);
    spec.addColorStop(0, 'rgba(255,255,255,.85)'); spec.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = spec; c.beginPath(); c.arc(m, m, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1.2; c.beginPath(); c.arc(m, m, r * 0.97, Math.PI * 0.15, Math.PI * 0.85); c.stroke();
  });
  orbCache.set(key, s);
  return s;
}

/** Draws an orb sprite so its body has radius r (screen px) at (x, y). */
export function orb(c: Ctx, sp: HTMLCanvasElement, x: number, y: number, r: number): void {
  const size = r / 0.2;
  c.drawImage(sp, x - size / 2, y - size / 2, size, size);
}

const glowCache = new Map<string, HTMLCanvasElement>();
export function glowSprite(rgb: string): HTMLCanvasElement {
  const hit = glowCache.get(rgb);
  if (hit) return hit;
  const s = sprite(128, (c, n) => {
    const g = c.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    g.addColorStop(0, `rgba(${rgb},1)`); g.addColorStop(0.25, `rgba(${rgb},.45)`); g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g; c.fillRect(0, 0, n, n);
  });
  glowCache.set(rgb, s);
  return s;
}
export function glow(c: Ctx, rgb: string, x: number, y: number, r: number, a = 1): void {
  const prev = c.globalAlpha; c.globalAlpha = prev * a;
  c.drawImage(glowSprite(rgb), x - r, y - r, r * 2, r * 2);
  c.globalAlpha = prev;
}

let core: HTMLCanvasElement | null = null;
/**
 * Protron's sun: a gold disc engraved like a compass dial, with a bevelled
 * inner face. Our own design: a round dial and fine even rays, never a mark
 * of tapered strokes. The disc fills the middle 50 % of the sprite.
 */
export function coreSprite(): HTMLCanvasElement {
  if (core) return core;
  core = sprite(768, (c, n) => {
    const m = n / 2, R = n * 0.25;
    const halo = c.createRadialGradient(m, m, R * 0.8, m, m, m);
    halo.addColorStop(0, 'rgba(255,190,100,.55)'); halo.addColorStop(0.3, 'rgba(255,160,80,.16)'); halo.addColorStop(1, 'rgba(255,160,80,0)');
    c.fillStyle = halo; c.fillRect(0, 0, n, n);
    /* outer dial */
    const dial = c.createRadialGradient(m - R * 0.3, m - R * 0.35, R * 0.1, m, m, R);
    dial.addColorStop(0, '#fff3d4'); dial.addColorStop(0.45, '#f6c46c'); dial.addColorStop(0.85, '#c97a2c'); dial.addColorStop(1, '#7c4415');
    c.fillStyle = dial; c.beginPath(); c.arc(m, m, R, 0, Math.PI * 2); c.fill();
    /* engraved ticks */
    for (let i = 0; i < 180; i++) {
      const a = (i / 180) * Math.PI * 2, long = i % 15 === 0, mid = i % 5 === 0;
      const r1 = R * (long ? 0.74 : mid ? 0.8 : 0.85), r2 = R * 0.95;
      c.strokeStyle = long ? 'rgba(90,45,10,.55)' : 'rgba(90,45,10,.28)'; c.lineWidth = long ? 2.2 : 1;
      c.beginPath(); c.moveTo(m + Math.cos(a) * r1, m + Math.sin(a) * r1); c.lineTo(m + Math.cos(a) * r2, m + Math.sin(a) * r2); c.stroke();
    }
    for (const [f, a] of [[0.97, 0.5], [0.72, 0.35]] as const) { c.strokeStyle = `rgba(255,240,210,${a})`; c.lineWidth = 2; c.beginPath(); c.arc(m, m, R * f, 0, Math.PI * 2); c.stroke(); }
    /* inner face */
    const face = c.createRadialGradient(m - R * 0.2, m - R * 0.25, R * 0.05, m, m, R * 0.62);
    face.addColorStop(0, '#fffaf0'); face.addColorStop(0.55, '#ffd98e'); face.addColorStop(1, '#d28a3a');
    c.fillStyle = face; c.beginPath(); c.arc(m, m, R * 0.62, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(120,60,15,.45)'; c.lineWidth = 3; c.beginPath(); c.arc(m, m, R * 0.62, 0, Math.PI * 2); c.stroke();
    /* eight-point star engraved in the face */
    c.fillStyle = 'rgba(150,80,20,.22)';
    c.beginPath();
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? R * 0.16 : R * 0.46; c.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r); }
    c.closePath(); c.fill();
    const spec = c.createRadialGradient(m - R * 0.28, m - R * 0.34, 0, m - R * 0.28, m - R * 0.34, R * 0.5);
    spec.addColorStop(0, 'rgba(255,255,255,.75)'); spec.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = spec; c.beginPath(); c.arc(m, m, R * 0.62, 0, Math.PI * 2); c.fill();
  });
  return core;
}
/** Draws the sun so its dial has radius r at (x, y). */
export function sun(c: Ctx, x: number, y: number, r: number): void {
  const size = r / 0.25;
  c.drawImage(coreSprite(), x - size / 2, y - size / 2, size, size);
}

export function rrect(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + k, y); c.arcTo(x + w, y, x + w, y + h, k); c.arcTo(x + w, y + h, x, y + h, k);
  c.arcTo(x, y + h, x, y, k); c.arcTo(x, y, x + w, y, k); c.closePath();
}

export const FONT = 'Inter, "Segoe UI", system-ui, sans-serif';
export const DISPLAY = 'Sora, Inter, system-ui, sans-serif';

/** Writes text; returns false (and writes nothing) when it would be too small to read. */
export function text(c: Ctx, s: string, x: number, y: number, px: number, color: string, opts: { weight?: number; align?: CanvasTextAlign; font?: string; min?: number } = {}): boolean {
  if (px < (opts.min ?? 7)) return false;
  c.font = `${opts.weight ?? 500} ${px}px ${opts.font ?? FONT}`;
  c.fillStyle = color; c.textAlign = opts.align ?? 'left'; c.textBaseline = 'middle';
  c.fillText(s, x, y);
  return true;
}

/** Shortens s with an ellipsis to fit maxW at the current font. */
export function fit(c: Ctx, s: string, px: number, maxW: number, weight = 500): string {
  c.font = `${weight} ${px}px ${FONT}`;
  if (c.measureText(s).width <= maxW) return s;
  let t = s;
  while (t.length > 2 && c.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

/** A small glass chip with text; returns its width. */
export function chip(c: Ctx, s: string, x: number, y: number, px: number, color: string, align: 'left' | 'right' | 'center' = 'left'): number {
  c.font = `600 ${px}px ${FONT}`;
  const w = c.measureText(s).width + px * 1.1, h = px * 1.7;
  const left = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
  rrect(c, left, y - h / 2, w, h, h / 2);
  c.fillStyle = 'rgba(8,22,22,.82)'; c.fill();
  c.strokeStyle = 'rgba(140,230,210,.18)'; c.lineWidth = 1; c.stroke();
  c.fillStyle = color; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(s, left + px * 0.55, y + 0.5);
  return w;
}

/** A segmented status bar: good / watch / bad shares, drawn horizontally at (x, y). */
export function statusBar(c: Ctx, x: number, y: number, w: number, h: number, good: number, watch: number, bad: number): void {
  const tot = good + watch + bad;
  rrect(c, x, y - h / 2, w, h, h / 2); c.fillStyle = 'rgba(255,255,255,.07)'; c.fill();
  if (!tot) return;
  const gap = Math.max(1.5, h * 0.22), seg = Math.max(3, h * 0.8), n = Math.max(3, Math.floor((w + gap) / (seg + gap)));
  const g = Math.round((good / tot) * n), a = Math.round((watch / tot) * n);
  for (let i = 0; i < n; i++) {
    const col = i < g ? STATUS_COLOR.good : i < g + a ? STATUS_COLOR.watch : STATUS_COLOR.bad;
    c.fillStyle = col;
    rrect(c, x + i * (seg + gap), y - h / 2 + 1, seg, h - 2, Math.min(2, seg / 3)); c.fill();
  }
}

/** Strokes an icon (24-unit Path2D) centred at (x, y) with size px. */
export function icon(c: Ctx, p: Path2D, x: number, y: number, size: number, color: string, width = 1.8): void {
  if (size < 6) return;
  c.save(); c.translate(x - size / 2, y - size / 2); c.scale(size / 24, size / 24);
  c.strokeStyle = color; c.lineWidth = width; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(p);
  c.restore();
}
