/** The rules of automatic management (worker/src/lib/clientManagePlan.ts). `npm run test:manageplan` */
import { NO_RESULT, NOTHING_AFTER, deadWhy, moved, nothingWhy, resultWords, shares, styleB, styleOf, suggest, type Candidate, type Result } from '../src/lib/clientManagePlan';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d: unknown = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${JSON.stringify(d)}`}`); };
const res = (ripe: number, hot = 0, asked = 0, more: Partial<Result> = {}): Result => ({ ...NO_RESULT, people: ripe, ripe, hot, asked, good: hot + asked, ...more });
const run = (id: string, result: Result, cap = 50, need = 100) => ({ id, cap, need, result });
const of = (m: ReturnType<typeof shares>) => Object.fromEntries([...m].map(([k, v]) => [k, v.share]));
const sum = (m: ReturnType<typeof shares>) => [...m.values()].reduce((n, v) => n + Math.max(0, v.share), 0);

/* ── Dividing a day ── */
let m = shares(30, [run('a', res(10, 2)), run('b', res(10)), run('c', res(10))]);
ok('thirty people prove nothing: everybody gets the same', JSON.stringify(of(m)) === '{"a":10,"b":10,"c":10}', of(m));
m = shares(30, [run('a', res(50, 1)), run('b', res(50))]);
ok('one interested person moves a little, not everything', m.get('a')!.share > 15 && m.get('a')!.share <= 20, of(m));
m = shares(40, [run('a', res(200, 8)), run('b', res(200))]);
ok('eight against none moves most of it', m.get('a')!.share >= 28, of(m));
ok('and the other keeps some, to prove itself', m.get('b')!.share >= 4, of(m));
ok('the day is used up, and not one email more', sum(m) === 40, of(m));
ok('the better one goes first when mailboxes are short', m.get('a')!.weight > 1 && m.get('b')!.weight < 1, [...m]);
m = shares(40, [run('a', res(200, 8), 20), run('b', res(200))]);
ok("never more than the customer's own limit for it", m.get('a')!.share === 20 && m.get('b')!.share === 20, of(m));
m = shares(40, [run('a', res(200, 8), 50, 5), run('b', res(200))]);
ok('what one cannot use goes to the others', m.get('a')!.share === 5 && m.get('b')!.share === 35, of(m));
m = shares(40, [run('a', res(200, 8), 50, 0), run('b', res(200))]);
ok('one with nothing to send has no share', m.get('a')!.share === -1 && m.get('b')!.share === 40, of(m));
m = shares(2, ['a', 'b', 'c', 'd'].map(id => run(id, res(0))));
ok('a small day still gives each its turn', [...m.values()].every(v => v.share === 1), of(m));
ok('no campaigns, no day: nothing breaks', shares(10, []).size === 0 && shares(0, [run('a', res(0))]).get('a')!.share === -1);
m = shares(40, [run('a', res(200, 8)), run('b', res(200, 0, 8))]);
ok('a question counts for half an interested person', m.get('a')!.share > m.get('b')!.share && m.get('b')!.share >= 12, of(m));
{
  /* Whatever the numbers, nothing goes over a limit. */
  let bad = '';
  for (let i = 0; i < 400 && !bad; i++) {
    const r = (k: number) => Math.floor(Math.abs(Math.sin(i * 7.13 + k * 3.71)) * 1_000);
    const rows = Array.from({ length: 1 + (i % 7) }, (_, k) => run(`c${k}`, res(r(k) % 400, r(k + 20) % 9, r(k + 40) % 9), 1 + (r(k + 60) % 200), r(k + 80) % 90)), total = 1 + (r(99) % 300);
    const got = shares(total, rows), on = rows.filter(x => x.need > 0).length;
    if (sum(got) > Math.max(total, on) || rows.some(x => got.get(x.id)!.share > x.cap || (x.need > 0 && (got.get(x.id)!.share < 1 || got.get(x.id)!.share > x.need)))) bad = JSON.stringify([total, rows, of(got)]);
  }
  ok('four hundred made-up days: no limit is ever passed', !bad, bad);
}

/* ── Pausing ── */
ok('four dead addresses are bad luck', !deadWhy({ people: 10, bounced: 4 }));
ok('five of twenty are a bad list', /^5 of 20 emails came back/.test(deadWhy({ people: 20, bounced: 5 })), deadWhy({ people: 20, bounced: 5 }));
ok('five of a hundred are not', !deadWhy({ people: 100, bounced: 5 }));
ok('nobody at all after two hundred', /200 people.*nobody/.test(nothingWhy(res(NOTHING_AFTER))));
ok('a hundred and ninety-nine is too early', !nothingWhy(res(NOTHING_AFTER - 1)));
ok('one useful answer, however new, keeps it going', !nothingWhy(res(500, 0, 0, { good: 1 })));

/* ── Two ways to open ── */
ok('too few to compare', styleB({ people: 59, good: 0 }, { people: 300, good: 30 }) === 50);
ok('a clear difference', styleB({ people: 120, good: 3 }, { people: 120, good: 13 }) === 80 && styleB({ people: 120, good: 13 }, { people: 120, good: 3 }) === 20);
ok('a difference that may be luck', styleB({ people: 120, good: 4 }, { people: 120, good: 6 }) === 50);
ok('nobody answered either', styleB({ people: 120, good: 0 }, { people: 120, good: 0 }) === 50);
const count = (b: number) => Array.from({ length: 100 }, (_, i) => styleOf(i, b)).filter(x => x === 'b').length;
ok('they are spread as the share says', count(50) === 50 && count(80) === 80 && count(20) === 20, [count(50), count(80), count(20)]);
ok('even means one after the other', [0, 1, 2, 3].map(i => styleOf(i, 50)).join('') === 'abab');

/* ── What needs a yes ── */
const c = (id: string, result: Result, more: Partial<Candidate> = {}): Candidate => ({ id, name: id, on: true, find: true, canFind: true, cap: 20, need: 90, left: 90, waiting: 0, result, ...more });
let s = suggest(60, [c('a', res(200, 8)), c('b', res(200))]);
ok('the best one at its limit: a higher one is suggested', s.length === 1 && s[0].kind === 'raise' && s[0].campaignId === 'a' && s[0].to === 30, s);
ok('not above the limit for the day', !suggest(20, [c('a', res(200, 8)), c('b', res(200))]).length);
ok('not on the word of one person', !suggest(60, [c('a', res(200, 1)), c('b', res(200))]).length);
s = suggest(60, [c('a', res(10), { left: 4 })]);
ok('people run out: more are suggested', s[0]?.kind === 'more' && /^4 people are left/.test(s[0].text), s);
ok('not while some wait for a yes, nor from an own list', !suggest(60, [c('a', res(10), { left: 4, waiting: 3 }), c('b', res(10), { left: 0, find: false })]).length);
ok('not for a campaign that brings nobody', !suggest(60, [c('a', res(120), { left: 0 })]).length);
ok('not for one that is paused', !suggest(60, [c('a', res(10), { left: 0, on: false })]).length);
ok('told when it is a fifth and two at least', moved(10, 12) && !moved(10, 11) && !moved(40, 45) && moved(40, 48) && !moved(2, 1));
ok('the words say what was counted', resultWords(res(120, 1, 2)) === '1 person was interested and 2 wrote back with something else useful, of 120 written to', resultWords(res(120, 1, 2)));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
