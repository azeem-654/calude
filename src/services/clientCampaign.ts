/**
 * The client finder's campaigns, from the browser's side
 * (worker/src/routes/clientCampaign.ts). Who is looked for, who was found and
 * who may be written to are kept on the server; this asks and shows.
 *
 * The list of campaigns is read by the menu, the dashboard, the Campaigns
 * screen and Approvals at once, so there is one copy of it here. A campaign
 * that is open puts its newest self into that copy (`noteCampaign`).
 */
import { useEffect, useState } from 'react';
import { API_BASE } from './apiBase';
import { sessionToken } from './auth';
import { getActiveAccountId } from './tenancy';
import type { Brief, CampaignView, ImportRow, Said } from '../../worker/src/lib/clientCampaignPlan';
import type { Who } from '../../worker/src/lib/peoplePlan';
import type { Road } from '../../worker/src/lib/sendNetworkPlan';

export type { Brief, CampaignView, Counts, ImportRow, Op, Said } from '../../worker/src/lib/clientCampaignPlan';
export interface CampaignReply { success?: boolean; error?: string; field?: string; code?: string; offline?: boolean; /** It would turn this many people away. */ confirm?: number }
export interface Opened extends CampaignReply { campaign: CampaignView; /** Left out by an answer about its emails only. */ log?: Said[]; /** Whether our mailboxes can send. */ road: Road }
export interface Person { id: string; ref: string; name: string; email: string; phone: string; website: string; address: string; category: string; person: string; role: string; emailStatus: string; place: string; why: string; about: string; no: string; foundAt: string; /** How the person was found, and whether the address is their own. */ who: Who | null }
export type Stage = 'waiting' | 'approved' | 'no';
export interface People extends CampaignReply { stage: Stage; offset: number; total: number; last: string; noSite: number; /** How many have a work address of their own. */ own: number; kinds: { kind: string; n: number }[]; people: Person[] }

async function call<T>(action: string, extra: Record<string, unknown> = {}): Promise<T & CampaignReply> {
  try {
    const r = await fetch(`${API_BASE}/api/client-campaign.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, token: sessionToken(), accountId: getActiveAccountId(), ...extra }),
    });
    return await r.json() as T & CampaignReply;
  } catch {
    return { success: false, offline: true, error: 'Could not reach the server. Check your connection.' } as T & CampaignReply;
  }
}
const one = async <T = object>(action: string, id: string, extra: Record<string, unknown> = {}): Promise<Opened & T> => {
  const r = await call<Opened & T>(action, { id, ...extra });
  if (r.success && r.campaign) noteCampaign(r.campaign);
  return r;
};

export const readCampaign = (id: string) => one('get', id);
export const stepCampaign = (id: string) => one('step', id);
export const saveCampaign = (id: string, what: { name?: string; brief?: Partial<Brief>; confirm?: boolean }) => one('save', id, what);
export const chatCampaign = (id: string, text: string) => one('chat', id, { text });
export const answerCampaign = (id: string, entry: string, yes: boolean) => one('answer', id, { entry, yes });
export const undoCampaign = (id: string, entry: string, confirm = false) => one('undo', id, { entry, confirm });
export const sameCampaign = (id: string, entry: string, confirm = false) => one<{ changed: number }>('same', id, { entry, confirm });
export const moreCampaign = (id: string) => one('more', id);
export const writeCampaign = (id: string, ref = '', note = '') => one('write', id, { ref, note });
export const retryCampaign = (id: string) => one('retry', id);
export const runCampaign = (id: string, on: boolean) => one(on ? 'start' : 'stop', id);
export const readPeople = (id: string, stage: Stage, offset = 0) => call<People>('people', { id, stage, offset });
export const approvePeople = (id: string, who: { ids: string[] } | { all: true; before: string; expect: number }) => one<{ approved: number; left: number }>('approve', id, who);
export const movePeople = (id: string, what: 'unapprove' | 'remove' | 'restore', ids: string[], why = '') => one(what, id, { ids, why });
export async function deleteCampaign(id: string, projectId: string): Promise<CampaignReply> {
  const r = await call('delete', { id });
  if (r.success) put(projectId, (store.get(projectId)?.rows ?? []).filter(c => c.id !== id));
  return r;
}
export async function createCampaign(projectId: string, name: string, place: string): Promise<Opened> {
  const r = await call<Opened>('create', { projectId, name, place });
  if (r.success) noteCampaign(r.campaign);
  return r;
}

export interface Imported { ok: boolean; id: string; added: number; bad: number; same: number; over: number; error: string; field?: string }
const CHUNK = 500;
/** A list goes up in pieces. One that stops half way says how far it got, and keeps what arrived. */
export async function importCampaign(projectId: string, name: string, rows: ImportRow[], onPiece: (done: number) => void): Promise<Imported> {
  const out: Imported = { ok: true, id: '', added: 0, bad: 0, same: 0, over: 0, error: '' };
  for (let i = 0; i < rows.length; i += CHUNK) {
    const r = await call<Opened & { added: number; bad: number; same: number; over: number }>('import', { id: out.id, projectId, name, rows: rows.slice(i, i + CHUNK) });
    if (!r.success) return { ...out, ok: false, error: r.error || 'The list could not be added.', field: r.field };
    out.id = r.campaign.id; out.added += r.added; out.bad += r.bad; out.same += r.same; out.over += r.over;
    noteCampaign(r.campaign);
    onPiece(Math.min(rows.length, i + CHUNK));
  }
  return out;
}

/* ── The one copy of the list ── */

export interface CampaignList { state: 'loading' | 'ready' | 'unreadable'; rows: CampaignView[]; at: number }
const NONE: CampaignList = { state: 'loading', rows: [], at: 0 };
const store = new Map<string, CampaignList>();
const listeners = new Set<() => void>();
const asking = new Map<string, Promise<void>>();
function put(projectId: string, rows: CampaignView[], state: CampaignList['state'] = 'ready') {
  store.set(projectId, { state, rows, at: Date.now() });
  for (const fn of listeners) fn();
}
export function noteCampaign(c: CampaignView) {
  const now = store.get(c.projectId);
  if (!now || now.state !== 'ready') return;
  put(c.projectId, now.rows.some(x => x.id === c.id) ? now.rows.map(x => (x.id === c.id ? c : x)) : [c, ...now.rows]);
}
export function refreshCampaigns(projectId: string): Promise<void> {
  const going = asking.get(projectId);
  if (going) return going;
  const p = call<{ campaigns: CampaignView[] }>('list', { projectId }).then(r => {
    const was = store.get(projectId);
    if (r.success) put(projectId, r.campaigns);
    /* What was read before stays on the screen. */
    else if (!was || was.state !== 'ready') put(projectId, [], 'unreadable');
  }).finally(() => { asking.delete(projectId); });
  asking.set(projectId, p);
  return p;
}
const FRESH_MS = 20_000, EVERY_MS = 30_000;
/** The campaigns of a business workspace, kept fresh while one of them is being worked on. */
export function useCampaigns(projectId: string | undefined): CampaignList {
  const [, tick] = useState(0);
  const list = (projectId && store.get(projectId)) || NONE;
  const working = list.rows.some(c => c.state === 'working' || c.sendOn);
  useEffect(() => {
    if (!projectId) return;
    const on = () => tick(n => n + 1);
    listeners.add(on);
    if (Date.now() - (store.get(projectId)?.at ?? 0) > FRESH_MS) void refreshCampaigns(projectId);
    return () => { listeners.delete(on); };
  }, [projectId]);
  useEffect(() => {
    if (!projectId || !working) return;
    const t = window.setInterval(() => { if (!document.hidden) void refreshCampaigns(projectId); }, EVERY_MS);
    return () => window.clearInterval(t);
  }, [projectId, working]);
  return list;
}
/** People who wait for the customer's yes, and emails that do. */
export const waitingOf = (rows: CampaignView[]) => rows.reduce((n, c) => n + c.counts.waiting + c.mails.read, 0);
