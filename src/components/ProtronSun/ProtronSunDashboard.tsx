import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { LiveState, Network, SceneEvent, SunCommand } from './types';
import { SUN_EVENT } from './types';
import { CORE_PX, ProtronScene, type Places } from './scene/Scene';
import { liveSize, screensOf } from './scene/liveSize';
import LiveScreen, { FullScreen, type ScreenCtx } from './LiveScreen';
import DetailPanel, { Glyph, type PanelFocus } from './DetailPanel';
import AskBar from './AskBar';
import { serviceById } from './services';
import type { Who } from '../../services/protron/actions';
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
  /** Who Protron works for: given, Protron can work in the map's windows itself (paneAgent.ts). The preview leaves it out. */
  who?: Who;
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
  /** Where to keep the places workspaces are moved to, in this browser (one per account). Unset, they last for the visit. */
  placesKey?: string;
  /** Draws a live screen itself (the preview's stand-ins); undefined uses the real embedded page. */
  renderScreen?: (ctx: ScreenCtx) => ReactNode | undefined;
}

export default function ProtronSunDashboard({ adapter, talking, caption, activity, card, tools, version = 0, network, onLiveChange, coreOrb, placesKey, renderScreen }: ProtronSunDashboardProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ProtronScene | null>(null);
  const [net, setNet] = useState<Network | null>(network ?? null);
  const [error, setError] = useState('');
  const layer = useRef<HTMLDivElement>(null);
  const coreEl = useRef<HTMLDivElement>(null);
  const moveEl = useRef<HTMLDivElement>(null);
  const askRef = useRef<HTMLDivElement>(null);
  /* the workspace the move arrows are around */
  const [pick, setPick] = useState<{ name: string; moved: boolean } | null>(null);
  /* The details drawer floats over the map's right edge. Closed to begin with, so the map has the
     whole stage; it opens when you pick a service, a workspace or a piece of work. */
  const [panel, setPanel] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  /*
   * Protron at work: it opens the pieces of work that need it (up to three at once) and works in
   * every screen of every open window at the same time; each window has Take control. Remembered
   * per viewer; off, windows open in the customer's hands and Protron waits to be handed one.
   */
  const canWork = !!adapter.who && adapter.who.hands !== false;
  const [auto, setAuto] = useState(() => { try { return localStorage.getItem('ps-protron-at-work') !== '0'; } catch { return true; } });
  const toggleAuto = () => setAuto(v => { try { localStorage.setItem('ps-protron-at-work', v ? '0' : '1'); } catch { /* private window: for this visit only */ } return !v; });
  const [ownLog, setOwnLog] = useState<ActivityLine[]>([]);
  const logSeq = useRef(0);
  const onAgentStep = useCallback((text: string, kind: 'work' | 'done' | 'stop') => setOwnLog(l => [...l.slice(-30), { id: ++logSeq.current, text, kind }]), []);
  const agent = useMemo(() => (canWork && adapter.who ? { who: adapter.who, auto, onStep: onAgentStep } : undefined), [canWork, adapter.who, auto, onAgentStep]);
  /* One screen of a live view at its real size over the map ("Full size"), or none. */
  const [full, setFull] = useState<{ item: string; tab: string } | null>(null);
  const fullRef = useRef(full);
  useEffect(() => { fullRef.current = full; }, [full]);
  const stageRef = useRef<HTMLElement>(null);
  /* on a narrow screen the page scrolls (the drawer sits under the map): bring the full-size view to the top */
  useEffect(() => {
    if (!full) return;
    const el = document.querySelector<HTMLElement>('.ps-main > .ps-full');
    if (el && (stageRef.current?.clientWidth ?? 1000) < 900) el.scrollIntoView({ block: 'start' });
  }, [full]);
  const topRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const capRef = useRef<HTMLDivElement>(null);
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
      if (e.type === 'live') {
        setLives(l => l.some(x => x.item === e.itemId) ? l : [...l, { ws: e.workspaceId, item: e.itemId }]);
        /* a phone-sized map shows a window too small to read or use: the work opens at full size straight away */
        if ((stageRef.current?.clientWidth ?? 1000) < 600) setFull({ item: e.itemId, tab: '' });
      }
      else if (e.type === 'liveClosed') { setLives(l => l.filter(x => x.item !== e.itemId)); setLiveStates(m => { const n = { ...m }; delete n[e.itemId]; return n; }); }
      else if (e.type === 'liveFocus') setFocusItem(e.itemId);
      else if (e.type === 'selectService') { setFocus(e.serviceId ? { kind: 'service', serviceId: e.serviceId } : { kind: 'network' }); if (e.serviceId) setPanel(true); }
      else if (e.type === 'selectGroup') { setFocus({ kind: 'group', workspaceId: e.workspaceId, serviceId: e.serviceId }); setPanel(true); }
      /* a piece of work opens its own window with its own numbers: the drawer stays as it was, so the window gets the room */
      else if (e.type === 'selectItem') setFocus({ kind: 'item', workspaceId: e.workspaceId, serviceId: e.serviceId, itemId: e.itemId });
      else if (e.type === 'hover') setHover(e.label);
      else if (e.type === 'pick') setPick(e.workspaceId ? { name: e.name, moved: e.moved } : null);
      else if (e.type === 'moved' && placesKey) { try { localStorage.setItem(placesKey, JSON.stringify(e.places)); } catch { /* private window: for this visit only */ } }
    };
    let s: ProtronScene;
    try { s = new ProtronScene(canvas.current, { onEvent, reducedMotion: calm, liveLayer: layer.current, coreEl: coreEl.current, moveEl: moveEl.current, places: savedPlaces(placesKey) }); }
    catch { setError('This browser cannot draw the map. Reports still show everything.'); return; }
    scene.current = s;
    return () => { s.destroy(); scene.current = null; };
  }, [calm, placesKey]);

  /* the data */
  useEffect(() => {
    if (network) { setNet(network); return; }
    let live = true;
    adapter.load().then(n => { if (live) { setNet(n); setError(''); } }).catch(() => { if (live) setError('Could not load your workspaces just now.'); });
    return () => { live = false; };
  }, [adapter, version, network]);
  useEffect(() => { if (net) scene.current?.setNetwork(net); }, [net]);

  /* Protron opens what needs it: work that needs fixing first, then work waiting on it, up to three
     windows, once per load (a window the customer closes is not reopened). Not on a phone-sized map,
     where each would open full screen. */
  const autoOpened = useRef(new Set<string>());
  useEffect(() => {
    if (!net || !auto || !canWork || (stageRef.current?.clientWidth ?? 0) < 600) return;
    const rank = { bad: 0, watch: 1, good: 2 } as const;
    const todo = net.workspaces.flatMap(w => w.groups.flatMap(g => g.items
      .filter(i => i.status !== 'good' && screensOf(i, g.service).some(t => t.kind === 'app'))
      .map(i => ({ w: w.id, i })))).sort((a, b) => rank[a.i.status] - rank[b.i.status]);
    const pick = todo.filter(t => !autoOpened.current.has(t.i.id)).slice(0, Math.max(0, 3 - autoOpened.current.size));
    const t = window.setTimeout(() => {
      for (const p of pick) { autoOpened.current.add(p.i.id); scene.current?.command({ type: 'openLive', workspaceId: p.w, itemId: p.i.id }); }
    }, 1600);
    return () => window.clearTimeout(t);
  }, [net, auto, canWork]);

  /* Protron's voice moves the sun's rays */
  useEffect(() => adapter.onLevel?.(v => scene.current?.setVoiceLevel(v)), [adapter]);

  /* commands from Protron (sunActions.ts) and the host */
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<SunCommand>).detail;
      if (!d) return;
      if (d.type === 'liveState') setLiveStates(m => d.state ? { ...m, [d.state.itemId]: d.state } : {});
      /* Escape inside a full-size page comes here too: it closes the full size first */
      else if (d.type === 'back' && fullRef.current) setFull(null);
      else scene.current?.command(d);
    };
    window.addEventListener(SUN_EVENT, on);
    /* Escape with nothing focused (after a toolbar press, or the mouse left a
       view): the canvas only hears keys while it has focus. */
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      /* an arrow key moves the workspace pointed at, whether the map, an arrow button or nothing has the focus */
      const on = document.activeElement;
      if (e.key.startsWith('Arrow') && (!on || on === document.body || moveEl.current?.contains(on)) && !fullRef.current) { scene.current?.onKey(e); return; }
      if (e.key !== 'Escape') return;
      if (fullRef.current) { setFull(null); return; }
      if (document.activeElement === document.body || !document.activeElement) scene.current?.back();
    };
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

  /*
   * What the floating controls cover, told to the scene so it frames work in the free part of the
   * stage: below the toolbar (a window's top bar must stay draggable), left of the details drawer,
   * above the caption and the ask bar, right of the app's icon rail (the toolbar starts clear of it).
   */
  useEffect(() => {
    const st = stageRef.current;
    if (!st) return;
    const measure = () => {
      const sr = st.getBoundingClientRect();
      const top = topRef.current ? topRef.current.getBoundingClientRect().bottom - sr.top + 12 : 0;
      const side = sideRef.current;
      const floating = !!side && !side.hidden && getComputedStyle(side).position === 'absolute';
      const right = floating && side ? sr.right - side.getBoundingClientRect().left + 12 : 0;
      /* the caption where there is one (a narrow window has none), else the ask bar */
      const foot = [capRef.current, askRef.current].map(el => el?.getBoundingClientRect()).filter((r): r is DOMRect => !!r && r.height > 0);
      const bottom = foot.length ? sr.bottom - Math.min(...foot.map(r => r.top)) + 8 : 0;
      const left = topRef.current ? topRef.current.getBoundingClientRect().left - sr.left - 12 : 0;
      scene.current?.setInsets({ top: Math.max(0, top), right: Math.max(0, right), bottom: Math.max(0, Math.min(bottom, 180)), left: Math.max(0, left) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    for (const el of [st, topRef.current, sideRef.current, capRef.current, askRef.current]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [panel, net]);

  const onFocus = useCallback((f: PanelFocus) => {
    setFocus(f);
    if (f.kind === 'item') scene.current?.command({ type: 'focusWorkspace', workspaceId: f.workspaceId, serviceId: f.serviceId, itemId: f.itemId });
    else if (f.kind === 'group') scene.current?.command({ type: 'focusWorkspace', workspaceId: f.workspaceId, serviceId: f.serviceId });
    else if (f.kind === 'service') scene.current?.command({ type: 'focusService', serviceId: f.serviceId });
    else scene.current?.command({ type: 'overview' });
  }, []);

  const lastOwn = ownLog[ownLog.length - 1];
  const lastLine = lastOwn?.kind === 'work' ? lastOwn : activity[activity.length - 1];
  /* stable handlers, so a view only redraws when its own work or state changes */
  const onViewFocus = useCallback((id: string) => scene.current?.focusLive(id), []);
  const onViewDrag = useCallback((id: string, dx: number, dy: number) => scene.current?.moveLive(id, dx, dy), []);
  const onUsePane = useCallback((id: string, pane: number) => scene.current?.focusPane(id, pane) ?? false, []);
  const onViewClose = useCallback((id: string) => { if (fullRef.current?.item === id) setFull(null); scene.current?.command({ type: 'closeLive', itemId: id }); }, []);
  const onViewFull = useCallback((id: string, tab: string) => setFull({ item: id, tab }), []);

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

  const fullLive = full ? lives.find(l => l.item === full.item) : undefined;
  const fullF = fullLive ? lookup(fullLive) : null;
  const fullTabs = fullF ? screensOf(fullF.it, fullF.g.service) : [];
  const fullTab = fullTabs.find(t => t.id === full?.tab) ?? fullTabs[0];
  const noop = () => undefined, plain = () => '';

  return (
    /* Always the night sky: `data-noinvert` keeps the app's dark mode (which inverts the whole
       page, index.css) from turning it pale and Protron's orb into a negative. */
    <div className={`ps-root${calm ? ' ps-calm' : ''}${panel ? ' ps-panel-open' : ''}`} data-noinvert="">
      <div className="ps-main">
        <section ref={stageRef} className="ps-stage" aria-label="Protron and your business workspaces">
          <div className="ps-tilt">
            <canvas ref={canvas} tabIndex={0} aria-label="Map of your business workspaces around Protron. Drag to move, scroll or pinch to zoom. Drag a workspace, or point at it and use the arrow keys, to move it. Click a piece of work to open its live screens (several can stay open; drag one by its top bar), Escape to close the one in focus." />
            <div ref={coreEl} className="ps-core-host" style={{ width: CORE_PX, height: CORE_PX }} aria-hidden="true">
              {coreOrb ?? <span className="ps-core-plain" />}
            </div>
            <div ref={moveEl} className="ps-move" role="group" aria-label={pick ? `Move ${pick.name}` : 'Move'} style={{ display: 'none' }}>
              {MOVES.map(m => (
                <button key={m.way} type="button" className={`ps-mv-${m.way}`} onClick={() => scene.current?.nudge(m.dx, m.dy)} aria-label={`Move ${pick?.name ?? 'the workspace'} ${m.way}`} title={`Move ${m.way} (or drag it)`}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={m.d} /></svg>
                </button>
              ))}
              {pick?.moved && <button type="button" className="ps-mv-home" onClick={() => scene.current?.putBack()}>Put back</button>}
            </div>
            <div ref={layer} className="ps-live-layer">
              {lives.map(l => {
                const f = lookup(l);
                if (!f) return null;
                const box = liveSize(screensOf(f.it, f.g.service).length);
                return (
                  <div key={l.item} data-live-item={l.item} className="ps-live-host" style={{ width: box.w, height: box.h, display: 'none' }}>
                    <LiveScreen workspace={f.w} serviceId={f.g.service} item={f.it} state={liveStates[l.item] ?? null} renderScreen={renderScreen}
                      focused={l.item === focusItem} onFocus={onViewFocus} onDrag={onViewDrag} onUsePane={onUsePane} onAsk={adapter.ask} onClose={onViewClose} onFull={onViewFull} agent={agent} />
                  </div>
                );
              })}
            </div>
          </div>
          {error && <p className="ps-error">{error}</p>}

          <div ref={topRef} className="ps-top">
            <nav className="ps-tools" aria-label="Map controls">
              <button type="button" className="ps-tool ps-tool-home" onClick={() => scene.current?.command({ type: 'overview' })} title="Show every business workspace">
                <Glyph name="sun" size={16} /><span>All workspaces</span>
              </button>
              <div className="ps-find">
                <Glyph name="search" size={15} />
                <input type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Find a workspace" aria-label="Find a workspace"
                  onKeyDown={e => { if (e.key === 'Enter' && found[0]) goTo(found[0].id); if (e.key === 'Escape') setFind(''); }} />
                {found.length > 0 && (
                  <ul className="ps-find-list">{found.map(w => <li key={w.id}><button type="button" onClick={() => goTo(w.id)}><b>{w.name}</b><span>{w.kind}</span></button></li>)}</ul>
                )}
              </div>
              {live && liveItem && (
                <button type="button" className="ps-crumb" onClick={() => scene.current?.fitView()} title="Frame this piece of work">
                  <i className={`ps-dot ps-${liveItem.status}`} /><span>{liveWs?.name}</span><b>{liveItem.name}</b>
                </button>
              )}
            </nav>
            <div className="ps-tools ps-tools-end">
              {lives.length > 1 && <button type="button" className="ps-tool" onClick={() => scene.current?.command({ type: 'closeAllLive' })}>Close {lives.length} screens</button>}
              {canWork && (
                <button type="button" className={`ps-tool ps-auto${auto ? ' ps-on' : ''}`} onClick={toggleAuto} aria-pressed={auto}
                  title={auto ? 'Protron opens what needs work and works in every open screen. Press to stop it starting by itself.' : 'Protron waits until you hand it a window. Press to let it start by itself.'}>
                  <i className="ps-auto-dot" /><span>{auto ? 'Protron at work' : 'Protron waiting'}</span>
                </button>
              )}
              {tools}
              <button type="button" className={`ps-tool ps-panel-btn${panel ? ' ps-on' : ''}`} onClick={() => setPanel(p => !p)} aria-pressed={panel} title={panel ? 'Hide details' : 'Show details'}>
                <Glyph name="panel" size={16} /><span>Details</span>
              </button>
            </div>
          </div>

          <div className="ps-zoom" role="group" aria-label="Zoom">
            <button type="button" onClick={() => scene.current?.zoomBy(1.3)} aria-label="Zoom in" title="Zoom in (+)">+</button>
            <button type="button" onClick={() => scene.current?.zoomBy(1 / 1.3)} aria-label="Zoom out" title="Zoom out (−)">−</button>
            <button type="button" onClick={() => scene.current?.fitView()} aria-label="Fit to screen" title="Fit (0)"><Glyph name="fit" size={16} /></button>
          </div>

          <div className="ps-keybox">
            <button type="button" className="ps-key-btn" onClick={() => setKeyOpen(o => !o)} aria-expanded={keyOpen}>{keyOpen ? 'Hide key' : 'Key'}</button>
            {keyOpen && (
              <div className="ps-legend" role="note">
                <span><i className="ps-l-sun" />Protron, at the centre</span>
                <span><i className="ps-l-svc" />Services, on the ring</span>
                <span><i className="ps-l-ws" />Business workspaces and their work</span>
                <span><i className="ps-l-flow" />Data flowing in</span>
                <p>Drag the map to look around · drag a workspace to move it · scroll or pinch to zoom · click a piece of work to see its real screens · Esc to go back</p>
              </div>
            )}
          </div>
          {net?.sample && <span className="ps-sample">Sample network</span>}
          <div ref={capRef} className={`ps-caption${inView ? ' ps-caption-dim' : ''}${lives.length ? ' ps-caption-off' : ''}`} aria-live="polite">
            {lastLine?.kind === 'work' && <p className="ps-step"><Glyph name="cycle" size={13} /> {lastLine.text}</p>}
            {caption?.you && <p className="ps-you">{caption.you}</p>}
            <p className="ps-said">{caption?.protron ?? (hover ? hover : live && liveItem ? `${liveItem.name}: tell me what to change, I'll do it while you watch.` : 'Talk to me, or type what you need. I work while we talk.')}</p>
          </div>

        </section>
        <aside ref={sideRef} className="ps-side" hidden={!panel} aria-label="Details">
          <div className="ps-side-head">
            <b>Details</b>
            <button type="button" className="ps-live-x" onClick={() => setPanel(false)} aria-label="Hide details">×</button>
          </div>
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
            {ownLog.length > 0 && (
              <>
                <p className="ps-sub"><Glyph name="pointer" size={15} /> In the open windows</p>
                <ol className="ps-log">{ownLog.slice(-10).map(a => <li key={a.id} className={a.kind ? `ps-log-${a.kind}` : ''}>{a.text}</li>)}</ol>
              </>
            )}
          </section>
        </aside>
          {fullF && fullTab && (
          <div className="ps-full" role="dialog" aria-label={`${fullTab.label}, full size`}>
            <header className="ps-full-bar">
              <button type="button" className="ps-tool" onClick={() => setFull(null)}><span aria-hidden="true">←</span> Back to the map</button>
              <span className="ps-full-title"><i className={`ps-dot ps-${fullF.it.status}`} />{fullF.w.name} · <b>{fullF.it.name}</b></span>
              <div className="ps-full-tabs" role="tablist">
                {fullTabs.map(t => <button key={t.id} type="button" role="tab" aria-selected={t.id === fullTab.id} className={t.id === fullTab.id ? 'ps-on' : ''} onClick={() => setFull({ item: fullF.it.id, tab: t.id })}>{t.label}</button>)}
              </div>
              <button type="button" className="ps-live-x" onClick={() => setFull(null)} aria-label="Close full size">×</button>
            </header>
            <FullScreen key={`${fullF.it.id}-${fullTab.id}`} renderScreen={renderScreen}
              ctx={{ workspace: fullF.w, serviceId: fullF.g.service, item: fullF.it, tab: fullTab, state: liveStates[fullF.it.id] ?? null, typed: (_k, v) => v, hot: plain, ask: adapter.ask ?? noop }} />
          </div>
        )}
      </div>
      <div ref={askRef} className="ps-ask-wrap"><AskBar talking={talking} talkUnavailable={adapter.talkUnavailable} onSend={adapter.ask} onTalk={adapter.talk} /></div>
    </div>
  );
}

const MOVES = [
  { way: 'up', dx: 0, dy: -1, d: 'M12 19V5M5 12l7-7 7 7' }, { way: 'down', dx: 0, dy: 1, d: 'M12 5v14M5 12l7 7 7-7' },
  { way: 'left', dx: -1, dy: 0, d: 'M19 12H5M12 5l-7 7 7 7' }, { way: 'right', dx: 1, dy: 0, d: 'M5 12h14M12 5l7 7-7 7' },
] as const;

/** Where workspaces were put last time, or none. Anything that is not a place is left out. */
function savedPlaces(key?: string): Places {
  if (!key) return {};
  try {
    const v = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, { x?: unknown; y?: unknown }>;
    return Object.fromEntries(Object.entries(v).filter(([, p]) => Number.isFinite(p?.x) && Number.isFinite(p?.y))) as Places;
  } catch { return {}; }
}

/** Sends a command to the map from anywhere in the app (Protron's actions use this). */
export function sendSun(cmd: SunCommand): void {
  window.dispatchEvent(new CustomEvent(SUN_EVENT, { detail: cmd }));
}

export const serviceName = (id: string) => serviceById(id)?.name ?? id;
