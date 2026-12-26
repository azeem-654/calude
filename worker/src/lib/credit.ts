/**
 * Credit: what pay as you go spends, and what a monthly plan spends on AI
 * emails past its month. One credit is one US cent. The prices, packs and
 * limits are CREDIT and FREE_START in lib/allowances.ts; the tables are
 * migration 0130; the route is routes/credit.ts.
 *
 * ── The rule that matters ──
 *
 * Money moves once per thing. Every movement is a ledger row keyed by what it
 * was for (kind, ref), so a retried send, a redelivered webhook or a second
 * press writes nothing new. A wallet's balance is moved by a database trigger
 * on that insert and by nothing else.
 *
 * ── Before or after ──
 *
 * An email is paid for BEFORE it is sent (`reserve`), in one conditional
 * statement: the balance, the day's budget and the free period are checked by
 * the same insert that takes the credit, so two ticks arriving together
 * cannot spend the last four cents twice. If the mail server then refuses it,
 * the credit is given back (`giveBack`). Everything else is checked first and
 * charged once it is made (`charge`), as the plan meters are.
 *
 * Off unless `env.PAYG` is "on" (testing only until the owner releases it).
 */
import { nowIso, type Env } from './db';
import { CREDIT, FREE_START, creditMoney } from './allowances';

export const creditOn = (env: Env): boolean => env.PAYG === 'on';

const DAY = 86_400_000;
const today = (now = new Date()) => now.toISOString().slice(0, 10);

/**
 * none   no wallet yet
 * free   spending the free start; never paid
 * over   never paid, and the free days have passed
 * paid   has bought credit at least once
 */
export type CreditState = 'none' | 'free' | 'over' | 'paid';

export interface Wallet {
  state: CreditState;
  balance: number;
  /** The budget in force today: the customer's own, or the free start's if that is lower. */
  budget: number;
  /** What the customer set. */
  setBudget: number;
  spentToday: number;
  /** What may be spent right now. */
  available: number;
  freeUntil: string | null;
}

const EMPTY: Wallet = { state: 'none', balance: 0, budget: 0, setBudget: CREDIT.dailyBudget, spentToday: 0, available: 0, freeUntil: null };

export async function walletOf(env: Env, subscriber: string, now = new Date()): Promise<Wallet> {
  const w = await env.DB.prepare('SELECT balance, daily_budget AS setBudget, free_until AS freeUntil, paid_at AS paidAt FROM crm_credit_wallets WHERE subscriber = ?')
    .bind(subscriber).first<{ balance: number; setBudget: number; freeUntil: string | null; paidAt: string | null }>().catch(() => null);
  if (!w) return EMPTY;
  const s = await env.DB.prepare("SELECT COALESCE(-SUM(delta), 0) AS n FROM crm_credit_ledger WHERE subscriber = ? AND day = ? AND kind IN ('spend', 'back')")
    .bind(subscriber, today(now)).first<{ n: number }>().catch(() => null);
  const spentToday = Number(s?.n ?? 0);
  const state: CreditState = w.paidAt ? 'paid' : w.freeUntil && w.freeUntil > now.toISOString() ? 'free' : 'over';
  const budget = state === 'paid' ? w.setBudget : Math.min(w.setBudget, FREE_START.perDay);
  return {
    state, balance: Number(w.balance), budget, setBudget: w.setBudget, spentToday, freeUntil: w.freeUntil,
    available: state === 'over' ? 0 : Math.max(0, Math.min(Number(w.balance), budget - spentToday)),
  };
}

/** Why `cost` credits cannot be spent now, in the customer's words. '' when they can. */
export function creditRefusal(w: Wallet, cost: number): string {
  if (w.available >= cost) return '';
  if (w.state === 'none') return 'You have no credit yet. Get your free credit or add some in Plan & billing.';
  if (w.state === 'over') return `Your free credit was for ${FREE_START.days} days and they have passed. Add credit in Plan & billing to carry on; what is left of the free credit comes back with it.`;
  if (w.balance < cost) return `This needs ${creditMoney(cost)} of credit and you have ${creditMoney(Math.max(0, w.balance))}. Add credit in Plan & billing to carry on.`;
  return w.state === 'free' && w.budget === FREE_START.perDay && w.setBudget > FREE_START.perDay
    ? `Today’s ${creditMoney(w.budget)} of free credit is used. It carries on tomorrow (UTC), or add credit in Plan & billing to use your own daily budget.`
    : `Today’s budget of ${creditMoney(w.budget)} is used. It carries on tomorrow (UTC), or raise the daily budget in Plan & billing.`;
}

/** A wallet for somebody who has none. Changes nothing for somebody who has. */
export async function ensureWallet(env: Env, subscriber: string): Promise<void> {
  const at = nowIso();
  await env.DB.prepare('INSERT INTO crm_credit_wallets (subscriber, daily_budget, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(subscriber) DO NOTHING')
    .bind(subscriber, CREDIT.dailyBudget, at, at).run();
}

export async function setBudget(env: Env, subscriber: string, credits: number): Promise<void> {
  await ensureWallet(env, subscriber);
  await env.DB.prepare('UPDATE crm_credit_wallets SET daily_budget = ?, updated_at = ? WHERE subscriber = ?').bind(credits, nowIso(), subscriber).run();
}

export interface Spend { subscriber: string; workspace: string; ref: string; cost: number; what: string }

/**
 * Take credit for something about to happen. True when this thing is paid for
 * — by this call, or by an earlier one that was interrupted before it could
 * say so. The checks are walletOf's, inside the insert.
 */
export async function reserve(env: Env, s: Spend, now = new Date()): Promise<boolean> {
  const at = now.toISOString(), day = today(now);
  const r = await env.DB.prepare(
    `INSERT INTO crm_credit_ledger (kind, ref, subscriber, workspace, delta, what, day, created_at)
     SELECT 'spend', ?1, ?2, ?3, -?4, ?5, ?6, ?7
      WHERE EXISTS (
        SELECT 1 FROM crm_credit_wallets w
         WHERE w.subscriber = ?2 AND w.balance >= ?4 AND (w.paid_at IS NOT NULL OR w.free_until > ?7)
           AND (SELECT COALESCE(-SUM(l.delta), 0) FROM crm_credit_ledger l WHERE l.subscriber = ?2 AND l.day = ?6 AND l.kind IN ('spend', 'back')) + ?4
               <= CASE WHEN w.paid_at IS NULL THEN MIN(w.daily_budget, ?8) ELSE w.daily_budget END)
     ON CONFLICT(kind, ref) DO NOTHING`,
  ).bind(s.ref.slice(0, 300), s.subscriber, s.workspace, s.cost, s.what, day, at, FREE_START.perDay).run();
  if ((r.meta?.changes ?? 0) > 0) return true;
  const had = await env.DB.prepare(
    `SELECT 1 AS x FROM crm_credit_ledger WHERE kind = 'spend' AND ref = ?1 AND subscriber = ?2
       AND NOT EXISTS (SELECT 1 FROM crm_credit_ledger WHERE kind = 'back' AND ref = ?1)`,
  ).bind(s.ref.slice(0, 300), s.subscriber).first();
  return !!had;
}

/**
 * Charge for something already made. It was allowed when it was asked for, so
 * this never refuses: two made at the same moment may take the balance a few
 * cents under zero, and the next thing waits for a top-up.
 */
export async function charge(env: Env, s: Spend, now = new Date()): Promise<void> {
  await ensureWallet(env, s.subscriber);
  await env.DB.prepare(
    `INSERT INTO crm_credit_ledger (kind, ref, subscriber, workspace, delta, what, day, created_at) VALUES ('spend', ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(kind, ref) DO NOTHING`,
  ).bind(s.ref.slice(0, 300), s.subscriber, s.workspace, -Math.abs(s.cost), s.what, today(now), now.toISOString()).run();
}

/**
 * Give back what one thing cost, once. Nothing when it was never charged. It
 * is dated the day it was spent, so an email refused just after midnight does
 * not hand today's budget four extra cents.
 */
export async function giveBack(env: Env, ref: string, note = ''): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO crm_credit_ledger (kind, ref, subscriber, workspace, delta, what, note, day, created_at)
     SELECT 'back', ref, subscriber, workspace, -delta, what, ?2, day, ?3 FROM crm_credit_ledger WHERE kind = 'spend' AND ref = ?1
     ON CONFLICT(kind, ref) DO NOTHING`,
  ).bind(ref.slice(0, 300), note.slice(0, 200), nowIso()).run();
}

/** One of the month's free reply drafts, counted. False when they are used, and the draft is an AI request like any other. */
export async function takeFreeReply(env: Env, subscriber: string, workspace: string, ref: string, now = new Date()): Promise<boolean> {
  const n = await env.DB.prepare("SELECT COALESCE(SUM(CASE kind WHEN 'spend' THEN 1 ELSE -1 END), 0) AS n FROM crm_credit_ledger WHERE subscriber = ? AND day >= ? AND kind IN ('spend', 'back') AND what = 'reply'")
    .bind(subscriber, `${today(now).slice(0, 7)}-01`).first<{ n: number }>();
  if (Number(n?.n ?? 0) >= CREDIT.freeReplies) return false;
  await charge(env, { subscriber, workspace, ref, cost: 0, what: 'reply' }, now);
  return true;
}

/* ── The free start ──────────────────────────────────────────────────────── */

/**
 * Who a person or business is, for "once each": their sign-in address, the
 * mailbox they send from, and their company's domain. Gmail reads
 * "a.zeem+x@" and "azeem@" as one mailbox, so both are one person here; a
 * consumer provider's domain (gmail.com) names nobody and is left out.
 */
export function identitiesOf(emails: string[], isFreeMail: (domain: string) => boolean): string[] {
  const out = new Set<string>();
  for (const raw of emails) {
    const [local = '', domain0 = ''] = raw.trim().toLowerCase().split('@');
    if (!local || !domain0) continue;
    const domain = domain0 === 'googlemail.com' ? 'gmail.com' : domain0;
    const person = local.split('+')[0];
    out.add(`mail:${domain === 'gmail.com' ? person.replace(/\./g, '') : person}@${domain}`);
    if (!isFreeMail(domain)) out.add(`domain:${domain}`);
  }
  return [...out];
}

/** Kept as hashes: enough to know a second claim, and no list of people's addresses once an account is closed. */
async function hashed(identities: string[]): Promise<string[]> {
  return Promise.all(identities.map(async i => {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`free-start:${i}`));
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
  }));
}

export async function claimedAlready(env: Env, identities: string[]): Promise<boolean> {
  if (!identities.length) return false;
  const r = await env.DB.prepare(`SELECT 1 AS x FROM crm_credit_claims WHERE identity IN (${identities.map(() => '?').join(',')}) LIMIT 1`)
    .bind(...await hashed(identities)).first();
  return !!r;
}

export async function freeStartsToday(env: Env, now = new Date()): Promise<number> {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM crm_credit_ledger WHERE kind = 'free' AND created_at >= ?")
    .bind(today(now)).first<{ n: number }>();
  return Number(r?.n ?? 0);
}

/**
 * The $30. One batch, which D1 runs as a transaction: if any identity has
 * been claimed before, its primary key refuses and no part of it happens.
 */
export async function grantFreeStart(env: Env, subscriber: string, workspace: string, identities: string[], now = new Date()): Promise<boolean> {
  if (!identities.length) return false;
  await ensureWallet(env, subscriber);
  const at = now.toISOString();
  const keys = await hashed(identities);
  try {
    await env.DB.batch([
      ...keys.map(i => env.DB.prepare('INSERT INTO crm_credit_claims (identity, subscriber, created_at) VALUES (?, ?, ?)').bind(i, subscriber, at)),
      env.DB.prepare('UPDATE crm_credit_wallets SET free_until = ? WHERE subscriber = ?').bind(new Date(now.getTime() + FREE_START.days * DAY).toISOString(), subscriber),
      env.DB.prepare("INSERT INTO crm_credit_ledger (kind, ref, subscriber, workspace, delta, what, note, day, created_at) VALUES ('free', ?, ?, ?, ?, 'free', '', ?, ?)")
        .bind(`free:${subscriber}`, subscriber, workspace, FREE_START.credits, today(now), at),
    ]);
    return true;
  } catch { return false; }
}

/** Credit the install owner gives by hand. For somebody who has never paid it can be spent for the free start's days, at its pace. */
export async function gift(env: Env, subscriber: string, credits: number, by: string, now = new Date()): Promise<void> {
  await ensureWallet(env, subscriber);
  const at = now.toISOString(), until = new Date(now.getTime() + FREE_START.days * DAY).toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE crm_credit_wallets SET free_until = CASE WHEN free_until > ?1 THEN free_until ELSE ?1 END WHERE subscriber = ?2").bind(until, subscriber),
    env.DB.prepare("INSERT INTO crm_credit_ledger (kind, ref, subscriber, workspace, delta, what, note, day, created_at) VALUES ('gift', ?, ?, '', ?, 'gift', ?, ?, ?)")
      .bind(`gift:${crypto.randomUUID()}`, subscriber, credits, `Given by ${by}`.slice(0, 200), today(now), at),
  ]);
}

/* ── Bought ──────────────────────────────────────────────────────────────── */

export interface CreditOrder { id: string; subscriber: string; workspace: string; credits: number; amount_cents: number; currency: string; status: string; payment_ref: string; session_id: string }

/**
 * A credit payment arrived. The order moves once, from `pending`; the ledger
 * row is keyed by the order, so even a move that is repeated adds nothing.
 * An amount or currency that is not the order's is held for the owner to look
 * at, never credited: 1,000 VND is not $10.
 */
export async function creditPaid(env: Env, orderId: string, paid: { amountCents?: number; currency?: string; paymentRef?: string; sessionId?: string }): Promise<'credited' | 'held' | 'already' | 'unknown'> {
  const o = await env.DB.prepare('SELECT * FROM crm_credit_orders WHERE id = ?').bind(orderId).first<CreditOrder>();
  if (!o) return 'unknown';
  if (o.status !== 'pending') return 'already';
  const right = (paid.currency || o.currency).toUpperCase() === o.currency && (paid.amountCents === undefined || paid.amountCents === o.amount_cents);
  const at = nowIso();
  if (!right) {
    await env.DB.prepare("UPDATE crm_credit_orders SET status = 'held', payment_ref = ? WHERE id = ? AND status = 'pending'").bind(paid.paymentRef ?? '', o.id).run();
    return 'held';
  }
  await ensureWallet(env, o.subscriber);
  await env.DB.batch([
    env.DB.prepare("UPDATE crm_credit_orders SET status = 'paid', paid_at = ?, payment_ref = ?, session_id = CASE WHEN ? = '' THEN session_id ELSE ? END WHERE id = ? AND status = 'pending'")
      .bind(at, paid.paymentRef ?? '', paid.sessionId ?? '', paid.sessionId ?? '', o.id),
    env.DB.prepare('UPDATE crm_credit_wallets SET paid_at = COALESCE(paid_at, ?) WHERE subscriber = ?').bind(at, o.subscriber),
    env.DB.prepare("INSERT INTO crm_credit_ledger (kind, ref, subscriber, workspace, delta, what, day, created_at) VALUES ('purchase', ?, ?, ?, ?, 'purchase', ?, ?) ON CONFLICT(kind, ref) DO NOTHING")
      .bind(o.id, o.subscriber, o.workspace, o.credits, at.slice(0, 10), at),
  ]);
  return 'credited';
}

/**
 * A credit payment was refunded or disputed: its credit goes back out, in
 * proportion, even when it has been spent — the balance may go below zero, and
 * everything that costs credit then waits. Matched on our own order id, on the
 * processor's id for the payment, or on its id for the checkout, and on
 * nothing looser. False when it is not a credit payment.
 *
 * `soFar`: the amount is everything reversed on this payment up to now
 * (Stripe); otherwise it is this one refund's own (Creem).
 */
export async function creditReversed(env: Env, by: {
  orderId?: string; paymentRef?: string; checkoutRef?: string; reversedCents: number; ofCents: number; soFar: boolean; eventKey: string;
}): Promise<boolean> {
  const find = (col: 'id' | 'payment_ref' | 'session_id', v?: string) => v
    ? env.DB.prepare(`SELECT * FROM crm_credit_orders WHERE ${col} = ?`).bind(v).first<CreditOrder>() : Promise.resolve(null);
  const o = await find('id', by.orderId) ?? await find('payment_ref', by.paymentRef) ?? await find('session_id', by.checkoutRef);
  if (!o) return false;
  if (o.status !== 'paid' && o.status !== 'reversed') return true;
  const gone = await env.DB.prepare("SELECT COALESCE(-SUM(delta), 0) AS n FROM crm_credit_ledger WHERE kind = 'reversal' AND what = ?").bind(o.id).first<{ n: number }>();
  const share = by.ofCents > 0 ? Math.min(1, by.reversedCents / by.ofCents) : 1;
  const before = Number(gone?.n ?? 0), due = Math.ceil(o.credits * share);
  const take = Math.min(o.credits - before, by.soFar ? due - before : due);
  if (take > 0) {
    const at = nowIso();
    await env.DB.batch([
      env.DB.prepare("UPDATE crm_credit_orders SET status = 'reversed' WHERE id = ?").bind(o.id),
      env.DB.prepare("INSERT INTO crm_credit_ledger (kind, ref, subscriber, workspace, delta, what, day, created_at) VALUES ('reversal', ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(kind, ref) DO NOTHING")
        .bind(`${o.id}:${by.eventKey}`.slice(0, 300), o.subscriber, o.workspace, -take, o.id, at.slice(0, 10), at),
    ]);
  }
  return true;
}
