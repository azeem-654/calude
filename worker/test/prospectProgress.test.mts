/**
 * The rules behind each prospect's progress on the Overview
 * (worker/src/lib/prospectProgress.ts): what a prospect is labelled, the order
 * they are listed in, and whether two written numbers are one phone.
 *
 *   npm run test:progress
 */
import { DatabaseSync } from 'node:sqlite';
import { dropSends } from '../src/lib/deliveryLog.ts';
import { inOrder, samePhone, stateOf, type Facts, type State } from '../src/lib/prospectProgress.ts';

let pass = 0, fail = 0;
const is = (n: string, got: unknown, want: unknown) => { const c = JSON.stringify(got) === JSON.stringify(want); if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — got ${JSON.stringify(got)}`}`); };
const NOW = Date.parse('2026-12-24T12:00:00Z');
const f = (o: Partial<Facts> = {}): Facts => ({ live: false, appointmentAt: '', paid: false, accepted: false, quoted: false, waitingReply: false, replies: 0, calls: 0, emails: 0, email: 'a@b.test', ...o });

is('nothing done yet is "found"', stateOf(f(), NOW), 'found');
is('without an address it says so', stateOf(f({ email: '' }), NOW), 'no_email');
is('an email without an answer', stateOf(f({ emails: 2 }), NOW), 'written');
is('a call outranks an email', stateOf(f({ emails: 2, calls: 1 }), NOW), 'called');
is('a reply outranks a call', stateOf(f({ emails: 2, calls: 1, replies: 1 }), NOW), 'replied');
is('a reply waiting for a yes outranks the money', stateOf(f({ paid: true, waitingReply: true }), NOW), 'needs');
is('an appointment ahead outranks that', stateOf(f({ waitingReply: true, appointmentAt: '2026-12-24T16:00:00Z' }), NOW), 'booked');
is('a call going on outranks everything', stateOf(f({ live: true, appointmentAt: '2026-12-24T16:00:00Z' }), NOW), 'live');
is('an appointment that has passed is not "booked"', stateOf(f({ replies: 1, appointmentAt: '2026-12-23T16:00:00Z' }), NOW), 'replied');
is('one that began 20 minutes ago still is', stateOf(f({ appointmentAt: '2026-12-24T11:40:00Z' }), NOW), 'booked');
is('paid outranks accepted outranks sent', [stateOf(f({ paid: true, accepted: true, quoted: true }), NOW), stateOf(f({ accepted: true, quoted: true }), NOW), stateOf(f({ quoted: true }), NOW)], ['paid', 'accepted', 'quoted']);

const row = (id: string, state: State, lastAt: string, appointmentAt = '') => ({ id, state, lastAt, appointmentAt, booked: !!appointmentAt });
is('appointments first and soonest on top, then what is going on, newest first', inOrder([
  row('quiet', 'written', '2026-12-24'), row('late', 'booked', '2026-12-20', '2026-12-26T09:00:00Z'), row('old', 'replied', '2026-12-01'),
  row('soon', 'booked', '2026-12-01', '2026-12-24T16:00:00Z'), row('new', 'replied', '2026-12-23'), row('needs', 'needs', '2026-11-01'), row('none', 'no_email', '2026-12-24'),
]).map(r => r.id), ['soon', 'late', 'needs', 'new', 'old', 'quiet', 'none']);

is('a directory number and an international one', samePhone('(214) 555-0100', '+12145550100'), true);
is('the same digits in two countries are two phones', samePhone('+442145550100', '+12145550100'), false);
is('an empty or short number matches nobody', [samePhone('', ''), samePhone('5550100', '5550100')], [false, false]);

/* ── Emails sent must not fall when the 30-day log is trimmed ── */
{
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE crm_delivery_log (id TEXT, account_id TEXT, channel TEXT, recipient TEXT, source_id TEXT, status TEXT, created_at TEXT);
    CREATE TABLE crm_project_prospects (account_id TEXT, email TEXT);
    CREATE TABLE crm_email_totals (account_id TEXT, recipient TEXT, source_id TEXT DEFAULT '', sent INTEGER, first_at TEXT, last_at TEXT, PRIMARY KEY (account_id, recipient, source_id));
    INSERT INTO crm_project_prospects VALUES ('a', 'p@x.test');`);
  const put = (id: string, acct: string, to: string, status: string, at: string) => db.prepare("INSERT INTO crm_delivery_log VALUES (?, ?, 'email', ?, 'wf', ?, ?)").run(id, acct, to, status, at);
  put('1', 'a', 'P@x.test', 'sent', '2026-01-01'); put('2', 'a', 'p@x.test', 'sent', '2026-01-05'); put('3', 'a', 'p@x.test', 'failed', '2026-01-06');
  put('4', 'a', 'other@x.test', 'sent', '2026-01-01'); put('5', 'b', 'p@x.test', 'sent', '2026-01-01'); put('6', 'a', 'p@x.test', 'sent', '2026-03-01');
  const env = { DB: {
    prepare: (sql: string) => ({ bind: (...a: string[]) => ({ run: () => ({ meta: { changes: Number(db.prepare(sql).run(...a).changes) } }) }) }),
    batch: async (qs: { run: () => unknown }[]) => qs.map(q => q.run()),
  } } as never;
  const totals = () => db.prepare('SELECT account_id, recipient, sent, first_at, last_at FROM crm_email_totals').all().map(r => Object.values(r));
  is('it reports what it deleted', await dropSends(env, 'created_at < ?', '2026-02-01'), 5);
  is('only what reached this workspace\'s own prospect is counted', totals(), [['a', 'p@x.test', 2, '2026-01-01', '2026-01-05']]);
  is('run again, nothing is counted twice', [await dropSends(env, 'created_at < ?', '2026-02-01'), totals()[0][2]], [0, 2]);
  await dropSends(env, 'created_at < ?', '2026-04-01');
  is('a later trim adds to the same count', totals(), [['a', 'p@x.test', 3, '2026-01-01', '2026-03-01']]);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
