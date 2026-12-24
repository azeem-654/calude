/**
 * Two parts of a customer's journey screen: the web phones of a rehearsal
 * (worker/src/lib/webPhone.ts), and the first message to a customer.
 *
 * A web phone is a page, and is called one here: nothing on this screen may
 * suggest a telephone rang.
 */
import { useEffect, useState } from 'react';
import { Copy, ExternalLink, Loader, Mail, PenLine, Send, Smartphone } from 'lucide-react';
import { askConfirm } from '../shared/ConfirmDialog';

const INK = '#0f172a', LINE = '#e6e9f0', BAD = '#b42318', OK = '#047857';
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', border: `1px solid ${LINE}`, borderRadius: 9, background: '#fff', color: INK, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'none' };
const dark: React.CSSProperties = { ...btn, background: '#17191c', color: '#fff', border: '1px solid #17191c' };
const text: React.CSSProperties = { margin: 0, fontSize: 13, color: '#475569', lineHeight: 1.6, overflowWrap: 'anywhere' };
const inp: React.CSSProperties = { width: '100%', padding: '9px 11px', border: `1px solid ${LINE}`, borderRadius: 9, fontSize: 13.5, boxSizing: 'border-box', fontFamily: 'inherit', background: '#fff', color: INK };
const lbl: React.CSSProperties = { display: 'grid', gap: 5, fontSize: 11.5, fontWeight: 700, color: '#475569' };

export interface Phones { owner: { on: boolean; link: string }; customer: { on: boolean; link: string } }
type Act = (action: string, extra?: Record<string, unknown>, said?: string) => Promise<Record<string, unknown> & { success?: boolean; error?: string; field?: string }>;

function Phone({ name, p }: { name: string; p: { on: boolean; link: string } }) {
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    if (p.link) void import('qrcode-generator').then(m => { const q = m.default(0, 'M'); q.addData(p.link); q.make(); if (live) setQr(q.createDataURL(5, 8)); });
    return () => { live = false; };
  }, [p.link]);
  return (
    <div style={{ border: `1px solid ${p.on ? '#a7f3d0' : LINE}`, borderRadius: 13, padding: 14, display: 'grid', gap: 9, justifyItems: 'start', minWidth: 0 }}>
      <strong style={{ fontSize: 13.5, color: INK, overflowWrap: 'anywhere' }}>{name}</strong>
      <span role="status" style={{ fontSize: 12.5, fontWeight: 700, color: p.on ? OK : '#92400e' }}>{p.on ? 'On, and can be rung' : 'Off'}</span>
      {p.link ? (
        <>
          {qr && !p.on && <img src={qr} alt={`QR code that opens ${name}`} width={150} height={150} style={{ imageRendering: 'pixelated', borderRadius: 8 }} />}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a href={p.link} target="_blank" rel="noreferrer" style={btn}><ExternalLink size={13} /> Open here</a>
            <button type="button" style={btn} onClick={() => { void navigator.clipboard.writeText(p.link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2_000); }); }}><Copy size={13} /> {copied ? 'Copied' : 'Copy link'}</button>
          </div>
        </>
      ) : <p style={text}>Its link has ended. Start a new demo.</p>}
    </div>
  );
}

export function PhonesBox({ phones, customer }: { phones: Phones; customer: string }) {
  const both = phones.owner.on && phones.customer.on;
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <h4 style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: INK, display: 'flex', gap: 7, alignItems: 'center' }}><Smartphone size={14} /> Web phones</h4>
      <p style={text}>{both ? 'Both are on. Keep the two pages open and a few metres apart.' : 'Scan each code with a different device, or open the link, then press “Switch on this phone”. The calls ring these pages over the internet, not the telephone network.'}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 12 }}>
        <Phone name="Your phone (the owner)" p={phones.owner} />
        <Phone name={`${customer || 'The customer'}’s phone`} p={phones.customer} />
      </div>
    </div>
  );
}

export function WriteBox({ to, texts, done, act }: { to: string; texts: boolean; done: boolean; act: Act }) {
  const [f, setF] = useState<{ subject: string; body: string; text: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState<{ field: string; says: string } | null>(null);
  const run = async (key: string, go: () => Promise<Record<string, unknown> & { success?: boolean; error?: string; field?: string }>) => {
    setBusy(key); setErr(null);
    const r = await go();
    setBusy('');
    if (!r.success) setErr({ field: r.field ?? '', says: String(r.error ?? 'That did not work.') });
    return r;
  };
  const says = (field: string) => (err?.field === field ? <span role="alert" style={{ color: BAD, fontSize: 12, fontWeight: 600 }}>{err.says}</span> : null);
  if (!f) {
    return (
      <div style={{ display: 'grid', gap: 7, justifyItems: 'start' }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={btn} disabled={!!busy} onClick={() => void run('draft', () => act('write_draft', {}, 'A draft is ready to read. Nothing has been sent.')).then(r => { if (r.success) setF({ subject: String(r.subject ?? ''), body: String(r.body ?? ''), text: texts ? String(r.text ?? '') : '' }); })}>
            {busy === 'draft' ? <Loader size={13} className="spin" /> : <Mail size={13} />} {busy === 'draft' ? 'Writing…' : done ? 'Write to them again' : 'Write to them first'}
          </button>
          {err && <button type="button" style={btn} onClick={() => { setErr(null); setF({ subject: '', body: '', text: '' }); }}><PenLine size={13} /> Write it myself</button>}
        </div>
        {says('')}
      </div>
    );
  }
  return (
    <div style={{ background: '#f8fafc', border: `1px solid ${LINE}`, borderRadius: 13, padding: 'clamp(12px, 3vw, 16px)', display: 'grid', gap: 12 }}>
      <label style={lbl}>Subject<input data-field="cw.subject" style={inp} value={f.subject} onChange={e => setF({ ...f, subject: e.target.value })} />{says('cw.subject')}</label>
      <label style={lbl}>Email<textarea data-field="cw.body" style={{ ...inp, minHeight: 170, lineHeight: 1.6 }} value={f.body} onChange={e => setF({ ...f, body: e.target.value })} />{says('cw.body')}</label>
      {texts ? <label style={lbl}>Text message<textarea style={{ ...inp, minHeight: 60 }} maxLength={300} value={f.text} onChange={e => setF({ ...f, text: e.target.value })} /></label> : <p style={text}>No text message: they have not agreed to texts.</p>}
      {says('')}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={dark} disabled={!!busy} onClick={() => void (async () => {
          if (!await askConfirm({ title: 'Send this message?', message: `It goes to ${to}.`, confirmLabel: 'Send' })) return;
          const r = await run('send', () => act('write_send', { ...f, yes: true }));
          if (r.success) setF(null);
        })()}>{busy === 'send' ? <Loader size={13} className="spin" /> : <Send size={13} />} Send</button>
        <button type="button" style={btn} onClick={() => setF(null)}>Cancel</button>
      </div>
    </div>
  );
}
