/**
 * Sending a campaign of the client finder, from the browser's side
 * (worker/src/routes/clientSending.ts), and the owner's sending network
 * (worker/src/routes/sendNetwork.ts). What may go, and when, is decided on the
 * server at the moment of sending; this shows it and passes on the presses.
 */
import { API_BASE } from './apiBase';
import { sessionToken } from './auth';
import { noteCampaign, type CampaignReply, type Opened } from './clientCampaign';
import { getActiveAccountId } from './tenancy';
import type { MailView, NetworkView, Sending } from '../../worker/src/lib/sendNetworkPlan';

export type { MailView, NetworkView, Sending };
export type Show = 'read' | 'ready' | 'later' | 'sent' | 'not';
export interface Mails extends CampaignReply { show: Show; offset: number; total: number; last: string; mails: MailView[] }
export interface SentPage extends CampaignReply { total: number; mails: (MailView & { answered: boolean })[] }
export interface ReplyView { id: string; kind: 'reply' | 'stop' | 'auto'; email: string; fromName: string; subject: string; body: string; at: string; campaignId: string; campaign: string | null; business: string | null; toSubject: string | null; toBody: string | null }
export interface RepliesPage extends CampaignReply { total: number; replies: ReplyView[] }

async function call<T>(path: string, action: string, extra: Record<string, unknown> = {}): Promise<T & CampaignReply> {
  try {
    const r = await fetch(`${API_BASE}/api/${path}.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, token: sessionToken(), accountId: getActiveAccountId(), ...extra }),
    });
    return await r.json() as T & CampaignReply;
  } catch {
    return { success: false, offline: true, error: 'Could not reach the server. Check your connection.' } as T & CampaignReply;
  }
}
const one = async <T = object>(action: string, id: string, extra: Record<string, unknown> = {}): Promise<Opened & T> => {
  const r = await call<Opened & T>('client-sending', action, { id, ...extra });
  if (r.success && r.campaign) noteCampaign(r.campaign);
  return r;
};
export const startSending = (id: string, sending: Partial<Sending>) => one('start', id, { sending });
export const setSending = (id: string, sending: Partial<Sending>) => one('set', id, { sending });
export const pauseSending = (id: string) => one('pause', id);
export const writeNext = (id: string) => one<{ wrote: number }>('write', id);
export const readMails = (id: string, show: Show, offset = 0) => call<Mails>('client-sending', 'mails', { id, show, offset });
export const okMails = (id: string, who: { ids: string[] } | { all: true; before: string; expect: number }) => one<{ changed: number }>('ok', id, who);
export const skipMail = (id: string, mail: string) => one('skip', id, { ids: [mail] });
export const editMail = (id: string, mail: string, subject: string, body: string) => one('edit', id, { mail, subject, body });
export const sentMails = (projectId: string, show: 'sent' | 'not', offset = 0) => call<SentPage>('client-sending', 'sent', { projectId, show, offset });
export const replies = (projectId: string, offset = 0) => call<RepliesPage>('client-sending', 'replies', { projectId, offset });

export interface NetworkReply extends CampaignReply { network: NetworkView }
export const network = (action: 'get' | 'server' | 'domain' | 'check' | 'remove' | 'boxes' | 'switch', extra: Record<string, unknown> = {}) => call<NetworkReply>('send-network', action, extra);
export const networkZones = () => call<{ zones: { domain: string; status: string; why: string }[] }>('send-network', 'choose');
