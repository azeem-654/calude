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
 * owner's approval, and approving it records the owner's OK — the staff do
 * not send, post or charge anything themselves in this version.
 */
import {
  OFFICE_TRIAL, STAFF_ROLES, addOnPrice, callerPlan, officePlan, periodOf, staffRole,
  type Interval, type OfficeCurrency, type StaffRole,
} from './allowances';
import {
  belowMinimum, billLines, billTotal, firstPeriod, leaveAt, nextPeriod, noticeAt, share,
  type BillKind, type BillLine, type Period, type Shape,
} from './officeBill';
import { check as checkAllowance, record as recordAllowance, standingOf } from './allowanceStore';
import { aiBudget, aiRefund, askGemini, extractJson, loadAiKey } from './ai';
import { businessFor } from './mergeFields';
import { canSend, deliver, fromAddressOf } from './deliver';
import { localHour } from './localHour';
import { nowIso, type Env } from './db';

export interface OfficeRow {
  subscriber: string; account_id: string;
  office_plan: string; caller_plan: string; wanted_office: string; wanted_caller: string;
  next_office: string | null; next_caller: string | null; next_interval: string | null;
  currency: string; interval: string; time_zone: string;
  period_start: string | null; period_end: string | null; summary_on: string;
  created_at: string; updated_at: string;
}
export interface StaffRow {
  id: string; subscriber: string; account_id: string; role: string; name: string;
  look: number; desk: number; hours: string; manager_id: string | null; status: string; trial: number;
  paid_through: string | null; next_role: string | null; leaves_at: string | null; sample: string;
  created_at: string; updated_at: string;
}
export interface BillRow {
  id: string; subscriber: string; account_id: string; kind: BillKind; currency: string; interval: string;
  amount: number; lines: string; period_start: string; period_end: string; status: string;
  due_at: string; reminded_at: string | null; paid_at: string | null; paid_via: string | null; pay_ref: string | null; created_at: string;
}
export interface TaskRow {
  id: string; staff_id: string; subscriber: string; account_id: string; title: string; by_whom: string;
  status: string; output: string; units: number; error: string; tries: number;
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

  const { results: openRows } = await env.DB.prepare("SELECT * FROM crm_office_bills WHERE subscriber = ? AND status = 'open'").bind(o.subscriber).all<BillRow>();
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
  return keep;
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
  const a = await askOnBudget(env, s.account_id, prompt, true);
  if (!a.ok) {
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
export async function managerPlan(env: Env, mgr: StaffRow, goal: string): Promise<{ ok: true; tasks: { staffId: string; title: string }[]; note: string } | { ok: false; error: string }> {
  const team = (await staffOf(env, mgr.subscriber)).filter(s => s.manager_id === mgr.id && ['working', 'paused', 'unpaid'].includes(s.status));
  if (!team.length) return { ok: false, error: `${mgr.name} has nobody reporting to them yet. Hire staff and choose ${mgr.name} as their manager.` };
  const r = staffRole('manager')!;
  const roster = team.map(s => `- id ${s.id}: ${s.name}, ${staffRole(s.role)?.title ?? s.role} — ${staffRole(s.role)?.does ?? ''}`).join('\n');
  const prompt = `${persona(r, mgr.name)}\n${await brandOf(env, mgr.account_id)}\n\nThe owner's goal: ${goal}\nYour team:\n${roster}\n\n`
    + 'Split the goal into at most one concrete task per team member who can help, each doable today as a draft. '
    + 'Answer as JSON: {"tasks": [{"staffId": "<id from the list>", "title": "the task, one sentence"}], "note": "one sentence to the owner"}.';
  const a = await askOnBudget(env, mgr.account_id, prompt, true);
  if (!a.ok) return { ok: false, error: a.error };
  const p = extractJson<{ tasks?: { staffId?: string; title?: string }[]; note?: string }>(a.text);
  const ids = new Set(team.map(s => s.id));
  const tasks = (p?.tasks ?? []).filter(x => ids.has(String(x.staffId)) && clip(x.title, 300)).map(x => ({ staffId: String(x.staffId), title: clip(x.title, 300) })).slice(0, 6);
  if (!tasks.length) return { ok: false, error: 'The manager could not turn that goal into tasks. Try saying what you want done this week.' };
  return { ok: true, tasks, note: clip(p?.note, 300) };
}

/** A reply in the staff member's voice, from what is true about their work. */
export async function staffReply(env: Env, s: StaffRow, message: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const r = staffRole(s.role);
  if (!r) return { ok: false, error: 'This staff member no longer works here.' };
  const { results: tasks } = await env.DB.prepare('SELECT title, status, created_at FROM crm_staff_tasks WHERE staff_id = ? ORDER BY created_at DESC LIMIT 6').bind(s.id).all<{ title: string; status: string; created_at: string }>();
  const { results: history } = await env.DB.prepare('SELECT who, body FROM crm_staff_messages WHERE staff_id = ? ORDER BY id DESC LIMIT 8').bind(s.id).all<{ who: string; body: string }>();
  const room = await roomLeft(env, s);
  const facts = [
    `Your status: ${s.status}.`,
    tasks?.length ? `Your recent tasks: ${tasks.map(x => `“${x.title}” (${x.status})`).join('; ')}.` : 'You have no tasks yet.',
    r.allowance.length ? `Allowance left this month: ${r.allowance.map(a => `${room[a.unit] ?? a.amount} of ${a.amount} ${a.label}`).join(', ')}.` : '',
  ].filter(Boolean).join(' ');
  const convo = (history ?? []).reverse().map(h => `${h.who === 'owner' ? 'Owner' : s.name}: ${h.body}`).join('\n');
  const prompt = `${persona(r, s.name)}\n${await brandOf(env, s.account_id)}\nWhat is true right now: ${facts}\n\n${convo}\nOwner: ${message}\n${s.name}:`
    + '\n(Reply in at most 80 words, in the owner\'s language. If they ask you to do something, say you can take it as a task and that it waits for their OK before anything leaves the app.)';
  const a = await askOnBudget(env, s.account_id, prompt);
  return a.ok ? { ok: true, text: clip(a.text, 1200) } : { ok: false, error: a.error };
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
        }
        if (await morningSummary(env, fresh)) out.summaries++;
      } catch (e) { out.notes.push(`office ${o.subscriber}: ${String(e).slice(0, 160)}`); }
    }
    const { results: queued } = await env.DB.prepare("SELECT * FROM crm_staff_tasks WHERE status = 'queued' AND tries < 3 ORDER BY created_at LIMIT 4").all<TaskRow>();
    for (const t of queued ?? []) {
      const { mode } = await modeOf(env, t.account_id);
      const done = await runTask(env, t, mode).catch(e => { out.notes.push(`task ${t.id}: ${String(e).slice(0, 160)}`); return null; });
      if (done && done.status !== 'queued') out.tasksRun++;
    }
  } catch (e) { out.notes.push(`office: ${String(e).slice(0, 200)}`); }
  return out;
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
export async function morningSummary(env: Env, o: OfficeRow): Promise<boolean> {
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
  const low = staff.flatMap(s => (staffRole(s.role)?.allowance ?? []).filter(a => (used[s.id]?.[a.unit] ?? 0) >= a.amount * 0.8).map(a => `${s.name}: ${used[s.id]?.[a.unit] ?? 0} of ${a.amount} ${a.label} used`));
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
  return true;
}

export const ROLE_IDS = STAFF_ROLES.map(r => r.id);
