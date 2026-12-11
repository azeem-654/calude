import { getSession } from './auth';
import { activeAccount } from './tenancy';
import { loadOnboarding } from './onboarding';

/**
 * Who the greeting is to. An account made by email code or Google before it
 * had a name is named after its address, and the dashboard said "Good evening,
 * aiautomationapp+audit1205" (audit E6-5). Settings → Profile's first name
 * wins; then a real name; then the business; then nobody.
 */
export function greetingName(): string {
  try {
    const p = JSON.parse(localStorage.getItem('crm_profile') || 'null') as { firstName?: string } | null;
    if (p?.firstName?.trim()) return p.firstName.trim().split(/\s+/)[0];
  } catch { /* nothing saved */ }
  const name = realName();
  if (name) return name.split(/\s+/)[0];
  const biz = businessName();
  return biz.length <= 28 ? biz : '';
}

/** The signed-in person's name, or '' when it is only their address's first part. */
function realName(): string {
  const u = getSession()?.user;
  const name = (u?.name ?? '').trim();
  const local = (u?.email ?? '').split('@')[0].toLowerCase();
  /* Named after the address: it is the address's first part, written as an
     address is (no capital), or carries its punctuation and digits. "Sam"
     from sam@… is a name; "sam" and "aiautomationapp+audit1205" are not. */
  const looksLikeAddress = !name || /[+@._\d]/.test(name.split(/\s+/)[0]) || (name.toLowerCase() === local && name === name.toLowerCase());
  return looksLikeAddress ? '' : name;
}

function businessName(): string {
  const biz = (activeAccount()?.businessName ?? '').trim();
  if (biz) return biz;
  try { return (loadOnboarding().profile?.companyName ?? '').trim(); } catch { return ''; }
}

/**
 * The account menu's first line: the full name, else the business, else ''
 * — and then the menu shows the address once, as the only line. A code-only
 * sign-up used to read "aiautomationapp+build4-1206" over the same address
 * (build-4 audit, failure 3).
 */
export function accountName(): string {
  return realName() || businessName();
}
