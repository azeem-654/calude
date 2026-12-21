/**
 * The Marketplace monitor's client: `POST /api/marketplace.php` (worker/src/routes/marketplace.ts).
 * Listings are the customer's own marketplace pages, read daily by the Worker; nothing here reads a
 * marketplace from the browser.
 */
import { sessionToken } from './auth';
import { getActiveAccountId } from './tenancy';
import { API_BASE } from './apiBase';

export type ListingStatus = 'unchecked' | 'live' | 'price_changed' | 'out_of_stock' | 'gone' | 'refused' | 'unreadable';

export interface MarketListing {
  id: string; projectId: string; marketplace: string; url: string; label: string;
  myPriceCents: number; currency: string; status: ListingStatus;
  seenTitle: string; seenPriceCents: number | null; seenCurrency: string; availability: string; note: string;
  checkedAt: string | null; createdAt: string;
}
export interface MarketCheck { listingId: string; at: string; status: ListingStatus; priceCents: number | null }
export interface MarketData { listings: MarketListing[]; checks: MarketCheck[]; projects: { id: string; name: string }[]; markets: string[] }
export interface MarketReply { success: boolean; message?: string; field?: string; id?: string }

async function call<T>(action: string, extra: Record<string, unknown> = {}): Promise<T & MarketReply> {
  const r = await fetch(`${API_BASE}/api/marketplace.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, token: sessionToken(), accountId: getActiveAccountId(), ...extra }),
  });
  try { return await r.json() as T & MarketReply; } catch { return { success: false, message: 'The monitor did not answer just now.' } as T & MarketReply; }
}

export const loadMarket = () => call<Partial<MarketData>>('list');
export const saveListing = (listing: { id?: string; url: string; label: string; myPrice: string; currency: string; projectId: string }) => call<object>('save', { listing });
export const removeListing = (id: string) => call<object>('remove', { id });
export const checkListingNow = (id: string) => call<object>('check', { id });
