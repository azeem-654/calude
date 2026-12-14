/**
 * The testing site's lock (worker/src/lib/stagingGate.ts).
 *
 * Run with `npm run test:gate`. Self-contained: it calls the gate with a fake
 * environment, because what matters is the decision, and a wrong one is
 * invisible in a typecheck — an open testing site looks exactly like a working one.
 */
import { createHash } from 'node:crypto';
import { markGated, nextOf, stagingGate } from '../worker/src/lib/stagingGate.ts';

const out: string[] = [];
const ok = (n: string, p: boolean, d = '') => out.push(`${p ? 'PASS' : 'FAIL'}  ${n}${p ? '' : ` — ${d}`}`);
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const hashFor = (pair: string) => sha(sha(`gate:${pair}`));

const PAIR = 'tester:correct-horse-battery';
const env = { STAGING_GATE_HASH: hashFor(PAIR) } as never;
const live = {} as never;
const req = (path: string, headers: Record<string, string> = {}) => new Request(`https://testing.protectedcentral.com${path}`, { headers });
const run = (e: never, path: string, headers: Record<string, string> = {}) => stagingGate(req(path, headers), e, new URL(`https://testing.protectedcentral.com${path}`));
const basic = (pair: string) => ({ Authorization: `Basic ${Buffer.from(pair).toString('base64')}` });

ok('live has no lock', (await run(live, '/')) === null);

const anon = await run(env, '/');
ok('a stranger is refused (401)', !!anon && 'stop' in anon && anon.stop.status === 401);
ok('the refusal is not for indexing', !!anon && 'stop' in anon && /noindex/.test(anon.stop.headers.get('X-Robots-Tag') ?? ''));
const asset = await run(env, '/assets/index-abc.js');
ok('static files are locked too', !!asset && 'stop' in asset);
const api = await run(env, '/api/auth.php');
ok('the API is locked too', !!api && 'stop' in api);

const robots = await run(env, '/robots.txt');
ok('robots.txt is open and disallows everything', !!robots && 'stop' in robots && robots.stop.status === 200 && /Disallow: \/\n/.test(await robots.stop.text()));

const wrong = await run(env, '/', basic('tester:wrong'));
ok('a wrong password is refused', !!wrong && 'stop' in wrong);
const wrongUser = await run(env, '/', basic('someone:correct-horse-battery'));
ok('a wrong username is refused', !!wrongUser && 'stop' in wrongUser);

const right = await run(env, '/', basic(PAIR));
ok('the right username and password pass', !!right && 'setCookie' in right && !!right.setCookie);
const cookie = right && 'setCookie' in right ? right.setCookie!.split(';')[0] : '';
ok('the cookie is HttpOnly and Secure', !!right && 'setCookie' in right && /HttpOnly/.test(right.setCookie!) && /Secure/.test(right.setCookie!));
const again = await run(env, '/api/auth.php', { Cookie: `x=1; ${cookie}` });
ok('the cookie lets the next request through without asking again', !!again && 'setCookie' in again && again.setCookie === null);
const forged = await run(env, '/', { Cookie: `pc_gate=${hashFor(PAIR)}` });
ok('the committed hash cannot be replayed as the cookie', !!forged && 'stop' in forged);

const hook = await run(env, '/api/billing-webhook.php');
ok('signed webhooks are let through', !!hook && 'setCookie' in hook);
const vf = await run(env, '/api/video-file.php?t=x');
ok('signed video links are let through (the engine has no password)', !!vf && 'setCookie' in vf);
const pf = await run(env, '/api/problem-fix.php');
ok('the fixing session reaches its report (key-checked by the route)', !!pf && 'setCookie' in pf);
const prep = await run(env, '/api/support-report.php');
ok('sending a report stays locked', !!prep && 'stop' in prep);
const vapi = await run(env, '/api/video.php');
ok('the rest of the video API stays locked', !!vapi && 'stop' in vapi);
const sms = await run(env, '/api/sms-inbound.php');
ok('Twilio inbound is let through', !!sms && 'setCookie' in sms);

const secret = { STAGING_GATE_HASH: hashFor(PAIR), STAGING_GATE: 'owner:new-password-here' } as never;
const oldPw = await run(secret, '/', basic(PAIR));
ok('the owner’s secret replaces the committed password', !!oldPw && 'stop' in oldPw);
const newPw = await run(secret, '/', basic('owner:new-password-here'));
ok('…and the new password works', !!newPw && 'setCookie' in newPw);
const oldCookie = await run(secret, '/', { Cookie: cookie });
ok('…and changing it signs old browsers out of the lock', !!oldCookie && 'stop' in oldCookie);

const broken = await run({ STAGING_GATE_HASH: 'not-a-hash' } as never, '/', basic(PAIR));
ok('a broken setting stays shut rather than open', !!broken && 'stop' in broken);

/* The lock's own sign-in page (2026-12-14): it replaces the browser's pop-up. */
const nav = { 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' };
const page = await run(env, '/settings?tab=sms', nav);
const pageHtml = page && 'stop' in page ? await page.stop.text() : '';
ok('a person opening a page gets the sign-in page, still a 401', !!page && 'stop' in page && page.stop.status === 401 && /<form method="post" action="\/__gate">/.test(pageHtml));
ok('…which remembers where they were going', /name="next" value="\/settings\?tab=sms"/.test(pageHtml));
ok('…with no script and no outside files', !/<script/i.test(pageHtml) && /default-src 'none'/.test(page && 'stop' in page ? page.stop.headers.get('Content-Security-Policy') ?? '' : ''));
ok('nothing asks for the browser\'s pop-up any more', [anon, asset, api, page].every(r => !!r && 'stop' in r && !r.stop.headers.get('WWW-Authenticate')));
ok('a file or an API call gets a plain refusal, not the page', !!api && 'stop' in api && !/<form/.test(await api.stop.text()));

const post = (fields: Record<string, string>, headers: Record<string, string> = { 'Sec-Fetch-Site': 'same-origin', Origin: 'https://testing.protectedcentral.com' }, e: never = env) => {
  const u = 'https://testing.protectedcentral.com/__gate';
  return stagingGate(new Request(u, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(fields).toString() }), e, new URL(u));
};
const [user, pw] = [PAIR.slice(0, PAIR.indexOf(':')), PAIR.slice(PAIR.indexOf(':') + 1)];
const bad = await post({ user, password: 'wrong', next: '/contacts' });
const badHtml = bad && 'stop' in bad ? await bad.stop.text() : '';
ok('the form: a wrong password shows the page again and says so, no cookie', !!bad && 'stop' in bad && bad.stop.status === 401 && /not right/.test(badHtml) && !bad.stop.headers.get('Set-Cookie'));
const good = await post({ user, password: pw, next: '/contacts?x=1' });
const goodCookie = good && 'stop' in good ? good.stop.headers.get('Set-Cookie') ?? '' : '';
ok('the form: the right username and password go on to where they were going', !!good && 'stop' in good && good.stop.status === 303 && good.stop.headers.get('Location') === '/contacts?x=1');
ok('…with the same 30-day pc_gate cookie as before', goodCookie.split(';')[0] === cookie && /Max-Age=2592000/.test(goodCookie) && /HttpOnly/.test(goodCookie) && /Secure/.test(goodCookie));
const away = await post({ user, password: pw, next: '//evil.example/x' });
ok('…and never to another site', !!away && 'stop' in away && away.stop.headers.get('Location') === '/');
const foreign = await post({ user, password: pw }, { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' });
ok('a form on another site cannot sign in through a visitor\'s browser', !!foreign && 'stop' in foreign && foreign.stop.status === 401 && !foreign.stop.headers.get('Set-Cookie'));
const viaSecret = await post({ user: 'owner', password: 'new-password-here' }, undefined, secret);
ok('the owner\'s secret works through the form too', !!viaSecret && 'stop' in viaSecret && viaSecret.stop.status === 303);
ok('next: only a path on this site', nextOf('/a?b=1') === '/a?b=1' && nextOf('https://evil.example') === '/' && nextOf('//evil.example') === '/' && nextOf('/\\evil.example') === '/' && nextOf('/__gate') === '/');

const marked = markGated(new Response('hi', { headers: { 'Content-Type': 'text/plain' } }), 'pc_gate=x; Path=/');
ok('every answer behind the lock says noindex', /noindex/.test(marked.headers.get('X-Robots-Tag') ?? '') && marked.headers.get('Set-Cookie') === 'pc_gate=x; Path=/');

console.log(out.join('\n'));
const failed = out.filter(l => l.startsWith('FAIL')).length;
console.log(`\n${out.length - failed}/${out.length} passed`);
process.exit(failed ? 1 : 0);
