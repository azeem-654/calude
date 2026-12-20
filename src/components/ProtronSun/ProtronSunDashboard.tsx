import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { LiveState, Network, SceneEvent, SunCommand } from './types';
import { SUN_EVENT } from './types';
import { CORE_PX, ProtronScene } from './scene/Scene';
import { liveSize, screensOf } from './scene/liveSize';
import LiveScreen, { type ScreenCtx } from './LiveScreen';
import DetailPanel, { Glyph, type PanelFocus } from './DetailPanel';
import AskBar from './AskBar';
import { serviceById } from './services';
import './protronSun.css';

/**
 * The adapter is the dashboard's only link to the rest of the app, so the
 * same component runs inside Protected Central (ProtronSunPage.tsx wires the
 * real Protron) and in the stand-alone preview (a scripted demo).
 */
export interface SunAdapter {
  /** The network to draw. */
  load: () => Promise<Network>;
  /** A typed request, or "Ask Protron to improve it", for Protron to work on. */
  ask: (text: string) => void;
  /** Talk live pressed (true) or stopped (false). */
  talk: (on: boolean) => void;
  /** Protron's voice loudness while it speaks, 0–1. */
  onLevel?: (fn: (v: number) => void) => () => void;
  /** Opens a screen of the app. */
  open: (path: string) => void;
  /** Why Talk live can't start here, if it can't. */
  talkUnavailable?: string;
}

export interface ActivityLine { id: number; text: string; kind?: 'work' | 'done' | 'stop' }

export interface ProtronSunDashboardProps {
  adapter: SunAdapter;
  /** Live conversation state, owned by the host (the live session or the demo). */
  talking: boolean;
  caption?: { you?: string; protron?: string };
  activity: ActivityLine[];
  /** A card waiting for the customer (approval, choice), shown at the top of the side panel. */
  card?: ReactNode;
  /** Extra buttons on the map's toolbar (the preview's "Add a workspace"). */
  tools?: ReactNode;
  /** Bumped by the host to reload the network. */
  version?: number;
  /** The network itself, when the host already has it (preview). */
  network?: Network;
  /** Told which live view is in focus (opened, clicked or dragged last), so Protron knows what "this" means. */
  onLiveChange?: (live: { workspaceId: string; itemId: string } | null) => void;
  /** Protron's orb at the centre: the app passes its own moving orb (OrbAvatar), laid out at CORE_PX. */
  coreOrb?: ReactNode;
  /** Draws a live screen itself (the preview's stand-ins); undefined uses the real embedded page. */
  renderScreen?: (ctx: ScreenCtx) => ReactNode | undefined;
}

export default function ProtronSunDashboard({ adapter, talking, caption, activity, card, tools, version = 0, network, onLiveChange, coreOrb, renderScreen }: ProtronSunDashboardProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ProtronScene | null>(null);
  const [net, setNet] = useState<Network | null>(network ?? null);
  const [error, setError] = useState('');
  const layer = useRef<HTMLDivElement>(null);
  const coreEl = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState(true);
  const [find, setFind] = useState('');
  /* every open live view (several can be open at once), the one in focus, and what Protron is doing in each */
  const [lives, setLives] = useState<{ ws: string; item: string }[]>([]);
  const [focusItem, setFocusItem] = useState<string | null>(null);
  /* the pointer or keyboard is inside a window: Protron's caption steps back so it never covers the window */
  const [inView, setInView] = useState(false);
  const [liveStates, setLiveStates] = useState<Record<string, LiveState>>({});
  const [focus, setFocus] = useState<PanelFocus>({ kind: 'network' });
  const [hover, setHover] = useState<string | null>(null);
  const calm = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  /* the canvas scene */
  useEffect(() => {
    if (!canvas.current) return;
    const onEvent = (e: SceneEvent) => {
      if (e.type === 'live') setLives(l => l.some(x => x.item === e.itemId) ? l : [...l, { ws: e.workspaceId, item: e.itemId }]);
      else if (e.type === 'liveClosed') { setLives(l => l.filter(x => x.item !== e.itemId)); setLiveStates(m => { const n = { ...m }; delete n[e.itemId]; return n; }); }
      else if (e.type === 'liveFocus') setFocusItem(e.itemId);
      else if (e.type === 'selectService') setFocus(e.serviceId ? { kind: 'service', serviceId: e.serviceId } : { kind: 'network' });
      else if (e.type === 'selectGroup') setFocus({ kind: 'group', workspaceId: e.workspaceId, serviceId: e.serviceId });
      else if (e.type === 'selectItem') setFocus({ kind: 'item', workspaceId: e.workspaceId, serviceId: e.serviceId, itemId: e.itemId });
      else if (e.type === 'hover') setHover(e.label);
    };
    let s: ProtronScene;
    try { s = new ProtronScene(canvas.current, { onEvent, reducedMotion: calm, liveLayer: layer.current, coreEl: coreEl.current }); }
    catch { setError('This browser cannot draw the map. Reports still show everything.'); return; }
    scene.current = s;
    return () => { s.destroy(); scene.current = null; };
  }, [calm]);

  /* the data */
  useEffect(() => {
    if (network) { setNet(network); return; }
    let live = true;
    adapter.load().then(n => { if (live) { setNet(n); setError(''); } }).catch(() => { if (live) setError('Could not load your workspaces just now.'); });
    return () => { live = false; };
  }, [adapter, version, network]);
  useEffect(() => { if (net) scene.current?.setNetwork(net); }, [net]);

  /* Protron's voice moves the sun's rays */
  useEffect(() => adapter.onLevel?.(v => scene.current?.setVoiceLevel(v)), [adapter]);

  /* commands from Protron (sunActions.ts) and the host */
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<SunCommand>).detail;
      if (!d) return;
      if (d.type === 'liveState') setLiveStates(m => d.state ? { ...m, [d.state.itemId]: d.state } : {});
      else scene.current?.command(d);
    };
    window.addEventListener(SUN_EVENT, on);
    /* Escape with nothing focused (after a toolbar press, or the mouse left a
       view): the canvas only hears keys while it has focus. */
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && (document.activeElement === document.body || !document.activeElement)) scene.current?.back(); };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener(SUN_EVENT, on); window.removeEventListener('keydown', key); };
  }, []);
  useEffect(() => { scene.current?.command({ type: 'listening', on: talking }); }, [talking]);
  const liveCb = useRef(onLiveChange);
  useEffect(() => { liveCb.current = onLiveChange; }, [onLiveChange]);
  const live = lives.find(l => l.item === focusItem) ?? null;
  const focusWs = live?.ws, focusIt = live?.item;
  useEffect(() => { liveCb.current?.(focusWs && focusIt ? { workspaceId: focusWs, itemId: focusIt } : null); }, [focusWs, focusIt]);

  /* a wheel over a live view zooms the map (and the views with it); a page inside a screen you clicked into scrolls itself */
  useEffect(() => {
    const el = layer.current;
    if (!el) return;
    const on = (e: WheelEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest?.('[data-live-item]')) return;
      /* a window you clicked into scrolls itself; any other wheel over a window zooms the map */
      if (t.closest('[data-using="1"]') && !t.closest('.ps-live-bar')) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      scene.current?.wheelAt(e.clientX - r.left, e.clientY - r.top, e.deltaY);
    };
    /* while the pointer or the keyboard is inside a view, the map behind redraws slowly so the view responds at once */
    const inside = () => el.matches(':hover') || el.contains(document.activeElement);
    const quiet = () => { const v = inside(); scene.current?.setQuiet(v); setInView(v); };
    const enter = () => { scene.current?.setQuiet(true); setInView(true); };
    el.addEventListener('wheel', on, { passive: false });
    el.addEventListener('pointerover', enter);
    el.addEventListener('pointerout', quiet);
    el.addEventListener('focusin', enter);
    el.addEventListener('focusout', quiet);
    return () => {
      el.removeEventListener('wheel', on); el.removeEventListener('pointerover', enter); el.removeEventListener('pointerout', quiet);
      el.removeEventListener('focusin', enter); el.removeEventListener('focusout', quiet);
    };
  }, []);

  const onFocus = useCallback((f: PanelFocus) => {
    setFocus(f);
    if (f.kind === 'item') scene.current?.command({ type: 'focusWorkspace', workspaceId: f.workspaceId, serviceId: f.serviceId, itemId: f.itemId });
    else if (f.kind === 'group') scene.current?.command({ type: 'focusWorkspace', workspaceId: f.workspaceId, serviceId: f.serviceId });
    else if (f.kind === 'service') scene.current?.command({ type: 'focusService', serviceId: f.serviceId });
    else scene.current?.command({ type: 'overview' });
  }, []);

  const lastLine = activity[activity.length - 1];
  /* stable handlers, so a view only redraws when its own work or state changes */
  const onViewFocus = useCallback((id: string) => scene.current?.focusLive(id), []);
  const onViewDrag = useCallback((id: string, dx: number, dy: number) => scene.current?.moveLive(id, dx, dy), []);
  const onUsePane = useCallback((id: string, pane: number) => scene.current?.focusPane(id, pane) ?? false, []);
  const onViewClose = useCallback((id: string) => scene.current?.command({ type: 'closeLive', itemId: id }), []);

  const lookup = (l: { ws: string; item: string }) => {
    const w = net?.workspaces.find(x => x.id === l.ws);
    const g = w?.groups.find(x => x.items.some(i => i.id === l.item));
    const it = g?.items.find(i => i.id === l.item);
    return w && g && it ? { w, g, it } : null;
  };
  const focused = live ? lookup(live) : null;
  const liveWs = focused?.w, liveItem = focused?.it;
  const q = find.trim().toLowerCase();
  const found = q ? (net?.workspaces ?? []).filter(w => w.name.toLowerCase().includes(q)).slice(0, 6) : [];
  const goTo = (id: string) => { setFind(''); scene.current?.command({ type: 'focusWorkspace', workspaceId: id }); };

  return (
    <div className={`ps-root${calm ? ' ps-calm' : ''}${panel ? '' : ' ps-wide'}`}>
      <div className="ps-main">
        <section className="ps-stage" aria-label="Protron and your business workspaces">
          <div className="ps-tilt">
            <canvas ref={canvas} tabIndex={0} aria-label="Map of your business workspaces around Protron. Drag to move, scroll or pinch to zoom, click a piece of work to open its live screens (several can stay open; drag one by its top bar), Escape to close the one in focus." />
            <div ref={coreEl} className="ps-core-host" style={{ width: CORE_PX, height: CORE_PX }} aria-hidden="true">
              {coreOrb ?? <span className="ps-core-plain" />}
            </div>
            <div ref={layer} className="ps-live-layer">
              {lives.map(l => {
                const f = lookup(l);
                if (!f) return null;
                const box = liveSize(screensOf(f.it, f.g.service).length);
                return (
                  <div key={l.item} data-live-item={l.item} className="ps-live-host" style={{ width: box.w, height: box.h, display: 'none' }}>
                    <LiveScreen workspace={f.w} serviceId={f.g.service} item={f.it} state={liveStates[l.item] ?? null} renderScreen={renderScreen}
                      focused={l.item === focusItem} onFocus={onViewFocus} onDrag={onViewDrag} onUsePane={onUsePane} onAsk={adapter.ask} onClose={onViewClose} />
                  </div>
                );
              })}
            </div>
          </div>
          {error && <p className="ps-error">{error}</p>}
          <nav className="ps-tools" aria-label="Map controls">
            <button type="button" onClick={() => scene.current?.command({ type: 'overview' })}>All workspaces</button>
            <div className="ps-find">
              <input type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Find a workspace" aria-label="Find a workspace"
                onKeyDown={e => { if (e.key === 'Enter' && found[0]) goTo(found[0].id); }} />
              {found.length > 0 && (
                <ul className="ps-find-list">{found.map(w => <li key={w.id}><button type="button" onClick={() => goTo(w.id)}>{w.name}<span>{w.kind}</span></button></li>)}</ul>
              )}
            </div>
            {live && liveItem && <span className="ps-crumb ps-crumb-on">{liveWs?.name} · {liveItem.name}</span>}
            {lives.length > 1 && <button type="button" onClick={() => scene.current?.command({ type: 'closeAllLive' })}>Close {lives.length} screens</button>}
            <span className="ps-gap" />
            <button type="button" onClick={() => scene.current?.zoomBy(1 / 1.3)} aria-label="Zoom out">−</button>
            <button type="button" onClick={() => scene.current?.zoomBy(1.3)} aria-label="Zoom in">+</button>
            <button type="button" onClick={() => scene.current?.fitView()}>Fit</button>
            {tools}
            <button type="button" className="ps-panel-btn" onClick={() => setPanel(p => !p)} aria-pressed={!panel}>{panel ? 'Hide panel' : 'Show panel'}</button>
          </nav>
          {!live && (
            <div className="ps-legend" aria-hidden="true">
              <span><i className="ps-l-sun" />Protron</span>
              <span><i className="ps-l-ws" />Business workspaces (work blocks)</span>
              <span><i className="ps-l-svc" />Services</span>
              <span><i className="ps-l-flow" />Data flowing in</span>
            </div>
          )}
          {net?.sample && <span className="ps-sample">Sample network</span>}
          <div className={`ps-caption${inView ? ' ps-caption-dim' : ''}`} aria-live="polite">
            {caption?.you && <p className="ps-you">{caption.you}</p>}
            <p className="ps-said">{caption?.protron ?? (hover ? hover : live && liveItem ? `${liveItem.name}: tell me what to change, I'll do it while you watch.` : 'Talk to me, or type what you need. I work while we talk.')}</p>
          </div>
        </section>
        <aside className="ps-side" hidden={!panel}>
          {net && <DetailPanel net={net} focus={focus} card={card} onFocus={onFocus} onAsk={adapter.ask} onOpen={adapter.open} />}
          <section className="ps-card">
            <p className="ps-sub"><Glyph name="pulse" size={15} /> What Protron is doing</p>
            {activity.length === 0
              ? <p className="ps-hint">Nothing yet. Ask for something and each step shows here.</p>
              : (
                <ol className="ps-log">
                  {activity.slice(-12).map(a => <li key={a.id} className={a.kind ? `ps-log-${a.kind}` : ''}>{a.text}</li>)}
                </ol>
              )}
            {lastLine?.kind === 'work' && <span className="ps-sr" aria-live="polite">{lastLine.text}</span>}
          </section>
        </aside>
      </div>
      <AskBar talking={talking} talkUnavailable={adapter.talkUnavailable} onSend={adapter.ask} onTalk={adapter.talk} />
    </div>
  );
}

/** Sends a command to the map from anywhere in the app (Protron's actions use this). */
export function sendSun(cmd: SunCommand): void {
  window.dispatchEvent(new CustomEvent(SUN_EVENT, { detail: cmd }));
}

export const serviceName = (id: string) => serviceById(id)?.name ?? id;
