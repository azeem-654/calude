/**
 * Automatic management of the client finder's campaigns
 * (`/api/client-manage.php`, lib/clientManage.ts). Every action names its
 * account and a business workspace, and both are checked.
 *
 *   get    the switch, the day's limit, what was done and why, what needs a yes
 *   set    the switch and the day's limit for all campaigns together
 *   hold   pause all sending, or let the same campaigns go on
 *
 * A suggestion is carried out by the route it belongs to (a higher limit by
 * client-sending `set`, more people by client-campaign `more`): each is the
 * customer's press, like any other.
 */
import { body, fail, json } from '../lib/http';
import { userFromToken, workspaceAccess, type Env } from '../lib/db';
import { sellerOf } from '../lib/clientCampaign';
import { holdAll, manageOf, manageView, setManage } from '../lib/clientManage';
import { MAX_DAY } from '../lib/clientManagePlan';

interface Req { token?: string; accountId?: string; action?: string; projectId?: string; auto?: unknown; dayCap?: unknown; on?: unknown }
const s = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);

export async function handleClientManage(req: Request, env: Env): Promise<Response> {
  const d = await body<Req>(req);
  const user = await userFromToken(env.DB, d.token);
  if (!user) return fail('Sign in again — this action needs a current session.', 401, { code: 'unauthorised' });
  const accountId = s(d.accountId, 80), projectId = s(d.projectId, 80), act = s(d.action, 20);
  if (!accountId) return fail('A valid workspace is required.');
  const access = await workspaceAccess(env.DB, user, accountId);
  if (!access.ok) return fail(access.message ?? 'That workspace is not yours.', 403, { code: access.code });
  if (!projectId || !await sellerOf(env, accountId, projectId)) return fail('That business workspace is not one of yours.', 403);
  const now = async (extra: Record<string, unknown> = {}) => json({ success: true, manage: await manageView(env, accountId, projectId), ...extra });

  if (act === 'get') return now();
  if (act === 'set') {
    const was = await manageOf(env, accountId, projectId);
    const auto = typeof d.auto === 'boolean' ? d.auto : !!was.auto;
    const typed = d.dayCap === undefined ? was.day_cap : d.dayCap === '' || d.dayCap === null ? 0 : Number(d.dayCap);
    if (!Number.isInteger(typed) || typed < 0 || typed > MAX_DAY) return fail(`Type a whole number, up to ${MAX_DAY.toLocaleString('en')}.`, 200, { field: 'manage.cap' });
    if (auto && !typed) return fail('Say how many emails a day all your campaigns may send together.', 200, { field: 'manage.cap' });
    await setManage(env, accountId, projectId, { auto, dayCap: typed });
    return now();
  }
  if (act === 'hold') {
    if (typeof d.on !== 'boolean') return fail('Say whether to pause or to go on.');
    return now({ changed: await holdAll(env, accountId, projectId, d.on) });
  }
  return fail('Unknown action.');
}
