/**
 * The Protron sun dashboard's canvas: one endless, zoomable surface.
 *
 *   Centre     Protron's sun (abilities on a ring around it), then a spoke for
 *              each built-in service: status segments, health %, a capsule for
 *              its week's volume, and the service's glass orb and name.
 *   Outside    every business workspace as a work block, already open: its orb
 *              (tied to the sun by a string with data flowing in), a card per
 *              service it uses (each linked to that service's orb), and every
 *              piece of work fanned out from its card with its number and status.
 *   Live       clicking a piece of work opens its live screen beside the block:
 *              a DOM window (LiveScreen.tsx) that this scene positions on the
 *              canvas every frame, so it pans and zooms with the map.
 *
 * Framework-free (React only hosts it): it draws what Network says, sends
 * SceneEvents up and takes SunCommands from Protron. A number the server sends
 * as null is left off, never invented.
 */
import type { Network, SceneEvent, ServiceStat, SunCommand, WorkItem, Workspace } from '../types';
import { SERVICES, serviceById } from '../services';
import { iconPath } from '../icons';
import { DISPLAY, PAL, STATUS_COLOR, chip, fit, glow, icon, orb, orbSprite, rrect, statusBar, text, type Ctx } from './paint';
import { LIVE_HEAD, SCREEN_GAP, SCREEN_H, SCREEN_W, liveSize, screensOf } from './liveSize';

interface Cam { x: number; y: number; z: number }
type HitKind = 'ws' | 'service' | 'core' | 'card' | 'item';
interface Hit { x: number; y: number; w: number; h: number; kind: HitKind; id: string; ws?: string; label: string }

const ABILITIES: [string, string][] = [
  ['mic', 'Talks live'], ['eye', 'Sees your screen'], ['pointer', 'Works the app'], ['check', 'Asks before sending'],
  ['pulse', 'Watches results'], ['cycle', 'Re-optimises'], ['browser', 'Works in Chrome'], ['shield', 'Keeps a record'],
];

/* Centre geometry, world units. */
/* Protron's centre is the AI bloom, drawn large: it is the logo the whole map turns around. */
const CORE = 112, ABIL = 178, FRAME = 218, RB = 440;
/* Work block geometry (local to the block's orb, mirrored on the left half). */
const ORB_R = 46, CARD_IN = 150, CARD_W = 250, CARD_H = 64, ROW = 46, GROUP_GAP = 26, DOT_X = 520, TEXT_W = 290, FRAME_IN = 110, FRAME_OUT = 860, MAX_ROWS = 8;
/*
 * How far the work blocks keep from the services ring, and from each other. Generous on purpose:
 * zoomed right out a block is a few dozen pixels wide while its name keeps a readable size, so the
 * empty space between blocks is where the names go. 160 let names run into the next block.
 */
const CLEAR = 980, BLOCK_GAP = 440;
/** Room kept around a live view when it opens, from other views and from the blocks. */
const VIEW_GAP = 90, BLOCK_PAD = 120;
/** Between the screens of one workspace, which open in one column (stack). */
const STACK_GAP = 46;
/** Pointer travel (px) before a press on a workspace becomes a drag, not a click. */
const DRAG_PX = 6;
const ARROWS: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
/** The size Protron's orb element is laid out at (CSS px); the scene scales it. */
export const CORE_PX = CORE * 2;

/** A service on the ring. `a` is where it is this frame: its place (`base`) plus how far the orbit has turned. */
interface SunSvc { s: ServiceStat; a: number; base: number; users: number; health: number | null }
interface BRow { item: WorkItem; x: number; y: number }
interface BCard { svc: string; x: number; y: number; n: number; rows: BRow[]; more: number }
interface Block { w: Workspace; s: 1 | -1; ox: number; oy: number; cards: BCard[]; x0: number; y0: number; x1: number; y1: number }
/** An open live view: where it hangs (its item), the free spot it was given when it opened (bx, by), and how far it has been dragged. */
interface LiveView { ws: string; item: string; bx: number; by: number; dx: number; dy: number }
interface Layout { svc: SunSvc[]; ro: number; maxVol: number; blocks: Block[]; extent: number; box: [number, number, number, number] }

export type Places = Record<string, { x: number; y: number }>;

export interface SceneOptions {
  onEvent: (e: SceneEvent) => void;
  reducedMotion?: boolean;
  /**
   * The layer holding the open live views' elements (each `[data-live-item="<item id>"]`):
   * the scene moves and scales every one to sit on the canvas, so they pan and zoom with the map.
   */
  liveLayer?: HTMLElement | null;
  /** Protron's orb element (the app's own moving orb): the scene keeps it on the centre, sized by zoom and voice. */
  coreEl?: HTMLElement | null;
  /** The four move arrows' box: the scene keeps it around the workspace that is picked. */
  moveEl?: HTMLElement | null;
  /** Where workspaces were put by hand (the middle of each, world units). The rest take their place on the orbit. */
  places?: Places;
}

export class ProtronScene {
  private cv: HTMLCanvasElement;
  private c: Ctx;
  private opts: SceneOptions;
  private net: Network = { workspaces: [], services: [], updatedAt: '' };
  private W = 800; private H = 600; private dpr = 1;
  private cam: Cam = { x: 0, y: 0, z: 0.3 };
  private camT: Cam | null = null;
  private L: Layout | null = null;
  private selService = '';
  private selCard = new Map<string, string>();
  private lives: LiveView[] = [];
  private focusItem: string | null = null;
  private hoverHit: Hit | null = null;
  private hits: Hit[] = [];
  private flows = new Map<string, number[]>();
  private born = new Map<string, number>();
  private working = false; private listening = false;
  private level = 0; private levelT = 0;
  private rot = 0; private t0 = performance.now(); private last = this.t0;
  private ptr = { x: 0, y: 0, tx: 0, ty: 0, on: false };
  private raf = 0;
  private ro: ResizeObserver;
  private places: Places;
  /** The workspace the arrows are around: the last one pointed at, dragged or opened. */
  private pick = '';
  /** A workspace being dragged: held from the press, moving once the pointer has gone DRAG_PX. */
  private held: { id: string; on: boolean; fx: number; fy: number } | null = null;
  private nameBox = new Map<string, [number, number, number, number]>();
  private pts = new Map<number, { x: number; y: number }>();
  private moved = 0; private pinch = 0;
  private dust: [number, number, number][] = [];
  private calm: boolean;
  /**
   * How far the services' orbit has turned. It turns slowly (about once in nine minutes) so the
   * ring reads as Protected Central's services circling Protron; it holds still while a service
   * is pointed at or picked (so it can be clicked) and never moves with reduced motion.
   */
  private orbit = 0;
  /** Screen pixels covered by the map's own controls (toolbar, side panel, ask caption): framing keeps clear of them. */
  private ins = { top: 0, right: 0, bottom: 0, left: 0 };
  /** Text placed this frame (screen rects), so no label is drawn over another or over a block. */
  private placed: [number, number, number, number][] = [];
  private blockBoxes: [number, number, number, number][] = [];

  constructor(canvas: HTMLCanvasElement, opts: SceneOptions) {
    this.cv = canvas;
    const c = canvas.getContext('2d');
    if (!c) throw new Error('Canvas 2D is not available');
    this.c = c;
    this.opts = opts;
    this.calm = !!opts.reducedMotion;
    this.places = { ...(opts.places ?? {}) };
    let s = 7;
    const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 700; i++) this.dust.push([(r() - 0.5) * 9000, (r() - 0.5) * 9000, r()]);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement ?? canvas);
    this.resize();
    this.bind();
    this.raf = requestAnimationFrame(t => this.frame(t));
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.unbind();
  }

  setLiveLayer(el: HTMLElement | null): void { this.opts.liveLayer = el; }

  /**
   * The parts of the stage the map's controls cover. Fit, a workspace, a live view and a screen
   * brought up to working size are framed in what is left, so a window's top bar never opens under
   * the toolbar (it could not be dragged from there) and nothing hides behind the side panel.
   */
  setInsets(i: { top?: number; right?: number; bottom?: number; left?: number }): void {
    const n = { top: i.top ?? 0, right: i.right ?? 0, bottom: i.bottom ?? 0, left: i.left ?? 0 };
    const o = this.ins;
    if (n.top === o.top && n.right === o.right && n.bottom === o.bottom && n.left === o.left) return;
    this.ins = n;
    /* keep what was framed in the middle of the free part: the drawer opening slides the map aside rather than covering it */
    if (!this.L) return;
    const to = this.camT ?? { ...this.cam };
    to.x -= ((n.left - o.left) - (n.right - o.right)) / (2 * to.z);
    to.y -= ((n.top - o.top) - (n.bottom - o.bottom)) / (2 * to.z);
    this.fly(to);
  }

  /** The live view in focus (the last one opened, clicked or dragged). */
  private get live(): LiveView | null { return this.lives.find(v => v.item === this.focusItem) ?? this.lives[this.lives.length - 1] ?? null; }

  /** Brings a live view to the front and makes it what "this" means to Protron. */
  focusLive(itemId: string): void {
    const i = this.lives.findIndex(v => v.item === itemId);
    if (i < 0) return;
    const [v] = this.lives.splice(i, 1);
    this.lives.push(v);
    if (this.focusItem !== itemId) { this.focusItem = itemId; this.opts.onEvent({ type: 'liveFocus', itemId }); }
  }

  /** Drags a live view by its title bar: (dx, dy) in screen pixels. */
  moveLive(itemId: string, dx: number, dy: number): void {
    const v = this.lives.find(x => x.item === itemId);
    if (!v) return;
    v.dx += dx / this.cam.z; v.dy += dy / this.cam.z;
  }

  /**
   * Brings one screen of a live view up to working size (about 1:1) when it is too small to use,
   * keeping it whole on the stage. Returns true when it had to zoom, so the click that asked for
   * it only zooms and doesn't also press whatever was under the pointer.
   */
  focusPane(itemId: string, pane: number): boolean {
    const v = this.lives.find(x => x.item === itemId), b = v ? this.blockOf(v.ws) : undefined, r = b && v ? this.liveRect(b, v) : null;
    if (!r) return false;
    const x0 = r.x + 16 + pane * (SCREEN_W + SCREEN_GAP), y0 = r.y + LIVE_HEAD + 14;
    /* room above for the window bar and the map toolbar */
    /* the window's own top bar stays in the frame, below the map's toolbar, so it can still be dragged */
    const to = this.frameBox(x0, y0 - LIVE_HEAD - 24, x0 + SCREEN_W, y0 + SCREEN_H + 30, 1.15);
    const cam = this.camT ?? this.cam, I = this.ins;
    const onStage = this.sx(cam, x0) >= I.left - 2 && this.sx(cam, x0 + SCREEN_W) <= this.W - I.right + 2 && this.sy(cam, y0 - LIVE_HEAD) >= I.top - 2 && this.sy(cam, y0 + SCREEN_H) <= this.H - I.bottom + 2;
    /* already at (or flying to) working size and in view: the click goes through */
    if (cam.z >= Math.min(0.8, to.z * 0.97) && onStage) return false;
    this.fly(to);
    return true;
  }

  /** A wheel over a live view zooms the map, so the views zoom with it. (x, y) relative to the canvas. */
  wheelAt(x: number, y: number, deltaY: number): void { this.camT = null; this.zoomAt(x, y, Math.exp(-deltaY * 0.0015)); }

  /** The open live views, in stacking order (last is on top). */
  openLives(): { workspaceId: string; itemId: string }[] { return this.lives.map(v => ({ workspaceId: v.ws, itemId: v.item })); }

  /* ── data ─────────────────────────────────────────────────────────── */

  setNetwork(net: Network): void {
    const first = !this.net.workspaces.length;
    const now = (performance.now() - this.t0) / 1000;
    for (const w of net.workspaces) if (!this.born.has(w.id)) this.born.set(w.id, first ? -99 : now);
    this.net = net;
    this.L = this.layout();
    if (first) this.cam = this.fitAll();
  }

  setVoiceLevel(v: number): void { this.levelT = Math.max(0, Math.min(1, v)); }

  command(cmd: SunCommand): void {
    switch (cmd.type) {
      case 'overview': this.selService = ''; this.fly(this.fitAll()); this.opts.onEvent({ type: 'selectService', serviceId: null }); break;
      case 'working': this.working = cmd.on; if (!cmd.on) this.ptr.on = false; break;
      case 'listening': this.listening = cmd.on; break;
      case 'closeLive': this.closeLive(cmd.itemId); break;
      case 'closeAllLive': for (const v of [...this.lives]) this.closeLive(v.item, false); break;
      case 'back': this.back(); break;
      case 'liveState': break; /* the live screen's own business (React) */
      case 'openLive': this.openLive(cmd.workspaceId, cmd.itemId); break;
      case 'focusService': {
        this.selService = cmd.serviceId;
        const s = this.L?.svc.find(x => x.s.id === cmd.serviceId);
        if (s && this.L) { this.fly(this.fitAll()); this.pointAt(Math.cos(s.a) * this.L.ro, Math.sin(s.a) * this.L.ro); }
        this.opts.onEvent({ type: 'selectService', serviceId: cmd.serviceId });
        break;
      }
      case 'focusWorkspace': {
        const b = this.L?.blocks.find(x => x.w.id === cmd.workspaceId);
        if (!b) return;
        if (cmd.serviceId) this.selCard.set(b.w.id, cmd.serviceId);
        if (cmd.itemId) { this.openLive(b.w.id, cmd.itemId); return; }
        this.fly(this.fitBlock(b));
        const card = b.cards.find(c => c.svc === (cmd.serviceId ?? this.selCard.get(b.w.id))) ?? b.cards[0];
        if (card) { this.pointAt(card.x + b.s * (CARD_W - 30), card.y + 10); this.opts.onEvent({ type: 'selectGroup', workspaceId: b.w.id, serviceId: card.svc }); }
        break;
      }
    }
  }

  zoomBy(f: number): void { this.camT = null; this.zoomAt(this.W / 2, this.H / 2, f); }
  fitView(): void { const v = this.live; this.fly(v ? this.fitView1(v) : this.fitAll()); }
  back(): void {
    if (this.live) { this.closeLive(); return; }
    this.selService = ''; this.fly(this.fitAll()); this.opts.onEvent({ type: 'selectService', serviceId: null });
  }

  /* ── layout ───────────────────────────────────────────────────────── */

  private layout(): Layout {
    const list = this.net.workspaces;
    const stats = SERVICES.map(d => this.net.services.find(s => s.id === d.id) ?? { id: d.id, good: 0, watch: 0, bad: 0, volume: null });
    const svc = stats.map((s, k) => {
      const tot = s.good + s.watch + s.bad;
      return {
        s, a: (k / stats.length) * Math.PI * 2 - Math.PI / 2 + this.orbit, base: (k / stats.length) * Math.PI * 2 - Math.PI / 2,
        users: list.filter(w => w.groups.some(g => g.service === s.id)).length,
        health: tot ? Math.round(((s.good + s.watch * 0.6 + s.bad * 0.15) / tot) * 100) : null,
      };
    });
    const maxVol = Math.max(1, ...stats.map(s => s.volume ?? 0));
    const ro = RB + 396;

    /* work blocks around the outside, each pushed out until it overlaps nothing */
    const blocks: Block[] = [];
    const n = list.length, perRing = Math.max(6, Math.min(12, n));
    /* The ones put somewhere by hand first, exactly where they were put, so the rest keep clear of them. */
    for (const w of list) if (this.places[w.id]) blocks.push(this.blockAt(w, this.places[w.id]));
    list.forEach((w, i) => {
      if (this.places[w.id]) return;
      const ring = Math.floor(i / perRing), k = i % perRing, inRing = Math.min(perRing, n - ring * perRing);
      const a = -Math.PI / 2 + (k / inRing) * Math.PI * 2 + 0.18 + ring * 0.26;
      const s: 1 | -1 = Math.cos(a) >= 0 ? 1 : -1;
      const local = this.blockLocal(w, s);
      let R = ro + CLEAR + 320 + ring * 2200;
      const place = () => {
        const cx = Math.cos(a) * R, cy = Math.sin(a) * R, fcx = s * (FRAME_OUT - FRAME_IN) / 2, fcy = (local.y0 + local.y1) / 2;
        return { ox: cx - fcx, oy: cy - fcy };
      };
      let p = place();
      const clear = ro + CLEAR;
      const tooNear = (ox: number, oy: number) => {
        const x0 = ox + Math.min(local.x0, local.x1), x1 = ox + Math.max(local.x0, local.x1), y0 = oy + local.y0, y1 = oy + local.y1;
        return Math.hypot(Math.max(x0, 0, -x1), Math.max(y0, 0, -y1)) < clear;
      };
      const overlaps = (ox: number, oy: number) => tooNear(ox, oy) || blocks.some(b => {
        const gap = this.places[b.w.id] ? 60 : BLOCK_GAP; /* as close as one may be put by hand (settle) */
        return !(ox + Math.min(local.x0, local.x1) - gap > b.x1 || ox + Math.max(local.x0, local.x1) + gap < b.x0 || oy + local.y0 - gap > b.y1 || oy + local.y1 + gap < b.y0);
      });
      for (let guard = 0; guard < 400 && overlaps(p.ox, p.oy); guard++) { R += 60; p = place(); }
      blocks.push({
        w, s, ox: p.ox, oy: p.oy,
        cards: local.cards.map(c => ({ ...c, x: c.x + p.ox, y: c.y + p.oy, rows: c.rows.map(r => ({ ...r, x: r.x + p.ox, y: r.y + p.oy })) })),
        x0: p.ox + Math.min(local.x0, local.x1), x1: p.ox + Math.max(local.x0, local.x1), y0: p.oy + local.y0, y1: p.oy + local.y1,
      });
    });
    /* the server's order, whoever was placed first */
    blocks.sort((a, b) => list.indexOf(a.w) - list.indexOf(b.w));
    return { svc, ro, maxVol, blocks, ...this.bounds(blocks, ro) };
  }

  private bounds(blocks: Block[], ro: number): { extent: number; box: [number, number, number, number] } {
    let extent = ro + 260;
    /* the network's own box (names sit above the blocks, so a little more room on top) */
    const box: [number, number, number, number] = [-(ro + 260), -(ro + 260), ro + 260, ro + 260];
    for (const b of blocks) {
      for (const [x, y] of [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]]) extent = Math.max(extent, Math.abs(x), Math.abs(y));
      box[0] = Math.min(box[0], b.x0); box[1] = Math.min(box[1], b.y0 - 160); box[2] = Math.max(box[2], b.x1); box[3] = Math.max(box[3], b.y1 + 160);
    }
    return { extent: extent + 80, box };
  }

  /** A block with its middle at `at`, opening away from the sun. `side` keeps it from turning over while it is dragged. */
  private blockAt(w: Workspace, at: { x: number; y: number }, side?: 1 | -1): Block {
    const s: 1 | -1 = side ?? (at.x >= 0 ? 1 : -1), l = this.blockLocal(w, s);
    const ox = at.x - s * (FRAME_OUT - FRAME_IN) / 2, oy = at.y - (l.y0 + l.y1) / 2;
    return {
      w, s, ox, oy,
      cards: l.cards.map(c => ({ ...c, x: c.x + ox, y: c.y + oy, rows: c.rows.map(r => ({ ...r, x: r.x + ox, y: r.y + oy })) })),
      x0: ox + Math.min(l.x0, l.x1), x1: ox + Math.max(l.x0, l.x1), y0: oy + l.y0, y1: oy + l.y1,
    };
  }

  /* ── moving a workspace ───────────────────────────────────────────── */

  /** Moves a block and every screen open from it. Nothing else on the map changes place. */
  private shift(id: string, dx: number, dy: number, side?: 1 | -1): void {
    const L = this.L, i = L?.blocks.findIndex(b => b.w.id === id) ?? -1;
    if (!L || i < 0) return;
    const b = L.blocks[i], at = { x: (b.x0 + b.x1) / 2 + dx, y: (b.y0 + b.y1) / 2 + dy };
    L.blocks[i] = this.blockAt(b.w, at, side ?? b.s);
    for (const v of this.lives) if (v.ws === id) { v.bx += dx; v.by += dy; }
    this.places[id] = at;
  }

  /** Let go: turned to face away from the sun, and off the ring and the other workspaces if it was dropped on one. */
  private settle(id: string): void {
    const L = this.L, b = this.blockOf(id);
    if (!L || !b) return;
    const at = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, d = Math.hypot(at.x, at.y) || 1;
    const ux = at.x / d || 1, uy = at.y / d;
    const bad = (q: Block) => {
      if (Math.hypot(Math.max(q.x0, 0, -q.x1), Math.max(q.y0, 0, -q.y1)) < L.ro + 240) return true;
      return L.blocks.some(o => o.w.id !== id && !(q.x0 - 60 > o.x1 || q.x1 + 60 < o.x0 || q.y0 - 60 > o.y1 || q.y1 + 60 < o.y0));
    };
    let k = 0;
    while (k < 200 && bad(this.blockAt(b.w, { x: at.x + ux * k * 60, y: at.y + uy * k * 60 }))) k++;
    this.shift(id, ux * k * 60, uy * k * 60, at.x + ux * k * 60 >= 0 ? 1 : -1);
    if (this.lives.some(v => v.ws === id)) { const now = this.blockOf(id); if (now) this.stack(now); }
    /* Only the map's edges are worked out again: laying it all out would make the neighbours jump. */
    Object.assign(L, this.bounds(L.blocks, L.ro));
    this.opts.onEvent({ type: 'moved', places: { ...this.places } });
    this.setPick(id, true);
  }

  /** One press of an arrow: a step the eye can follow, whatever the zoom. */
  nudge(dx: number, dy: number, id = this.pick): void {
    if (!id || !this.blockOf(id)) return;
    const step = 70 / this.cam.z;
    this.shift(id, dx * step, dy * step);
    this.settle(id);
    /* the map follows one that is walked off its edge */
    const b = this.blockOf(id), I = this.ins;
    if (!b) return;
    const x = this.sx(this.cam, (b.x0 + b.x1) / 2), y = this.sy(this.cam, (b.y0 + b.y1) / 2);
    this.cam.x += (Math.min(0, x - I.left - 90) + Math.max(0, x - (this.W - I.right - 90))) / this.cam.z;
    this.cam.y += (Math.min(0, y - I.top - 70) + Math.max(0, y - (this.H - I.bottom - 70))) / this.cam.z;
  }

  /** Back to its own place on the orbit. */
  putBack(id = this.pick): void {
    if (!this.places[id]) return;
    const b = this.blockOf(id), was = b ? { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 } : null;
    delete this.places[id];
    this.L = this.layout();
    const now = this.blockOf(id);
    if (was && now) { for (const v of this.lives) if (v.ws === id) { v.bx += (now.x0 + now.x1) / 2 - was.x; v.by += (now.y0 + now.y1) / 2 - was.y; } this.stack(now); }
    this.opts.onEvent({ type: 'moved', places: { ...this.places } });
    this.setPick(id, true);
  }

  private setPick(id: string, again = false): void {
    if (id === this.pick && !again) return;
    this.pick = id;
    const b = id ? this.blockOf(id) : undefined;
    this.opts.onEvent({ type: 'pick', workspaceId: b ? id : null, name: b?.w.name ?? '', moved: !!this.places[id] });
  }

  /** Keeps the arrows around the picked workspace and its name; hidden when they would not fit on the stage. */
  private placeMove(cam: Cam): void {
    const el = this.opts.moveEl;
    if (!el) return;
    const b = this.pick ? this.blockOf(this.pick) : undefined;
    if (!b || this.lives.some(v => v.ws === this.pick) || this.camT) { setStyle(el, 'display', 'none'); return; }
    let x0 = this.sx(cam, b.x0), y0 = this.sy(cam, b.y0), x1 = this.sx(cam, b.x1), y1 = this.sy(cam, b.y1);
    const n = this.nameBox.get(b.w.id);
    if (n) { x0 = Math.min(x0, n[0]); y0 = Math.min(y0, n[1]); x1 = Math.max(x1, n[2]); y1 = Math.max(y1, n[3]); }
    /* Off the stage: nothing. Near its edge: the arrows stay inside, so the last press never takes them away. */
    const I = this.ins, room = 50;
    const lo = [I.left + room, I.top + room - 10], hi = [this.W - I.right - room, this.H - I.bottom - room + 10];
    const on = x1 > lo[0] && x0 < hi[0] && y1 > lo[1] && y0 < hi[1];
    setStyle(el, 'display', on ? 'block' : 'none');
    if (!on) return;
    x0 = Math.max(lo[0], Math.min(x0, hi[0] - 60)); x1 = Math.min(hi[0], Math.max(x1, x0 + 60));
    y0 = Math.max(lo[1], Math.min(y0, hi[1] - 60)); y1 = Math.min(hi[1], Math.max(y1, y0 + 60));
    setStyle(el, 'transform', `translate(${x0.toFixed(1)}px, ${y0.toFixed(1)}px)`);
    setStyle(el, 'width', `${(x1 - x0).toFixed(1)}px`);
    setStyle(el, 'height', `${(y1 - y0).toFixed(1)}px`);
  }

  /** A block in its own coordinates: orb at (0, 0), cards and rows outward (s). */
  private blockLocal(w: Workspace, s: 1 | -1): { cards: BCard[]; x0: number; x1: number; y0: number; y1: number } {
    const cards: BCard[] = [];
    let y = 0;
    for (const g of w.groups) {
      const shown = g.items.slice(0, MAX_ROWS), gh = Math.max(CARD_H, shown.length * ROW);
      const top = y, off = (gh - shown.length * ROW) / 2;
      cards.push({
        svc: g.service, n: g.items.length, x: s * CARD_IN, y: top + gh / 2, more: g.items.length - shown.length,
        rows: shown.map((item, i) => ({ item, x: s * DOT_X, y: top + off + (i + 0.5) * ROW })),
      });
      y += gh + GROUP_GAP;
    }
    const total = Math.max(0, y - GROUP_GAP), shift = -total / 2;
    for (const c of cards) { c.y += shift; for (const r of c.rows) r.y += shift; }
    const half = total / 2;
    return { cards, x0: -s * FRAME_IN, x1: s * FRAME_OUT, y0: Math.min(-half - 120, -170), y1: Math.max(half + 44, 110) };
  }

  private blockOf(id: string): Block | undefined { return this.L?.blocks.find(b => b.w.id === id); }

  /** Every workspace in view, as large as the free part of the stage allows: the network's own box, not a square around the sun. */
  private fitAll(): Cam {
    const [x0, y0, x1, y1] = this.L?.box ?? [-1600, -1600, 1600, 1600];
    return this.frameBox(x0, y0, x1, y1, 1.1, 0.04, 70);
  }

  private fitBlock(b: Block | undefined): Cam {
    if (!b) return this.fitAll();
    return this.frameBox(b.x0, b.y0, b.x1, b.y1, 1.25);
  }

  /** Frames one live view with the row it hangs from, or the view alone when the row would make it too small to read. */
  private fitView1(v: LiveView): Cam {
    const b = this.blockOf(v.ws), lr = b ? this.liveRect(b, v) : null;
    if (!b || !lr) return this.fitBlock(b);
    const rx = lr.row.x - b.s * 40;
    const both = this.frameBox(Math.min(rx, lr.x), Math.min(lr.row.y, lr.y), Math.max(rx, lr.x + lr.w), Math.max(lr.row.y, lr.y + lr.h), 1);
    return both.z >= 0.42 ? both : this.frameBox(lr.x, lr.y, lr.x + lr.w, lr.y + lr.h, 1, 0.04, 24);
  }

  /** Frames the workspace's open screens together when they can still be told apart; otherwise just `v`. */
  private fitLives(v: LiveView): Cam {
    const mine = this.lives.filter(o => o.ws === v.ws);
    if (mine.length < 2) return this.fitView1(v);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const o of mine) {
      const b = this.blockOf(o.ws), r = b ? this.liveRect(b, o) : null;
      if (!r) continue;
      x0 = Math.min(x0, r.x, r.row.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w, r.row.x); y1 = Math.max(y1, r.y + r.h);
    }
    const all = this.frameBox(x0, y0, x1, y1, 1, 0.04, 20);
    if (all.z >= 0.24) return all;
    /* With the workspace in the picture they would be too small (a neighbour pushed the column out, or a small window): the column alone. */
    const mineAt = mine.map(o => { const b = this.blockOf(o.ws); return b ? this.liveRect(b, o) : null; }).filter(q => !!q);
    const col = this.frameBox(Math.min(...mineAt.map(q => q.x)), Math.min(...mineAt.map(q => q.y)), Math.max(...mineAt.map(q => q.x + q.w)), Math.max(...mineAt.map(q => q.y + q.h)), 1, 0.04, 20);
    return col.z >= 0.14 ? col : this.fitView1(v);
  }

  /** The camera that shows a world box whole in the part of the stage the controls leave free. */
  private frameBox(x0: number, y0: number, x1: number, y1: number, zMax: number, zMin = 0.04, pad = 48): Cam {
    const I = this.ins;
    const fw = Math.max(120, this.W - I.left - I.right - pad * 2), fh = Math.max(120, this.H - I.top - I.bottom - pad * 2);
    const z = Math.max(zMin, Math.min(zMax, fw / Math.max(1, x1 - x0), fh / Math.max(1, y1 - y0)));
    /* centred on the free part: world centre lands at its middle, not the stage's */
    return { x: (x0 + x1) / 2 - (I.left - I.right) / (2 * z), y: (y0 + y1) / 2 - (I.top - I.bottom) / (2 * z), z };
  }

  /** Where a live view sits: the free spot it got when it opened, plus however far it has been dragged. */
  private liveRect(b: Block, v: LiveView): { x: number; y: number; w: number; h: number; row: BRow } | null {
    const f = this.rowOf(b, v.item);
    if (!f) return null;
    const { w, h } = liveSize(screensOf(f.row.item, f.svc).length);
    return { x: v.bx + v.dx, y: v.by + v.dy, w, h, row: f.row };
  }

  private rowOf(b: Block, itemId: string): { row: BRow; svc: string } | null {
    for (const c of b.cards) for (const r of c.rows) if (r.item.id === itemId) return { row: r, svc: c.svc };
    return null;
  }

  /**
   * The workspace's open screens in one column beside it, one directly above
   * the next, in the order the workspace lists them (owner, 2026-12-24: they
   * used to take the nearest free spots, far from each other). The column is
   * level with the workspace, on its outer side, and moves further out only
   * when a neighbour, its screens or the services ring is in the way. A
   * screen the customer dragged somewhere stays where they put it.
   */
  private stack(b: Block): void {
    const mine = this.lives.filter(v => v.ws === b.w.id && !v.dx && !v.dy)
      .map(v => ({ v, f: this.rowOf(b, v.item) })).filter((m): m is { v: LiveView; f: { row: BRow; svc: string } } => !!m.f)
      .sort((p, q) => p.f.row.y - q.f.row.y)
      .map(m => ({ v: m.v, ...liveSize(screensOf(m.f.row.item, m.f.svc).length) }));
    if (!mine.length) return;
    const h = mine.reduce((t, m) => t + m.h, 0) + STACK_GAP * (mine.length - 1), w = Math.max(...mine.map(m => m.w));
    const y0 = (b.y0 + b.y1) / 2 - h / 2;
    const busy: [number, number, number, number][] = [];
    for (const o of this.lives) {
      if (mine.some(m => m.v === o)) continue;
      const ob = this.blockOf(o.ws), r = ob ? this.liveRect(ob, o) : null;
      if (r) busy.push([r.x - VIEW_GAP, r.y - VIEW_GAP, r.x + r.w + VIEW_GAP, r.y + r.h + VIEW_GAP]);
    }
    for (const k of this.L?.blocks ?? []) if (k !== b) busy.push([k.x0 - BLOCK_PAD, k.y0 - BLOCK_PAD, k.x1 + BLOCK_PAD, k.y1 + BLOCK_PAD]);
    const ring = (this.L?.ro ?? 800) + 260;
    const inner = b.s > 0 ? b.x1 + BLOCK_PAD : b.x0 - BLOCK_PAD;
    const free = (out: number) => {
      const x = b.s > 0 ? inner + out : inner - out - w;
      if (busy.some(([a, c, d, e]) => !(x + w < a || x > d || y0 + h < c || y0 > e))) return false;
      return Math.hypot(Math.max(x, 0, -(x + w)), Math.max(y0, 0, -(y0 + h))) > ring;
    };
    let out = 0;
    while (out < 24_000 && !free(out)) out += 120;
    let y = y0;
    for (const m of mine) { m.v.bx = b.s > 0 ? inner + out : inner - out - m.w; m.v.by = y; y += m.h + STACK_GAP; }
  }

  private openLive(wsId: string, itemId: string): void {
    const b = this.blockOf(wsId);
    if (!b) return;
    const card = b.cards.find(c => c.rows.some(r => r.item.id === itemId));
    if (!card) return;
    this.selCard.set(wsId, card.svc);
    let v = this.lives.find(x => x.item === itemId);
    if (!v) {
      const f = this.rowOf(b, itemId);
      if (!f) return;
      v = { ws: wsId, item: itemId, bx: 0, by: 0, dx: 0, dy: 0 };
      this.lives.push(v);
      this.stack(b);
      this.opts.onEvent({ type: 'live', workspaceId: wsId, itemId });
    }
    this.focusLive(itemId);
    this.fly(this.fitLives(v));
    this.opts.onEvent({ type: 'selectItem', workspaceId: wsId, serviceId: card.svc, itemId });
  }

  private closeLive(itemId?: string, fly = true): void {
    const v = itemId ? this.lives.find(x => x.item === itemId) : this.live;
    if (!v) return;
    this.lives = this.lives.filter(x => x !== v);
    this.opts.onEvent({ type: 'liveClosed', itemId: v.item });
    if (this.focusItem === v.item) {
      const next = this.lives[this.lives.length - 1];
      this.focusItem = next?.item ?? null;
      this.opts.onEvent({ type: 'liveFocus', itemId: this.focusItem });
    }
    const b = this.blockOf(v.ws);
    /* the column closes up over the gap */
    if (b) this.stack(b);
    if (fly && b && !this.lives.length) this.fly(this.fitBlock(b));
  }

  private fly(to: Cam): void {
    if (this.calm) { this.cam = { ...to }; this.camT = null; return; }
    this.camT = { ...to };
  }

  private pointAt(x: number, y: number): void {
    if (!this.ptr.on) { this.ptr.x = x - 160; this.ptr.y = y - 100; }
    this.ptr.tx = x; this.ptr.ty = y; this.ptr.on = this.working;
  }

  /* ── frame ────────────────────────────────────────────────────────── */

  private frame(t: number): void {
    const dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    const T = (t - this.t0) / 1000;
    const c = this.c;
    this.level += (this.levelT - this.level) * Math.min(1, dt * 10);
    if (!this.calm) this.rot += dt * (0.03 + this.level * 0.25);
    if (!this.calm && this.L && !this.selService && this.hoverHit?.kind !== 'service') {
      this.orbit = (this.orbit + dt * 0.012) % (Math.PI * 2);
      for (const sv of this.L.svc) sv.a = sv.base + this.orbit;
    }
    const cam = this.cam;
    if (this.camT) {
      const k = 1 - Math.exp(-dt * 4.2);
      cam.x += (this.camT.x - cam.x) * k; cam.y += (this.camT.y - cam.y) * k; cam.z += (this.camT.z - cam.z) * k;
      if (Math.abs(this.camT.z - cam.z) < 0.0008 && Math.hypot(this.camT.x - cam.x, this.camT.y - cam.y) < 0.5) this.camT = null;
    }
    if (this.ptr.on) { const k = this.calm ? 1 : 1 - Math.exp(-dt * 5); this.ptr.x += (this.ptr.tx - this.ptr.x) * k; this.ptr.y += (this.ptr.ty - this.ptr.y) * k; }

    /*
     * The map only needs every frame while it moves. Standing still it redraws at about 30 a second
     * for the flowing data, and while the customer works inside a live view (typing, clicking an
     * editor) about 8 a second, so the page they are working in gets the time it needs to respond.
     */
    const moving = !!this.camT || this.pts.size > 0 || (this.ptr.on && Math.hypot(this.ptr.tx - this.ptr.x, this.ptr.ty - this.ptr.y) > 0.5) || this.camKey() !== this.lastCam;
    const gap = moving ? 0 : this.quiet ? 120 : 33;
    if (t - this.lastDraw >= gap) {
      this.lastDraw = t;
      this.lastCam = this.camKey();
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.clearRect(0, 0, this.W, this.H);
      this.hits = [];
      this.draw(cam, T, dt);
    }
    this.placeLive(cam);
    this.placeCore(cam);
    this.placeMove(cam);
    this.raf = requestAnimationFrame(tt => this.frame(tt));
  }

  private lastDraw = -1e9;
  private lastCam = '';
  private quiet = false;
  private camKey(): string { return `${this.cam.x.toFixed(1)},${this.cam.y.toFixed(1)},${this.cam.z.toFixed(4)},${this.W},${this.H}`; }
  /** True while the customer works inside a live view: the map behind redraws slowly. */
  setQuiet(on: boolean): void { this.quiet = on; }

  private sx(cam: Cam, x: number) { return (x - cam.x) * cam.z + this.W / 2; }
  private sy(cam: Cam, y: number) { return (y - cam.y) * cam.z + this.H / 2; }

  /** Moves every open live view's element over its place on the canvas, stacked in focus order. Writes only what changed. */
  private placeLive(cam: Cam): void {
    const layer = this.opts.liveLayer;
    if (!layer) return;
    for (const el of Array.from(layer.querySelectorAll<HTMLElement>('[data-live-item]'))) {
      const id = el.getAttribute('data-live-item') ?? '';
      const i = this.lives.findIndex(v => v.item === id), v = this.lives[i];
      const b = v ? this.blockOf(v.ws) : undefined;
      const r = b && v ? this.liveRect(b, v) : null;
      if (!r) { setStyle(el, 'display', 'none'); continue; }
      setStyle(el, 'display', 'block');
      setStyle(el, 'zIndex', String(2 + i));
      /* A layer of its own only while the map moves: held as one, the browser keeps the picture it first drew and stretches it, so a screen brought closer stayed soft. */
      setStyle(el, 'willChange', this.camT || this.pts.size ? 'transform' : 'auto');
      setStyle(el, 'transform', `translate(${this.sx(cam, r.x).toFixed(1)}px, ${this.sy(cam, r.y).toFixed(1)}px) scale(${cam.z.toFixed(4)})`);
    }
  }

  /** Keeps Protron's orb element on the centre: scaled by zoom, swelling a little with the voice. */
  private placeCore(cam: Cam): void {
    const el = this.opts.coreEl;
    if (!el) return;
    const k = cam.z * (1 + this.level * 0.08 + (this.working ? 0.03 : 0)), r = CORE * k;
    setStyle(el, 'transform', `translate(${(this.sx(cam, 0) - r).toFixed(1)}px, ${(this.sy(cam, 0) - r).toFixed(1)}px) scale(${k.toFixed(3)})`);
  }

  private drawDust(cam: Cam): void {
    const c = this.c;
    for (const [x, y, b] of this.dust) {
      const X = this.sx(cam, x * (0.6 + b * 0.4)), Y = this.sy(cam, y * (0.6 + b * 0.4));
      if (X < -4 || Y < -4 || X > this.W + 4 || Y > this.H + 4) continue;
      c.fillStyle = `rgba(170,240,225,${0.05 + b * 0.18})`;
      c.fillRect(X, Y, 1 + b, 1 + b);
    }
  }

  private flowFor(id: string, pulse: number, hot: boolean, dt: number, speed: number): number[] {
    let f = this.flows.get(id);
    if (!f) { f = []; this.flows.set(id, f); }
    const want = Math.max(2, Math.min(hot ? 12 : 7, Math.round(2 + pulse / 4))) + (hot ? 3 : 0);
    while (f.length < want) f.push(f.length / want);
    if (f.length > want) f.length = want;
    if (!this.calm) for (let i = 0; i < f.length; i++) f[i] = (f[i] + dt * speed * (hot ? 2.2 : 1)) % 1;
    return f;
  }

  private draw(cam: Cam, T: number, dt: number): void {
    const c = this.c, L = this.L;
    if (!L) return;
    const z = cam.z, X = (x: number) => this.sx(cam, x), Y = (y: number) => this.sy(cam, y);
    const cx = X(0), cy = Y(0);
    const far = z < 0.3;
    this.placed = [];
    this.nameBox.clear();
    /* every block on screen is an obstacle for every other block's name */
    this.blockBoxes = L.blocks.map(b => [X(b.x0), Y(b.y0), X(b.x1), Y(b.y1)] as [number, number, number, number]);
    /* the open windows too: they are page elements over the canvas, so a name drawn under one is hidden */
    for (const v of this.lives) { const b = this.blockOf(v.ws), r = b ? this.liveRect(b, v) : null; if (r) this.blockBoxes.push([X(r.x), Y(r.y), X(r.x + r.w), Y(r.y + r.h)]); }
    this.drawDust(cam);

    /* light pool and guide rings */
    glow(c, '60,200,180', cx, cy, L.ro * z * 1.15, 0.16);
    c.lineWidth = 1;
    for (const [r, a, dash] of [[RB - 34, 0.1, [2, 6]], [RB + 104, 0.08, []], [L.ro, 0.12, [1, 7]], [L.ro + 52, 0.05, []], [L.ro + CLEAR - 60, 0.05, [2, 12]]] as [number, number, number[]][]) {
      c.strokeStyle = `rgba(140,230,210,${a})`; c.setLineDash(dash); c.beginPath(); c.arc(cx, cy, r * z, 0, Math.PI * 2); c.stroke();
    }
    c.setLineDash([]);
    c.strokeStyle = 'rgba(140,230,210,.22)';
    for (let i = 0; i < 240; i++) {
      const a = (i / 240) * Math.PI * 2, r1 = (RB - 40) * z, r2 = (RB - (i % 5 === 0 ? 52 : 45)) * z;
      c.lineWidth = i % 5 === 0 ? 1.2 : 0.7;
      c.beginPath(); c.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); c.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); c.stroke();
    }
    glow(c, '190,150,255', cx, cy, FRAME * 2.6 * z, 0.2);

    const hov = this.hoverHit;
    const hotWs = this.live?.ws ?? (hov && (hov.kind === 'ws' || hov.kind === 'card' || hov.kind === 'item') ? hov.ws ?? '' : '');
    const hotSvc = this.selService || (hov?.kind === 'service' ? hov.id : '') || (hov?.kind === 'card' ? hov.id : '');
    const bornAt = (id: string) => Math.max(0, Math.min(1, (T - (this.born.get(id) ?? -99)) / 1.4));
    const usesHot = (b: Block) => (this.lives.length ? this.lives.some(v => v.ws === b.w.id) : true) && (!hotSvc || b.w.groups.some(g => g.service === hotSvc));

    /* links: each block's service card to that service's orb */
    for (const b of L.blocks) {
      const k = bornAt(b.w.id);
      if (!k) continue;
      for (const cd of b.cards) {
        const sv = L.svc.find(v => v.s.id === cd.svc);
        if (!sv) continue;
        const hot = hotSvc === cd.svc || hotWs === b.w.id;
        /* drawn only for what you're looking at, so the map stays calm */
        if (!hot || (hotSvc && hotSvc !== cd.svc)) continue;
        const qx = Math.cos(sv.a) * (L.ro + 30), qy = Math.sin(sv.a) * (L.ro + 30), ax = cd.x, ay = cd.y;
        c.strokeStyle = 'rgba(240,141,179,.55)';
        c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(X(ax), Y(ay));
        c.bezierCurveTo(X(ax - b.s * 220), Y(ay), X(qx * 1.25), Y(qy * 1.25), X(qx + (ax - qx) * (1 - k)), Y(qy + (ay - qy) * (1 - k)));
        c.stroke();
      }
    }

    /* strings to the sun, data flowing in */
    c.globalCompositeOperation = 'lighter';
    for (const b of L.blocks) {
      const k = bornAt(b.w.id);
      if (!k) continue;
      const ax = b.ox, ay = b.oy, d = Math.hypot(ax, ay) || 1, bx = (ax / d) * FRAME, by = (ay / d) * FRAME;
      const sx0 = ax - (ax / d) * ORB_R * 1.4, sy0 = ay - (ay / d) * ORB_R * 1.4;
      const ex = bx + (sx0 - bx) * k, ey = by + (sy0 - by) * k;
      const hot = hotWs === b.w.id;
      const dim = usesHot(b) ? 1 : 0.3;
      c.strokeStyle = `rgba(255,207,122,${(hot ? 0.8 : 0.22) * dim})`;
      c.lineWidth = Math.max(0.8, (hot ? 3 : 1.6) * z);
      c.beginPath(); c.moveTo(X(ex), Y(ey)); c.lineTo(X(bx), Y(by)); c.stroke();
      if (k < 1) continue;
      for (const p of this.flowFor(b.w.id, b.w.pulse, hot || (this.working && hotWs === b.w.id), dt, 0.1)) {
        const px = sx0 + (bx - sx0) * p, py = sy0 + (by - sy0) * p;
        glow(c, '255,214,150', X(px), Y(py), Math.max(3, 12 * z), (hot ? 0.95 : 0.55) * dim);
      }
    }
    c.globalCompositeOperation = 'source-over';

    /* spokes */
    const tealOrb = orbSprite(PAL.cream);
    for (const sv of L.svc) {
      const def = serviceById(sv.s.id);
      if (!def) continue;
      const ca = Math.cos(sv.a), sa = Math.sin(sv.a), left = ca < -0.01;
      const dim = hotSvc && hotSvc !== sv.s.id ? 0.35 : 1;
      const prev = c.globalAlpha; c.globalAlpha = prev * dim * (def.coming ? 0.55 : 1);
      const P = (r: number) => [X(ca * r), Y(sa * r)] as const;
      const [bX, bY] = P(RB);
      orb(c, tealOrb, bX, bY, Math.max(2.5, 7 * z));
      if (sv.users && !far) text(c, String(sv.users), ...P(RB - 20), Math.max(9, 11 * z), 'rgba(200,235,228,.8)', { align: 'center', min: 8 });

      /* spoke-aligned parts */
      c.save();
      c.translate(cx, cy); c.rotate(left ? sv.a + Math.PI : sv.a);
      const dir = left ? -1 : 1;
      const R = (r: number) => r * z * dir;
      /* status segments */
      const sw = 64 * z, sh = Math.max(5, 14 * z);
      const segX = left ? R(RB + 26) - sw : R(RB + 26);
      statusBar(c, segX, 0, sw, sh, sv.s.good, sv.s.watch, sv.s.bad);
      /* capsule: the week's volume */
      const c0 = RB + 138, c1 = RB + 344, ch = Math.max(6, 22 * z);
      const x0 = Math.min(R(c0), R(c1)), cw = Math.abs(R(c1) - R(c0));
      rrect(c, x0, -ch / 2, cw, ch, ch / 2);
      c.fillStyle = 'rgba(255,255,255,.035)'; c.fill(); c.strokeStyle = 'rgba(140,230,210,.16)'; c.lineWidth = 1; c.stroke();
      if (sv.s.volume !== null) {
        const f = Math.max(0.08, Math.sqrt(sv.s.volume / L.maxVol)), fw = (cw - 4) * f;
        const fx = left ? x0 + cw - 2 - fw : x0 + 2;
        const g = c.createLinearGradient(fx, 0, fx + fw, 0);
        g.addColorStop(left ? 1 : 0, 'rgba(240,141,179,.35)'); g.addColorStop(left ? 0 : 1, 'rgba(255,220,170,.95)');
        rrect(c, fx, -ch / 2 + 2, fw, ch - 4, (ch - 4) / 2); c.fillStyle = g; c.fill();
        c.globalCompositeOperation = 'lighter'; glow(c, '255,214,150', left ? fx : fx + fw, 0, ch * 1.4, 0.55); c.globalCompositeOperation = 'source-over';
        /* a light running along the filled part */
        if (!this.calm) {
          const p = ((T * 0.22 + sv.a * 0.7) % 1 + 1) % 1;
          const lx = left ? fx + fw - p * fw : fx + p * fw;
          c.globalCompositeOperation = 'lighter'; glow(c, '255,240,220', lx, 0, Math.max(4, 12 * z), 0.9); c.globalCompositeOperation = 'source-over';
        }
      }
      c.restore();

      /* the service's orb and name */
      const [oX, oY] = P(L.ro);
      const pal = def.coming ? PAL.slate : sv.health !== null && sv.health < 60 ? PAL.violet : PAL.rose;
      const or = Math.max(7, 27 * z) * (hotSvc === sv.s.id ? 1.18 : 1);
      orb(c, orbSprite(pal, true), oX, oY, or);
      icon(c, iconPath(def.icon), oX, oY, or * 0.95, 'rgba(40,10,30,.75)', 2);
      /*
       * Its name, written level whatever the angle: a pill just outside the orb, growing away from
       * the sun (left of the ring right-aligned, right of it left-aligned, top and bottom centred).
       * Drawn only where it overlaps no other name; the service pointed at always shows.
       */
      const hot = hotSvc === sv.s.id;
      const fs = far ? 11 : Math.max(12, Math.min(17, 20 * z)), sfs = Math.max(10, Math.min(13, 14 * z));
      const nm = fit(c, def.name, fs, 210, 600);
      const vol = sv.s.volume !== null ? `${compact(sv.s.volume)} ${this.net.services.find(x => x.id === sv.s.id)?.volumeLabel ?? ''}`.trim() : '';
      const sub = def.coming ? 'Coming' : [sv.health !== null ? `${sv.health}% on track` : '', vol || (sv.users ? `${sv.users} workspaces` : 'Not used yet')].filter(Boolean).join(' · ');
      const showSub = !far && z >= 0.2;
      c.font = `600 ${fs}px Inter, sans-serif`; const nw = c.measureText(nm).width;
      const subT = showSub ? fit(c, sub, sfs, 230) : '';
      c.font = `500 ${sfs}px Inter, sans-serif`; const sw2 = subT ? c.measureText(subT).width : 0;
      const pw = Math.max(nw, sw2) + 18, ph = fs * 1.25 + (subT ? sfs * 1.3 : 0) + 10;
      /* where the pill goes at distance g from the orb's centre; a crowded spot tries once further out */
      const at = (g: number) => ({ x: ca > 0.35 ? oX + ca * g : ca < -0.35 ? oX + ca * g - pw : oX - pw / 2, y: sa > 0.35 ? oY + sa * g : sa < -0.35 ? oY + sa * g - ph : oY - ph / 2 });
      const hit = (q: { x: number; y: number }) => (r: [number, number, number, number]) => !(q.x + pw < r[0] || q.x > r[2] || q.y + ph < r[1] || q.y > r[3]);
      /* not on another name, and not on a work block (blocks are drawn after the ring) */
      const clash = (q: { x: number; y: number }) => this.placed.some(hit(q)) || this.blockBoxes.some(hit(q));
      const near = at(or + 10), far2 = at(or + 16 + Math.max(pw * Math.abs(ca), ph * Math.abs(sa)) + 8);
      const spot = !clash(near) ? near : !clash(far2) ? far2 : hot ? near : null;
      const lx0 = spot?.x ?? 0, ly0 = spot?.y ?? 0;
      if (spot) {
        if (spot === far2) { c.strokeStyle = 'rgba(140,230,210,.25)'; c.lineWidth = 1; c.beginPath(); c.moveTo(oX + ca * or, oY + sa * or); c.lineTo(oX + ca * (or + 16), oY + sa * (or + 16)); c.stroke(); }
        rrect(c, lx0, ly0, pw, ph, Math.min(12, ph / 2));
        c.fillStyle = hot ? 'rgba(40,22,34,.94)' : 'rgba(6,18,20,.82)'; c.fill();
        c.strokeStyle = hot ? 'rgba(255,150,200,.6)' : 'rgba(140,230,210,.16)'; c.lineWidth = 1; c.stroke();
        text(c, nm, lx0 + 9, ly0 + 5 + fs * 0.62, fs, '#eef8f6', { weight: 600, min: 9 });
        if (subT) text(c, subT, lx0 + 9, ly0 + 5 + fs * 1.25 + sfs * 0.62, sfs, 'rgba(170,205,198,.92)', { min: 8 });
        this.placed.push([lx0, ly0, lx0 + pw, ly0 + ph]);
        this.hits.push({ kind: 'service', id: sv.s.id, label: def.name, x: lx0, y: ly0, w: pw, h: ph });
      }
      c.globalAlpha = prev;
      const hr = Math.max(16, or * 1.6);
      this.hits.push({ kind: 'service', id: sv.s.id, label: def.name, x: oX - hr, y: oY - hr, w: hr * 2, h: hr * 2 });
    }


    /* work blocks */
    for (const b of L.blocks) this.drawBlock(b, cam, T, bornAt(b.w.id), usesHot(b) ? 1 : 0.3, hotWs === b.w.id, hotSvc);

    /* the live screen's tether */
    for (const v of this.lives) {
      const b = this.blockOf(v.ws), r = b ? this.liveRect(b, v) : null;
      if (b && r) {
        /* tie the row to the view's nearer side, wherever it has been dragged */
        const left = Math.abs(r.x - r.row.x) <= Math.abs(r.x + r.w - r.row.x), ex = left ? r.x : r.x + r.w, ey = r.y + 40, k = left ? 1 : -1;
        const focus = v.item === this.focusItem;
        c.globalCompositeOperation = 'lighter';
        c.strokeStyle = focus ? 'rgba(79,227,200,.9)' : 'rgba(79,227,200,.45)'; c.lineWidth = focus ? 2 : 1.4;
        c.beginPath(); c.moveTo(X(r.row.x), Y(r.row.y)); c.bezierCurveTo(X(r.row.x + k * 160), Y(r.row.y), X(ex - k * 160), Y(ey), X(ex), Y(ey)); c.stroke();
        glow(c, '79,227,200', X(ex), Y(ey), 20 * z, 0.9);
        c.globalCompositeOperation = 'source-over';
      }
    }

    /* the sun */
    this.drawCore(cx, cy, z, T);
    this.hits.push({ kind: 'core', id: 'core', label: 'Protron', x: cx - CORE * z, y: cy - CORE * z, w: CORE * 2 * z, h: CORE * 2 * z });
    this.drawPointer(cam);
  }

  /** One workspace, opened: frame, orb, name, service cards, every item. */
  private drawBlock(b: Block, cam: Cam, T: number, born: number, dim: number, hot: boolean, hotSvc: string): void {
    if (!born) return;
    const c = this.c, z = cam.z, X = (x: number) => this.sx(cam, x), Y = (y: number) => this.sy(cam, y), s = b.s;
    const far = z < 0.4;
    if (X(b.x1) < -40 || X(b.x0) > this.W + 40 || Y(b.y1) < -40 || Y(b.y0) > this.H + 40) return;
    const prev = c.globalAlpha; c.globalAlpha = prev * dim * (0.3 + 0.7 * born);
    const w = b.w;

    /* the block's glass frame */
    const fx = X(b.x0), fy = Y(b.y0), fw = (b.x1 - b.x0) * z, fh = (b.y1 - b.y0) * z;
    rrect(c, fx, fy, fw, fh, 28 * z);
    const g = c.createLinearGradient(fx, fy, fx, fy + fh);
    g.addColorStop(0, hot ? 'rgba(20,46,44,.72)' : 'rgba(14,34,33,.6)'); g.addColorStop(1, 'rgba(6,18,18,.55)');
    c.fillStyle = g; c.fill();
    c.strokeStyle = hot ? 'rgba(255,207,122,.45)' : 'rgba(140,230,210,.16)'; c.lineWidth = hot ? 1.6 : 1; c.stroke();
    if (this.pick === w.id && far) { c.strokeStyle = 'rgba(79,227,200,.85)'; c.lineWidth = 1.6; c.setLineDash([7, 5]); rrect(c, fx - 7, fy - 7, fw + 14, fh + 14, 28 * z + 7); c.stroke(); c.setLineDash([]); }
    /* a thin light along the frame's top edge */
    const tl = c.createLinearGradient(fx, fy, fx + fw, fy);
    tl.addColorStop(0, 'rgba(140,230,210,0)'); tl.addColorStop(0.5, 'rgba(140,230,210,.45)'); tl.addColorStop(1, 'rgba(140,230,210,0)');
    c.strokeStyle = tl; c.beginPath(); c.moveTo(fx + 30 * z, fy + 0.5); c.lineTo(fx + fw - 30 * z, fy + 0.5); c.stroke();

    /* orb → card curves */
    for (const cd of b.cards) {
      const on = cd.svc === (this.selCard.get(w.id) ?? '') || cd.svc === hotSvc;
      const ax = X(b.ox + s * ORB_R * 1.25), bx = X(cd.x), by = Y(cd.y);
      c.strokeStyle = on ? 'rgba(255,207,122,.85)' : 'rgba(210,205,235,.25)'; c.lineWidth = on ? 1.8 : 1;
      c.beginPath(); c.moveTo(ax, Y(b.oy)); c.bezierCurveTo(ax + s * 60 * z, Y(b.oy), bx - s * 60 * z, by, bx, by); c.stroke();
    }
    /* card → item fans */
    c.globalCompositeOperation = 'lighter';
    for (const cd of b.cards) {
      const ox = X(cd.x + s * CARD_W), oy = Y(cd.y);
      for (const r of cd.rows) {
        const on = this.lives.some(v => v.item === r.item.id);
        c.strokeStyle = on ? 'rgba(79,227,200,.95)' : 'rgba(255,207,122,.3)'; c.lineWidth = on ? 2 : 1;
        c.beginPath(); c.moveTo(ox, oy); c.bezierCurveTo(ox + s * 50 * z, oy, X(r.x) - s * 50 * z, Y(r.y), X(r.x), Y(r.y)); c.stroke();
      }
    }
    c.globalCompositeOperation = 'source-over';

    /* orb and name */
    const or = ORB_R * z;
    orb(c, orbSprite(PAL.violet, true), X(b.ox), Y(b.oy), Math.max(5, or));
    /* cards */
    for (const cd of b.cards) {
      const def = serviceById(cd.svc);
      const on = cd.svc === hotSvc || cd.svc === (this.selCard.get(w.id) ?? '') && hot;
      const x = X(s > 0 ? cd.x : cd.x - CARD_W), y = Y(cd.y - CARD_H / 2), cw = CARD_W * z, ch = CARD_H * z;
      rrect(c, x, y, cw, ch, 13 * z);
      const cg = c.createLinearGradient(x, y, x, y + ch);
      cg.addColorStop(0, on ? 'rgba(70,58,34,.96)' : 'rgba(22,42,42,.94)'); cg.addColorStop(1, on ? 'rgba(38,32,20,.96)' : 'rgba(10,24,24,.94)');
      c.fillStyle = cg; c.fill();
      c.strokeStyle = on ? 'rgba(255,214,150,.95)' : 'rgba(140,230,210,.22)'; c.lineWidth = on ? 1.8 : 1; c.stroke();
      const is = 32 * z;
      if (is > 5) {
        rrect(c, x + 12 * z, y + (ch - is) / 2, is, is, 9 * z); c.fillStyle = on ? 'rgba(255,199,102,.16)' : 'rgba(79,227,200,.1)'; c.fill();
        icon(c, iconPath(def?.icon ?? ''), x + 12 * z + is / 2, y + ch / 2, is * 0.6, on ? '#ffd58a' : '#7ff0d8', 1.8);
      }
      text(c, String(cd.n), x + 56 * z, y + ch * 0.37, 27 * z, '#f7fbfa', { weight: 700, font: DISPLAY });
      text(c, fit(c, def?.name ?? cd.svc, 14 * z, cw - 66 * z), x + 56 * z, y + ch * 0.74, 14 * z, on ? '#ffe2b0' : '#b9d6cf');
      const grp = w.groups.find(q => q.service === cd.svc);
      if (grp) {
        const gd = grp.items.filter(i => i.status === 'good').length, wa = grp.items.filter(i => i.status === 'watch').length;
        statusBar(c, x + cw - 62 * z, y + ch * 0.37, 50 * z, Math.max(3, 9 * z), gd, wa, grp.items.length - gd - wa);
      }
      this.hits.push({ kind: 'card', id: cd.svc, ws: w.id, label: `${w.name}: ${def?.name ?? cd.svc}`, x, y, w: cw, h: ch });

      /* items */
      for (const r of cd.rows) {
        const live = this.lives.some(v => v.item === r.item.id);
        const X0 = X(r.x), Y0 = Y(r.y);
        orb(c, orbSprite(live ? PAL.teal : PAL.gold), X0, Y0, Math.max(2, (live ? 7 : 5.5) * z));
        const fs = 16 * z, nx = X0 + s * 16 * z, al: CanvasTextAlign = s > 0 ? 'left' : 'right';
        if (text(c, fit(c, r.item.name, fs, TEXT_W * z, 600), nx, Y0 - 8 * z, fs, live ? '#ffffff' : '#e4f2ef', { weight: 600, align: al, min: 7 })) {
          c.font = `600 ${11 * z}px Inter, sans-serif`;
          const tw = c.measureText(r.item.metric).width + 12 * z;
          chip(c, r.item.metric, s > 0 ? nx : nx - tw, Y0 + 12 * z, Math.max(7, 11 * z), STATUS_COLOR[r.item.status]);
        } else {
          /* far away: the row as a short bar in its status colour */
          const bw = 160 * z, bx = s > 0 ? nx : nx - bw;
          c.fillStyle = 'rgba(255,255,255,.08)'; c.fillRect(bx, Y0 - 1.5, bw, 3);
          c.fillStyle = STATUS_COLOR[r.item.status]; c.fillRect(s > 0 ? bx : bx + bw - 40 * z, Y0 - 1.5, 40 * z, 3);
        }
        if (live) { c.strokeStyle = 'rgba(79,227,200,.85)'; c.lineWidth = 1.5; c.beginPath(); c.arc(X0, Y0, 13 * z, 0, Math.PI * 2); c.stroke(); }
        const hx = s > 0 ? X0 - 10 * z : X0 - (TEXT_W + 30) * z;
        this.hits.push({ kind: 'item', id: r.item.id, ws: w.id, label: r.item.name, x: hx, y: Y0 - 22 * z, w: (TEXT_W + 40) * z, h: 44 * z });
      }
      if (cd.more > 0) text(c, `+${cd.more} more`, X(cd.rows[cd.rows.length - 1].x + s * 16), Y(cd.rows[cd.rows.length - 1].y + ROW * 0.75), 13 * z, '#93b6ae', { align: s > 0 ? 'left' : 'right' });
    }
    /*
     * Name last, so nothing draws over it. Close up it sits inside the frame's top edge. Zoomed out
     * the block is smaller than a readable name, so the name sits in a pill centred on the block and
     * is drawn only where it overlaps no other name and no other block; the one you point at or work
     * in always shows. That is what keeps the map legible at any zoom.
     */
    const ns = Math.max(13, 28 * z), subFs = Math.max(10, 15 * z);
    const nm = fit(c, w.name, ns, Math.max(150, 520 * z), 700);
    const sub = fit(c, [w.kind, w.health !== null ? `health ${w.health}%` : ''].filter(Boolean).join(' · '), subFs, Math.max(150, 520 * z));
    c.font = `700 ${ns}px ${DISPLAY}`; const tw = c.measureText(nm).width;
    c.font = `500 ${subFs}px Inter, sans-serif`; const sw = c.measureText(sub).width;
    const bw = Math.max(tw, sw) + 24, bh = ns * 1.25 + subFs * 1.35 + 14;
    /* zoomed out the pill sits just outside the block, on the side away from the sun, so it never covers the ring's service names */
    const bx = far ? (s > 0 ? X(b.x0) : X(b.x1) - bw) : s > 0 ? X(b.ox + s * (-FRAME_IN + 28)) - 12 : X(b.ox + s * (-FRAME_IN + 28)) - bw + 12;
    const below = b.oy > 0; /* a block under the sun takes its name underneath, so it never sits on the ring */
    const by = far ? (below ? Y(b.y1) + 6 : Y(b.y0) - bh - 6) : Y(b.y0) + Math.max(18, 40 * z) - ns * 0.7;
    /* kept inside the stage, so a name at the edge is never cut in half */
    const bxIn = Math.max(6, Math.min(this.W - bw - 6, bx));
    const mine = this.blockBoxes[this.L?.blocks.indexOf(b) ?? -1];
    const clash = (r: [number, number, number, number]) => r !== mine && !(bxIn + bw < r[0] || bxIn > r[2] || by + bh < r[1] || by > r[3]);
    const show = hot || !far || !(this.placed.some(clash) || this.blockBoxes.some(clash));
    if (show) {
      if (far) {
        rrect(c, bxIn, by, bw, bh, Math.min(14, bh / 2)); c.fillStyle = hot ? 'rgba(30,26,12,.94)' : 'rgba(6,18,18,.9)'; c.fill();
        c.strokeStyle = hot ? 'rgba(255,207,122,.6)' : 'rgba(140,230,210,.22)'; c.lineWidth = 1; c.stroke();
      }
      const tx = far ? bxIn + bw / 2 : s > 0 ? bxIn + 12 : bxIn + bw - 12, al: CanvasTextAlign = far ? 'center' : s > 0 ? 'left' : 'right';
      text(c, nm, tx, by + 7 + ns * 0.62, ns, '#f6fbfa', { weight: 700, align: al, font: DISPLAY, min: 10 });
      text(c, sub, tx, by + 7 + ns * 1.25 + subFs * 0.6, subFs, '#a9c9c2', { align: al, min: 9 });
      this.placed.push([bxIn, by, bxIn + bw, by + bh]);
      if (far) this.nameBox.set(w.id, [bxIn, by, bxIn + bw, by + bh]);
      if (far) this.hits.push({ kind: 'ws', id: w.id, ws: w.id, label: w.name, x: bxIn, y: by, w: bw, h: bh });
    }
    this.hits.push({ kind: 'ws', id: w.id, ws: w.id, label: w.name, x: Math.min(fx, fx + fw), y: fy, w: Math.abs(fw), h: Math.max(30, 90 * z) });
    this.hits.push({ kind: 'ws', id: w.id, ws: w.id, label: w.name, x: X(b.ox) - or * 1.4, y: Y(b.oy) - or * 1.4, w: or * 2.8, h: or * 2.8 });
    c.globalAlpha = prev;
  }


  /** Protron: the dial, a ring of fine rays that follows the voice, the abilities ring and the frame. */
  private drawCore(cx: number, cy: number, z: number, T: number): void {
    const c = this.c, R = CORE * z;
    c.strokeStyle = 'rgba(140,230,210,.22)'; c.lineWidth = 1;
    c.beginPath(); c.arc(cx, cy, FRAME * z, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = 'rgba(140,230,210,.08)';
    c.beginPath(); c.arc(cx, cy, (FRAME + 10) * z, 0, Math.PI * 2); c.stroke();
    /* abilities */
    ABILITIES.forEach(([ic], i) => {
      /* Protron's own abilities turn the other way, slower, on their inner orbit */
      const a = (i / ABILITIES.length) * Math.PI * 2 - Math.PI / 2 + Math.PI / ABILITIES.length - this.orbit * 0.6;
      const x = cx + Math.cos(a) * ABIL * z, y = cy + Math.sin(a) * ABIL * z, s = Math.max(6, 24 * z);
      rrect(c, x - s / 2, y - s / 2, s, s, s * 0.22);
      c.fillStyle = 'rgba(16,14,30,.86)'; c.fill(); c.strokeStyle = 'rgba(214,170,255,.42)'; c.lineWidth = 1; c.stroke();
      icon(c, iconPath(ic), x, y, s * 0.62, 'rgba(236,214,255,.92)', 2);
    });
    /* rays */
    c.globalCompositeOperation = 'lighter';
    const n = 96, lv = this.level, act = this.working ? 0.25 : 0;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.rot, long = i % 4 === 0;
      const wob = this.calm ? 0 : Math.sin(i * 1.73 + T * 1.1) * 0.05;
      const r1 = R * 1.04, r2 = R * ((long ? 1.42 : 1.22) + wob + lv * (long ? 0.45 : 0.22) + act * (long ? 0.12 : 0));
      c.strokeStyle = long ? 'rgba(214,170,255,.55)' : 'rgba(255,170,220,.26)';
      c.lineWidth = Math.max(0.6, (long ? 2 : 1) * z);
      c.beginPath(); c.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); c.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); c.stroke();
    }
    if (this.listening || this.working) {
      const p = this.calm ? 0.5 : (T * 0.6) % 1;
      c.strokeStyle = this.working ? `rgba(79,227,200,${(1 - p) * 0.6})` : `rgba(240,160,230,${(1 - p) * 0.6})`;
      c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, R * (1.1 + p * 1.3), 0, Math.PI * 2); c.stroke();
    }
    /* soft lilac and pink light behind the orb (the orb itself is the app's own element, laid over this) */
    glow(c, '200,160,255', cx, cy, R * (2.1 + lv * 0.6), 0.55);
    glow(c, '255,150,210', cx + R * 0.25, cy + R * 0.2, R * 1.5, 0.28);
    c.globalCompositeOperation = 'source-over';
    if (!this.opts.coreEl) {
      /* no orb element (tests, previews without the DOM): a plain glass disc */
      const g = c.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R);
      g.addColorStop(0, '#fbf7ff'); g.addColorStop(0.55, '#e6dcf6'); g.addColorStop(1, '#b9a7e8');
      c.fillStyle = g; c.beginPath(); c.arc(cx, cy, R * (1 + lv * 0.08), 0, Math.PI * 2); c.fill();
    }
    const fs = Math.max(13, 24 * z);
    text(c, 'Protron', cx, cy + (FRAME + 30) * z, fs, '#f3e9ff', { weight: 700, align: 'center', font: DISPLAY, min: 10 });
    const state = this.working ? 'Working' : this.listening ? 'Listening' : 'AI Live Business Manager';
    chip(c, state, cx, cy + (FRAME + 30) * z + fs * 1.25, Math.max(10, 12 * z), this.working ? '#4fe3c8' : '#d9b8ff', 'center');
  }

  /* ── workspace view ───────────────────────────────────────────────── */


  private drawPointer(cam: Cam): void {
    if (!this.ptr.on) return;
    const c = this.c, x = this.sx(cam, this.ptr.x), y = this.sy(cam, this.ptr.y);
    c.save(); c.translate(x, y);
    c.beginPath(); c.moveTo(0, 0); c.lineTo(19, 9.5); c.lineTo(10.5, 11.5); c.lineTo(7, 20); c.closePath();
    c.fillStyle = '#ff9a3c'; c.fill(); c.strokeStyle = '#fff4e6'; c.lineWidth = 1.6; c.lineJoin = 'round'; c.stroke();
    c.font = `600 12px ${DISPLAY}`;
    const tw = c.measureText('Protron').width + 16;
    rrect(c, 16, 16, tw, 21, 10.5); c.fillStyle = '#ff9a3c'; c.fill();
    c.fillStyle = '#2a1100'; c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillText('Protron', 24, 27);
    c.restore();
  }


  /* ── input ────────────────────────────────────────────────────────── */

  private resize(): void {
    const host = this.cv.parentElement ?? this.cv;
    this.W = Math.max(1, host.clientWidth); this.H = Math.max(1, host.clientHeight);
    /* The screen's own sharpness up to 2, held to about 8 million pixels so a large 4K window still draws in time. */
    this.dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1, Math.sqrt(8e6 / (this.W * this.H))));
    this.cv.width = Math.round(this.W * this.dpr); this.cv.height = Math.round(this.H * this.dpr);
    this.cv.style.width = `${this.W}px`; this.cv.style.height = `${this.H}px`;
  }

  private zoomAt(x: number, y: number, f: number): void {
    const cam = this.cam;
    const wx = (x - this.W / 2) / cam.z + cam.x, wy = (y - this.H / 2) / cam.z + cam.y;
    cam.z = Math.max(0.06, Math.min(3.5, cam.z * f));
    cam.x = wx - (x - this.W / 2) / cam.z; cam.y = wy - (y - this.H / 2) / cam.z;
  }

  private hitAt(x: number, y: number): Hit | null {
    for (let i = this.hits.length - 1; i >= 0; i--) { const h = this.hits[i]; if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h; }
    return null;
  }

  /** The workspace under a point: its frame, or its name. */
  private blockUnder(x: number, y: number): Block | undefined {
    const inBox = (r?: [number, number, number, number]) => !!r && x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
    return [...(this.L?.blocks ?? [])].reverse().find(b => inBox([this.sx(this.cam, b.x0), this.sy(this.cam, b.y0), this.sx(this.cam, b.x1), this.sy(this.cam, b.y1)]) || inBox(this.nameBox.get(b.w.id)));
  }

  private click(x: number, y: number): void {
    const h = this.hitAt(x, y);
    if (!h) this.setPick('');
    if (!h) { if (this.selService) this.back(); return; }
    switch (h.kind) {
      case 'ws': { const b = this.blockOf(h.id); this.selService = ''; this.closeLive(); if (b) { this.fly(this.fitBlock(b)); this.opts.onEvent({ type: 'selectGroup', workspaceId: b.w.id, serviceId: this.selCard.get(b.w.id) ?? b.cards[0]?.svc ?? '' }); } break; }
      case 'service': this.command({ type: 'focusService', serviceId: h.id }); break;
      case 'core': this.command({ type: 'overview' }); break;
      case 'card': if (h.ws) { this.selCard.set(h.ws, h.id); this.opts.onEvent({ type: 'selectGroup', workspaceId: h.ws, serviceId: h.id }); } break;
      case 'item': if (h.ws) this.openLive(h.ws, h.id); break;
    }
  }

  private onDown = (e: PointerEvent) => {
    this.cv.setPointerCapture(e.pointerId);
    this.pts.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    this.moved = 0; this.camT = null;
    /* Pressed on a workspace: a drag moves it. One that fills the stage is not a thing to move, so there a drag still moves the map. */
    const b = this.pts.size === 1 && e.button === 0 ? this.blockUnder(e.offsetX, e.offsetY) : undefined;
    this.held = b && (b.x1 - b.x0) * this.cam.z < this.W * 0.6 ? { id: b.w.id, on: false, fx: e.offsetX, fy: e.offsetY } : null;
    if (this.pts.size === 2) { const [a, b] = [...this.pts.values()]; this.pinch = Math.hypot(a.x - b.x, a.y - b.y); }
  };
  private onMove = (e: PointerEvent) => {
    const p = this.pts.get(e.pointerId);
    if (!p) {
      const h = this.hitAt(e.offsetX, e.offsetY);
      if ((h?.id ?? '') !== (this.hoverHit?.id ?? '')) { this.hoverHit = h; this.opts.onEvent({ type: 'hover', label: h?.label ?? null }); }
      this.cv.style.cursor = h ? 'pointer' : 'grab';
      const over = this.blockUnder(e.offsetX, e.offsetY);
      if (over) this.setPick(over.w.id);
      return;
    }
    const cam = this.cam;
    const hold = this.pts.size === 1 ? this.held : null;
    if (hold && !hold.on && Math.hypot(e.offsetX - hold.fx, e.offsetY - hold.fy) >= DRAG_PX) { hold.on = true; this.setPick(hold.id); p.x = hold.fx; p.y = hold.fy; }
    if (hold) {
      if (hold.on) { this.shift(hold.id, (e.offsetX - p.x) / cam.z, (e.offsetY - p.y) / cam.z); this.moved = 99; this.cv.style.cursor = 'move'; }
    } else if (this.pts.size === 1) { cam.x -= (e.offsetX - p.x) / cam.z; cam.y -= (e.offsetY - p.y) / cam.z; this.moved += Math.abs(e.offsetX - p.x) + Math.abs(e.offsetY - p.y); this.cv.style.cursor = 'grabbing'; }
    p.x = e.offsetX; p.y = e.offsetY;
    if (this.pts.size === 2) {
      const [a, b] = [...this.pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinch) this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / this.pinch);
      this.pinch = d; this.moved = 99;
    }
  };
  private onUp = (e: PointerEvent) => {
    const was = this.pts.has(e.pointerId);
    this.pts.delete(e.pointerId);
    const dropped = this.held?.on ? this.held.id : '';
    this.held = null;
    if (dropped) this.settle(dropped);
    if (this.pts.size < 2) this.pinch = 0;
    this.cv.style.cursor = 'grab';
    if (was && e.type === 'pointerup' && this.moved < 6) this.click(e.offsetX, e.offsetY);
  };
  private onWheel = (e: WheelEvent) => { e.preventDefault(); this.camT = null; this.zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015)); };
  /** A key pressed on the map, or on something of the map's that is not the canvas (the arrow buttons). */
  onKey = (e: KeyboardEvent) => {
    if (e.key === '+' || e.key === '=') this.zoomBy(1.3);
    else if (e.key === '-') this.zoomBy(1 / 1.3);
    else if (e.key === 'Escape') this.back();
    else if (e.key === '0') this.fitView();
    else if (e.key in ARROWS) {
      /* With a workspace picked the arrows move it; with none they move the map. */
      e.preventDefault();
      const [dx, dy] = ARROWS[e.key];
      if (this.pick && !this.lives.length) this.nudge(dx, dy);
      else { this.camT = null; this.cam.x += dx * 90 / this.cam.z; this.cam.y += dy * 90 / this.cam.z; }
    }
  };
  private onLeave = () => { if (this.hoverHit) { this.hoverHit = null; this.opts.onEvent({ type: 'hover', label: null }); } };

  private bind(): void {
    const cv = this.cv;
    cv.addEventListener('pointerdown', this.onDown);
    cv.addEventListener('pointermove', this.onMove);
    cv.addEventListener('pointerup', this.onUp);
    cv.addEventListener('pointercancel', this.onUp);
    cv.addEventListener('pointerleave', this.onLeave);
    cv.addEventListener('wheel', this.onWheel, { passive: false });
    cv.addEventListener('keydown', this.onKey);
  }
  private unbind(): void {
    const cv = this.cv;
    cv.removeEventListener('pointerdown', this.onDown);
    cv.removeEventListener('pointermove', this.onMove);
    cv.removeEventListener('pointerup', this.onUp);
    cv.removeEventListener('pointercancel', this.onUp);
    cv.removeEventListener('pointerleave', this.onLeave);
    cv.removeEventListener('wheel', this.onWheel);
    cv.removeEventListener('keydown', this.onKey);
  }
}

/** Sets a style only when it differs, so a still map causes no style work in the page. */
function setStyle(el: HTMLElement, k: 'display' | 'zIndex' | 'transform' | 'width' | 'height' | 'willChange', v: string): void {
  if (el.style[k] !== v) el.style[k] = v;
}

function compact(n: number): string {
  if (n >= 10000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}
