/**
 * The operator's sending network (`/api/send-network.php`, lib/sendNetwork.ts):
 * the outgoing mail server, the domains and their mailboxes. The install
 * owner's alone, every action: these domains carry every customer's emails.
 */
import { body, fail, json } from '../lib/http';
import { userFromToken, type Env } from '../lib/db';
import { addBoxes, addNetworkDomain, checkDomain, netDomain, networkView, removeNetworkDomain, saveOutgoing, switchBox, zonesToChoose } from '../lib/sendNetwork';

interface Req { token?: string; action?: string; server?: Record<string, unknown>; domain?: string; id?: string; names?: string; off?: boolean }

export async function handleSendNetwork(req: Request, env: Env): Promise<Response> {
  const d = await body<Req>(req);
  const user = await userFromToken(env.DB, d.token);
  if (!user) return fail('Sign in again — this action needs a current session.', 401, { code: 'unauthorised' });
  if (user.role !== 'agency' || user.accountId) return fail('Only the owner of this installation can open the sending network.', 403, { code: 'not_owner' });
  const act = String(d.action ?? ''), id = String(d.id ?? '').slice(0, 80);
  const all = async () => json({ success: true, network: await networkView(env) });
  const done = (r: { ok: true } | { ok: false; error: string; field?: string }) => (r.ok ? all() : fail(r.error, 200, r.field ? { field: r.field } : {}));

  if (act === 'get') return all();
  if (act === 'choose') { const r = await zonesToChoose(env); return r.ok ? json({ success: true, zones: r.zones }) : fail(r.error); }
  if (act === 'server') return done(await saveOutgoing(env, d.server && typeof d.server === 'object' ? d.server : {}));
  if (act === 'domain') return done(await addNetworkDomain(env, String(d.domain ?? '')));
  if (act === 'check') { const row = await netDomain(env, id); if (!row) return fail('That domain is not in the network.'); await checkDomain(env, row); return all(); }
  if (act === 'remove') return done(await removeNetworkDomain(env, id));
  if (act === 'boxes') return done(await addBoxes(env, id, String(d.names ?? '')));
  if (act === 'switch') { await switchBox(env, id, d.off === true); return all(); }
  return fail('Unknown action.');
}
