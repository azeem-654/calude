/**
 * Office mode and AI staff — the server's rules (docs/claude/office.md).
 *
 * routes/office.ts is the HTTP side; this file holds what the route and the
 * cron share: whose office it is, which bills are open, what a payment
 * changes, the staff's work, and the manager's morning summary.
 *
 * ── Whose money ──
 *
 * The operator billing its own subscribers, like routes/billing.ts: card
 * payments on the operator's processor (a one-time checkout per bill, its
 * reference `office-bill-<id>`, so the subscription webhook never mistakes it
 * for a plan payment), PKR on the operator's own PayFast merchant account
 * (crm_install_providers kind `payfast_platform`), never a workspace's
 * crm_payfast_config. Amounts come from the plan table (lib/allowances.ts)
 * through lib/officeBill.ts, never from a request.
 *
 * ── What the staff may do ──
 *
 * Draft. Every task's output is a draft kept on the staff page; anything that
 * would leave the app (an email, a post, an invoice, a call) waits for the
 * owner's approval. Approving it records the owner's OK and, where the module
 * keeps drafts, puts it there as a draft (placeApproved) — the staff never
 * send, post or charge anything themselves.
 *
 * ── Working hours ──
 *
 * Each salary includes working hours a month (StaffRole.hours); each AI call a
 * staff member makes takes a fixed time from them (STAFF_WORK_MINUTES) and
 * does not spend the workspace's AI credits. When they run out the owner is
 * asked, once a month, whether to buy overtime (an `overtime` bill); until
 * then the work waits in status `overtime`, and starts again when it is paid
 * or on the 1st.
 */
import {
  OFFICE_TRIAL, STAFF_ROLES, STAFF_WORK_MINUTES, addOnPrice, callerPlan, officePlan, periodOf, staffRole,
  type Interval, type OfficeCurrency, type OvertimePack, type StaffRole, type StaffWork,
} from './allowances';
import {
  belowMinimum, billLines, billTotal, firstPeriod, leaveAt, monthEndOf, nextPeriod, noticeAt, overtimeLine, share,
  type BillKind, type BillLine, type Period, type Shape,
} from './officeBill';
import { designFromPost } from './projectAgents';
import { check as checkAllowance, record as recordAllowance, standingOf } from './allowanceStore';
import { aiBudget, aiRefund, askGemini, extractJson, loadAiKey } from './ai';
import { businessFor } from './mergeFields';
import { canSend, deliver, fromAddressOf } from './deliver';
import { localHour } from './localHour';
import { dataUpdate, nowIso, type Env } from './db';

export interface OfficeRow {
  subscriber: string; account_id: string;
  office_plan: string; caller_plan: string; wanted_office: string; wanted_caller: string;
  next_office: string | null; next_caller: string | null; next_interval: string | null;
  currency: string; interval: string; time_zone: string;
  period_start: string | null; period_end: string | null; summary_on: string;
  whatsapp: string; ideas_on: string;
  created_at: string; updated_at: string;
}
export interface StaffRow {
  id: string; subscriber: string; account_id: string; role: string; name: string;
  look: number; desk: number; hours: string; manager_id: string | null; status: string; trial: number;
  paid_through: string | null; next_role: string | null; leaves_at: string | null; sample: string; hours_asked: string;
  created_at: string; updated_at: string;
}
export interface BillRow {
  id: string; subscriber: string; account_id: string; kind: BillKind; currency: string; interval: string;
  amount: number; lines: string; period_start: string; period_end: string; status: string;
  due_at: string; reminded_at: string | null; paid_at: string | null; paid_via: string | null; pay_ref: string | null; wa_status: string; created_at: string;
}
export interface TaskRow {
  id: string; staff_id: string; subscriber: string; account_id: string; title: string; by_whom: string;
  status: string; output: string; units: number; error: string; tries: number; placed: string;
  created_at: string; started_at: string | null; done_at: string | null; decided_at: string | null;
}

/** Statuses of someone on the payroll (not an interview, not gone). */
export const ON_STAFF = ['unpaid', 'working', 'paused', 'on_leave', 'leaving'];
const IN = (xs: string[]) => xs.map(s => `'${s}'`).join(',');

/**
 * How this subscriber is billed for office mode:
 *   owner  the install owner — everything free, unlimited (still counted);
 *   trial  the 7-day trial — a free small office, one manager and two staff;
 *   ended  the trial ended unpaid — nothing new; trial staff on leave;
 *   paid   on a plan — add-ons on the one monthly bill.
 */
export type OfficeMode = 'owner' | 'trial' | 'ended' | 'paid';
export async function modeOf(env: Env, accountId: string): Promise<{ mode: OfficeMode; subscriber: string; email: string | null }> {
  const st = await standingOf(env, accountId);
  const mode: OfficeMode = st.kind === 'owner' ? 'owner' : st.kind === 'trial' ? 'trial' : st.kind === 'ended' ? 'ended' : 'paid';
  return { mode, subscriber: (st.email ?? st.subscriber).toLowerCase(), email: st.email };
}

export const newId = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

export async function loadOffice(env: Env, subscriber: string): Promise<OfficeRow | null> {
  return env.DB.prepare('SELECT * FROM crm_office WHERE subscriber = ?').bind(subscriber).first<OfficeRow>();
}

export async function ensureOffice(env: Env, subscriber: string, accountId: string): Promise<OfficeRow> {
  const now = nowIso();
  await env.DB.prepare('INSERT OR IGNORE INTO crm_office (subscriber, account_id, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .bind(subscriber, accountId, now, now).run();
  return (await loadOffice(env, subscriber)) as OfficeRow;
}

export async function staffOf(env: Env, subscriber: string, withInterviews = false): Promise<StaffRow[]> {
  const statuses = withInterviews ? [...ON_STAFF, 'interview'] : ON_STAFF;
  const { results } = await env.DB.prepare(`SELECT * FROM crm_staff WHERE subscriber = ? AND status IN (${IN(statuses)}) ORDER BY created_at`)
    .bind(subscriber).all<StaffRow>();
  return results ?? [];
}

/** The office in force: the trial's small office, the rental paid for, or none. */
export function officeInForce(o: Pick<OfficeRow, 'office_plan'> | null, mode: OfficeMode): string {
  if (mode === 'trial') return OFFICE_TRIAL.office;
  return o?.office_plan ?? '';
}

/** How many workspaces the office holds; -1 for no limit (the install owner). */
export function workspaceLimit(o: Pick<OfficeRow, 'office_plan' | 'wanted_office'> | null, mode: OfficeMode): number {
  if (mode === 'owner') return -1;
  if (mode === 'trial') return officePlan(OFFICE_TRIAL.office)!.workspaces;
  const id = o?.wanted_office || o?.office_plan || '';
  return officePlan(id)?.workspaces ?? 1;
}

/** Each staff member's allowance used this month, by unit. */
export async function workUsed(env: Env, staffIds: string[], period = periodOf()): Promise<Record<string, Record<string, number>>> {
  const out: Record<string, Record<string, number>> = {};
  if (!staffIds.length) return out;
  const { results } = await env.DB.prepare(
    `SELECT staff_id, unit, SUM(units) AS n FROM crm_staff_work WHERE period = ? AND staff_id IN (${staffIds.map(() => '?').join(',')}) GROUP BY staff_id, unit`,
  ).bind(period, ...staffIds).all<{ staff_id: string; unit: string; n: number }>();
  for (const r of results ?? []) (out[r.staff_id] ??= {})[r.unit] = r.n;
  return out;
}

/** Overtime hours bought this month, by staff member. */
export async function overtimeHours(env: Env, staffIds: string[], period = periodOf()): Promise<Record<string, number>> {
  if (!staffIds.length) return {};
  const { results } = await env.DB.prepare(
    `SELECT staff_id, SUM(hours) AS n FROM crm_staff_overtime WHERE period = ? AND staff_id IN (${staffIds.map(() => '?').join(',')}) GROUP BY staff_id`,
  ).bind(period, ...staffIds).all<{ staff_id: string; n: number }>();
  return Object.fromEntries((results ?? []).map(r => [r.staff_id, r.n]));
}

export interface Hours { included: number; extra: number; usedMin: number; leftMin: number; unlimited: boolean }

/** One staff member's working hours this month: in the salary, bought as overtime, used, left (minutes). */
export async function hoursOf(env: Env, s: StaffRow, mode: OfficeMode): Promise<Hours> {
  const included = staffRole(s.role)?.hours ?? 0;
  const extra = (await overtimeHours(env, [s.id]))[s.id] ?? 0;
  const usedMin = (await workUsed(env, [s.id]))[s.id]?.work_min ?? 0;
  const unlimited = mode === 'owner';
  return { included, extra, usedMin, leftMin: unlimited ? Number.MAX_SAFE_INTEGER : Math.max(0, (included + extra) * 60 - usedMin), unlimited };
}

/* ── Bills ───────────────────────────────────────────────────────────────── */

const DAY = 86_400_000;
const interval = (s: string | null | undefined): Interval => (s === 'year' ? 'year' : 'month');
const currency = (s: string | null | undefined): OfficeCurrency => (s === 'PKR' ? 'PKR' : 'USD');
const shapeOf = (staff: StaffRow[], pick: (s: StaffRow) => boolean, role = (s: StaffRow) => s.role) =>
  staff.filter(pick).map(s => ({ id: s.id, role: role(s), name: s.name }));

/**
 * Make the open bills match what the owner has chosen, and return them.
 *
 *   never paid        one 'first' bill: the wanted office and caller plan and
 *                     every hire waiting to be paid, prorated to the 1st;
 *   in a paid period  a 'change' bill for upgrades and new hires, prorated to
 *                     the period end — and, from 3 days before the end, the
 *                     'renewal' bill for the next period;
 *   past the end      the 'renewal' bill, which now also carries new hires.
 *
 * A bill whose lines no longer match is voided and replaced, so the amount a
 * customer is asked for is always what the server computes now. A payment
 * that still arrives for a voided bill is applied (applyBill), because the
 * things it paid for are real.
 */
export async function syncBills(env: Env, o: OfficeRow, mode: OfficeMode, now = new Date()): Promise<BillRow[]> {
  if (mode !== 'paid') {
    await env.DB.prepare("UPDATE crm_office_bills SET status = 'void' WHERE subscriber = ? AND status = 'open'").bind(o.subscriber).run();
    return [];
  }
  const staff = await staffOf(env, o.subscriber);
  const cur = currency(o.currency);
  const want: { kind: BillKind; period: Period; lines: BillLine[]; ivl: Interval }[] = [];
  const inPeriod = !!o.period_end && now.getTime() < Date.parse(o.period_end);
  const ivl = interval(o.interval);

  if (!o.period_end) {
    const period = firstPeriod(now, ivl);
    const shape: Shape = { office: o.wanted_office, caller: o.wanted_caller, staff: shapeOf(staff, s => !s.trial && (s.status === 'unpaid' || s.status === 'on_leave')) };
    want.push({ kind: 'first', period, ivl, lines: billLines('first', shape, null, cur, ivl, share('first', period, ivl, now)) });
  } else {
    const period: Period = { start: o.period_start ?? o.period_end, end: o.period_end };
    if (inPeriod) {
      const pricier = (a: string, b: string, find: typeof officePlan | typeof callerPlan) => {
        const x = find(a), y = find(b);
        return !!x && (!y || addOnPrice(x, cur) > addOnPrice(y, cur));
      };
      const shape: Shape = {
        office: pricier(o.wanted_office, o.office_plan, officePlan) ? o.wanted_office : '',
        caller: pricier(o.wanted_caller, o.caller_plan, callerPlan) ? o.wanted_caller : '',
        staff: shapeOf(staff, s => !s.trial && s.status === 'unpaid'),
      };
      want.push({ kind: 'change', period, ivl, lines: billLines('change', shape, { office: o.office_plan, caller: o.caller_plan }, cur, ivl, share('change', period, ivl, now)) });
    }
    if (!inPeriod || now.toISOString() >= noticeAt(o.period_end)) {
      const nivl = interval(o.next_interval ?? o.interval);
      const next = nextPeriod(period, nivl);
      const shape: Shape = {
        office: o.wanted_office || (o.next_office ?? o.office_plan),
        caller: o.wanted_caller || (o.next_caller ?? o.caller_plan),
        staff: shapeOf(staff, s => !s.trial && s.status !== 'leaving', s => s.next_role || s.role),
      };
      want.push({ kind: 'renewal', period: next, ivl: nivl, lines: billLines('renewal', shape, null, cur, nivl, 1) });
    }
  }

  /* Overtime bills are one-offs outside the cycle: not reconciled here, only
     voided once their month is over (the hours were for that month). */
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  await env.DB.prepare("UPDATE crm_office_bills SET status = 'void' WHERE subscriber = ? AND kind = 'overtime' AND status = 'open' AND created_at < ?").bind(o.subscriber, monthStart).run();
  const { results: openRows } = await env.DB.prepare("SELECT * FROM crm_office_bills WHERE subscriber = ? AND status = 'open' AND kind != 'overtime'").bind(o.subscriber).all<BillRow>();
  const open = openRows ?? [];
  const keep: BillRow[] = [];
  for (const w of want) {
    const amount = billTotal(w.lines);
    const same = open.find(b => b.kind === w.kind && b.currency === cur && b.amount === amount && b.lines === JSON.stringify(w.lines)
      && b.period_end === w.period.end && (w.kind !== 'renewal' || b.period_start === w.period.start));
    if (same) { keep.push(same); continue; }
    if (!w.lines.length) continue;
    if (belowMinimum(amount, cur) || amount <= 0) {
      /* Too small to charge: included — applied as paid at no cost. */
      const id = newId('ob');
      await insertBill(env, o, id, w, cur, amount, now);
      await applyBill(env, id, 'included', '');
      continue;
    }
    const id = newId('ob');
    await insertBill(env, o, id, w, cur, amount, now);
    keep.push((await env.DB.prepare('SELECT * FROM crm_office_bills WHERE id = ?').bind(id).first<BillRow>()) as BillRow);
  }
  const voids = open.filter(b => !keep.some(k => k.id === b.id));
  for (const b of voids) await env.DB.prepare("UPDATE crm_office_bills SET status = 'void' WHERE id = ? AND status = 'open'").bind(b.id).run();
  const { results: extra } = await env.DB.prepare("SELECT * FROM crm_office_bills WHERE subscriber = ? AND status = 'open' AND kind = 'overtime' ORDER BY created_at").bind(o.subscriber).all<BillRow>();
  return [...keep, ...(extra ?? [])];
}

/**
 * The owner said yes to overtime for one staff member: a one-off bill for the
 * pack, good to the end of this calendar month. One open overtime bill per
 * staff member — choosing another pack replaces it.
 */
export async function openOvertime(env: Env, o: OfficeRow, s: StaffRow, pack: OvertimePack, now = new Date()): Promise<BillRow> {
  const { results } = await env.DB.prepare("SELECT id, lines FROM crm_office_bills WHERE subscriber = ? AND kind = 'overtime' AND status = 'open'").bind(o.subscriber).all<{ id: string; lines: string }>();
  for (const b of results ?? []) {
    if ((JSON.parse(b.lines) as BillLine[]).some(l => l.ref === s.id)) await env.DB.prepare("UPDATE crm_office_bills SET status = 'void' WHERE id = ? AND status = 'open'").bind(b.id).run();
  }
  const cur = currency(o.currency);
  const end = monthEndOf(now);
  const line = overtimeLine(s, pack, cur, end);
  const id = newId('ob');
  await insertBill(env, o, id, { kind: 'overtime', period: { start: now.toISOString(), end }, lines: [line], ivl: 'month' }, cur, line.amount, now);
  return (await env.DB.prepare('SELECT * FROM crm_office_bills WHERE id = ?').bind(id).first<BillRow>()) as BillRow;
}

async function insertBill(env: Env, o: OfficeRow, id: string, w: { kind: BillKind; period: Period; lines: BillLine[]; ivl: Interval }, cur: OfficeCurrency, amount: number, now: Date) {
  const due = w.kind === 'renewal' ? w.period.start : now.toISOString();
  await env.DB.prepare(
    `INSERT INTO crm_office_bills (id, subscriber, account_id, kind, currency, interval, amount, lines, period_start, period_end, status, due_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
  ).bind(id, o.subscriber, o.account_id, w.kind, cur, w.ivl, amount, JSON.stringify(w.lines), w.period.start, w.period.end, due, nowIso()).run();
}

/**
 * A bill was paid (or included at no cost). Counted once: the bill moves to
 * paid only from open or void, with the status in the WHERE, so a webhook
 * delivered twice, or a card and a PayFast payment racing, apply it once.
 */
export async function applyBill(env: Env, billId: string, via: string, ref: string): Promise<'applied' | 'already' | 'unknown'> {
  const b = await env.DB.prepare('SELECT * FROM crm_office_bills WHERE id = ?').bind(billId).first<BillRow>();
  if (!b) return 'unknown';
  const claim = await env.DB.prepare("UPDATE crm_office_bills SET status = 'paid', paid_at = ?, paid_via = ?, pay_ref = ? WHERE id = ? AND status IN ('open', 'void')")
    .bind(nowIso(), via, ref.slice(0, 200), b.id).run();
  if (!claim.meta?.changes) return 'already';
  const lines = JSON.parse(b.lines) as BillLine[];
  const o = await loadOffice(env, b.subscriber);
  if (!o) return 'applied';
  const now = nowIso();

  if (b.kind === 'overtime') {
    /* The hours go to the month the payment lands in; the waiting work starts
       again on the next tick, and running out later asks again. */
    for (const l of lines.filter(x => x.kind === 'overtime')) {
      await env.DB.prepare('INSERT OR IGNORE INTO crm_staff_overtime (bill_id, staff_id, subscriber, period, hours, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(b.id, l.ref, b.subscriber, periodOf(), Math.max(0, l.hours ?? 0), now).run();
      await env.DB.prepare("UPDATE crm_staff_tasks SET status = 'queued', error = '', tries = 0 WHERE staff_id = ? AND subscriber = ? AND status = 'overtime'").bind(l.ref, b.subscriber).run();
      await env.DB.prepare("UPDATE crm_staff SET hours_asked = '', updated_at = ? WHERE id = ? AND subscriber = ?").bind(now, l.ref, b.subscriber).run();
    }
    return 'applied';
  }

  if (b.kind === 'renewal') {
    /* Takes effect at the period's start (the cron's roll), so a downsize
       still waits for the period end; paid late, it applies at once. */
    for (const l of lines.filter(x => x.kind === 'staff')) {
      await env.DB.prepare('UPDATE crm_staff SET paid_through = ?, updated_at = ? WHERE id = ? AND subscriber = ?').bind(b.period_end, now, l.ref, b.subscriber).run();
    }
    await rollIfDue(env, (await loadOffice(env, b.subscriber))!);
    return 'applied';
  }

  const office = lines.find(l => l.kind === 'office')?.ref;
  const caller = lines.find(l => l.kind === 'caller')?.ref;
  if (b.kind === 'first') {
    await env.DB.prepare(
      `UPDATE crm_office SET period_start = ?, period_end = ?, interval = ?, office_plan = ?, caller_plan = ?,
         wanted_office = CASE WHEN wanted_office = ? THEN '' ELSE wanted_office END,
         wanted_caller = CASE WHEN wanted_caller = ? THEN '' ELSE wanted_caller END, updated_at = ? WHERE subscriber = ?`,
    ).bind(b.period_start, b.period_end, b.interval, office ?? '', caller ?? '', office ?? '', caller ?? '', now, b.subscriber).run();
  } else {
    if (office) await env.DB.prepare("UPDATE crm_office SET office_plan = ?, wanted_office = CASE WHEN wanted_office = ? THEN '' ELSE wanted_office END, next_office = NULL, updated_at = ? WHERE subscriber = ?").bind(office, office, now, b.subscriber).run();
    if (caller) await env.DB.prepare("UPDATE crm_office SET caller_plan = ?, wanted_caller = CASE WHEN wanted_caller = ? THEN '' ELSE wanted_caller END, next_caller = NULL, updated_at = ? WHERE subscriber = ?").bind(caller, caller, now, b.subscriber).run();
  }
  for (const l of lines.filter(x => x.kind === 'staff')) {
    await env.DB.prepare(
      `UPDATE crm_staff SET status = CASE WHEN status = 'paused' THEN 'paused' ELSE 'working' END, trial = 0, paid_through = ?, updated_at = ?
       WHERE id = ? AND subscriber = ? AND status IN ('unpaid', 'on_leave', 'working', 'paused')`,
    ).bind(b.period_end, now, l.ref, b.subscriber).run();
  }
  return 'applied';
}

/**
 * The period end, when it has come: a paid renewal starts the next period
 * (the office, caller plan, roles and interval it was billed for); anyone
 * fired leaves; and three days after an unpaid end the staff go on leave —
 * paused, nothing deleted — until the renewal is paid.
 */
export async function rollIfDue(env: Env, o: OfficeRow, now = new Date()): Promise<void> {
  const t = now.toISOString();
  await env.DB.prepare("UPDATE crm_staff SET status = 'gone', updated_at = ? WHERE subscriber = ? AND status = 'leaving' AND leaves_at IS NOT NULL AND leaves_at <= ?")
    .bind(t, o.subscriber, t).run();
  if (!o.period_end || t < o.period_end) return;
  const paid = await env.DB.prepare("SELECT * FROM crm_office_bills WHERE subscriber = ? AND kind = 'renewal' AND status = 'paid' AND period_start = ? ORDER BY paid_at DESC LIMIT 1")
    .bind(o.subscriber, o.period_end).first<BillRow>();
  if (paid) {
    const lines = JSON.parse(paid.lines) as BillLine[];
    await env.DB.prepare(
      `UPDATE crm_office SET period_start = ?, period_end = ?, interval = ?, office_plan = ?, caller_plan = ?, next_office = NULL, next_caller = NULL, next_interval = NULL,
         wanted_office = CASE WHEN wanted_office = ? THEN '' ELSE wanted_office END, wanted_caller = CASE WHEN wanted_caller = ? THEN '' ELSE wanted_caller END, updated_at = ?
       WHERE subscriber = ?`,
    ).bind(paid.period_start, paid.period_end, paid.interval, lines.find(l => l.kind === 'office')?.ref ?? '', lines.find(l => l.kind === 'caller')?.ref ?? '',
      lines.find(l => l.kind === 'office')?.ref ?? '', lines.find(l => l.kind === 'caller')?.ref ?? '', t, o.subscriber).run();
    for (const l of lines.filter(x => x.kind === 'staff')) {
      await env.DB.prepare(
        `UPDATE crm_staff SET status = CASE WHEN status = 'paused' THEN 'paused' ELSE 'working' END, role = COALESCE(next_role, role), next_role = NULL, trial = 0, paid_through = ?, updated_at = ?
         WHERE id = ? AND subscriber = ? AND status IN ('unpaid', 'on_leave', 'working', 'paused')`,
      ).bind(paid.period_end, t, l.ref, o.subscriber).run();
    }
    return;
  }
  if (t >= leaveAt(o.period_end)) {
    const r = await env.DB.prepare(`UPDATE crm_staff SET status = 'on_leave', updated_at = ? WHERE subscriber = ? AND trial = 0 AND status IN ('working', 'paused')`)
      .bind(t, o.subscriber).run();
    if (r.meta?.changes) await notify(env, o.subscriber, 'Your AI staff are on leave',
      'The office bill for this month was not paid, so your AI staff have stopped work. Nothing is deleted: pay the bill and they are back at their desks.', '/office', 'Pay the bill');
  }
}

/** When a trial ends: unpaid → trial staff go on leave; paid a plan → they wait to be paid like any hire. */
export async function settleTrial(env: Env, o: OfficeRow, mode: OfficeMode): Promise<void> {
  if (mode === 'trial' || mode === 'owner') return;
  const to = mode === 'paid' ? 'unpaid' : 'on_leave';
  await env.DB.prepare(`UPDATE crm_staff SET status = ?, trial = 0, updated_at = ? WHERE subscriber = ? AND trial = 1 AND status IN ('working', 'paused')`)
    .bind(to, nowIso(), o.subscriber).run();
}

/* ── Telling the owner ───────────────────────────────────────────────────── */

const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));

/** A notice in the corner of the customer's app and, when the install mailbox can send, an email. */
export async function notify(env: Env, to: string, title: string, body: string, path: string, linkLabel: string): Promise<void> {
  const origin = (env.APP_ORIGIN ?? '').replace(/\/$/, '');
  const link = origin ? `${origin}${path}` : path;
  let emailed = 'skipped';
  try {
    const { installMailbox } = await import('../routes/auth');
    const mb = await installMailbox(env);
    if (canSend(mb) && /^https:\/\//.test(link)) {
      const r = await deliver(mb, {
        fromName: mb.from.name || 'Protected Central', fromEmail: fromAddressOf(mb), to, subject: title,
        html: `<p>${esc(body).replace(/\n/g, '<br>')}</p><p><a href="${esc(link)}" style="display:inline-block;padding:11px 22px;background:#1d2733;color:#fff;border-radius:8px;text-decoration:none;font-weight:700">${esc(linkLabel)}</a></p>`,
      });
      emailed = r.ok ? 'sent' : 'failed';
    }
  } catch { emailed = 'failed'; }
  await env.DB.prepare('INSERT INTO crm_notices (id, to_email, title, body, link, link_label, emailed, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(crypto.randomUUID(), to, title.slice(0, 200), body.slice(0, 2000), /^https:\/\//.test(link) ? link : '', linkLabel, emailed, nowIso()).run().catch(() => undefined);
}

/* ── The staff's work ────────────────────────────────────────────────────── */

const clip = (s: unknown, n: number) => String(s ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, n);

async function brandOf(env: Env, accountId: string): Promise<string> {
  const b = await businessFor(env, accountId).catch(() => null);
  if (!b?.myCompany) return 'The business has not filled in its profile yet; write so it reads well for any small business, and leave [brackets] where its name or details go.';
  return `The business: ${b.myCompany}.${b.website ? ` Website: ${b.website}.` : ''}${b.offer ? ` What it offers: ${b.offer}.` : ''}`;
}

const persona = (r: StaffRole, name: string) =>
  `You are ${name}, the ${r.title} in this business's AI office (${r.does}) You are an AI employee, and say so if asked. You draft; you never claim to have sent, posted, charged or called anyone — the owner approves anything that leaves the app. Never invent figures, reviews or results.`;

/** One AI call on the workspace's budget; the credit is returned when it fails. */
export async function askOnBudget(env: Env, accountId: string, prompt: string, json = false): Promise<{ ok: true; text: string } | { ok: false; error: string; budget?: boolean }> {
  const over = await aiBudget(env, accountId);
  if (over) return { ok: false, error: over, budget: true };
  const key = await loadAiKey(env, accountId);
  if (!key) { await aiRefund(env, accountId); return { ok: false, error: 'No AI key is set up for this workspace yet.' }; }
  const r = await askGemini(key, prompt, 0.6, { json, module: 'office', accountId });
  if (!r.ok || !r.text.trim()) { await aiRefund(env, accountId); return { ok: false, error: r.error || 'The AI gave no answer.' }; }
  return { ok: true, text: r.text };
}

export type StaffAnswer = { ok: true; text: string } | { ok: false; error: string; budget?: boolean; overtime?: boolean };

/**
 * One AI call by a staff member, on their working hours: refused before the
 * call when the hours left are fewer than the work takes (and the owner is
 * asked about overtime), counted after a call that answered — a failed call
 * costs no hours. The trial and the owner's caps still apply (aiBudget with
 * planMeter false); the workspace's AI credits are not spent.
 */
export async function staffAsk(env: Env, s: StaffRow, mode: OfficeMode, work: StaffWork, ref: string, prompt: string, json = false): Promise<StaffAnswer> {
  const need = STAFF_WORK_MINUTES[work];
  const h = await hoursOf(env, s, mode);
  if (h.leftMin < need) {
    await askOvertime(env, s, mode, h);
    return { ok: false, overtime: true, error: `${s.name} has used this month's ${h.included + h.extra} working hours. ${mode === 'paid' ? 'Add overtime on their page and this starts as soon as it is paid' : 'Their hours start again on the 1st'}.` };
  }
  const over = await aiBudget(env, s.account_id, { planMeter: false });
  if (over) return { ok: false, error: over, budget: true };
  const key = await loadAiKey(env, s.account_id);
  if (!key) return { ok: false, error: 'No AI key is set up for this workspace yet.' };
  const r = await askGemini(key, prompt, 0.6, { json, module: 'office', accountId: s.account_id });
  if (!r.ok || !r.text.trim()) return { ok: false, error: r.error || 'The AI gave no answer.' };
  await env.DB.prepare("INSERT OR IGNORE INTO crm_staff_work (staff_id, ref, unit, units, period, created_at) VALUES (?, ?, 'work_min', ?, ?, ?)")
    .bind(s.id, `${work}:${ref}`, need, periodOf(), nowIso()).run();
  return { ok: true, text: r.text };
}

/** Out of hours: ask the owner once a month whether to add overtime — never bought for them. */
async function askOvertime(env: Env, s: StaffRow, mode: OfficeMode, h: Hours): Promise<void> {
  const month = periodOf();
  if (s.hours_asked === month) return;
  const r = await env.DB.prepare('UPDATE crm_staff SET hours_asked = ?, updated_at = ? WHERE id = ? AND hours_asked != ?').bind(month, nowIso(), s.id, month).run();
  if (!r.meta?.changes) return;
  const title = `${s.name} has used this month's working hours`;
  if (mode === 'paid') {
    await notify(env, s.subscriber, title,
      `${s.name} (${staffRole(s.role)?.title ?? s.role}) has worked all ${h.included + h.extra} hours included this month, so new work waits. Would you like to add overtime? It is a one-off charge you choose on their page, and the waiting work starts as soon as it is paid. If not, their hours start again on the 1st.`,
      `/office?staff=${s.id}&overtime=1`, 'Add overtime');
  } else {
    await notify(env, s.subscriber, title, `${s.name} has worked all ${h.included} hours included this month, so new work waits until the 1st. On a paid plan you can add overtime hours.`, `/office?staff=${s.id}`, 'Open their page');
  }
}

/** The interview: one sample of the role's work in the workspace's own brand, before paying. */
export async function interviewSample(env: Env, accountId: string, r: StaffRole, name: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const prompt = `${persona(r, name)}\n${await brandOf(env, accountId)}\n\nThis is your interview. ${r.interview}\nAnswer with the work itself, in plain text, under 220 words. No preamble.`;
  const a = await askOnBudget(env, accountId, prompt);
  return a.ok ? { ok: true, text: clip(a.text, 4000) } : { ok: false, error: a.error };
}

/** How much of each allowance is left this month for one staff member. */
export async function roomLeft(env: Env, s: StaffRow): Promise<Record<string, number>> {
  const r = staffRole(s.role);
  const used = (await workUsed(env, [s.id]))[s.id] ?? {};
  return Object.fromEntries((r?.allowance ?? []).map(a => [a.unit, Math.max(0, a.amount - (used[a.unit] ?? 0))]));
}

/**
 * Do one task: check the allowance, ask the AI for the draft in the role's
 * voice, count what was made, and leave it waiting for the owner. A failure
 * of the AI leaves the task queued for the cron to try again (three tries);
 * an allowance or budget refusal fails it with the reason.
 */
export async function runTask(env: Env, t: TaskRow, mode: OfficeMode): Promise<TaskRow> {
  const s = await env.DB.prepare('SELECT * FROM crm_staff WHERE id = ? AND subscriber = ?').bind(t.staff_id, t.subscriber).first<StaffRow>();
  const r = s ? staffRole(s.role) : undefined;
  const finish = async (status: string, patch: { output?: string; error?: string; units?: number }) => {
    await env.DB.prepare('UPDATE crm_staff_tasks SET status = ?, output = ?, error = ?, units = ?, done_at = ?, tries = tries + 1 WHERE id = ?')
      .bind(status, clip(patch.output ?? '', 8000), clip(patch.error ?? '', 500), patch.units ?? 0, ['waiting', 'done', 'failed'].includes(status) ? nowIso() : null, t.id).run();
    return (await env.DB.prepare('SELECT * FROM crm_staff_tasks WHERE id = ?').bind(t.id).first<TaskRow>()) as TaskRow;
  };
  if (!s || !r) return finish('failed', { error: 'This staff member no longer works here.' });
  if (!['working', 'leaving'].includes(s.status)) return finish('queued', { error: s.status === 'paused' ? 'Paused — resume them to start this task.' : 'Waiting until their salary is paid.' });
  await env.DB.prepare("UPDATE crm_staff_tasks SET status = 'working', started_at = ? WHERE id = ?").bind(nowIso(), t.id).run();

  const main = r.allowance[0];
  const room = mode === 'owner' || !main ? 99 : (await roomLeft(env, s))[main.unit] ?? 0;
  if (main && room <= 0) {
    await notify(env, t.subscriber, `${s.name} has used this month's allowance`, `${s.name} (${r.title}) has made all ${main.amount} ${main.label} included this month, so “${t.title}” is waiting. It starts again on the 1st.`, `/office?staff=${s.id}`, 'Open their page');
    return finish('failed', { error: `This month's allowance of ${main.amount} ${main.label} is used up. It starts again on the 1st.` });
  }
  if (main?.meter && main.meter !== 'ai_requests') {
    const plan = await checkAllowance(env, s.account_id, main.meter, 1);
    if (!plan.ok) return finish('failed', { error: plan.message });
  }

  const prompt = `${persona(r, s.name)}\n${await brandOf(env, s.account_id)}\n\nYour task from ${t.by_whom === 'manager' ? 'your manager' : 'the owner'}: ${t.title}\n`
    + `Do it now. Answer as JSON: {"items": ["each finished piece, in full, plain text"], "note": "one sentence for the owner"}. `
    + `At most ${Math.min(room, 10)} item${Math.min(room, 10) === 1 ? '' : 's'}. ${main ? `Each item is one of your ${main.label}.` : ''}`;
  const a = await staffAsk(env, s, mode, 'task', t.id, prompt, true);
  if (!a.ok) {
    if (a.overtime) return finish('overtime', { error: a.error });
    if (a.budget) return finish('failed', { error: a.error });
    if (t.tries + 1 >= 3) return finish('failed', { error: a.error });
    return finish('queued', { error: a.error });
  }
  const parsed = extractJson<{ items?: unknown[]; note?: unknown }>(a.text);
  const items = (Array.isArray(parsed?.items) ? parsed!.items : [a.text]).map(x => clip(x, 3000)).filter(Boolean).slice(0, Math.max(1, Math.min(room, 10)));
  const note = clip(parsed?.note, 300);
  const output = JSON.stringify({ items, note });
  const units = items.length;
  if (main) {
    await env.DB.prepare('INSERT OR IGNORE INTO crm_staff_work (staff_id, ref, unit, units, period, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(s.id, t.id, main.unit, units, periodOf(), nowIso()).run();
    if (main.meter && main.meter !== 'ai_requests') await recordAllowance(env, s.account_id, main.meter, `staff:${t.id}`, units);
  }
  /* A manager's plan is internal; everything else is something that would leave the app. */
  return finish(r.id === 'manager' ? 'done' : 'waiting', { output, units });
}

/** The manager turns a goal into tasks for the staff who report to them. */
export async function managerPlan(env: Env, mgr: StaffRow, goal: string, mode: OfficeMode): Promise<{ ok: true; tasks: { staffId: string; title: string }[]; note: string } | { ok: false; error: string; overtime?: boolean }> {
  const team = (await staffOf(env, mgr.subscriber)).filter(s => s.manager_id === mgr.id && ['working', 'paused', 'unpaid'].includes(s.status));
  if (!team.length) return { ok: false, error: `${mgr.name} has nobody reporting to them yet. Hire staff and choose ${mgr.name} as their manager.` };
  const r = staffRole('manager')!;
  const roster = team.map(s => `- id ${s.id}: ${s.name}, ${staffRole(s.role)?.title ?? s.role} — ${staffRole(s.role)?.does ?? ''}`).join('\n');
  const prompt = `${persona(r, mgr.name)}\n${await brandOf(env, mgr.account_id)}\n\nThe owner's goal: ${goal}\nYour team:\n${roster}\n\n`
    + 'Split the goal into at most one concrete task per team member who can help, each doable today as a draft. '
    + 'Answer as JSON: {"tasks": [{"staffId": "<id from the list>", "title": "the task, one sentence"}], "note": "one sentence to the owner"}.';
  const a = await staffAsk(env, mgr, mode, 'goal', newId('g'), prompt, true);
  if (!a.ok) return { ok: false, error: a.error, overtime: a.overtime };
  const p = extractJson<{ tasks?: { staffId?: string; title?: string }[]; note?: string }>(a.text);
  const ids = new Set(team.map(s => s.id));
  const tasks = (p?.tasks ?? []).filter(x => ids.has(String(x.staffId)) && clip(x.title, 300)).map(x => ({ staffId: String(x.staffId), title: clip(x.title, 300) })).slice(0, 6);
  if (!tasks.length) return { ok: false, error: 'The manager could not turn that goal into tasks. Try saying what you want done this week.' };
  return { ok: true, tasks, note: clip(p?.note, 300) };
}

/** A reply in the staff member's voice, from what is true about their work. */
export async function staffReply(env: Env, s: StaffRow, message: string, mode: OfficeMode): Promise<StaffAnswer> {
  const r = staffRole(s.role);
  if (!r) return { ok: false, error: 'This staff member no longer works here.' };
  const { results: tasks } = await env.DB.prepare('SELECT title, status, created_at FROM crm_staff_tasks WHERE staff_id = ? ORDER BY created_at DESC LIMIT 6').bind(s.id).all<{ title: string; status: string; created_at: string }>();
  const { results: history } = await env.DB.prepare('SELECT who, body FROM crm_staff_messages WHERE staff_id = ? ORDER BY id DESC LIMIT 8').bind(s.id).all<{ who: string; body: string }>();
  const room = await roomLeft(env, s);
  const h = await hoursOf(env, s, mode);
  const facts = [
    `Your status: ${s.status}.`,
    h.unlimited ? '' : `Working hours left this month: ${Math.floor(h.leftMin / 60)} of ${h.included + h.extra}.`,
    tasks?.length ? `Your recent tasks: ${tasks.map(x => `“${x.title}” (${x.status})`).join('; ')}.` : 'You have no tasks yet.',
    r.allowance.length ? `Allowance left this month: ${r.allowance.map(a => `${room[a.unit] ?? a.amount} of ${a.amount} ${a.label}`).join(', ')}.` : '',
  ].filter(Boolean).join(' ');
  const convo = (history ?? []).reverse().map(h => `${h.who === 'owner' ? 'Owner' : s.name}: ${h.body}`).join('\n');
  const prompt = `${persona(r, s.name)}\n${await brandOf(env, s.account_id)}\nWhat is true right now: ${facts}\n\n${convo}\nOwner: ${message}\n${s.name}:`
    + '\n(Reply in at most 80 words, in the owner\'s language. If they ask you to do something, say you can take it as a task and that it waits for their OK before anything leaves the app.)';
  const a = await staffAsk(env, s, mode, 'talk', newId('m'), prompt);
  return a.ok ? { ok: true, text: clip(a.text, 1200) } : a;
}

/* ── The cron ────────────────────────────────────────────────────────────── */

export interface OfficeTick { offices: number; billsOpened: number; tasksRun: number; summaries: number; notes: string[] }

/**
 * Every 5 minutes, after the campaign sends: each office's period roll,
 * trial end and bills (a renewal's invoice goes out 3 days before the end,
 * by email and in the app), a few queued tasks, and the managers' 9 AM
 * summaries in the owner's own time zone. Never throws.
 */
export async function runOffice(env: Env): Promise<OfficeTick> {
  const out: OfficeTick = { offices: 0, billsOpened: 0, tasksRun: 0, summaries: 0, notes: [] };
  if (env.OFFICE_MODE !== 'on') return out;
  try {
    const { results } = await env.DB.prepare('SELECT * FROM crm_office LIMIT 500').all<OfficeRow>();
    for (const o of results ?? []) {
      out.offices++;
      try {
        const { mode } = await modeOf(env, o.account_id);
        await settleTrial(env, o, mode);
        await rollIfDue(env, o);
        const fresh = (await loadOffice(env, o.subscriber))!;
        const bills = await syncBills(env, fresh, mode);
        for (const b of bills.filter(x => x.kind === 'renewal' && !x.reminded_at)) {
          await env.DB.prepare('UPDATE crm_office_bills SET reminded_at = ? WHERE id = ?').bind(nowIso(), b.id).run();
          await notify(env, o.subscriber, 'Your office bill for next month',
            `Rent, salaries and the caller plan for the period from ${b.period_start.slice(0, 10)}: ${b.currency === 'PKR' ? `Rs ${b.amount.toLocaleString('en-US')}` : `$${(b.amount / 100).toFixed(2)}`}. Pay before ${b.period_start.slice(0, 10)}; three days after that, unpaid staff go on leave (nothing is deleted).`,
            `/office?bill=${b.id}`, 'Pay the bill');
          out.billsOpened++;
          if (fresh.whatsapp) {
            const wa = await billByWhatsApp(env, fresh, b).catch(e => `failed: ${String(e).slice(0, 120)}`);
            await env.DB.prepare('UPDATE crm_office_bills SET wa_status = ? WHERE id = ?').bind(wa.slice(0, 300), b.id).run();
          }
        }
        if (await morningSummary(env, fresh, mode)) out.summaries++;
      } catch (e) { out.notes.push(`office ${o.subscriber}: ${String(e).slice(0, 160)}`); }
    }
    await resumeHeld(env);
    const { results: queued } = await env.DB.prepare("SELECT * FROM crm_staff_tasks WHERE status = 'queued' AND tries < 3 ORDER BY created_at LIMIT 4").all<TaskRow>();
    for (const t of queued ?? []) {
      const { mode } = await modeOf(env, t.account_id);
      const done = await runTask(env, t, mode).catch(e => { out.notes.push(`task ${t.id}: ${String(e).slice(0, 160)}`); return null; });
      if (done && done.status !== 'queued') out.tasksRun++;
    }
  } catch (e) { out.notes.push(`office: ${String(e).slice(0, 200)}`); }
  return out;
}

/** Work held for want of hours goes back in the queue once the staff member has hours again (overtime paid, or the 1st). */
async function resumeHeld(env: Env): Promise<void> {
  const { results } = await env.DB.prepare("SELECT id, staff_id, account_id FROM crm_staff_tasks WHERE status = 'overtime' ORDER BY created_at LIMIT 50").all<{ id: string; staff_id: string; account_id: string }>();
  const room = new Map<string, boolean>();
  for (const t of results ?? []) {
    if (!room.has(t.staff_id)) {
      const s = await env.DB.prepare('SELECT * FROM crm_staff WHERE id = ?').bind(t.staff_id).first<StaffRow>();
      const { mode } = await modeOf(env, t.account_id);
      room.set(t.staff_id, !!s && (await hoursOf(env, s, mode)).leftMin >= STAFF_WORK_MINUTES.task);
    }
    if (room.get(t.staff_id)) await env.DB.prepare("UPDATE crm_staff_tasks SET status = 'queued', error = '', tries = 0 WHERE id = ? AND status = 'overtime'").bind(t.id).run();
  }
}

/* ── The renewal invoice by WhatsApp ── */

export const OFFICE_WA_KIND = 'office_whatsapp';
export interface OfficeWhatsApp { accountId: string; template: string; language: string }

/** Which of the install owner's WhatsApp numbers sends office bill reminders, and with which approved template. */
export async function officeWhatsApp(env: Env): Promise<OfficeWhatsApp | null> {
  const row = await env.DB.prepare('SELECT provider_ref FROM crm_install_providers WHERE kind = ?').bind(OFFICE_WA_KIND).first<{ provider_ref: string }>();
  try { const c = JSON.parse(row?.provider_ref ?? '') as OfficeWhatsApp; return c.accountId && c.template ? c : null; } catch { return null; }
}

/**
 * The renewal invoice as a WhatsApp template from the operator's own number,
 * to the number the customer gave for bill reminders. Business-started
 * messages need an approved template; sendWhatsApp enforces that, STOP and the
 * template's values, so this says what happened rather than assuming it.
 * The template's values are, in order: the amount, the due date, the link.
 */
export async function billByWhatsApp(env: Env, o: OfficeRow, b: BillRow): Promise<string> {
  const cfg = await officeWhatsApp(env);
  if (!cfg) return 'not sent: the operator has not chosen a WhatsApp number for office bills';
  const { sendWhatsApp } = await import('../routes/whatsapp');
  const origin = (env.APP_ORIGIN ?? '').replace(/\/$/, '');
  const amount = b.currency === 'PKR' ? `Rs ${b.amount.toLocaleString('en-US')}` : `$${(b.amount / 100).toFixed(2)}`;
  const r = await sendWhatsApp(env, cfg.accountId, o.whatsapp, { template: cfg.template, language: cfg.language, params: [amount, b.period_start.slice(0, 10), `${origin}/office?bill=${b.id}`] }, 'office-bill');
  return r.ok ? 'sent' : `not sent: ${r.error}`;
}

/* ── Approved work, put where it is finished ── */

const htmlOf = (text: string) => text.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

/**
 * An approved draft, saved as a draft in the module that finishes it: an
 * email marketer's emails as draft email campaigns (Email campaigns), a
 * social media manager's posts and a designer's briefs as draft designs
 * (Graphics Designer & Editor). Still drafts: nothing is sent, scheduled or
 * posted, and each carries a `source` naming the staff member. Other roles'
 * work stays on the staff page to copy (no module keeps their drafts).
 */
export async function placeApproved(env: Env, t: TaskRow, s: StaffRow): Promise<{ label: string; route: string } | null> {
  let items: string[] = [];
  try { items = (JSON.parse(t.output) as { items?: string[] }).items ?? []; } catch { items = t.output ? [t.output] : []; }
  items = items.filter(Boolean).slice(0, 10);
  if (!items.length) return null;
  const now = nowIso();
  const source = { origin: 'ai-staff', title: s.name, refId: t.id, route: `/office?staff=${s.id}`, detail: t.title.slice(0, 80), at: now };
  const push = async (key: string, rows: Record<string, unknown>[]) => {
    /* dataUpdate: a list the browser saves at the same moment is merged into, not overwritten. */
    await dataUpdate(env.DB, s.account_id, key, cur => {
      let have: unknown = [];
      try { have = JSON.parse(cur ?? '[]'); } catch { have = []; }
      return JSON.stringify([...rows, ...(Array.isArray(have) ? have : [])].slice(0, 500));
    });
  };
  if (s.role === 'email_marketer') {
    const rows = items.slice(0, 5).map((it, i) => {
      const lines = it.split('\n');
      const subj = /^subject\s*:\s*(.+)$/i.exec(lines[0] ?? '');
      const body = (subj ? lines.slice(1) : lines).join('\n').trim();
      return {
        id: `cmp-${crypto.randomUUID()}`, name: `${t.title.slice(0, 70)}${items.length > 1 ? ` (${i + 1})` : ''}`, type: 'email', status: 'draft',
        subject: (subj?.[1] ?? t.title).slice(0, 150), emailBody: htmlOf(body), description: `Drafted by ${s.name}, approved by you.`,
        sent: 0, opened: 0, clicked: 0, replied: 0, createdAt: now, source,
      };
    });
    await push('crm_campaigns', rows);
    return { label: `Saved as ${rows.length} draft email campaign${rows.length === 1 ? '' : 's'} — choose who it goes to there`, route: '/marketing' };
  }
  if (s.role === 'social_manager' || s.role === 'designer') {
    const b = await businessFor(env, s.account_id).catch(() => null);
    const rows = items.slice(0, 10).map(it => {
      const hashtags = [...new Set(it.match(/#[\p{L}\p{N}_]+/gu) ?? [])].slice(0, 12);
      const text = it.replace(/#[\p{L}\p{N}_]+/gu, '').trim();
      const [head, ...rest] = text.split('\n');
      const headline = (head ?? '').replace(/^(headline|title)\s*:\s*/i, '').trim().slice(0, 90) || t.title.slice(0, 90);
      return { ...designFromPost({ platform: 'instagram', headline, body: rest.join('\n').trim() || text, hashtags },
        { id: `sp-${crypto.randomUUID()}`, brandColor: '#5b7cfa', company: b?.myCompany ?? '', source, now, ready: false, description: b?.offer ?? '' }), tags: ['ai-staff'] };
    });
    await push('crm_social_posts', rows);
    return { label: `Saved as ${rows.length} draft design${rows.length === 1 ? '' : 's'} — finish and post ${rows.length === 1 ? 'it' : 'them'} there`, route: '/social-creator' };
  }
  return null;
}

/** "YYYY-MM-DD" in a time zone (UTC when it is unknown). */
function localDate(tz: string): string {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
}

/**
 * 9 AM in the owner's time zone, once a day, from each office with a manager
 * at work: what was done yesterday, what is queued today, what waits for the
 * owner, and any allowance nearly used. Built from the rows, not by the AI,
 * so it costs nothing and cannot invent anything.
 */
export async function morningSummary(env: Env, o: OfficeRow, mode: OfficeMode): Promise<boolean> {
  const today = localDate(o.time_zone);
  if (o.summary_on === today || localHour(o.time_zone) !== 9) return false;
  const staff = await staffOf(env, o.subscriber);
  const mgr = staff.find(s => s.role === 'manager' && s.status === 'working');
  if (!mgr) return false;
  await env.DB.prepare('UPDATE crm_office SET summary_on = ? WHERE subscriber = ?').bind(today, o.subscriber).run();
  const since = new Date(Date.now() - DAY).toISOString();
  const { results: tasks } = await env.DB.prepare('SELECT t.*, s.name AS who FROM crm_staff_tasks t JOIN crm_staff s ON s.id = t.staff_id WHERE t.subscriber = ? AND (t.done_at >= ? OR t.status IN (\'queued\', \'working\', \'waiting\'))')
    .bind(o.subscriber, since).all<TaskRow & { who: string }>();
  const done = (tasks ?? []).filter(t => t.done_at && t.done_at >= since && t.status !== 'failed');
  const failed = (tasks ?? []).filter(t => t.status === 'failed' && t.done_at && t.done_at >= since);
  const today_ = (tasks ?? []).filter(t => t.status === 'queued' || t.status === 'working');
  const waiting = (tasks ?? []).filter(t => t.status === 'waiting');
  const used = await workUsed(env, staff.map(s => s.id));
  const extra = await overtimeHours(env, staff.map(s => s.id));
  const low = staff.flatMap(s => (staffRole(s.role)?.allowance ?? []).filter(a => (used[s.id]?.[a.unit] ?? 0) >= a.amount * 0.8).map(a => `${s.name}: ${used[s.id]?.[a.unit] ?? 0} of ${a.amount} ${a.label} used`));
  if (mode !== 'owner') {
    for (const s of staff) {
      const hours = (staffRole(s.role)?.hours ?? 0) + (extra[s.id] ?? 0);
      const usedMin = used[s.id]?.work_min ?? 0;
      if (hours > 0 && usedMin >= hours * 60 * 0.8) low.push(`${s.name}: ${Math.floor(usedMin / 60)} of ${hours} working hours used`);
    }
  }
  const lines = [
    done.length ? `Done yesterday: ${done.map(t => `${t.who} — ${t.title}`).join('; ')}.` : 'Nothing was finished yesterday.',
    today_.length ? `Planned today: ${today_.map(t => `${t.who} — ${t.title}`).join('; ')}.` : 'Nothing is queued for today — give me a goal and I will hand it out.',
    waiting.length ? `Waiting for your OK: ${waiting.length} draft${waiting.length === 1 ? '' : 's'}.` : '',
    failed.length ? `Problems: ${failed.map(t => `${t.who} could not finish “${t.title}” (${t.error})`).join('; ')}.` : '',
    low.length ? `Allowance running out: ${low.join('; ')}.` : '',
  ].filter(Boolean);
  const body = lines.join('\n');
  await env.DB.prepare("INSERT INTO crm_staff_messages (staff_id, subscriber, who, kind, body, created_at) VALUES (?, ?, 'staff', 'summary', ?, ?)")
    .bind(mgr.id, o.subscriber, body, nowIso()).run();
  await notify(env, o.subscriber, `${mgr.name}: good morning`, body, `/office?talk=${mgr.id}`, `Talk to ${mgr.name}`);
  if (localWeekday(o.time_zone) === 'Mon' && o.ideas_on !== today) {
    await env.DB.prepare('UPDATE crm_office SET ideas_on = ? WHERE subscriber = ?').bind(today, o.subscriber).run();
    await growthIdeas(env, o, mgr, staff, mode, today).catch(() => undefined);
  }
  return true;
}

function localWeekday(tz: string): string {
  try { return new Intl.DateTimeFormat('en-US', { timeZone: tz || 'UTC', weekday: 'short' }).format(new Date()); }
  catch { return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(new Date()); }
}

/**
 * Monday's growth ideas: the manager's one AI call of the week (6 minutes of
 * their hours), from the business's own profile and what the team actually
 * did last week — three ideas, each naming who could draft it. Ideas, not
 * actions: the owner turns one into a goal if they like it.
 */
export async function growthIdeas(env: Env, o: OfficeRow, mgr: StaffRow, staff: StaffRow[], mode: OfficeMode, today: string): Promise<boolean> {
  const since = new Date(Date.now() - 7 * DAY).toISOString();
  const { results } = await env.DB.prepare("SELECT t.title, t.status, s.name AS who FROM crm_staff_tasks t JOIN crm_staff s ON s.id = t.staff_id WHERE t.subscriber = ? AND t.created_at >= ? ORDER BY t.created_at DESC LIMIT 30")
    .bind(o.subscriber, since).all<{ title: string; status: string; who: string }>();
  const team = staff.filter(s => s.id !== mgr.id && ['working', 'paused'].includes(s.status)).map(s => `${s.name} (${staffRole(s.role)?.title ?? s.role})`);
  const week = (results ?? []).map(t => `${t.who}: “${t.title}” — ${t.status === 'approved' ? 'approved' : t.status === 'rejected' ? 'set aside' : t.status}`).join('\n');
  const prompt = `${persona(staffRole('manager')!, mgr.name)}\n${await brandOf(env, mgr.account_id)}\n\nIt is Monday. The team: ${team.join(', ') || 'nobody yet besides you'}.\n`
    + `Last week's work:\n${week || 'Nothing was done last week.'}\n\n`
    + 'Suggest three concrete ideas to grow this business this week, built on what was approved and avoiding what was set aside. '
    + 'For each: one sentence, then who on the team could draft it. Plain text, numbered 1 to 3, under 150 words. No figures you were not given.';
  const a = await staffAsk(env, mgr, mode, 'ideas', `ideas:${today}`, prompt);
  if (!a.ok) return false;
  const body = clip(a.text, 1500);
  await env.DB.prepare("INSERT INTO crm_staff_messages (staff_id, subscriber, who, kind, body, created_at) VALUES (?, ?, 'staff', 'ideas', ?, ?)")
    .bind(mgr.id, o.subscriber, body, nowIso()).run();
  await notify(env, o.subscriber, `${mgr.name}: three ideas for this week`, `${body}\n\nLike one? Give it to me as a goal and I will hand it out.`, `/office?talk=${mgr.id}`, `Talk to ${mgr.name}`);
  return true;
}

export const ROLE_IDS = STAFF_ROLES.map(r => r.id);
