/**
 * What the client finder's sending and Inbox tests stand on: a local Worker with
 * its own database, and stand-ins for Cloudflare, the AI, the mail lookups and
 * the outgoing mail server (port 1025), so that no email leaves this machine.
 *
 * `o.answer(said)` is what the AI says to a prompt; `o.pages` are web pages by
 * their path, for addresses ending in ".test".
 */
import { execSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';

export async function finderWorld(o) {
  const PORT = o.port, B = `http://127.0.0.1:${PORT}`, MOCK = PORT + 200, M = `http://127.0.0.1:${MOCK}`;
  const persist = path.resolve(process.env.PC_TMP ?? '.', `.wrangler-${o.name}-${PORT}`);
  let pass = 0, fail = 0;
  const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`}`.slice(0, 900)); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  /** Changed by the test: the mail server refusing everybody, and how often Cloudflare was written to. */
  const W = { smtpDown: false, refuses: '', written: 0 };

  /* ── Cloudflare, the AI and the mail lookups ── */
  const MINE = ['outreach-one.com', 'outreach-two.com', 'posted.com', 'passed-on.com', 'protectedcentral.com', 'sleeping.com'];
  const dns = [{ id: 'd1', zone: 'posted.com', type: 'MX', name: 'posted.com', content: 'aspmx.l.google.com' }, { id: 'd2', zone: 'outreach-one.com', type: 'TXT', name: 'outreach-one.com', content: 'v=spf1 include:old.example.net ~all' }];
  const routed = {}, rules = { 'passed-on.com': { enabled: true, actions: [{ type: 'forward', value: ['me@gmail.com'] }] } };
  
  const cloudflare = (p, u, method, body) => {
    const yes = result => ({ success: true, result, errors: [] });
    const z = name => ({ id: name.replace(/\./g, '_'), name, status: name === 'sleeping.com' ? 'pending' : 'active' });
    if (/tokens\/verify$/.test(p)) return yes({ status: 'active' });
    if (p === '/zones') return yes(MINE.filter(n => !u.searchParams.get('name') || n === u.searchParams.get('name')).map(z));
    const [, id, rest = ''] = /^\/zones\/([^/]+)(\/.*)?$/.exec(p) ?? [];
    const name = MINE.find(n => z(n).id === id);
    if (!name) return null;
    if (!rest) return yes(z(name));
    if (method !== 'GET') W.written++;
    if (rest === '/dns_records' && method === 'GET') return yes(dns.filter(r => r.type === u.searchParams.get('type') && r.name === u.searchParams.get('name')));
    if (rest === '/dns_records') { dns.push({ id: `d${dns.length + 1}`, zone: name, ...body }); return yes(dns.at(-1)); }
    const rec = /^\/dns_records\/(\w+)$/.exec(rest);
    if (rec) return yes(Object.assign(dns.find(r => r.id === rec[1]), body));
    if (rest === '/email/routing/enable') { routed[name] = true; return yes({ enabled: true }); }
    if (rest === '/email/routing/rules/catch_all') { if (method === 'PUT') rules[name] = body; return yes(rules[name] ?? { enabled: false, actions: [{ type: 'drop' }] }); }
    if (rest === '/email/routing') return yes({ enabled: !!routed[name] });
    return null;
  };
  const asked = [];
  const answer = said => { asked.push(said); return o.answer(said); };
  const mock = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
      const u = new URL(req.url, M);
      const send = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (u.pathname.startsWith('/cf/')) { const r = cloudflare(u.pathname.slice(3), u, req.method, body ? JSON.parse(body) : {}); return r ? send(r) : send({ success: false, errors: [{ message: `no ${req.method} ${u.pathname}` }] }, 404); }
      const page = o.pages?.[u.pathname];
        if (page) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(page); return; }
        if (u.pathname === '/dns-query') return send({ Status: 0, Answer: u.searchParams.get('type') === 'MX' ? [{ type: 15, data: `10 mx.${u.searchParams.get('name')}.` }] : [] });
      if (u.pathname.includes(':generateContent')) return send({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer(JSON.parse(body).contents.flatMap(c => c.parts).map(p => p.text ?? '').join('\n'))) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5 } });
      send({ models: [] });
    });
  });
  mock.keepAliveTimeout = 120_000;
  await new Promise(r => mock.listen(MOCK, '127.0.0.1', r));
  
  /* ── The outgoing mail server. What it says to an address is in the address. ── */
  const post = [];
  
  const KEY = 'smtp-good-key';
  const mta = net.createServer(sock => {
    let buf = '', data = null, step = '', to = '', from = '';
    const say = s => sock.write(`${s}\r\n`);
    sock.on('error', () => {});
    say('220 stand-in ready');
    sock.on('data', c => {
      buf += c.toString('utf8');
      for (;;) {
        if (data !== null) {
          const end = buf.indexOf('\r\n.\r\n');
          if (end < 0) return;
          const raw = buf.slice(0, end + 2).replace(/^\.\./gm, '.'); buf = buf.slice(end + 5); data = null;
          post.push({ from, to, raw });
          if (/silent@/.test(to)) { sock.destroy(); return; }
          say('250 taken'); continue;
        }
        const nl = buf.indexOf('\r\n'); if (nl < 0) return;
        const l = buf.slice(0, nl); buf = buf.slice(nl + 2);
        if (step === 'user') { step = 'pass'; say('334 UGFzc3dvcmQ6'); continue; }
        if (step === 'pass') { step = ''; say(Buffer.from(l, 'base64').toString() === KEY && !W.smtpDown ? '235 in' : '535 authentication failed'); continue; }
        if (/^EHLO/i.test(l)) { sock.write('250-stand-in\r\n250 AUTH LOGIN PLAIN\r\n'); continue; }
        if (/^AUTH LOGIN/i.test(l)) { step = 'user'; say('334 VXNlcm5hbWU6'); continue; }
        if (/^AUTH PLAIN/i.test(l)) { say(Buffer.from(l.split(' ')[2] ?? '', 'base64').toString().split('\0')[2] === KEY && !W.smtpDown ? '235 in' : '535 authentication failed'); continue; }
        if (/^MAIL FROM/i.test(l)) { from = /<(.*?)>/.exec(l)[1]; say('250 ok'); continue; }
        if (/^RCPT TO/i.test(l)) { to = /<(.*?)>/.exec(l)[1]; say(/gone@/.test(to) || to === W.refuses ? '550 5.1.1 no such user' : /busy@/.test(to) ? '451 4.2.1 try again later' : '250 ok'); continue; }
        if (/^DATA/i.test(l)) { data = ''; say('354 go on'); continue; }
        if (/^QUIT/i.test(l)) { say('221 bye'); sock.end(); continue; }
        say('250 ok');
      }
    });
  });
  await new Promise(r => mta.listen(1025, r));
  /** The last Wednesday that is no holiday, at noon in London. */
  const noon = (() => { const d = new Date(); d.setUTCHours(12, 0, 0, 0); do d.setUTCDate(d.getUTCDate() - 1); while (d.getUTCDay() !== 3 || /-(12-25|01-01)$/.test(d.toISOString().slice(0, 10))); return d; })();
  const vars = [`APP_ORIGIN:${B}`, `GEMINI_BASE:${M}`, `SITE_TEST_ORIGIN:${M}`, `DOH_BASE:${M}/dns-query`, `HOSTED_CF_BASE:${M}/cf`, `SEND_NOW:${noon.toISOString()}`, `AI_API_KEY:AIzaSEND${'x'.repeat(31)}`, ...(o.vars ?? [])];
  
  fs.rmSync(persist, { recursive: true, force: true });
  if (process.env.PC_CLEAN_DB) fs.cpSync(process.env.PC_CLEAN_DB, persist, { recursive: true });
  else execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to "${persist}"`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
  const wr = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--local', '--ip', '127.0.0.1', '--port', String(PORT), '--inspector-port', String(PORT + 500), '--persist-to', persist, '--test-scheduled', ...vars.flatMap(v => ['--var', v]), ...(process.env.PC_DIST ? ['--assets', process.env.PC_DIST] : [])],
    { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
  const stop = () => { if (process.env.WLOG) fs.writeFileSync(process.env.WLOG, wlog); mock.closeAllConnections?.(); mock.close(); mta.close(); try { if (process.platform === 'win32') execSync(`taskkill /pid ${wr.pid} /T /F`, { stdio: 'ignore' }); else process.kill(-wr.pid, 'SIGTERM'); } catch { /* gone */ } };
  const crash = e => { console.log('CRASH', e?.stack ?? String(e), '\n', wlog.slice(-2500)); stop(); process.exit(1); };
  process.on('uncaughtException', crash); process.on('unhandledRejection', crash);
  let ip = 1;
  const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Connection: 'close', 'CF-Connecting-IP': `10.8.0.${ip++ % 250}` }, body: JSON.stringify(body) }).then(r => r.json());
  for (let i = 0; ; i++) { try { if ((await api('data.php', { action: 'ping' }))) break; } catch { if (i > 100) crash(new Error('the Worker did not start')); } await sleep(600); }
  let dbId = '';
  const sql = async (q, ...params) => {
    const base = `${B}/cdn-cgi/local/explorer/api/d1/database`;
    dbId ||= (await fetch(base).then(r => r.json())).result.find(d => !/lead/i.test(JSON.stringify(d)))?.uuid;
    const r = await fetch(`${base}/${dbId}/raw`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sql: q, params: params.map(String) }) }).then(x => x.json());
    if (!r.success) throw new Error(`sql: ${q.slice(0, 80)} ${JSON.stringify(r.errors ?? r)}`);
    const t = r.result?.[0]?.results; return (t?.rows ?? []).map(row => Object.fromEntries(t.columns.map((c, i) => [c, row[i]])));
  };
  const ago = h => new Date(Date.now() - h * 3_600_000).toISOString();
  /** The every-minute run, waited for. */
  const minute = async () => { await fetch(`${B}/__scheduled?cron=*+*+*+*+*`).then(x => x.text()); await sleep(900); };
  /** As if each mailbox had waited its turn. */
  const turn = async (n = 1) => { for (let i = 0; i < n; i++) { await sql("UPDATE crm_send_mailboxes SET next_at = ''"); await minute(); } };
  const arrives = (to, from, headers, text) => fetch(`${B}/cdn-cgi/handler/email?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { method: 'POST', headers: { 'Content-Type': 'message/rfc822' }, body: [`From: ${from}`, `To: ${to}`, 'Date: Tue, 03 Nov 2026 09:00:00 +0000', ...(/message-id/i.test(headers.join()) ? [] : [`Message-ID: <${crypto.randomUUID()}@elsewhere.test>`]), 'MIME-Version: 1.0', ...(/content-type/i.test(headers.join()) ? [] : ['Content-Type: text/plain; charset=utf-8']), ...headers, '', text, ''].join('\r\n') });
  const head = (raw, k) => new RegExp(`^${k}: ([\\s\\S]*?)\\r\\n(?![ \\t])`, 'im').exec(raw)?.[1].replace(/\r\n\s+/g, ' ') ?? '';
  const plain = raw => { const p = raw.split(/\r\n--[^\r\n]+\r\n/).find(x => /^Content-Type: text\/plain/im.test(x)) ?? raw; const t = p.slice(p.indexOf('\r\n\r\n') + 4); return /base64/i.test(p) ? Buffer.from(t.replace(/\s/g, ''), 'base64').toString('utf8') : t.replace(/=\r\n/g, '').replace(/((?:=[0-9A-F]{2})+)/g, x => Buffer.from(x.replace(/=/g, ''), 'hex').toString('utf8')); };
  
  const PW = 'Sup3rSecret!23-send';
  const O = (await api('auth.php', { action: 'bootstrap', email: 'owner@send.test', password: PW, name: 'Install Owner' })).token;
  const business = async (email, name, website = '') => {
    await api('auth.php', { action: 'register', email, password: PW, name: 'Dana Hill', businessName: name });
    const l = await api('auth.php', { action: 'login', email, password: PW }), u = { T: l.token, A: l.user.accountId, email };
    await sql('UPDATE crm_users SET email_verified_at = ? WHERE email = ?', ago(1), email);
    const pf = await api('projects.php', { action: 'save_portfolio', token: u.T, accountId: u.A, name, source: 'manual', profile: { companyName: name, description: 'Services sterilisers for dental practices.', offer: 'Steriliser servicing', website } });
    const pj = await api('projects.php', { action: 'save_project', token: u.T, accountId: u.A, name, kind: 'leadgen', portfolioId: pf.id, objective: 'Find dental practices', brief: { version: 1, prompt: '', plannerChannels: [] } });
    if (!pj.id) throw new Error(`no business: ${JSON.stringify([pf, pj])}`);
    return { ...u, P: pj.id };
  };
  const camp = (who, action, more = {}) => api('client-campaign.php', { token: who.T, accountId: who.A, projectId: who.P, action, ...more });
  const sending = (who, action, more = {}) => api('client-sending.php', { token: who.T, accountId: who.A, projectId: who.P, action, ...more });
  const netw = (action, more = {}, token = O) => api('send-network.php', { token, action, ...more });
  /** A campaign of their own list, approved to the last one. */
  const list = async (who, name, people) => {
    const r = await camp(who, 'import', { name, rows: people.map(e => ({ email: e, company: `${e.split('@')[1].split('.')[0]} Dental` })) });
    const id = r.campaign.id;
    await camp(who, 'save', { id, brief: { offer: 'A yearly steriliser service', problem: 'They must service one every year.' } });
    for (let i = 0; i < 30; i++) { const s = await camp(who, 'step', { id }); if (!s.campaign?.job || s.campaign.failed) break; }
    const p = await camp(who, 'people', { id, stage: 'waiting' });
    await camp(who, 'approve', { id, all: true, before: p.last, expect: p.total });
    return id;
  };
  const mails = (id, where = '1=1') => sql(`SELECT * FROM crm_client_mails WHERE campaign_id = ? AND ${where} ORDER BY created_at, id`, id);
  const writeAll = async (who, id) => { let r; for (let i = 0; i < 12; i++) { r = await sending(who, 'write', { id }); if (!r.wrote) return r; } return r; };
  const HOW = { from: 'Dana Hill', address: '4 Mill Lane, Leeds LS1 4DT, United Kingdom', zone: 'Europe/London', perDay: 100 };
  const SERVER = { host: 'localhost', port: 1025, username: 'pc', password: KEY, spf: 'include:spf.mailer.example', allowed: true, seeds: '' };
  
  /* ── The network, and its mailboxes past their warm-up ── */
  const network = async () => {
    await api('hosted-mail.php', { action: 'save_config', token: O, cfToken: 'cf-good', cfAccountId: 'a'.repeat(32), workerName: 'crmpro' });
    await netw('server', { server: SERVER });
    for (const domain of ['outreach-one.com', 'outreach-two.com']) await netw('domain', { domain });
    for (const d of (await netw('get')).network.domains) await netw('boxes', { id: d.id, names: 'dana, sam' });
  };
  const grownUp = async () => {
    await sql('UPDATE crm_send_mailboxes SET warm_from = ?', ago(24 * 60));
    for (const b of await sql('SELECT id FROM crm_send_mailboxes')) for (let i = 0; i < 3; i++) await sql("INSERT INTO crm_send_warm (id, from_id, to_id, to_email, message_id, subject, sent_at, arrived_at, auth) VALUES (?, ?, 'x', 'x@x.test', ?, 'x', ?, ?, 'pass')", `w-${b.id}-${i}`, b.id, `m-${b.id}-${i}`, ago(900), ago(900));
  };

  /* ── In a browser ── */
  let br;
  const browser = async () => {
    const pw = createRequire(path.join(process.env.PC_PW ?? '/opt/node22/lib/node_modules', 'x.js'))('playwright');
    br = await pw.chromium.launch(process.env.PC_CHROME ? { executablePath: process.env.PC_CHROME } : {});
    return br;
  };
  const shots = process.env.SHOTS; if (shots) fs.mkdirSync(shots, { recursive: true });
  const open = async (w, email) => {
    const ctx = await br.newContext({ viewport: { width: w, height: w < 800 ? 844 : 800 }, timezoneId: 'Europe/London' });
    const p = await ctx.newPage(); p.setDefaultTimeout(30_000);
    const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.goto(`${B}/login`, { waitUntil: 'domcontentloaded' });
    await p.getByLabel('Email or username').fill(email); await p.getByLabel('Password', { exact: true }).fill(PW);
    await p.getByRole('button', { name: /^(Log|Sign) in$/i }).first().click();
    await p.waitForURL(u => !/login/.test(u.pathname));
    const fits = async name => {
      const r = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth,
        small: [...document.querySelectorAll('.fd-page button, .fd-page select, .fd-page input:not([type=radio]):not([type=checkbox])')].filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 30).map(e => e.textContent || e.placeholder) }));
      ok(`${w}: ${name} fits`, r.over <= 0 && !r.small.length, r);
      if (shots) await p.screenshot({ path: `${shots}/${o.name.slice(0, 2)}-${name.replace(/\W+/g, '-')}-${w}.png`, fullPage: true });
    };
    return { ctx, p, errs, fits,
      /* Quiet first: wrangler's local proxy quits altogether when a page is left in the middle of a request. */
      to: async path => { await p.waitForLoadState('networkidle').catch(() => {}); await sleep(400); await p.waitForLoadState('networkidle').catch(() => {}); await p.goto(`${B}${path}`, { waitUntil: 'domcontentloaded' }); } };
  };

  /** The count, and what the Worker complained about when something failed. */
  const end = () => {
    console.log(`\n${pass} passed, ${fail} failed`);
    if (fail) console.log(wlog.split('\n').filter(l => /error|exception/i.test(l)).slice(-12).join('\n'));
    stop(); process.exit(fail ? 1 : 0);
  };
  return { O, B, M, W, PW, KEY, ok, sleep, MINE, dns, routed, rules, asked, post, api, sql, ago, minute, turn, arrives, head, plain, business, camp, sending, netw, list, mails, writeAll, HOW, SERVER, network, grownUp, browser, open, end };
}
