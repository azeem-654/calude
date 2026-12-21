/**
 * The Marketplace monitor: the customer's own listings on Amazon, eBay, Etsy, Daraz, AutoTrader and
 * the rest, each read from its public page once a day by the Worker (lib/marketCheck.ts): live or
 * gone, the price the page shows against the price they set, in stock or not.
 *
 * What the page says is what was read. A marketplace that refused an automatic read is shown as
 * "Could not read today", never as a problem with the listing; a price is only shown when the page
 * gave one. `?listing=<id>` brings one listing to the top and opens its history (the sun
 * dashboard's live view links here).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Loader, Plus, RefreshCw, Store, Trash2 } from 'lucide-react';
import { checkListingNow, loadMarket, removeListing, saveListing, type MarketData, type MarketListing, type ListingStatus } from '../../services/marketplace';
import { askConfirm } from '../shared/ConfirmDialog';

const INK = '#17191c', MUTED = '#6b7480', LINE = '#e3e6eb';
const WORD: Record<ListingStatus, { text: string; color: string; bg: string }> = {
  live: { text: 'Live', color: '#047857', bg: '#ecfdf5' },
  price_changed: { text: 'Price differs', color: '#b45309', bg: '#fffbeb' },
  out_of_stock: { text: 'Out of stock', color: '#b45309', bg: '#fffbeb' },
  gone: { text: 'Gone', color: '#b91c1c', bg: '#fef2f2' },
  refused: { text: 'Could not read today', color: '#475569', bg: '#f1f5f9' },
  unreadable: { text: 'Could not read', color: '#475569', bg: '#f1f5f9' },
  unchecked: { text: 'Not read yet', color: '#475569', bg: '#f1f5f9' },
};
const money = (c: number | null, cur: string) => (c === null ? '—' : `${(c / 100).toFixed(2)}${cur ? ` ${cur}` : ''}`);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'not yet');
const EMPTY = { url: '', label: '', myPrice: '', currency: '', projectId: '' };

export default function MarketplaceMonitor() {
  const [data, setData] = useState<MarketData | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ ...EMPTY, id: '' });
  const [showForm, setShowForm] = useState(false);
  const [refusal, setRefusal] = useState<{ field?: string; message: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState<string | null>(() => new URLSearchParams(window.location.search).get('listing'));

  const refresh = useCallback(async () => {
    const r = await loadMarket();
    if (!r.success) { setError(r.message ?? 'Could not load your listings.'); return; }
    setError('');
    setData({ listings: r.listings ?? [], checks: r.checks ?? [], projects: r.projects ?? [], markets: r.markets ?? [] });
  }, []);
  useEffect(() => { const t = window.setTimeout(() => void refresh(), 0); return () => window.clearTimeout(t); }, [refresh]);

  const listings = useMemo(() => {
    const l = data?.listings ?? [];
    return open ? [...l.filter(x => x.id === open), ...l.filter(x => x.id !== open)] : l;
  }, [data, open]);
  const counts = useMemo(() => {
    const l = data?.listings ?? [];
    return { all: l.length, live: l.filter(x => x.status === 'live').length, attention: l.filter(x => x.status === 'price_changed' || x.status === 'out_of_stock' || x.status === 'gone').length, unread: l.filter(x => x.status === 'refused' || x.status === 'unreadable' || x.status === 'unchecked').length };
  }, [data]);
  const projectName = (id: string) => data?.projects.find(p => p.id === id)?.name ?? '';

  const submit = async () => {
    setBusy('save'); setRefusal(null);
    const r = await saveListing({ id: form.id || undefined, url: form.url, label: form.label, myPrice: form.myPrice, currency: form.currency, projectId: form.projectId });
    setBusy('');
    if (!r.success) { setRefusal({ field: r.field, message: r.message ?? 'That could not be saved.' }); return; }
    setForm({ ...EMPTY, id: '' }); setShowForm(false);
    if (r.id) setOpen(r.id);
    await refresh();
  };
  const edit = (l: MarketListing) => {
    setForm({ id: l.id, url: l.url, label: l.label, myPrice: l.myPriceCents ? (l.myPriceCents / 100).toFixed(2) : '', currency: l.currency, projectId: l.projectId });
    setRefusal(null); setShowForm(true);
  };
  const check = async (id: string) => {
    setBusy(id);
    const r = await checkListingNow(id);
    setBusy('');
    if (!r.success) setError(r.message ?? 'Could not read it just now.'); else { setError(''); await refresh(); }
  };
  const remove = async (l: MarketListing) => {
    if (!(await askConfirm({ title: 'Stop watching this listing?', message: 'Its history goes too. The listing itself on the marketplace is not touched.', confirmLabel: 'Stop watching', danger: true }))) return;
    await removeListing(l.id); await refresh();
  };

  const box = (field: keyof typeof EMPTY) => ({
    'data-field': field,
    'aria-invalid': refusal?.field === field || undefined,
    style: { width: '100%', padding: '10px 12px', borderRadius: 10, border: `1px solid ${refusal?.field === field ? '#ef4444' : LINE}`, fontSize: 14, background: '#fff', color: INK },
  });

  return (
    <div style={{ padding: 28, maxWidth: 1180, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
        <span style={{ width: 44, height: 44, borderRadius: 12, display: 'grid', placeItems: 'center', background: '#f4f5ff', color: '#4f46e5' }}><Store size={22} /></span>
        <div style={{ flex: '1 1 260px' }}>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: INK }}>Marketplace monitor</h1>
          <p style={{ margin: '2px 0 0', color: MUTED, fontSize: 14 }}>Your listings on {data?.markets.slice(0, 6).join(', ') || 'Amazon, eBay, Etsy'} and more, read from their public pages once a day.</p>
        </div>
        <button type="button" className="press" onClick={() => { setForm({ ...EMPTY, id: '' }); setRefusal(null); setShowForm(true); }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderRadius: 12, border: 0, background: INK, color: '#fff', fontWeight: 700, fontSize: 14 }}>
          <Plus size={16} /> Watch a listing
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginBottom: 18 }}>
        {[['Watched', counts.all], ['Live', counts.live], ['Need a look', counts.attention], ['Not read today', counts.unread]].map(([k, v]) => (
          <div key={k} style={{ border: `1px solid ${LINE}`, borderRadius: 14, padding: '12px 14px', background: '#fff' }}>
            <div style={{ fontSize: 22, fontWeight: 800, color: INK }}>{v}</div>
            <div style={{ fontSize: 12.5, color: MUTED }}>{k}</div>
          </div>
        ))}
      </div>

      {error && <p role="alert" style={{ padding: '10px 14px', borderRadius: 12, background: '#fef2f2', color: '#b91c1c', fontSize: 14 }}>{error}</p>}

      {showForm && (
        <form onSubmit={e => { e.preventDefault(); void submit(); }} style={{ border: `1px solid ${LINE}`, borderRadius: 16, padding: 18, background: '#fff', marginBottom: 18, display: 'grid', gap: 12 }} aria-label="Listing">
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: INK }}>{form.id ? 'Change this listing' : 'Watch a listing'}</h2>
          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 600, color: INK }}>Listing address
            <input {...box('url')} type="url" inputMode="url" placeholder="https://www.amazon.co.uk/dp/…" value={form.url} onChange={e => setForm(f => ({ ...f, url: e.target.value }))} required />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 600, color: INK }}>Your name for it
              <input {...box('label')} value={form.label} placeholder="Oak worktop, 3 m" onChange={e => setForm(f => ({ ...f, label: e.target.value }))} />
            </label>
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 600, color: INK }}>Your price
              <input {...box('myPrice')} inputMode="decimal" value={form.myPrice} placeholder="24.99" onChange={e => setForm(f => ({ ...f, myPrice: e.target.value }))} />
            </label>
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 600, color: INK }}>Currency
              <input {...box('currency')} value={form.currency} placeholder="GBP" maxLength={3} onChange={e => setForm(f => ({ ...f, currency: e.target.value.toUpperCase() }))} />
            </label>
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 600, color: INK }}>Business workspace
              <select {...box('projectId')} value={form.projectId} onChange={e => setForm(f => ({ ...f, projectId: e.target.value }))}>
                <option value="">None</option>
                {data?.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          </div>
          {refusal && <p role="alert" style={{ margin: 0, color: '#b91c1c', fontSize: 13.5 }}>{refusal.message}</p>}
          <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>Only the public page is read — nothing signs in to your seller account. Your price is compared with the price the page shows.</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" disabled={busy === 'save'} className="press" style={{ padding: '10px 16px', borderRadius: 12, border: 0, background: INK, color: '#fff', fontWeight: 700, fontSize: 14, display: 'inline-flex', gap: 8, alignItems: 'center' }}>
              {busy === 'save' && <Loader size={14} className="spin" />}{form.id ? 'Save' : 'Watch it'}
            </button>
            <button type="button" className="press" onClick={() => { setShowForm(false); setRefusal(null); }} style={{ padding: '10px 16px', borderRadius: 12, border: `1px solid ${LINE}`, background: '#fff', color: INK, fontWeight: 600, fontSize: 14 }}>Cancel</button>
          </div>
        </form>
      )}

      {data && !listings.length && !showForm && (
        <div style={{ border: `1px dashed ${LINE}`, borderRadius: 16, padding: 28, textAlign: 'center', color: MUTED, background: '#fff' }}>
          <p style={{ margin: 0, fontWeight: 700, color: INK }}>No listings watched yet</p>
          <p style={{ margin: '6px 0 0', fontSize: 14 }}>Paste the address of one of your marketplace listings, and it is read straight away and every day after.</p>
        </div>
      )}
      {!data && !error && <p style={{ color: MUTED, display: 'flex', gap: 8, alignItems: 'center' }}><Loader size={14} className="spin" /> Loading your listings…</p>}

      <div style={{ display: 'grid', gap: 10 }}>
        {listings.map(l => {
          const w = WORD[l.status] ?? WORD.unchecked;
          const hist = (data?.checks ?? []).filter(c => c.listingId === l.id);
          const prices = hist.map(c => c.priceCents).filter((p): p is number => p !== null);
          const isOpen = open === l.id;
          return (
            <article key={l.id} id={`listing-${l.id}`} style={{ border: `1px solid ${isOpen ? '#a5b4fc' : LINE}`, borderRadius: 16, background: '#fff', overflow: 'hidden' }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '14px 16px', flexWrap: 'wrap' }}>
                <button type="button" onClick={() => setOpen(isOpen ? null : l.id)} aria-expanded={isOpen} style={{ flex: '1 1 260px', textAlign: 'left', border: 0, background: 'transparent', padding: 0, cursor: 'pointer', minWidth: 0 }}>
                  <div style={{ fontWeight: 700, color: INK, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.label || l.seenTitle || l.url}</div>
                  <div style={{ fontSize: 12.5, color: MUTED }}>{l.marketplace[0].toUpperCase() + l.marketplace.slice(1)}{projectName(l.projectId) ? ` · ${projectName(l.projectId)}` : ''} · read {when(l.checkedAt)}</div>
                </button>
                <span style={{ fontSize: 12.5, fontWeight: 700, padding: '4px 10px', borderRadius: 999, color: w.color, background: w.bg, whiteSpace: 'nowrap' }}>{w.text}</span>
                <div style={{ textAlign: 'right', minWidth: 110 }}>
                  <div style={{ fontWeight: 800, color: INK }}>{money(l.seenPriceCents, l.seenCurrency || l.currency)}</div>
                  <div style={{ fontSize: 12, color: MUTED }}>{l.myPriceCents ? `you set ${money(l.myPriceCents, l.currency)}` : 'on the page'}</div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" title="Read it now" aria-label="Read it now" onClick={() => void check(l.id)} disabled={busy === l.id} className="press" style={iconBtn}>{busy === l.id ? <Loader size={15} className="spin" /> : <RefreshCw size={15} />}</button>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" title="Open on the marketplace" aria-label="Open on the marketplace" style={iconBtn}><ExternalLink size={15} /></a>
                  <button type="button" title="Stop watching" aria-label="Stop watching" onClick={() => void remove(l)} className="press" style={iconBtn}><Trash2 size={15} /></button>
                </div>
              </div>
              {isOpen && (
                <div style={{ borderTop: `1px solid ${LINE}`, padding: '12px 16px', display: 'grid', gap: 10, background: '#fafbfc' }}>
                  <p style={{ margin: 0, fontSize: 14, color: INK }}>{l.note || 'Not read yet — it is read within the next few minutes.'}</p>
                  {l.seenTitle && <p style={{ margin: 0, fontSize: 13, color: MUTED }}>The page’s title: “{l.seenTitle}”</p>}
                  {prices.length > 1 && <Spark values={prices} />}
                  {hist.length > 0 && (
                    <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>Last {hist.length} reads: {hist.slice(-8).map(c => `${new Date(c.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${WORD[c.status]?.text ?? c.status}`).join(' · ')}</p>
                  )}
                  <div><button type="button" className="press" onClick={() => edit(l)} style={{ padding: '8px 14px', borderRadius: 10, border: `1px solid ${LINE}`, background: '#fff', fontWeight: 600, fontSize: 13, color: INK }}>Change</button></div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

const iconBtn: React.CSSProperties = { width: 36, height: 36, borderRadius: 10, border: `1px solid ${LINE}`, background: '#fff', display: 'grid', placeItems: 'center', color: INK, cursor: 'pointer' };

/** The price the page showed at each read, oldest first. */
function Spark({ values }: { values: number[] }) {
  const max = Math.max(...values), min = Math.min(...values), w = 240, h = 40;
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * w},${h - 4 - ((v - min) / (max - min || 1)) * (h - 8)}`).join(' ');
  return <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Price at each read"><polyline points={pts} fill="none" stroke="#4f46e5" strokeWidth="2" strokeLinejoin="round" /></svg>;
}
