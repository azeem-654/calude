/**
 * Getting the customer's attention when their report moves on (owner,
 * 2026-11-29: "some sound based notifications … the Chrome tab is also
 * showing that there is something which you need to see, and there is some
 * animation"). Used by the Report button (components/shared/ReportProblemHost).
 *
 * - A short two-note chime, drawn with Web Audio — no sound file to load. A
 *   browser plays sound only after the person has touched the page, so the
 *   audio is unlocked on their first click or key press; until then the
 *   chime is skipped silently rather than throwing.
 * - The tab: its title flashes "● <what happened>" and the tab icon gets a red
 *   dot, until they look at the tab again (visible and focused).
 *
 * The animation itself is CSS on the button (`.pc-report-btn[data-pulse]`).
 */

type AC = typeof AudioContext;
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (ctx) return ctx;
  const C = (window.AudioContext || (window as unknown as { webkitAudioContext?: AC }).webkitAudioContext) as AC | undefined;
  if (!C) return null;
  try { ctx = new C(); } catch { ctx = null; }
  return ctx;
}

/** Call once at start-up: the first touch on the page allows sound later. */
export function unlockSoundOnFirstTouch(): void {
  const go = () => {
    const a = audio();
    if (a && a.state === 'suspended') void a.resume().catch(() => undefined);
    window.removeEventListener('pointerdown', go);
    window.removeEventListener('keydown', go);
  };
  window.addEventListener('pointerdown', go, { once: true });
  window.addEventListener('keydown', go, { once: true });
}

/** Two soft rising notes; a third, higher one when it is good news (fixed / live). */
export function chime(good = false): boolean {
  const a = audio();
  if (!a) return false;
  if (a.state === 'suspended') void a.resume().catch(() => undefined);
  if (a.state !== 'running') return false;
  const notes = good ? [659.25, 880, 1318.5] : [659.25, 880];
  const t0 = a.currentTime + 0.02;
  notes.forEach((f, i) => {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    const at = t0 + i * 0.16;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.18, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);
    o.connect(g).connect(a.destination);
    o.start(at);
    o.stop(at + 0.45);
  });
  return true;
}

let flashing: { stop: () => void } | null = null;

/** Flash the tab's title and dot its icon until the person looks at the tab. */
export function tabAttention(message: string): void {
  flashing?.stop();
  const original = document.title;
  const icons = [...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')];
  const hrefs = icons.map(l => l.href);
  let dotted = false;
  const dot = () => {
    if (dotted) return;
    dotted = true;
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 64; c.height = 64;
        const g = c.getContext('2d');
        if (!g) return;
        g.drawImage(img, 0, 0, 64, 64);
        g.beginPath(); g.arc(48, 16, 15, 0, Math.PI * 2);
        g.fillStyle = '#ef4444'; g.fill();
        g.lineWidth = 4; g.strokeStyle = '#ffffff'; g.stroke();
        const url = c.toDataURL('image/png');
        icons.forEach(l => { l.href = url; });
      } catch { /* an icon from elsewhere cannot be drawn on; the title still flashes */ }
    };
    if (hrefs[0]) img.src = hrefs[0];
  };
  let on = false;
  const tick = () => {
    on = !on;
    document.title = on ? `● ${message}` : original;
  };
  tick();
  dot();
  const timer = window.setInterval(tick, 1200);
  const seen = () => { if (document.visibilityState === 'visible' && document.hasFocus()) stop(); };
  /* In front already: a few flashes are enough to catch the eye. */
  const auto = document.visibilityState === 'visible' && document.hasFocus() ? window.setTimeout(() => stop(), 6000) : 0;
  function stop() {
    window.clearInterval(timer);
    if (auto) window.clearTimeout(auto);
    document.title = original;
    icons.forEach((l, i) => { l.href = hrefs[i]; });
    document.removeEventListener('visibilitychange', seen);
    window.removeEventListener('focus', seen);
    flashing = null;
  }
  document.addEventListener('visibilitychange', seen);
  window.addEventListener('focus', seen);
  flashing = { stop };
}
