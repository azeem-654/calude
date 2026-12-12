/**
 * The client's quotation page, /q/:token — no login: the link is the
 * permission (worker/src/routes/quotes.ts handleQuoteView). It shows the
 * newest version the business sent, in the business's name only, and lets
 * the client download the PDF and the approved drawing, accept (name and a
 * tick; the server records the time and address), ask a question, or ask
 * for a call. An expired or already accepted quote says so and cannot be
 * accepted again — the server refuses it either way.
 */
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { API_BASE } from '../../services/apiBase';
import type { QuoteView as View } from '../../../worker/src/lib/construction';
import Figures from './QuoteFigures';

const INK = '#0f172a', MUTED = '#64748b', LINE = '#e6e9f0', OK = '#047857', BAD = '#b91c1c';
const box: React.CSSProperties = { textAlign: 'left', background: '#fff', borderRadius: 14, border: `1px solid ${LINE}`, padding: 'clamp(14px, 4vw, 22px)', minWidth: 0 };
const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 9, border: `1px solid ${LINE}`, fontSize: 14, fontFamily: 'inherit' };
const button: React.CSSProperties = { padding: '10px 16px', borderRadius: 9, border: 'none', background: '#17191c', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' };
const ghost: React.CSSProperties = { ...button, background: '#fff', color: INK, border: `1px solid ${LINE}`, textDecoration: 'none', display: 'inline-block' };
const day = (iso: string) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

export default function QuoteView() {
  const { token = '' } = useParams();
  const [q, setQ] = useState<View | null>(null);
  const [missing, setMissing] = useState('');
  const [panel, setPanel] = useState<'' | 'accept' | 'question' | 'call'>('');
  const [f, setF] = useState({ name: '', agree: false, text: '', phone: '' });
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const t = encodeURIComponent(token);

  const load = () => fetch(`${API_BASE}/api/quote-view.php?t=${t}`).then(r => r.json()).then((r: { success?: boolean; quote?: View; error?: string }) => {
    if (r.success && r.quote) { setQ(r.quote); document.title = `Quotation ${r.quote.number} — ${r.quote.company.name}`; } else setMissing(r.error || 'This quotation link is not valid.');
  }).catch(() => setMissing('The quotation could not be loaded. Check your connection and try again.'));
  useEffect(() => { void load(); }, [t]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (action: 'accept' | 'question' | 'call') => {
    setBusy(true); setError(null);
    const body = action === 'accept' ? { name: f.name, agree: f.agree } : action === 'question' ? { text: f.text } : { phone: f.phone, text: f.text };
    try {
      const r = await fetch(`${API_BASE}/api/quote-view.php`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: token, action, ...body }) }).then(x => x.json()) as { success?: boolean; error?: string; field?: string };
      if (!r.success) { setError({ field: r.field || '', message: r.error || 'That did not go through.' }); return; }
      setDone(action === 'accept' ? 'Thank you — your acceptance is recorded. We will be in touch about the first payment and the start date.'
        : action === 'question' ? 'Thank you — your question has been sent. We will reply soon.' : 'Thank you — we will call you soon.');
      setPanel(''); setF({ name: '', agree: false, text: '', phone: '' });
      if (action === 'accept') void load();
    } catch {
      setError({ field: '', message: 'That did not go through. Check your connection and try again.' });
    } finally { setBusy(false); }
  };
  const err = (field: string) => error?.field === field ? <span role="alert" style={{ color: BAD, fontSize: 13, fontWeight: 600 }}>{error.message}</span> : null;

  if (missing) return <main style={{ minHeight: '100vh', background: '#f6f7f9', display: 'grid', placeItems: 'center', padding: 16 }}><div style={{ ...box, maxWidth: 480, textAlign: 'center', color: INK }}>{missing}</div></main>;
  if (!q) return <main style={{ minHeight: '100vh', background: '#f6f7f9', display: 'grid', placeItems: 'center', color: MUTED }}>Loading the quotation…</main>;

  const open = q.status === 'sent' && !q.expired;
  return (
    <main style={{ minHeight: '100vh', background: '#f6f7f9', padding: 'clamp(12px, 4vw, 32px) 16px', boxSizing: 'border-box', color: INK, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' }}>
      <div style={{ maxWidth: 820, margin: '0 auto', display: 'grid', gap: 14 }}>
        <header style={{ ...box, display: 'grid', gap: 6 }}>
          <div style={{ fontSize: 'clamp(18px, 5vw, 24px)', fontWeight: 800, overflowWrap: 'anywhere' }}>{q.company.name}</div>
          <div style={{ fontSize: 13, color: MUTED, overflowWrap: 'anywhere' }}>{[q.company.address, q.company.phone, q.company.email].filter(Boolean).join(' · ')}</div>
          {(q.company.ntn || q.company.strn) && <div style={{ fontSize: 12, color: MUTED }}>{[q.company.ntn && `NTN ${q.company.ntn}`, q.company.strn && `STRN ${q.company.strn}`].filter(Boolean).join(' · ')}</div>}
        </header>

        <section style={{ ...box, display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'baseline' }}>
            <h1 style={{ margin: 0, fontSize: 'clamp(17px, 4.5vw, 21px)' }}>Quotation {q.number}</h1>
            <span style={{ fontSize: 13, color: MUTED }}>Version {q.version} · {day(q.issuedAt)}</span>
          </div>
          <div style={{ fontSize: 14, overflowWrap: 'anywhere' }}>For <strong>{q.client.name}</strong>: {q.title}{q.structure ? ` (${q.structure})` : ''}</div>
          <div style={{ fontSize: 13, color: '#334155' }}>Design approved by Eng. {q.engineer.name}{q.engineer.pec ? `, PEC No. ${q.engineer.pec}` : ''} — drawing version {q.engineer.drawingVersion}</div>
          {q.accepted && <div role="status" style={{ fontSize: 14, color: OK, fontWeight: 700 }}>Accepted by {q.accepted.name} on {new Date(q.accepted.at).toLocaleString()}.</div>}
          {q.expired && <div role="status" style={{ fontSize: 14, color: BAD, fontWeight: 700 }}>This quotation expired on {day(q.validUntil)}. Ask us for an updated one.</div>}
          {q.status === 'declined' && <div role="status" style={{ fontSize: 14, color: MUTED }}>This quotation is closed. Contact us if you would like a new one.</div>}
          {open && q.validUntil && <div style={{ fontSize: 13, fontWeight: 700 }}>Valid until {day(q.validUntil)}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a style={ghost} href={`${API_BASE}/api/quote-view.php?t=${t}&pdf=1`}>Download PDF</a>
            {q.hasDrawing && <a style={ghost} href={`${API_BASE}/api/quote-view.php?t=${t}&drawing=1`}>Approved drawing</a>}
          </div>
        </section>

        {q.urduSummary && <section style={{ ...box, fontSize: 15, lineHeight: 1.9, whiteSpace: 'pre-wrap' }} dir="rtl" lang="ur">{q.urduSummary}</section>}
        {q.scope && <section style={{ ...box, display: 'grid', gap: 6 }}><h2 style={{ margin: 0, fontSize: 15 }}>Scope of work</h2><p style={{ margin: 0, fontSize: 14, whiteSpace: 'pre-wrap' }}>{q.scope}</p></section>}
        <section style={{ ...box, display: 'grid', gap: 8 }}><h2 style={{ margin: 0, fontSize: 15 }}>Price</h2><Figures figures={q.figures} /></section>
        {q.exclusions && <section style={{ ...box, display: 'grid', gap: 6 }}><h2 style={{ margin: 0, fontSize: 15 }}>Exclusions</h2><p style={{ margin: 0, fontSize: 14, whiteSpace: 'pre-wrap' }}>{q.exclusions}</p></section>}
        {q.terms && <section style={{ ...box, display: 'grid', gap: 6 }}><h2 style={{ margin: 0, fontSize: 15 }}>Terms</h2><p style={{ margin: 0, fontSize: 14, whiteSpace: 'pre-wrap' }}>{q.terms}</p></section>}

        {done && <div role="status" style={{ ...box, color: OK, fontSize: 14, fontWeight: 600 }}>{done}</div>}
        {error && !error.field && <div role="alert" style={{ ...box, color: BAD, fontSize: 14 }}>{error.message}</div>}

        <section style={{ ...box, display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {open && <button type="button" style={button} onClick={() => setPanel('accept')}>Accept this quotation</button>}
            <button type="button" style={ghost} onClick={() => setPanel('question')}>Ask a question</button>
            <button type="button" style={ghost} onClick={() => setPanel('call')}>Ask for a call</button>
          </div>
          {panel === 'accept' && open && (
            <div style={{ display: 'grid', gap: 10 }}>
              <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 700 }}>Your full name
                <input data-field="qv.name" style={input} value={f.name} autoComplete="name" onChange={e => setF({ ...f, name: e.target.value })} />{err('qv.name')}
              </label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14 }}>
                <input data-field="qv.agree" type="checkbox" checked={f.agree} onChange={e => setF({ ...f, agree: e.target.checked })} />
                <span>I accept quotation {q.number} (version {q.version}) for Rs {q.figures.total.toLocaleString('en-US')}, with its payment milestones and terms.</span>
              </label>
              {err('qv.agree')}
              <span style={{ fontSize: 12, color: MUTED }}>Your name, the time and your internet address are recorded with your acceptance.</span>
              <button type="button" style={{ ...button, justifySelf: 'start' }} disabled={busy} onClick={() => void send('accept')}>Accept</button>
            </div>
          )}
          {panel === 'question' && (
            <div style={{ display: 'grid', gap: 10 }}>
              <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 700 }}>Your question
                <textarea data-field="qv.question" style={{ ...input, minHeight: 90 }} value={f.text} onChange={e => setF({ ...f, text: e.target.value })} />{err('qv.question')}
              </label>
              <button type="button" style={{ ...button, justifySelf: 'start' }} disabled={busy} onClick={() => void send('question')}>Send</button>
            </div>
          )}
          {panel === 'call' && (
            <div style={{ display: 'grid', gap: 10 }}>
              <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 700 }}>Number to call
                <input data-field="qv.phone" style={input} type="tel" value={f.phone} placeholder="+92 300 1234567" onChange={e => setF({ ...f, phone: e.target.value })} />{err('qv.phone')}
              </label>
              <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 700 }}>A good time, or anything to add (optional)
                <input style={input} value={f.text} onChange={e => setF({ ...f, text: e.target.value })} />
              </label>
              <button type="button" style={{ ...button, justifySelf: 'start' }} disabled={busy} onClick={() => void send('call')}>Ask for a call</button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
