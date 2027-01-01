/** What went out for this business workspace, what came back, and what did not arrive. */
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, CircleAlert, Loader, Send } from 'lucide-react';
import { replies, sentMails, type MailView, type ReplyView } from '../../services/clientSending';
import { NoBusiness } from './parts';
import { useBusiness } from './useBusiness';
import { when } from './words';
import './finder.css';

type Show = 'sent' | 'replies' | 'not';
const SHOWS: [Show, string][] = [['sent', 'Sent'], ['replies', 'Answers'], ['not', 'Did not arrive']];
interface Data { show: Show; project: string; total: number; mails: (MailView & { answered: boolean })[]; replies: ReplyView[] }

export default function FinderSent() {
  const { project, state } = useBusiness();
  const [params, setParams] = useSearchParams();
  const show = SHOWS.find(s => s[0] === params.get('show'))?.[0] ?? 'sent';
  const [data, setData] = useState<Data | null>(null);
  const [bad, setBad] = useState(false);
  const [more, setMore] = useState(false);
  const pid = project?.id;
  const load = useCallback(async (what: Show, was: Data | null) => {
    if (!pid) return;
    const at = was ? was.mails.length + was.replies.length : 0;
    const r = what === 'replies' ? { ...await replies(pid, at), mails: [] } : { ...await sentMails(pid, what, at), replies: [] };
    if (!r.success) { setBad(true); return; }
    setBad(false); setData({ show: what, project: pid, total: r.total, mails: [...(was?.mails ?? []), ...r.mails], replies: [...(was?.replies ?? []), ...r.replies] });
  }, [pid]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the server answers
  useEffect(() => { void load(show, null); }, [load, show]);

  if (state === 'loading') return <div className="fd fd-wait" role="status"><Loader size={16} className="spin" /> Opening…</div>;
  if (!project) return state === 'ready' ? <NoBusiness /> : <div className="fd fd-wait" role="alert"><CircleAlert size={16} /> This could not be read just now.</div>;
  const d = data?.show === show && data.project === pid ? data : null;
  const rows = d ? d.mails.length + d.replies.length : 0;
  return (
    <div className="fd fd-page fd-mid" data-testid="fd-sent">
      <header className="fd-head"><div><h1>Sent</h1><p>Every email written for {project.name}, and what people answered.</p></div></header>
      <section className="fd-card" aria-label={SHOWS.find(s => s[0] === show)![1]}>
        <div className="fd-segs fd-sent-segs" role="group" aria-label="Show">{SHOWS.map(([k, label]) => <button key={k} type="button" className="fd-seg" aria-pressed={show === k} onClick={() => setParams(k === 'sent' ? {} : { show: k }, { replace: true })}>{label}{d && show === k ? <b>{d.total.toLocaleString()}</b> : null}</button>)}</div>
        {bad ? <div className="fd-none" role="alert"><CircleAlert size={15} aria-hidden /> This list could not be read. <button type="button" className="fd-text" onClick={() => void load(show, null)}>Try again</button></div>
          : !d ? <p className="fd-none"><Loader size={14} className="spin" aria-hidden /> Reading…</p>
          : !rows ? <div className="fd-none"><span>{show === 'sent' ? 'No email has gone out yet. You start sending on a campaign’s Sending tab.' : show === 'replies' ? 'Nobody has answered yet.' : 'Nothing came back.'}</span>{show === 'sent' && <Link to="/campaigns" className="fd-text">Open campaigns <ArrowRight size={14} aria-hidden /></Link>}</div>
          : <ul className="fd-mails">
            {d.mails.map(m => (
              <li key={m.id} className="fd-mail-item">
                <details><summary><span className="fd-mail-top"><span><b>{m.to}</b><small>{m.subject}</small></span><span className="fd-sent-side">{m.answered && <span className="fd-pill" data-tone="good">Answered</span>}{m.bounced && <span className="fd-pill" data-tone="warn">Came back</span>}<small>{m.step ? `Follow-up ${m.step}, ` : ''}{when(m.sentAt || m.createdAt)}</small></span></span></summary>
                  <p className="fd-help">To {m.email}{m.campaign ? ` · ${m.campaign}` : ''}</p>
                  <div className="fd-mail-body">{m.body}</div>{m.error && <p className="fd-help">{m.error}</p>}</details>
              </li>))}
            {d.replies.map(r => (
              <li key={r.id} className="fd-mail-item">
                <div className="fd-mail-top"><div><b>{r.business || r.fromName || r.email}</b><small>{[r.fromName !== r.business && r.fromName, r.email].filter(Boolean).join(', ')}</small></div><span className="fd-sent-side">{r.kind !== 'reply' && <span className="fd-pill" data-tone={r.kind === 'stop' ? 'warn' : 'idle'}>{r.kind === 'stop' ? 'Asked to be left alone' : 'Automatic answer'}</span>}<small>{when(r.at)}</small></span></div>
                <div className="fd-mail-body">{r.body || 'The message was empty.'}</div>
                {r.kind === 'stop' && <p className="fd-help">They are on your do-not-email list. No campaign of yours writes to them again.</p>}
                <div className="fd-lead-b">{r.kind === 'reply' && <a className="fd-btn" href={`mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent(/^re:/i.test(r.subject) ? r.subject : `Re: ${r.subject}`)}`}><Send size={14} aria-hidden /> Answer in my mail app</a>}
                  {r.toBody && <details className="fd-more fd-was"><summary>What they were sent</summary><div className="fd-mail-body">{r.toBody}</div></details>}</div>
              </li>))}
          </ul>}
        {d && rows < d.total && <button type="button" className="fd-btn" disabled={more} onClick={async () => { setMore(true); await load(show, d); setMore(false); }}>{more && <Loader size={15} className="spin" aria-hidden />} Show more of {d.total.toLocaleString()}</button>}
      </section>
    </div>
  );
}
