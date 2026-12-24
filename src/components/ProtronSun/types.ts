/**
 * The Protron sun dashboard's data. One shape for the server's answer
 * (`/api/network.php`), the sample network and the canvas scene, so the
 * scene never reads anything the server didn't send.
 *
 * Every number shown on the map comes from here. A number the server does
 * not know is `null`, and the map leaves it out — never a made-up value
 * (the rule of AutoOptimiseAgent.tsx: a monitor is the easiest thing to fake).
 */

/** good: on track · watch: close to target, being watched · bad: needs work. */
export type Status = 'good' | 'watch' | 'bad';

/** A built-in Protected Central service, drawn on the outer ring. */
export interface ServiceDef {
  id: string;
  /** Its name in the navigation (navModel.ts), so the map and the menu agree. */
  name: string;
  /** The screen it opens. */
  path: string;
  /** Key into ICONS (icons.ts). */
  icon: string;
  /** Not built yet: drawn dimmer, with "Coming". */
  coming?: boolean;
}

/** How a service is doing across the account's business workspaces. */
export interface ServiceStat {
  id: string;
  /** Operations on track, watched and needing work (counts). */
  good: number;
  watch: number;
  bad: number;
  /** Work done in the last 7 days (sends, posts, bookings…), or null when not counted. */
  volume: number | null;
  /** What `volume` counts, in a few words ("emails sent"). */
  volumeLabel?: string;
}

/** One piece of work inside a workspace: a campaign, a page, a store, a listing. */
export interface WorkItem {
  id: string;
  name: string;
  /** The one number that decides it, as shown ("Clicks 0.9%"). */
  metric: string;
  status: Status;
  /** Up to 30 recent values of that number, oldest first, for the chart. */
  trend?: number[];
  /** Two to four supporting figures for the side panel. */
  stats?: { label: string; value: string }[];
  /** The re-optimisation engine's note, in plain words, when it has one. */
  note?: string;
  /** Deep link into the module, e.g. "/marketing?campaign=abc". */
  path?: string;
  /** Last change, ISO time. */
  updatedAt?: string;
  /** What its live screen shows (the email, the listing, the page). Absent: the screen shows the numbers. */
  preview?: Preview;
  /**
   * The real screens to open side by side when it is clicked: the module's
   * own page in the app (kind 'app', e.g. "/marketing?campaign=abc"), a
   * published site ('site', e.g. "/s/smile-dental"), or the summary card
   * ('preview'). Absent: one 'app' screen at `path`, or the summary card.
   */
  screens?: LiveTab[];
}

export interface LiveTab {
  id: string;
  /** Its title bar ("Email campaigns", "Live website", "Form replies"). */
  label: string;
  kind: 'app' | 'site' | 'preview' | 'chrome';
  /** App path or site address. 'app' paths open in the app's embed mode. */
  src?: string;
}

/**
 * The live screen's content, by kind of work. The server fills it from the
 * module's own record (a campaign's subject and first lines, a listing's
 * fields); only what the customer would see in that module, never contacts.
 */
export type Preview =
  | { kind: 'email'; from: string; subject: string; preheader?: string; heading: string; body: string[]; cta: string; ctaTop?: boolean }
  | { kind: 'sms'; to: string; messages: string[] }
  | { kind: 'listing'; site: string; title: string; price: string; fields: [string, string][]; status: string }
  | { kind: 'store'; channel: string; rows: { name: string; price: string; note: string; status: Status }[] }
  | { kind: 'page'; url: string; heading: string; sections: string[] }
  | { kind: 'schedule'; title: string; days: { day: string; slots: number; booked: number }[] }
  /** A video or Short: its opening line on screen, one caption per scene, its length. */
  | { kind: 'video'; title: string; hook: string; scenes: string[]; length: string; format: '9:16' | '16:9' };

/**
 * What Protron is doing inside an open live screen. Sent by Protron's actions
 * (and the preview's script) as SunCommand `liveState`; the screen moves its
 * pointer to `cursor`, types `typing` into that field, and shows `patch`
 * over the item's preview until the module's own record catches up.
 */
export interface LiveState {
  itemId: string;
  /** data-k of the field the pointer is on: 'subject', 'cta', 'send', a listing field's label… */
  cursor?: string;
  typing?: { key: string; text: string };
  patch?: Record<string, unknown>;
  /** Which of the item's screens Protron is working in (LiveTab id). */
  screen?: string;
  /** One line at the bottom of the screen: what happened or what waits ("Draft saved. Nothing sent."). */
  banner?: string;
  working?: boolean;
}

/** A workspace's use of one service. */
export interface EngineGroup {
  service: string;
  items: WorkItem[];
}

/** A business workspace (crm_projects row). */
export interface Workspace {
  id: string;
  name: string;
  /** Kind of business, as the customer described it. */
  kind: string;
  /** Share of its operations on track, 0–100, or null with none yet. */
  health: number | null;
  groups: EngineGroup[];
  /** Events in the last hour (sends, replies, bookings, orders): drives the string's flow. */
  pulse: number;
}

export interface Network {
  workspaces: Workspace[];
  services: ServiceStat[];
  updatedAt: string;
  /** True for the built-in sample (preview, empty accounts in demo mode). */
  sample?: boolean;
}

/** What the canvas tells the React side. */
export type SceneEvent =
  | { type: 'view'; view: 'sun' | 'workspace'; workspaceId?: string }
  | { type: 'selectService'; serviceId: string | null }
  | { type: 'selectGroup'; workspaceId: string; serviceId: string }
  | { type: 'selectItem'; workspaceId: string; serviceId: string; itemId: string }
  | { type: 'hover'; label: string | null }
  | { type: 'live'; workspaceId: string; itemId: string }
  | { type: 'liveClosed'; itemId: string }
  /** The live view the customer is working in now (opened, clicked or dragged last): "this" for Protron. */
  | { type: 'liveFocus'; itemId: string | null }
  /** The workspace the move arrows are around, and whether it has been moved from its own place. */
  | { type: 'pick'; workspaceId: string | null; name: string; moved: boolean }
  /** Workspaces were moved: where each one put by hand now is (scene/Scene.ts Places). */
  | { type: 'moved'; places: Record<string, { x: number; y: number }> };

/** What Protron (live voice, typed commands, the demo) asks the map to do. */
export type SunCommand =
  | { type: 'overview' }
  | { type: 'focusWorkspace'; workspaceId: string; serviceId?: string; itemId?: string }
  | { type: 'focusService'; serviceId: string }
  | { type: 'working'; on: boolean }
  | { type: 'listening'; on: boolean }
  | { type: 'openLive'; workspaceId: string; itemId: string }
  /** Closes one live view (itemId) or, without it, the one in focus. */
  | { type: 'closeLive'; itemId?: string }
  | { type: 'closeAllLive' }
  /** What Escape does on the map: close the view in front, else zoom out. Sent by an
      embedded page (App.tsx embed mode), whose frame holds the keyboard once clicked into. */
  | { type: 'back' }
  | { type: 'liveState'; state: LiveState | null };

/** The window event that carries a SunCommand (sunActions.ts sends it). */
export const SUN_EVENT = 'pc-protron-sun';
