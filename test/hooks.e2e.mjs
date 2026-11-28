/**
 * Incoming webhooks end to end, against a running `wrangler dev --local`:
 * an address is made, a chat tool and a Google Sheet post to it, contacts and
 * a deal land in the workspace, and every way of getting it wrong is refused.
 *
 *   npx wrangler dev --local &   then   npm run test:hooks:e2e
 */
import { execSync } from 'node:child_process';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8787';
const run = Date.now().toString(36);
let passes = 0, failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passes++; console.log(`  ✓ ${name}`); } else { failures++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
};
async function api(path, body) {
  const r = await fetch(`${BASE}/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Connection: 'close', 'CF-Connecting-IP': '10.9.9.9' }, body: JSON.stringify(body) });
  let data = {}; try { data = await r.json(); } catch { /* not json */ }
  return { status: r.status, data, ok: !!data.success };
}
async function post(address, body, type = 'application/json') {
  const r = await fetch(address.replace(/^https?:\/\/[^/]+/, BASE), { method: 'POST', headers: { 'Content-Type': type, Connection: 'close' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  let data = {}; try { data = await r.json(); } catch { /* not json */ }
  return { status: r.status, data };
}
const persist = process.env.PERSIST ? ` --persist-to ${process.env.PERSIST}` : '';
const d1 = sql => { try { return JSON.parse(execSync(`npx wrangler d1 execute crmpro --local${persist} --json --command ${JSON.stringify(sql)}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0]?.results ?? []; } catch (e) { console.log(String(e.stdout ?? e)); return []; } };
d1('DELETE FROM crm_signup_attempts');

const signUp = async (tag, ip) => {
  const email = `hook-${tag}-${run}@example.test`;
  const r = await fetch(`${BASE}/api/auth.php`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ action: 'register', email, name: `Hook ${tag}`, password: 'Correct-horse-9' }) }).then(x => x.json());
  if (!r.success) throw new Error(JSON.stringify(r));
  return { token: r.token, acct: r.user.accountId };
};
const A = await signUp('a', '10.3.1.1');
const contacts = () => JSON.parse(d1(`SELECT v FROM crm_data WHERE account_id = '${A.acct}' AND k = 'crm_contacts'`)[0]?.v ?? '[]');

console.log('Making an address');
const noName = await api('hooks.php', { action: 'create', token: A.token, accountId: A.acct, name: ' ' });
check('a nameless webhook is refused, on the name box', !noName.ok && noName.data.field === 'hook.name', JSON.stringify(noName.data));
const made = await api('hooks.php', { action: 'create', token: A.token, accountId: A.acct, name: 'AnyChat' });
const address = made.data.address ?? '';
check('an address is made, carrying its secret once', made.ok && /lead-webhook\.php\?key=phk_/.test(address), JSON.stringify(made.data).slice(0, 200));
const listed = await api('hooks.php', { action: 'list', token: A.token, accountId: A.acct });
check('the list never carries the secret', listed.ok && !JSON.stringify(listed.data).includes(address.split('key=')[1]));
const stored = d1(`SELECT key_hash FROM crm_inbound_hooks WHERE id = '${made.data.hook.id}'`)[0]?.key_hash ?? '';
check('only a hash is stored', /^[0-9a-f]{64}$/.test(stored) && !stored.includes('phk_'));

console.log('Leads arriving');
const chat = await post(address, { contact: { first_name: 'Ana', last_name: 'Ruiz', phone_number: '+34 600 111 222', email: 'Ana@Example.com' }, channel: 'whatsapp' });
check('an AnyChat-style lead creates a contact', chat.status === 200 && chat.data.created === 1, JSON.stringify(chat.data));
let list = contacts();
check('…named, with its email lower-cased and its source', list[0]?.name === 'Ana Ruiz' && list[0]?.email === 'ana@example.com' && list[0]?.source === 'Webhook: AnyChat', JSON.stringify(list[0]).slice(0, 200));
check('…and the extra field kept', list[0]?.customFields?.channel === 'whatsapp');
const again = await post(address, { contact: { phone_number: '600111222', first_name: 'Ana' }, notes: 'second message' });
check('the same person by phone updates, not duplicates', again.data.updated === 1 && contacts().length === 1, JSON.stringify(again.data));

/* A pipeline to put deals on, as the app would have synced it. */
const pipes = JSON.stringify([{ id: 'p1', name: 'Sales', stages: [{ id: 's1', name: 'New lead', color: '#000', deals: [] }] }]);
d1(`INSERT OR REPLACE INTO crm_data (account_id, k, v, updated_at) VALUES ('${A.acct}', 'crm_pipelines', '${pipes}', '${new Date().toISOString()}')`);
const upd = await api('hooks.php', { action: 'update', token: A.token, accountId: A.acct, id: made.data.hook.id, settings: { tags: ['AnyChat'], pipelineId: 'p1', stageId: 's1', keepOthers: true } });
check('tags and a pipeline stage are saved', upd.ok && upd.data.hook?.settings?.stageId === 's1', JSON.stringify(upd.data).slice(0, 200));
const sheet = await post(address, [
  { _sheet: 'Leads', _row: 2, Nombre: 'Bo Diaz', Correo: 'bo@example.com', WhatsApp: '+52 55 1234 5678', Presupuesto: '1500' },
  { _sheet: 'Leads', _row: 3, Nombre: 'Nobody' },
]);
check('a Sheets batch: one created, one refused with its reason', sheet.status === 200 && sheet.data.created === 1 && sheet.data.refused === 1 && /email or phone/i.test(sheet.data.results?.[1]?.problem ?? ''), JSON.stringify(sheet.data).slice(0, 300));
check('…the new lead is tagged', contacts().find(c => c.email === 'bo@example.com')?.tags?.includes('AnyChat'));
const deals = JSON.parse(d1(`SELECT v FROM crm_data WHERE account_id = '${A.acct}' AND k = 'crm_pipelines'`)[0]?.v ?? '[]')[0]?.stages?.[0]?.deals ?? [];
check('…and has a deal on the chosen stage, with its value', deals.length === 1 && deals[0].contactName === 'Bo Diaz' && deals[0].value === 1500, JSON.stringify(deals).slice(0, 200));
const form = await post(address, 'name=Cy&email=cy%40example.com', 'application/x-www-form-urlencoded');
check('a plain form post works too', form.data.created === 1, JSON.stringify(form.data));

const log = await api('hooks.php', { action: 'log', token: A.token, accountId: A.acct, id: made.data.hook.id });
check('the activity log says what happened', log.ok && log.data.log.some(l => l.status === 'refused') && log.data.log.some(l => l.status === 'created'));
const prev = await api('hooks.php', { action: 'preview', token: A.token, accountId: A.acct, id: made.data.hook.id });
check('the preview reads the last record without saving', prev.ok && prev.data.preview?.name === 'Cy');

console.log('Refusals');
const junk = await post(address, 'not json');
check('a body that is not JSON is refused, saying so', junk.status === 400 && /JSON/.test(junk.data.error ?? ''));
const bad = await post(`${BASE}/api/lead-webhook.php?key=phk_${'x'.repeat(40)}`, { email: 'z@z.io' });
check('a wrong address is refused', bad.status === 401);
await api('hooks.php', { action: 'update', token: A.token, accountId: A.acct, id: made.data.hook.id, enabled: false });
const paused = await post(address, { email: 'p@p.io' });
check('a switched-off address refuses', paused.status === 403 && paused.data.code === 'paused');
const rot = await api('hooks.php', { action: 'rotate', token: A.token, accountId: A.acct, id: made.data.hook.id });
await api('hooks.php', { action: 'update', token: A.token, accountId: A.acct, id: made.data.hook.id, enabled: true });
const old = await post(address, { email: 'o@o.io' });
const neu = await post(rot.data.address ?? '', { email: 'n@n.io' });
check('a new address stops the old one at once, and works', old.status === 401 && neu.data.created === 1, `${old.status} ${JSON.stringify(neu.data)}`);
const del = await api('hooks.php', { action: 'delete', token: A.token, accountId: A.acct, id: made.data.hook.id });
const gone = await post(rot.data.address ?? '', { email: 'g@g.io' });
check('deleted: refused, and its log gone', del.ok && gone.status === 401 && d1(`SELECT COUNT(*) AS n FROM crm_inbound_hook_log WHERE hook_id = '${made.data.hook.id}'`)[0]?.n === 0);

console.log(`\n${passes} passed, ${failures} failed.`);
process.exit(failures ? 1 : 0);
