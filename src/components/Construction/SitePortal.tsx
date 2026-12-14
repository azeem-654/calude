/**
 * The client's project page, /c/:token — no login: the link is the
 * permission (worker/src/routes/siteProjects.ts handleSitePortal). In the
 * business's name only: progress by stage, site photos with when and where
 * they were taken, the accepted quotation and the approved drawing, every
 * issued invoice with what is due and how to pay, receipts, and a box to
 * send a payment receipt — which the business checks before it counts.
 */
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { API_BASE } from '../../services/apiBase';
import type { ConstructionSettings } from '../../../worker/src/lib/construction';

const INK = '#0f172a', MUTED = '#64748b', LINE = '#e6e9f0', OK = '#047857', WARN = '#b45309', BAD = '#b91c1c';
const box: React.CSSProperties = { textAlign: 'left', background: '#fff', borderRadius: 14, border: `1px solid ${LINE}`, padding: 'clamp(14px, 4vw, 22px)', minWidth: 0 };
const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 9, border: `1px solid ${LINE}`, fontSize: 14, fontFamily: 'inherit', background: '#fff', color: INK };
const button: React.CSSProperties = { padding: '10px 16px', borderRadius: 9, border: 'none', background: '#17191c', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' };
const ghost: React.CSSProperties = { ...button, background: '#fff', color: INK, border: `1px solid ${LINE}`, textDecoration: 'none', display: 'inline-block', fontSize: 13, padding: '8px 12px' };
const rs = (n: number) => `Rs ${Math.round(n).toLocaleString('en-US')}`;
const day = (iso: string) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

interface View {
  project: { number: string; title: string; clientName: string; siteAddress: string; city: string; status: string; contractTotal: number; quoteNumber: string; handedOverAt: string };
  company: ConstructionSettings['company'];
  stages: { id: string; label: string; status: string; doneAt: string; note: string; onHold: boolean }[];
  photos: { id: string; stageId: string; at: string; lat: number | null; lng: number | null; accuracyM: number | null; note: string }[];
  invoices: { id: string; number: string; label: string; pct: number; amount: number; paidAmount: number; status: string; issuedAt: string; dueOn: string }[];
  upcoming: { label: string; pct: number; amount: number }[];
  payments: { id: string; invoiceId: string; amount: number; receivedOn: string; status: string; source: string }[];
  pay: ConstructionSettings['payment'] | null;
  /** The business's own PayFast account is connected and checked (routes/payfast.ts). */
  online?: boolean;
  hasDrawing: boolean;
}

export default function SitePortal() {
  const { token = '' } = useParams();
  const t = encodeURIComponent(token);
  const base = `${API_BASE}/api/site-portal.php?t=${t}`;
  const [v, setV] = useState<View | null>(null);
  const [missing, setMissing] = useState('');
  const [big, setBig] = useState('');
  const [f, setF] = useState({ invoice: '', amount: '', ref: '', method: 'Bank transfer' });
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () => fetch(base).then(r => r.json()).then((r: View & { success?: boolean; error?: string }) => {
    if (r.success) { setV(r); document.title = `${r.project.title} — ${r.company.name || 'Your project'}`; } else setMissing(r.error || 'This project link is not valid.');
  }).catch(() => setMissing('The project could not be loaded. Check your connection and try again.'));
  useEffect(() => { void load(); }, [t]); // eslint-disable-line react-hooks/exhaustive-deps

  const sendReceipt = async () => {
    const file = fileRef.current?.files?.[0];
    setError(null); setDone('');
    if (!f.invoice) { setError({ field: 'cp.invoice', message: 'Choose the invoice you paid.' }); return; }
    if (!file) { setError({ field: 'cp.receipt', message: 'Choose the receipt photo or PDF.' }); return; }
    setBusy(true);
    try {
      const q = new URLSearchParams({ t: token, action: 'receipt', invoice: f.invoice, amount: f.amount, ref: f.ref, method: f.method });
      const r = await fetch(`${API_BASE}/api/site-portal.php?${q}`, { method: 'POST', body: file }).then(x => x.json()) as { success?: boolean; error?: string; field?: string };
      if (!r.success) { setError({ field: r.field || 'cp.receipt', message: r.error || 'The receipt was not sent.' }); return; }
      setDone('Thank you — your receipt was sent. We will check it against our bank and send you a payment receipt.');
      setF({ invoice: '', amount: '', ref: '', method: 'Bank transfer' });
      if (fileRef.current) fileRef.current.value = '';
      void load();
    } catch {
      setError({ field: 'cp.receipt', message: 'The receipt did not go through. Check your connection and try again.' });
    } finally { setBusy(false); }
  };
  const err = (field: string) => error?.field === field ? <span role="alert" style={{ color: BAD, fontSize: 13, fontWeight: 600 }}>{error.message}</span> : null;

  if (missing) return <main style={{ minHeight: '100vh', background: '#f6f7f9', display: 'grid', placeItems: 'center', padding: 16 }}><div style={{ ...box, maxWidth: 480, textAlign: 'center', color: INK }}>{missing}</div></main>;
  if (!v) return <main style={{ minHeight: '100vh', background: '#f6f7f9', display: 'grid', placeItems: 'center', color: MUTED }}>Loading your project…</main>;

  /* Back from PayFast (routes/payfast.ts): what the rows say, not what the redirect hoped. */
  const back = new URLSearchParams(window.location.search).get('payment');
  const done_ = v.stages.filter(s => s.status === 'done').length;
  const owing = v.invoices.filter(i => i.status !== 'paid');
  const p = v.pay;

  return (
    <main style={{ minHeight: '100vh', background: '#f6f7f9', padding: 'clamp(12px, 4vw, 32px) 16px', boxSizing: 'border-box', color: INK, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' }}>
      <div style={{ maxWidth: 820, margin: '0 auto', display: 'grid', gap: 14 }}>
        <header style={{ ...box, display: 'grid', gap: 6 }}>
          <div style={{ fontSize: 13, color: MUTED, fontWeight: 700 }}>{v.company.name}</div>
          <h1 style={{ margin: 0, textAlign: 'left', fontSize: 'clamp(20px, 5vw, 26px)', overflowWrap: 'anywhere' }}>{v.project.title}</h1>
          <div style={{ fontSize: 13, color: MUTED }}>For {v.project.clientName}{v.project.siteAddress ? ` · ${v.project.siteAddress}` : v.project.city ? ` · ${v.project.city}` : ''} · {v.project.number}</div>
          <div style={{ height: 8, background: '#eef2f7', borderRadius: 99, overflow: 'hidden', marginTop: 6 }} aria-label={`${done_} of ${v.stages.length} stages done`}>
            <div style={{ width: `${v.stages.length ? Math.round(100 * done_ / v.stages.length) : 0}%`, height: '100%', background: OK }} />
          </div>
          <div style={{ fontSize: 13 }}>{v.project.status === 'handed_over' ? `Handed over on ${day(v.project.handedOverAt)}.` : `${done_} of ${v.stages.length} stages done.`}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
            <a style={ghost} href={`${base}&contract=1`}>Accepted quotation (PDF)</a>
            {v.hasDrawing && <a style={ghost} href={`${base}&drawing=1`}>Approved drawing</a>}
          </div>
        </header>

        <section style={{ ...box, display: 'grid', gap: 10 }}>
          <h2 style={{ margin: 0, textAlign: 'left', fontSize: 17 }}>Progress</h2>
          {v.stages.map((s, i) => {
            const pics = v.photos.filter(x => x.stageId === s.id);
            return (
              <div key={s.id} style={{ display: 'grid', gridTemplateColumns: '26px minmax(0, 1fr)', gap: 10 }}>
                <span style={{ width: 24, height: 24, borderRadius: 99, display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 800, background: s.status === 'done' ? OK : s.status === 'in_progress' ? WARN : '#e2e8f0', color: s.status === 'pending' ? MUTED : '#fff' }}>{s.status === 'done' ? '✓' : i + 1}</span>
                <div style={{ display: 'grid', gap: 6, minWidth: 0 }}>
                  <div><strong style={{ fontSize: 14.5 }}>{s.label}</strong> <span style={{ fontSize: 12.5, color: s.onHold ? WARN : MUTED }}>{s.status === 'done' ? `· done ${day(s.doneAt)}` : s.onHold ? '· waiting for the current payment' : s.status === 'in_progress' ? '· in progress' : ''}</span></div>
                  {s.note && <div style={{ fontSize: 13 }}>{s.note}</div>}
                  {pics.length > 0 && (
                    <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 140px), 1fr))' }}>
                      {pics.map(ph => (
                        <figure key={ph.id} style={{ margin: 0, minWidth: 0 }}>
                          <button type="button" onClick={() => setBig(`${base}&photo=${ph.id}`)} style={{ padding: 0, border: `1px solid ${LINE}`, borderRadius: 10, overflow: 'hidden', width: '100%', aspectRatio: '4 / 3', background: '#f1f5f9', cursor: 'zoom-in' }} aria-label="Open photo">
                            <img src={`${base}&photo=${ph.id}`} alt={`${s.label}, ${when(ph.at)}`} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                          </button>
                          <figcaption style={{ fontSize: 11.5, color: MUTED, marginTop: 3, overflowWrap: 'anywhere' }}>
                            {when(ph.at)}{ph.lat !== null && ph.lng !== null ? <> · <a href={`https://www.google.com/maps?q=${ph.lat},${ph.lng}`} target="_blank" rel="noreferrer" style={{ color: MUTED }}>on the map</a></> : ''}{ph.note ? ` · ${ph.note}` : ''}
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </section>

        {back && (
          <div role="status" style={{ ...box, fontSize: 14, fontWeight: 600, color: back === 'paid' ? OK : back === 'failed' ? BAD : INK }}>
            {back === 'paid' ? 'Thank you — your payment through PayFast is received. Your receipt is below and on its way to you.'
              : back === 'failed' ? 'The payment did not go through, and nothing was taken. You can try again or pay by bank transfer.'
              : 'PayFast has not confirmed your payment yet. It will show here as soon as it does — please do not pay twice.'}
          </div>
        )}
        <section style={{ ...box, display: 'grid', gap: 10 }}>
          <h2 style={{ margin: 0, textAlign: 'left', fontSize: 17 }}>Invoices</h2>
          <div style={{ fontSize: 13, color: MUTED }}>Contract total {rs(v.project.contractTotal)} including taxes.</div>
          {!v.invoices.length && <div style={{ fontSize: 13, color: MUTED }}>No invoice has been issued yet.</div>}
          {v.invoices.map(i => {
            const recs = v.payments.filter(x => x.invoiceId === i.id);
            return (
              <div key={i.id} style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: 12, display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 14 }}>{i.label} <span style={{ fontWeight: 500, color: MUTED }}>({i.pct}%)</span></strong>
                  <strong>{rs(i.amount)}</strong>
                </div>
                <div style={{ fontSize: 12.5, color: i.status === 'paid' ? OK : WARN, fontWeight: 600 }}>
                  {i.number} · {i.status === 'paid' ? 'Paid in full — thank you' : `${rs(i.amount - i.paidAmount)} due by ${day(i.dueOn)}`}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {v.online && i.status !== 'paid' && <a style={{ ...ghost, background: INK, color: '#fff', borderColor: INK }} href={`${API_BASE}/api/payfast.php?pay=1&t=${t}&i=${encodeURIComponent(i.id)}`}>Pay {rs(i.amount - i.paidAmount)} online</a>}
                  <a style={ghost} href={`${base}&invoice=${i.id}`}>Invoice (PDF)</a>
                  {recs.filter(x => x.status === 'matched').map(x => <a key={x.id} style={ghost} href={`${base}&receipt=${x.id}`}>Receipt for {rs(x.amount)}</a>)}
                  {recs.filter(x => x.status === 'suggested').map(x => <span key={x.id} style={{ fontSize: 12.5, color: MUTED, alignSelf: 'center' }}>Your receipt for {rs(x.amount)} is being checked.</span>)}
                </div>
              </div>
            );
          })}
          {v.upcoming.length > 0 && <div style={{ fontSize: 12.5, color: MUTED }}>Still to come: {v.upcoming.map(u => `${u.label} (${rs(u.amount)})`).join(', ')}.</div>}
        </section>

        {p && owing.length > 0 && (
          <section style={{ ...box, display: 'grid', gap: 10 }}>
            <h2 style={{ margin: 0, textAlign: 'left', fontSize: 17 }}>How to pay</h2>
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 130px) minmax(0, 1fr)', gap: '6px 12px', fontSize: 14 }}>
              {([['Account title', p.accountTitle], ['Bank', p.bankName], ['Account number', p.accountNumber], ['IBAN', p.iban], ['Raast ID', p.raastId]] as const).filter(([, x]) => x).map(([k, x]) => (
                <div key={k} style={{ display: 'contents' }}><dt style={{ color: MUTED }}>{k}</dt><dd style={{ margin: 0, fontWeight: 700, overflowWrap: 'anywhere' }}>{x}</dd></div>
              ))}
            </dl>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>Write the invoice number ({owing.map(i => i.number).join(' or ')}) as the reference of your transfer.</div>
            {p.instructions && <div style={{ fontSize: 13, color: MUTED, whiteSpace: 'pre-wrap' }}>{p.instructions}</div>}

            <div style={{ borderTop: `1px solid ${LINE}`, paddingTop: 12, display: 'grid', gap: 10 }}>
              <h3 style={{ margin: 0, textAlign: 'left', fontSize: 15 }}>Paid? Send us the receipt</h3>
              <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 200px), 1fr))' }}>
                <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 600 }}>Invoice
                  <select data-field="cp.invoice" style={input} value={f.invoice} onChange={e => setF({ ...f, invoice: e.target.value, amount: f.amount || String((owing.find(i => i.id === e.target.value)?.amount ?? 0) - (owing.find(i => i.id === e.target.value)?.paidAmount ?? 0)) })}>
                    <option value="">Choose…</option>
                    {owing.map(i => <option key={i.id} value={i.id}>{i.number} · {i.label}</option>)}
                  </select>
                  {err('cp.invoice')}
                </label>
                <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 600 }}>Amount you paid (Rs)
                  <input data-field="cp.amount" style={input} type="number" inputMode="numeric" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} />
                  {err('cp.amount')}
                </label>
                <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 600 }}>How you paid
                  <select style={input} value={f.method} onChange={e => setF({ ...f, method: e.target.value })}>{['Bank transfer', 'Raast', 'Wallet', 'Cheque'].map(m => <option key={m}>{m}</option>)}</select>
                </label>
                <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 600 }}>Transaction ID (optional)
                  <input style={input} value={f.ref} onChange={e => setF({ ...f, ref: e.target.value })} />
                </label>
              </div>
              <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 600 }}>Receipt photo or PDF
                <input ref={fileRef} data-field="cp.receipt" type="file" accept="image/jpeg,image/png,application/pdf" style={{ fontSize: 13, maxWidth: '100%' }} />
                {err('cp.receipt')}
              </label>
              <button type="button" style={{ ...button, justifySelf: 'start' }} disabled={busy} onClick={() => void sendReceipt()}>{busy ? 'Sending…' : 'Send receipt'}</button>
              {done && <div role="status" style={{ color: OK, fontSize: 13.5, fontWeight: 600 }}>{done}</div>}
            </div>
          </section>
        )}

        <footer style={{ fontSize: 12, color: MUTED, textAlign: 'center' }}>{[v.company.name, v.company.phone, v.company.email].filter(Boolean).join(' · ')}</footer>
      </div>
      {big && (
        <div role="dialog" aria-label="Photo" onClick={() => setBig('')} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.85)', display: 'grid', placeItems: 'center', zIndex: 1000, padding: 16 }}>
          <img src={big} alt="" style={{ maxWidth: '100%', maxHeight: '90vh', borderRadius: 8 }} />
        </div>
      )}
    </main>
  );
}
