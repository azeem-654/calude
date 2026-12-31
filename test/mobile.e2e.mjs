/**
 * The phone layout after the 2026-12-03 mobile audit
 * (docs/audit/2026-12-03-mobile-audit-results.md on local/results), driven
 * in the real app as the install owner and as a customer at 360, 375, 390,
 * 412, 768 (phone layout), 1024 and 1280 (desktop):
 *
 *  - a fresh password sign-in gets its HttpOnly cookie and survives a reload;
 *  - no sideways scroll, the bar present and the header's corner on screen on
 *    ten screens, with the top bar's badges lit (a visitor waiting, overdue
 *    deal tasks, unread notifications — seeded in 2b); Notifications and the
 *    account whole on screen, and what left the bar in Menu → At a glance;
 *  - Menu: Help and live chat, AI Prospecting, nothing twice, owner-only rows
 *    for the owner only; the owner's and the customer's bars;
 *  - Contacts as cards, delete asks first, the contact panel's Close on screen
 *    and labelled, the bar out of the way, phone Back closing it;
 *  - Add Contact reachable, campaigns' tabs/stats/Create on screen, Deals'
 *    stats two across and a ⋯ on a touch screen, the Inbox list → message;
 *  - dark mode counter-inverts a canvas.
 *
 *   VITE_BASE=/ npm run build
 *   npm run test:mobile      (self-contained: wrangler :8951, fresh D1 in .wrangler-mobile)
 *   SHOTS=dir npm run test:mobile   also writes screenshots there
 */
import fs from 'node:fs';
import { execSync, spawn } from 'node:child_process';
import pw from '/opt/node22/lib/node_modules/playwright/index.js';

import path from 'node:path';
const PORT = Number(process.env.PORT ?? 8951), B = `http://localhost:${PORT}`;
if (!fs.existsSync('dist/index.html')) { console.log('Build first: VITE_BASE=/ npm run build'); process.exit(2); }
const persist = path.resolve('.wrangler-mobile');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? '  ✓' : '  ✗'} ${n}${c ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`.slice(0, 500)}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const fresh = !process.env.REUSE;
if (fresh) {
  fs.rmSync(persist, { recursive: true, force: true });
  execSync(`npx wrangler d1 migrations apply crmpro --local --persist-to ${persist}`, { stdio: 'ignore', env: { ...process.env, CI: '1' } });
}
const wr = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--inspector-port', '9351', '--persist-to', persist, '--var', `APP_ORIGIN:${B}`], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let wlog = ''; wr.stdout.on('data', c => { wlog += c; }); wr.stderr.on('data', c => { wlog += c; });
const stop = () => { try { process.kill(-wr.pid, 'SIGTERM'); } catch { /* */ } };
process.on('exit', stop);
for (let i = 0; i < 90; i++) { try { const r = await fetch(`${B}/api/data.php`, { method: 'POST', body: '{"action":"ping"}' }); if (r.ok) break; } catch { /* */ } await sleep(1000); }
let ipN = 1;
const api = (p, body) => fetch(`${B}/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.7.1.${ipN++ % 250}` }, body: JSON.stringify(body) }).then(r => r.json().catch(() => ({})));

const OWNER = { email: 'owner@mobile.test', pw: 'Tq9!vX2#pLm7wZ-mob', name: 'Owner Person' };
const CUST = { email: 'cust@mobile.test', pw: 'Another-horse-7-ferns', name: 'Cara Customer', biz: 'Cara Plumbing' };
if (fresh) {
  await api('auth.php', { action: 'bootstrap', email: OWNER.email, password: OWNER.pw, name: OWNER.name });
  await api('auth.php', { action: 'register', email: CUST.email, password: CUST.pw, name: CUST.name, businessName: CUST.biz });
}

const br = await pw.chromium.launch();
const errs = [];
async function signIn(who, viewport, isMobile) {
  const ctx = await br.newContext({ viewport, isMobile, hasTouch: isMobile, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { try { localStorage.setItem('pc_classic_layout', '1'); } catch { /* a sandboxed frame */ } }); // the layout these screens are in (services/clientFinder.ts)
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push(`${who.email} ${viewport.width}: ${String(e).slice(0, 200)}`));
  await page.goto(`${B}/login`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email or username').fill(who.email, { timeout: 10000 });
  await page.getByLabel('Password', { exact: true }).fill(who.pw);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForTimeout(3000);
  return { ctx, page };
}
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const go = async (page, path) => { await page.goto(`${B}${path}`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2200); };
const barShown = page => page.evaluate(() => { const b = document.querySelector('.pm-tabs'); return !!b && getComputedStyle(b).display !== 'none'; });

/* ── 1. A fresh password sign-in gets its cookie ── */
console.log('\nSign-in cookie');
{
  const { ctx, page } = await signIn(CUST, { width: 390, height: 844 }, true);
  const ck = (await ctx.cookies()).find(c => c.name === 'pc_session');
  ok('a fresh password sign-in sets pc_session (HttpOnly, Lax)', !!ck && ck.httpOnly && ck.sameSite === 'Lax', ck);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('crm_session') || 'null')?.token);
  ok('the page keeps the placeholder, not the token', stored === 'cookie', stored);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(1500);
  ok('after a reload it is still signed in (not "Your session ended")', !/\/login/.test(page.url()) && !(await page.locator('text=Your session ended').count()), page.url());
  await ctx.close();
}

/* ── 2. Seed a few contacts and a deal as each person, through the real dialogs ── */
async function seed(who) {
  const { ctx, page } = await signIn(who, { width: 1280, height: 900 }, false);
  await go(page, '/contacts');
  for (const n of ['TEST Alpha Person', 'TEST Bravo Longname Withaveryverylongsurname', 'TEST Charlie']) {
    await page.getByRole('button', { name: 'Add Contact' }).first().click();
    /* The quick Add customer form first (name, email, phone); the company is under Advanced options. */
    await page.locator('#qc-name').fill(n);
    await page.locator('#qc-email').fill(`${n.split(' ')[1].toLowerCase()}@example.com`);
    await page.locator('#qc-phone').fill('+1 555 010 2030');
    await page.getByRole('button', { name: /Advanced options/ }).click();
    await page.getByPlaceholder('Acme Inc.').fill('TEST Company, With A Comma And A Long Name Inc');
    await page.locator('form button[type="submit"]').click();
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(3500); // let the save reach the server
  await ctx.close();
}
if (fresh) { await seed(OWNER); await seed(CUST); }

/* ── 2b. The top bar's badges lit, as on the owner's own phone (2026-12-04:
      71 tasks, a visitor waiting, 60 unread — the corner ran to 415px on a
      360px screen and this check, with nothing lit, never saw it). A live
      widget with no assistant, so a visitor's message waits for a person
      (as test/chatLive.e2e.mjs); a deal with overdue and due-today tasks, put
      straight into the workspace's pipelines; those tasks raise the daily
      "Deal tasks" notification, which is the unread bell. ── */
async function seedBadges(who) {
  const { ctx, page } = await signIn(who, { width: 1280, height: 900 }, false);
  await go(page, '/pipelines');
  await page.waitForLoadState('networkidle').catch(() => {});
  const r = await page.evaluate(async () => {
    const accountId = localStorage.getItem('crm_active_account');
    const post = (p, b) => fetch(`/api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'cookie', accountId, ...b }) }).then(x => x.json());
    const w = await post('engagement.php', { action: 'save_widget', record: { name: 'TEST phone badges', features: ['chat'], status: 'live' } });
    const key = w.item?.public_key;
    const st = key ? await post('engage.php', { action: 'start', widgetKey: key, context: { page: location.origin + '/' } }) : {};
    const said = st.conversationId ? await post('engage.php', { action: 'send', conversationId: st.conversationId, visitorKey: st.visitorKey, message: 'TEST hello, is anybody there?' }) : {};
    let pipes = [];
    for (let i = 0; i < 6 && !pipes.length; i++) {
      const got = await post('data.php', { action: 'get', key: 'crm_pipelines' });
      try { pipes = JSON.parse(got.value || '[]'); } catch { pipes = []; }
      if (!pipes.length) await new Promise(res => setTimeout(res, 1500));
    }
    const stage = pipes[0]?.stages?.[0];
    if (!stage) return { key, said: !!said.success, tasks: false };
    const day = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const now = new Date().toISOString();
    stage.deals = [...(stage.deals ?? []), {
      id: `deal-test-badges-${Date.now()}`, title: 'TEST badges deal', contactId: '', contactName: '', value: 0, stage: stage.id,
      probability: 10, expectedClose: day(14), assignedTo: '', createdAt: now, status: 'active',
      subtasks: [
        { id: 'st-o1', title: 'TEST overdue call', done: false, dueDate: day(-3), createdAt: now },
        { id: 'st-o2', title: 'TEST overdue quote', done: false, dueDate: day(-1), createdAt: now },
        { id: 'st-t1', title: 'TEST due today', done: false, dueDate: day(0), createdAt: now },
      ],
    }];
    const put = await post('data.php', { action: 'put', key: 'crm_pipelines', value: JSON.stringify(pipes) });
    return { key, said: !!said.success, tasks: !!put.success };
  });
  ok(`${who === OWNER ? 'owner' : 'customer'}: seeded a visitor waiting and overdue deal tasks`, !!r.key && r.said && r.tasks, r);
  await ctx.close();
}
if (fresh) { await seedBadges(OWNER); await seedBadges(CUST); }

/* ── 3. Every width, as both ── */
const WIDTHS = [[360, 740], [375, 667], [390, 844], [412, 915], [768, 1024], [1024, 768], [1280, 900]];
const SCREENS = ['/', '/contacts', '/pipelines', '/marketing', '/conversations', '/social-creator', '/calendar', '/engagement', '/settings?tab=profile', '/analytics'];
for (const who of [OWNER, CUST]) {
  const isOwner = who === OWNER;
  for (const [w, h] of WIDTHS) {
    const phone = w <= 820;
    console.log(`\n${isOwner ? 'Owner' : 'Customer'} at ${w}×${h}`);
    const { ctx, page } = await signIn(who, { width: w, height: h }, phone && w < 768);
    const pcm = await page.evaluate(() => document.documentElement.classList.contains('pc-mobile'));
    ok(`${phone ? 'phone' : 'desktop'} layout`, pcm === phone, { pcm });
    const bad = [];
    for (const s of SCREENS) {
      await go(page, s);
      const o = await overflow(page);
      if (o > 0) bad.push(`${s} overflow ${o}`);
      if (phone && !(await barShown(page))) bad.push(`${s} bar hidden with no dialog`);
      if (phone) {
        const corner = await page.evaluate(() => document.querySelector('.app-header .nav-corner')?.getBoundingClientRect().right ?? 0);
        if (corner > w + 0.5) bad.push(`${s} header corner at ${corner}`);
      }
    }
    ok(`no sideways scroll, bar present, header corner on screen on ${SCREENS.length} screens`, bad.length === 0, bad);

    /* The seeded badges are lit (else the checks above prove nothing), and
       Notifications and the account stay whole on screen. */
    await go(page, '/');
    await page.waitForTimeout(1500);
    const bell = await page.locator('.app-header button[aria-label^="Notifications"]').first();
    const bellLabel = await bell.getAttribute('aria-label').catch(() => '');
    ok('the bell has unread notifications', /unread/.test(bellLabel ?? ''), bellLabel);
    if (!phone) {
      ok('desktop: the support and task badges are lit in the top bar',
        await page.getByTestId('support-badge').isVisible().catch(() => false)
        && await page.locator('.app-header button[aria-label*="deal tasks to do"]').first().isVisible().catch(() => false));
    } else {
      const whole = await page.evaluate(W => ['button[aria-label^="Notifications"]', 'button[aria-label="Your account and security"]']
        .map(q => document.querySelector(`.app-header ${q}`)?.getBoundingClientRect())
        .map(r => !!r && r.width > 0 && r.left >= 0 && r.right <= W), w);
      ok('Notifications and the account are whole on screen', whole.every(Boolean), whole);
      await page.locator('.app-header button[aria-label^="Notifications"]').first().click();
      ok('…and the bell opens', await page.getByRole('menu', { name: 'Notifications' }).isVisible().catch(() => false));
      await page.locator('.app-header button[aria-label^="Notifications"]').first().click();
      ok('the top bar carries no task, booking, support or cloud badge on a phone',
        (await page.locator('.app-header .nav-glance').evaluateAll(es => es.filter(e => e.getBoundingClientRect().width > 0 || getComputedStyle(e).display !== 'none').length)) === 0);
    }

    if (phone) {
      /* Menu */
      await go(page, '/');
      await page.getByTestId('tab-menu').click(); await page.waitForTimeout(400);
      const rows = await page.locator('[data-testid="menu-sheet"] .pm-row').allInnerTexts();
      const labels = rows.map(r => r.split('\n')[0].trim());
      const dup = labels.filter((l, i) => labels.indexOf(l) !== i);
      ok('Menu: Help and live chat, AI Prospecting, no duplicates', labels.includes('Help and live chat') && labels.includes('AI Prospecting') && dup.length === 0, { dup, labels });
      const ownerOnly = ['Problem fixes', 'Sign-ups & trials', 'Lead library', 'Industry snapshots', 'Content review', 'Medical billing', 'Growth service'];
      if (isOwner) ok('owner Menu opens on Supporting your customers', (await page.locator('[data-testid="menu-owner-support"]').count()) === 1);
      else ok('customer Menu has no owner-only rows', !labels.some(l => ownerOnly.includes(l)) && !(await page.locator('[data-testid="menu-owner-support"]').count()), labels);
      /* What left the top bar is in Menu, so nothing became unreachable. */
      ok('Menu → At a glance: deal tasks and the cloud', await page.getByTestId('glance-tasks').isVisible() && await page.getByTestId('glance-cloud').isVisible());
      if (isOwner) ok('…the owner\'s waiting visitor is on the Support tab', /waiting/.test(await page.getByTestId('tab-support').innerText().catch(() => '')) || /waiting/.test((await page.locator('.pm-tabs .pm-sr').allInnerTexts()).join(' ')));
      else ok('…the customer\'s waiting visitor is a row', await page.getByTestId('glance-support').isVisible());
      const sheetW = await page.locator('[data-testid="menu-sheet"]').evaluate(e => e.getBoundingClientRect().width);
      ok('Menu sheet no wider than 620', sheetW <= 620.5, sheetW);
      if (w === 390) if (SHOTS) await page.screenshot({ path: `${SHOTS}/${isOwner ? 'o' : 'c'}-menu-${w}.png` });
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      const tabs = await page.locator('.pm-tabs .pm-sr').allInnerTexts();
      ok(`bar is ${isOwner ? 'Home, Support, Contacts' : 'Home, Contacts, Deals'}, Menu`, isOwner ? /^Home/.test(tabs[0]) && /^Support/.test(tabs[1]) && /^Contacts/.test(tabs[2]) : tabs[0] === 'Home' && tabs[1] === 'Contacts' && tabs[2] === 'Deals', tabs);

      /* A screen's title sits centred over its subtitle (#12) */
      await go(page, '/marketing');
      const th = await page.evaluate(() => { const h = document.querySelector('.pg-head h1'), p = document.querySelector('.pg-head p'); const a = h.getBoundingClientRect(), b = p.getBoundingClientRect(); return Math.abs((a.left + a.right) / 2 - (b.left + b.right) / 2); });
      ok('title and subtitle share one centre', th < 30, th);

      /* Contacts: cards, the panel, Back, delete asks */
      await go(page, '/');
      await go(page, '/contacts');
      const cards = await page.locator('[data-testid="contacts-cards"] [data-testid="contact-row"]').count();
      ok('Contacts is a card list', cards >= 3 && (await page.locator('[data-testid="contacts-scroll"]').count()) === 0, cards);
      const firstRowY = await page.locator('[data-testid="contact-row"]').first().evaluate(e => e.getBoundingClientRect().top);
      ok('the first contact is on the first screen', firstRowY < h - 100, firstRowY);
      const actionsIn = await page.locator('[data-testid="contact-row"]').first().locator('button[aria-label^="Delete"]').evaluate((e, W) => { const r = e.getBoundingClientRect(); return r.right <= W && r.width >= 40; }, w);
      ok('each card\'s delete is on screen and ≥40px', actionsIn);
      await page.locator('[data-testid="contact-row"]').first().locator('button[aria-label^="Delete"]').click(); await page.waitForTimeout(300);
      const asked = await page.getByRole('button', { name: 'Delete contact' }).count();
      ok('delete asks first', asked === 1);
      if (asked) { await page.getByRole('button', { name: 'Cancel' }).click(); await page.waitForTimeout(300); }
      ok('…and Cancel keeps the contact', (await page.locator('[data-testid="contact-row"]').count()) === cards);
      if (w === 390) if (SHOTS) await page.screenshot({ path: `${SHOTS}/${isOwner ? 'o' : 'c'}-contacts-${w}.png` });

      await page.locator('[data-testid="contact-row"]').nth(1).locator('button[aria-label^="Open"]').click(); await page.waitForTimeout(600);
      const close = await page.getByTestId('contact-close').evaluate((e, W) => { const r = e.getBoundingClientRect(); return { right: r.right, h: r.height, label: e.getAttribute('aria-label'), text: e.textContent }; }, w);
      ok('the panel\'s Close is on screen, labelled, ≥40px', close.right <= w && close.h >= 40 && close.label === 'Close contact' && /Close/.test(close.text), close);
      ok('the bar steps aside while the panel is open', !(await barShown(page)));
      const foot = await page.locator('.cp-foot').evaluate(e => { const b = [...e.querySelectorAll('button')].map(x => x.getBoundingClientRect()); return { bottom: Math.max(...b.map(r => r.bottom)), right: Math.max(...b.map(r => r.right)) }; });
      ok('Delete / Email / Task / Note all on screen', foot.bottom <= h && foot.right <= w, foot);
      const panel = page.getByTestId('contact-panel');
      const one = await panel.evaluate(e => ({ scrolls: e.scrollHeight > e.clientHeight, overflowY: getComputedStyle(e).overflowY }));
      ok('the panel scrolls as one page', one.overflowY === 'auto', one);
      await page.getByRole('tab', { name: /^Email/ }).click(); await page.waitForTimeout(300);
      const tabIn = await page.getByRole('tab', { name: /^Email/ }).evaluate((e, W) => e.getBoundingClientRect().right <= W, w);
      ok('picking a tab off the side brings it into view', tabIn);
      await page.getByRole('tab', { name: 'Overview' }).click(); await page.waitForTimeout(300);
      await panel.evaluate(e => { e.scrollTop = 500; }); await page.waitForTimeout(200);
      const addr = await page.getByText('Contact Information').evaluate(e => e.getBoundingClientRect().top).catch(() => -1);
      ok('Contact Information reachable by scrolling', addr > 0 && addr < h, addr);
      if (w === 375 || w === 390) if (SHOTS) await page.screenshot({ path: `${SHOTS}/${isOwner ? 'o' : 'c'}-contact-${w}.png` });
      const ow = await overflow(page);
      ok('no sideways scroll with the panel open', ow === 0, ow);
      await page.goBack(); await page.waitForTimeout(600);
      ok('phone Back closes the panel and stays on Contacts', (await page.getByTestId('contact-panel').count()) === 0 && /\/contacts/.test(page.url()), page.url());
      ok('…and the bar is back', await barShown(page));
      await page.locator('[data-testid="contact-row"]').first().locator('button[aria-label^="Open"]').click(); await page.waitForTimeout(500);
      await page.getByTestId('contact-close').click(); await page.waitForTimeout(600);
      ok('Close closes it', (await page.getByTestId('contact-panel').count()) === 0);
      await page.goBack(); await page.waitForTimeout(1200);
      ok('…and the next Back leaves Contacts (no dead entry left)', !/\/contacts/.test(page.url()), page.url());

      /* Add Contact dialog over the bar */
      await go(page, '/contacts');
      await page.getByRole('button', { name: 'Add contact' }).first().click(); await page.waitForTimeout(500);
      ok('the bar steps aside for the Add Contact dialog', !(await barShown(page)));
      const sub = await page.locator('form button[type="submit"]').evaluate((e, W) => {
        e.scrollIntoView({ block: 'nearest' });
        const r = e.getBoundingClientRect(), box = e.closest('form').parentElement.getBoundingClientRect();
        const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        return { reach: !!hit && e.contains(hit), dialogW: box.width, W };
      }, w);
      ok('Add Contact\'s button can be reached and tapped, dialog inside the screen', sub.reach && sub.dialogW <= w, sub);
      await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'Cancel' }).click().catch(() => {}); await page.waitForTimeout(400);

      /* Email campaigns */
      await go(page, '/marketing');
      const mk = await page.evaluate(W => {
        const t = [...document.querySelectorAll('.mkt-tab')].map(b => b.textContent.trim());
        const create = [...document.querySelectorAll('button')].find(b => /Create Campaign/.test(b.textContent));
        const cards = document.querySelector('.mkt-stats')?.children.length ?? 0;
        const cardsRight = Math.max(...[...(document.querySelector('.mkt-stats')?.children ?? [])].map(c => c.getBoundingClientRect().right));
        return { tabs: t, create: create ? create.getBoundingClientRect().right <= W : false, cards, cardsRight, tabsScroll: getComputedStyle(document.querySelector('.mkt-tabs')).overflowX };
      }, w);
      ok('campaigns: every tab reachable, all four stats and Create Campaign on screen', mk.tabs.some(t => /Import a list/.test(t)) && mk.tabs.some(t => /Automations/.test(t)) && mk.create && mk.cards === 4 && mk.cardsRight <= w && mk.tabsScroll === 'auto', mk);
      if (w === 390) if (SHOTS) await page.screenshot({ path: `${SHOTS}/${isOwner ? 'o' : 'c'}-marketing-${w}.png` });

      /* Deals */
      await go(page, '/pipelines');
      const st = await page.evaluate(() => { const g = document.querySelector('.dl-stats'); return g ? getComputedStyle(g).gridTemplateColumns.split(' ').length : 0; });
      ok('Deals stats two across', st === 2, st);
      if (w === 390) if (SHOTS) await page.screenshot({ path: `${SHOTS}/${isOwner ? 'o' : 'c'}-deals-${w}.png` });

      /* Inbox: one chat thread, so the list → message flow can be walked */
      await page.evaluate(() => localStorage.setItem('crm_conversations', JSON.stringify([{ id: 'cv-test-1', contactId: '', contactName: 'TEST Chat Person', channel: 'chat', lastMessage: 'Hello there', lastMessageTime: new Date().toISOString(), unread: 1, status: 'open', messages: [{ id: 'm1', content: 'Hello there, TEST message', sender: 'contact', timestamp: new Date().toISOString(), type: 'text' }] }])));
      await go(page, '/conversations');
      const chatRail = page.getByRole('button', { name: /Chat & SMS/ });
      if (await chatRail.count()) {
        await chatRail.click(); await page.waitForTimeout(300);
        await page.getByText('TEST Chat Person').first().click(); await page.waitForTimeout(400);
        const v = await page.evaluate(() => ({ view: document.querySelector('.ib-panes')?.getAttribute('data-view'), list: getComputedStyle(document.querySelector('.ib-list')).display }));
        ok('Inbox: opening a thread shows only the message', v.view === 'read' && v.list === 'none', v);
        if (w === 390) if (SHOTS) await page.screenshot({ path: `${SHOTS}/${isOwner ? 'o' : 'c'}-inbox-read-${w}.png` });
        await page.goBack(); await page.waitForTimeout(500);
        const v2 = await page.evaluate(() => document.querySelector('.ib-panes')?.getAttribute('data-view'));
        ok('…and Back returns to the list', v2 === 'list' && /\/conversations/.test(page.url()), { v2, url: page.url() });
      } else ok('Inbox: a seeded chat thread to open', false, 'no Chat & SMS rail');
      await go(page, '/conversations');
      const ib = await page.evaluate(() => { const p = document.querySelector('.ib-panes'); const r = document.querySelector('.ib-read'); return { view: p?.getAttribute('data-view'), readHidden: r ? getComputedStyle(r).display === 'none' : null }; });
      ok('Inbox shows the list first', ib.view === null || ib.view === undefined ? true : ib.view === 'list' && ib.readHidden, ib);
      if (w === 390) if (SHOTS) await page.screenshot({ path: `${SHOTS}/${isOwner ? 'o' : 'c'}-inbox-${w}.png` });

      /* Header + menu */
      await go(page, '/');
      await page.locator('.nav-plus').click(); await page.waitForTimeout(300);
      const pm = await page.locator('.nav-plus-menu').evaluate((e, W) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, W }; }, w).catch(() => null);
      ok('+ menu opens inside the screen', !!pm && pm.left >= 0 && pm.right <= w, pm);
      await page.keyboard.press('Escape');
    } else {
      ok('no bottom bar', (await page.locator('.pm-tabs').count()) === 0);
      await go(page, '/contacts');
      ok('desktop keeps the table', (await page.locator('[data-testid="contacts-scroll"]').count()) === 1);
      await page.locator('[data-testid="contact-row"]').first().click(); await page.waitForTimeout(500);
      ok('desktop panel opens with a labelled close', (await page.getByRole('button', { name: 'Close contact' }).count()) === 1);
      await page.getByRole('button', { name: 'Close contact' }).click(); await page.waitForTimeout(300);
      await go(page, '/pipelines');
      const vis = await page.locator('.card-more').first().evaluate(e => getComputedStyle(e).display).catch(() => 'none');
      ok('desktop deal cards have no ⋯ (hover shows the actions)', vis === 'none', vis);
    }
    await ctx.close();
  }
}

/* ── 4. Dark mode keeps pictures the right way round ── */
console.log('\nDark mode');
{
  const { ctx, page } = await signIn(OWNER, { width: 412, height: 915 }, true);
  await page.evaluate(() => localStorage.setItem('crm_theme', 'dark'));
  await go(page, '/social-creator');
  await page.waitForTimeout(2500);
  const f = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    return { dark: document.documentElement.getAttribute('data-theme'), canvas: c ? getComputedStyle(c).filter : 'no canvas' };
  });
  ok('a canvas is counter-inverted in dark mode', f.dark === 'dark' && /invert/.test(f.canvas), f);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/dark-graphics-412.png` });
  await ctx.close();
}

/* ── 5. Deals ⋯ on a touch screen, with a deal ── */
console.log('\nDeal card on touch');
{
  const { ctx, page } = await signIn(CUST, { width: 412, height: 915 }, true);
  await go(page, '/pipelines');
  const nd = page.getByRole('button', { name: /add deal|new deal/i }).first();
  if (await nd.count()) {
    await nd.click(); await page.waitForTimeout(500);
    ok('the bar steps aside for New Deal', !(await barShown(page)));
    const t = page.locator('input').filter({ hasText: '' }).first();
    await page.getByPlaceholder('Enter deal title').fill('TEST touch deal').catch(() => {});
    await page.getByRole('button', { name: /Create Deal/ }).click().catch(() => {});
    await page.waitForTimeout(800);
  }
  const more = page.locator('.card-more').first();
  if (await more.count()) {
    ok('⋯ shows on a touch screen', await more.isVisible());
    await more.click(); await page.waitForTimeout(200);
    ok('…and opens Won / Lost / Edit / Delete', await page.getByRole('button', { name: 'Mark won' }).first().isVisible() && await page.getByRole('button', { name: 'Delete deal' }).first().isVisible());
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/deal-more-412.png` });
  } else ok('a deal card to check', false, 'no deal card rendered');
  await ctx.close();
}

/* ── 6. The audit's polish rows ── */
console.log('\nPolish rows');
{
  const { ctx, page } = await signIn(CUST, { width: 390, height: 844 }, true);
  const small = (sel) => page.evaluate(s => [...document.querySelectorAll(s)].filter(b => { const r = b.getBoundingClientRect(); return r.width && r.height && r.height < 39.5; }).map(b => `${(b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 30)} ${Math.round(b.getBoundingClientRect().height)}`), sel);

  // Header: every control in the corner a finger can hit (#21).
  await go(page, '/');
  const hdr = await small('.app-header .nav-corner button, .app-header .nav-corner a, .app-header .nav-logo');
  ok('header corner controls are at least 40px tall', hdr.length === 0, hdr);

  // Deals: a stage switcher on a phone, and the deal panel's buttons work (#36, #39).
  await go(page, '/pipelines');
  const chips = page.locator('.dl-stage-nav > button');
  const n = await chips.count();
  ok('Deals shows a row of stages on a phone', n >= 2, n);
  if (n >= 3) {
    await chips.nth(2).click(); await page.waitForTimeout(700);
    ok('…and a stage scrolls the board to it', await chips.nth(2).getAttribute('aria-selected') === 'true' && await page.locator('.dl-board').evaluate(b => b.scrollLeft > 0));
  }
  const colW = await page.locator('.dl-col').first().evaluate(c => c.getBoundingClientRect().width).catch(() => 0);
  ok('one stage fills most of the phone', colW > 300, colW);
  await chips.nth(0).click().catch(() => {}); await page.waitForTimeout(500);
  const card = page.getByText('TEST touch deal').first();
  if (await card.count()) {
    await card.click(); await page.waitForTimeout(500);
    ok('deal panel: no Share / More that did nothing', await page.getByTitle('Share', { exact: true }).count() === 0 && await page.getByTitle('More', { exact: true }).count() === 0);
    const del = page.getByRole('button', { name: 'Delete deal' }).last();
    ok('deal panel: Delete is there and finger-sized', await del.isVisible() && (await del.boundingBox()).height >= 40);
    await page.getByRole('button', { name: 'Close' }).first().click().catch(() => {});
  } else ok('a deal to open', false, 'TEST touch deal not on the board');
  const pgOver = await overflow(page);
  ok('Deals: no sideways page scroll', pgOver <= 0, pgOver);

  // Customer Support: Live help says what it found, buttons finger-sized (#31, #32).
  await go(page, '/engagement?tab=live');
  await page.waitForTimeout(1500);
  ok('Live help is not left on "Loading…"', !(await page.getByText('Loading…', { exact: true }).count()));
  for (const tab of ['forms', 'widgets']) {
    await go(page, `/engagement?tab=${tab}`);
    const sm = await small('.eg-root button');
    ok(`Customer Support ${tab}: buttons at least 40px`, sm.length === 0, sm);
  }

  // Graphics: a page of templates, then "Show more"; titles not cut (#44).
  await go(page, '/social-creator');
  await page.waitForTimeout(1500);
  const cards = await page.locator('.dz-card').count();
  ok('Graphics: eight templates to start on a phone', cards > 0 && cards <= 8, cards);
  const moreBtn = page.getByTestId('templates-more');
  if (await moreBtn.count()) {
    await moreBtn.click(); await page.waitForTimeout(800);
    ok('…"Show more" adds the next ones', await page.locator('.dz-card').count() > cards);
  }
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  ok('Graphics page no longer ~25,000px tall', h < 15000, h);
  ok('template categories fade at the edge', await page.locator('.dz-cats').evaluate(e => getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage).then(m => !!m && m !== 'none'));

  // Video Studio's tab row says it scrolls (#43).
  await go(page, '/video-studio');
  await page.waitForTimeout(2500);
  const vs = page.locator('.vs-tabs').first();
  if (await vs.count()) ok('Video Studio tabs fade at the edge', await vs.evaluate(e => (getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage) !== 'none'));
  else ok('Video Studio tabs rendered', false);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/video-studio-390.png` });
  await ctx.close();
}

ok('no page errors', errs.length === 0, errs);
await br.close();
stop();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
