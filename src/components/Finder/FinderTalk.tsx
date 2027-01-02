/**
 * One conversation, and the answer to it.
 *
 * The draft is the customer's to change. What they type stays theirs: a newer
 * draft never replaces it, and an answer that was going to go by itself stops
 * the moment they start. What the draft says that stands in none of their
 * facts is named under it, because that is what they would be held to.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus, Check, CircleAlert, Clock, Download, Loader, Paperclip, RotateCcw, Send, X } from 'lucide-react';
import { doneTalk, draftTalk, holdTalk, openTalk, saveFile, sendTalk, sortTalk, type Attached, type Sort, type TalkOpen, type TalkReply } from '../../services/clientReplies';
import { FILE_BYTES, MOST_FILES, SORTS, SORT_WORD, badFile, type Line } from '../../../worker/src/lib/clientRepliesPlan';
import { Refusal, type Wrong } from './parts';
import { cap, siteName, when, whoseAddress } from './words';

const KIND: Record<Line['kind'], string> = { first: 'Your first email', follow: 'Your follow-up', you: 'You', auto: 'Sent by itself', nudge: 'A nudge', reply: '', stop: 'Asked to be left alone', away: 'Automatic answer' };
const kb = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const newKey = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
const read = (f: File) => new Promise<Attached>((ok, no) => { const r = new FileReader(); r.onload = () => ok({ name: f.name, mime: f.type || 'application/octet-stream', size: f.size, base64: String(r.result).replace(/^data:[^,]*,/, '') }); r.onerror = () => no(r.error); r.readAsDataURL(f); });

export default function FinderTalk({ id, onChange }: { id: string; onChange: () => void }) {
  const [t, setT] = useState<TalkOpen | null>(null);
  const [lost, setLost] = useState('');
  /** What they typed, and the message it answers. Null: the draft is shown as it is. */
  const [typed, setTyped] = useState<{ body: string; last: string } | null>(null);
  const [files, setFiles] = useState<Attached[]>([]);
  const [wish, setWish] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState<Wrong | null>(null);
  const [told, setTold] = useState('');
  const key = useRef(newKey()), pick = useRef<HTMLInputElement>(null), end = useRef<HTMLDivElement>(null), live = useRef(true);

  const take = useCallback((r: TalkReply) => { if (!live.current) return false; if (r.success) { setT(r.talk); setLost(''); } return !!r.success; }, []);
  const load = useCallback(async () => { const r = await openTalk(id); if (!take(r) && live.current) setLost(r.error || 'This conversation could not be read.'); return r.success; }, [id, take]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the server answers
  useEffect(() => { live.current = true; void load().then(ok => { if (ok) onChange(); }); return () => { live.current = false; }; }, [load, onChange]);
  const reading = t?.reading;
  useEffect(() => { const x = window.setInterval(() => { if (!document.hidden) void load(); }, reading ? 6_000 : 30_000); return () => window.clearInterval(x); }, [load, reading]);
  const lines = t?.lines.length ?? 0;
  useEffect(() => { if (lines) end.current?.scrollIntoView({ block: 'nearest' }); }, [lines]);

  if (!t) return <section className="fd-card">{lost ? <div className="fd-none" role="alert"><CircleAlert size={15} aria-hidden /> {lost} <button type="button" className="fd-text" onClick={() => void load()}>Try again</button></div> : <p className="fd-none"><Loader size={14} className="spin" aria-hidden /> Opening…</p>}</section>;

  const body = typed?.body ?? t.draft, act = async (what: string, go: () => Promise<TalkReply>) => {
    setBusy(what); setError(null); setTold('');
    const r = await go();
    if (!live.current) return r;
    setBusy('');
    if (take(r)) onChange(); else { setError({ field: r.field || 'reply.body', text: r.error || 'That did not work. Try again.' }); if (r.code === 'changed') { setTyped(x => x && { ...x, last: '' }); await load(); } }
    return r;
  };
  const type = (text: string) => { if (t.autoAt) void act('hold', () => holdTalk(id)); setError(null); setTyped(x => ({ body: text, last: x?.last || t.last })); };
  const send = async () => {
    const r = await act('send', () => sendTalk(id, { last: typed?.last || t.last, key: key.current, body, files }));
    /* The same press twice is one email. After a clear no, the next press is a new one. */
    if (!r.success && !r.offline) key.current = newKey();
    if (!live.current || !r.success) return;
    key.current = newKey(); setTyped(null); setFiles([]); setTold(r.told || (r.sent ? 'Your answer has gone.' : ''));
  };
  const attach = async (list: FileList | null) => {
    const add = [...(list ?? [])], no = add.find(f => badFile(f.name));
    if (pick.current) pick.current.value = '';
    const text = files.length + add.length > MOST_FILES ? `${MOST_FILES} files at most.` : no ? `"${no.name}" is a kind of file that mail servers refuse, and the whole email with it.`
      : [...files, ...add].reduce((n, f) => n + f.size, 0) > FILE_BYTES ? 'The files are more than 5 MB together. Send a link instead.' : '';
    if (text) { setError({ field: 'reply.files', text }); return; }
    setError(null);
    try { const got = await Promise.all(add.map(read)); setFiles(x => [...x, ...got]); } catch { setError({ field: 'reply.files', text: 'That file could not be read.' }); }
  };
  const p = t.person, warn = t.unbacked.filter(x => body.includes(x)), gap = t.gap && !t.gap.startsWith('[') ? t.gap : '';
  return (
    <section className="fd-card fd-talk" aria-label={`Conversation with ${t.name}`}>
      <div className="fd-talk-head">
        <div><h2>{t.name}</h2>
          <p className="fd-help">{[p.name && `${p.name}${p.role ? `, ${p.role}` : ''}`, t.to, p.phone].filter(Boolean).join(' · ')}{p.website && <> · <a href={p.website} target="_blank" rel="noreferrer noopener">{siteName(p.website)}</a></>}{p.who?.profile && <> · <a href={p.who.profile} target="_blank" rel="noreferrer noopener">LinkedIn</a></>}</p>
          {(p.about || p.address || p.who) && <details className="fd-more"><summary>About them</summary><p className="fd-help">{[p.about, p.category && cap(p.category), p.address, whoseAddress(p.name, p.who, t.to)].filter(Boolean).map(x => x.replace(/\.?$/, '.')).join(' ')}</p></details>}
          {t.why && <p className="fd-help">{t.why}</p>}</div>
        {t.sort === 'stop' || t.sort === 'auto' ? <span className="fd-pill" data-tone={t.sort === 'stop' ? 'warn' : 'idle'}>{SORT_WORD[t.sort]}</span> : (
          <div className="fd-talk-b">
            <select aria-label="What kind of answer it is" value={t.sort} disabled={!!busy || t.reading} onChange={e => void act('sort', () => sortTalk(id, e.target.value as Sort))}>{!t.sort && <option value="">{t.reading ? 'Reading it…' : SORT_WORD['']}</option>}{SORTS.map(s => <option key={s} value={s}>{SORT_WORD[s]}</option>)}</select>
            {t.open ? <button type="button" className="fd-btn" disabled={!!busy} onClick={() => void act('done', () => doneTalk(id, true))}><Check size={15} aria-hidden /> No answer needed</button>
              : <button type="button" className="fd-btn" disabled={!!busy} onClick={() => void act('done', () => doneTalk(id, false))}><RotateCcw size={15} aria-hidden /> Keep it waiting</button>}
          </div>)}
      </div>

      <ol className="fd-lines">{t.lines.map(l => <Said key={l.id} l={l} id={id} />)}</ol>
      <div ref={end} />

      {t.no ? <p className="fd-none">{t.no}</p> : (
        <div className="fd-answer">
          {told && <p className="fd-told" role="status"><Check size={15} aria-hidden /> {told}</p>}
          {t.error && !told && <p className="fd-send-note" role="alert"><CircleAlert size={16} aria-hidden /> <span>{t.error}</span></p>}
          {t.reading && <p className="fd-none" role="status"><Loader size={14} className="spin" aria-hidden /> We are reading it and drafting an answer. That takes about a minute.</p>}
          {t.autoAt && <p className="fd-send-note" data-calm role="status"><Clock size={16} aria-hidden /> <span>This answer goes by itself {when(t.autoAt)}, unless you change it. <button type="button" className="fd-text" disabled={!!busy} onClick={() => void act('hold', () => holdTalk(id))}>Do not send it by itself</button></span></p>}
          {t.open && t.auto && !t.autoAt && t.waitWhy && <p className="fd-help">This one waits for you. {t.waitWhy}</p>}
          <label className="fd-field"><span>{t.drafted === 'nudge' && !typed ? 'They went quiet. A short nudge:' : t.drafted && !typed ? 'A drafted answer, for you to read' : 'Your answer'}</span>
            <textarea data-field="reply.body" rows={Math.min(16, Math.max(5, body.split('\n').length + 2))} maxLength={6_000} value={body} placeholder="Type your answer" aria-invalid={error?.field === 'reply.body'} aria-describedby={error?.field === 'reply.body' ? 'e-reply.body' : undefined} onChange={e => type(e.target.value)} /></label>
          {(gap || !!warn.length) && <ul className="fd-look-at">{gap && <li><CircleAlert size={15} aria-hidden /><span>They ask: {gap} Your facts do not answer it. <Link to="/replies/settings">Add a fact</Link></span></li>}{!!warn.length && <li><CircleAlert size={15} aria-hidden /><span>Check {warn.map(x => `“${x}”`).join(' and ')}: {warn.length === 1 ? 'it stands' : 'they stand'} in none of your facts.</span></li>}</ul>}
          {!typed && !!t.used.length && <details className="fd-more fd-used"><summary>The facts it uses</summary><ul>{t.used.map(f => <li key={f.id}>{f.text} {f.url ? <a href={f.url} target="_blank" rel="noreferrer noopener">{siteName(f.url)}</a> : 'You typed it.'}</li>)}</ul></details>}
          {!!files.length && <div className="fd-chips">{files.map((f, i) => <span key={f.name + i} className="fd-chip"><span>{f.name}, {kb(f.size)}</span><button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(x => x.filter((_, j) => j !== i))}><X size={14} aria-hidden /></button></span>)}</div>}
          <Refusal error={error} field="reply.body" /><Refusal error={error} field="reply.files" />
          {error && !/^reply\./.test(error.field) && <p className="fd-error" role="alert">{error.text}</p>}
          <input ref={pick} type="file" multiple hidden data-field="reply.files" onChange={e => void attach(e.target.files)} />
          <div className="fd-lead-b">
            <button type="button" className="fd-btn fd-btn-main" disabled={!!busy || !body.trim() || !t.canSend} onClick={() => void send()}>{busy === 'send' ? <Loader size={15} className="spin" aria-hidden /> : <Send size={15} aria-hidden />} Send</button>
            <button type="button" className="fd-btn" disabled={!!busy} onClick={() => pick.current?.click()}><Paperclip size={15} aria-hidden /> Attach</button>
            {t.link && !body.includes(t.link) && <button type="button" className="fd-btn" disabled={!!busy} onClick={() => type(`${body.trimEnd()}${body.trim() ? '\n\n' : ''}${t.link}`)}><CalendarPlus size={15} aria-hidden /> Add booking link</button>}
            {!t.reading && <button type="button" className="fd-text" disabled={!!busy} aria-expanded={wish !== null} onClick={() => setWish(w => (w === null ? '' : null))}>{t.draft ? 'Write it again' : 'Draft one for me'}</button>}
          </div>
          {wish !== null && <form className="fd-adder" onSubmit={async e => { e.preventDefault(); if ((await act('draft', () => draftTalk(id, wish))).success) { setTyped(null); setWish(null); } }}>
            <input type="text" aria-label="What should be different" placeholder="What should it say? For example: shorter, offer a call" maxLength={300} value={wish} onChange={e => setWish(e.target.value)} autoFocus />
            <button type="submit" className="fd-btn" disabled={!!busy}>{busy === 'draft' && <Loader size={15} className="spin" aria-hidden />} Write</button></form>}
          {busy === 'draft' && <p className="fd-help" role="status">This takes up to half a minute.{typed ? ' It replaces what is in the box.' : ''}</p>}
          {!t.canSend && <p className="fd-help">Nothing can be sent yet: our mailboxes are not ready.</p>}
        </div>
      )}
    </section>
  );
}

/** One message. Ours from the campaign are folded: the customer has read them, and what matters is what came back. */
function Said({ l, id }: { l: Line; id: string }) {
  const [no, setNo] = useState('');
  const words = <div className="fd-mail-body">{l.body || 'The message was empty.'}</div>;
  const state = l.status === 'ready' ? 'Waits for our mail server' : l.status === 'sending' ? 'On its way' : l.status === 'failed' ? 'Did not arrive' : l.status === 'bounced' ? 'Came back' : l.status === 'unsure' ? 'Not sure it arrived' : '';
  const top = <span className="fd-line-top"><b>{l.us ? KIND[l.kind] : l.who}</b>{!l.us && KIND[l.kind] && <span className="fd-pill" data-tone={l.kind === 'stop' ? 'warn' : 'idle'}>{KIND[l.kind]}</span>}{state && <span className="fd-pill" data-tone={l.status === 'ready' || l.status === 'sending' ? 'idle' : 'warn'}>{state}</span>}<small>{when(l.at)}</small></span>;
  return (
    <li className="fd-line" data-us={l.us ? '1' : undefined}>
      {l.kind === 'first' || l.kind === 'follow' || l.kind === 'away' ? <details><summary>{top}<span className="fd-line-sub">{l.subject || l.body}</span></summary>{words}</details> : <>{top}{words}</>}
      {!!l.files.length && <ul className="fd-line-files">{l.files.map((f, i) => <li key={f.name + i}>{f.kept ? <button type="button" className="fd-text" onClick={async () => setNo(await saveFile(id, l.id, i, f.name))}><Download size={14} aria-hidden /> {f.name}, {kb(f.size)}</button> : <span className="fd-help"><Paperclip size={13} aria-hidden /> {f.name}{l.us ? '' : ', not kept'}</span>}</li>)}</ul>}
      {no && <p className="fd-error" role="alert">{no}</p>}
    </li>
  );
}
