/**
 * Automatic management of the client finder's campaigns, from the browser's
 * side (worker/src/routes/clientManage.ts). What it decides and every limit are
 * the server's; this shows them and passes on the presses.
 */
import { useEffect, useState } from 'react';
import { API_BASE } from './apiBase';
import { sessionToken } from './auth';
import { refreshCampaigns, type CampaignReply } from './clientCampaign';
import { getActiveAccountId } from './tenancy';
import type { ManageView } from '../../worker/src/lib/clientManagePlan';

export type { Did, ManageView, Suggestion } from '../../worker/src/lib/clientManagePlan';
export interface ManageReply extends CampaignReply { manage: ManageView }

const store = new Map<string, { at: number; manage: ManageView | null; bad: boolean }>();
const listeners = new Set<() => void>();
async function call(action: string, projectId: string, extra: Record<string, unknown> = {}): Promise<ManageReply> {
  let r: ManageReply;
  try {
    r = await (await fetch(`${API_BASE}/api/client-manage.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, token: sessionToken(), accountId: getActiveAccountId(), projectId, ...extra }),
    })).json() as ManageReply;
  } catch {
    r = { success: false, offline: true, error: 'Could not reach the server. Check your connection.' } as ManageReply;
  }
  if (r.success || action === 'get') {
    /* What was read before stays on the screen when a later reading fails. */
    store.set(projectId, { at: Date.now(), manage: r.success ? r.manage : store.get(projectId)?.manage ?? null, bad: !r.success });
    for (const fn of listeners) fn();
  }
  return r;
}
export const refreshManage = (projectId: string) => call('get', projectId);
/** A press that changes campaigns too: their list is read again before this answers. */
const press = async (action: string, projectId: string, extra: Record<string, unknown>) => {
  const r = await call(action, projectId, extra);
  if (r.success) await refreshCampaigns(projectId);
  return r;
};
export const setManage = (projectId: string, next: { auto?: boolean; dayCap?: number | '' }) => press('set', projectId, next);
export const holdAll = (projectId: string, on: boolean) => press('hold', projectId, { on });

const FRESH_MS = 20_000, EVERY_MS = 60_000;
export function useManage(projectId: string | undefined): { manage: ManageView | null; bad: boolean } {
  const [, tick] = useState(0);
  const now = (projectId && store.get(projectId)) || { manage: null, bad: false };
  useEffect(() => {
    if (!projectId) return;
    const on = () => tick(n => n + 1);
    listeners.add(on);
    if (Date.now() - (store.get(projectId)?.at ?? 0) > FRESH_MS) void refreshManage(projectId);
    const t = window.setInterval(() => { if (!document.hidden) void refreshManage(projectId); }, EVERY_MS);
    return () => { listeners.delete(on); window.clearInterval(t); };
  }, [projectId]);
  return now;
}
