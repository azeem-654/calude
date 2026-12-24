import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import type { LiveState, LiveTab, Preview, Status, WorkItem, Workspace } from './types';
import { serviceById } from './services';
import type { Who } from '../../services/protron/actions';
import { runPaneJob, undoPane, type PanePointer, type PaneResult } from './paneAgent';
import { Glyph } from './DetailPanel';
import { SCREEN_H, SCREEN_W, screensOf } from './scene/liveSize';

/**
 * A piece of work's live view, opened on the canvas beside its workspace
 * block. The scene positions and scales this element every frame (its size
 * comes from liveSize(), one SCREEN_W × SCREEN_H pane per screen), so it pans
 * and zooms with the map.
 *
 * It shows the work's real screens side by side (WorkItem.screens): the
 * module's own page in Protected Central, the live website, the form replies,
 * a site in the customer's Chrome. Inside the app an 'app' or 'site' screen is
 * the real page, opened in the app's embed mode and scaled to fit; a host can
 * draw any screen itself with `renderScreen`. While Protron works, the screen
 * it is in is lit, its pointer sits on the field it is changing and the words
 * appear as it types. What Protron does comes in as LiveState; nothing here
 * changes data.
 */

const WORD: Record<Status, string> = { good: 'On track', watch: 'Watch', bad: 'Needs work' };
const BADGE: Record<LiveTab['kind'], string> = { app: 'In Protected Central', site: 'Live website', preview: 'Summary', chrome: 'In your Chrome' };
/**
 * The width the real page is laid out at before it is scaled into its pane: an ordinary
 * desktop's, so a module shows the whole of its screen, menus and side panels included.
 */
export const EMBED_W = 1440;
/** The narrowest desktop layout: a full-size page is only ever scaled down below this. */
const FULL_MIN_W = 1100;

/** What a screen renderer gets: the work, Protron's state on it, and helpers that show typing and the lit field. */
export interface ScreenCtx {
  workspace: Workspace;
  serviceId: string;
  item: WorkItem;
  tab: LiveTab;
  /** Protron's state on this item (null when it isn't working on it). */
  state: LiveState | null;
  /** The value, or the words Protron is typing into `key` with a caret. */
  typed: (key: string, value: string | undefined) => ReactNode;
  /** ' ps-hot' when Protron's pointer is on `key`. */
  hot: (key: string) => string;
  /** Asks Protron (quick buttons on a screen). */
  ask: (text: string) => void;
}

export interface LiveScreenProps {
  workspace: Workspace;
  serviceId: string;
  item: WorkItem;
  state: LiveState | null;
  /** Closes this view (called with its item's id). */
  onClose: (itemId: string) => void;
  /** "Fix it" and the other quick asks go to Protron as a request. */
  onAsk: (text: string) => void;
  /** Draws a screen itself; return undefined to use the built-in one (embedded page or summary). */
  renderScreen?: (ctx: ScreenCtx) => ReactNode | undefined;
  /** The view in focus (on top; what "this" means to Protron). */
  focused?: boolean;
  /** Pressed anywhere in the view: bring it to the front (called with its item's id). */
  onFocus?: (itemId: string) => void;
  /** Its top bar dragged by (dx, dy) screen pixels: the scene moves the view on the map. */
  onDrag?: (itemId: string, dx: number, dy: number) => void;
  /**
   * Pressed inside screen `pane`: the scene zooms that screen up to working size if it is too
   * small to use, and returns true when it did (that press then only zooms).
   */
  onUsePane?: (itemId: string, pane: number) => boolean;
  /** "Full size": that screen opens over the map at its real size (called with the item and screen id). */
  onFull?: (itemId: string, tabId: string) => void;
  /**
   * Protron working in this window's screens by itself (paneAgent.ts). `auto`: it starts as soon
   * as the window opens; otherwise it waits for "Hand to Protron". Absent: no hands here (the
   * preview, a login without them).
   */
  agent?: { who: Who; auto: boolean; onStep?: (text: string, kind: 'work' | 'done' | 'stop') => void };
}

function LiveScreen({ workspace, serviceId, item, state, onClose, onAsk, renderScreen, focused, onFocus, onDrag, onUsePane, onFull, agent }: LiveScreenProps) {
  const def = serviceById(serviceId);
  const mine = state && state.itemId === item.id ? state : null;
  const tabs = screensOf(item, serviceId);
  const onTab = mine?.screen ?? (mine?.cursor ? tabs[0]?.id : undefined);
  const group = useRef<HTMLDivElement>(null);
  const [ptr, setPtr] = useState<{ x: number; y: number } | null>(null);
  /*
   * Once you click inside the window it is yours to use: the wheel scrolls it, every click and
   * drag goes to its pages. Move the mouse off it and the wheel zooms the map again.
   */
  const [using, setUsing] = useState(false);
  /*
   * Who has the window: Protron (working in every screen at once, the customer watching) or the
   * customer (Take control: Protron stops at once and the screens are theirs). Hand to Protron
   * gives it back and Protron starts a fresh pass.
   */
  const [control, setControl] = useState<'protron' | 'you'>(agent?.auto ? 'protron' : 'you');
  const [pass, setPass] = useState(0);
  const frames = useRef(new Map<string, HTMLIFrameElement>());
  const [framesSeen, setFramesSeen] = useState(0);
  const [pointers, setPointers] = useState<Record<string, PanePointer | null>>({});
  const [status, setStatus] = useState<Record<string, { working: boolean; line: string }>>({});
  const undos = useRef(new Map<string, PaneResult['undo']>());
  const [canUndo, setCanUndo] = useState(false);
  const protron = !!agent && control === 'protron';
  /* one stable callback per screen (a new one each render would detach and reattach the frame every time) */
  const tabKey = screensOf(item, serviceId).map(t => t.id).join('|');
  const frameRef = useMemo(() => {
    const out: Record<string, (el: HTMLIFrameElement | null) => void> = {};
    for (const tabId of tabKey.split('|')) {
      out[tabId] = (el: HTMLIFrameElement | null) => {
        const had = frames.current.get(tabId);
        if (el && had !== el) { frames.current.set(tabId, el); setFramesSeen(n => n + 1); }
        if (!el && had) frames.current.delete(tabId);
      };
    }
    return out;
  }, [tabKey]);
  const agentRef = useRef(agent);
  useEffect(() => { agentRef.current = agent; }, [agent]);
  /* every framed screen at once, each with its own pointer */
  useEffect(() => {
    const a = agentRef.current;
    if (!protron || !a) return;
    const stop = new AbortController();
    for (const [tabId, frame] of frames.current) {
      const tab = screensOf(item, serviceId).find(t => t.id === tabId);
      if (!tab) continue;
      void runPaneJob({
        frame, workspace, item, serviceName: serviceById(serviceId)?.name ?? serviceId, tabLabel: tab.label, who: a.who, signal: stop.signal,
        onPointer: p => setPointers(m => ({ ...m, [tabId]: p })),
        onStatus: st => setStatus(m => ({ ...m, [tabId]: st })),
        onStep: a.onStep,
      }).then(r => { if (r.undo.length) { undos.current.set(tabId, [...(undos.current.get(tabId) ?? []), ...r.undo]); setCanUndo(true); } });
    }
    return () => { stop.abort(); setPointers({}); setStatus(m => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ...v, working: false }]))); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new pass when control comes back (pass) or a screen's frame arrives; the item and workspace are fixed for a window
  }, [protron, pass, framesSeen]);
  const takeControl = () => { setControl('you'); setUsing(true); };
  const handBack = () => { setUsing(false); setControl('protron'); setPass(n => n + 1); };
  const undoAll = async () => {
    for (const [tabId, list] of undos.current) { const f = frames.current.get(tabId); if (f) await undoPane(f, list); }
    undos.current.clear(); setCanUndo(false);
    setStatus(m => Object.fromEntries(Object.keys(m).map(k => [k, { working: false, line: 'Put back what was there before.' }])));
  };
  const agentWorking = Object.values(status).some(x => x.working);
  const agentLine = Object.values(status).find(x => x.working)?.line ?? Object.values(status).map(x => x.line).filter(Boolean).slice(-1)[0];
  const drag = useRef<{ x: number; y: number } | null>(null);
  /* a press that only brought a too-small screen up to size: its click is not passed on */
  const swallow = useRef(false);
  const onPaneDown = (e: RPointerEvent<HTMLElement>, pane: number) => {
    /* while Protron has the window, a press only brings it to working size: Take control is the way in */
    if (protron) { if (onUsePane?.(item.id, pane)) { swallow.current = true; e.preventDefault(); e.stopPropagation(); } return; }
    if (!using) setUsing(true);
    if (onUsePane?.(item.id, pane)) { swallow.current = true; e.preventDefault(); e.stopPropagation(); }
  };
  const onBarDown = (e: RPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onBarMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    onDrag?.(item.id, e.clientX - d.x, e.clientY - d.y);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onBarUp = () => { drag.current = null; };

  /* Protron's pointer goes to the field it is working on */
  useLayoutEffect(() => {
    const root = group.current;
    if (!root || !mine?.cursor) { setPtr(null); return; }
    const pane = onTab ? root.querySelector<HTMLElement>(`[data-screen="${CSS.escape(onTab)}"]`) : null;
    const el = (pane ?? root).querySelector<HTMLElement>(`[data-k="${CSS.escape(mine.cursor)}"]`);
    if (!el) { setPtr(null); return; }
    const a = root.getBoundingClientRect(), b = el.getBoundingClientRect(), k = a.width / Math.max(1, root.offsetWidth) || 1;
    setPtr({ x: (b.left - a.left) / k + Math.min(el.offsetWidth - 8, 60), y: (b.top - a.top) / k + el.offsetHeight * 0.6 });
  }, [mine?.cursor, mine?.typing?.text, mine?.screen, item.id, mine?.patch, onTab]);

  const typed = (key: string, value: string | undefined): ReactNode => mine?.typing?.key === key
    ? <>{mine.typing.text}<span className="ps-caret" /></>
    : value;
  const hot = (key: string) => (mine?.cursor === key ? ' ps-hot' : '');

  return (
    <div className={`ps-live${focused ? ' ps-live-focus' : ''}${using ? ' ps-live-using' : ''}`} data-using={using ? '1' : undefined} role="dialog" aria-label={`Live view: ${item.name}`}
      onPointerDownCapture={() => { if (!focused) onFocus?.(item.id); }} onPointerLeave={() => setUsing(false)}>
      <div className="ps-live-bar" onPointerDown={onBarDown} onPointerMove={onBarMove} onPointerUp={onBarUp} onPointerCancel={onBarUp} title="Drag to move">
        <span className={`ps-pill ps-${item.status}`}>{WORD[item.status]}</span>
        <span className="ps-live-title"><Glyph name={def?.icon ?? ''} size={15} /> {workspace.name} · {def?.name} · <b>{item.name}</b> <em>{item.metric}</em></span>
        <span className="ps-live-hint">{protron ? 'Protron has the mouse' : using ? 'In use · scroll and click inside' : 'Drag to move · click a screen to use it'}</span>
        <span className={`ps-live-pill${mine?.working || agentWorking ? ' ps-on' : ''}`}>{mine?.working || agentWorking ? 'Protron is working' : protron ? 'Protron is watching' : 'Live'}</span>
        {agent && (protron
          ? <button type="button" className="ps-btn ps-live-ctl" onClick={takeControl} title="Protron stops; the screens are yours">Take control</button>
          : <button type="button" className="ps-btn ps-go ps-live-ctl" onClick={handBack} title="Protron works in these screens while you watch">Hand to Protron</button>)}
        {item.status !== 'good' && !mine?.working && !agent && (
          <button type="button" className="ps-btn ps-go ps-live-fix" onClick={() => onAsk(`Fix "${item.name}" in ${workspace.name}`)}>Fix it with Protron</button>
        )}
        {onFull && <button type="button" className="ps-btn ps-live-full" onClick={() => onFull(item.id, (tabs.find(t => t.id === onTab) ?? tabs[0]).id)} title="Open at full size over the map">
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg> Full size
        </button>}
        <button type="button" className="ps-live-x" onClick={() => onClose(item.id)} aria-label="Close the live view">×</button>
      </div>
      <div className="ps-screens" ref={group} onFocusCapture={() => setUsing(true)}
        onClickCapture={e => { if (swallow.current) { swallow.current = false; e.preventDefault(); e.stopPropagation(); } }}>
        {tabs.map(tab => {
          const ctx: ScreenCtx = { workspace, serviceId, item, tab, state: mine, typed, hot, ask: onAsk };
          const own = renderScreen?.(ctx);
          const lit = onTab === tab.id && !!mine?.working;
          const framed = !own && (tab.kind === 'app' || tab.kind === 'site') && !!tab.src;
          return (
            <section key={tab.id} data-screen={tab.id} className={`ps-pane${lit ? ' ps-pane-on' : ''}`} style={{ width: SCREEN_W, height: SCREEN_H }} aria-label={tab.label}
              onPointerDownCapture={e => onPaneDown(e, tabs.indexOf(tab))}>
              <header className="ps-pane-bar" onDoubleClick={() => onFull?.(item.id, tab.id)} title={onFull ? 'Double-click to open at full size' : undefined}>
                <span className="ps-live-dots" aria-hidden="true"><i /><i /><i /></span>
                <b>{tab.label}</b>
                {tab.src && <span className="ps-pane-url">{tab.src}</span>}
                <span className={`ps-pane-badge ps-pane-${tab.kind}`}>{BADGE[tab.kind]}</span>
                {onFull && <button type="button" className="ps-pane-full" onClick={() => onFull(item.id, tab.id)} aria-label={`Open ${tab.label} at full size`}>
                  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
                </button>}
              </header>
              <div className="ps-pane-body">
                {own ?? <BuiltIn ctx={ctx} onFrame={frameRef[tab.id]} pointer={pointers[tab.id] ?? null} />}
                {framed && protron && (
                  <div className="ps-pane-shield ps-pane-protron">
                    <span>{status[tab.id]?.line ?? 'Protron is working here'}</span>
                    <button type="button" className="ps-btn" onClick={takeControl}>Take control</button>
                  </div>
                )}
                {framed && !protron && !using && (
                  <button type="button" className="ps-pane-shield" onClick={() => setUsing(true)}><span>Click to work in this screen</span></button>
                )}
              </div>
            </section>
          );
        })}
        {ptr && (
          <div className="ps-live-ptr" style={{ transform: `translate(${ptr.x}px, ${ptr.y}px)` }} aria-hidden="true">
            <svg viewBox="0 0 22 22" width="22" height="22"><path d="M2 2l17 8.5-8 2-3.5 8z" fill="#ff9a3c" stroke="#fff4e6" strokeWidth="1.5" strokeLinejoin="round" /></svg>
            <span>Protron</span>
          </div>
        )}
      </div>
      <div className="ps-live-foot" aria-live="polite">
        <Glyph name={mine?.working ? 'cycle' : 'shield'} size={14} />
        <span>{mine?.banner ?? agentLine ?? 'Nothing is sent, published or changed until you say yes. Keep talking to Protron while you watch.'}</span>
        {canUndo && <button type="button" className="ps-btn ps-live-undo" onClick={() => void undoAll()}>Undo Protron’s typing</button>}
      </div>
    </div>
  );
}

/** Redrawn only when its own work, state or focus changes, not on every caption or step elsewhere. */
export default memo(LiveScreen);

/** A screen's built-in view: the real page (embedded) for app and site screens, else the summary. */
function BuiltIn({ ctx, onFrame, pointer }: { ctx: ScreenCtx; onFrame?: (el: HTMLIFrameElement | null) => void; pointer?: PanePointer | null }) {
  const { tab } = ctx;
  if ((tab.kind === 'app' || tab.kind === 'site') && tab.src) return <Embedded src={tab.src} title={tab.label} onFrame={onFrame} pointer={pointer} />;
  return <Summary ctx={ctx} />;
}

/**
 * The real page of the app, laid out at EMBED_W and scaled into the pane.
 * Same origin, in the app's embed mode (no header or menus): what the
 * customer sees when they open it themselves, live.
 */
function Embedded({ src, title, onFrame, pointer }: { src: string; title: string; onFrame?: (el: HTMLIFrameElement | null) => void; pointer?: PanePointer | null }) {
  const k = SCREEN_W / EMBED_W, h = (SCREEN_H - 34) / k;
  const url = src + (src.includes('?') ? '&' : '?') + 'embed=1';
  return (
    <div className="ps-embed">
      <iframe ref={onFrame} title={title} src={url} loading="lazy" style={{ width: EMBED_W, height: h, transform: `scale(${k})` }} />
      {/* Protron's own pointer in this screen (paneAgent.ts), in the page's pixels scaled with it */}
      {pointer && (
        <div className="ps-live-ptr ps-pane-ptr" style={{ transform: `translate(${(pointer.x * k).toFixed(1)}px, ${(pointer.y * k).toFixed(1)}px)` }} aria-hidden="true">
          <svg viewBox="0 0 22 22" width="22" height="22"><path d="M2 2l17 8.5-8 2-3.5 8z" fill="#ff9a3c" stroke="#fff4e6" strokeWidth="1.5" strokeLinejoin="round" /></svg>
          <span>{pointer.label}</span>
        </div>
      )}
    </div>
  );
}

/**
 * One screen at its real size, filling `.ps-full` over the map: the page is laid out at the room's
 * own width (at least FULL_MIN_W, scaled down only when the room is narrower; on a phone the page's
 * own phone layout), so its text is the app's own size. Pages that are not framed (a summary, a site in Chrome) show as on the map.
 */
export function FullScreen({ ctx, renderScreen }: { ctx: ScreenCtx; renderScreen?: (ctx: ScreenCtx) => ReactNode | undefined }) {
  const own = renderScreen?.(ctx);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { tab } = ctx;
  const framed = !own && (tab.kind === 'app' || tab.kind === 'site') && !!tab.src;
  /* a phone-sized room gets the page's own phone layout at 1:1; anything wider at least the desktop layout */
  const lw = size.w < 700 ? size.w : Math.max(size.w, FULL_MIN_W), k = size.w ? size.w / lw : 1;
  return (
    <div ref={box} className="ps-full-body">
      {framed && size.w > 0
        ? <iframe title={tab.label} src={tab.src + (tab.src!.includes('?') ? '&' : '?') + 'embed=1'} style={{ width: lw, height: size.h / k, transform: k < 1 ? `scale(${k})` : undefined }} />
        : framed ? null : <div className="ps-full-own">{own ?? <Summary ctx={ctx} />}</div>}
    </div>
  );
}

/** The summary of the work: the email, the listing, the store, the page as the customer sees it. */
export function Summary({ ctx }: { ctx: ScreenCtx }) {
  const { item, state: mine, typed, hot, serviceId } = ctx;
  const def = serviceById(serviceId);
  const pv = { ...(item.preview ?? {}), ...(mine?.patch ?? {}) } as Preview | Record<string, never>;
  return (
    <div className="ps-live-main">
        <div className="ps-live-body">
          {pv.kind === 'email' && (
            <div className="ps-mail">
              <div className="ps-mail-head">
                <p><span>From</span>{pv.from}</p>
                <p data-k="subject" className={`ps-mail-subject${hot('subject')}`}><span>Subject</span>{typed('subject', pv.subject)}</p>
                {pv.preheader && <p data-k="preheader" className={hot('preheader')}><span>Preview</span>{typed('preheader', pv.preheader)}</p>}
              </div>
              <div className="ps-mail-paper">
                <h4 data-k="heading" className={hot('heading')}>{typed('heading', pv.heading)}</h4>
                {pv.ctaTop && <span data-k="cta" className={`ps-mail-cta${hot('cta')}`}>{typed('cta', pv.cta)}</span>}
                {pv.body.map((l, i) => <p key={i} data-k={`body${i}`} className={hot(`body${i}`)}>{typed(`body${i}`, l)}</p>)}
                {!pv.ctaTop && <span data-k="cta" className={`ps-mail-cta${hot('cta')}`}>{typed('cta', pv.cta)}</span>}
              </div>
            </div>
          )}
          {pv.kind === 'sms' && (
            <div className="ps-phone">
              <p className="ps-phone-to">To {pv.to}</p>
              {pv.messages.map((m, i) => <p key={i} data-k={`msg${i}`} className={`ps-bubble${hot(`msg${i}`)}`}>{typed(`msg${i}`, m)}</p>)}
            </div>
          )}
          {pv.kind === 'listing' && (
            <div className="ps-listing">
              <div className="ps-listing-photo" aria-hidden="true"><CarArt /></div>
              <div>
                <p className="ps-listing-site">{pv.site} · <span className={pv.status === 'Live' ? 'ps-good-t' : 'ps-watch-t'}>{pv.status}</span></p>
                <h4 data-k="title" className={hot('title')}>{typed('title', pv.title)}</h4>
                <p data-k="price" className={`ps-listing-price${hot('price')}`}>{typed('price', pv.price)}</p>
                <dl>{pv.fields.map(([k, v]) => <div key={k} data-k={k} className={hot(k)}><dt>{k}</dt><dd>{typed(k, v)}</dd></div>)}</dl>
              </div>
            </div>
          )}
          {pv.kind === 'store' && (
            <div className="ps-store">
              <p className="ps-listing-site">{pv.channel}</p>
              <table>
                <thead><tr><th>Product</th><th>Your price</th><th>Note</th></tr></thead>
                <tbody>{pv.rows.map((r, i) => (
                  <tr key={r.name} data-k={`row${i}`} className={hot(`row${i}`)}>
                    <td>{r.name}</td><td data-k={`price${i}`} className={hot(`price${i}`)}>{typed(`price${i}`, r.price)}</td><td className={`ps-${r.status}-t`}>{r.note}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {pv.kind === 'page' && (
            <div className="ps-page">
              <p className="ps-page-url">{pv.url}</p>
              <h4 data-k="heading" className={hot('heading')}>{typed('heading', pv.heading)}</h4>
              {pv.sections.map((t, i) => <div key={i} data-k={`sec${i}`} className={`ps-page-sec${hot(`sec${i}`)}`}>{typed(`sec${i}`, t)}</div>)}
            </div>
          )}
          {pv.kind === 'schedule' && (
            <div className="ps-sched">
              <h4>{pv.title}</h4>
              <div className="ps-sched-days">{pv.days.map(d => (
                <div key={d.day}><b>{d.day}</b><i style={{ height: `${(d.booked / Math.max(1, d.slots)) * 100}%` }} /><span>{d.booked}/{d.slots}</span></div>
              ))}</div>
            </div>
          )}
          {pv.kind === 'video' && (
            <div className="ps-video">
              <div className={`ps-video-frame ps-video-${pv.format === '9:16' ? 'tall' : 'wide'}`}>
                <p data-k="hook" className={`ps-video-hook${hot('hook')}`}>{typed('hook', pv.hook)}</p>
                <p className="ps-video-cap">{pv.scenes[0]}</p>
              </div>
              <ol className="ps-video-scenes">{pv.scenes.map((t, i) => <li key={i} data-k={`scene${i}`} className={hot(`scene${i}`)}>{typed(`scene${i}`, t)}</li>)}</ol>
            </div>
          )}
          {!item.preview && (
            <div className="ps-live-none">
              <p className="ps-big">{item.metric}</p>
              <p>{WORD[item.status]}. The full screen opens in {def?.name}.</p>
            </div>
          )}
        </div>
        <aside className="ps-live-side">
          <p className="ps-live-metric">{item.metric}</p>
          {item.stats?.map(s => <p key={s.label} className="ps-live-stat"><span>{s.label}</span><b>{s.value}</b></p>)}
        </aside>
      </div>
  );
}

export function CarArt() {
  return (
    <svg viewBox="0 0 160 100" width="100%" height="100%">
      <defs><linearGradient id="ps-car-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#dfeaf0" /><stop offset="1" stopColor="#b8c9d2" /></linearGradient></defs>
      <rect width="160" height="100" fill="url(#ps-car-sky)" />
      <rect y="70" width="160" height="30" fill="#59646b" />
      <path d="M22 66l10-18c3-5 8-8 14-8h46c6 0 11 3 14 8l12 18z" fill="#2d5d8c" />
      <rect x="16" y="60" width="128" height="14" rx="7" fill="#2d5d8c" />
      <path d="M48 44h20v14H40zM74 44h18l8 14H74z" fill="#cfe7ef" opacity=".85" />
      <circle cx="44" cy="76" r="10" fill="#1a1d20" /><circle cx="44" cy="76" r="4" fill="#9aa4ad" />
      <circle cx="118" cy="76" r="10" fill="#1a1d20" /><circle cx="118" cy="76" r="4" fill="#9aa4ad" />
      <rect x="70" y="66" width="20" height="5" rx="1" fill="#e8e2d8" opacity=".6" />
    </svg>
  );
}
