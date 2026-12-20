/**
 * The sun dashboard's Protron actions (src/services/protron/sunActions.ts),
 * checked the way the live model's calls are: through checkCall, on the
 * testing host where `protron-sun` is on. `test/protron.test.mts` checks that
 * live (app.protectedcentral.com) is never offered them.
 *
 *   npx tsx test/protronSun.test.mts
 */
const store = new Map<string, string>();
const ls = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};
const sent: { type: string; [k: string]: unknown }[] = [];
const loc = { hostname: 'testing.protectedcentral.com', pathname: '/' };
const g = globalThis as Record<string, unknown>;
g.localStorage = ls;
g.sessionStorage = ls;
g.location = loc;
g.CustomEvent = class { type: string; detail: unknown; constructor(t: string, i?: { detail?: unknown }) { this.type = t; this.detail = i?.detail; } };
g.window = { localStorage: ls, sessionStorage: ls, location: loc, dispatchEvent: (e: { detail: { type: string } }) => { sent.push(e.detail); return true; } };

const A = await import('../src/services/protron/actions.ts');

const out: string[] = [];
const ok = (n: string, p: boolean, d = '') => out.push(`${p ? 'PASS' : 'FAIL'}  ${n}${p ? '' : ` — ${d}`}`);
const customer = { isClient: false, isOwner: false };
const r = (call: unknown) => A.checkCall(call, customer);
const names = ['sun_overview', 'sun_open_workspace', 'sun_show_service'];

ok('S1 the three sun actions are offered on testing', names.every(n => A.ACTIONS.some(a => a.name === n)));
ok('S1 every sun action is read tier (it only moves the map)', A.ACTIONS.filter(a => a.name.startsWith('sun_')).every(a => a.tier === 'read'));
ok('S2 sun_overview takes no arguments', r({ name: 'sun_overview', args: {} }).ok && !r({ name: 'sun_overview', args: { accountId: 'acct-2' } }).ok);
ok('S2 sun_open_workspace needs a workspace', !r({ name: 'sun_open_workspace', args: {} }).ok && r({ name: 'sun_open_workspace', args: { workspace: 'p1' } }).ok);
ok('S2 sun_open_workspace: a known service and an item pass', r({ name: 'sun_open_workspace', args: { workspace: 'p1', service: 'email', item: 'i1' } }).ok);
ok('S2 sun_open_workspace: a made-up service is refused', !r({ name: 'sun_open_workspace', args: { workspace: 'p1', service: 'run_sql' } }).ok);
ok('S2 sun_open_workspace: a too-long id is refused', !r({ name: 'sun_open_workspace', args: { workspace: 'x'.repeat(81) } }).ok);
ok('S2 sun_show_service needs a known service', !r({ name: 'sun_show_service', args: {} }).ok && !r({ name: 'sun_show_service', args: { service: 'nope' } }).ok && r({ name: 'sun_show_service', args: { service: 'booking' } }).ok);

/* Running one sends the map its command and nothing else. */
const def = A.ACTIONS.find(a => a.name === 'sun_open_workspace')!;
const went: string[] = [];
const res = await def.run({ workspace: 'p1', service: 'email', item: 'i1' }, { navigate: (p: string) => went.push(p) } as never);
ok('S3 sun_open_workspace tells the map where to look', res.ok && sent.at(-1)?.type === 'focusWorkspace' && sent.at(-1)?.workspaceId === 'p1' && sent.at(-1)?.itemId === 'i1', JSON.stringify(sent.at(-1)));
ok('S3 on the dashboard it does not navigate', went.length === 0);
loc.pathname = '/contacts';
await A.ACTIONS.find(a => a.name === 'sun_overview')!.run({}, { navigate: (p: string) => went.push(p) } as never);
ok('S3 elsewhere it goes to the dashboard first', went[0] === '/' && sent.at(-1)?.type === 'overview');

console.log(out.join('\n'));
const failed = out.filter(l => l.startsWith('FAIL'));
console.log(`\n${out.length - failed.length}/${out.length} passed`);
if (failed.length) process.exit(1);
