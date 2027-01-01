/** Sending for the client finder, the pure half (lib/sendNetworkPlan.ts, lib/dkim.ts). `npm run test:sendplan` */
import { createHash, createPublicKey, createVerify } from 'node:crypto';
import { dkimPair, dkimRecord, dkimSign, relaxedBody, relaxedHeader } from '../src/lib/dkim';
import { buildMime } from '../src/lib/mime';
import { parseDsn } from '../src/lib/bounces';
import {
  FIRST, FULL, NO_MAILS, NO_SENDING, WARM_DAYS, ahead, asksToStop, authOf, boxState, cleanSending, dress, forNow, gapMinutes, isAutomatic, mergeSpf, nextOpen, notReady, opensAt, ourServerFailed, ownWords,
  refusedAsUnwanted, shouldRest, spfPart, unwritten, warmDue, warmFromAfterRest, warmLetter, zoneOf, type BoxFacts,
} from '../src/lib/sendNetworkPlan';

let good = 0, bad = 0;
const ok = (n: string, c: unknown, d?: unknown) => { if (c) good++; else { bad++; console.log(`FAIL ${n}`, d === undefined ? '' : JSON.stringify(d)); } };
const DAY = 86_400_000, NOW = Date.parse('2027-01-20T12:00:00Z');
const from = (days: number) => new Date(NOW - days * DAY).toISOString();
const box = (o: Partial<BoxFacts>): BoxFacts => ({ off: false, domainReady: true, restUntil: '', warmFrom: '', arrived: 9, failed: 0, ...o });
const at = (o: Partial<BoxFacts>) => boxState(box(o), NOW);

/* ── A mailbox ── */
ok('a new one writes to nobody', at({}).state === 'warming' && at({}).cap === 0 && at({}).warm === 2);
ok('nobody for two weeks', Array.from({ length: WARM_DAYS }, (_, d) => at({ warmFrom: from(d) })).every(s => s.cap === 0 && s.state === 'warming'));
ok('then a few, a few more every day, and never past the limit', (() => { const c = Array.from({ length: 60 }, (_, d) => at({ warmFrom: from(WARM_DAYS + d) }).cap); return c[0] === FIRST && c.every((x, i) => !i || x >= c[i - 1]) && Math.max(...c) === FULL && c[21] === FULL; })());
ok('two weeks without proof are not enough', at({ warmFrom: from(30), arrived: 2 }).cap === 0 && /arrived/.test(at({ warmFrom: from(30), arrived: 2 }).why));
ok('nor when its emails fail the check', at({ warmFrom: from(30), failed: 1 }).cap === 0);
ok('off, not ready and resting send nothing at all', [at({ off: true, warmFrom: from(60) }), at({ domainReady: false, warmFrom: from(60) }), at({ restUntil: new Date(NOW + DAY).toISOString(), warmFrom: from(60) })].every(s => s.cap === 0 && s.warm === 0));
ok('after a rest it starts again from a few, not from two weeks', (() => { const end = from(0); return boxState(box({ warmFrom: warmFromAfterRest(end), restUntil: end }), NOW + 1000).cap === FIRST; })());
ok('when it opens is said', opensAt(box({ warmFrom: from(4) }), NOW) === new Date(NOW + 10 * DAY).toISOString() && opensAt(box({ warmFrom: from(30) }), NOW) === '' && opensAt(box({ off: true }), NOW) === '');
ok('a rest is for a pattern, not for one typo', !shouldRest(10, 2) && !shouldRest(100, 4) && shouldRest(40, 3) && !shouldRest(60, 3));
ok('a day is spread out', [0, 0.5, 1].map(d => gapMinutes(25, d)).every(m => m >= 11 && m <= 25) && gapMinutes(5, 0) > 50);
ok('warm-up is spread over the day, and stops at its number', (() => { let n = 0; const when: number[] = []; for (let m = 0; m < 1440; m++) if (warmDue('sb-1', 6, n, Date.parse('2027-01-20T00:00:00Z') + m * 60_000)) { n++; when.push(m); } return n === 6 && when.every((t, i) => t >= 420 && t < 1260 && (!i || t - when[i - 1] > 60)); })());
ok('a warm-up email says what it is', (() => { const l = warmLetter('x1'), m = warmLetter('x2'); return /check|arrives|address|sends|works/i.test(l.text) && l.text !== m.text && warmLetter('x1').text === l.text; })());

/* ── When ── */
ok('their own time, by state where a country has several', zoneOf('US', 'Austin, Texas, United States', 'Asia/Karachi') === 'America/Chicago' && zoneOf('US', 'phoenix, arizona, united states', '') === 'America/Phoenix' && zoneOf('PK', 'Lahore', '') === 'Asia/Karachi');
ok('not known: the sender’s own', zoneOf('', '', 'Asia/Karachi') === 'Asia/Karachi' && zoneOf('', '', 'nonsense') === 'UTC');
const open = (iso: string, z: string) => new Date(nextOpen(Date.parse(iso), z, 9, 17)).toISOString();
ok('in working hours: now', open('2027-01-20T15:30:20Z', 'America/New_York') === '2027-01-20T15:30:20.000Z');
ok('at night: nine in the morning there', open('2027-01-20T04:10:00Z', 'America/New_York') === '2027-01-20T14:00:00.000Z');
ok('on Friday evening: Monday', open('2027-01-22T23:00:00Z', 'Europe/London') === '2027-01-25T09:00:00.000Z');
ok('where the weekend is Friday and Saturday: Sunday', open('2027-01-22T08:00:00Z', 'Asia/Riyadh') === '2027-01-24T06:00:00.000Z');
ok('half-hour zones too, and not on the first of January', open('2027-01-01T05:00:00Z', 'Asia/Kolkata') === '2027-01-04T03:30:00.000Z');

/* ── Settings ── */
const S = cleanSending({ from: ' Azeem\nKhan ', address: '12 Mall Road, Lahore', perDay: 9999, most: -4, follow: [0, 5, 99, 3], hours: [22, 3], lang: 'xx', read: 0, zone: 'Mars/One', evil: 1 });
ok('settings from outside are clipped to their shape', S.from === 'Azeem Khan' && S.perDay === 200 && S.most === 0 && S.follow.join() === '1,5,30' && S.hours[1] > S.hours[0] && S.lang === 'en' && S.read && S.zone === '' && !('evil' in S), S);
ok('no follow-ups is a choice', cleanSending({ follow: [] }).follow.length === 0 && cleanSending({}).follow.length === 2);
ok('nothing starts without an offer, a name and an address', notReady(NO_SENDING, '')?.field === 'campaign.offer' && notReady(NO_SENDING, 'x')?.field === 'sending.from' && notReady({ ...NO_SENDING, from: 'Azeem' }, 'x')?.field === 'sending.address' && notReady({ ...NO_SENDING, from: 'Azeem', address: 'Lahore' }, 'x')?.field === 'sending.address' && notReady(S, 'x') === null);
ok('who still waits for a first email: not the written, not those left out, and never past the limit', unwritten({ most: 0 }, NO_MAILS, 3) === 3 && unwritten({ most: 0 }, { ...NO_MAILS, people: 2, out: 1 }, 3) === 0 && unwritten({ most: 5 }, { ...NO_MAILS, people: 4, out: 1 }, 100) === 1 && unwritten({ most: 2 }, { ...NO_MAILS, people: 4 }, 100) === 0);
ok('written ahead: ten at least, a day at most, never more than were approved or allowed', ahead({ ...S, perDay: 3 }, NO_MAILS, 100) === 10 && ahead({ ...S, perDay: 200 }, NO_MAILS, 500) === 50 && ahead({ ...S, perDay: 20 }, { ...NO_MAILS, read: 5, people: 5 }, 8) === 3 && ahead({ ...S, most: 6 }, { ...NO_MAILS, people: 6 }, 100) === 0 && ahead({ ...S, perDay: 20 }, { ...NO_MAILS, read: 25, people: 25 }, 90) === 0);

/* ── The letter ── */
const L = dress('Hi <b>Ann</b>,\nA line.', { business: 'Bright & Co', address: '1 High St, Leeds', stop: 'https://x.test/u?a=1&b=2' });
ok('who it is from, where they are and how to stop are under every email', [L.html, L.text].every(t => /1 High St, Leeds/.test(t) && /stop/.test(t)) && L.html.includes('a=1&amp;b=2') && L.html.includes('&lt;b&gt;') && !/<img|http-equiv/i.test(L.html));
const V = dress('x', { business: 'B', address: 'A', stop: '', via: 'Some <b>Supplier' });
ok('where their details came from is said, when a supplier gave them', V.text.includes('Your work contact details came from Some <b>Supplier.') && V.html.includes('Some &lt;b&gt;Supplier') && !L.text.includes('came from'), V);
ok('without a link the word stop still works', /Reply "stop"\./.test(dress('x', { business: 'B', address: 'A', stop: '' }).text));

/* ── What comes back ── */
const reply = 'Yes, call me on Monday.\nAnn\n\nOn Wed, 20 Jan 2027 at 10:12, Azeem <azeem@x.com> wrote:\n> Hi Ann,\n> Don\'t want to hear from us? Reply "stop"';
ok('only their own words count', ownWords(reply) === 'Yes, call me on Monday.\nAnn' && !asksToStop(ownWords(reply)));
ok('quoted without marks too', ownWords('Sounds good\n\n-----Original Message-----\nFrom: x') === 'Sounds good' && ownWords('Ok\nFrom: Azeem <a@b.co>\nstop') === 'Ok');
ok('the ways people say leave me alone', ['Stop', 'STOP.', 'no thanks', 'Please remove me from your list', 'unsubscribe', 'Do not contact us again', "don't email me", 'No, thank you', 'Please stop emailing us'].every(asksToStop), ['Stop', 'STOP.', 'no thanks', 'Please remove me from your list', 'unsubscribe', 'Do not contact us again', "don't email me", 'No, thank you', 'Please stop emailing us'].filter(x => !asksToStop(x)));
ok('and what is not that', ['No problem, send me a price', 'We can stop by your office', 'Not now, try in March', 'Who is this?', 'Our bus stop is outside'].every(x => !asksToStop(x)), ['No problem, send me a price', 'We can stop by your office', 'Not now, try in March', 'Who is this?', 'Our bus stop is outside'].filter(asksToStop));
ok('a machine is a machine', isAutomatic({ auto: 'auto-replied', precedence: '', subject: 'x' }) && isAutomatic({ auto: '', precedence: '', subject: 'Out of Office: Ann' }) && !isAutomatic({ auto: 'no', precedence: '', subject: 'Re: gloves' }));
ok('a bounce names who', (() => { const d = parseDsn({ from: 'mailer-daemon@mx.test', subject: 'Undelivered Mail Returned to Sender', body: 'Final-Recipient: rfc822; ann@gone.test\nAction: failed\nStatus: 5.1.1' }); return d.isDsn && d.hard.join() === 'ann@gone.test'; })());

/* ── What servers say ── */
ok('the sender check is read only from our own server’s line', authOf(['mx.cloudflare.net; dkim=pass header.d=x.com; dmarc=pass; spf=pass']) === 'pass' && authOf(['evil.test; dkim=pass']) === '' && authOf(['mx.cloudflare.net; dkim=fail; dmarc=fail']) === 'fail' && authOf(['mx.cloudflare.net; dkim=pass; dmarc=fail']) === 'fail');
const rc = 'The server rejected the recipient "a@b.co" (RCPT TO): 550 5.1.1 No such user', busy = 'The server rejected the recipient "a@b.co" (RCPT TO): 450 4.2.2 Mailbox full', spam = 'The server rejected the message body: 554 5.7.1 Blocked as spam';
ok('whose fault it is', !ourServerFailed(rc) && !forNow(rc) && !refusedAsUnwanted(rc) && forNow(busy) && refusedAsUnwanted(spam) && ['Cannot reach x:587 (timed out)', 'Auth failed: 535', 'The server rejected the from address "a@b.c" (MAIL FROM): 553'].every(ourServerFailed));
ok('SPF: one record, everybody in it', mergeSpf([], ['include:a.net', 'include:b.com']) === 'v=spf1 include:a.net include:b.com ~all' && mergeSpf(['"v=spf1 include:a.net -all"', 'google-site=1'], ['include:a.net', 'ip4:1.2.3.4']) === 'v=spf1 include:a.net ip4:1.2.3.4 -all' && mergeSpf(['v=spf1 -all', 'v=spf1 ~all'], []) === null);
ok('SPF as people paste it', spfPart('v=spf1 include:spf.Example.com ~all') === 'include:spf.example.com' && spfPart('spf.example.com') === 'include:spf.example.com' && spfPart('1.2.3.4') === 'ip4:1.2.3.4' && spfPart('hello') === '' && spfPart('include:a.com include:b.com') === '');

/* ── The signature, checked by somebody else's code ── */
ok('the standard’s own example of relaxed', relaxedHeader('SUBJect', ' Hey\t there \r\n') === 'subject:Hey there' && relaxedBody(' C \r\nD \t E\r\n\r\n\r\n') === ' C\r\nD E\r\n' && relaxedBody('\r\n\r\n') === '');
const k = await dkimPair();
const mime = buildMime({ fromName: 'Azeem — Khan', fromEmail: 'azeem@x.com', to: 'ann@y.com', subject: 'Gloves für Ann', html: '<p>Hi</p>', text: 'Hi\n.\nthere', messageId: 'one@x.com', inReplyTo: 'zero@x.com', unsubscribeUrl: 'https://x.com/u' }, 'x.com');
const signed = await dkimSign(mime, 'x.com', k.key);
const check = (m: string) => {
  const cut = m.indexOf('\r\n\r\n'), heads = m.slice(0, cut).split(/\r\n(?![ \t])/).map(h => [h.slice(0, h.indexOf(':')), h.slice(h.indexOf(':') + 1)]);
  const sig = heads.find(h => h[0] === 'DKIM-Signature')![1], tag = (t: string) => new RegExp(`(?:^|;)\\s*${t}=([^;]*)`).exec(sig)?.[1].replace(/\s+/g, '') ?? '';
  const bodyOk = createHash('sha256').update(relaxedBody(`${m.slice(cut + 4)}\r\n`)).digest('base64') === tag('bh');
  const data = [...tag('h').split(':').map(n => { const h = heads.find(x => x[0].toLowerCase() === n)!; return relaxedHeader(h[0], h[1]); }), relaxedHeader('dkim-signature', sig.replace(/b=[^;]*$/, 'b='))].join('\r\n');
  return { bodyOk, sigOk: createVerify('RSA-SHA256').update(data).verify(createPublicKey({ key: Buffer.from(k.pub, 'base64'), format: 'der', type: 'spki' }), tag('b'), 'base64'), d: tag('d'), h: tag('h') };
};
const c1 = check(signed);
ok('another program can verify it', c1.bodyOk && c1.sigOk && c1.d === 'x.com' && /from:to:subject/.test(c1.h), c1);
ok('a changed letter or sender does not pass', !check(signed.replace('ann@y.com', 'bob@y.com')).sigOk && !check(signed.replace(/Content-Transfer-Encoding: base64\r\n\r\n(.)/, (m, x) => m.slice(0, -1) + (x === 'A' ? 'B' : 'A'))).bodyOk);
ok('both forms of the letter, and the thread', /multipart\/alternative/.test(signed) && /text\/plain/.test(signed) && /In-Reply-To: <zero@x.com>/.test(signed) && /Message-ID: <one@x.com>/.test(signed) && !/^.{999,}$/m.test(signed));
ok('the record', dkimRecord('abc') === 'v=DKIM1; k=rsa; p=abc');

console.log(`${good} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
