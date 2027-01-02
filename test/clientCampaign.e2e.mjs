/**
 * The client finder's campaigns (docs/CLIENT-FINDER-PLAN.md §7 step 3), on the
 * server and in a browser at 390 and 1280: a name becomes a campaign that finds
 * and checks people and then asks; a sentence changes it and can be undone;
 * nobody is approved except by a press about the people on the screen; a
 * customer's own list goes in; and nothing at all is sent.
 *
 *   VITE_BASE=/ npm run build
 *   npm run test:campaigns
 *
 * Self-contained, as clientSetup.e2e.mjs (the same switches): the AI, the
 * websites and the mail lookups are a mock here, and the business index is
 * worker/test/fixtures/places, whose rows are invented.
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';

const PORT = Number(process.env.PORT ?? 8877), B = `http://127.0.0.1:${PORT}`, MOCK = PORT + 200, M = `http://127.0.0.1:${MOCK}`;
const persist = path.resolve(process.env.PC_TMP ?? '.', `.wrangler-camp-${PORT}`);
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`}`.slice(0, 900)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ── The world outside ── */
const asked = [];
let aiDown = '';
/* The supplier of business people (Icypeas), and the websites of a few firms (f1.test/f1 …). */
const ICY = 'icy-good-key-1234567890', icyAsked = [], icyReads = {};
let icyBroke = false;
const icypeas = (p, key, b) => {
  icyAsked.push([p, b]);
  if (key !== ICY) return [401, { success: false }];
  if (icyBroke) return [200, { success: false, validationErrors: [{ type: 'InsufficientCredits' }] }];
  if (p === 'find-people/count') return [200, { success: true, total: 1 }];
  if (p === 'find-people') {
    const site = b.query.currentCompanyWebsite.include[0], f = site.split('.')[0], lead = (firstname, lastname, lastJobTitle, lastCompanyWebsite = `https://www.${site}`) => ({ firstname, lastname, lastJobTitle, lastCompanyWebsite, profileUrl: `https://www.linkedin.com/in/${firstname.toLowerCase()}` });
    return [200, { success: true, leads: f === 'f2' ? [lead('Ali', 'Raza', 'Production Manager')] : f === 'f4' ? [lead('Nora', 'Quiet', 'Production Manager')] : f === 'f6' ? [lead('Else', 'Where', 'Production Manager', 'https://another.example.com')] : f === 'f7' ? [lead('Slow', 'Motion', 'Production Manager')] : [] }];
  }
  if (p === 'email-search') return [200, { success: true, item: { _id: b.firstname, status: 'NONE' } }];
  const n = icyReads[b.id] = (icyReads[b.id] ?? 0) + 1, item = (status, email) => [200, { success: true, items: [{ status, results: { emails: email ? [{ email, certainty: 'ultra_sure' }] : [] } }] }];
  return b.id === 'Ali' ? (n < 2 ? item('IN_PROGRESS') : item('DEBITED', 'ali.raza@f2.example.com')) : b.id === 'Nora' ? item('FOUND', 'nora@f4.example.com') : b.id === 'Slow' ? item('SCHEDULED') : item('DEBITED_NOT_FOUND');
};
const SITES = {
  '/?f1': '<p>We press steel. Meet us below, we are always open to visitors.</p><a href="/f1/team">Our team</a>', '/f1/team': '<h2>Our team</h2><h3>Sara Malik</h3><p>Production Manager</p><p>sara.malik@f1.example.com</p><h3>Tom Gold</h3><p>Owner</p>',
  '/?f3': '<p>A family firm.</p><h3>Omar Khan</h3><p>Owner</p><p>info@f3.example.com</p>', '/?f6': '<p>Our owner is proud of this firm and its people, and has been for thirty years.</p>',
};
const answer = said => {
  const has = t => said.includes(t), line = k => new RegExp(k + ': (.*)').exec(said)?.[1] ?? '';
  if (has('has only given it a name')) {
    const name = line("The campaign's name");
    return { offer: 'A yearly steriliser service', problem: 'They must service a steriliser every year.', place: /Leeds/.test(name) ? 'Leeds, England' : '', kinds: [/nobody|space/i.test(name) ? 'astronauts' : /roof/i.test(name) ? 'roofers' : 'dentists'], must: ['a practice with its own chairs'], not: ['a dental school'], examples: [], size: 'any' };
  }
  if (has('You look after one campaign')) {
    const m = /The owner's message:\n<<<\n([\s\S]*?)\n>>>/.exec(said)[1];
    if (/only bradford/i.test(m)) return { reply: 'Looking only in Bradford.', places_add: ['Bradford, England'], places_remove: ['Leeds, England, United Kingdom'] };
    if (/franchise/i.test(m)) return { reply: 'Franchises are left out from now on.', not_add: ['a franchise'] };
    if (/atlantis/i.test(m)) return { reply: 'Looking in Atlantis.', places_add: ['Zzyzxville'], places_remove: ['Leeds, England, United Kingdom'] };
    if (/how many/i.test(m)) return { reply: `${/Facts: (\d+) people/.exec(said)[1]} are waiting for you.` };
    return { reply: '' };
  }
  if (has('Say which person at such a company')) return { jobs: ['Production Manager', 'Owner'] };
  if (has('List the people it names')) return { out: [...said.matchAll(/^COMPANY (\d+): (.*)$/gm)].map(([, i, name]) => ({ i: Number(i), people: name === 'F1 Example Steel' ? [{ name: 'Sara Malik', job: 'Production Manager' }, { name: 'Tom Gold', job: 'Owner' }] : name === 'F3 Example Steel' ? [{ name: 'Omar Khan', job: 'Owner' }] : [{ name: 'Made Up', job: 'owner' }] })) };
  if (has('Wanted: Nobody')) return { kinds: ['astronauts'] };
  if (has('brings up the wrong businesses') || has('has nothing under the names')) return { kinds: ['orthodontists'] };
  if (has('Check a list of businesses')) {
    return { out: [...said.matchAll(/^(\d+)\. ([^|]+) \| listed as: [^|]+\| wanted as: ([^|]+)\|/gm)].map(([, i, name, as]) => {
      const no = has('SHOWS that it is') && !/Braces/.test(name) ? 'Nothing shows it' : /Dental \d*7 *$/.test(name) ? 'A dental school, not a practice' : has('- a franchise') && /Dental \d*3 *$/.test(name) ? 'Part of a franchise' : /Brace clinics/.test(as) && !/Braces/.test(name) ? 'A dentist, not a brace clinic' : '';
      return { i: Number(i), keep: !no, why: no || 'A practice with its own chairs' };
    }) };
  }
  if (has('Write one first email')) {
    return { subject: 'Your steriliser service', body: `${/Greet them with "([^"]+)"/.exec(said)[1]}\n\n${has('asked for this change') ? 'Short one: ' : ''}We service sterilisers for dental practices, and our engineers answer the phone.\n\nWhen is yours due?\n\nDana`, known: 'It is a dental practice, from its listing.' };
  }
  return {};
};
const mock = http.createServer((req, res) => {
  let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
    const u = new URL(req.url, M);
    const send = (o, code = 200, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(type === 'application/json' ? JSON.stringify(o) : o); };
    if (u.pathname === '/dns-query') { const n = u.searchParams.get('name') ?? ''; return send(/dental5\./.test(n) ? { Status: 3 } : { Status: 0, Answer: u.searchParams.get('type') === 'MX' ? [{ type: 15, data: `10 mx.${n}.` }] : [] }); }
    if (u.pathname.includes(':generateContent')) {
      const said = JSON.parse(body).contents.flatMap(c => c.parts).map(p => p.text ?? '').join('\n');
      asked.push(said);
      if (aiDown && said.includes(aiDown)) { aiDown = ''; return send({ error: { message: 'bad request' } }, 400); }
      return send({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer(said)) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5 } });
    }
    if (u.pathname.startsWith('/v1beta/models')) return send({ models: [] });
    if (u.pathname.startsWith('/api/')) { const [code, o] = icypeas(u.pathname.slice(5), req.headers.authorization, JSON.parse(body || '{}')); return send(o, code); }
    if (SITES[u.pathname + u.search]) return send(`<html><body>${SITES[u.pathname + u.search]}</body></html>`, 200, 'text/html');
    if (u.pathname === '/') return send('<html><body><p>A dental practice with its own chairs and a friendly team, open every weekday for families.</p></body></html>', 200, 'text/html');
    send('no such page', 404, 'text/plain');
  });
});
mock.keepAliveTimeout = 120_000;
await new Promise(r => mock.listen(MOCK, '127.0.0.1', r));
const vars = [`APP_ORIGIN:${B}`, `GEMINI_BASE:${M}`, `SITE_TEST_ORIGIN:${M}`, `DOH_BASE:${M}/dns-query`, `PEOPLE_FINDER_BASE:${M}`, `AI_API_KEY:AIzaCAMPS${'x'.repeat(30)}`];

fs.rmSync(persist, { recursive: true, force: true });
if (process.env.PC_CLEAN_DB) fs.cpSync(process.env.PC_CLEAN_DB, persist, { recursive: true });
else execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to "${persist}"`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
/* The packed index, in the local bucket. PC_PLACES_READY: PC_CLEAN_DB already has it. */
if (!process.env.PC_PLACES_READY) {
  const IDX = 'worker/test/fixtures/places/index';
  for (const f of fs.readdirSync(IDX, { recursive: true }).map(x => String(x).replace(/\\/g, '/')).filter(x => fs.statSync(`${IDX}/${x}`).isFile())) {
    execSync(`npx wrangler r2 object put crmpro-places/${f} --file ${IDX}/${f} --local --persist-to "${persist}"`, { stdio: 'ignore' });
  }
}
const wr = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--local', '--ip', '127.0.0.1', '--port', String(PORT), '--inspector-port', String(PORT + 500), '--persist-to', persist, '--test-scheduled', ...vars.flatMap(v => ['--var', v]), ...(process.env.PC_DIST ? ['--assets', process.env.PC_DIST] : [])],
  { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
const stop = () => { mock.closeAllConnections?.(); mock.close(); try { if (process.platform === 'win32') execSync(`taskkill /pid ${wr.pid} /T /F`, { stdio: 'ignore' }); else process.kill(-wr.pid, 'SIGTERM'); } catch { /* gone */ } };
const crash = e => { console.log('CRASH', e?.stack ?? String(e), '\n', wlog.slice(-2500)); stop(); process.exit(1); };
process.on('uncaughtException', crash); process.on('unhandledRejection', crash);
let ip = 1;
const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Connection: 'close', 'CF-Connecting-IP': `10.7.0.${ip++ % 250}` }, body: JSON.stringify(body) }).then(r => r.json());
for (let i = 0; ; i++) { try { if ((await api('data.php', { action: 'ping' }))) break; } catch { if (i > 100) crash(new Error('the Worker did not start')); } await sleep(600); }
/* Written through wrangler: a second process writing locks the Worker out of its own database. */
let dbId = '';
const run = async (sql, ...params) => {
  const base = `${B}/cdn-cgi/local/explorer/api/d1/database`;
  dbId ||= (await fetch(base).then(r => r.json())).result.find(d => !/lead/i.test(JSON.stringify(d)))?.uuid;
  const r = await fetch(`${base}/${dbId}/raw`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sql, params: params.map(String) }) }).then(x => x.json());
  if (!r.success) throw new Error(`write: ${sql.slice(0, 80)} ${JSON.stringify(r.errors ?? r)}`);
};
const add = (table, row) => run(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, ...Object.values(row));
const ago = h => new Date(Date.now() - h * 3_600_000).toISOString();

const PW = 'Sup3rSecret!23-camps';
const OWNER = (await api('auth.php', { action: 'bootstrap', email: 'owner@camp.test', password: PW, name: 'Install Owner' })).token;
const signUp = async (email, businessName) => {
  await api('auth.php', { action: 'register', email, password: PW, name: 'Dana Hill', businessName });
  const u = await api('auth.php', { action: 'login', email, password: PW });
  await run('UPDATE crm_users SET email_verified_at = ? WHERE email = ?', ago(1), email).catch(() => {});
  return { T: u.token, A: u.user.accountId, email };
};
const read = async (sql, ...params) => {
  const r = await fetch(`${B}/cdn-cgi/local/explorer/api/d1/database/${dbId}/raw`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sql, params: params.map(String) }) }).then(x => x.json());
  const t = r.result?.[0]?.results; return (t?.rows ?? []).map(row => Object.fromEntries(t.columns.map((c, i) => [c, row[i]])));
};
const camp = (who, action, more = {}) => api('client-campaign.php', { token: who.T, accountId: who.A, projectId: who.P, action, ...more });

/** A customer with a business workspace, as the set-up leaves one. */
const business = async (email, name) => {
  const u = await signUp(email, name);
  const pf = await api('projects.php', { action: 'save_portfolio', token: u.T, accountId: u.A, name, source: 'manual', profile: { companyName: name, description: 'Sells and services sterilisers for dental practices.', offer: 'Steriliser servicing, Gloves', website: '' } });
  const pj = await api('projects.php', { action: 'save_project', token: u.T, accountId: u.A, name, kind: 'leadgen', portfolioId: pf.id, objective: 'Find dental practices that need a steriliser service', brief: { version: 1, prompt: '', plannerChannels: [] } });
  if (!pj.id) throw new Error(`no business: ${JSON.stringify([pf, pj])}`);
  return { ...u, P: pj.id };
};
const stepAll = async (who, id) => { for (let i = 0; i < 40; i++) { const r = await camp(who, 'step', { id }); if (!r.campaign?.job || r.campaign.failed) return r; } throw new Error('it never finished'); };
const folk = (id, stage) => read('SELECT id, name, email, query, found_at FROM crm_project_prospects WHERE campaign_id = ? AND stage = ? ORDER BY found_at, id', id, stage);

/* ── Without a browser ── */
const robo = async () => {
  const u = await business('robo@camp.test', 'Robo Sterilisers'), other = await business('other@camp.test', 'Somebody Else');
  /* Already theirs, in three ways. */
  const optOut = email => add('crm_unsubscribes', { account_id: u.A, email, at: ago(1) });
  await optOut('hello@leedsdental2.example.com');
  await add('crm_project_prospects', { id: 'pp-had', account_id: u.A, project_id: u.P, ref: 'x:1', name: 'Leeds Dental 4', email: 'dana@leedsdental4.example.com', source: 'free', status: 'ready', found_at: ago(50) });
  ok('a name is asked for at its box', (await camp(u, 'create', { name: 'x' })).field === 'campaign.name');
  const made = await camp(u, 'create', { name: 'Dental practices in Leeds' });
  const id = made.campaign.id;
  ok('and not the same one twice', (await camp(u, 'create', { name: 'dental PRACTICES in Leeds' })).field === 'campaign.name');
  const r = await stepAll(u, id), c = r.campaign;
  ok('a name becomes a campaign: place, kinds, rules and the offer', c.brief.places[0]?.name === 'Leeds, England, United Kingdom' && c.brief.trades.join() === 'dentists' && c.brief.not.length === 1 && /yearly/.test(c.brief.offer), c.brief);
  ok('it finds enough to ask about and stops', c.state === 'review' && c.counts.waiting >= 50 && c.counts.waiting < 62 && !c.job, [c.state, c.counts]);
  ok('it approved nobody', c.counts.approved === 0);
  const w = await folk(id, 'waiting');
  ok('nobody who opted out, was known already, or does not fit', !w.some(p => /leedsdental(2|4)\.|Dental \d*7$/.test(`${p.email} ${p.name}`)) && c.tally.notfit >= 4, [c.tally, w.slice(0, 2)]);
  ok('who was left out and why can be read', c.away.some(a => /dental school/.test(a.why)));
  ok('the rest of the directory is counted, not read', c.found.emails > c.tally.looked, [c.found, c.tally]);
  ok('one example email, to one of them', w.some(p => c.email?.body.includes(`Hi ${p.name} team`)) && !c.email.old, c.email);

  /* One of somebody else's: every action, by their own workspace and by this one. */
  for (const action of ['get', 'step', 'save', 'chat', 'answer', 'undo', 'same', 'people', 'approve', 'unapprove', 'remove', 'restore', 'more', 'write', 'stop', 'start', 'retry', 'import', 'delete']) {
    const more = { id, name: 'Stolen', text: 'Only Bradford', ids: [w[0].id], stage: 'waiting', all: true, before: '9', expect: c.counts.waiting, rows: [{ email: 'a@b.co' }] };
    const mine = await camp(other, action, more), theirs = await api('client-campaign.php', { token: other.T, accountId: u.A, projectId: u.P, action, ...more });
    ok(`another customer cannot ${action}`, mine.success !== true && theirs.success !== true && !mine.campaign && !mine.people, [mine, theirs]);
  }
  for (const action of ['list', 'create', 'import']) {
    const r2 = await api('client-campaign.php', { token: other.T, accountId: other.A, projectId: u.P, action, name: 'In your business', rows: [{ email: 'a@b.co' }] });
    ok(`nor ${action} in a business workspace that is not theirs`, r2.success !== true && !r2.campaigns, r2);
  }
  /* A person of this campaign, named through another campaign of the same customer. */
  const solo = (await camp(other, 'create', { name: 'Theirs in Leeds' })).campaign.id;
  await camp(other, 'approve', { id: solo, ids: [w[0].id] });
  ok('nor approve a person through a campaign of their own', (await folk(id, 'approved')).length === 0);

  /* Approving is about the list that was read. */
  const list = await camp(u, 'people', { id, stage: 'waiting' });
  ok('the list: a page at a time, what they are, and until when', list.people.length === 50 && list.total === w.length && list.kinds[0].kind && /its own chairs/.test(list.people[0].why), [list.total, list.kinds]);
  const late = await camp(u, 'approve', { id, all: true, before: list.last, expect: list.total - 1 });
  ok('a list that has changed since is not approved', late.code === 'changed' && (await folk(id, 'approved')).length === 0, late);
  await camp(u, 'remove', { id, ids: [w[0].id], why: 'Too small' });
  await camp(u, 'approve', { id, ids: [w[1].id, w[2].id] });
  await optOut(w[3].email);
  const all = await camp(u, 'approve', { id, all: true, before: list.last, expect: list.total - 3 });
  ok('approved: all but the one who asked to be left alone since', all.approved === w.length - 4 && all.left === 1 && all.campaign.counts.waiting === 0, [all.approved, all.left, all.campaign?.counts]);
  ok('stopping and starting approve nobody, and stopped nobody can be approved', (await camp(u, 'stop', { id })).campaign.state === 'stopped' && /stopped/.test((await camp(u, 'approve', { id, ids: [w[0].id] })).error ?? '') && (await camp(u, 'start', { id })).campaign.counts.approved === w.length - 2);

  /* More: read on from there, taught by what was turned down, and asking again. */
  await camp(u, 'more', { id });
  const m = (await stepAll(u, id)).campaign;
  ok('fifty more are found, and wait', m.counts.waiting >= 50 && m.counts.approved === w.length - 2, m.counts);
  ok('the search was told who was turned down, and why', asked.some(a => a.includes('NOT a fit') && a.includes('Too small')));
  const emails = (await read('SELECT email FROM crm_project_prospects WHERE campaign_id = ?', id)).map(x => x.email);
  ok('nobody twice', new Set(emails).size === emails.length);

  /* The chat. */
  const log = async () => (await camp(u, 'get', { id })).log;
  const q = await camp(u, 'chat', { id, text: 'how many are waiting?' });
  ok('a question is answered from the facts, and changes nothing', q.log.at(-1).text === `${m.counts.waiting} are waiting for you.` && !q.log.at(-1).ops && q.campaign.run === m.run, q.log?.at(-1));
  const atl = await camp(u, 'chat', { id, text: 'look in Atlantis' });
  ok('a place nobody knows is said, and the old one stays', /could not find Zzyzxville/.test(atl.log.at(-1).text) && atl.campaign.brief.places.length === 1, atl.log?.at(-1));
  const b1 = await camp(u, 'chat', { id, text: 'only Bradford' });
  ok('a change that turns people away is asked about first', b1.log.at(-1).ask === m.counts.waiting && b1.campaign.brief.places[0].name.startsWith('Leeds') && b1.campaign.counts.waiting === m.counts.waiting, b1.log?.at(-1));
  const no = await camp(u, 'answer', { id, entry: b1.log.at(-1).id, yes: false });
  ok('no: nothing changed, and the question is closed', no.log.at(-1).refused && no.campaign.brief.places[0].name.startsWith('Leeds') && (await camp(u, 'answer', { id, entry: b1.log.at(-1).id, yes: true })).code === 'changed');
  const b2 = await camp(u, 'chat', { id, text: 'only Bradford please' });
  const yes = await camp(u, 'answer', { id, entry: b2.log.at(-1).id, yes: true });
  ok('yes: those waiting go, the approved stay', yes.campaign.counts.waiting === 0 && yes.campaign.counts.approved === w.length - 2 && yes.campaign.brief.places.map(p => p.name).join() === 'Bradford, England, United Kingdom', yes.campaign);
  const brad = (await stepAll(u, id)).campaign;
  ok('and it looks there instead', (await folk(id, 'waiting')).every(p => /bradford/i.test(p.query)) && brad.counts.waiting > 10, brad.counts);
  const back = await camp(u, 'undo', { id, entry: b2.log.at(-1).id });
  ok('undo asks too, when it would turn people away', back.confirm === brad.counts.waiting && back.campaign.brief.places[0].name.startsWith('Bradford'), back.confirm);
  const undone = await camp(u, 'undo', { id, entry: b2.log.at(-1).id, confirm: true });
  ok('and puts it back', undone.campaign.brief.places.map(p => p.name).join() === 'Leeds, England, United Kingdom' && undone.log.find(l => l.id === b2.log.at(-1).id).undone && (await camp(u, 'undo', { id, entry: b2.log.at(-1).id })).code === 'changed');
  await stepAll(u, id);
  const f1 = await camp(u, 'chat', { id, text: 'no franchises' });
  ok('a stricter rule looks at those waiting again', f1.campaign.job === 'recheck' && f1.campaign.counts.checking > 0 && f1.campaign.counts.approved === w.length - 2, [f1.campaign.job, f1.campaign.counts]);
  await stepAll(u, id);
  ok('…and only the ones that fail it go', !(await folk(id, 'waiting')).some(p => /Dental \d*3$/.test(p.name)) && (await folk(id, 'approved')).some(p => /Dental \d*3$/.test(p.name)) && (await folk(id, 'waiting')).length > 5, (await folk(id, 'waiting')).length);

  /* A change taken back while the one before is still being looked at. */
  const had = (await folk(id, 'waiting')).length;
  await camp(u, 'save', { id, brief: { not: ['a dental school', 'a franchise', 'closed on Mondays'] } });
  const [, flip] = await Promise.all([camp(u, 'step', { id }), sleep(30).then(async () => camp(u, 'undo', { id, entry: (await log()).at(-1).id }))]);
  const after = (await stepAll(u, id)).campaign;
  ok('undone half way through: nobody is left hanging, and nobody is lost', flip.success && after.counts.checking === 0 && after.counts.waiting >= had && !after.job, [had, after.counts, after.job]);

  /* The same change in another campaign; the offer stays each one's own. */
  const two = (await camp(u, 'create', { name: 'More dentists', place: 'Bradford' })).campaign.id;
  await stepAll(u, two);
  const same = await camp(u, 'same', { id, entry: f1.log.at(-1).id });
  const t2 = await camp(u, 'get', { id: two });
  ok('do the same in the others', same.changed === 1 && t2.campaign.brief.not.includes('a franchise') && /same change as in/.test(t2.log.at(-1).text), [same.changed, t2.campaign?.brief]);

  /* Most were wrong: it changes its own words once, says so, and that can be undone. */
  const br3 = (await camp(u, 'create', { name: 'Brace clinics in Leeds' })).campaign.id;
  const rw = await stepAll(u, br3);
  ok('few fit: better words are tried, and it says so', rw.campaign.brief.trades.join() === 'orthodontists' && rw.campaign.reworded.length === 1 && /changed what I search for/.test(rw.log.at(-1).text) && !!rw.log.at(-1).ops, [rw.campaign.brief.trades, rw.log.at(-1)]);
  const none = await stepAll(u, (await camp(u, 'create', { name: 'Nobody in Leeds' })).campaign.id);
  ok('nobody there: it says so and stops', none.campaign.state === 'empty' && none.campaign.found.emails === 0, none.campaign.state);
  const sp = (await camp(u, 'create', { name: 'Space braces in Leeds' })).campaign.id;
  const wide = await stepAll(u, sp);
  ok('none under that name: a broader one is tried, and it says so', wide.campaign.brief.trades.join() === 'orthodontists' && wide.campaign.found.emails > 0 && /none under those names/.test(wide.log.at(-1).text) && (await folk(sp, 'waiting')).every(p => /Braces/.test(p.name)), [wide.campaign.brief.trades, wide.campaign.found, wide.log.at(-1)]);
  await camp(u, 'undo', { id: sp, entry: wide.log.at(-1).id, confirm: true });
  const asWas = await stepAll(u, sp);
  ok('…and taken back, it is left alone', asWas.campaign.brief.trades.join() === 'astronauts' && asWas.campaign.state === 'empty', [asWas.campaign.brief.trades, asWas.campaign.state]);
  const lost = await stepAll(u, (await camp(u, 'create', { name: 'Dentists somewhere', place: 'Zzyzxville' })).campaign.id);
  ok('a place nobody knows: it asks, and does not guess', lost.campaign.state === 'needs' && lost.campaign.lost === 'Zzyzxville' && !lost.campaign.brief.places.length, lost.campaign);

  /* Their own list. */
  const rows = [{ email: 'Ann@Practice.example.com', company: 'Ann Dental', person: 'Ann Lee' }, { email: 'ann@practice.example.com' }, { email: 'not an address' }, { email: 'bob@dental5.example.com', company: 'No such domain' }, { email: w[1].email, company: 'Already in the other one' }, { email: 'hello@leedsdental2.example.com', company: 'Opted out' }];
  const im = await camp(u, 'import', { name: 'My fair list', rows });
  ok('a list goes in: the twice, the broken and the known are counted', im.added === 3 && im.bad === 1 && im.same === 2, [im.added, im.bad, im.same]);
  const ic = (await stepAll(u, im.campaign.id)).campaign;
  ok('a dead address and one who opted out are left out; the person is greeted by name', ic.counts.waiting === 1 && ic.tally.dead === 1 && ic.tally.stopped === 1 && /^Hi Ann,/.test(ic.email?.body), [ic.counts, ic.tally, ic.email]);
  ok('a list is never searched for', /own list/.test((await camp(u, 'more', { id: im.campaign.id })).error ?? '') && (await camp(u, 'save', { id: im.campaign.id, brief: { places: [{ name: 'Leeds, England, United Kingdom', cc: 'GB' }] } })).campaign.brief.places.length === 0);
  ok('people are not added to a campaign that searches', (await camp(u, 'import', { id, rows })).success === false);

  /* The page is closed: the server goes on, and says so once. */
  const last = (await camp(u, 'create', { name: 'Roofers we like', place: 'Austin, Texas' })).campaign.id;
  aiDown = 'Roofers we like';
  const gone = () => run('UPDATE crm_client_campaigns SET seen_at = ? WHERE id = ?', ago(0.1), last);
  const minute = () => fetch(`${B}/__scheduled?cron=*+*+*+*+*`).then(x => x.text());
  const one = async () => (await read('SELECT * FROM crm_client_campaigns WHERE id = ?', last))[0];
  await gone();
  for (let i = 0; i < 40 && !(await one()).told_at; i++) { if (i % 6 === 0) await minute(); await sleep(500); }
  await sleep(300); await minute(); await sleep(500);
  const notes = (await read('SELECT title, body FROM crm_notices WHERE to_email = ?', u.email)).filter(n => /ready to check: Roofers/.test(n.title));
  const done = await one();
  ok('with nobody watching it goes on, past one bad answer, and tells the customer once', !done.job && !done.failed && notes.length === 1 && /Nothing has been sent/.test(notes[0].body), [done.job, done.failed, notes]);

  await camp(u, 'remove', { id: last, ids: [(await folk(last, 'waiting'))[0].id] });
  await camp(u, 'delete', { id: last });
  ok('deleted: the people go, and who was turned down is remembered', !(await one()) && !(await read('SELECT id FROM crm_project_prospects WHERE campaign_id = ?', last)).length && (await read("SELECT id FROM crm_project_prospects WHERE account_id = ? AND campaign_id = '' AND status = 'removed'", u.A)).length === 1);
  await api('projects.php', { action: 'delete_project', token: u.T, accountId: u.A, id: u.P, projectId: u.P });
  ok('a deleted business workspace takes its campaigns with it', !(await read('SELECT id FROM crm_client_campaigns WHERE account_id = ?', u.A)).length);
  ok('and nothing was ever sent', !(await read('SELECT COUNT(*) AS n FROM crm_delivery_log WHERE account_id = ?', u.A))[0].n);
};

/* ── The person who decides ── */
const people = async () => {
  const u = await business('who@camp.test', 'Press Brakes'), key = (action, more = {}, token = OWNER) => api('people-finder.php', { token, action, ...more });
  const id = (await camp(u, 'create', { name: 'Dental practices in Leeds' })).campaign.id;
  const plain = (await stepAll(u, id)).campaign;
  ok('who to write to there is worked out from the offer, and shown', plain.brief.roles.join() === 'Production Manager,Owner' && plain.counts.finding === 0 && !plain.sites, [plain.brief.roles, plain.counts]);
  ok('nobody found there: the shared address, and it says so', plain.tally.shared === plain.counts.waiting && plain.tally.own === 0, plain.tally);

  for (const action of ['status', 'save', 'test', 'remove', 'price']) ok(`a customer cannot ${action} the supplier's key`, (await key(action, { apiKey: ICY }, u.T)).code === 'not_owner');
  ok('nor somebody signed out', (await key('status', {}, 'nobody')).code === 'unauthorised');
  ok('something that is no key is not kept', (await key('save', { apiKey: 'my key' })).field === 'people.key' && !(await key('status')).set);
  const refused = await key('save', { apiKey: 'wrong-key-0123456789' });
  ok('a key the supplier refuses says so', refused.set && refused.tested.ok === false && refused.status === 'error', refused);
  const saved = await key('save', { apiKey: ICY });
  ok('a good key works, and never comes back', saved.status === 'ok' && !JSON.stringify([saved, await key('status'), await api('platform.php', { token: OWNER, action: 'status' })]).includes(ICY), saved);
  ok('it is encrypted where it is kept', !(await read("SELECT credentials FROM crm_install_providers WHERE kind = 'people_finder'"))[0].credentials.includes(ICY));

  const firm = (n, email = `info@${n}.example.com`) => add('crm_project_prospects', { id: `pp-${n}`, account_id: u.A, project_id: u.P, campaign_id: id, stage: 'finding', ref: `t:${n}`, name: `${n.toUpperCase()} Example Steel`, email, website: n === 'f8' ? 'http://f8.test/branches/leeds' : `http://${n}.test/?${n}`, query: 'dentists|leeds, england, united kingdom', source: 'free', status: 'ready', found_at: ago(1), note: JSON.stringify({ about: 'x', why: 'fits', at: email }) });
  const f = async n => { const r = (await read('SELECT stage, email, email_status, person_name, person_role, note FROM crm_project_prospects WHERE id = ?', `pp-${n}`))[0]; return r && { ...r, note: JSON.parse(r.note) }; };
  await add('crm_unsubscribes', { account_id: u.A, email: 'nora@f4.example.com', at: ago(1) });
  for (const n of ['f1', 'f2', 'f3', 'f4', 'f6', 'f7']) await firm(n);
  await firm('f5', '');
  await run("UPDATE crm_client_campaigns SET job = 'who' WHERE id = ?", id);
  const done = (await stepAll(u, id)).campaign, [f1, f2, f3, f4, f5, f6, f7] = await Promise.all(['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'].map(f));
  ok('named on their own website, with their address there', f1.person_name === 'Sara Malik' && f1.person_role === 'Production Manager' && f1.email === 'sara.malik@f1.example.com' && f1.note.who.own && f1.note.who.how === 'site' && /\/f1\/team$/.test(f1.note.who.page) && f1.stage === 'waiting', f1);
  ok('…and the supplier was not asked about them', !icyAsked.some(([, b]) => JSON.stringify(b).includes('f1.')));
  ok('not on the website: the supplier knows them, and is named', f2.person_name === 'Ali Raza' && f2.email === 'ali.raza@f2.example.com' && f2.note.who.via === 'Icypeas' && f2.note.who.profile === 'https://www.linkedin.com/in/ali' && f2.note.at === 'info@f2.example.com', f2);
  ok('a name, and no address of their own: the shared one, called that', f3.person_name === 'Omar Khan' && f3.email === 'info@f3.example.com' && f3.note.who.own === false, f3);
  ok('somebody who asked to be left alone is not reached by another door', !f4);
  ok('nobody and no address: left out', !f5);
  ok('a name the AI made up, and somebody who works elsewhere, are not used', f6.person_name === '' && f6.email === 'info@f6.example.com' && !f6.note.who.own, f6);
  ok('a search that does not end is given up after a few looks', f7.person_name === 'Slow Motion' && f7.email === 'info@f7.example.com' && !f7.note.pend && icyReads.Slow > 4, [f7, icyReads]);
  ok('each is counted once', done.tally.own === 2 && done.tally.named === 2 && done.tally.nobody === 1 && done.tally.stopped === 1, done.tally);
  ok('only what was found is counted against the allowance', (await read("SELECT SUM(n) AS n FROM crm_verifier_usage WHERE kind = 'people' AND account_id = ? AND period LIKE 'd:%'", u.A))[0].n === 2);
  const bought = n => icyAsked.filter(([p, b]) => p === 'email-search' && b.firstname === n).length, searched = d => icyAsked.filter(([p, b]) => p === 'find-people' && JSON.stringify(b).includes(d)).length;
  const kept = async who => (await read('SELECT * FROM crm_people_known WHERE who = ?', who))[0];
  ok('what the supplier said is kept, with the address, and with whom it found none for', (await kept('ali raza')).email === 'ali.raza@f2.example.com' && (await kept('omar khan')).state === 'none' && !(await kept('sara malik')), await read('SELECT who, email, state FROM crm_people_known'));
  const spent = (await key('status')).costs;
  ok('the owner sees what it cost: addresses bought, and names looked up', spent.found === 2 && spent.rows >= 4 && spent.credits === Math.round((2 + spent.rows * 0.02) * 100) / 100 && Math.abs(spent.cents - spent.credits * 1.9) < 0.01 && !spent.typed && spent.eachMail === null, spent);
  ok('a price that is no price is refused at its box', (await key('price', { price: 'lots' })).field === 'people.price' && (await key('price', { price: '0' })).field === 'people.price');
  const priced = (await key('price', { price: '$9.75' })).costs;
  ok('their own price is used from then on', priced.typed && priced.per1000 === 975 && Math.abs(priced.cents - priced.credits * 0.975) < 0.01, priced);

  /* Another customer finds the same company: nobody is asked, and nobody is paid. */
  const v = await business('who2@camp.test', 'Roll Formers'), vid = (await camp(v, 'create', { name: 'Dental practices in Leeds' })).campaign.id;
  await stepAll(v, vid);
  const calls = [bought('Ali'), searched('f2.'), searched('f6.')];
  for (const n of ['f2', 'f6']) await add('crm_project_prospects', { id: `qq-${n}`, account_id: v.A, project_id: v.P, campaign_id: vid, stage: 'finding', ref: `t:${n}`, name: `${n.toUpperCase()} Example Steel`, email: `info@${n}.example.com`, website: `http://${n}.test/?${n}`, query: 'dentists|leeds, england, united kingdom', source: 'free', status: 'ready', found_at: ago(1), note: JSON.stringify({ about: 'x', why: 'fits', at: `info@${n}.example.com` }) });
  await run("UPDATE crm_client_campaigns SET job = 'who' WHERE id = ?", vid); await stepAll(v, vid);
  const again = (await read('SELECT email, person_name, note FROM crm_project_prospects WHERE id = ?', 'qq-f2'))[0];
  ok('another customer, the same company: the same person, and still named as the source', again.email === 'ali.raza@f2.example.com' && JSON.parse(again.note).who.via === 'Icypeas', again);
  ok('…without asking the supplier again, nor where it knew nobody', JSON.stringify(calls) === JSON.stringify([bought('Ali'), searched('f2.'), searched('f6.')]) && calls[0] === 1, [calls, bought('Ali'), searched('f2.'), searched('f6.')]);
  const two = (await key('status')).costs;
  ok('…and it is counted as spared, by customer', two.saved === 1 && two.found === 2 && two.spared > 0.9 && two.customers.length === 2 && two.customers.find(c => c.owner === 'who2@camp.test')?.cents === 0, two);
  ok('…and not against the second customer’s allowance', !(await read("SELECT n FROM crm_verifier_usage WHERE kind = 'people' AND account_id = ?", v.A)).length);

  const shown = (await camp(u, 'people', { id, stage: 'waiting' }));
  ok('the list says how many have an address of their own', shown.own === 2, shown.own);

  /* An approved one is never changed; the others are looked up again for another job. */
  await camp(u, 'approve', { id, ids: ['pp-f1'] });
  await camp(u, 'save', { id, brief: { roles: ['Owner'] } });
  ok('another job: whoever was found goes, and the shared address is back meanwhile', (await f('f2')).stage === 'finding' && (await f('f2')).email === 'info@f2.example.com' && !(await f('f2')).person_name && (await f('f1')).email === 'sara.malik@f1.example.com' && (await f('f1')).stage === 'approved', await f('f2'));
  await stepAll(u, id);
  ok('…and the best there is found again', (await f('f2')).email === 'ali.raza@f2.example.com' && (await f('f3')).person_name === 'Omar Khan', await f('f2'));
  ok('…without paying for the same person twice', bought('Ali') === 1 && bought('Omar') === 1, [bought('Ali'), bought('Omar')]);

  /* Only named people: it asks before it drops the rest. */
  const q = await camp(u, 'save', { id, brief: { reach: 'person' } });
  ok('only people with their own address: it asks first', q.confirm > 10 && (await f('f3')).stage === 'waiting', q);
  const only = await camp(u, 'save', { id, brief: { reach: 'person' }, confirm: true });
  ok('…then the rest go, and they stay', only.campaign.counts.waiting === 1 && !(await f('f3')) && (await f('f2')).stage === 'waiting' && (await f('f1')).stage === 'approved', only.campaign?.counts);

  /* The supplier has no credits left: said to the owner, and the campaign goes on. */
  icyBroke = true;
  await camp(u, 'save', { id, brief: { reach: 'any' } });
  await firm('f8'); /* and one that nothing is kept of */ await firm('f9'); await run("UPDATE crm_client_campaigns SET job = 'who' WHERE id = ?", id);
  const dry = (await stepAll(u, id)).campaign;
  ok('no credits left: the owner is told why, and nothing stops', (await key('status')).lastError.includes('no credits') && (await f('f8')).email === 'info@f8.example.com' && !dry.failed, [await key('status'), dry.failed]);
  icyBroke = false;
  /* Asked to be removed, once: gone from what is kept, and not kept again. */
  const out = await api('leaddir.php', { token: OWNER, action: 'remove', email: 'ali.raza@f2.example.com' });
  ok('somebody who asks to be removed is not kept either', out.success && !(await kept('ali raza')), [out, await kept('ali raza')]);
  await camp(u, 'save', { id, brief: { roles: ['Production Manager'] } }); await stepAll(u, id);
  ok('…nor written to, nor kept when the supplier names them again', !(await kept('ali raza'))?.email && (await f('f2'))?.email !== 'ali.raza@f2.example.com', [await kept('ali raza'), await f('f2')]);
  await key('remove');
  ok('taken out', !(await key('status')).set);
};

/* ── In a browser ── */
const pw = createRequire(path.join(process.env.PC_PW ?? '/opt/node22/lib/node_modules', 'x.js'))('playwright');
const br = await pw.chromium.launch(process.env.PC_CHROME ? { executablePath: process.env.PC_CHROME } : {});
const shots = process.env.SHOTS; if (shots) fs.mkdirSync(shots, { recursive: true });
const open = async (w, email) => {
  const ctx = await br.newContext({ viewport: { width: w, height: w < 800 ? 844 : 800 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(30_000);
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(`${B}/login`, { waitUntil: 'domcontentloaded' });
  await p.getByLabel('Email or username').fill(email); await p.getByLabel('Password', { exact: true }).fill(PW);
  await p.getByRole('button', { name: /^(Log|Sign) in$/i }).first().click();
  await p.waitForURL(u => !/login/.test(u.pathname));
  const pic = async name => { if (shots) await p.screenshot({ path: `${shots}/ca-${name}-${w}.png`, fullPage: true }); };
  /* Nothing past the right edge, and no box or button smaller than a finger on a phone. */
  const fits = async name => {
    const r = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth,
      small: [...document.querySelectorAll('.fd-page button, .fd-page input:not([type=radio]):not([type=checkbox])')].filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 30).map(e => e.textContent || e.placeholder) }));
    ok(`${w}: ${name} fits`, r.over <= 0 && !r.small.length, r); await pic(name);
  };
  return { ctx, p, errs, pic, fits };
};
const heading = (p, name) => p.getByRole('heading', { name, level: 1 }).waitFor();

const customer = async w => {
  const who = await business(`c${w}@camp.test`, 'Bright Sterilisers');
  const { ctx, p, errs, pic, fits } = await open(w, who.email);
  /* Quiet first: wrangler's local proxy quits altogether when a page is left in the middle of a request. */
  const to = async path => { await p.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {}); await p.goto(`${B}${path}`, { waitUntil: 'domcontentloaded' }); };
  const tab = name => p.getByRole('tab', { name }).click();
  await to('/campaigns'); await p.getByText('No campaigns yet').waitFor(); await fits('none');
  await p.getByRole('link', { name: 'Start the first one' }).click();
  await p.getByRole('button', { name: 'Find them' }).click();
  ok(`${w}: an empty name is refused under its box`, /Say who it is for/.test(await p.getByRole('alert').innerText())); await fits('new');
  await sleep(700);
  await p.getByLabel('Who is it for?').fill('Dental practices'); await p.getByLabel(/Where\?/).fill('Leeds'); await p.keyboard.press('Enter');
  await p.getByTestId('fd-campaign').waitFor();
  await p.locator('.fd-people li').first().waitFor(); await pic('working');
  await p.getByText(/waiting for your yes/).waitFor({ timeout: 60_000 });
  ok(`${w}: it found them while I watched, and asks`, Number(/(\d+) waiting for your yes/.exec(await p.locator('.fd-head').innerText())?.[1]) >= 50, await p.locator('.fd-head').innerText());
  await p.getByRole('button', { name: /^Approve all/ }).waitFor(); await fits('people');
  const names = () => p.locator('.fd-lead-who > b').allInnerTexts();
  ok(`${w}: nobody by name there: the address is called the company's shared one`, /shared address. We found nobody by name/.test(await p.locator('.fd-people li').first().innerText()));
  /* As if two of them had somebody to write to. */
  const two = await folk((await read('SELECT id FROM crm_client_campaigns WHERE account_id = ?', who.A))[0].id, 'waiting');
  const named = (i, o) => run("UPDATE crm_project_prospects SET person_name = ?, person_role = ?, note = json_set(note, '$.who', json(?)) WHERE id = ?", o.name, o.role, JSON.stringify(o.who), two[i].id);
  await named(0, { name: 'Ali Raza', role: 'Production Manager', who: { how: 'supplier', own: true, via: 'Icypeas', profile: 'https://www.linkedin.com/in/ali' } });
  await named(1, { name: 'Omar Khan', role: 'Owner', who: { how: 'site', own: false, page: 'https://f3.example.com/team' } });
  await to(new URL(p.url()).pathname + '?tab=people'); await p.getByText('Ali Raza').waitFor(); await fits('named');
  const seen = await p.locator('.fd-people').innerText();
  ok(`${w}: the person, their job, and whose address it is`, /Ali Raza, Production Manager · LinkedIn/.test(seen) && /Their own address, from Icypeas/.test(seen) && /Omar Khan, Owner/.test(seen) && /We did not find their own/.test(seen), seen.slice(0, 700));
  await p.getByRole('button', { name: /^Approve all/ }).click();
  ok(`${w}: approving all says how many go to a person`, /1 goes to a person at their own work address/.test(await p.getByRole('dialog').innerText()), await p.getByRole('dialog').innerText());
  await p.getByRole('button', { name: 'Cancel' }).click(); await p.getByRole('dialog').waitFor({ state: 'detached' });
  const first = await names();
  ok(`${w}: each with why it fits and a link`, /its own chairs/.test(await p.locator('.fd-people li').first().innerText()) && await p.locator('.fd-people li a').first().getAttribute('rel') === 'noreferrer noopener');

  await p.locator('.fd-people li').nth(0).getByRole('button', { name: 'Not a fit' }).click();
  await p.getByLabel(`What is wrong with ${first[0]}?`).fill('Too far'); await p.getByRole('button', { name: 'Turn down', exact: true }).click();
  await p.waitForFunction(n => ![...document.querySelectorAll('.fd-lead-who b')].some(b => b.textContent === n), first[0]);
  await p.locator('.fd-people li').nth(0).getByRole('button', { name: 'Approve' }).click();
  await p.waitForFunction(n => ![...document.querySelectorAll('.fd-lead-who b')].some(b => b.textContent === n), first[1]);
  await p.getByRole('button', { name: /^Turned down/ }).click(); await p.getByText('Too far').waitFor();
  ok(`${w}: turned down with my reason, and it can come back`, (await names()).join() === first[0] && await p.getByRole('button', { name: 'Bring back' }).isVisible()); await pic('turned');
  await p.getByRole('button', { name: /^Approved/ }).click(); await p.getByRole('button', { name: 'Take back' }).waitFor();
  ok(`${w}: one approved`, (await names()).join() === first[1]);
  await p.getByRole('button', { name: /^To check/ }).click(); await p.getByRole('button', { name: /^Approve all/ }).waitFor();

  /* The chat: beside the list on a computer, its own tab on a phone. */
  if (w === 390) await tab('Ask for a change');
  const say = async t => { await p.getByRole('textbox', { name: 'Ask for a change', exact: true }).fill(t); await p.keyboard.press('Enter'); };
  await say('no franchises');
  await p.locator('.fd-msg ul', { hasText: 'must not be: a franchise' }).waitFor(); await fits('chat');
  await p.getByRole('button', { name: 'Undo' }).click(); await p.getByText('Undone').waitFor();
  ok(`${w}: a sentence changes it, in words I can read, and Undo takes it back`, !JSON.parse((await read('SELECT brief FROM crm_client_campaigns WHERE account_id = ?', who.A))[0].brief).not.includes('a franchise'));
  await p.getByText(/waiting for your yes/).waitFor({ timeout: 60_000 });
  await say('only Bradford'); await p.getByText(/This turns away \d+ businesses/).waitFor(); await pic('ask');
  await p.getByRole('button', { name: 'Leave it' }).click(); await p.getByText('Left as it was').waitFor(); ok(`${w}: turning people away is asked first, and No leaves it`, true);

  await tab('Who we look for');
  await p.getByLabel('Add a town, state or country').fill('Zzyzxville'); await p.keyboard.press('Enter'); await p.getByText(/could not find "Zzyzxville"/).waitFor();
  await sleep(700);
  await p.getByLabel('Add who to leave out').fill('closed on Fridays'); await p.keyboard.press('Enter');
  await p.locator('.fd-who .fd-chip', { hasText: 'closed on Fridays' }).waitFor(); await fits('who');
  await p.getByLabel('Add a job title').fill('Practice Manager'); await p.keyboard.press('Enter');
  await p.locator('.fd-who .fd-chip', { hasText: 'Practice Manager' }).waitFor();
  ok(`${w}: who should get it there is on the page, and a job can be added`, await p.locator('.fd-who .fd-chip', { hasText: 'Production Manager' }).count() === 1);
  await p.getByText(/waiting for your yes/).waitFor({ timeout: 60_000 });
  await p.getByLabel('Only people with their own work address').click(); await p.getByRole('dialog').waitFor(); await pic('person');
  ok(`${w}: only named people: it says first how many go`, /turns away \d+ businesses/.test(await p.getByRole('dialog').innerText()));
  await p.getByRole('button', { name: 'Cancel' }).click(); await p.getByRole('dialog').waitFor({ state: 'detached' });
  await p.getByRole('button', { name: 'Remove Leeds, England, United Kingdom' }).click();
  await p.getByRole('dialog').waitFor(); await pic('sure');
  ok(`${w}: taking a place out says how many go`, /turns away \d+ businesses/.test(await p.getByRole('dialog').innerText()));
  await p.getByRole('button', { name: 'Cancel' }).click(); await p.getByRole('dialog').waitFor({ state: 'detached' });
  ok(`${w}: cancel leaves it`, await p.locator('.fd-who .fd-chip', { hasText: 'Leeds' }).count() === 1);

  await tab('Email');
  await p.locator('.fd-mail-body').waitFor(); await fits('email');
  await p.getByLabel('What you offer them').fill('A free steriliser check'); await p.getByLabel('Why they need it').click();
  await p.getByText('This was written before you changed the words above.').waitFor();
  await p.getByLabel('Ask for a change to the email').fill('shorter');
  await p.waitForFunction(() => ![...document.querySelectorAll('button')].find(b => b.textContent === 'Rewrite')?.disabled, null, { timeout: 60_000 });
  await p.getByRole('button', { name: 'Rewrite' }).click(); await p.locator('.fd-mail-body', { hasText: 'Short one' }).waitFor();
  ok(`${w}: the email is rewritten with the new offer`, asked.some(a => a.includes('Write one first email') && a.includes('A free steriliser check')));
  await tab('Progress'); await p.getByText('In the business directory').waitFor(); await fits('progress');
  ok(`${w}: progress says nothing was sent`, /Emails sent[\s\S]*0/.test(await p.locator('.fd-steps').innerText()));

  /* Approvals: the whole batch, after seeing it. */
  await to('/approvals'); await p.getByRole('heading', { name: 'Dental practices' }).waitFor(); await p.locator('.fd-bars li').first().waitFor(); await p.locator('.fd-mail-body').waitFor(); await fits('approvals');
  await p.getByRole('button', { name: /^Approve all/ }).click();
  ok(`${w}: says before approving that nothing is sent`, /Approving sends nothing/.test(await p.getByRole('dialog').innerText()));
  await p.getByRole('dialog').getByRole('button', { name: /^Approve/ }).click(); await p.getByText(/Dental practices: \d+ businesses approved/).waitFor();
  await p.getByText('Nothing waits for you').waitFor(); await pic('approved');
  const got = await read('SELECT stage, COUNT(*) AS n FROM crm_project_prospects WHERE account_id = ? GROUP BY stage', who.A);
  ok(`${w}: approved, and the one turned down still is`, got.find(x => x.stage === 'approved').n >= 40 && got.find(x => x.stage === 'no').n === 1 && !got.some(x => x.stage === 'waiting'), got);

  /* A list of their own, as Excel writes it in half of Europe. */
  await to('/campaigns/new'); await p.getByRole('button', { name: 'Use my own list' }).click();
  const csv = (name, text) => p.getByTestId('fd-csv').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
  await csv('people.xlsx', 'PK'); await p.getByText(/pick CSV/).waitFor(); ok(`${w}: an Excel file is told how`, true);
  await csv('My fair.csv', '\uFEFFVorname;Nachname;Mail address;Firma\r\nAnn;Lee;ann@practice.example.com;"Ann; Dental"\r\nBob;Ray;nope;Bob Dental\r\nCy;Day;cy@daydental.example.com;Day Dental\r\n');
  await p.getByText(/3 lines, 2 with an email address/).waitFor();
  await p.getByLabel('Company').selectOption({ label: 'Firma' }); await fits('list');
  ok(`${w}: what will go in is shown`, /Ann; Dental/.test(await p.locator('.fd-peek').innerText()), await p.locator('.fd-peek').innerText());
  await p.getByRole('button', { name: /^Add 2 people/ }).click();
  await p.getByRole('heading', { name: '2 people were added' }).waitFor();
  ok(`${w}: the one without an address is said`, /1 line has no email address/.test(await p.locator('main').innerText())); await pic('added');
  await p.getByRole('link', { name: 'Open the campaign' }).click(); await p.getByText('2 waiting for your yes').waitFor(); await fits('own');
  ok(`${w}: a list has no search to steer`, await p.getByRole('tab').count() === 4 && !(await p.getByRole('tab', { name: 'Who we look for' }).count()));

  await to('/campaigns'); await p.locator('.fd-camps tbody tr').nth(1).waitFor(); await fits('campaigns');
  const t = await p.locator('.fd-camps').innerText();
  ok(`${w}: both are on the list, with what waits`, /My fair[\s\S]*2 waiting for your yes/.test(t) && /Dental practices\s*Ready to send/.test(t), t);
  if (w === 1280) ok(`${w}: the menu counts what waits for a yes`, (await p.locator('.fd-link', { hasText: 'Approvals' }).innerText()).replace(/\D/g, '') === '2', await p.locator('.fd-nav').innerText());
  await to('/'); await p.getByTestId('fd-dashboard').waitFor(); await p.locator('.fd-table tbody tr').nth(1).waitFor();
  const home = await p.locator('main').innerText();
  ok(`${w}: the dashboard has both, and what waits`, /Dental practices/.test(home) && /2 people to check/.test(home), home.slice(0, 900)); await fits('home');

  await p.getByRole('link', { name: 'My fair', exact: true }).click(); await p.getByTestId('fd-campaign').waitFor();
  await p.getByRole('button', { name: 'More', exact: true }).click(); await p.getByRole('menuitem', { name: 'Delete the campaign' }).click();
  await p.getByRole('button', { name: 'Delete it' }).click(); await p.getByTestId('fd-campaigns').waitFor();
  ok(`${w}: deleted after a yes`, (await read('SELECT id FROM crm_client_campaigns WHERE account_id = ?', who.A)).length === 1);
  ok(`${w}: nothing was sent`, !(await read('SELECT COUNT(*) AS n FROM crm_delivery_log WHERE account_id = ?', who.A))[0].n);
  const dead = await p.evaluate(() => window.__deadEnds ?? []); ok(`${w}: no refusal named a box that is not on the screen`, !dead.length, dead);
  ok(`${w}: no page errors`, !errs.length, errs);
  await ctx.close();
};

/* The owner's card with what people cost. Last and alone: Settings asks for a great deal at once, and the local server quits when a page is left in the middle of it. */
const costCard = async () => {
  const key = (action, more = {}) => api('people-finder.php', { token: OWNER, action, ...more });
  await key('save', { apiKey: ICY }); const c = (await key('price', { price: '9.75' })).costs;
  for (const w of [390, 1280]) {
    const { ctx, p, errs } = await open(w, 'owner@camp.test');
    /* Quiet first, as below: the local server quits when a page is left in the middle of a request. */
    const quiet = () => p.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
    await quiet(); await p.goto(`${B}/settings`, { waitUntil: 'domcontentloaded' });
    await p.getByRole('button', { name: /^Platform services/ }).first().click();
    const card = p.locator('#platform-people-finder'); await card.getByText('This month, for all customers').waitFor();
    const t = await card.innerText();
    ok(`${w}: the owner's card says what was paid, what was free, and what each person cost`, t.includes(`${c.found} address`) && t.includes(`${c.saved} address`) && /at your \$9\.75 for 1,000/.test(t) && /a customer pays 4¢ an email/.test(t) && /who2@camp\.test/.test(t), t);
    await card.locator('[data-field="people.price"]').fill('lots'); await card.getByRole('button', { name: 'Save price' }).click();
    await card.getByText(/Type what you pay/).waitFor();
    const r = await card.evaluate(e => ({ over: document.documentElement.scrollWidth - innerWidth, wide: [...e.querySelectorAll('*')].filter(x => x.getBoundingClientRect().right > e.getBoundingClientRect().right + 1).length, dead: window.__deadEnds ?? [] }));
    ok(`${w}: the card fits, and a wrong price is said on it`, r.over <= 0 && !r.wide && !r.dead.length && !errs.length, [r, errs]);
    if (shots) await card.screenshot({ path: `${shots}/ca-cost-${w}.png` });
    await quiet(); await ctx.close();
  }
};

const only = process.env.ONLY ?? '';
await Promise.all([...(only && only !== 'api' ? [] : [robo(), people()]), ...(only && only !== 'ui' ? [] : [customer(390), customer(1280)])]);
if (only !== 'ui') await costCard();
await br.close();
console.log(`\n${pass} passed, ${fail} failed`);
stop(); process.exit(fail ? 1 : 0);
