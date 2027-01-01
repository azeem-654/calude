/**
 * Everything of this business workspace that waits for the customer's yes, in
 * one place: businesses found by each campaign, emails written for the approved,
 * and what AI Autopilot asks.
 *
 * Approving here is approving a list that can be read first: how many, what
 * they are, and an example of what one of them would get.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, CircleAlert, Loader, Mail, PenLine } from 'lucide-react';
import { approvePeople, readPeople, refreshCampaigns, useCampaigns, type CampaignView, type People } from '../../services/clientCampaign';
import { Letter, NoBusiness, Sure, type Question } from './parts';
import { useBusiness } from './useBusiness';
import { businesses, cap, many, notSent } from './words';
import './finder.css';

export default function FinderApprovals() {
  const { pulse, project, state } = useBusiness();
  const list = useCampaigns(project?.id);
  const [ask, setAsk] = useState<Question | null>(null);
  const [told, setTold] = useState('');
  if (state === 'loading' || (project && list.state === 'loading')) return <div className="fd fd-wait" role="status"><Loader size={16} className="spin" /> Looking for what waits for you…</div>;
  if (!project && state === 'ready') return <NoBusiness />;
  const waiting = list.rows.filter(c => c.counts.waiting > 0);
  const mails = list.rows.filter(c => c.mails.read > 0);
  const cards = (project && pulse?.board[project.id] ? pulse.board[project.id] : []).filter(c => c.status === 'awaiting');
  const bad = state === 'unreadable' || list.state === 'unreadable';
  return (
    <div className="fd fd-page fd-mid" data-testid="fd-approvals">
      <header className="fd-head"><div><h1>Approvals</h1><p>Nobody is written to without your yes.</p></div></header>
      {told && <p className="fd-told" role="status"><Check size={15} aria-hidden /> {told}</p>}
      {bad && <div className="fd-card fd-say" role="alert"><CircleAlert size={18} aria-hidden /><div><b>What waits for you could not be read just now.</b></div>{project && <button type="button" className="fd-btn" onClick={() => void refreshCampaigns(project.id)}>Try again</button>}</div>}
      {!!mails.length && (
        <section className="fd-card" aria-labelledby="fd-read"><h2 id="fd-read">Emails to read before they go</h2>
          <ul className="fd-list">{mails.map(c => <li key={c.id}><Link to={`/campaigns/${encodeURIComponent(c.id)}?tab=sending`}><Mail size={15} aria-hidden /><span><b>{c.name}</b><small>{many(c.mails.read, 'email', 'emails')}</small></span><ArrowRight size={14} aria-hidden /></Link></li>)}</ul></section>
      )}
      {waiting.map(c => <Batch key={c.id} c={c} setAsk={setAsk} onDone={setTold} />)}
      {!!cards.length && project && (
        <section className="fd-card" aria-labelledby="fd-auto"><h2 id="fd-auto">From AI Autopilot</h2>
          <ul className="fd-list">{cards.slice(0, 10).map(c => <li key={c.id}><Link to={`/autopilot?project=${encodeURIComponent(project.id)}`}><PenLine size={15} aria-hidden /><span><b>{c.summary}</b>{c.because && <small>{c.because}</small>}</span><ArrowRight size={14} aria-hidden /></Link></li>)}
            {cards.length > 10 && <li className="fd-note-line">And {cards.length - 10} more there.</li>}</ul></section>
      )}
      {!bad && !waiting.length && !mails.length && !cards.length && (
        <section className="fd-card fd-empty"><h2><Check size={18} aria-hidden /> Nothing waits for you</h2>
          <p>{list.rows.some(c => c.state === 'working') ? 'We are still finding people. They appear here to check.' : list.rows.length ? 'You have answered everything. Ask a campaign for more people when you want them.' : 'When a campaign finds people, they come here first.'}</p>
          <Link to="/campaigns" className="fd-btn">Open campaigns <ArrowRight size={16} aria-hidden /></Link></section>
      )}
      {ask && <Sure q={ask} onClose={() => setAsk(null)} />}
    </div>
  );
}

function Batch({ c, setAsk, onDone }: { c: CampaignView; setAsk: (q: Question) => void; onDone: (told: string) => void }) {
  const [p, setP] = useState<People | null>(null);
  const [error, setError] = useState('');
  const [turn, setTurn] = useState(0);
  const n = c.counts.waiting;
  useEffect(() => {
    let live = true;
    void readPeople(c.id, 'waiting').then(r => { if (!live) return; if (r.success) { setP(r); setError(''); } else setError('The list could not be read.'); });
    return () => { live = false; };
  }, [c.id, n, turn]);
  const noun = c.kind === 'import' ? (x: number) => many(x, 'person', 'people') : businesses;
  const to = `/campaigns/${encodeURIComponent(c.id)}?tab=people`;
  const go = () => {
    if (!p) return;
    setAsk({
      title: `Approve ${noun(p.total)}?`, yes: `Approve ${p.total.toLocaleString()}`, text: <p>{notSent(c.sendOn)}</p>,
      onYes: async () => {
        const r = await approvePeople(c.id, { all: true, before: p.last, expect: p.total });
        if (!r.success) { setError(r.error || 'That did not work. Try again.'); setTurn(x => x + 1); return; }
        onDone(`${c.name}: ${noun(r.approved)} approved.${r.left ? ` ${many(r.left, 'has', 'have')} asked not to be emailed, and ${r.left === 1 ? 'was' : 'were'} left out.` : ''}`);
      },
    });
  };
  return (
    <section className="fd-card fd-batch" aria-label={c.name}>
      <div>
        <h2>{c.name}</h2>
        <p className="fd-batch-n">{noun(n)} to check{c.state === 'working' ? ', and still looking' : ''}</p>
        {!!p?.kinds.length && <ul className="fd-bars">{p.kinds.map(k => <li key={k.kind}><span>{cap(k.kind)}</span><b>{k.n.toLocaleString()}</b><i style={{ width: `${Math.max(4, Math.round((k.n / p.total) * 100))}%` }} aria-hidden /></li>)}</ul>}
        {!!p?.noSite && c.kind === 'find' && <p className="fd-help">{many(p.noSite, 'has', 'have')} no website, so {p.noSite === 1 ? 'it was' : 'they were'} judged by {p.noSite === 1 ? 'its' : 'their'} directory entry alone.</p>}
        {error && <p className="fd-error" role="alert">{error}</p>}
        <div className="fd-actions"><Link to={to} className="fd-btn">Look through them</Link>
          {c.status === 'on' && <button type="button" className="fd-btn fd-btn-main" disabled={!p} onClick={go}><Check size={16} aria-hidden /> Approve all {(p?.total ?? n).toLocaleString()}</button>}</div>
      </div>
      <div className="fd-mail fd-mail-in"><Letter email={c.email} writing={c.job === 'write'} none="No example email is written yet. Open the campaign to ask for one." /></div>
    </section>
  );
}
