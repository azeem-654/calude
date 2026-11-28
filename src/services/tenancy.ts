/**
 * tenancy.ts — GoHighLevel-style sub-account (multi-tenant) layer.
 *
 * An AGENCY owns many SUB-ACCOUNTS (client workspaces). Each sub-account is a
 * fully isolated CRM: its own contacts, pipelines, conversations, reviews, etc.
 *
 * Isolation is achieved by transparently prefixing every `crm_*` localStorage
 * key with the active sub-account id — so ALL existing modules/services become
 * tenant-scoped without any per-module changes. A small allowlist of keys stays
 * global (the sub-account registry, active pointer, agency profile, UI prefs).
 *
 * installTenantStorage() MUST run before any module reads storage (see main.tsx).
 */
import { PLAN_DEFS, SOLD_PLANS, featureLines as everyLine, type PlanKey } from '../../worker/src/lib/allowances';
import { featureReady } from './features';

/* As services/allowances.ts: while AI Shorts is in the incubator (`video-studio`),
   a plan card on live does not list it (New Sub-Account showed "100 AI Shorts"). */
const featureLines = (p: Parameters<typeof everyLine>[0]) =>
  featureReady('video-studio') ? everyLine(p) : everyLine(p).filter(l => !/AI Shorts?\b/.test(l));

/* The plan table's own ids, so a plan added there (AppSumo's tiers) is a plan here too. */
export type PlanId = PlanKey;
export type AccountStatus = 'active' | 'trial' | 'paused' | 'cancelled';

export interface Plan {
  id: PlanId;
  name: string;
  price: number;          // monthly, in dollars
  /** Billed yearly, in dollars — ten months' price. */
  annualPrice: number;
  color: string;
  features: string[];
  /** -1 = unlimited. `resell` is how many sub-accounts this plan may create. */
  limits: { resell: number };
}

/*
 * The plans, drawn from the one package table (worker/src/lib/allowances.ts)
 * that the server charges and enforces from. They used to be written out here
 * a second time, with contact and user limits nothing enforced.
 *
 * `resell` is the number of sub-accounts the holder of the plan may create
 * underneath itself. It is what makes the hierarchy more than one level deep —
 * a sub-account is itself an agency to the workspaces it opens, sets their
 * price, and puts its own name on them.
 */
const asPlan = (p: (typeof PLAN_DEFS)[number]): Plan => ({
  id: p.id,
  name: p.name,
  price: p.monthlyCents / 100,
  annualPrice: p.annualCents / 100,
  color: p.color,
  features: featureLines(p),
  limits: { resell: p.limits.sub_accounts },
});
/** The plans checkout sells — what the trial bar and Plan & billing offer. */
export const PLANS: Plan[] = SOLD_PLANS(PLAN_DEFS).map(asPlan);
/* Every plan, Custom and the legacy one included, so a record naming one still finds it. */
const EVERY_PLAN: Plan[] = PLAN_DEFS.map(asPlan);
export function planById(id: PlanId): Plan { return EVERY_PLAN.find(p => p.id === id) ?? PLANS[0]; }

export interface Branding {
  appName?: string;         // white-label product name shown in the nav/login
  logoUrl?: string;         // optional logo image
  loginHeadline?: string;   // headline on the client login screen
}

export interface SubAccount {
  id: string;
  /**
   * Who opened this workspace.
   *
   * `null` is the master account's own children — the top level. Anything else
   * is the id of the sub-account that resold it, which is what makes the tree
   * more than two deep. A workspace is only ever visible to its own line of
   * ancestors; see `descendantsOf` and the server's crm_workspaces table.
   */
  parentId?: string | null;
  name: string;             // workspace / location name
  businessName: string;
  contactName: string;
  contactEmail: string;
  phone: string;
  industry: string;
  color: string;            // branding accent
  plan: PlanId;
  price: number;            // actual charged price (defaults to plan price, overridable)
  status: AccountStatus;
  createdAt: string;
  trialEndsAt?: string;
  branding?: Branding;
}

export interface AgencyProfile {
  name: string;
  ownerEmail: string;
}

/* ── Global (un-scoped) keys ── */
const GLOBAL_KEYS = new Set([
  'crm_subaccounts', 'crm_active_account', 'crm_agency', 'crm_sidebar_mode',
  'crm_anthropic_key', 'crm_openai_key', 'crm_gemini_key', 'crm_theme',
  // How the dashboard board is displayed, not what it shows — a viewing
  // preference that belongs with the theme, following the user across accounts.
  'crm_market_sim',
  // Whether the moving parts run. It describes this browser, like the theme,
  // and somebody moving between their clients' workspaces wants one answer
  // rather than having to set it again in each.
  'crm_motion',
  // Server-issued capability matrix: a local cache, never account data to sync.
  'crm_server_caps', 'crm_cloud_status',
  // The signed-in session itself. auth.ts documents this as global, but it was
  // missing here — so switching into a sub-account, or any client logging in
  // whose browser's active account didn't already match their own, silently
  // rewrote the session to a per-account key nothing had ever populated, and
  // the app reloaded to the logged-out marketing page. A session belongs to
  // the person, not to whichever workspace they happen to be looking at.
  'crm_session',
  // Same story for the agency's Stripe setup and its clients' billing status —
  // both explicitly commented "agency-global" in billing.ts, both left off
  // this list. Scoped, a key an agency owner set once while looking at one
  // workspace would appear to "vanish" the moment they opened another.
  'crm_stripe_config', 'crm_billing_records',
]);
export const ACCT_PREFIX = 'crm_acct_';
const PREFIX = ACCT_PREFIX;

// Raw (un-patched) accessors + a write listener the cloud-sync layer registers.
let _rawGetFn: (k: string) => string | null = (k) => window.localStorage.getItem(k);
let _rawSetFn: (k: string, v: string) => void = (k, v) => window.localStorage.setItem(k, v);
type ScopedWrite = (accountId: string, key: string, value: string | null) => void;
let scopedWriteListener: ScopedWrite | null = null;
/** The cloud-sync layer registers here to be told of every scoped write. */
export function onScopedWrite(fn: ScopedWrite | null) { scopedWriteListener = fn; }
/** Write a scoped value WITHOUT notifying the listener (used when pulling from server). */
export function rawSetScoped(accountId: string, key: string, value: string) { _rawSetFn(`${PREFIX}${accountId}_${key}`, value); }

let installed = false;
/** Monkey-patch localStorage so every non-global crm_* key is scoped to the active account. */
export function installTenantStorage() {
  if (installed) return;
  installed = true;
  const ls = window.localStorage;
  const _get = ls.getItem.bind(ls);
  const _set = ls.setItem.bind(ls);
  const _remove = ls.removeItem.bind(ls);
  _rawGetFn = _get; _rawSetFn = _set;

  /* The prototype's own methods, taken before they are replaced. The patch sits
     on Storage.prototype, so it is also what sessionStorage calls — and the
     fallthrough for anything that is not localStorage used to call
     `Storage.prototype.getItem` again, which by then *is* the patch. Every
     sessionStorage read and write recursed until the stack ran out, and the
     callers' try/catch turned that into a silent "storage off": Google sign-in
     never remembered its state and refused every answer as "not started from
     this browser". */
  const protoGet = Storage.prototype.getItem;
  const protoSet = Storage.prototype.setItem;
  const protoRemove = Storage.prototype.removeItem;

  const activeId = () => _get('crm_active_account');
  const isScopable = (key: string) => key.startsWith('crm_') && !GLOBAL_KEYS.has(key) && !key.startsWith(PREFIX);
  const scoped = (key: string): string => {
    if (!isScopable(key)) return key;
    const active = activeId();
    if (!active) return key;   // no account yet → leave un-prefixed (pre-migration)
    return `${PREFIX}${active}_${key}`;
  };

  Storage.prototype.getItem = function (key: string) {
    return this === ls ? _get(scoped(key)) : protoGet.call(this, key);
  };
  Storage.prototype.setItem = function (key: string, value: string) {
    if (this === ls) {
      _set(scoped(key), value);
      const a = activeId();
      if (scopedWriteListener && a && isScopable(key)) scopedWriteListener(a, key, value);
      return;
    }
    return protoSet.call(this, key, value);
  };
  Storage.prototype.removeItem = function (key: string) {
    if (this === ls) {
      _remove(scoped(key));
      const a = activeId();
      if (scopedWriteListener && a && isScopable(key)) scopedWriteListener(a, key, null);
      return;
    }
    return protoRemove.call(this, key);
  };

  ensureDefaultAccount(_get, _set);
}

/** Raw (un-patched) access for reading another account's data in the agency view. */
function rawGet(id: string, key: string): string | null {
  return window.localStorage.getItem(`${PREFIX}${id}_${key}`);
}

/* ── Whose data is in this browser ──
 *
 * The registry (`crm_subaccounts`) and the active workspace are global keys —
 * one per browser, not per person — and each workspace's data sits under its
 * prefix until something removes it. So a browser one person signed out of
 * kept their workspaces in the switcher, and their cached records on disk, for
 * the next person to sign in on it: a new customer opened the app to somebody
 * else's projects in their switcher. The server refuses every foreign
 * workspace a request names, but a tenant boundary that relies on the next
 * request is not one.
 *
 * At every sign-in the browser now keeps only the workspaces the server says
 * this person owns (`keepOnlyWorkspaces`), and sign-out clears the lot once it
 * has been saved (`forgetLocalWorkspaces`). `pc_data_owner` names whose data
 * is here (`pc_`, so the tenant patch leaves it alone), and the per-person
 * globals — the agency's branding, cached capabilities — go when it changes.
 */
const DATA_OWNER = 'pc_data_owner';
const PERSON_GLOBALS = ['crm_agency', 'crm_server_caps', 'crm_cloud_status'];
/* Preferences about this browser rather than anybody's records: kept. */
const BROWSER_PREFS = new Set(['crm_theme', 'crm_motion', 'crm_sidebar_mode', 'crm_market_sim', 'crm_session']);

function workspaceOfKey(k: string): string | null {
  if (!k.startsWith(PREFIX)) return null;
  const rest = k.slice(PREFIX.length);
  const at = rest.indexOf('_crm_');
  return at > 0 ? rest.slice(0, at) : null;
}

/** Remove every workspace from this browser except `allowed`, and say whose data is left. */
export function keepOnlyWorkspaces(allowed: string[], email: string): number {
  const ls = window.localStorage;
  const keep = new Set(allowed.filter(Boolean));
  const who = email.trim().toLowerCase();
  let previous = '';
  try { previous = ls.getItem(DATA_OWNER) ?? ''; } catch { previous = ''; }
  const changed = !!previous && previous !== who;
  const doomed: string[] = [];
  for (let i = 0; i < ls.length; i++) {
    const k = ls.key(i);
    if (!k) continue;
    const ws = workspaceOfKey(k);
    if (ws !== null) { if (!keep.has(ws)) doomed.push(k); continue; }
    /* Data written before workspaces were prefixed belongs to whoever was here then. */
    if (changed && k.startsWith('crm_') && !BROWSER_PREFS.has(k) && k !== 'crm_subaccounts' && k !== 'crm_active_account') doomed.push(k);
  }
  if (changed) for (const k of PERSON_GLOBALS) doomed.push(k);
  doomed.forEach(k => { try { ls.removeItem(k); } catch { /* storage off */ } });
  const kept = loadSubAccounts().filter(a => keep.has(a.id));
  saveSubAccounts(kept);
  const active = getActiveAccountId();
  if (active && !keep.has(active)) {
    try { ls.removeItem('crm_active_account'); } catch { /* storage off */ }
    const first = allowed.find(Boolean);
    if (first) setActiveAccountId(first);
  }
  try { ls.setItem(DATA_OWNER, who); } catch { /* storage off */ }
  return doomed.length;
}

/** Sign-out: nothing of this person's is left on the machine for the next one. */
export function forgetLocalWorkspaces(): void {
  keepOnlyWorkspaces([], '');
  try {
    window.localStorage.removeItem('crm_active_account');
    window.localStorage.removeItem(DATA_OWNER);
  } catch { /* storage off */ }
}

/**
 * Put the agency's sub-accounts, as the server holds them, into this browser.
 *
 * The registry used to be the only copy of a sub-account's details, so a
 * second browser, a phone or an incognito window drew an Agency dashboard
 * without them — while the server still counted them against the plan, and
 * the customer could neither see nor free the slot (AppSumo review,
 * 2026-11). The server's details win; one it holds no details for keeps this
 * browser's copy if there is one, or appears as "Unnamed sub-account" so it
 * can be renamed or closed. Returns the ids the server holds no details for,
 * so the caller can send this browser's copy up.
 */
export interface ServerSub { id: string; createdAt?: string; profile?: Partial<SubAccount> | null }
export function mergeServerSubAccounts(subs: ServerSub[], ownId: string | null): string[] {
  const list = loadSubAccounts();
  const byId = new Map(list.map(a => [a.id, a]));
  const missingDetails: string[] = [];
  for (const s of subs) {
    if (!s.id || s.id === ownId) continue;
    const local = byId.get(s.id);
    const p = s.profile && typeof s.profile === 'object' ? s.profile : null;
    if (p) {
      byId.set(s.id, {
        ...(local ?? blankSubAccount()),
        ...p,
        id: s.id,
        parentId: p.parentId ?? ownId ?? null,
        branding: local?.branding ?? p.branding,
      } as SubAccount);
    } else if (local) {
      missingDetails.push(s.id);
    } else {
      byId.set(s.id, {
        ...blankSubAccount(),
        id: s.id, parentId: ownId ?? null, name: 'Unnamed sub-account', businessName: '',
        status: 'active', trialEndsAt: undefined, createdAt: s.createdAt || new Date().toISOString(),
      });
    }
  }
  const merged = [...byId.values()];
  if (JSON.stringify(merged) !== JSON.stringify(list)) saveSubAccounts(merged);
  return missingDetails;
}

/* ── Registry (global) ── */
export function loadSubAccounts(): SubAccount[] {
  try { return JSON.parse(window.localStorage.getItem('crm_subaccounts') || '[]'); } catch { return []; }
}
export function saveSubAccounts(list: SubAccount[]) {
  try { window.localStorage.setItem('crm_subaccounts', JSON.stringify(list)); } catch { /* ignore */ }
}
export function getActiveAccountId(): string | null {
  return window.localStorage.getItem('crm_active_account');
}
export function setActiveAccountId(id: string) {
  window.localStorage.setItem('crm_active_account', id);
}
export function activeAccount(): SubAccount | null {
  const id = getActiveAccountId();
  return loadSubAccounts().find(a => a.id === id) ?? null;
}
/** White-label branding for the active account (falls back to defaults). */
/** Where whitelabel.ts remembers whose address this is (sessionStorage, keyed
 *  by hostname). Declared here so this file can read it without importing
 *  whitelabel.ts, which imports this one. */
export const RESOLVED_HOST_KEY = 'crm_resolved_host';

/** The branding of the reseller whose address this is, if it is one. */
function hostBranding(): Branding | null {
  try {
    const raw = window.sessionStorage.getItem(RESOLVED_HOST_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as { hostname?: string; match?: Branding | null };
    return c.hostname === window.location.hostname.toLowerCase() ? c.match ?? null : null;
  } catch { return null; }
}

/**
 * The name, logo and headline to paint.
 *
 * On a reseller's own address their branding wins over this browser's: a
 * client arriving there has never seen the workspace, and on a shared computer
 * the local copy belongs to whoever signed in last. Before 2026-11-18 only the
 * loading screen honoured that, and the sign-in page itself said "Protected
 * Central" on every reseller's address (test/whiteLabel.e2e.mjs).
 */
export function activeBranding(): Required<Branding> {
  const a = activeAccount();
  const h = hostBranding();
  return {
    appName: h?.appName || a?.branding?.appName || 'Protected Central',
    logoUrl: h?.logoUrl || a?.branding?.logoUrl || '',
    loginHeadline: h?.loginHeadline || a?.branding?.loginHeadline || 'Sign in to your workspace',
  };
}

/**
 * The customer's own business name, for signing mail they send.
 *
 * Deliberately not activeBranding().appName. That is the white-label *product*
 * name and it falls back to "Protected Central", so a dental practice's cold outreach went
 * out signed with the name of the CRM it was written in. Better unsigned than
 * signed by somebody else: an empty string here leaves the sign-off off
 * entirely, which every caller already handles.
 */
/**
 * The name to put on a page template: the business's own, never the
 * workspace's default label. The live check of 2026-11-18 found a funnel
 * saying "My workspace looks at what you need and comes back with a clear
 * price" — the account's name, not a business. Unknown: "Your Business",
 * which reads as a blank to fill.
 */
export function templateBusinessName(): string {
  const own = customerBusinessName().trim();
  const acct = (activeAccount()?.name ?? '').trim();
  const generic = (s: string) => !s || /^(my|our|the)\s+(workspace|business|account|company)$/i.test(s) || /^workspace\b/i.test(s);
  return (!generic(own) && own) || (!generic(acct) && acct) || 'Your Business';
}

export function customerBusinessName(): string {
  const account = activeAccount();
  const fromAccount = (account?.businessName || '').trim();
  /* "My Business" is the placeholder a new sub-account is created with. */
  if (fromAccount && fromAccount.toLowerCase() !== 'my business') return fromAccount;

  try {
    const onboarding = JSON.parse(window.localStorage.getItem('crm_onboarding') || 'null');
    const company = String(onboarding?.profile?.companyName || '').trim();
    if (company) return company;
  } catch { /* nothing stored, or not readable */ }

  /* A branding name that was actually set is the customer's own; the default
     is the product's, and signing with it would be the original mistake. */
  const branded = (account?.branding?.appName || '').trim();
  const generic = ['crmpro', 'protected central'];
  return branded && !generic.includes(branded.toLowerCase()) ? branded : '';
}

export function loadAgency(): AgencyProfile {
  try { const a = JSON.parse(window.localStorage.getItem('crm_agency') || 'null'); if (a) return a; } catch { /* ignore */ }
  return { name: 'My Agency', ownerEmail: '' };
}
export function saveAgency(a: AgencyProfile) { window.localStorage.setItem('crm_agency', JSON.stringify(a)); }

export function blankSubAccount(): SubAccount {
  return {
    id: `acct-${Date.now()}`, name: '', businessName: '', contactName: '', contactEmail: '', phone: '', industry: '',
    color: '#3e63dd', plan: 'pro', price: planById('pro').price, status: 'trial',
    createdAt: new Date().toISOString(), trialEndsAt: new Date(Date.now() + 14 * 86400000).toISOString(),
  };
}

/* ── The tree ─────────────────────────────────────────────────────────── */

/**
 * The workspaces one account opened directly.
 *
 * `null` means the master account's own children. Passing a sub-account's id
 * gives the ones it resold, which is the same question one level down — the
 * hierarchy is the same shape at every level, and so is the code that reads it.
 */
export function childrenOf(parentId: string | null): SubAccount[] {
  return loadSubAccounts().filter(a => (a.parentId ?? null) === parentId);
}

/**
 * Everything below an account, at any depth.
 *
 * Iterative rather than recursive, and it remembers where it has been: a
 * `parentId` that somehow points at an ancestor would otherwise be an infinite
 * loop in the middle of rendering the agency dashboard. Bad data should draw a
 * short tree, not hang the tab.
 */
export function descendantsOf(parentId: string | null): SubAccount[] {
  const all = loadSubAccounts();
  const out: SubAccount[] = [];
  const seen = new Set<string>();
  let frontier = all.filter(a => (a.parentId ?? null) === parentId);
  while (frontier.length) {
    const next: SubAccount[] = [];
    for (const a of frontier) {
      if (seen.has(a.id)) continue;
      seen.add(a.id);
      out.push(a);
      next.push(...all.filter(c => c.parentId === a.id));
    }
    frontier = next;
  }
  return out;
}

/** How deep a workspace sits. The master account's own children are 1. */
export function depthOf(id: string): number {
  const all = loadSubAccounts();
  let depth = 0;
  let at: string | null | undefined = id;
  const seen = new Set<string>();
  while (at && !seen.has(at)) {
    seen.add(at);
    depth += 1;
    at = all.find(a => a.id === at)?.parentId ?? null;
  }
  return depth;
}

export interface ResellAllowance {
  /** How many this account may have open at once. -1 is unlimited. */
  allowed: number;
  used: number;
  /** What is left, or -1 when there is no ceiling. */
  remaining: number;
  canCreate: boolean;
  reason: string;
}

/**
 * May this account open another workspace, and how many has it left?
 *
 * `null` is the master account, which sells the plans rather than holding one
 * and is not limited by them. Everyone else is bounded by the plan they are on,
 * counted against the workspaces they have actually opened.
 */
export function resellAllowance(parentId: string | null): ResellAllowance {
  if (parentId === null) {
    return { allowed: -1, used: childrenOf(null).length, remaining: -1, canCreate: true, reason: '' };
  }
  const parent = loadSubAccounts().find(a => a.id === parentId);
  if (!parent) {
    return { allowed: 0, used: 0, remaining: 0, canCreate: false, reason: 'That workspace no longer exists.' };
  }
  const allowed = planById(parent.plan).limits.resell;
  const used = childrenOf(parentId).length;
  if (allowed < 0) return { allowed, used, remaining: -1, canCreate: true, reason: '' };
  const remaining = Math.max(0, allowed - used);
  return {
    allowed,
    used,
    remaining,
    canCreate: remaining > 0,
    reason: remaining > 0 ? '' :
      `${planById(parent.plan).name} includes ${allowed} sub-account${allowed === 1 ? '' : 's'} and all ${allowed} are in use. Upgrade the plan to open more.`,
  };
}

/**
 * Open a workspace under another one.
 *
 * The allowance is checked here rather than only in the form, because the form
 * is one of several callers and the limit is what the customer is paying for.
 */
export function createSubAccount(partial: SubAccount): SubAccount {
  const parentId = partial.parentId ?? null;
  const allowance = resellAllowance(parentId);
  if (!allowance.canCreate) throw new Error(allowance.reason);
  const list = loadSubAccounts();
  saveSubAccounts([...list, { ...partial, parentId }]);
  return { ...partial, parentId };
}
export function updateSubAccount(id: string, patch: Partial<SubAccount>) {
  saveSubAccounts(loadSubAccounts().map(a => a.id === id ? { ...a, ...patch } : a));
}
export function deleteSubAccount(id: string) {
  /* Everything the account resold goes with it. Left behind, those rows have a
     parentId pointing at nothing: invisible to every dashboard, still counted
     against nobody's allowance, and still holding their data. */
  const doomed = new Set([id, ...descendantsOf(id).map(a => a.id)]);
  saveSubAccounts(loadSubAccounts().filter(a => !doomed.has(a.id)));
  /* And their data — every one of them, not just the account named. Wiping only
     the parent's keys would leave each resold workspace's contacts and
     campaigns in storage with no account left to reach them by. */
  const toDelete: string[] = [];
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i);
    if (!k) continue;
    for (const gone of doomed) {
      if (k.startsWith(`${PREFIX}${gone}_`)) { toDelete.push(k); break; }
    }
  }
  toDelete.forEach(k => window.localStorage.removeItem(k));
}

/* ── Per-account usage snapshot (for the agency dashboard) ── */
export interface AccountUsage { contacts: number; deals: number; conversations: number; reviews: number; }
export function accountUsage(id: string): AccountUsage {
  const count = (key: string): number => {
    try { const v = JSON.parse(rawGet(id, key) || '[]'); return Array.isArray(v) ? v.length : 0; } catch { return 0; }
  };
  let deals = 0;
  try {
    const pipes = JSON.parse(rawGet(id, 'crm_pipelines') || '[]');
    if (Array.isArray(pipes)) deals = pipes.reduce((s: number, p: { stages?: { deals?: unknown[] }[] }) => s + (p.stages ?? []).reduce((x, st) => x + (st.deals?.length ?? 0), 0), 0);
  } catch { /* ignore */ }
  return {
    contacts: count('crm_contacts'),
    deals,
    conversations: count('crm_mailboxes'),
    /* Written by the Reputation screen from the server's list (reputationService
       listReviews); the old local review list held sample data and is gone. */
    reviews: Number(rawGet(id, 'crm_reputation_count') || 0) || 0,
  };
}

/* ── First-run: create a default account and migrate any existing un-scoped data ── */
function ensureDefaultAccount(_get: (k: string) => string | null, _set: (k: string, v: string) => void) {
  const existing = _get('crm_subaccounts');
  if (existing && JSON.parse(existing).length) {
    if (!_get('crm_active_account')) _set('crm_active_account', JSON.parse(existing)[0].id);
    return;
  }
  /* A workspace already chosen — the one the server issued at sign-in — is
     registered, never replaced. Sign-in selects an agency owner's workspace
     without adding it to this list, and the next page load used to invent
     "acct-<timestamp>" over it: an empty workspace the server had never heard
     of, so the owner's Reviews, contacts and settings seemed to vanish and
     every call answered 403 (test:reputation, 2026-11-18). */
  const chosen = _get('crm_active_account');
  const id = chosen && !chosen.startsWith('__') ? chosen : `acct-${Date.now()}`;
  const def: SubAccount = {
    id, name: 'Main Workspace', businessName: 'My Business', contactName: '', contactEmail: '',
    phone: '', industry: '', color: '#3e63dd', plan: 'agency', price: 0, status: 'active', createdAt: new Date().toISOString(),
  };
  _set('crm_subaccounts', JSON.stringify([def]));
  _set('crm_active_account', id);

  // Migrate: copy pre-existing un-scoped crm_* keys into this account's namespace
  const migrate: [string, string][] = [];
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i);
    if (k && k.startsWith('crm_') && !GLOBAL_KEYS.has(k) && !k.startsWith(PREFIX)) {
      const val = _get(k);
      if (val != null) migrate.push([`${PREFIX}${id}_${k}`, val]);
    }
  }
  migrate.forEach(([nk, v]) => _set(nk, v));
}

/**
 * Put the workspace the server issued into this browser's registry.
 *
 * Sign-in points `crm_active_account` at the id the server gave the customer,
 * but nothing added that id to `crm_subaccounts` — the registry only ever held
 * the `acct-<timestamp>` placeholder `ensureDefaultAccount` invents on the
 * login screen. So `activeAccount()` was null for every new customer, and the
 * screens that need it were dead ends on day one: Plan & billing said "No
 * workspace is selected" (where the trial bar's "Choose a plan" lands),
 * Branding said there was nothing to brand, so the checklist's "Put your name
 * on it" could never be done, and the workspace switcher never drew.
 *
 * The placeholder goes at the same time, but only an untouched one: never
 * selected, so nothing was ever stored under its prefix. Left in the switcher
 * it is one click from being claimed on the server as a sub-account, against
 * an allowance the customer is paying for.
 */
export function adoptOwnWorkspace(id: string, who: { name?: string; email?: string }): void {
  const list = loadSubAccounts();
  const holdsData = (accountId: string): boolean => {
    for (let i = 0; i < window.localStorage.length; i++) {
      if (window.localStorage.key(i)?.startsWith(`${PREFIX}${accountId}_`)) return true;
    }
    return false;
  };
  const kept = list.filter(a => a.id === id || !(
    /^acct-\d+$/.test(a.id) && a.name === 'Main Workspace' && !a.parentId && !holdsData(a.id)
  ));
  const missing = !kept.some(a => a.id === id);
  if (!missing && kept.length === list.length) return;
  if (missing) {
    kept.unshift({
      id, parentId: null, name: 'My workspace', businessName: '',
      contactName: who.name ?? '', contactEmail: who.email ?? '', phone: '', industry: '',
      /* The plan is the server's to say (planUsage in services/automation.ts);
         this is only the entry plan the server assumes until a payment says
         otherwise, so the allowance shown here matches the one it enforces. */
      color: '#3e63dd', plan: 'starter', price: 0, status: 'active', createdAt: new Date().toISOString(),
    });
  }
  saveSubAccounts(kept);
}

/** Switch active account and hard-reload so every context/service re-reads scoped data. */
export function switchAccount(id: string) {
  setActiveAccountId(id);
  window.location.href = import.meta.env.BASE_URL || '/';
}
