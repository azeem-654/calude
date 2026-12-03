import { getSession } from '../../services/auth';

/** The one install owner (CLAUDE.md): no workspace of their own, role agency. The phone puts Support first for them only. */
export function isOwnerSession(): boolean {
  const u = getSession()?.user;
  return !!u && u.accountId == null && u.role === 'agency';
}
