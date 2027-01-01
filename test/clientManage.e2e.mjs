/**
 * Automatic management of the client finder's campaigns
 * (docs/CLIENT-FINDER-PLAN.md §7 step 6), on the server and in a browser at 390
 * and 1280: one limit a day for all campaigns together, emails moved to what
 * works and never past a limit, a campaign paused when it brings nobody or its
 * addresses are dead, and nothing approved, raised or started by itself.
 *
 *   VITE_BASE=/ npm run build
 *   npm run test:manage
 *
 * Results that take weeks are written into the test's own database (`history`).
 * What is sent goes through the real claim, to the stand-in mail server of
 * test/lib/finderWorld.mjs. The rules by themselves are `test:manageplan`.
 */
import { finderWorld } from './lib/finderWorld.mjs';

const answer = said => {
  const hi = /Greet them with "([^"]+)"/.exec(said)?.[1];
  return hi ? { subject: 'Your steriliser service', body: `${hi}\n\nWe service sterilisers for dental practices, and our engineers answer the phone.\n\nWhen is yours due?\n\nDana`, known: '' } : {};
};
const world = await finderWorld({ name: 'manage', port: Number(process.env.PORT ?? 8891), answer, vars: ['PAYG:on'] });
const { ok, post, api, sql, ago, minute, turn, business, camp, sending, list, mails, writeAll, HOW, network, grownUp, browser, end } = world;
const manage = (who, action, more = {}) => api('client-manage.php', { token: who.T, accountId: who.A, projectId: who.P, action, ...more });
const one = async id => (await sql('SELECT * FROM crm_client_campaigns WHERE id = ?', id))[0];
const today = id => mails(id, "status = 'sent' AND known <> 'history'").then(x => x.length);
/** As if `people` had been written to weeks ago, in both styles, and some had answered. */
const history = async (who, id, people, { hot = 0, question = 0, bounced = 0, style = '', days = 20 } = {}) => {
  const tag = `h${Math.random().toString(36).slice(2, 8)}`, at = ago(24 * days);
  await sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${people})
    INSERT INTO crm_client_mails (id, account_id, project_id, campaign_id, prospect_id, step, to_email, to_name, known, style, status, due_at, sent_at, bounced, created_at, updated_at)
    SELECT '${tag}-' || i, ?, ?, ?, '${tag}-p' || i, 0, 'p' || i || '@${tag}.example.com', 'Practice ' || i, 'history', ${style ? `'${style}'` : "CASE i % 2 WHEN 0 THEN 'a' ELSE 'b' END"}, 'sent', ?, ?, CASE WHEN i > ${people - bounced} THEN 1 ELSE 0 END, ?, ? FROM n`, who.A, who.P, id, at, at, at, at);
  if (hot + question) await sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${hot + question})
    INSERT INTO crm_client_talks (prospect_id, account_id, project_id, campaign_id, sort, open, last_id, last_at, created_at, updated_at) SELECT '${tag}-p' || i, ?, ?, ?, CASE WHEN i <= ${hot} THEN 'hot' ELSE 'question' END, 0, 'x', ?, ?, ? FROM n`, who.A, who.P, id, at, at, at);
};
const people = (tag, n) => Array.from({ length: n }, (_, i) => `hello@${tag}${i}.example.com`);
const started = async (who, name, tag, n, more = {}) => {
  const id = await list(who, name, Array.isArray(n) ? n : people(tag, n));
  const r = await sending(who, 'start', { id, sending: { ...HOW, read: false, follow: [], perDay: 10, ...more } });
  if (!r.campaign?.sendOn) throw new Error(`not started: ${JSON.stringify(r).slice(0, 300)}`);
  await writeAll(who, id);
  return id;
};
/** The hourly look, now. */
const look = async who => { await sql("UPDATE crm_client_manage SET due_at = '' WHERE project_id = ?", who.P); await minute(); };

/* ── Without a browser ── */
const limits = async () => {
  const u = await business('limits@manage.test', 'Bright Sterilisers'), other = await business('other@manage.test', 'Somebody Else');
  const first = await manage(u, 'get');
  ok('to begin with it is off, with no limit and nothing done', first.success && !first.manage.auto && first.manage.dayCap === 0 && !first.manage.log.length && first.manage.spent === null, first);
  for (const [what, more] of [['no number', { auto: true }], ['half an email', { dayCap: 1.5 }], ['less than none', { dayCap: -1 }], ['more than a day holds', { dayCap: 2001 }], ['words', { dayCap: 'many' }]]) {
    const r = await manage(u, 'set', more); ok(`refused at its box: ${what}`, !r.success && r.field === 'manage.cap', r);
  }
  ok('a refusal switches nothing on', !(await manage(u, 'get')).manage.auto);
  ok("nobody else's", !(await manage({ ...other, P: u.P }, 'get')).manage && !(await manage({ ...other, P: u.P }, 'set', { auto: true, dayCap: 5 })).success && !(await manage({ ...other, P: u.P }, 'hold', { on: true })).success);

  const A = await started(u, 'Dentists in Leeds', 'la', 6), B = await started(u, 'Dentists in York', 'lb', 6);
  let r = await manage(u, 'set', { dayCap: 3 });
  ok('a limit for all campaigns, without the switch', r.success && !r.manage.auto && r.manage.dayCap === 3, r.manage);
  await turn(4);
  ok('both together stop at it', await today(A) + await today(B) === 3, [await today(A), await today(B)]);
  await manage(u, 'hold', { on: true }); await manage(u, 'set', { dayCap: 0 });
  await turn(2);
  ok('"Pause all sending": nothing goes', await today(A) + await today(B) === 3);
  const held = (await camp(u, 'list')).campaigns;
  ok('and the screen says so', held.every(c => c.held && !c.sendOn && !c.pausedWhy), held.map(c => [c.held, c.sendOn]));
  ok('nothing is written for them either', !(await sending(u, 'write', { id: A })).wrote);
  await sending(u, 'start', { id: A, sending: {} }); await turn(2);
  ok('one that is started by itself goes on, the other does not', await today(A) >= 4 && (await one(B)).held === 1, [await today(A), await today(B)]);
  const before = await today(B); r = await manage(u, 'hold', { on: false }); await turn(3);
  ok('and then they all go on', r.changed === 1 && await today(B) > before);
  await sending(u, 'pause', { id: B }); await manage(u, 'hold', { on: true }); await manage(u, 'hold', { on: false });
  ok('one the customer paused is not started by that', (await one(B)).send_on === 0);

  /* Dead addresses, with the switch off. */
  const D = await started(u, 'An old list', 'ld', [...people('ld', 2), 'gone@ldgone.example.com']); await history(u, D, 30, { bounced: 4 });
  for (let i = 0; i < 6 && (await one(D)).send_on; i++) await turn();
  const d = await one(D);
  ok('five dead addresses of thirty-odd: paused, with the reason, though the switch is off', d.send_on === 0 && /^5 of 3\d emails came back/.test(d.paused_why), [d.send_on, d.paused_why]);
  const view = (await camp(u, 'list')).campaigns.find(c => c.id === D);
  ok('the reason is on the campaign', view.pausedWhy === d.paused_why && !view.sendOn && !view.held && view.mails.bounced === 5, [view.pausedWhy, view.mails]);
  ok('and they are told once', (await sql("SELECT id FROM crm_notices WHERE to_email = ? AND title LIKE 'We paused%'", u.email)).length === 1);
  r = await sending(u, 'start', { id: D, sending: {} });
  ok('their press starts it again, and the old ones no longer count', r.campaign.sendOn && !r.campaign.pausedWhy && (await one(D)).judged_from > ago(1), r);
  await api('projects.php', { action: 'delete_project', token: u.T, accountId: u.A, id: u.P, projectId: u.P });
  ok('a deleted business workspace takes it along', !(await sql('SELECT 1 FROM crm_client_manage WHERE account_id = ?', u.A)).length);
};

const moves = async () => {
  const u = await business('moves@manage.test', 'Bright Sterilisers');
  const A = await started(u, 'Dentists in Leeds', 'ma', 14), B = await started(u, 'Dentists in York', 'mb', 14), C = await started(u, 'Vets', 'mc', 3);
  let r = await manage(u, 'set', { auto: true, dayCap: 12 });
  const share = async () => Object.fromEntries((await sql('SELECT id, share FROM crm_client_campaigns WHERE project_id = ?', u.P)).map(c => [c.id, c.share]));
  let s = await share();
  ok('on: an even start, and the day is not passed', r.manage.auto && !r.manage.learnt && s[A] + s[B] + s[C] === 12 && s[C] === 3 && Math.abs(s[A] - s[B]) <= 1, s);
  await history(u, A, 200, { hot: 10, style: 'b' }); await history(u, B, 199, { question: 1, style: 'a' }); await history(u, C, 200);
  const approved = (await sql("SELECT COUNT(*) AS n FROM crm_project_prospects WHERE project_id = ? AND stage = 'approved'", u.P))[0].n;
  await look(u); s = await share();
  const c = await one(C), m = (await manage(u, 'get')).manage;
  ok('nobody interested after two hundred: paused, and they are told', c.send_on === 0 && /200 people were written to and nobody/.test(c.paused_why) && (await sql("SELECT id FROM crm_notices WHERE to_email = ? AND title = 'We paused a campaign: Vets'", u.email)).length === 1, c.paused_why);
  ok('most of the day goes to what works', s[A] === 9 && s[B] === 3 && s[C] === -1, s);
  ok('with the reason in plain words', m.log.some(d => d.kind === 'share' && d.campaignId === A && /^More emails: 9 a day now, \d before\. 10 people were interested, of 200 written to\.$/.test(d.text)) && m.log.some(d => d.kind === 'pause' && d.campaignId === C), m.log);
  ok('the better way to open an email is used more', m.styles.share === 80 && m.log.some(d => d.kind === 'style' && /a question about their problem.*10 of 300 against 1 of 299/.test(d.text)), [m.styles, m.log.find(d => d.kind === 'style')]);
  await look(u);
  ok('an hour later the same is not told again', (await manage(u, 'get')).manage.log.length === m.log.length);
  for (let i = 0; i < 9 && await today(A) + await today(B) < 12; i++) await turn();
  await turn();
  ok('what goes out is what was shared out', await today(A) === 9 && await today(B) === 3, [await today(A), await today(B)]);
  ok("it approved nobody, and no limit was raised", (await sql("SELECT COUNT(*) AS n FROM crm_project_prospects WHERE project_id = ? AND stage = 'approved'", u.P))[0].n === approved && JSON.parse((await one(A)).sending).perDay === 10);

  /* A higher limit is the customer's press. */
  await manage(u, 'set', { dayCap: 40 });
  const idea = (await manage(u, 'get')).manage.suggestions;
  ok('the best one at its own limit: a higher one is suggested, not taken', idea.length === 1 && idea[0].kind === 'raise' && idea[0].campaignId === A && idea[0].to === 15 && JSON.parse((await one(A)).sending).perDay === 10, idea);
  await sending(u, 'set', { id: A, sending: { perDay: idea[0].to } }); await minute();
  ok('with their yes it may send more', (await share())[A] === 14, await share());
  await camp(u, 'stop', { id: A }); await minute(); s = await share();
  ok('a stopped one gives its share to the others', s[A] === -1 && s[B] === 10, s);
  await camp(u, 'start', { id: A });
  const F = await started(u, 'Clinics', 'mf', 12, { most: 2 }); await look(u);
  ok('one with a limit on people holds no more of the day than those', (await share())[F] === 2, await share());
  await sending(u, 'pause', { id: F });

  await sending(u, 'start', { id: C, sending: {} }); await look(u);
  ok('started again by them, it is not paused again for the same people', (await one(C)).send_on === 1);
  ok('and it starts nothing by itself', (await sending(u, 'pause', { id: C })) && (await look(u), (await one(C)).send_on === 0 && (await one(C)).paused_why === ''));

  /* More emails are written in the better style. */
  const E = await started(u, 'Hospitals', 'me', 10), styles = (await mails(E)).map(x => x.style);
  ok('four of five new ones open the better way', styles.length === 10 && styles.filter(x => x === 'b').length === 8, styles);
  r = await manage(u, 'set', { auto: false }); s = await share();
  ok('off: every campaign goes by its own limit again, and the limit for the day stays, and it says so', !r.manage.auto && r.manage.dayCap === 40 && / 40 a day at most/.test(r.manage.log[0].text) && Object.values(s).every(x => x === -1), [r.manage.auto, s]);
  await sql("UPDATE crm_client_manage SET due_at = ''"); await minute();
  ok('and it is left alone', Object.values(await share()).every(x => x === -1));
};

const money = async () => {
  const u = await business('money@manage.test', 'Bright Sterilisers');
  await sql("INSERT INTO crm_plans (owner_email, plan_id, resell_limit, source, updated_at) VALUES (?, 'payg', 0, 'payg', ?) ON CONFLICT(owner_email) DO UPDATE SET plan_id = 'payg', source = 'payg'", u.email, ago(1));
  await sql("DELETE FROM crm_credit_wallets WHERE subscriber = ?", u.email);
  await sql('INSERT INTO crm_credit_wallets (subscriber, balance, daily_budget, paid_at, created_at, updated_at) VALUES (?, 0, 50000, ?, ?, ?)', u.email, ago(9), ago(9), ago(9));
  await sql("INSERT INTO crm_credit_ledger (kind, ref, subscriber, workspace, delta, what, day, created_at) VALUES ('gift', 'g1', ?, ?, 1000, 'gift', '2026-12-01', ?)", u.email, u.A, ago(9));
  const A = await started(u, 'Dentists in Leeds', 'pa', 3);
  await sql("UPDATE crm_client_mails SET to_email = 'busy@pa0.example.com' WHERE to_email = 'hello@pa0.example.com'"); await sql("UPDATE crm_project_prospects SET email = 'busy@pa0.example.com' WHERE email = 'hello@pa0.example.com'");
  for (let i = 0; i < 5 && await today(A) < 2; i++) await turn();
  const spent = (await manage(u, 'get')).manage.spent, book = (await sql("SELECT -SUM(delta) AS n FROM crm_credit_ledger WHERE subscriber = ? AND what = 'email' AND kind IN ('spend', 'back')", u.email))[0].n;
  ok('on pay as you go each campaign says what its emails cost, as the credit book has it', await today(A) === 2 && spent?.[A] === 8 && book === 8, [spent, book, await today(A)]);
};

const ONLY = process.env.ONLY ?? '';
await network(); await grownUp();
if (ONLY !== 'ui') { console.log('\nWithout a browser'); await limits(); await sql('DELETE FROM crm_send_days'); await sql("UPDATE crm_send_domains SET rest_until = ''"); await moves(); await sql('DELETE FROM crm_send_days'); await money(); }
if (ONLY !== 'api') {
  const { ui } = await import('./lib/clientManageUi.mjs');
  const br = await browser();
  for (const w of [390, 1280]) { console.log(`\nAt ${w}`); await ui(w, { ...world, manage, started, history, look, one }); }
  await br.close();
}
end();
