/**
 * Pay as you go and credit, from the browser's side — /api/credit.php
 * (worker/src/routes/credit.ts). Prices and packs are the Worker's own table
 * (worker/src/lib/allowances.ts CREDIT, FREE_START), so a screen cannot say a
 * price the server does not charge. The incubator switch is `payg`.
 */
import { API_BASE } from './apiBase';
import { sessionToken } from './auth';
import { getActiveAccountId } from './tenancy';
import { hasResearch } from '../../worker/src/lib/emailStyle';
import type { EmailSequence } from '../types/marketing';

export interface Wallet {
  state: 'none' | 'free' | 'over' | 'paid';
  balance: number; budget: number; setBudget: number; spentToday: number; available: number; freeUntil: string | null;
}
export interface HistoryRow { day: string; kind: string; what: string; n: number; credits: number }
export interface CreditStatus {
  onPayg: boolean; canStart: boolean; kind: string; planId: string; planName: string; isPayer: boolean;
  wallet: Wallet;
  free: { given: boolean; ready: boolean; why: string; need: '' | 'mailbox' | 'plan' };
  buy: { ok: boolean; why: string };
  history: HistoryRow[];
}
export type Answer<T> = T & { success?: boolean; error?: string; message?: string; field?: string; code?: string };

async function call<T>(action: string, extra: Record<string, unknown> = {}): Promise<Answer<T>> {
  try {
    const r = await fetch(`${API_BASE}/api/credit.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: sessionToken(), accountId: getActiveAccountId(), action, ...extra }),
    });
    return await r.json() as Answer<T>;
  } catch {
    return { success: false, error: 'Could not reach the server. Check your connection and try again.' } as Answer<T>;
  }
}

type WithCredit = { credit: CreditStatus };
export const creditStatus = () => call<WithCredit>('status');
export const startPayg = () => call<WithCredit>('start');
export const claimFree = () => call<WithCredit>('free');
export const setDailyBudget = (dollars: number) => call<WithCredit>('budget', { dollars });
export const buyCredit = (pack: number) => call<{ url: string }>('buy', { pack });

/* ── The install owner's ── */
export interface CreditCustomer { email: string; balance: number; paidAt: string | null; freeUntil: string | null; startedAt: string; spent: number; boughtCents: number }
export interface CreditOverview { customers: CreditCustomer[]; held: { id: string; email: string; amountCents: number; at: string }[]; freeToday: number; freeLimit: number; testing: boolean }
export const creditOverview = () => call<CreditOverview>('overview');
export const giveCredit = (email: string, dollars: number) => call<{ wallet: Wallet }>('gift', { email, dollars });
export const makeTestCustomer = () => call<{ email: string; password: string }>('test_customer');

/** The server's rule for "the AI wrote this campaign" (allowanceStore.ts writtenByAi), for the browser's own sending pass. */
const AI_MADE = new Set(['autopilot', 'business-wizard', 'content-plan', 'video-campaign', 'video-studio', 'ai-sales-agent', 'business-flow', 'ai-staff']);
export const writtenByAi = (s: EmailSequence): boolean =>
  AI_MADE.has(String((s as { source?: { origin?: string } }).source?.origin ?? '')) || s.steps.some(x => hasResearch(x.body ?? ''));
