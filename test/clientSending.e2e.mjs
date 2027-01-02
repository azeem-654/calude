/**
 * Sending for the client finder (docs/CLIENT-FINDER-PLAN.md §7 step 4), on the
 * server and in a browser at 390 and 1280: the owner's domains and mailboxes,
 * their warm-up, and a campaign that writes to nobody without every yes, never
 * past a limit, never twice, and stops when somebody answers.
 *
 *   VITE_BASE=/ npm run build
 *   npm run test:sending
 *
 * The Worker and every stand-in are in test/lib/finderWorld.mjs, and no email
 * leaves this machine. The switches are those of clientCampaign.e2e.mjs.
 */
import { finderWorld } from './lib/finderWorld.mjs';

const answer = said => {
  if (said.startsWith('Somebody answered an email')) return { sort: 'hot', why: 'They want a call on Monday', used: [], gap: '', body: 'Hi,\n\nMonday it is. Which time suits you?\n\nDana' };
  const hi = /Greet them with "([^"]+)"/.exec(said)?.[1];
  if (said.includes('Write follow-up number')) return { body: `Hi there,\n\nFollow-up ${/number (\d)/.exec(said)[1]}: a steriliser needs its yearly service. Shall I send dates?\n\nDana` };
  if (hi) return { subject: 'Your steriliser service', body: `${hi}\n\nWe service sterilisers for dental practices, and our engineers answer the phone.\n\nWhen is yours due?\n\nDana`, known: 'It is a dental practice, from its listing.' };
  return {};
};
const { O, W, KEY, ok, sleep, dns, routed, rules, asked, post, api, sql, ago, minute, turn, arrives, head, plain, business, camp, sending, netw, list, mails, writeAll, HOW, SERVER, network, grownUp, browser, open, end } = await finderWorld({ name: 'send', port: Number(process.env.PORT ?? 8879), answer });

/* ── Without a browser ── */
const robo = async () => {
  const u = await business('robo@send.test', 'Robo Sterilisers'), other = await business('other@send.test', 'Somebody Else');

  for (const action of ['get', 'choose', 'server', 'domain', 'check', 'remove', 'boxes', 'switch']) {
    const r = await netw(action, { server: SERVER, domain: 'outreach-one.com', names: 'x', id: 'sd-1' }, u.T);
    ok(`a customer cannot ${action} the sending network`, r.success === false && r.code === 'not_owner' && !r.network && !r.zones, r);
  }
  ok('without Cloudflare it says what to connect', /Connect Cloudflare/.test((await netw('choose')).error ?? ''));
  const cfg = await api('hosted-mail.php', { action: 'save_config', token: O, cfToken: 'cf-good', cfAccountId: 'a'.repeat(32), workerName: 'crmpro' });
  ok('the Cloudflare token is the one saved already', cfg.success, cfg);
  const ch = await netw('choose'), why = Object.fromEntries((ch.zones ?? []).map(z => [z.domain, z.why]));
  ok('the domains to choose from, and ours is never one', why['outreach-one.com'] === '' && /sign-in emails/.test(why['protectedcentral.com']), ch);
  for (const [domain, say] of [['protectedcentral.com', /own domain/], ['posted.com', /google/], ['passed-on.com', /me@gmail.com/], ['nowhere.com', /not on this Cloudflare/]]) {
    const r = await netw('domain', { domain });
    ok(`${domain} is refused at its box, and nothing is changed there`, !r.success && r.field === 'network.domain' && say.test(r.error) && !W.written, [r, W.written]);
  }
  const one = (await netw('domain', { domain: 'outreach-one.com' })).network.domains[0];
  ok('a domain joins: mail comes in, and it waits for the mail server', !one.ready && routed['outreach-one.com'] && rules['outreach-one.com'].actions[0].value[0] === 'crmpro' && one.checks.find(c => c.key === 'dkim').ok && !one.checks.find(c => c.key === 'server').ok, one);

  for (const [p, field, say] of [[{ host: 'smtp.mx.cloudflare.net' }, 'network.host', /suspend/], [{ allowed: false }, 'network.allowed', /terms/], [{ spf: '' }, 'network.spf', /SPF/], [{ password: 'wrong' }, 'network.password', /did not accept/], [{ seeds: 'me' }, 'network.seeds', /not an email/]]) {
    const r = await netw('server', { server: { ...SERVER, ...p } });
    ok(`the mail server is refused at ${field}`, !r.success && r.field === field && say.test(r.error), r);
  }
  const sv = await netw('server', { server: SERVER });
  ok('a server that takes the password is saved, and the password never comes back', sv.success && sv.network.server.hasPassword && !JSON.stringify(sv).includes(KEY) && !(await sql("SELECT credentials FROM crm_install_providers WHERE kind = 'send_network'"))[0].credentials.includes(KEY), sv);
  await netw('check', { id: one.id });
  const two = (await netw('domain', { domain: 'outreach-two.com' })).network.domains;
  ok('both domains are ready', two.length === 2 && two.every(d => d.ready), two.map(d => d.checks));
  const spf = dns.filter(r => r.name === 'outreach-one.com' && r.type === 'TXT');
  ok('the SPF record that was there is kept and added to', spf.length === 1 && ['include:old.example.net', 'include:spf.mailer.example', 'include:_spf.mx.cloudflare.net', '~all'].every(x => spf[0].content.includes(x)), spf);
  const before = W.written; await netw('check', { id: one.id });
  ok('looking again rewrites no record', dns.filter(r => r.zone === 'outreach-one.com').length === 3 && W.written - before === 2, [W.written - before, dns]);
  const bx = (await netw('boxes', { id: two[0].id, names: 'dana, sam@outreach-one.com' })).network.domains[0].boxes;
  await netw('boxes', { id: two[1].id, names: 'dana' });
  ok('mailboxes, and no more than five on a domain', bx.map(b => b.address).join() === 'dana@outreach-one.com,sam@outreach-one.com' && (await netw('boxes', { id: two[0].id, names: 'a,b,c,d' })).field === 'network.box' && (await netw('boxes', { id: two[0].id, names: 'bad name!' })).field === 'network.box');

  /* A campaign that is started while they are new. */
  const A = ['hello', 'busy', 'gone', 'silent', 'stopme', 'holiday', 'later'].map((n, i) => `${n}@practice${i}.example.com`);
  const id = await list(u, 'Dentists at the fair', A);
  ok('everybody is approved and nothing is written yet', (await camp(u, 'get', { id })).campaign.counts.approved === 7 && !(await mails(id)).length);
  await minute();
  ok('approving alone writes and sends nothing', !(await mails(id)).length && !post.some(m => /practice/.test(m.to)));
  ok('"send" before "start" does nothing', (await sending(u, 'write', { id })).wrote === 0);
  ok('it does not start without a name or an address, and says at which box', (await sending(u, 'start', { id, sending: { from: '' } })).field === 'sending.from' && (await sending(u, 'start', { id, sending: { from: 'Dana Hill', address: 'Leeds' } })).field === 'sending.address');
  const st = await sending(u, 'start', { id, sending: HOW });
  ok('started, and the customer is told the mailboxes are warming', st.success && st.campaign.sendOn && ['warming', 'none'].includes(st.road.state), [st.error, st.road]);
  const wr1 = await writeAll(u, id);
  const m1 = await mails(id), M1 = Object.fromEntries(m1.map(m => [m.to_email.split('@')[0], m]));
  ok('one email each, and each waits to be read', m1.length === 7 && m1.every(m => m.status === 'read') && wr1.campaign.mails.read === 7, [m1.map(m => m.status), wr1.campaign?.mails]);
  const pg = await sending(u, 'mails', { id, show: 'read' });
  ok('the list to read, with what each uses', pg.total === 7 && pg.mails[0].known.includes('dental practice') && !JSON.stringify(pg).includes('outreach-'), pg.mails?.[0]);

  /* Somebody else's. */
  for (const action of ['set', 'start', 'pause', 'mails', 'ok', 'edit', 'skip', 'write']) {
    const more = { id, ids: [M1.hello.id], mail: M1.hello.id, all: true, before: '9', expect: 7, subject: 'Stolen', body: 'Stolen stolen stolen stolen', sending: { ...HOW, read: false }, show: 'read' };
    const mine = await sending(other, action, more), theirs = await api('client-sending.php', { token: other.T, accountId: u.A, projectId: u.P, action, ...more });
    ok(`another customer cannot ${action}`, mine.success !== true && theirs.success !== true && !mine.campaign && !mine.mails, [mine, theirs]);
  }
  for (const action of ['sent']) ok(`nor read what was ${action}`, (await api('client-sending.php', { token: other.T, accountId: other.A, projectId: u.P, action })).success !== true);

  /* The warm-up. */
  await minute(); await minute();
  const warm = post.filter(m => /outreach/.test(m.to));
  ok('new mailboxes write to each other, and to nobody else', warm.length >= 2 && post.length === warm.length && warm.every(m => m.from !== m.to), post.map(m => [m.from, m.to]));
  const w0 = warm[0];
  ok('each email is signed by its own domain', new RegExp(`d=${w0.from.split('@')[1]};`).test(head(w0.raw, 'DKIM-Signature')) && /s=pc1/.test(head(w0.raw, 'DKIM-Signature')));
  await arrives(w0.to, w0.from, [`Message-ID: ${head(w0.raw, 'Message-ID')}`, `Subject: ${head(w0.raw, 'Subject')}`, 'Authentication-Results: mx.cloudflare.net; dkim=pass header.d=outreach-one.com; spf=pass'], plain(w0.raw));
  await sleep(300);
  const got = (await sql("SELECT auth, arrived_at FROM crm_send_warm WHERE arrived_at <> ''"));
  ok('one that arrives is counted, with its sender check', got.length === 1 && got[0].auth === 'pass', got);
  const nv = (await netw('get')).network;
  ok('the owner sees them warming, and when the first can write', nv.road.state === 'warming' && nv.domains.flatMap(d => d.boxes).filter(b => b.state === 'warming').length === 3 && nv.domains.flatMap(d => d.boxes).reduce((n, b) => n + b.arrived, 0) === 1, nv);
  const all0 = await sending(u, 'ok', { id, all: true, before: pg.last, expect: 6 });
  ok('"send all" is about the ones on the screen', all0.code === 'changed' && (await mails(id, "status = 'ready'")).length === 0, all0);
  await sending(u, 'ok', { id, ids: [M1.hello.id] }); await turn();
  ok('a new mailbox writes to no customer, whatever was pressed', !post.some(m => /practice/.test(m.to)));

  /* As if a supplier had given us them: its terms ask that the first email says so by name. */
  await sql(`UPDATE crm_project_prospects SET note = json_set(COALESCE(NULLIF(note, ''), '{}'), '$.who', json('{"how":"supplier","own":true,"via":"Icypeas"}')) WHERE campaign_id = ?`, id);
  /* Grown up. */
  await grownUp();
  ok('now emails can go', (await sending(u, 'mails', { id, show: 'read' })).success && (await camp(u, 'get', { id })).road.state === 'open');
  await turn(2);
  const out = () => post.filter(m => /practice/.test(m.to));
  ok('only the one that was read goes, and once', out().length === 1 && out()[0].to === M1.hello.to_email, out().map(m => m.to));
  const first = out()[0], text = plain(first.raw);
  ok('from our mailbox in their name, with their address and a way to stop', /^"?Dana Hill"? <\w+@outreach-/.test(head(first.raw, 'From')) && /@outreach-/.test(first.from) && text.includes('4 Mill Lane') && /unsubscribe/i.test(head(first.raw, 'List-Unsubscribe') + text) && head(first.raw, 'Subject') === 'Your steriliser service', [head(first.raw, 'From'), text]);
  ok('a supplier gave us their address: the first email says which', text.includes('Your work contact details came from Icypeas.'), text);
  const ed = await sending(u, 'edit', { id, mail: M1.later.id, subject: 'Mine now', body: 'Hi there,\n\nI wrote this one myself, every word of it.\n\nDana' });
  ok('one is changed by hand, and a gap is refused', ed.success && (await sending(u, 'edit', { id, mail: M1.holiday.id, subject: 'x y', body: 'Hi [first name], this is long enough.' })).field === 'mail.body' && !(await sending(u, 'edit', { id, mail: M1.hello.id, subject: 'Too late', body: 'This one has gone already.' })).success);
  await camp(u, 'save', { id, brief: { offer: 'A half-yearly steriliser service' } });
  await sending(u, 'write', { id });
  const m2 = await mails(id, 'step = 0');
  ok('a new offer writes the unsent ones again, and not the one that went or was changed by hand', m2.some(m => m.id === M1.hello.id) && m2.find(m => m.id === M1.later.id)?.subject === 'Mine now' && !m2.some(m => m.id === M1.busy.id), m2.map(m => m.subject));
  await writeAll(u, id);

  /* A day's limit, then everybody. */
  await sending(u, 'set', { id, sending: { perDay: 2 } });
  const p2 = await sending(u, 'mails', { id, show: 'read' });
  const okd = await sending(u, 'ok', { id, all: true, before: p2.last, expect: p2.total });
  ok('all of them may go', okd.changed === 6, okd);
  const handed = () => post.filter(m => /practice/.test(m.to)).length;
  await sql("UPDATE crm_client_mails SET due_at = '2999' WHERE campaign_id = ? AND (to_email LIKE 'gone@%' OR to_email LIKE 'busy@%' OR to_email LIKE 'silent@%' OR to_email LIKE 'later@%')", id);
  await turn(4);
  ok('two a day is two a day', handed() === 2, out().map(m => m.to));
  await sending(u, 'set', { id, sending: { perDay: 100, most: 3 } }); await turn(3);
  ok('three people in all is three', handed() === 3, out().map(m => m.to));
  await sending(u, 'pause', { id }); await sending(u, 'set', { id, sending: { most: 0 } });
  await sql('UPDATE crm_client_mails SET due_at = ? WHERE campaign_id = ? AND due_at = ?', ago(1), id, '2999'); await turn(2);
  ok('paused: nothing goes', handed() === 3);
  await sending(u, 'start', { id });
  await sql('INSERT INTO crm_unsubscribes (account_id, email, campaign_id, at) VALUES (?, ?, ?, ?)', u.A, A[6], '', ago(1));
  await sql("INSERT INTO crm_people_known (domain, who, name, role, email, state, seen_at, looked_at) VALUES ('practice2.example.com', 'dead end', 'Dead End', 'Owner', ?, 'found', ?, ?)", A[2], ago(1), ago(1));
  await turn(5);
  const now = Object.fromEntries((await mails(id, 'step = 0')).map(m => [m.to_email.split('@')[0], m]));
  ok('…nor for any other customer: what the people finder keeps learns it too', (await sql("SELECT state, email FROM crm_people_known WHERE who = 'dead end'"))[0]?.state === 'bounced', await sql('SELECT * FROM crm_people_known'));
  ok('an address that does not exist is never tried again', now.gone.status === 'failed' && now.gone.bounced === 1 && (await sql('SELECT campaign_id AS why FROM crm_unsubscribes WHERE account_id = ? AND email = ?', u.A, A[2]))[0]?.why === 'bounced', now.gone);
  ok('a server that is busy is tried again later', now.busy.status === 'ready' && now.busy.tries === 1 && now.busy.due_at > ago(-3), now.busy);
  ok('one nobody answered for is not sent twice', now.silent.status === 'unsure' && post.filter(m => m.to === A[3]).length === 1, [now.silent, post.filter(m => m.to === A[3]).length]);
  ok('one who asked to be left alone since is not written to', now.later.status === 'stopped' && !post.some(m => m.to === A[6]), now.later);
  ok('nobody got two', new Set(out().map(m => m.to)).size === out().length, out().map(m => m.to));
  ok('each that went plans one follow-up', (await mails(id, "step = 1 AND status = 'later'")).length === out().length - 1, (await mails(id, 'step = 1')).map(m => [m.to_email, m.status]));

  /* What comes back. */
  const sentTo = who => post.find(m => m.to === who);
  const back = (who, subject, body, more = []) => { const m = sentTo(who); return arrives(m.from, who, [`Subject: ${subject}`, `In-Reply-To: ${head(m.raw, 'Message-ID')}`, ...more], body); };
  const went = out().map(m => m.to);
  const [w1, w2, w3] = [A[0], A[4], A[5]];
  ok('three of them can answer', [w1, w2, w3].every(x => went.includes(x)), went);
  await back(w1, 'Re: Your steriliser service', 'Yes please, call me on Monday.\n\nOn Tue, Dana Hill wrote:\n> We service sterilisers');
  await back(w2, 'Re: Your steriliser service', 'Please remove me from your list.');
  await back(w3, 'Automatic reply: Your steriliser service', 'I am away until Monday.', ['Auto-Submitted: auto-replied']);
  await arrives(sentTo(w1).from, 'stranger@nowhere.test', ['Subject: Hello'], 'Who is this?');
  const refused = await arrives('nobody@outreach-one.com', 'pat@example.org', ['Subject: Hi'], 'Hi');
  await sleep(600);
  const rp = await sql('SELECT r.from_email AS email, r.kind, r.body, m.subject AS toSubject FROM crm_client_replies r LEFT JOIN crm_client_mails m ON m.id = r.mail_id WHERE r.account_id = ?', u.A);
  const kinds = Object.fromEntries(rp.map(r => [r.email, r]));
  ok('the answers, in their own words, each to its email', rp.length === 3 && kinds[w1]?.kind === 'reply' && kinds[w1].body === 'Yes please, call me on Monday.' && kinds[w1].toSubject === 'Your steriliser service' && kinds[w2]?.kind === 'stop' && kinds[w3]?.kind === 'auto', rp);
  ok('a stranger is the owner’s to read, and no customer’s', (await netw('get')).network.unplaced.some(m => m.email === 'stranger@nowhere.test') && !kinds['stranger@nowhere.test']);
  ok('an address that does not exist is refused', /No such address/.test(await refused.text()) || refused.status >= 400, refused.status);
  const f = Object.fromEntries((await mails(id, 'step = 1')).map(m => [m.to_email, m]));
  ok('an answer ends the follow-ups, "I am away" does not', f[w1].status === 'stopped' && f[w2].status === 'stopped' && f[w3].status === 'later', Object.values(f).map(m => [m.to_email, m.status]));
  ok('"remove me" is for every campaign of theirs', (await sql('SELECT email FROM crm_unsubscribes WHERE account_id = ? AND email = ?', u.A, w2)).length === 1);
  await minute(); await minute();
  ok('and they are told of a real answer, once', (await sql("SELECT title FROM crm_notices WHERE to_email = ? AND title LIKE '%is interested%'", u.email)).length === 1);

  /* The follow-up: written when due, read, and in the same conversation from the same mailbox. */
  await sql('UPDATE crm_client_mails SET due_at = ? WHERE id = ?', ago(1), f[w3].id);
  await sending(u, 'write', { id });
  const fw = (await mails(id, 'step = 1')).find(m => m.to_email === w3);
  ok('a follow-up is written when it is due, and waits to be read', fw.status === 'read' && /Follow-up 1/.test(fw.body) && asked.some(a => a.includes('EMAIL 1:')), fw);
  await sending(u, 'ok', { id, ids: [fw.id] }); await turn(2);
  const fs1 = post.filter(m => m.to === w3);
  ok('…which the follow-up does not repeat', plain(fs1[0].raw).includes('came from Icypeas') && !plain(fs1[1].raw).includes('Icypeas'));
  ok('it goes as an answer to the first, from the same mailbox', fs1.length === 2 && fs1[1].from === fs1[0].from && head(fs1[1].raw, 'In-Reply-To') === head(fs1[0].raw, 'Message-ID') && head(fs1[1].raw, 'Subject') === 'Re: Your steriliser service', fs1.map(m => [m.from, head(m.raw, 'Subject'), head(m.raw, 'In-Reply-To')]));
  await arrives(fs1[1].from, 'mailer-daemon@mx.test', ['Subject: Undelivered Mail Returned to Sender', 'Content-Type: multipart/report; report-type=delivery-status; boundary="b1"'], `--b1\r\nContent-Type: text/plain\r\n\r\nYour message could not be delivered.\r\n\r\n--b1\r\nContent-Type: message/delivery-status\r\n\r\nReporting-MTA: dns; mx.test\r\n\r\nFinal-Recipient: rfc822; ${w3}\r\nAction: failed\r\nStatus: 5.1.1\r\nDiagnostic-Code: smtp; 550 5.1.1 no such user\r\n\r\n--b1--\r\n`);
  await sleep(500);
  ok('one that comes back is marked, and its last follow-up is dropped', (await mails(id, 'bounced = 1')).some(m => m.to_email === w3) && !(await mails(id, "status IN ('later', 'read', 'ready')")).some(m => m.to_email === w3), (await mails(id)).map(m => [m.to_email, m.step, m.status, m.bounced]));
  const c = (await camp(u, 'get', { id })).campaign.mails;
  ok('the campaign counts what happened', c.sent === post.filter(m => /practice/.test(m.to)).length && c.replied === 2 && c.bounced === 2, c);
  const snt = await sending(u, 'sent', { show: 'sent' });
  ok('the Sent page has every one of them', snt.total === c.sent && snt.mails.find(m => m.email === w1).answered && !JSON.stringify(snt).includes('outreach-'), snt.total);

  /* Nobody reads them first: only by the customer's own choice. Three refusals in a row rest the domain. */
  const id2 = await list(u, 'No reading', ['a@clinica.example.com', 'b@clinicb.example.com', 'gone@clinicc.example.com']);
  await sending(u, 'start', { id: id2, sending: { ...HOW, read: false, follow: [] } });
  await writeAll(u, id2);
  ok('chosen so, they are ready at once', (await mails(id2)).every(m => m.status === 'ready'), (await mails(id2)).map(m => m.status));
  W.smtpDown = true; await turn();
  const hit = (await netw('get')).network.domains.flatMap(d => d.boxes).filter(b => b.problem);
  ok('our server fails: nobody is marked as written to, and the owner sees why', (await mails(id2)).every(m => m.status === 'ready') && hit.length >= 1 && /authentication/i.test(hit[0].problem), [hit, (await mails(id2)).map(m => m.status)]);
  W.smtpDown = false; await turn(3);
  ok('…and they go when it is back, with no follow-up when none is wanted', (await mails(id2)).map(m => m.status).sort().join() === 'failed,sent,sent', (await mails(id2)).map(m => [m.to_email, m.status, m.error]));
  await camp(u, 'unapprove', { id, ids: [(await mails(id, "to_email LIKE 'busy@%'"))[0].prospect_id] });
  ok('taken back: what waited for them is gone', !(await mails(id, "to_email LIKE 'busy@%'")).length);
  const box = (await sql('SELECT mailbox_id AS id FROM crm_client_mails WHERE mailbox_id <> \'\' LIMIT 1'))[0].id, dom = (await sql('SELECT domain_id AS d FROM crm_send_mailboxes WHERE id = ?', box))[0].d;
  ok('a domain that wrote lately is not taken out', /last 30 days/.test((await netw('remove', { id: dom })).error ?? ''));
  const offs = (await netw('switch', { id: box, off: true })).network.domains.flatMap(d => d.boxes).find(b => b.id === box);
  ok('a mailbox is switched off', offs.state === 'off' && offs.cap === 0);

  /* Three approved people asked to be left alone before their email was written. They must not hold up the fourth. */
  const id4 = await list(u, 'Left alone', ['a@alonea.example.com', 'b@aloneb.example.com', 'c@alonec.example.com', 'd@aloned.example.com']);
  await sql("UPDATE crm_project_prospects SET decided_at = '2999' WHERE campaign_id = ? AND email LIKE 'd@%'", id4);
  for (const e of ['a@alonea', 'b@aloneb', 'c@alonec']) await sql('INSERT INTO crm_unsubscribes (account_id, email, campaign_id, at) VALUES (?, ?, ?, ?)', u.A, `${e}.example.com`, '', ago(1));
  await sending(u, 'start', { id: id4, sending: HOW }); const wr4 = await writeAll(u, id4), m4 = await mails(id4);
  ok('people who asked to be left alone do not hold up the one behind them', m4.filter(m => m.status === 'stopped' && !m.body && /asked not/.test(m.error)).length === 3 && m4.find(m => m.to_email === 'd@aloned.example.com')?.status === 'read', m4.map(m => [m.to_email, m.status, m.error]));
  ok('and they are counted as left out, not as waiting', wr4.campaign.mails.out === 3 && wr4.campaign.mails.people === 1 && wr4.campaign.mails.first === 1, wr4.campaign?.mails);
  await camp(u, 'delete', { id: id4 });

  /* Money: out of emails for the month, nothing more is written, and it says why. */
  const id3 = await list(u, 'No money', ['a@nomoney.example.com']);
  const sub = (await sql('SELECT subscriber, period FROM crm_usage WHERE meter = ? AND account_id = ? LIMIT 1', 'ai_emails', u.A))[0];
  ok('each email written counts once', (await sql('SELECT SUM(units) AS n FROM crm_usage WHERE meter = ? AND account_id = ?', 'ai_emails', u.A))[0].n >= 10, sub);
  await sql('INSERT INTO crm_usage (meter, ref, subscriber, account_id, period, units, created_at) VALUES (?, ?, ?, ?, ?, 999999, ?)', 'ai_emails', 'all-used', sub.subscriber, u.A, sub.period, ago(0));
  await sending(u, 'start', { id: id3, sending: HOW });
  const dry = await sending(u, 'write', { id: id3 });
  ok('out of emails for the month: nothing is written, and the campaign says why', dry.wrote === 0 && !(await mails(id3)).length && dry.campaign.sendWhy.length > 20, dry.campaign?.sendWhy);
  await sending(u, 'pause', { id: id3 });
  await camp(u, 'delete', { id });
  ok('deleted: unsent ones go, and what was sent can still be read and answered', !(await mails(id, "status IN ('later', 'read', 'ready')")).length && (await sending(u, 'sent', { show: 'sent' })).total >= c.sent, (await mails(id)).length);
  await camp(u, 'stop', { id: id3 });
  ok('a stopped campaign does not start to send', /stopped/.test((await sending(u, 'start', { id: id3, sending: HOW })).error ?? ''));
  await api('projects.php', { action: 'delete_project', token: u.T, accountId: u.A, id: u.P, projectId: u.P });
  ok('a deleted business workspace takes its emails and answers with it', !(await sql('SELECT id FROM crm_client_mails WHERE account_id = ?', u.A)).length && !(await sql('SELECT id FROM crm_client_replies WHERE account_id = ?', u.A)).length);
};

const ONLY = process.env.ONLY ?? '';

/* ── In a browser ── */
const customer = async w => {
  const who = await business(`c${w}@send.test`, 'Bright Sterilisers'), A = ['ann', 'bob', 'cat'].map(n => `${n}@clinic${n}${w}.example.com`);
  const id = await list(who, 'Dentists at the fair', A);
  const { ctx, p, errs, fits, to } = await open(w, who.email);
  await to(`/campaigns/${id}?tab=sending`);
  await p.getByText('3 businesses approved').waitFor(); await fits('before sending');
  ok(`${w}: it says it has not started`, await p.getByText('Ready to send').isVisible() && /Nothing goes out until you start/.test(await p.locator('.fd-camp-panel').innerText()));
  await p.getByLabel('Your name').fill('');
  /* What is missing is said at once, without the question first. */
  const go = () => p.getByRole('button', { name: 'Start sending' }).click();
  await go(); await p.locator('#e-sending\\.from').waitFor();
  await p.getByLabel('Your name').fill('Dana Hill'); await go(); await p.locator('#e-sending\\.address').waitFor();
  ok(`${w}: a missing address is asked for at its box, before any question`, /postal address/.test(await p.locator('#e-sending\\.address').innerText()) && !(await p.getByRole('dialog').count())); await fits('refused');
  await p.getByLabel(/Your postal address/).fill('4 Mill Lane, Leeds LS1 4DT');
  await p.getByText('Limits, follow-ups and hours').click(); await p.getByLabel('If they do not answer').selectOption('1'); await fits('limits');
  await p.getByRole('button', { name: 'Start sending' }).click();
  const q = await p.getByRole('dialog').innerText();
  ok(`${w}: starting says what will happen, with the numbers`, /3 businesses/.test(q) && /1 follow-up/.test(q) && /You read every email first/.test(q), q); await fits('start question');
  await p.getByRole('dialog').getByRole('button', { name: 'Start sending' }).click();
  await p.getByText('Sending is on').waitFor();
  await p.locator('.fd-mail-item').nth(2).waitFor({ timeout: 60_000 }); await fits('to read');
  ok(`${w}: the emails are written while I watch`, await p.locator('.fd-mail-item').count() === 3 && /engineers answer the phone/.test(await p.locator('.fd-mail-item').first().innerText()));
  const card = p.locator('.fd-mail-item', { hasText: A[0] });
  await card.getByRole('button', { name: 'Change it' }).click();
  await p.locator('[data-field="mail.body"]').fill('short'); await p.getByRole('button', { name: 'Save', exact: true }).click();
  await p.getByText('That is too short to send.').waitFor();
  await p.locator('[data-field="mail.body"]').fill('Hi Ann,\n\nI wrote this one myself for you, by hand.\n\nDana'); await fits('change one'); await p.getByRole('button', { name: 'Save', exact: true }).click();
  await p.getByText('I wrote this one myself').waitFor();
  await p.locator('.fd-mail-item', { hasText: A[1] }).getByRole('button', { name: 'Do not send' }).click();
  await p.waitForFunction(() => document.querySelectorAll('.fd-mail-item').length === 2);
  await to('/approvals'); await p.getByText('Emails to read before they go').waitFor(); await fits('approvals');
  await p.getByRole('link', { name: /Dentists at the fair/ }).click();
  await p.getByRole('button', { name: /^Send all 2/ }).click(); await p.getByRole('dialog').getByRole('button', { name: /^Send/ }).click();
  await p.getByRole('button', { name: /^Going out 2/ }).waitFor();
  ok(`${w}: nothing has gone before its turn`, !post.some(m => A.includes(m.to)));
  await turn(3);
  ok(`${w}: the two went, and the one I left out did not`, post.filter(m => A.includes(m.to)).map(m => m.to).sort().join() === [A[0], A[2]].join() && plain(post.find(m => m.to === A[0]).raw).includes('by hand'), post.filter(m => A.includes(m.to)).map(m => m.to));
  const m0 = post.find(m => m.to === A[0]);
  await arrives(m0.from, A[0], ['Subject: Re: Your steriliser service', `In-Reply-To: ${head(m0.raw, 'Message-ID')}`], 'Yes, please send me dates for March.'); await sleep(400);
  await to('/sent'); await p.locator('.fd-mail-item').nth(1).waitFor();
  ok(`${w}: Sent has both, and who answered`, await p.locator('.fd-mail-item').count() === 2 && await p.getByText('Answered', { exact: true }).isVisible());
  await p.locator('.fd-mail-item summary').first().click(); await fits('sent');
  await to('/sent?show=replies'); await p.waitForURL(u => u.pathname === '/replies'); await p.getByText('send me dates for March').first().waitFor();
  await to('/'); await p.getByRole('link', { name: /Dentists at the fair/ }).first().waitFor();
  const row = await p.locator('tr', { hasText: 'Dentists at the fair' }).innerText();
  ok(`${w}: the dashboard has the real numbers`, (row.match(/\d+/g) ?? []).slice(-3).join() === '2,1,0', row);
  await to('/campaigns'); await p.locator('tr', { hasText: 'Dentists at the fair' }).waitFor(); await fits('campaigns');
  await to(`/campaigns/${id}?tab=progress`); await p.getByText('Emails sent').waitFor(); await fits('progress');
  await to(`/campaigns/${id}?tab=sending`); await p.getByRole('button', { name: 'Pause sending' }).click(); await p.getByText('Sending is paused').first().waitFor();
  /* Everybody has had a first email, and a follow-up is still to come: a pause must not be the end of it. */
  const on = p.getByRole('button', { name: 'Carry on sending' });
  ok(`${w}: after a pause the follow-ups can go on`, await on.isEnabled()); await on.click();
  ok(`${w}: and the question is about them`, /Carry on with \d emails?\?/.test(await p.getByRole('dialog').innerText()), await p.getByRole('dialog').innerText()); await fits('carry on');
  await p.getByRole('dialog').getByRole('button', { name: 'Carry on sending' }).click(); await p.getByText('Sending is on').waitFor();
  await p.getByRole('button', { name: 'Pause sending' }).click(); await p.getByText('Sending is paused').first().waitFor();
  await to('/sending-network'); await p.getByText(/Only the owner/).waitFor();
  ok(`${w}: the sending network is not a customer's`, !(await p.locator('body').innerText()).includes('outreach-')); ok(`${w}: no errors`, !errs.length, errs);
  await ctx.close();
};
const owner = async w => {
  const { ctx, p, errs, fits, to } = await open(w, 'owner@send.test');
  await to('/sending-network'); await p.getByTestId('fd-network').waitFor(); await p.getByText('dana@outreach-one.com').waitFor(); await fits('network');
  await p.getByRole('button', { name: 'Change it' }).click(); await p.locator('[data-field="network.host"]').fill('smtp.mx.cloudflare.net'); await p.getByRole('button', { name: 'Try it and save' }).click();
  await p.locator('#e-network\\.host').waitFor(); await fits('network server');
  await p.getByRole('button', { name: 'Show my domains' }).click(); await p.getByText(/left out, and why/).click(); await fits('network domains');
  ok(`${w}: nothing secret on the owner's page`, !(await p.content()).includes(KEY)); ok(`${w}: no errors for the owner`, !errs.length, errs);
  await ctx.close();
};
if (ONLY !== 'ui') { console.log('\nWithout a browser'); await robo(); }
if (ONLY !== 'api') {
  const br = await browser();
  if (ONLY === 'ui') await network();
  await sql('UPDATE crm_send_mailboxes SET off = 0'); await sql("UPDATE crm_send_domains SET rest_until = ''"); await sql('DELETE FROM crm_send_days'); await sql("DELETE FROM crm_send_warm WHERE to_id = 'x'"); await grownUp();
  for (const w of [390, 1280]) { console.log(`\nAt ${w}`); await customer(w); await owner(w); }
  await br.close();
}
end();
