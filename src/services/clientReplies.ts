/**
 * The client finder's Inbox, from the browser's side
 * (worker/src/routes/clientReplies.ts). What an answer may say, and whether one
 * goes by itself, is decided on the server; this shows it and passes on the presses.
 *
 * The newest conversations are read by the menu, the dashboard and the Inbox at
 * once, so there is one copy of them here.
 */
import { useEffect, useState } from 'react';
import { API_BASE } from './apiBase';
import { sessionToken } from './auth';
import type { CampaignReply } from './clientCampaign';
import { getActiveAccountId } from './tenancy';
import type { Box, Fact, Rules, RulesView, Sort, TalkOpen, TalkView } from '../../worker/src/lib/clientRepliesPlan';

export type { Box, Fact, Rules, Sort, TalkOpen, TalkView };
export interface TalkCounts { open: number; hot: number; all: number }
export interface TalkPage extends CampaignReply { show: Box; talks: TalkView[]; counts: TalkCounts }
export interface TalkReply extends CampaignReply { talk: TalkOpen; sent?: boolean; /** What to say about how it went. */ told?: string }
export interface RulesReply extends CampaignReply, RulesView {}
export interface Attached { name: string; mime: string; size: number; base64: string }

const ask = (action: string, extra: Record<string, unknown>) => fetch(`${API_BASE}/api/client-replies.php`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, token: sessionToken(), accountId: getActiveAccountId(), ...extra }),
});
const LOST = { success: false, offline: true, error: 'Could not reach the server. Check your connection.' };
async function call<T>(action: string, extra: Record<string, unknown>): Promise<T & CampaignReply> {
  try { return await (await ask(action, extra)).json() as T & CampaignReply; } catch { return LOST as T & CampaignReply; }
}
export const listTalks = (projectId: string, show: Box, offset = 0) => call<TalkPage>('list', { projectId, show, offset });
export const openTalk = (id: string) => call<TalkReply>('open', { id });
export const draftTalk = (id: string, note: string) => call<TalkReply>('draft', { id, note });
export const sendTalk = (id: string, what: { last: string; key: string; body: string; files: Attached[] }) => call<TalkReply>('send', { id, ...what });
export const holdTalk = (id: string) => call<TalkReply>('hold', { id });
export const sortTalk = (id: string, sort: Sort) => call<TalkReply>('sort', { id, sort });
export const doneTalk = (id: string, on: boolean) => call<TalkReply>('done', { id, on });
export const readRules = (projectId: string) => call<RulesReply>('rules', { projectId });
export const saveRules = (projectId: string, what: { rules?: Partial<Rules>; facts?: Pick<Fact, 'id' | 'text'>[] }) => call<RulesReply>('save', { projectId, ...what });
export const factsFromSite = (projectId: string) => call<RulesReply>('facts', { projectId });

/** A file they sent, saved to this computer. It is never opened here: nobody knows what a stranger sends. */
export async function saveFile(id: string, reply: string, index: number, name: string): Promise<string> {
  try {
    const r = await ask('file', { id, reply, index });
    if (!/octet-stream/.test(r.headers.get('Content-Type') ?? '')) return (await r.json() as CampaignReply).error ?? 'That file could not be read.';
    const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return '';
  } catch { return LOST.error; }
}

/* ── The one copy of the newest ones ── */

export interface TalkList { state: 'loading' | 'ready' | 'unreadable'; rows: TalkView[]; counts: TalkCounts; at: number }
const NONE: TalkList = { state: 'loading', rows: [], counts: { open: 0, hot: 0, all: 0 }, at: 0 };
const store = new Map<string, TalkList>(), listeners = new Set<() => void>(), asking = new Map<string, Promise<void>>();
export function refreshTalks(projectId: string): Promise<void> {
  const going = asking.get(projectId);
  if (going) return going;
  const p = listTalks(projectId, 'all').then(r => {
    const was = store.get(projectId);
    /* What was read before stays when a later reading fails. */
    if (r.success) store.set(projectId, { state: 'ready', rows: r.talks, counts: r.counts, at: Date.now() });
    else if (was?.state !== 'ready') store.set(projectId, { ...NONE, state: 'unreadable', at: Date.now() });
    for (const fn of listeners) fn();
  }).finally(() => { asking.delete(projectId); });
  asking.set(projectId, p);
  return p;
}
export function useTalks(projectId: string | undefined): TalkList {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!projectId) return;
    const on = () => tick(n => n + 1);
    listeners.add(on);
    if (Date.now() - (store.get(projectId)?.at ?? 0) > 20_000) void refreshTalks(projectId);
    const t = window.setInterval(() => { if (!document.hidden) void refreshTalks(projectId); }, 60_000);
    return () => { listeners.delete(on); window.clearInterval(t); };
  }, [projectId]);
  return (projectId && store.get(projectId)) || NONE;
}
