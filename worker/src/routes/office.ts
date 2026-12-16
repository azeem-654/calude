/**
 * /api/office.php — office mode and AI staff (docs/claude/office.md; the
 * rules are lib/office.ts, the prices lib/allowances.ts).
 *
 *   catalogue                         roles, offices and caller plans with prices (public)
 *   state                             the office, staff, open bills, how it can be paid
 *   interview → hire                  the hiring flow: details and a sample task, then hire
 *   set_office / set_caller / set_billing   rental, caller plan, currency, interval, time zone
 *   pay                               card checkout (USD) or PayFast (PKR) for one bill
 *   pause / resume / fire / keep / swap_role / move / discard
 *   task / decide / goal / talk / messages
 *   overtime                          the owner says yes to extra working hours for one staff member: a one-off bill
 *   payfast_get / payfast_save / payfast_check   the operator's own PayFast account (install owner)
 *   wa_get / wa_save                  the operator's WhatsApp number and template for bill reminders (install owner)
 *
 * /api/office-payfast-webhook.php — PayFast's callback and the buyer's return
 * for office bills ("webhook" in the path lets PayFast through the testing
 * site's lock).
 *
 * ── Who may do what ──
 *
 * Every workspace a request names is checked (workspaceAccess). Seeing the
 * office, talking to staff and giving them tasks needs access to the
 * workspace they work for; hiring, firing, renting and paying needs the
 * subscriber — the person who pays, the workspace owner — and nobody else,
 * not the install owner looking at a customer's workspace. Prices and amounts
 * are never read from a request.
 *
 * Switched on by `env.OFFICE_MODE === 'on'` (staging only until the owner
 * releases the `office-mode` incubator switch); only `catalogue` answers
 * without it.
 */
import { body, fail, json } from '../lib/http';
import { installSecret, nowIso, userFromToken, workspaceAccess, type Env, type SessionUser } from '../lib/db';
import { decryptSecret, encryptSecret } from '../lib/crypto';
import { rateLimit } from '../lib/rateLimit';
import {
  CALLER_PLANS, FREE_OFFICE, OFFICE_PLANS, OFFICE_TRIAL, OVERTIME_PACKS, STAFF_ROLES, STAFF_WORK_MINUTES, addOnPrice, callerPlan, officePlan, overtimePack, staffRole,
  type OfficeCurrency,
} from '../lib/allowances';
import {
  OFFICE_WA_KIND, ON_STAFF, applyBill, ensureOffice, interviewSample, loadOffice, managerPlan, modeOf, newId, notify, officeWhatsApp, openOvertime,
  overtimeHours, placeApproved, rollIfDue, runTask, settleTrial, staffOf, staffReply, syncBills, workUsed, workspaceLimit,
  type BillRow, type OfficeMode, type OfficeRow, type StaffRow, type TaskRow,
} from '../lib/office';
import {
  callbackSigned, checkoutFields, payfastBase, payfastPaid, payfastProblem, payfastToken, readCallback, type PayFastCreds,
} from '../lib/payments/payfast';
import { providerFor, type PaymentEvent } from '../lib/payments';
import { billingContext, billingProcessor } from './billing';

type Rec = Record<string, unknown>;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, n);
const isInstallOwner = (u: SessionUser) => u.accountId === null && u.role === 'agency';
const PF_KIND = 'payfast_platform';
const SECRET_KEY = 'mailbox_key';

/* ── The operator's own PayFast account ──────────────────────────────────── */

interface PlatformPayFast extends PayFastCreds { verified: boolean; checkedAt: string }

export async function platformPayFast(env: Env): Promise<PlatformPayFast | null> {
  const row = await env.DB.prepare('SELECT credentials, status, updated_at FROM crm_install_providers WHERE kind = ?').bind(PF_KIND)
    .first<{ credentials: string; status: string; updated_at: string }>();
  if (!row?.credentials) return null;
  try {
    const c = JSON.parse(await decryptSecret(await installSecret(env.DB, SECRET_KEY), row.credentials)) as PayFastCreds;
    return { ...c, mode: c.mode === 'live' ? 'live' : 'sandbox', verified: row.status === 'ok', checkedAt: row.status === 'ok' ? row.updated_at : '' };
  } catch { return null; }
}

/* ── What the screens are sent ───────────────────────────────────────────── */

const billOut = (b: BillRow) => ({
  id: b.id, kind: b.kind, currency: b.currency, interval: b.interval, amount: b.amount, lines: JSON.parse(b.lines),
  periodStart: b.period_start, periodEnd: b.period_end, dueAt: b.due_at, status: b.status, paidAt: b.paid_at, paidVia: b.paid_via,
});

async function stateFor(env: Env, user: SessionUser, accountId: string) {
  const { mode, subscriber } = await modeOf(env, accountId);
  const existing = await loadOffice(env, subscriber);
  if (existing) { await settleTrial(env, existing, mode); await rollIfDue(env, existing); }
  const o = existing ? (await loadOffice(env, subscriber))! : null;
  const bills = o ? await syncBills(env, o, mode) : [];
  const staff = await staffOf(env, subscriber, true);
  const used = await workUsed(env, staff.map(s => s.id));
  const extra = await overtimeHours(env, staff.map(s => s.id));
  const ids = staff.map(s => s.id);
  const tasks = ids.length ? (await env.DB.prepare(
    `SELECT staff_id, title, status, created_at FROM crm_staff_tasks WHERE staff_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 200`,
  ).bind(...ids).all<{ staff_id: string; title: string; status: string; created_at: string }>()).results ?? [] : [];
  const { results: paidRows } = await env.DB.prepare("SELECT * FROM crm_office_bills WHERE subscriber = ? AND status = 'paid' ORDER BY paid_at DESC LIMIT 6").bind(subscriber).all<BillRow>();
  const { results: wsRows } = await env.DB.prepare('SELECT account_id FROM crm_workspaces WHERE LOWER(owner_email) = ?').bind(subscriber).all<{ account_id: string }>();
  const processor = await billingProcessor(env);
  const pf = await platformPayFast(env);
  const card = !!processor && (providerFor(processor.id)?.currencies.length === 0 || !!providerFor(processor.id)?.currencies.includes('USD'));
  return {
    mode, isPayer: user.email.toLowerCase() === subscriber, isInstallOwner: isInstallOwner(user),
    office: {
      officePlan: o?.office_plan ?? '', callerPlan: o?.caller_plan ?? '', wantedOffice: o?.wanted_office ?? '', wantedCaller: o?.wanted_caller ?? '',
      nextOffice: o?.next_office ?? null, nextCaller: o?.next_caller ?? null, nextInterval: o?.next_interval ?? null,
      currency: o?.currency ?? 'USD', interval: o?.interval ?? 'month', timeZone: o?.time_zone ?? '',
      periodStart: o?.period_start ?? null, periodEnd: o?.period_end ?? null, whatsapp: o?.whatsapp ?? '',
      workspaceLimit: workspaceLimit(o, mode),
      workspacesUsed: new Set(staff.filter(s => ON_STAFF.includes(s.status)).map(s => s.account_id)).size,
    },
    staff: staff.map(s => {
      const mine = tasks.filter(t => t.staff_id === s.id);
      return {
        id: s.id, role: s.role, name: s.name, look: s.look, desk: s.desk, hours: s.hours, managerId: s.manager_id, status: s.status,
        trial: !!s.trial, accountId: s.account_id, paidThrough: s.paid_through, nextRole: s.next_role, leavesAt: s.leaves_at, sample: s.sample,
        used: used[s.id] ?? {},
        workHours: { included: staffRole(s.role)?.hours ?? 0, extra: extra[s.id] ?? 0, usedMin: used[s.id]?.work_min ?? 0, unlimited: mode === 'owner' },
        task: mine.find(t => t.status === 'working' || t.status === 'queued') ?? mine[0] ?? null,
        waiting: mine.filter(t => t.status === 'waiting').length,
        recent: mine.slice(0, 6).map(t => ({ title: t.title, status: t.status })),
      };
    }),
    bills: bills.map(billOut),
    paidBills: (paidRows ?? []).map(billOut),
    payWith: { card, payfast: !!pf?.verified },
    workspaces: (wsRows ?? []).map(w => w.account_id),
  };
}

/* ── /api/office.php ─────────────────────────────────────────────────────── */

export async function handleOffice(req: Request, env: Env): Promise<Response> {
  const d = await body<Rec>(req);
  const action = String(d.action ?? '');
  const origin = (env.APP_ORIGIN || new URL(req.url).origin).replace(/\/$/, '');

  if (action === 'catalogue') {
    return json({ success: true, roles: STAFF_ROLES, offices: OFFICE_PLANS, callers: CALLER_PLANS, freeOffice: FREE_OFFICE, trial: OFFICE_TRIAL, overtime: OVERTIME_PACKS, workMinutes: STAFF_WORK_MINUTES });
  }

  const user = await userFromToken(env.DB, d.token as string | undefined);
  if (!user) return fail('Sign in again.', 401, { code: 'signed_out' });
  if (env.OFFICE_MODE !== 'on') return fail('Office mode is not switched on here yet.', 200, { code: 'office_off' });

  /* The PayFast account the operator is paid through: the install owner's alone. */
  if (action.startsWith('payfast_')) {
    if (!isInstallOwner(user)) return fail('Only the install owner sets how office bills are paid.', 403, { code: 'not_owner' });
    return platformPayFastAction(env, action, d, origin);
  }
  if (action === 'wa_get' || action === 'wa_save') {
    if (!isInstallOwner(user)) return fail('Only the install owner sets how office bill reminders are sent.', 403, { code: 'not_owner' });
    return officeWhatsAppAction(env, user, action, d);
  }

  const accountId = clip(d.accountId, 120);
  if (!accountId || !/^[\w.:@-]{1,120}$/.test(accountId)) return fail('Name the workspace.', 400);
  const access = await workspaceAccess(env.DB, user, accountId);
  if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403, { code: access.code ?? 'not_yours' });

  if (action === 'state') return json({ success: true, ...(await stateFor(env, user, accountId)) });

  const { mode, subscriber } = await modeOf(env, accountId);
  const payer = user.email.toLowerCase() === subscriber;
  const needPayer = () => fail('Only the account owner hires, fires and pays for staff.', 403, { code: 'not_payer' });

  /* Staff-level actions: the staff member must work for a workspace this person may open. */
  const staffFor = async (id: unknown): Promise<StaffRow | Response> => {
    const s = await env.DB.prepare('SELECT * FROM crm_staff WHERE id = ?').bind(clip(id, 60)).first<StaffRow>();
    if (!s || s.status === 'gone') return fail('That staff member is not in your office.', 200, { code: 'no_staff' });
    const a = await workspaceAccess(env.DB, user, s.account_id);
    if (!a.ok || s.subscriber !== subscriber) return fail('That staff member is not in your office.', 403, { code: 'not_yours' });
    return s;
  };
  const after = async () => json({ success: true, ...(await stateFor(env, user, accountId)) });

  if (action === 'interview') {
    if (!payer) return needPayer();
    if (mode === 'ended') return fail('Your trial has ended — choose a plan on Plan & billing, then hire staff.', 200, { code: 'plan_needed' });
    const r = staffRole(clip(d.role, 30));
    if (!r) return fail('Choose a role from the catalogue.', 200, { field: 'hire.role' });
    const name = clip(d.name, 40);
    if (name.length < 2) return fail('Give them a name.', 200, { field: 'hire.name' });
    const ws = clip(d.workspaceId, 120) || accountId;
    const wa = await workspaceAccess(env.DB, user, ws);
    const owner = await env.DB.prepare('SELECT 1 AS x FROM crm_workspaces WHERE account_id = ? AND LOWER(owner_email) = ?').bind(ws, subscriber).first();
    if (!wa.ok || (!owner && ws !== accountId)) return fail('Choose one of your own workspaces.', 200, { field: 'hire.workspace' });
    const hours = clip(d.hours, 11) || '09:00-17:00';
    if (!/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(hours)) return fail('Working hours look like 09:00-17:00.', 200, { field: 'hire.hours' });
    const staff = await staffOf(env, subscriber);
    const problem = await capacityProblem(env, subscriber, mode, staff, r.id, ws, clip(d.managerId, 60) || null, null);
    if (problem) return fail(problem.error, 200, { field: problem.field });
    const v = await rateLimit(env, { what: 'office-interview', who: subscriber, max: 20, windowSeconds: 86_400 });
    if (!v.allowed) return fail('That is a lot of interviews for one day. Try again tomorrow.', 200, { code: 'rate_limited' });
    const sample = await interviewSample(env, ws, r, name);
    if (!sample.ok) return fail(sample.error, 200, { code: 'ai_failed' });
    await ensureOffice(env, subscriber, accountId);
    const id = newId('st');
    const now = nowIso();
    await env.DB.prepare(
      `INSERT INTO crm_staff (id, subscriber, account_id, role, name, look, desk, hours, manager_id, status, sample, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'interview', ?, ?, ?)`,
    ).bind(id, subscriber, ws, r.id, name, Math.max(0, Math.min(7, Number(d.look) | 0)), Math.max(-1, Math.min(11, Number(d.desk ?? -1) | 0)),
      hours, clip(d.managerId, 60) || null, sample.text, now, now).run();
    return json({ success: true, staffId: id, sample: sample.text });
  }

  if (action === 'hire') {
    if (!payer) return needPayer();
    const s = await staffFor(d.staffId);
    if (s instanceof Response) return s;
    if (s.status !== 'interview') return fail('They are already on your staff.', 200, { code: 'already' });
    if (mode === 'ended') return fail('Your trial has ended — choose a plan on Plan & billing, then hire staff.', 200, { code: 'plan_needed' });
    const problem = await capacityProblem(env, subscriber, mode, await staffOf(env, subscriber), s.role, s.account_id, s.manager_id, s.id);
    if (problem) return fail(problem.error, 200, { field: problem.field });
    const o = await ensureOffice(env, subscriber, accountId);
    if (clip(d.timeZone, 60) && !o.time_zone) await env.DB.prepare('UPDATE crm_office SET time_zone = ? WHERE subscriber = ?').bind(clip(d.timeZone, 60), subscriber).run();
    const status = mode === 'paid' ? 'unpaid' : 'working';
    await env.DB.prepare('UPDATE crm_staff SET status = ?, trial = ?, updated_at = ? WHERE id = ?').bind(status, mode === 'trial' ? 1 : 0, nowIso(), s.id).run();
    if (status === 'working') await dayOne(env, s);
    return after();
  }

  if (action === 'discard') {
    if (!payer) return needPayer();
    const s = await staffFor(d.staffId);
    if (s instanceof Response) return s;
    if (s.status !== 'interview') return fail('Only an interview can be discarded; fire staff instead.', 200);
    await env.DB.prepare("UPDATE crm_staff SET status = 'gone', updated_at = ? WHERE id = ?").bind(nowIso(), s.id).run();
    return after();
  }

  if (action === 'set_office' || action === 'set_caller') {
    if (!payer) return needPayer();
    if (mode !== 'paid') return fail(mode === 'trial' ? 'The trial comes with a small office. Choose a plan to rent a bigger one or add a caller plan.' : mode === 'owner' ? 'The install owner’s office is free and unlimited.' : 'Choose a plan on Plan & billing first.', 200, { code: 'not_paid_plan' });
    const isOffice = action === 'set_office';
    const id = clip(d.plan, 20);
    if (id && !(isOffice ? officePlan(id) : callerPlan(id))) return fail('Choose one of the listed plans.', 200, { field: isOffice ? 'office.plan' : 'office.caller' });
    const o = await ensureOffice(env, subscriber, accountId);
    const cur: OfficeCurrency = o.currency === 'PKR' ? 'PKR' : 'USD';
    const price = (x: string) => { const p = isOffice ? officePlan(x) : callerPlan(x); return p ? addOnPrice(p, cur) : 0; };
    const inForce = isOffice ? o.office_plan : o.caller_plan;
    if (isOffice && id !== inForce) {
      const limit = officePlan(id)?.workspaces ?? FREE_OFFICE.workspaces;
      const used = new Set((await staffOf(env, subscriber)).filter(s => s.status !== 'leaving').map(s => s.account_id)).size;
      if (used > limit) return fail(`Your staff work for ${used} workspaces; that office holds ${limit}. Fire or move staff first.`, 200, { field: 'office.plan' });
    }
    const [w, n] = isOffice ? ['wanted_office', 'next_office'] : ['wanted_caller', 'next_caller'];
    const inPeriod = !!o.period_end && Date.now() < Date.parse(o.period_end);
    if (!inPeriod || !o.period_end) {
      await env.DB.prepare(`UPDATE crm_office SET ${w} = ?, ${n} = NULL, updated_at = ? WHERE subscriber = ?`).bind(id, nowIso(), subscriber).run();
    } else if (id === inForce) {
      await env.DB.prepare(`UPDATE crm_office SET ${w} = '', ${n} = NULL, updated_at = ? WHERE subscriber = ?`).bind(nowIso(), subscriber).run();
    } else if (price(id) > price(inForce)) {
      await env.DB.prepare(`UPDATE crm_office SET ${w} = ?, ${n} = NULL, updated_at = ? WHERE subscriber = ?`).bind(id, nowIso(), subscriber).run();
    } else {
      /* Smaller: at the period end, never refunded. */
      await env.DB.prepare(`UPDATE crm_office SET ${w} = '', ${n} = ?, updated_at = ? WHERE subscriber = ?`).bind(id, nowIso(), subscriber).run();
    }
    return after();
  }

  if (action === 'set_billing') {
    if (!payer) return needPayer();
    const o = await ensureOffice(env, subscriber, accountId);
    const cur = d.currency === undefined ? o.currency : clip(d.currency, 3).toUpperCase();
    if (cur !== 'USD' && cur !== 'PKR') return fail('Office bills are in US dollars (card) or Pakistani rupees (PayFast).', 200, { field: 'office.currency' });
    const ivl = d.interval === undefined ? o.interval : d.interval === 'year' ? 'year' : 'month';
    /* The time zone comes from the browser, not a box: one the server does not know keeps the stored one. */
    let tz = d.timeZone === undefined ? o.time_zone : clip(d.timeZone, 60);
    if (tz) { try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { tz = o.time_zone; } }
    /* Their own number for bill reminders, given here by them: that is the consent. Blank turns it off. */
    let wa = o.whatsapp;
    if (d.whatsapp !== undefined) {
      const given = clip(d.whatsapp, 30);
      const digits = given.replace(/[\s().-]/g, '').replace(/^00/, '+');
      if (given && !/^\+?\d{8,15}$/.test(digits)) return fail('Give the WhatsApp number with its country code, such as +92 300 1234567.', 200, { field: 'office.whatsapp' });
      wa = digits;
    }
    const inPeriod = !!o.period_end;
    /* Inside a period the interval changes at its end; before the first payment, at once. */
    await env.DB.prepare('UPDATE crm_office SET currency = ?, time_zone = ?, interval = ?, next_interval = ?, whatsapp = ?, updated_at = ? WHERE subscriber = ?')
      .bind(cur, tz, inPeriod ? o.interval : ivl, inPeriod && ivl !== o.interval ? ivl : null, wa, nowIso(), subscriber).run();
    return after();
  }

  if (action === 'overtime') {
    if (!payer) return needPayer();
    const s = await staffFor(d.staffId);
    if (s instanceof Response) return s;
    if (mode === 'owner') return fail('Your own staff have unlimited hours.', 200, { code: 'unlimited' });
    if (mode !== 'paid') return fail('Overtime is for paid plans. Their hours start again on the 1st, or choose a plan on Plan & billing.', 200, { code: 'not_paid_plan' });
    if (!['working', 'paused', 'leaving'].includes(s.status)) return fail(`${s.name} is not at work, so there is nothing to add hours to.`, 200, { field: 'overtime.pack' });
    const pack = overtimePack(clip(d.pack, 10));
    if (!pack) return fail('Choose how many hours to add.', 200, { field: 'overtime.pack' });
    const o = await ensureOffice(env, subscriber, accountId);
    const b = await openOvertime(env, o, s, pack);
    return json({ success: true, billId: b.id, ...(await stateFor(env, user, accountId)) });
  }

  if (action === 'pay') {
    if (!payer) return needPayer();
    const o = await loadOffice(env, subscriber);
    if (!o) return fail('There is nothing to pay yet.', 200);
    await syncBills(env, o, mode);
    const b = await env.DB.prepare("SELECT * FROM crm_office_bills WHERE id = ? AND subscriber = ? AND status = 'open'").bind(clip(d.billId, 60), subscriber).first<BillRow>();
    if (!b) return fail('That bill has changed or is already paid. Look at the bill again and pay the one shown.', 200, { code: 'stale_bill' });
    const v = await rateLimit(env, { what: 'office-pay', who: subscriber, max: 20, windowSeconds: 3600 });
    if (!v.allowed) return fail('Too many payment attempts. Try again in a while.', 200, { code: 'rate_limited' });
    const label = `Office and AI staff, ${b.period_start.slice(0, 10)} to ${b.period_end.slice(0, 10)}`;
    if (b.currency === 'PKR') {
      const c = await platformPayFast(env);
      if (!c?.verified) return fail('Paying in rupees is not switched on yet: PayFast is not connected for office bills. Pay by card in US dollars instead.', 200, { code: 'payfast_off' });
      const basketId = `OB${crypto.randomUUID().replace(/-/g, '').slice(0, 18).toUpperCase()}`;
      await env.DB.prepare('INSERT INTO crm_office_baskets (id, bill_id, amount, mode, created_at) VALUES (?, ?, ?, ?, ?)').bind(basketId, b.id, b.amount, c.mode, nowIso()).run();
      const t = await payfastToken(c, basketId, b.amount);
      if (!t.ok) {
        await env.DB.prepare("UPDATE crm_office_baskets SET status = 'failed', err_msg = ? WHERE id = ?").bind(t.error, basketId).run();
        return fail(`${t.error} Nothing was charged.`, 200, { code: 'payfast_failed' });
      }
      const hook = `${origin}/api/office-payfast-webhook.php`;
      const fields = checkoutFields(c, {
        basketId, rupees: b.amount, token: t.token, description: label, email: user.email, mobile: '',
        callbackUrl: hook, successUrl: `${hook}?return=ok&b=${basketId}`, failureUrl: `${hook}?return=fail&b=${basketId}`,
      });
      return json({ success: true, payfast: { action: `${payfastBase(c.mode)}/PostTransaction`, fields } });
    }
    const proc = await billingProcessor(env);
    const provider = proc ? providerFor(proc.id) : undefined;
    if (!proc || !provider) return fail('Card payment is not switched on yet: the owner has not connected a payment processor.', 200, { code: 'card_off' });
    const r = await provider.checkout(proc.key, {
      reference: `office-bill-${b.id}`, amountCents: b.amount, currency: 'USD', description: label, email: user.email,
      successUrl: `${origin}/office?payment=card`, cancelUrl: `${origin}/office`, needsShipping: false,
    }, await billingContext(env));
    if (!r.ok) return json({ success: false, error: r.error, message: r.error });
    await env.DB.prepare('UPDATE crm_office_bills SET pay_ref = ? WHERE id = ?').bind(r.sessionId.slice(0, 200), b.id).run();
    return json({ success: true, url: r.url });
  }

  if (['pause', 'resume', 'fire', 'keep', 'swap_role', 'move', 'rename'].includes(action)) {
    if (!payer) return needPayer();
    const s = await staffFor(d.staffId);
    if (s instanceof Response) return s;
    const o = await ensureOffice(env, subscriber, accountId);
    const now = nowIso();
    if (action === 'pause') {
      if (s.status !== 'working') return fail('Only someone at work can be paused.', 200);
      await env.DB.prepare("UPDATE crm_staff SET status = 'paused', updated_at = ? WHERE id = ?").bind(now, s.id).run();
    } else if (action === 'resume') {
      if (s.status !== 'paused') return fail('They are not paused.', 200);
      await env.DB.prepare("UPDATE crm_staff SET status = 'working', updated_at = ? WHERE id = ?").bind(now, s.id).run();
    } else if (action === 'fire') {
      /* Nothing paid for this period (an unpaid hire, the trial, the owner's free staff) goes now; paid staff work to the period end. */
      const paidNow = !s.trial && mode === 'paid' && !!o.period_end && ['working', 'paused', 'on_leave'].includes(s.status) && !!s.paid_through && Date.parse(s.paid_through) > Date.now();
      if (paidNow) await env.DB.prepare("UPDATE crm_staff SET status = 'leaving', leaves_at = ?, updated_at = ? WHERE id = ?").bind(s.paid_through, now, s.id).run();
      else await env.DB.prepare("UPDATE crm_staff SET status = 'gone', updated_at = ? WHERE id = ?").bind(now, s.id).run();
      await env.DB.prepare('UPDATE crm_staff SET manager_id = NULL, updated_at = ? WHERE manager_id = ? AND subscriber = ?').bind(now, s.id, subscriber).run();
    } else if (action === 'keep') {
      if (s.status !== 'leaving') return fail('They are not leaving.', 200);
      await env.DB.prepare("UPDATE crm_staff SET status = 'working', leaves_at = NULL, updated_at = ? WHERE id = ?").bind(now, s.id).run();
    } else if (action === 'swap_role') {
      const r = staffRole(clip(d.role, 30));
      if (!r) return fail('Choose a role from the catalogue.', 200, { field: 'staff.role' });
      if (r.id === 'manager' || s.role === 'manager') return fail('A manager cannot swap roles with staff; hire a manager instead.', 200, { field: 'staff.role' });
      /* Unpaid, trial or free staff change now; paid staff at the period end, when the new salary starts. */
      if (s.status === 'unpaid' || s.trial || mode !== 'paid') await env.DB.prepare('UPDATE crm_staff SET role = ?, next_role = NULL, updated_at = ? WHERE id = ?').bind(r.id, now, s.id).run();
      else await env.DB.prepare('UPDATE crm_staff SET next_role = ?, updated_at = ? WHERE id = ?').bind(r.id === s.role ? null : r.id, now, s.id).run();
    } else if (action === 'move') {
      const m = clip(d.managerId, 60) || null;
      if (s.role === 'manager') return fail('Managers report to you.', 200, { field: 'staff.manager' });
      const problem = m ? await managerProblem(env, subscriber, m, s.id) : null;
      if (problem) return fail(problem, 200, { field: 'staff.manager' });
      await env.DB.prepare('UPDATE crm_staff SET manager_id = ?, updated_at = ? WHERE id = ?').bind(m, now, s.id).run();
    } else if (action === 'rename') {
      const name = clip(d.name, 40);
      if (name.length < 2) return fail('Give them a name.', 200, { field: 'staff.name' });
      await env.DB.prepare('UPDATE crm_staff SET name = ?, updated_at = ? WHERE id = ?').bind(name, now, s.id).run();
    }
    return after();
  }

  if (action === 'task') {
    const s = await staffFor(d.staffId);
    if (s instanceof Response) return s;
    const title = clip(d.title, 300);
    if (title.length < 4) return fail('Say what you want done.', 200, { field: 'task.title' });
    if (!['working', 'paused', 'unpaid'].includes(s.status)) return fail(`${s.name} is ${s.status === 'on_leave' ? 'on leave until the bill is paid' : 'not at work'}.`, 200, { field: 'task.title' });
    const v = await rateLimit(env, { what: 'office-task', who: subscriber, max: 60, windowSeconds: 3600 });
    if (!v.allowed) return fail('That is a lot of tasks in an hour. Try again shortly.', 200, { code: 'rate_limited' });
    const id = newId('tk');
    await env.DB.prepare("INSERT INTO crm_staff_tasks (id, staff_id, subscriber, account_id, title, by_whom, status, created_at) VALUES (?, ?, ?, ?, ?, 'owner', 'queued', ?)")
      .bind(id, s.id, subscriber, s.account_id, title, nowIso()).run();
    const t = (await env.DB.prepare('SELECT * FROM crm_staff_tasks WHERE id = ?').bind(id).first<TaskRow>())!;
    const done = s.status === 'working' ? await runTask(env, t, mode) : t;
    return json({ success: true, task: taskOut(done) });
  }

  if (action === 'decide') {
    const t = await env.DB.prepare('SELECT * FROM crm_staff_tasks WHERE id = ?').bind(clip(d.taskId, 60)).first<TaskRow>();
    if (!t || t.subscriber !== subscriber || !(await workspaceAccess(env.DB, user, t.account_id)).ok) return fail('That task is not in your office.', 403, { code: 'not_yours' });
    const to = d.decision === 'approve' ? 'approved' : d.decision === 'reject' ? 'rejected' : '';
    if (!to) return fail('Approve or reject it.', 200);
    const r = await env.DB.prepare("UPDATE crm_staff_tasks SET status = ?, decided_at = ? WHERE id = ? AND status = 'waiting'").bind(to, nowIso(), t.id).run();
    if (!r.meta?.changes) return fail('That draft was already decided.', 200, { code: 'already' });
    let placed = '';
    if (to === 'approved') {
      const s = await env.DB.prepare('SELECT * FROM crm_staff WHERE id = ?').bind(t.staff_id).first<StaffRow>();
      /* The OK is recorded first; a draft that could not be put in its module stays here to copy, and says so. */
      const where = s ? await placeApproved(env, t, s).catch(() => ({ label: 'Approved, but it could not be saved in its module — copy it from here.', route: '' })) : null;
      if (where) {
        placed = JSON.stringify(where);
        await env.DB.prepare('UPDATE crm_staff_tasks SET placed = ? WHERE id = ?').bind(placed, t.id).run();
      }
    }
    return json({ success: true, task: taskOut({ ...t, status: to, decided_at: nowIso(), placed }) });
  }

  if (action === 'goal') {
    const m = await staffFor(d.staffId);
    if (m instanceof Response) return m;
    if (m.role !== 'manager') return fail('Give goals to a manager.', 200);
    if (m.status !== 'working') return fail(`${m.name} is not at work.`, 200);
    const goal = clip(d.goal, 500);
    if (goal.length < 6) return fail('Say what you want to achieve.', 200, { field: 'goal.text' });
    const v = await rateLimit(env, { what: 'office-goal', who: subscriber, max: 20, windowSeconds: 3600 });
    if (!v.allowed) return fail('That is a lot of goals in an hour. Try again shortly.', 200, { code: 'rate_limited' });
    const p = await managerPlan(env, m, goal, mode);
    if (!p.ok) return fail(p.error, 200, p.overtime ? { code: 'overtime' } : { field: 'goal.text' });
    const now = nowIso();
    for (const t of p.tasks) {
      await env.DB.prepare("INSERT INTO crm_staff_tasks (id, staff_id, subscriber, account_id, title, by_whom, status, created_at) VALUES (?, ?, ?, (SELECT account_id FROM crm_staff WHERE id = ?), ?, 'manager', 'queued', ?)")
        .bind(newId('tk'), t.staffId, subscriber, t.staffId, t.title, now).run();
    }
    const said = `I've handed out ${p.tasks.length} task${p.tasks.length === 1 ? '' : 's'} for “${goal}”. ${p.note} They start within five minutes; drafts wait for your OK.`.trim();
    await env.DB.prepare("INSERT INTO crm_staff_messages (staff_id, subscriber, who, kind, body, created_at) VALUES (?, ?, 'owner', 'chat', ?, ?), (?, ?, 'staff', 'chat', ?, ?)")
      .bind(m.id, subscriber, `Goal: ${goal}`, now, m.id, subscriber, said, now).run();
    return json({ success: true, tasks: p.tasks, said });
  }

  if (action === 'talk') {
    const s = await staffFor(d.staffId);
    if (s instanceof Response) return s;
    const message = clip(d.message, 600);
    if (!message) return fail('Say something.', 200, { field: 'talk.message' });
    const v = await rateLimit(env, { what: 'office-talk', who: subscriber, max: 40, windowSeconds: 600 });
    if (!v.allowed) return fail('Slow down a little — try again in a few minutes.', 200, { code: 'rate_limited' });
    const r = await staffReply(env, s, message, mode);
    if (!r.ok) return fail(r.error, 200, { code: r.overtime ? 'overtime' : 'ai_failed' });
    const now = nowIso();
    await env.DB.prepare("INSERT INTO crm_staff_messages (staff_id, subscriber, who, kind, body, created_at) VALUES (?, ?, 'owner', 'chat', ?, ?), (?, ?, 'staff', 'chat', ?, ?)")
      .bind(s.id, subscriber, message, now, s.id, subscriber, r.text, now).run();
    return json({ success: true, reply: r.text });
  }

  if (action === 'messages') {
    const s = await staffFor(d.staffId);
    if (s instanceof Response) return s;
    const { results: msgs } = await env.DB.prepare('SELECT who, kind, body, created_at FROM crm_staff_messages WHERE staff_id = ? ORDER BY id DESC LIMIT 40').bind(s.id).all<{ who: string; kind: string; body: string; created_at: string }>();
    const { results: tasks } = await env.DB.prepare('SELECT * FROM crm_staff_tasks WHERE staff_id = ? ORDER BY created_at DESC LIMIT 30').bind(s.id).all<TaskRow>();
    return json({ success: true, messages: (msgs ?? []).reverse().map(m => ({ who: m.who, kind: m.kind, body: m.body, at: m.created_at })), tasks: (tasks ?? []).map(taskOut) });
  }

  return fail('Unknown action.', 400);
}

const taskOut = (t: TaskRow) => {
  let output: { items: string[]; note: string } | null = null;
  try { output = t.output ? JSON.parse(t.output) as { items: string[]; note: string } : null; } catch { output = { items: [t.output], note: '' }; }
  let placed: { label: string; route: string } | null = null;
  try { placed = t.placed ? JSON.parse(t.placed) as { label: string; route: string } : null; } catch { placed = null; }
  return { id: t.id, staffId: t.staff_id, title: t.title, byWhom: t.by_whom, status: t.status, output, units: t.units, error: t.error, placed, createdAt: t.created_at, doneAt: t.done_at };
};

/** Day one: the new hire's manager suggests a first task (a message, no AI call). */
async function dayOne(env: Env, s: StaffRow): Promise<void> {
  const r = staffRole(s.role);
  if (!r) return;
  const by = s.manager_id ? await env.DB.prepare('SELECT * FROM crm_staff WHERE id = ?').bind(s.manager_id).first<StaffRow>() : null;
  const first = r.id === 'manager' ? 'Give me this month’s goal and I will hand it out to the team.' : `A good first task: ${r.interview.charAt(0).toLowerCase()}${r.interview.slice(1)}`;
  const body = by ? `${s.name} (${r.title}) starts today and reports to me. ${first}` : `Hello, I'm ${s.name}, your new ${r.title}. ${first}`;
  await env.DB.prepare("INSERT INTO crm_staff_messages (staff_id, subscriber, who, kind, body, created_at) VALUES (?, ?, 'staff', 'chat', ?, ?)")
    .bind(by?.id ?? s.id, s.subscriber, body, nowIso()).run();
}

/** Whether one more staff member fits: the trial's numbers, the office's workspaces, the manager's six. */
async function capacityProblem(
  env: Env, subscriber: string, mode: OfficeMode, staff: StaffRow[], role: string, ws: string, managerId: string | null, self: string | null,
): Promise<{ field: string; error: string } | null> {
  const others = staff.filter(s => s.id !== self && s.status !== 'leaving');
  if (mode === 'trial') {
    const managers = others.filter(s => s.role === 'manager').length, rest = others.filter(s => s.role !== 'manager').length;
    if (role === 'manager' ? managers >= OFFICE_TRIAL.managers : rest >= OFFICE_TRIAL.staff) {
      return { field: 'hire.role', error: `The trial office comes with ${OFFICE_TRIAL.managers} manager and ${OFFICE_TRIAL.staff} staff. Choose a plan to hire more.` };
    }
  }
  const o = await loadOffice(env, subscriber);
  const limit = workspaceLimit(o, mode);
  const spaces = new Set(others.map(s => s.account_id));
  if (limit >= 0 && !spaces.has(ws) && spaces.size + 1 > limit) {
    return { field: 'hire.workspace', error: `Your office holds ${limit} workspace${limit === 1 ? '' : 's'} and your staff already work for ${spaces.size}. Rent a bigger office first.` };
  }
  if (managerId) {
    if (role === 'manager') return { field: 'hire.manager', error: 'Managers report to you.' };
    const p = await managerProblem(env, subscriber, managerId, self);
    if (p) return { field: 'hire.manager', error: p };
  }
  return null;
}

async function managerProblem(env: Env, subscriber: string, managerId: string, self: string | null): Promise<string | null> {
  const m = await env.DB.prepare(`SELECT * FROM crm_staff WHERE id = ? AND subscriber = ? AND role = 'manager' AND status IN (${ON_STAFF.map(s => `'${s}'`).join(',')})`).bind(managerId, subscriber).first<StaffRow>();
  if (!m) return 'Choose one of your managers.';
  const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM crm_staff WHERE manager_id = ? AND id != ? AND status IN (${ON_STAFF.map(s => `'${s}'`).join(',')})`).bind(managerId, self ?? '').first<{ n: number }>();
  const cap = staffRole('manager')!.oversees ?? 6;
  return (n?.n ?? 0) >= cap ? `${m.name} already looks after ${cap} staff. Hire another manager.` : null;
}

async function platformPayFastAction(env: Env, action: string, d: Rec, origin: string): Promise<Response> {
  const cur = await platformPayFast(env);
  if (action === 'payfast_get') {
    return json({
      success: true, callbackUrl: `${origin}/api/office-payfast-webhook.php`,
      /* Never the key, not even its tail. */
      config: cur ? { merchantId: cur.merchantId, merchantName: cur.merchantName, mode: cur.mode, hasKey: !!cur.securedKey, verifiedAt: cur.checkedAt } : null,
    });
  }
  if (action === 'payfast_save') {
    const next: PayFastCreds = {
      merchantId: clip(d.merchantId, 20), merchantName: clip(d.merchantName, 100),
      securedKey: clip(d.securedKey, 200) || cur?.securedKey || '', mode: d.mode === 'live' ? 'live' : 'sandbox',
    };
    const bad = payfastProblem(next);
    if (bad) return fail(bad.error, 200, { field: bad.field });
    const same = !!cur && cur.merchantId === next.merchantId && cur.merchantName === next.merchantName && cur.securedKey === next.securedKey && cur.mode === next.mode;
    const enc = await encryptSecret(await installSecret(env.DB, SECRET_KEY), JSON.stringify(next));
    await env.DB.prepare(
      `INSERT INTO crm_install_providers (kind, provider, credentials, provider_ref, status, last_error, updated_at) VALUES (?, 'payfast', ?, '', ?, '', ?)
       ON CONFLICT(kind) DO UPDATE SET provider = excluded.provider, credentials = excluded.credentials, status = excluded.status, last_error = '', updated_at = CASE WHEN excluded.status = 'ok' THEN crm_install_providers.updated_at ELSE excluded.updated_at END`,
    ).bind(PF_KIND, enc, same && cur?.verified ? 'ok' : 'unknown', nowIso()).run();
    return json({ success: true, verified: same && !!cur?.verified });
  }
  if (action === 'payfast_check') {
    if (!cur) return fail('Save the PayFast details first.', 200, { field: 'pf.merchantId' });
    /* A token for a test basket proves the Merchant ID and key; it creates no transaction and charges nobody. */
    const t = await payfastToken(cur, `check${Date.now()}`, 1);
    if (!t.ok) {
      await env.DB.prepare("UPDATE crm_install_providers SET status = 'failed', last_error = ? WHERE kind = ?").bind(t.error.slice(0, 300), PF_KIND).run();
      return fail(t.error, 200, { field: t.code === '003' ? 'pf.securedKey' : t.code === '004' ? 'pf.merchantId' : 'pf.mode' });
    }
    await env.DB.prepare("UPDATE crm_install_providers SET status = 'ok', last_error = '', updated_at = ? WHERE kind = ?").bind(nowIso(), PF_KIND).run();
    return json({ success: true, mode: cur.mode });
  }
  if (action === 'payfast_disconnect') {
    await env.DB.prepare('DELETE FROM crm_install_providers WHERE kind = ?').bind(PF_KIND).run();
    return json({ success: true });
  }
  return fail('Unknown action.', 400);
}

/**
 * The operator's WhatsApp for renewal invoices: one of the install owner's own
 * workspaces with a checked WhatsApp connection, and an approved template from
 * its synced list (business-started messages need one). Not a secret — the
 * number's token stays in that workspace's own encrypted settings.
 */
async function officeWhatsAppAction(env: Env, user: SessionUser, action: string, d: Rec): Promise<Response> {
  const { results: numbers } = await env.DB.prepare(
    `SELECT c.account_id, c.display_number FROM crm_whatsapp_config c JOIN crm_workspaces w ON w.account_id = c.account_id
     WHERE c.verified_at IS NOT NULL AND c.verified_at != '' AND LOWER(w.owner_email) = ?`,
  ).bind(user.email.toLowerCase()).all<{ account_id: string; display_number: string }>();
  const ids = (numbers ?? []).map(n => n.account_id);
  const { results: templates } = ids.length ? await env.DB.prepare(
    `SELECT account_id, name, language, category, params FROM crm_whatsapp_templates WHERE status = 'APPROVED' AND account_id IN (${ids.map(() => '?').join(',')})`,
  ).bind(...ids).all<{ account_id: string; name: string; language: string; category: string; params: number }>() : { results: [] };
  if (action === 'wa_get') {
    return json({
      success: true, config: await officeWhatsApp(env),
      numbers: (numbers ?? []).map(n => ({ accountId: n.account_id, number: n.display_number })),
      templates: (templates ?? []).map(t => ({ accountId: t.account_id, name: t.name, language: t.language, category: t.category, params: t.params })),
    });
  }
  const accountId = clip(d.waAccountId, 120);
  if (!accountId) {
    await env.DB.prepare('DELETE FROM crm_install_providers WHERE kind = ?').bind(OFFICE_WA_KIND).run();
    return json({ success: true, config: null });
  }
  if (!ids.includes(accountId)) return fail('Choose one of your own workspaces with a checked WhatsApp connection.', 200, { field: 'owa.number' });
  const t = (templates ?? []).find(x => x.account_id === accountId && x.name === clip(d.template, 200) && x.language === clip(d.language, 20));
  if (!t) return fail('Choose an approved template from that number (Sync templates in Settings → Integrations → WhatsApp first).', 200, { field: 'owa.template' });
  if (t.category === 'MARKETING') return fail('A bill reminder must be a utility template; a marketing one needs each customer’s opt-in.', 200, { field: 'owa.template' });
  if (t.params > 3) return fail('The template may use at most three values: the amount, the due date and the link.', 200, { field: 'owa.template' });
  const ref = JSON.stringify({ accountId, template: t.name, language: t.language });
  await env.DB.prepare(
    `INSERT INTO crm_install_providers (kind, provider, credentials, provider_ref, status, last_error, updated_at) VALUES (?, 'whatsapp', '', ?, 'ok', '', ?)
     ON CONFLICT(kind) DO UPDATE SET provider_ref = excluded.provider_ref, status = 'ok', updated_at = excluded.updated_at`,
  ).bind(OFFICE_WA_KIND, ref, nowIso()).run();
  return json({ success: true, config: await officeWhatsApp(env) });
}

/* ── Card payments: from the operator's billing webhook ──────────────────── */

/**
 * An event on the operator's processor whose reference names an office bill
 * (`office-bill-<id>`). Answered here and never passed on, so a bill payment
 * is never read as a plan payment. A bill is paid only by a `paid` event in
 * US dollars for exactly its amount; anything else is told to the install
 * owner and left for a person.
 */
export async function officeBillEvent(env: Env, event: PaymentEvent): Promise<boolean> {
  if (!event.reference.startsWith('office-bill-')) return false;
  if (event.kind !== 'paid') return true;
  const id = event.reference.slice('office-bill-'.length);
  const b = await env.DB.prepare('SELECT * FROM crm_office_bills WHERE id = ?').bind(id).first<BillRow>();
  if (!b) return true;
  const amountOk = (event.currency || 'USD').toUpperCase() === 'USD' && b.currency === 'USD' && (event.amountCents === undefined || event.amountCents === b.amount);
  if (!amountOk) {
    await tellInstallOwner(env, 'Check an office bill payment', `A card payment for office bill ${b.id} (${b.subscriber}) came in as ${event.amountCents ?? '?'} ${event.currency || ''} against a bill of ${b.amount} ${b.currency}. Nothing was applied; check it at the processor.`);
    return true;
  }
  await applyBill(env, b.id, 'card', event.paymentRef || event.sessionId || '');
  return true;
}

async function tellInstallOwner(env: Env, title: string, text: string) {
  const o = await env.DB.prepare("SELECT email FROM crm_users WHERE account_id IS NULL AND role = 'agency' LIMIT 1").first<{ email: string }>();
  if (o?.email) await notify(env, o.email, title, text, '/signups', 'Open Sign-ups & trials');
}

/* ── /api/office-payfast-webhook.php ─────────────────────────────────────── */

type Settled = 'paid' | 'held' | 'failed' | 'already' | 'unsigned' | 'unknown';

/** Count a signed PayFast callback for an office bill once. */
export async function settleOffice(env: Env, params: URLSearchParams): Promise<Settled> {
  const cb = readCallback(params);
  if (!cb.basketId) return 'unknown';
  const b = await env.DB.prepare('SELECT * FROM crm_office_baskets WHERE id = ?').bind(cb.basketId).first<{ id: string; bill_id: string; amount: number; status: string }>();
  if (!b) return 'unknown';
  const c = await platformPayFast(env);
  if (!c || !(await callbackSigned(c, b.id, cb.errCode, cb.hash))) return 'unsigned';
  const now = nowIso();
  if (!payfastPaid(cb.errCode)) {
    await env.DB.prepare("UPDATE crm_office_baskets SET status = 'failed', err_code = ?, err_msg = ?, transaction_id = ?, settled_at = ? WHERE id = ? AND status = 'pending'")
      .bind(cb.errCode, cb.errMsg, cb.transactionId, now, b.id).run();
    return 'failed';
  }
  const off = cb.amount !== null && Math.round(cb.amount) !== b.amount;
  const claim = await env.DB.prepare("UPDATE crm_office_baskets SET status = ?, err_code = ?, err_msg = ?, transaction_id = ?, settled_at = ? WHERE id = ? AND status IN ('pending', 'failed')")
    .bind(off ? 'held' : 'paid', cb.errCode, cb.errMsg, cb.transactionId, now, b.id).run();
  if (!claim.meta?.changes) return 'already';
  if (off) {
    await tellInstallOwner(env, 'Check a PayFast office payment', `PayFast reported Rs ${Math.round(cb.amount as number)} for basket ${b.id} (office bill ${b.bill_id}) but the basket was Rs ${b.amount}. Nothing was applied; check it in the PayFast portal.`);
    return 'held';
  }
  const r = await applyBill(env, b.bill_id, 'payfast', cb.transactionId || b.id);
  return r === 'already' ? 'already' : 'paid';
}

export async function handleOfficePayFastWebhook(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const origin = (env.APP_ORIGIN || url.origin).replace(/\/$/, '');
  const params = new URLSearchParams(url.search);
  if (req.method === 'POST') {
    const raw = (await req.text()).slice(0, 20_000);
    if ((req.headers.get('Content-Type') ?? '').includes('json')) {
      try { for (const [k, v] of Object.entries(JSON.parse(raw) as Rec)) params.set(k, String(v ?? '')); } catch { /* not JSON after all */ }
    } else for (const [k, v] of new URLSearchParams(raw)) params.set(k, v);
  } else if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 });
  const ret = params.get('return');
  const basket = clip(params.get('basket_id') || params.get('BASKET_ID') || params.get('b'), 60);
  if (!params.get('basket_id') && !params.get('BASKET_ID') && basket) params.set('basket_id', basket);
  const outcome = params.get('validation_hash') ? await settleOffice(env, params).catch(e => { console.log(`[office-payfast] ${String(e)}`); return 'unknown' as Settled; }) : 'unknown';
  if (!ret) return json({ success: true, outcome });
  const b = basket ? await env.DB.prepare('SELECT status FROM crm_office_baskets WHERE id = ?').bind(basket).first<{ status: string }>() : null;
  const state = b?.status === 'paid' ? 'paid' : b?.status === 'failed' || ret === 'fail' ? 'failed' : 'pending';
  return Response.redirect(`${origin}/office?payment=${state}`, 303);
}

export type { OfficeRow };
