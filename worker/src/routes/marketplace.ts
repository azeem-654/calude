/**
 * /api/marketplace.php — the Marketplace monitor.
 *
 *   list    the account's listings, their last 30 checks, the business workspaces to file them under
 *   save    add or change one listing (address, name, your price, currency, business workspace)
 *   remove  delete one listing and its history
 *   check   read one listing's page now (at most once in ten minutes per listing)
 *
 * Signed in; the workspace a request names is checked with canAccess, every listing id is scoped
 * to that account, and a business workspace must be one of its own. An address must be https on a
 * marketplace in lib/marketCheck.ts MARKETS: the Worker reads nothing else. A refusal about a box
 * names it (`field`), so the page can light that box.
 */
import { body, fail, ok } from '../lib/http';
import { canAccess, userFromToken, type Env } from '../lib/db';
import { MARKETS, checkAndRecord, marketOf } from '../lib/marketCheck';

interface Body {
  token?: string; accountId?: string; action?: string; id?: string;
  listing?: { id?: string; url?: string; label?: string; projectId?: string; myPrice?: string | number; currency?: string };
}

const MAX_LISTINGS = 200;
const ID = /^ml-[A-Za-z0-9_-]{6,40}$/;
const CHECK_GAP_MS = 10 * 60_000;

export async function handleMarketplace(req: Request, env: Env): Promise<Response> {
  const d = await body<Body>(req);
  const user = await userFromToken(env.DB, d.token);
  if (!user) return fail('Sign in again — this needs a current session.', 401, { code: 'unauthorised' });
  const accountId = String(d.accountId ?? '').trim();
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(accountId)) return fail('A valid workspace is required.');
  if (!(await canAccess(env.DB, user, accountId))) return fail('That workspace is not yours.', 403);
  const action = d.action ?? 'list';

  if (action === 'list') {
    const [listings, checks, projects] = await Promise.all([
      env.DB.prepare(`SELECT id, project_id AS projectId, marketplace, url, label, my_price_cents AS myPriceCents, currency, status, seen_title AS seenTitle, seen_price_cents AS seenPriceCents, seen_currency AS seenCurrency, availability, note, checked_at AS checkedAt, created_at AS createdAt
                       FROM crm_market_listings WHERE account_id = ? ORDER BY created_at DESC LIMIT ?`).bind(accountId, MAX_LISTINGS).all(),
      env.DB.prepare(`SELECT listing_id AS listingId, at, status, price_cents AS priceCents FROM (
                        SELECT listing_id, at, status, price_cents, ROW_NUMBER() OVER (PARTITION BY listing_id ORDER BY at DESC) AS rn
                          FROM crm_market_checks WHERE account_id = ?) WHERE rn <= 30 ORDER BY at`).bind(accountId).all(),
      env.DB.prepare('SELECT id, name FROM crm_projects WHERE account_id = ? ORDER BY created_at LIMIT 400').bind(accountId).all(),
    ]);
    return ok({ listings: listings.results ?? [], checks: checks.results ?? [], projects: projects.results ?? [], markets: MARKETS.map(m => m.name) });
  }

  if (action === 'save') {
    const l = d.listing ?? {};
    const m = marketOf(String(l.url ?? ''));
    if (!m) return fail(`Paste the listing’s full https address on one of: ${MARKETS.map(x => x.name).join(', ')}.`, 200, { field: 'url' });
    const label = String(l.label ?? '').trim().slice(0, 120);
    const raw = String(l.myPrice ?? '').trim();
    const price = raw === '' ? 0 : Number(raw.replace(/,/g, ''));
    if (!Number.isFinite(price) || price < 0 || price > 10_000_000) return fail('Your price is a number, like 24.99 — or leave it empty.', 200, { field: 'myPrice' });
    const currency = String(l.currency ?? '').trim().toUpperCase();
    if (currency && !/^[A-Z]{3}$/.test(currency)) return fail('The currency is a three-letter code, like GBP or PKR.', 200, { field: 'currency' });
    const projectId = String(l.projectId ?? '').trim();
    if (projectId) {
      const own = await env.DB.prepare('SELECT 1 AS n FROM crm_projects WHERE id = ? AND account_id = ?').bind(projectId, accountId).first();
      if (!own) return fail('Pick one of your own business workspaces.', 200, { field: 'projectId' });
    }
    const now = new Date().toISOString();
    const id = String(l.id ?? '');
    if (id) {
      if (!ID.test(id)) return fail('That listing does not exist.');
      /* scoped to the account: an id from another workspace changes nothing */
      const r = await env.DB.prepare(`UPDATE crm_market_listings SET project_id = ?, marketplace = ?, url = ?, label = ?, my_price_cents = ?, currency = ?, updated_at = ?,
                                        status = CASE WHEN url <> ? THEN 'unchecked' ELSE status END, checked_at = CASE WHEN url <> ? THEN NULL ELSE checked_at END
                                      WHERE id = ? AND account_id = ?`)
        .bind(projectId, m.id, m.url.toString(), label, Math.round(price * 100), currency, now, m.url.toString(), m.url.toString(), id, accountId).run();
      if (!r.meta.changes) return fail('That listing does not exist.');
      return ok({ id });
    }
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM crm_market_listings WHERE account_id = ?').bind(accountId).first<{ n: number }>();
    if ((n?.n ?? 0) >= MAX_LISTINGS) return fail(`The monitor watches up to ${MAX_LISTINGS} listings; remove one to add another.`);
    const nid = `ml-${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    await env.DB.prepare(`INSERT INTO crm_market_listings (id, account_id, project_id, marketplace, url, label, my_price_cents, currency, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(nid, accountId, projectId, m.id, m.url.toString(), label, Math.round(price * 100), currency, now, now).run();
    /* read it straight away, so the customer sees what the monitor sees */
    const row = { id: nid, account_id: accountId, url: m.url.toString(), my_price_cents: Math.round(price * 100) };
    const first = await checkAndRecord(env, row).catch(() => null);
    return ok({ id: nid, check: first });
  }

  const id = String(d.id ?? '');
  if (!ID.test(id)) return fail('That listing does not exist.');
  const row = await env.DB.prepare('SELECT id, account_id, url, my_price_cents, checked_at FROM crm_market_listings WHERE id = ? AND account_id = ?')
    .bind(id, accountId).first<{ id: string; account_id: string; url: string; my_price_cents: number; checked_at: string | null }>();
  if (!row) return fail('That listing does not exist.');

  if (action === 'remove') {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM crm_market_checks WHERE listing_id = ? AND account_id = ?').bind(id, accountId),
      env.DB.prepare('DELETE FROM crm_market_listings WHERE id = ? AND account_id = ?').bind(id, accountId),
    ]);
    return ok();
  }

  if (action === 'check') {
    if (row.checked_at && Date.now() - Date.parse(row.checked_at) < CHECK_GAP_MS) {
      return fail('It was read in the last ten minutes; marketplaces refuse a page that is read too often. Try again shortly.');
    }
    const r = await checkAndRecord(env, row);
    return ok({ check: r });
  }

  return fail('Unknown action.');
}
