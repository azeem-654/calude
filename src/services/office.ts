/**
 * Office mode and AI staff — the browser's side of /api/office.php
 * (worker/src/routes/office.ts; docs/claude/office.md). Prices are read from
 * the plan table the server uses (worker/src/lib/allowances.ts), never
 * written here.
 */
import { API_BASE } from './apiBase';
import { sessionToken } from './auth';
import { getActiveAccountId, loadSubAccounts } from './tenancy';
import {
  CALLER_PLANS, FREE_OFFICE, OFFICE_PLANS, OFFICE_TRIAL, OVERTIME_PACKS, STAFF_ROLES, STAFF_WORK_MINUTES, addOnPrice, callerPlan, formatAddOn, officePlan, staffRole,
  type OfficeCurrency, type StaffRole, type StaffRoleId,
} from '../../worker/src/lib/allowances';

export { CALLER_PLANS, FREE_OFFICE, OFFICE_PLANS, OFFICE_TRIAL, OVERTIME_PACKS, STAFF_ROLES, STAFF_WORK_MINUTES, addOnPrice, callerPlan, formatAddOn, officePlan, staffRole };
export type { OfficeCurrency, StaffRole, StaffRoleId };

export type OfficeMode = 'owner' | 'trial' | 'ended' | 'paid';
export type StaffStatus = 'interview' | 'unpaid' | 'working' | 'paused' | 'on_leave' | 'leaving';
export type TaskStatus = 'queued' | 'working' | 'waiting' | 'approved' | 'rejected' | 'done' | 'failed' | 'overtime';

export interface Staff {
  id: string; role: StaffRoleId; name: string; look: number; desk: number; hours: string; managerId: string | null;
  status: StaffStatus; trial: boolean; accountId: string; paidThrough: string | null; nextRole: string | null; leavesAt: string | null;
  sample: string; used: Record<string, number>; task: { title: string; status: TaskStatus } | null; waiting: number;
  recent: { title: string; status: TaskStatus }[];
  /** Working hours this month: in the salary, overtime bought, minutes used; unlimited for the install owner. */
  workHours: { included: number; extra: number; usedMin: number; unlimited: boolean };
}
export interface BillLine { kind: 'office' | 'caller' | 'staff' | 'overtime'; ref: string; label: string; amount: number; hours?: number }
export interface Bill {
  id: string; kind: 'first' | 'change' | 'renewal' | 'overtime'; currency: OfficeCurrency; interval: 'month' | 'year'; amount: number; lines: BillLine[];
  periodStart: string; periodEnd: string; dueAt: string; status: string; paidAt: string | null; paidVia: string | null;
}
export interface OfficeState {
  mode: OfficeMode; isPayer: boolean; isInstallOwner: boolean;
  office: {
    officePlan: string; callerPlan: string; wantedOffice: string; wantedCaller: string; nextOffice: string | null; nextCaller: string | null; nextInterval: string | null;
    currency: OfficeCurrency; interval: 'month' | 'year'; timeZone: string; periodStart: string | null; periodEnd: string | null; whatsapp: string;
    workspaceLimit: number; workspacesUsed: number;
  };
  staff: Staff[]; bills: Bill[]; paidBills: Bill[]; payWith: { card: boolean; payfast: boolean }; workspaces: string[];
}
export interface Task {
  id: string; staffId: string; title: string; byWhom: string; status: TaskStatus; output: { items: string[]; note: string } | null;
  units: number; error: string; placed: { label: string; route: string } | null; createdAt: string; doneAt: string | null;
}
export interface Message { who: 'owner' | 'staff'; kind: string; body: string; at: string }

export type Answer<T> = T & { success?: boolean; error?: string; field?: string; code?: string };

export async function officeCall<T>(action: string, extra: Record<string, unknown> = {}): Promise<Answer<T>> {
  try {
    const r = await fetch(`${API_BASE}/api/office.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: sessionToken(), accountId: getActiveAccountId(), action, ...extra }),
    });
    return await r.json() as Answer<T>;
  } catch {
    return { success: false, error: 'Could not reach the server. Check your connection and try again.' } as Answer<T>;
  }
}

/** The name the customer gave a workspace, from their own list; the id is never shown. */
export function workspaceName(id: string): string {
  const a = loadSubAccounts().find(s => s.id === id);
  return (a?.businessName && a.businessName.toLowerCase() !== 'my business' ? a.businessName : '') || a?.name || 'Your workspace';
}

/** Colours per role — the preview's cabin colours. */
export const ROLE_COLOR: Record<StaffRoleId, string> = {
  manager: '#2f3442', receptionist: '#7a6fd6', email_marketer: '#5b7fd6', social_manager: '#d9708f',
  accounts: '#c99a3f', designer: '#ec8366', video_editor: '#3f8c6a',
};

export const STATUS_LABEL: Record<StaffStatus, string> = {
  interview: 'Interview', unpaid: 'Starts when paid', working: 'At work', paused: 'Paused', on_leave: 'On leave (bill unpaid)', leaving: 'Leaving',
};
export const TASK_LABEL: Record<TaskStatus, string> = {
  queued: 'Queued', working: 'Working…', waiting: 'Waits for your OK', approved: 'Approved', rejected: 'Set aside', done: 'Done', failed: 'Could not finish',
  overtime: 'Waits for hours',
};

/** Whole hours used and left this month, for the meter and the overtime offer. */
export function hoursLeft(s: Staff): { used: number; of: number; left: number } {
  const of = s.workHours.included + s.workHours.extra;
  const used = Math.round(s.workHours.usedMin / 6) / 10;
  return { used, of, left: Math.max(0, Math.round((of * 60 - s.workHours.usedMin) / 6) / 10) };
}

/**
 * Pay one open bill: the card checkout (USD) or PayFast's form (PKR). Leaves
 * the page on success; returns the reason when it could not start.
 */
export async function payBill(billId: string): Promise<{ error: string; field?: string } | null> {
  const r = await officeCall<{ url?: string; payfast?: { action: string; fields: Record<string, string> } }>('pay', { billId });
  if (!r.success) return { error: r.error || 'The payment could not start.', field: r.field };
  if (r.url) { window.location.href = r.url; return null; }
  if (r.payfast) {
    const f = document.createElement('form'); f.method = 'post'; f.action = r.payfast.action;
    for (const [k, v] of Object.entries(r.payfast.fields)) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.appendChild(i); }
    document.body.appendChild(f); f.submit();
  }
  return null;
}

/** Eight looks (crm_staff.look), described for the picker; the 3D scene draws them. */
export const LOOKS = ['Coral dress', 'Grey suit', 'Navy dress', 'Charcoal suit, blue tie', 'Teal dress', 'Slate suit, coral tie', 'Plum dress', 'Black suit, coral tie'];

export const dateOnly = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
