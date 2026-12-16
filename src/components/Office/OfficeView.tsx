/**
 * The 3D office — the owner's approved preview (docs/office-mode/
 * office-mode-v5.html) walking on real data. three.js r128 and the scene
 * (public/office/, built by scripts/build-office-scene.mjs) load only when
 * this opens, so the rest of the app stays as fast as it was.
 *
 * Walk with W A S D, the arrow keys, the joystick or a tap; drag to look;
 * E or a tap on a person to talk; watch any staff member's screen. Talking
 * goes to the real staff member (/api/office.php `talk`); Protron opens the
 * app's own Protron panel. Phones and weak devices get a lighter scene
 * (no shadows, one pixel per pixel); without WebGL the page falls back to
 * the Team page (`onFallback`).
 */
import { useEffect, useRef, useState } from 'react';
import { officeCall, staffRole, TASK_LABEL, type OfficeState, type Staff } from '../../services/office';
import { openProtron } from '../../services/protron/open';
import { buildSceneData, sceneShape, type SceneData } from './sceneData';

/* The scene's own API, as the preview defines it — not typed by three.js here, because three loads at run time. */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Three = any;
interface Agent { id: string; name: string; p: { g: { position: { x: number; y: number; z: number } } }; eye?: number[]; stand?: number[] }
interface Walk {
  AG: Agent[]; P: { x: number; z: number; h: number };
  start(): void; place(id: string): void;
  step(dt: number, inp: { fwd: number; turn: number; run: boolean }, playing: boolean): { moving: boolean; near: Agent | null };
  goTo(x: number, z: number, a?: Agent): boolean; pick(ray: unknown): { agent?: Agent; x?: number; z?: number } | null;
  talk(a: Agent): void; endTalk(): void; watch(a: Agent | null): void; readonly watching: Agent | null;
  orbit(dy: number, dp: number): void; zoom(f: number): void; agentHead(a: Agent, v: unknown): unknown;
  onArrive?: (a: Agent) => void; onLeave?: () => void;
}
declare global { interface Window { THREE?: Three; PCOfficeScene?: { buildScene(three: Three, mk: unknown, data: SceneData): { S: unknown; cam: any; WALK: Walk } } } }

let loading: Promise<void> | null = null;
function loadScene(): Promise<void> {
  const add = (src: string) => new Promise<void>((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.async = false; s.onload = () => res(); s.onerror = () => rej(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
  loading ??= (window.THREE ? Promise.resolve() : add('/office/three.min.js'))
    .then(() => (window.PCOfficeScene ? undefined : add('/office/scene.js')))
    .catch(e => { loading = null; throw e; });
  return loading;
}

const webgl = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl') || c.getContext('experimental-webgl')); } catch { return false; } };

interface Props {
  state: OfficeState; brand: string; ownerName: string; activeId: string | null;
  onOpenStaff(id: string): void; onFallback(why: string): void; onChanged(): void;
}

const pill: React.CSSProperties = { pointerEvents: 'auto', border: 0, borderRadius: 999, padding: '7px 12px', font: '700 13px Manrope, system-ui, sans-serif', cursor: 'pointer', background: 'rgba(255,255,255,.93)', color: '#1d1c20', boxShadow: '0 4px 14px rgba(60,40,30,.12)' };
const panel: React.CSSProperties = { position: 'absolute', background: 'rgba(255,255,255,.95)', borderRadius: 14, boxShadow: '0 6px 20px rgba(60,40,30,.12)', color: '#1d1c20' };

export default function OfficeView({ state, brand, ownerName, activeId, onOpenStaff, onFallback, onChanged }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const joyRef = useRef<HTMLDivElement>(null);
  const promptRef = useRef<HTMLButtonElement>(null);
  const [page, setPage] = useState(0);
  const data = useRef<SceneData>(buildSceneData(state, { brand, ownerName, activeId, page }));
  const walkRef = useRef<Walk | null>(null);
  const [ready, setReady] = useState(false);
  const [shape, setShape] = useState(() => sceneShape(data.current));
  const [talkTo, setTalkTo] = useState<Agent | null>(null);
  const [watching, setWatching] = useState(false);
  const [log, setLog] = useState<{ q: string; a: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [near, setNear] = useState<Agent | null>(null);
  const stateRef = useRef(state); stateRef.current = state;

  /* New data: redraw in place; a different line-up (a hire, a firing): rebuild. */
  useEffect(() => {
    const next = buildSceneData(state, { brand, ownerName, activeId, page });
    Object.assign(data.current, next);
    const s = sceneShape(next);
    if (s !== shape) setShape(s);
  }, [state, brand, ownerName, activeId, shape, page]);
  const pages = Math.max(1, Math.ceil(data.current.deskCount / 4));

  useEffect(() => {
    if (!webgl()) { onFallback('This browser has 3D graphics (WebGL) turned off, so your office opens as the Team page.'); return; }
    let stop = false; let raf = 0; let R: any = null; let ro: ResizeObserver | null = null;
    const offs: (() => void)[] = [];
    const on = <K extends keyof WindowEventMap>(t: EventTarget, ev: K | string, fn: (e: any) => void, o?: AddEventListenerOptions) => { t.addEventListener(ev, fn, o); offs.push(() => t.removeEventListener(ev, fn, o)); };
    loadScene().then(() => {
      if (stop || !canvas.current || !wrap.current) return;
      const THREE = window.THREE!;
      const light = window.innerWidth < 700 || (navigator.hardwareConcurrency ?? 8) <= 4;
      try { R = new THREE.WebGLRenderer({ canvas: canvas.current, antialias: !light }); } catch { R = null; }
      if (!R) { onFallback('3D graphics could not start on this device, so your office opens as the Team page.'); return; }
      R.setPixelRatio(light ? 1 : Math.min(devicePixelRatio, 2));
      R.outputEncoding = THREE.sRGBEncoding; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 0.85;
      R.shadowMap.enabled = !light; R.shadowMap.type = THREE.PCFSoftShadowMap;
      const SC = window.PCOfficeScene!.buildScene(THREE, {
        canvas: (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; },
        tex: (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t; },
        touch: (t: any) => { t.needsUpdate = true; }, R,
      }, data.current);
      const { S, cam } = SC; const WK = SC.WALK; walkRef.current = WK;
      const view = wrap.current;
      const resize = () => { const w = view.clientWidth, h = view.clientHeight; R.setSize(w, h, false); cam.aspect = w / h; cam.fov = w < 600 ? 55 : 42; cam.updateProjectionMatrix(); };
      ro = new ResizeObserver(resize); ro.observe(view); resize();
      WK.start(); WK.place(data.current.desks.some(Boolean) ? 'team' : 'welcome');
      WK.onArrive = a => openTalk(a); WK.onLeave = () => closeTalk();

      const keys: Record<string, boolean> = {}; const joy = { x: 0, y: 0 };
      on(window, 'keydown', (e: KeyboardEvent) => {
        const t = e.target as HTMLElement; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
        if (!view.contains(document.activeElement) && document.activeElement !== document.body) return;
        const k = e.key.toLowerCase();
        if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) { keys[k] = true; if (k.startsWith('arrow')) e.preventDefault(); }
        if (k === 'e') { if (talkRef.current) closeTalk(); else if (nearRef.current) openTalk(nearRef.current); }
        if (k === 'escape') closeTalk();
      });
      on(window, 'keyup', (e: KeyboardEvent) => { keys[e.key.toLowerCase()] = false; });
      on(window, 'blur', () => { for (const k in keys) keys[k] = false; });

      const cv = canvas.current; const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
      let drag: { x: number; y: number; moved: number; id: number } | null = null;
      on(cv, 'pointerdown', (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId }; cv.setPointerCapture(e.pointerId); view.focus({ preventScroll: true }); });
      on(cv, 'pointermove', (e: PointerEvent) => { if (!drag || e.pointerId !== drag.id) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.moved += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY; if (drag.moved > 6) WK.orbit(-dx * 0.006, dy * 0.006); });
      on(cv, 'pointerup', (e: PointerEvent) => {
        if (!drag || e.pointerId !== drag.id) return; const tap = drag.moved <= 6; drag = null; if (!tap) return;
        const r = cv.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, cam);
        const p = WK.pick(ray); if (!p) return;
        if (p.agent) { if (p.agent.id === 'protron') openTalk(p.agent); else { const g = p.agent.p.g.position, stn = p.agent.stand || [g.x, g.z]; closeTalk(); WK.goTo(stn[0], stn[1], p.agent); } }
        else if (p.x !== undefined && p.z !== undefined) { closeTalk(); WK.goTo(p.x, p.z); }
      });
      on(cv, 'wheel', (e: WheelEvent) => { e.preventDefault(); WK.zoom(e.deltaY > 0 ? 1.1 : 0.9); }, { passive: false });

      const jw = joyRef.current; let jid: number | null = null;
      if (jw) {
        const jset = (e: PointerEvent) => { const r = jw.getBoundingClientRect(); let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), y = (e.clientY - (r.top + r.height / 2)) / (r.height / 2); const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } joy.x = x; joy.y = y; (jw.firstChild as HTMLElement).style.transform = `translate(${x * 34}px,${y * 34}px)`; };
        on(jw, 'pointerdown', (e: PointerEvent) => { jid = e.pointerId; jw.setPointerCapture(jid); jset(e); });
        on(jw, 'pointermove', (e: PointerEvent) => { if (e.pointerId === jid) jset(e); });
        const jend = () => { jid = null; joy.x = joy.y = 0; (jw.firstChild as HTMLElement).style.transform = ''; };
        on(jw, 'pointerup', jend); on(jw, 'pointercancel', jend);
      }

      /* The map: rooms, people, Protron, you. Click a room to walk there. */
      const MA: [number, number, number, number, string][] = [[-7.1, 5.1, 3.9, 13.3, 'Welcome'], [-1.6, 1.6, -26, 4, ''], [1.6, 15.2, -20, -2, 'Team'], [-15, -4, -16, 0, 'Commons'], [-4, -1.6, -9.5, -6.5, '']];
      const msx = (x: number) => 24 + (x + 15.5) / 31 * 288, msz = (z: number) => 60 + (z + 26.5) / 40.5 * 272;
      const mc = mapRef.current; const mx = mc?.getContext('2d');
      if (mc) on(mc, 'click', (e: MouseEvent) => { const r = mc.getBoundingClientRect(), X = (e.clientX - r.left) / r.width * 336, Y = (e.clientY - r.top) / r.height * 352; closeTalk(); WK.goTo((X - 24) / 288 * 31 - 15.5, (Y - 60) / 272 * 40.5 - 26.5); });
      const drawMap = () => {
        if (!mx) return; mx.clearRect(0, 0, 336, 352); mx.fillStyle = '#1d1c20'; mx.font = '800 24px Manrope, system-ui, sans-serif'; mx.fillText('Map', 22, 38);
        for (const a of MA) { mx.fillStyle = '#f1e6df'; mx.fillRect(msx(a[0]), msz(a[2]), msx(a[1]) - msx(a[0]), msz(a[3]) - msz(a[2])); if (a[4]) { mx.fillStyle = '#9a8f88'; mx.font = '700 18px Manrope, system-ui, sans-serif'; mx.fillText(a[4], msx(a[0]) + 5, msz(a[2]) + 21); } }
        mx.fillStyle = '#bfb3ab'; for (const a of WK.AG) { if (a.id === 'protron') continue; const p = a.p.g.position; mx.beginPath(); mx.arc(msx(p.x), msz(p.z), 4.5, 0, 7); mx.fill(); }
        const q = WK.AG[0].p.g.position; mx.fillStyle = '#7cc4a1'; mx.beginPath(); mx.arc(msx(q.x), msz(q.z), 6.5, 0, 7); mx.fill();
        const P = WK.P; mx.save(); mx.translate(msx(P.x), msz(P.z)); mx.rotate(-P.h); mx.fillStyle = '#e0705a'; mx.beginPath(); mx.moveTo(0, 14); mx.lineTo(9, -8); mx.lineTo(-9, -8); mx.closePath(); mx.fill(); mx.restore();
      };

      const hv = new THREE.Vector3(); let last = performance.now(); let n = 0; let lastNear: string | null = null;
      const tick = (now: number) => {
        if (stop) return;
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        const fwd = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0) - joy.y, trn = (keys.a || keys.arrowleft ? 1 : 0) - (keys.d || keys.arrowright ? 1 : 0) - joy.x * 0.9;
        const st = WK.step(dt, { fwd: Math.max(-1, Math.min(1, fwd)), turn: Math.max(-1, Math.min(1, trn)), run: !!keys.shift }, true);
        const a = talkRef.current ? null : st.near;
        nearRef.current = a;
        if ((a?.id ?? null) !== lastNear) { lastNear = a?.id ?? null; setNear(a); }
        const pr = promptRef.current;
        if (pr) {
          if (a) { WK.agentHead(a, hv); hv.project(cam); pr.hidden = hv.z > 1; pr.style.left = `${(hv.x + 1) / 2 * view.clientWidth}px`; pr.style.top = `${(1 - hv.y) / 2 * view.clientHeight - 6}px`; }
          else pr.hidden = true;
        }
        if (++n % 3 === 0) drawMap();
        R.render(S, cam);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      setReady(true);
    }).catch(e => { if (!stop) onFallback(`The 3D office could not load (${e instanceof Error ? e.message : String(e)}), so it opens as the Team page.`); });
    return () => {
      stop = true; cancelAnimationFrame(raf); ro?.disconnect(); offs.forEach(f => f());
      try { R?.dispose(); R?.forceContextLoss?.(); } catch { /* already gone */ }
      walkRef.current = null; setReady(false); setTalkTo(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape]);

  const talkRef = useRef<Agent | null>(null); talkRef.current = talkTo;
  const nearRef = useRef<Agent | null>(null);

  function openTalk(a: Agent) {
    if (a.id === 'protron') { openProtron(); return; }
    walkRef.current?.talk(a); setTalkTo(a); setWatching(false); setLog(null);
  }
  function closeTalk() { walkRef.current?.endTalk(); setTalkTo(null); setWatching(false); setLog(null); }

  const staffOf = (a: Agent | null): Staff | undefined => (a && a.id.startsWith('st:') ? stateRef.current.staff.find(s => s.id === a.id.slice(3)) : undefined);
  const s = staffOf(talkTo);

  /* Two questions answered from what is true, at no cost; anything typed goes to the staff member. */
  const quick = (q: string) => {
    if (!s) return;
    const now = s.task && (s.task.status === 'working' || s.task.status === 'queued') ? `I'm on “${s.task.title}”.` : s.task ? `My last task was “${s.task.title}” — ${TASK_LABEL[s.task.status].toLowerCase()}.` : 'I have no tasks yet. Give me one from my page.';
    const a = q.startsWith('What are') ? now : s.waiting ? `${s.waiting} draft${s.waiting === 1 ? '' : 's'} wait for your OK. Open my page to read and approve them.` : 'Nothing waits for you from me right now.';
    setLog({ q, a });
  };
  const ask = async (q: string) => {
    if (!s || !q.trim()) return;
    setAsking(true); setLog({ q, a: '…' });
    const r = await officeCall<{ reply: string }>('talk', { staffId: s.id, message: q });
    setAsking(false);
    setLog({ q, a: r.success ? r.reply : (r.error || 'No answer this time.') });
    if (r.success) onChanged();
  };

  return (
    <div ref={wrap} tabIndex={-1} data-noinvert style={{ position: 'relative', height: 'min(72vh, 680px)', minHeight: 420, overflow: 'hidden', borderRadius: 18, background: '#eceae7', outline: 'none' }}>
      {/* A new canvas per build (key): the old one's context was forced lost on
          tear-down, and a renderer cannot start on a lost context — reusing it
          sent every rebuild (a hire, the next desks) to the Team page. */}
      <canvas key={shape} ref={canvas} style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none' }} aria-label="Your 3D office. Walk with W A S D or the arrow keys, drag to look, tap a person to talk." />
      {!ready && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#55525a', font: '600 14px Manrope, system-ui, sans-serif' }}>Opening your office…</div>}
      {/* Mounted from the start (hidden until ready) so the set-up above finds the map and the joystick. */}
      <div style={{ display: ready ? 'contents' : 'none' }}>
        <canvas ref={mapRef} width={336} height={352} className="office-map" style={{ ...panel, left: 14, top: 14, width: 150, height: 157, cursor: 'pointer' }} aria-label="Map of the office. Click a room to go there." />
        <div className="office-go" role="toolbar" aria-label="Go to" style={{ position: 'absolute', left: 178, top: 14, right: 14, display: 'flex', flexWrap: 'wrap', gap: 6, pointerEvents: 'none' }}>
          {[['welcome', 'Welcome'], ['commons', 'Commons'], ['team', 'Team floor'], ['manager', 'Manager']].map(([id, l]) => (
            <button key={id} type="button" style={pill} onClick={() => { closeTalk(); walkRef.current?.place(id); }}>{l}</button>
          ))}
          {pages > 1 && (
            <button type="button" style={pill} aria-label={`Show desks ${((page + 1) % pages) * 4 + 1} to ${Math.min(data.current.deskCount, ((page + 1) % pages) * 4 + 4)}`}
              onClick={() => { closeTalk(); setPage(p => (p + 1) % pages); }}>
              Desks {page * 4 + 1}–{Math.min(data.current.deskCount, page * 4 + 4)} of {data.current.deskCount} ›
            </button>
          )}
          <button type="button" style={{ ...pill, background: '#7cc4a1', color: '#10321f' }} onClick={() => openProtron()}>Ask Protron</button>
        </div>
        <button ref={promptRef} type="button" hidden onClick={() => near && openTalk(near)}
          style={{ position: 'absolute', transform: 'translate(-50%,-100%)', display: 'flex', alignItems: 'center', gap: 8, ...pill, padding: '5px 12px 5px 6px' }}>
          <kbd style={{ background: '#1d2733', color: '#fff', borderRadius: 6, padding: '2px 7px', font: '800 12px Manrope, system-ui, sans-serif' }}>E</kbd>
          <span>{near ? `Talk to ${near.name.split(' · ')[0]}` : ''}</span>
        </button>
        <div ref={joyRef} aria-label="Joystick: drag to walk" role="application" style={{ position: 'absolute', right: 22, bottom: 22, width: 104, height: 104, borderRadius: '50%', background: 'rgba(255,255,255,.55)', touchAction: 'none', boxShadow: '0 6px 20px rgba(60,40,30,.12)' }}>
          <i style={{ position: 'absolute', left: 32, top: 32, width: 40, height: 40, borderRadius: '50%', background: 'rgba(29,39,51,.72)' }} />
        </div>
        {watching && s && <div style={{ ...panel, left: '50%', top: 14, transform: 'translateX(-50%)', background: '#1d2733', color: '#fff', borderRadius: 999, padding: '7px 14px', font: '700 13.5px Manrope, system-ui, sans-serif' }}>Live view · {s.name}’s screen</div>}
        {talkTo && (
          <div role="dialog" aria-label={`Talking to ${talkTo.name}`} style={{ ...panel, left: '50%', bottom: 14, transform: 'translateX(-50%)', width: 'min(560px, calc(100% - 28px))', padding: '14px 16px', maxHeight: '62%', overflow: 'auto', font: '14px/1.45 Manrope, system-ui, sans-serif' }}>
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap', float: 'right', marginLeft: 8 }}>
              {talkTo.eye && <button type="button" style={{ ...pill, background: '#1d2733', color: '#fff', boxShadow: 'none' }} onClick={() => { const w = !watching; walkRef.current?.watch(w ? talkTo : null); setWatching(w); }}>{watching ? 'Stop watching' : 'Watch screen'}</button>}
              {s && <button type="button" style={{ ...pill, boxShadow: 'none', background: '#f6efe9' }} onClick={() => onOpenStaff(s.id)}>Open their page</button>}
              <button type="button" aria-label="Close" style={{ ...pill, boxShadow: 'none', background: '#f6efe9' }} onClick={closeTalk}>Close</button>
            </div>
            <h4 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{talkTo.name}</h4>
            {s && <p style={{ color: '#22704a', fontWeight: 700, fontSize: 13, margin: '2px 0 10px' }}>{s.status === 'working' ? (s.task && (s.task.status === 'working' || s.task.status === 'queued') ? `Now: ${s.task.title}` : 'At their desk, ready for a task') : `${staffRole(s.role)?.title ?? ''} · ${s.status.replace('_', ' ')}`}</p>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, clear: 'both' }}>
              {['What are you working on?', 'What needs my OK?'].map(q => <button key={q} type="button" style={{ ...pill, boxShadow: 'none', background: '#f6efe9', color: '#4b4850' }} onClick={() => quick(q)}>{q}</button>)}
            </div>
            {log && <p aria-live="polite" style={{ margin: '10px 0 0' }}><b style={{ color: '#b9472f' }}>You:</b> {log.q}<br />{log.a}</p>}
            <form style={{ display: 'flex', gap: 6, marginTop: 10 }} onSubmit={e => { e.preventDefault(); const f = e.currentTarget.elements.namedItem('q') as HTMLInputElement; const q = f.value; f.value = ''; void ask(q); }}>
              <input name="q" data-field="talk.message" aria-label="Ask anything" placeholder={`Ask ${talkTo.name.split(' · ')[0]} anything`} disabled={asking}
                style={{ flex: 1, minWidth: 0, border: '1px solid #e6e2de', borderRadius: 999, padding: '8px 12px', font: '600 14px Manrope, system-ui, sans-serif', background: '#fff', color: '#1d1c20' }} />
              <button type="submit" disabled={asking} style={{ ...pill, background: '#1d2733', color: '#fff', boxShadow: 'none' }}>{asking ? '…' : 'Ask'}</button>
            </form>
          </div>
        )}
      </div>
      <style>{'@media (max-width: 700px){.office-map{width:110px!important;height:115px!important}.office-go{left:14px!important;top:140px!important}}'}</style>
    </div>
  );
}
