/** Small pieces the client finder's screens share. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Loader, Mail, Plus, X } from 'lucide-react';
import type { CampaignView } from '../../services/clientCampaign';
import { stateWord } from './words';

export interface Wrong { field: string; text: string }
export const Refusal = ({ error, field }: { error: Wrong | null; field: string }) =>
  error?.field === field ? <p className="fd-error" role="alert" id={`e-${field}`}>{error.text}</p> : null;

/** One line to type in, and Add. What was typed stays when it could not be added. */
export function Adder({ field, label, placeholder, busy, off, onAdd, error }: {
  field: string; label: string; placeholder: string; busy?: boolean; off?: boolean; onAdd: (text: string) => boolean | Promise<boolean>; error: Wrong | null;
}) {
  const [text, setText] = useState('');
  const add = async () => { if (!busy && !off && (text.trim() || error)) { if (await onAdd(text.trim())) setText(''); } };
  return (
    <>
      <div className="fd-adder">
        <input type="text" data-field={field} aria-label={label} placeholder={placeholder} maxLength={120} value={text} aria-invalid={error?.field === field} aria-describedby={error?.field === field ? `e-${field}` : undefined}
          onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void add(); } }} />
        <button type="button" className="fd-btn" disabled={busy || off || !text.trim()} onClick={() => void add()}>{busy ? <Loader size={15} className="spin" aria-hidden /> : <Plus size={15} aria-hidden />} Add</button>
      </div>
      <Refusal error={error} field={field} />
    </>
  );
}
export const Chip = ({ children, onRemove, name }: { children: ReactNode; onRemove?: () => void; name: string }) => (
  <span className="fd-chip"><span>{children}</span>{onRemove && <button type="button" aria-label={`Remove ${name}`} onClick={onRemove}><X size={14} aria-hidden /></button>}</span>
);

export function StatePill({ c }: { c: CampaignView }) {
  const [word, tone] = stateWord(c);
  return <span className="fd-pill" data-tone={tone}>{c.state === 'working' && <Loader size={12} className="spin" aria-hidden />}{word}</span>;
}

/** An example of what would be written. It is never the thing itself: nothing here sends. */
export function Letter({ email, writing, children, none }: { email: { to: string; subject: string; body: string; known: string } | null; writing: boolean; children?: ReactNode; none: string }) {
  return (
    <>
      <h2><Mail size={16} aria-hidden /> An example, not sent</h2>
      {writing ? <p className="fd-none"><Loader size={15} className="spin" aria-hidden /> Writing it…</p> : email ? (
        <>
          <dl><dt>To</dt><dd>{email.to}</dd><dt>Subject</dt><dd>{email.subject}</dd></dl>
          <div className="fd-mail-body">{email.body}</div>
          {email.known && <p className="fd-help">What it uses about them: {email.known}</p>}
          {children}
        </>
      ) : <p className="fd-none">{none}</p>}
    </>
  );
}

export interface Question { title: string; text: ReactNode; yes: string; no?: string; bad?: boolean; onYes: () => void | Promise<void> }
/** Asked before anything that cannot be taken back, or that is about many people at once. */
export function Sure({ q, onClose }: { q: Question; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const d = box.current; d?.showModal(); return () => d?.close(); }, []);
  return (
    <dialog ref={box} className="fd fd-sure" aria-labelledby="fd-sure-h" onCancel={e => { e.preventDefault(); if (!busy) onClose(); }} onClick={e => { if (e.target === box.current && !busy) onClose(); }}>
      <div>
        <h2 id="fd-sure-h">{q.title}</h2>
        <div className="fd-sure-t">{q.text}</div>
        <div className="fd-actions">
          <button type="button" className={`fd-btn ${q.bad ? 'fd-btn-bad' : 'fd-btn-main'}`} disabled={busy} onClick={async () => { setBusy(true); await q.onYes(); onClose(); }}>{busy && <Loader size={15} className="spin" aria-hidden />}{q.yes}</button>
          <button type="button" className="fd-btn" disabled={busy} onClick={onClose}>{q.no ?? 'Cancel'}</button>
        </div>
      </div>
    </dialog>
  );
}
export const NoBusiness = () => (
  <div className="fd fd-page"><div className="fd-card fd-say"><div><b>Set up your business first.</b><p>A campaign needs to know what you sell. It takes a few minutes, from your website.</p></div><Link to="/" className="fd-btn fd-btn-main">Set up my business</Link></div></div>
);
