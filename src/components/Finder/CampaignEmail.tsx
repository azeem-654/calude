/** What a campaign says: the offer, the problem it solves, and an example written from them. */
import { useEffect, useRef, useState } from 'react';
import { Loader } from 'lucide-react';
import { writeCampaign } from '../../services/clientCampaign';
import type { TabProps } from './FinderCampaign';
import { Letter } from './parts';

export default function CampaignEmail({ c, act, save, busy, working }: TabProps) {
  const [words, setWords] = useState({ offer: c.brief.offer, problem: c.brief.problem });
  const [touched, setTouched] = useState(false);
  const [note, setNote] = useState('');
  /* Filled in by the draft, or changed in the chat, while this was open and nothing typed here. */
  const now = touched ? words : { offer: c.brief.offer, problem: c.brief.problem };
  const dirty = now.offer.trim() !== c.brief.offer || now.problem.trim() !== c.brief.problem;
  const left = useRef({ now, dirty, save });
  useEffect(() => { left.current = { now, dirty, save }; });
  /* Going to another tab keeps what was typed. */
  useEffect(() => () => { const l = left.current; if (l.dirty) void l.save({ offer: l.now.offer.trim(), problem: l.now.problem.trim() }); }, []);
  const set = (k: 'offer' | 'problem', v: string) => { setTouched(true); setWords({ ...now, [k]: v }); };
  const keep = async () => !dirty || await save({ offer: now.offer.trim(), problem: now.problem.trim() });
  const rewrite = async (change = '') => { if (await keep()) { setTouched(false); if (await act('write', () => writeCampaign(c.id, c.email?.ref ?? '', change))) setNote(''); } };
  const writing = busy === 'write' || (working && c.job === 'write');
  const people = c.counts.waiting + c.counts.approved > 0;
  const can = people && !busy && !working && c.status === 'on' && !c.failed;
  return (
    <section className="fd-card fd-stack" aria-label="Email">
      <label className="fd-field"><span>What you offer them</span><textarea rows={2} maxLength={400} data-field="campaign.offer" value={now.offer} onChange={e => set('offer', e.target.value)} onBlur={() => void keep()} /></label>
      <label className="fd-field"><span>Why they need it</span><textarea rows={2} maxLength={400} data-field="campaign.problem" value={now.problem} onChange={e => set('problem', e.target.value)} onBlur={() => void keep()} /></label>
      <div className="fd-mail fd-mail-in" aria-busy={writing}>
        <Letter email={c.email} writing={writing} none={c.emailFailed ? `${c.emailFailed} The people found are still there to check.` : people ? 'No example is written yet.' : 'An example is written when the first people are found.'}>
          {c.emailFailed && <p className="fd-error">{c.emailFailed}</p>}
          {(c.email?.old || dirty) && <p className="fd-help">This was written before you changed the words above.</p>}
          <div className="fd-adder">
            <input type="text" maxLength={300} aria-label="Ask for a change to the email" placeholder="Ask for a change: shorter, friendlier…" value={note} onChange={e => setNote(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && note.trim() && can) { e.preventDefault(); void rewrite(note.trim()); } }} />
            <button type="button" className="fd-btn" disabled={!can} onClick={() => void rewrite(note.trim())}>Rewrite</button>
          </div>
        </Letter>
        {!c.email && !writing && people && <button type="button" className="fd-btn" disabled={!can} onClick={() => void rewrite()}>{busy === 'write' && <Loader size={15} className="spin" aria-hidden />} Write an example</button>}
      </div>
      <p className="fd-help">Each business gets its own email, written from what its website and listing say. This is one of them, to agree the style on.</p>
    </section>
  );
}
