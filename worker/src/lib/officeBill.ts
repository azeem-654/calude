/**
 * The office bill's arithmetic — pure, no imports beyond the plan table, so
 * `npm run test:allowances` holds it and the browser can show the same sums.
 *
 * One bill per subscriber per period, for rent, salaries and the caller plan
 * together (docs/claude/office.md). Prices come from lib/allowances.ts and
 * nowhere else; amounts are in the currency's own unit (US cents, whole
 * rupees).
 *
 * ── Periods ──
 *
 * Monthly bills renew on the 1st (UTC), so every renewal, reminder and "on
 * leave" falls on the same days for everybody. The first period runs from the
 * day of the first payment to the next 1st and is prorated ("first month
 * prorated"); when fewer than 7 days are left it runs to the 1st after that
 * instead, so nobody pays twice in a week. Yearly periods run a full year
 * from the first payment at ten months' price, without proration.
 *
 * ── Changes inside a paid period ──
 *
 * Hiring, a bigger office or a bigger caller plan is billed for the days left
 * in the period, prorated. Firing and downsizing take effect at the period
 * end and are never refunded. A change too small for a processor to charge
 * (under 50 US cents or Rs 50) is not charged at all — it is included, and
 * the bill says so.
 */
import {
  addOnPrice, callerPlan, officePlan, staffRole, type Interval, type OfficeCurrency, type OvertimePack,
} from './allowances';

/** `hours` only on an overtime line: what paying it adds to the staff member's month. */
export interface BillLine { kind: 'office' | 'caller' | 'staff' | 'overtime'; ref: string; label: string; amount: number; hours?: number }
export interface Period { start: string; end: string }
/** `overtime` is a one-off bill of its own, outside the monthly cycle (overtimeLine). */
export type BillKind = 'first' | 'change' | 'renewal' | 'overtime';

const DAY = 86_400_000;
/** The month proration is measured against. A fixed 30 days, so the same
 *  hire costs the same on the 1st of February as on the 1st of March. */
const MONTH = 30 * DAY;
export const MIN_CHARGE: Record<OfficeCurrency, number> = { USD: 50, PKR: 50 };

const firstOfNext = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
const addYear = (d: Date) => new Date(Date.UTC(d.getUTCFullYear() + 1, d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()));

/** The first paid period, starting now. */
export function firstPeriod(now: Date, interval: Interval): Period {
  if (interval === 'year') return { start: now.toISOString(), end: addYear(now).toISOString() };
  let end = firstOfNext(now);
  if (end.getTime() - now.getTime() < 7 * DAY) end = firstOfNext(end);
  return { start: now.toISOString(), end: end.toISOString() };
}

/** The period after this one. */
export function nextPeriod(p: Period, interval: Interval): Period {
  const end = new Date(p.end);
  return { start: p.end, end: (interval === 'year' ? addYear(end) : firstOfNext(end)).toISOString() };
}

/** What share of a full period's price is owed for [from, period end). */
export function share(kind: BillKind, period: Period, interval: Interval, from: Date): number {
  const left = Math.max(0, Date.parse(period.end) - from.getTime());
  if (kind === 'renewal') return 1;
  if (kind === 'first') return interval === 'year' ? 1 : left / MONTH;
  const whole = Date.parse(period.end) - Date.parse(period.start);
  return whole > 0 ? Math.min(1, left / whole) : 0;
}

export interface Shape {
  office: string;
  caller: string;
  staff: { id: string; role: string; name: string }[];
}

/**
 * The lines of one bill.
 *
 * `want` is what this bill pays for; `have` is what is already paid in this
 * period (only for a change bill: an upgrade is charged the difference).
 */
export function billLines(
  kind: BillKind, want: Shape, have: Pick<Shape, 'office' | 'caller'> | null,
  currency: OfficeCurrency, interval: Interval, factor: number,
): BillLine[] {
  const lines: BillLine[] = [];
  const amount = (full: number) => Math.round(full * factor);
  const o = officePlan(want.office), oh = have ? officePlan(have.office) : undefined;
  if (o) {
    const full = addOnPrice(o, currency, interval) - (kind === 'change' && oh ? addOnPrice(oh, currency, interval) : 0);
    if (full > 0) lines.push({ kind: 'office', ref: o.id, label: kind === 'change' && oh ? `${oh.name} → ${o.name}` : `${o.name} (${o.workspaces} workspaces)`, amount: amount(full) });
  }
  const c = callerPlan(want.caller), ch = have ? callerPlan(have.caller) : undefined;
  if (c) {
    const full = addOnPrice(c, currency, interval) - (kind === 'change' && ch ? addOnPrice(ch, currency, interval) : 0);
    if (full > 0) lines.push({ kind: 'caller', ref: c.id, label: kind === 'change' && ch ? `${ch.name} → ${c.name}` : `${c.name} (${c.minutes.toLocaleString('en-US')} call minutes)`, amount: amount(full) });
  }
  for (const s of want.staff) {
    const r = staffRole(s.role);
    if (!r) continue;
    lines.push({ kind: 'staff', ref: s.id, label: `${s.name} · ${r.title}`, amount: amount(addOnPrice(r, currency, interval)) });
  }
  return lines;
}

/**
 * Overtime for one staff member: the pack's price, never prorated, good to the
 * end of the calendar month it is paid in (`monthEnd`).
 */
export function overtimeLine(staff: { id: string; name: string }, pack: OvertimePack, currency: OfficeCurrency, monthEnd: string): BillLine {
  const to = new Date(Date.parse(monthEnd) - 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return { kind: 'overtime', ref: staff.id, label: `${staff.name} · ${pack.hours} overtime hours (to ${to})`, amount: addOnPrice(pack, currency), hours: pack.hours };
}

/** The end of the calendar month (UTC) — when hours, allowances and overtime start again. */
export const monthEndOf = (now: Date) => firstOfNext(now).toISOString();

export const billTotal = (lines: BillLine[]) => lines.reduce((n, l) => n + l.amount, 0);

/** True when a total is too small to put through a processor: it is included instead. */
export const belowMinimum = (amount: number, currency: OfficeCurrency) => amount > 0 && amount < MIN_CHARGE[currency];

/** When a renewal's invoice goes out, and when unpaid staff go on leave. */
export const RENEWAL_NOTICE_DAYS = 3;
export const LEAVE_AFTER_DAYS = 3;
export const noticeAt = (periodEnd: string) => new Date(Date.parse(periodEnd) - RENEWAL_NOTICE_DAYS * DAY).toISOString();
export const leaveAt = (periodEnd: string) => new Date(Date.parse(periodEnd) + LEAVE_AFTER_DAYS * DAY).toISOString();
