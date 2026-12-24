import type { LiveTab, WorkItem } from '../types';
import { serviceById } from '../services';

/**
 * One screen of a live view, in world units (the DOM is laid out at this CSS size, then scaled).
 * Twice as wide as it is tall, as a desktop window is (owner, 2026-12-24: "make it look more
 * wider"; it was 880 × 640). The embedded page is laid out at EMBED_W (LiveScreen.tsx) and shown
 * at 97%, so at working size its text reads like the app's own.
 */
export const SCREEN_W = 1400, SCREEN_H = 700, SCREEN_GAP = 28, LIVE_HEAD = 58, LIVE_FOOT = 46, MAX_SCREENS = 3;

/** The screens an item opens: its own list, else its module page, else the summary card. */
export function screensOf(item: WorkItem, serviceId: string): LiveTab[] {
  if (item.screens?.length) return item.screens.slice(0, MAX_SCREENS);
  const path = item.path ?? serviceById(serviceId)?.path;
  return path ? [{ id: 'app', label: serviceById(serviceId)?.name ?? 'Protected Central', kind: 'app', src: path }] : [{ id: 'preview', label: item.name, kind: 'preview' }];
}

/** The whole live view's size for n screens side by side. */
export function liveSize(n: number): { w: number; h: number } {
  const k = Math.max(1, Math.min(MAX_SCREENS, n));
  return { w: k * SCREEN_W + (k - 1) * SCREEN_GAP + 32, h: SCREEN_H + LIVE_HEAD + LIVE_FOOT + 24 };
}
