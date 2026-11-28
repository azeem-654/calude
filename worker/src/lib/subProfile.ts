/**
 * What the server keeps of a sub-account's details (crm_workspaces.profile,
 * migration 0111) — the fields the Agency dashboard draws, and nothing else.
 *
 * Cleaned rather than refused: these are labels the agency typed about its
 * own client, shown back only to that agency, so an over-long name is cut
 * and an unknown status falls back, instead of losing the save. Branding is
 * not here: it has its own table (crm_workspace_branding). The price is the
 * figure the dashboard shows; what a client is charged is read from the
 * reseller's own rows in routes/resell.ts, never from this.
 */
export interface SubProfile {
  parentId: string | null;
  name: string;
  businessName: string;
  contactName: string;
  contactEmail: string;
  phone: string;
  industry: string;
  color: string;
  plan: string;
  price: number;
  status: string;
  createdAt: string;
  trialEndsAt?: string;
}

const STATUSES = new Set(['active', 'trial', 'paused', 'suspended', 'cancelled']);
const ID_OK = /^[A-Za-z0-9_.\-:]{1,64}$/;

export function cleanSubProfile(v: unknown): SubProfile {
  const a = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const str = (x: unknown, cap: number) => String(x ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, cap);
  const when = (x: unknown) => { const t = str(x, 40); return t && !Number.isNaN(Date.parse(t)) ? t : ''; };
  const parent = str(a.parentId, 64);
  const price = Number(a.price);
  const status = str(a.status, 20);
  const color = str(a.color, 20);
  const trial = when(a.trialEndsAt);
  return {
    parentId: parent && ID_OK.test(parent) ? parent : null,
    name: str(a.name, 120),
    businessName: str(a.businessName, 160),
    contactName: str(a.contactName, 120),
    contactEmail: str(a.contactEmail, 200),
    phone: str(a.phone, 40),
    industry: str(a.industry, 80),
    color: /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : '#3e63dd',
    plan: str(a.plan, 40) || 'pro',
    price: Number.isFinite(price) && price >= 0 ? Math.min(Math.round(price * 100) / 100, 1_000_000) : 0,
    status: STATUSES.has(status) ? status : 'active',
    createdAt: when(a.createdAt) || new Date().toISOString(),
    ...(trial ? { trialEndsAt: trial } : {}),
  };
}
