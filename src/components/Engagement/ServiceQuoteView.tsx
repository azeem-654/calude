/**
 * The customer's page for a simple quotation, /sq/:token — no login: the link
 * is the permission (worker/src/routes/callJourney.ts handleServiceQuote).
 * Read it, accept it, then pay the advance.
 *
 * Every figure arrives ready to show; the page sends back no amount. The
 * payment page is made when the button is pressed, because a processor's link
 * stops working after a day and a quotation is open for weeks.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { API_BASE } from '../../services/apiBase';

interface View {
  number: string; version: number; status: string; expired: boolean; company: { name: string; phone: string }; customer: string; title: string;
  lines: { item: string; qty: number; unit: string; amount: string }[]; total: string; advancePct: number; advance: string;
  startDate: string; validUntil: string; terms: string; issuedAt: string; acceptedAt: string; acceptedName: string; advancePaid: boolean; payReady: boolean; demo: boolean;
}

const INK = '#0f172a', MUTED = '#64748b', LINE = '#e6e9f0', OK = '#047857', BAD = '#b91c1c';
const box: React.CSSProperties = { textAlign: 'left', background: '#fff', borderRadius: 14, border: `1px solid ${LINE}`, padding: 'clamp(14px, 4vw, 22px)', minWidth: 0, display: 'grid', gap: 10 };
const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: 9, border: `1px solid ${LINE}`, fontSize: 16, fontFamily: 'inherit' };
const button: React.CSSProperties = { padding: '12px 18px', borderRadius: 9, border: 'none', background: '#17191c', color: '#fff', fontWeight: 700, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit' };
const day = (iso: string) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }) : '');

export default function ServiceQuoteView() {
  const { token = '' } = useParams();
  const [params] = useSearchParams();
  const back = params.get('paid') === '1';
  const [q, setQ] = useState<View | null>(null);
  const [missing, setMissing] = useState('');
  const [name, setName] = useState('');
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const tries = useRef(0);
  const t = encodeURIComponent(token);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE}/api/service-quote.php?t=${t}`).then(x => x.json()) as { success?: boolean; quote?: View; error?: string };
      if (r.success && r.quote) { setQ(r.quote); document.title = `Quotation ${r.quote.number} — ${r.quote.company.name}`; } else setMissing(r.error || 'This quotation link is not valid.');
    } catch { setMissing('The quotation could not be loaded. Check your connection and try again.'); }
  }, [t]);
  useEffect(() => { void load(); }, [load]);

  /* Back from the payment page: the processor tells the server separately, a
     moment later, so this looks again rather than claiming it was paid. */
  const waiting = back && !!q && !q.advancePaid;
  useEffect(() => {
    if (!waiting || tries.current >= 15) return;
    const id = setTimeout(() => { tries.current++; void load(); }, 2_000);
    return () => clearTimeout(id);
  }, [waiting, q, load]);

  const send = async (action: 'accept' | 'pay') => {
    setBusy(true); setError(null);
    try {
      const r = await fetch(`${API_BASE}/api/service-quote.php`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: token, action, ...(action === 'accept' ? { name, agree } : {}) }) })
        .then(x => x.json()) as { success?: boolean; error?: string; field?: string; url?: string; quote?: View };
      if (!r.success) { setError({ field: r.field || '', message: r.error || 'That did not go through.' }); return; }
      if (action === 'pay' && r.url) { window.location.assign(r.url); return; }
      if (r.quote) setQ(r.quote);
    } catch { setError({ field: '', message: 'That did not go through. Check your connection and try again.' }); } finally { setBusy(false); }
  };
  const err = (field: string) => error?.field === field ? <span role="alert" style={{ color: BAD, fontSize: 13, fontWeight: 600 }}>{error.message}</span> : null;

  const page: React.CSSProperties = { minHeight: '100vh', background: '#f6f7f9', padding: 'clamp(12px, 4vw, 32px) 16px', boxSizing: 'border-box', color: INK, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' };
  if (missing) return <main style={page}><div style={{ ...box, maxWidth: 480, margin: '20vh auto 0', textAlign: 'center' }}>{missing}</div></main>;
  if (!q) return <main style={{ ...page, display: 'grid', placeItems: 'center', color: MUTED }}>Loading the quotation…</main>;

  const open = q.status === 'sent' && !q.expired;
  const row = (label: string, value: string, strong = false) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: strong ? 18 : 14, fontWeight: strong ? 800 : 500 }}><span>{label}</span><span style={{ whiteSpace: 'nowrap' }}>{value}</span></div>
  );
  return (
    <main style={page}>
      <div style={{ maxWidth: 680, margin: '0 auto', display: 'grid', gap: 14 }}>
        <header style={{ ...box, gap: 4 }}>
          {q.demo && <span style={{ justifySelf: 'start', fontSize: 12, fontWeight: 800, color: '#92400e', background: '#fef3c7', borderRadius: 6, padding: '3px 8px' }}>Demo — not a real job</span>}
          <div style={{ fontSize: 'clamp(19px, 5vw, 25px)', fontWeight: 800, overflowWrap: 'anywhere' }}>{q.company.name}</div>
          {q.company.phone && <a href={`tel:${q.company.phone}`} style={{ fontSize: 14, color: MUTED }}>{q.company.phone}</a>}
        </header>

        <section style={box}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'baseline' }}>
            <h1 style={{ margin: 0, fontSize: 'clamp(17px, 4.5vw, 21px)' }}>Quotation {q.number}</h1>
            <span style={{ fontSize: 13, color: MUTED }}>{q.version > 1 ? `Version ${q.version} · ` : ''}{day(q.issuedAt)}</span>
          </div>
          <div style={{ fontSize: 14, overflowWrap: 'anywhere' }}>For <strong>{q.customer || 'you'}</strong>: {q.title}</div>
          {q.lines.map((l, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, borderTop: `1px solid ${LINE}`, paddingTop: 10, fontSize: 14 }}>
              <span style={{ overflowWrap: 'anywhere', minWidth: 0 }}>{l.item}{l.qty !== 1 && <span style={{ color: MUTED }}> · {l.qty} × {l.unit}</span>}</span>
              <span style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>{l.amount}</span>
            </div>
          ))}
          <div style={{ borderTop: `2px solid ${INK}`, paddingTop: 10, display: 'grid', gap: 7 }}>
            {row('Total', q.total, true)}
            {q.advance && row(`To pay in advance (${q.advancePct}%)`, q.advance)}
            {q.startDate && row('Work starts', day(q.startDate))}
            {open && q.validUntil && row('Valid until', day(q.validUntil))}
          </div>
          <a href={`${API_BASE}/api/service-quote.php?t=${t}&pdf=1`} style={{ ...button, background: '#fff', color: INK, border: `1px solid ${LINE}`, textDecoration: 'none', justifySelf: 'start', fontSize: 14, padding: '9px 14px' }}>Download PDF</a>
        </section>

        {q.terms && <section style={box}><h2 style={{ margin: 0, fontSize: 15 }}>Terms</h2><p style={{ margin: 0, fontSize: 14, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{q.terms}</p></section>}

        {q.expired && <section role="status" style={{ ...box, color: BAD, fontWeight: 700 }}>This quotation expired on {day(q.validUntil)}. Ask for an updated one.</section>}

        {open && (
          <section style={box}>
            <h2 style={{ margin: 0, fontSize: 16 }}>Accept this quotation</h2>
            <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 700 }}>Your full name
              <input data-field="sv.name" style={input} value={name} autoComplete="name" onChange={e => setName(e.target.value)} />{err('sv.name')}
            </label>
            <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start', fontSize: 14 }}>
              <input data-field="sv.agree" type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} style={{ width: 18, height: 18, flexShrink: 0 }} />
              <span>I accept quotation {q.number} for {q.total}{q.terms ? ' and its terms' : ''}.</span>
            </label>
            {err('sv.agree')}
            <button type="button" style={{ ...button, justifySelf: 'start' }} disabled={busy} onClick={() => void send('accept')}>Accept</button>
            <span style={{ fontSize: 12, color: MUTED }}>Your name, the time and your internet address are recorded with your acceptance.</span>
          </section>
        )}

        {q.status === 'accepted' && (
          <section style={box}>
            <div role="status" style={{ color: OK, fontWeight: 700, fontSize: 15 }}>Accepted by {q.acceptedName}.</div>
            {q.advancePaid ? <div role="status" style={{ color: OK, fontWeight: 700, fontSize: 15 }}>The advance of {q.advance} is paid. Thank you.{q.startDate ? ` We start on ${day(q.startDate)}.` : ''}</div>
              : waiting ? <div role="status" style={{ fontSize: 14, color: MUTED }}>{tries.current < 15 ? 'Checking your payment…' : 'We have not had confirmation of the payment yet. If you paid, it will show here shortly. Please do not pay twice.'}</div>
                : q.payReady ? <button type="button" style={{ ...button, justifySelf: 'start', background: OK }} disabled={busy} onClick={() => void send('pay')}>{busy ? 'Opening…' : `Pay the advance: ${q.advance}`}</button>
                  : q.advance ? <div style={{ fontSize: 14, color: MUTED }}>{q.company.name} will tell you how to pay the advance of {q.advance}.</div> : null}
          </section>
        )}
        {error && !error.field && <div role="alert" style={{ ...box, color: BAD, fontSize: 14 }}>{error.message}</div>}
      </div>
    </main>
  );
}
