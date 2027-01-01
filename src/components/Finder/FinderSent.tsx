/** What went out for this business workspace, and what did not arrive. What people answered is the Inbox. */
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CircleAlert, Loader } from 'lucide-react';
import { sentMails, type MailView } from '../../services/clientSending';
import { NoBusiness } from './parts';
import { useBusiness } from './useBusiness';
import { when } from './words';
import './finder.css';

type Show = 'sent' | 'not';
const SHOWS: [Show, string][] = [['sent', 'Sent'], ['not', 'Did not arrive']];
interface Data { show: Show; project: string; total: number; mails: (MailView & { answered: boolean })[] }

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
    const r = await sentMails(pid, what, was?.mails.length ?? 0);
    if (!r.success) { setBad(true); return; }
    setBad(false); setData({ show: what, project: pid, total: r.total, mails: [...(was?.mails ?? []), ...r.mails] });
  }, [pid]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the server answers
  useEffect(() => { void load(show, null); }, [load, show]);

  /* Notices sent before the Inbox was built lead here. */
  if (params.get('show') === 'replies') return <Navigate to="/replies" replace />;
  if (state === 'loading') return <div className="fd fd-wait" role="status"><Loader size={16} className="spin" /> Opening…</div>;
  if (!project) return state === 'ready' ? <NoBusiness /> : <div className="fd fd-wait" role="alert"><CircleAlert size={16} /> This could not be read just now.</div>;
  const d = data?.show === show && data.project === pid ? data : null;
  const rows = d?.mails.length ?? 0;
  return (
    <div className="fd fd-page fd-mid" data-testid="fd-sent">
      <header className="fd-head"><div><h1>Sent</h1><p>Every email written for {project.name}. What people answer is in your <Link to="/replies">Inbox</Link>.</p></div></header>
      <section className="fd-card" aria-label={SHOWS.find(s => s[0] === show)![1]}>
        <div className="fd-segs fd-sent-segs" role="group" aria-label="Show">{SHOWS.map(([k, label]) => <button key={k} type="button" className="fd-seg" aria-pressed={show === k} onClick={() => setParams(k === 'sent' ? {} : { show: k }, { replace: true })}>{label}{d && show === k ? <b>{d.total.toLocaleString()}</b> : null}</button>)}</div>
        {bad ? <div className="fd-none" role="alert"><CircleAlert size={15} aria-hidden /> This list could not be read. <button type="button" className="fd-text" onClick={() => void load(show, null)}>Try again</button></div>
          : !d ? <p className="fd-none"><Loader size={14} className="spin" aria-hidden /> Reading…</p>
          : !rows ? <div className="fd-none"><span>{show === 'sent' ? 'No email has gone out yet. You start sending on a campaign’s Sending tab.' : 'Nothing came back.'}</span>{show === 'sent' && <Link to="/campaigns" className="fd-text">Open campaigns <ArrowRight size={14} aria-hidden /></Link>}</div>
          : <ul className="fd-mails">
            {d.mails.map(m => (
              <li key={m.id} className="fd-mail-item">
                <details><summary><span className="fd-mail-top"><span><b>{m.to}</b><small>{m.subject}</small></span><span className="fd-sent-side">{m.answered && <span className="fd-pill" data-tone="good">Answered</span>}{m.bounced && <span className="fd-pill" data-tone="warn">Came back</span>}<small>{m.step ? `Follow-up ${m.step}, ` : ''}{when(m.sentAt || m.createdAt)}</small></span></span></summary>
                  <p className="fd-help">To {m.email}{m.campaign ? ` · ${m.campaign}` : ''}</p>
                  <div className="fd-mail-body">{m.body}</div>{m.error && <p className="fd-help">{m.error}</p>}</details>
              </li>))}
          </ul>}
        {d && rows < d.total && <button type="button" className="fd-btn" disabled={more} onClick={async () => { setMore(true); await load(show, d); setMore(false); }}>{more && <Loader size={15} className="spin" aria-hidden />} Show more of {d.total.toLocaleString()}</button>}
      </section>
    </div>
  );
}
