/**
 * The Inbox: everybody who wrote back, who still waits for an answer, and one
 * conversation with the answer drafted for it (FinderTalk.tsx). On a phone the
 * list and the conversation are two screens, by the address, so Back works.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CircleAlert, Loader, MessagesSquare, Settings2 } from 'lucide-react';
import { listTalks, refreshTalks, type Box, type TalkPage, type TalkView } from '../../services/clientReplies';
import { SORT_WORD } from '../../../worker/src/lib/clientRepliesPlan';
import FinderTalk from './FinderTalk';
import { NoBusiness } from './parts';
import { useBusiness } from './useBusiness';
import { sortTone, when } from './words';
import './finder.css';

const BOXES: [Box, string][] = [['open', 'Waiting for you'], ['hot', 'Interested'], ['all', 'Everyone']];
const EMPTY: Record<Box, string> = {
  open: 'Nobody waits for an answer.', hot: 'Nobody has shown interest yet. Those who do appear here first.', all: 'Nobody has written back yet. Answers to your campaigns arrive here.',
};

export default function FinderInbox() {
  const { project, state } = useBusiness();
  const [params, setParams] = useSearchParams();
  const box = BOXES.find(b => b[0] === params.get('show'))?.[0] ?? 'open', who = params.get('who') ?? '', pid = project?.id;
  const [page, setPage] = useState<(TalkPage & { project: string }) | null>(null);
  const [bad, setBad] = useState(false);
  const [more, setMore] = useState(false);
  const now = useRef(''), wide = useRef(false);
  const load = useCallback(async (show: Box, was: TalkView[] = []) => {
    if (!pid) return;
    const r = await listTalks(pid, show, was.length);
    if (now.current !== `${pid} ${show}`) return;
    if (!r.success) { setBad(true); return; }
    wide.current = was.length > 0;
    setBad(false); setPage({ ...r, project: pid, talks: [...was, ...r.talks.filter(t => !was.some(w => w.id === t.id))] });
  }, [pid]);
  useEffect(() => {
    now.current = `${pid} ${box}`;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the server answers
    void load(box);
    /* Left alone once more than the first page is open: reading it again would fold the list up. */
    const t = window.setInterval(() => { if (!document.hidden && !wide.current) void load(box); }, 30_000);
    return () => window.clearInterval(t);
  }, [load, box, pid]);
  /** Something changed in the conversation: the list, the menu's number and the dashboard follow. */
  const changed = useCallback(() => { void load(box); if (pid) void refreshTalks(pid); }, [load, box, pid]);
  const go = (next: { who?: string; show?: Box }) => setParams(p => {
    const q = new URLSearchParams(p), show = next.show ?? box;
    if (show === 'open') q.delete('show'); else q.set('show', show);
    if (next.who) q.set('who', next.who); else q.delete('who');
    return q;
  });

  if (state === 'loading') return <div className="fd fd-wait" role="status"><Loader size={16} className="spin" /> Opening your Inbox…</div>;
  if (!project) return state === 'ready' ? <NoBusiness /> : <div className="fd fd-wait" role="alert"><CircleAlert size={16} /> Your Inbox could not be read just now.</div>;
  const mine = page && page.project === pid ? page : null, d = mine?.show === box ? mine : null, counts = mine?.counts;
  return (
    <div className="fd fd-page fd-inbox" data-testid="fd-inbox" data-who={who ? '1' : undefined}>
      <header className="fd-head">
        <div><h1>Inbox</h1><p>What people answered to {project.name}.</p></div>
        <Link to="/replies/settings" className="fd-btn"><Settings2 size={16} aria-hidden /> How we answer</Link>
      </header>
      <div className="fd-inbox-cols">
        <section className="fd-card fd-inbox-list" aria-label="Conversations">
          <div className="fd-segs fd-sent-segs" role="group" aria-label="Show">{BOXES.map(([k, label]) => <button key={k} type="button" className="fd-seg" aria-pressed={box === k} onClick={() => go({ show: k })}>{label}{counts ? <b>{counts[k].toLocaleString()}</b> : null}</button>)}</div>
          {bad && !d ? <div className="fd-none" role="alert"><CircleAlert size={15} aria-hidden /> The list could not be read. <button type="button" className="fd-text" onClick={() => void load(box)}>Try again</button></div>
            : !d ? <p className="fd-none"><Loader size={14} className="spin" aria-hidden /> Reading…</p>
            : !d.talks.length ? <p className="fd-none">{EMPTY[box]}</p>
            : <ul className="fd-talks">{d.talks.map(t => (
              <li key={t.id}><button type="button" aria-current={who === t.id ? 'true' : undefined} data-new={t.unread ? '1' : undefined} onClick={() => go({ who: t.id })}>
                <span className="fd-talk-top"><b>{t.name}</b><small>{when(t.at)}</small></span>
                <span className="fd-talk-said">{t.said || 'The message was empty.'}</span>
                <span className="fd-talk-tags"><span className="fd-pill" data-tone={sortTone(t.sort)}>{t.reading ? 'Reading it' : SORT_WORD[t.sort]}</span>{!t.open ? null : t.autoAt ? <small>Answer goes {when(t.autoAt)}</small> : t.drafted ? <small>{t.drafted === 'nudge' ? 'Gone quiet, a nudge is drafted' : 'An answer is drafted'}</small> : null}{t.unread && <span className="fd-sr">Not opened yet</span>}</span>
              </button></li>))}</ul>}
          {d && d.talks.length < d.counts[box] && <button type="button" className="fd-btn" disabled={more} onClick={async () => { setMore(true); await load(box, d.talks); setMore(false); }}>{more && <Loader size={15} className="spin" aria-hidden />} Show more</button>}
        </section>
        <div className="fd-inbox-talk">
          {who ? <><button type="button" className="fd-text fd-inbox-back" onClick={() => go({})}><ArrowLeft size={15} aria-hidden /> All conversations</button><FinderTalk key={who} id={who} onChange={changed} /></>
            : <section className="fd-card fd-empty"><h2><MessagesSquare size={18} aria-hidden /> Choose a conversation</h2><p>You see everything written so far, and an answer drafted from your facts. It goes when you press Send.</p></section>}
        </div>
      </div>
    </div>
  );
}
