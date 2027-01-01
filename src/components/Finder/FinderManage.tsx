/**
 * Automatic management, on the Campaigns screen (docs/CLIENT-FINDER-PLAN.md §7
 * step 6): the switch, the day's limit for all campaigns together, what needs
 * the customer's yes, and everything it did, with the reason.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader } from 'lucide-react';
import { moreCampaign, type CampaignView } from '../../services/clientCampaign';
import { refreshManage, setManage, useManage, type Did, type ManageReply, type Suggestion } from '../../services/clientManage';
import { setSending } from '../../services/clientSending';
import { STYLE_MIN } from '../../../worker/src/lib/clientManagePlan';
import { Refusal, type Wrong } from './parts';
import { ago } from './words';

const FEW = 5;

export default function FinderManage({ projectId, rows }: { projectId: string; rows: CampaignView[] }) {
  const { manage: m, bad } = useManage(projectId);
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState<Wrong | null>(null);
  const [all, setAll] = useState(false);

  if (!m) return <section className="fd-card" aria-label="Automatic management">{bad
    ? <p className="fd-none" role="alert">Automatic management could not be read. <button type="button" className="fd-text" onClick={() => void refreshManage(projectId)}>Try again</button></p>
    : <p className="fd-none" role="status"><Loader size={14} className="spin" aria-hidden /> Reading…</p>}</section>;

  /* What their campaigns may send now, added up: a limit to begin with that changes nothing. */
  const sum = rows.filter(c => c.sendOn).reduce((n, c) => n + c.sending.perDay, 0) || 20;
  const was = m.dayCap ? String(m.dayCap) : '', cap = typed ?? (was || (m.auto ? '' : String(sum)));
  const act = async (name: string, run: () => Promise<Pick<ManageReply, 'success' | 'error' | 'field'>>) => {
    if (busy) return;
    setBusy(name); setError(null);
    const r = await run();
    setBusy('');
    if (r.success) { if (name !== 'suggest') setTyped(null); } else setError({ field: r.field || (name.startsWith('s-') ? name : 'manage.cap'), text: r.error || 'That did not work. Try again.' });
  };
  const num = (v: string) => (v.trim() === '' ? '' as const : Number(v));
  const save = (auto?: boolean) => act(auto === undefined ? 'cap' : 'auto', () => setManage(projectId, { auto, dayCap: auto === false ? undefined : num(cap) }));
  const yes = (s: Suggestion) => act(`s-${s.campaignId}`, async () => {
    const r = s.kind === 'raise' ? await setSending(s.campaignId, { perDay: s.to }) : await moreCampaign(s.campaignId);
    if (r.success) await refreshManage(projectId);
    return r;
  });
  const { a, b, share } = m.styles, compared = a.people >= STYLE_MIN && b.people >= STYLE_MIN;

  return (
    <section className="fd-card fd-stack fd-manage" aria-labelledby="fd-manage-h" data-testid="fd-manage">
      <div className="fd-people-top">
        <div><h2 id="fd-manage-h">Automatic management <span className="fd-pill" data-tone={m.auto ? 'good' : 'idle'}>{m.auto ? 'On' : 'Off'}</span></h2>
          <p className="fd-help">{!m.auto ? 'We can move your emails to the campaigns that bring interested people, and pause those that bring nobody.'
            : m.learnt ? 'Your emails go to the campaigns that bring interested people. It is worked out again every hour.' : 'Every campaign gets an even share for now. Once fifty people have had five days to answer, emails move to what works.'}</p></div>
      </div>
      <form className="fd-manage-cap" onSubmit={e => { e.preventDefault(); void save(m.auto ? undefined : true); }}>
        <label className="fd-field"><span>Most emails in one day <small>all campaigns together, follow-ups too</small></span>
          <input type="number" min={1} max={2000} inputMode="numeric" data-field="manage.cap" aria-invalid={error?.field === 'manage.cap'} value={cap} onChange={e => { setTyped(e.target.value); setError(null); }} /></label>
        {m.auto ? typed !== null && typed !== was && <button type="submit" className="fd-btn fd-btn-main" disabled={!!busy}>{busy === 'cap' && <Loader size={15} className="spin" aria-hidden />} Save</button>
          : <button type="submit" className="fd-btn fd-btn-main" disabled={!!busy}>{busy === 'auto' && <Loader size={15} className="spin" aria-hidden />} Switch it on</button>}
        {m.auto ? <button type="button" className="fd-btn" disabled={!!busy} onClick={() => void save(false)}>Switch it off</button>
          : cap !== was && <button type="button" className="fd-text" disabled={!!busy} onClick={() => void save()}>{cap.trim() ? 'Only set this limit' : 'Take the limit away'}</button>}
      </form>
      <Refusal error={error} field="manage.cap" />
      {(m.today > 0 || m.dayCap > 0) && <p className="fd-help">{m.today.toLocaleString()} sent today{m.dayCap ? ` of ${m.dayCap.toLocaleString()} at most` : ''}. The day ends at midnight UTC.</p>}

      {!!m.suggestions.length && <div><h3>This needs your yes</h3>
        <ul className="fd-asks">{m.suggestions.map(s => <li key={`${s.kind}${s.campaignId}`}>
          <span><Link to={`/campaigns/${encodeURIComponent(s.campaignId)}`}>{s.campaign}</Link><small>{s.text}</small><Refusal error={error} field={`s-${s.campaignId}`} /></span>
          <button type="button" className="fd-btn" disabled={!!busy} onClick={() => void yes(s)}>{busy === `s-${s.campaignId}` && <Loader size={15} className="spin" aria-hidden />}{s.button}</button></li>)}</ul></div>}

      {!!m.log.length && <div><h3>What was done</h3>
        <ol className="fd-did">{m.log.slice(0, all ? undefined : FEW).map((d, i) => <Line key={`${d.at}${i}`} d={d} />)}</ol>
        {m.log.length > FEW && <button type="button" className="fd-text" onClick={() => setAll(x => !x)}>{all ? 'Show fewer' : `Show all ${m.log.length}`}</button>}</div>}

      <details className="fd-more"><summary>What it does, and what it never does</summary>
        <div className="fd-stack">
          <ul className="fd-plain">
            <li>It shares the day’s emails among the campaigns that are sending. One that brings more interested people gets more, never past its own limit.</li>
            <li>It pauses a campaign after 200 people when nobody was interested or asked anything, and tells you.</li>
            <li>It tries two ways to open an email and uses the better one more.</li>
            <li>It never approves people, never raises a limit, and never starts a campaign. You do that.</li>
            <li>On or off: a campaign is paused when one address in ten turns out not to exist, five at least. That many harm all sending.</li>
          </ul>
          {a.people + b.people > 0 && <p className="fd-help">Opening with something about them: {a.good.toLocaleString()} useful answers from {a.people.toLocaleString()} people. Opening with a question about their problem: {b.good.toLocaleString()} from {b.people.toLocaleString()}. {!compared ? `Compared once each has ${STYLE_MIN}.` : share === 50 ? 'Too close to call, so each opens half.' : `The ${share > 50 ? 'second' : 'first'} opens four of five new ones.`}</p>}
        </div>
      </details>
    </section>
  );
}
const Line = ({ d }: { d: Did }) => (
  <li><span>{d.campaign && <b>{d.campaign}. </b>}{d.text}</span><small>{ago(d.at)}</small></li>
);
