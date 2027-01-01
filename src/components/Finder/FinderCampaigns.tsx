/**
 * The campaigns of one business workspace (docs/CLIENT-FINDER-PLAN.md §7 step 3).
 *
 * What AI Autopilot already runs for this business is listed under them, where
 * it is still worked: those do send, and hiding them would hide mail going out.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CircleAlert, Loader, Pause, Play, Plus } from 'lucide-react';
import { creditMoney } from '../../../worker/src/lib/allowances';
import { fetchWorkflows, type ProjectWorkflow } from '../../services/autopilot';
import { refreshCampaigns, useCampaigns, type CampaignView } from '../../services/clientCampaign';
import { holdAll, useManage } from '../../services/clientManage';
import FinderManage from './FinderManage';
import { NoBusiness, StatePill } from './parts';
import { useBusiness } from './useBusiness';
import { many } from './words';
import './finder.css';

const FLOW: Record<ProjectWorkflow['status'], [string, string]> = { active: ['Running', 'good'], paused: ['Paused', 'warn'], draft: ['Draft', 'idle'] };

export default function FinderCampaigns() {
  const { project, state } = useBusiness();
  const list = useCampaigns(project?.id);
  const [flows, setFlows] = useState<{ of: string; rows: ProjectWorkflow[] } | null>(null);
  const pid = project?.id;
  const { manage } = useManage(pid);
  const [holding, setHolding] = useState(false), [refused, setRefused] = useState('');
  const sending = list.rows.some(c => c.sendOn), held = list.rows.some(c => c.held);
  const hold = async (on: boolean) => { if (!pid || holding) return; setHolding(true); const r = await holdAll(pid, on); setHolding(false); setRefused(r.success ? '' : r.error || 'That did not work. Try again.'); };
  useEffect(() => {
    if (!pid) return;
    let live = true;
    void fetchWorkflows(pid).then(w => { if (live && !w.error) setFlows({ of: pid, rows: w.workflows }); });
    return () => { live = false; };
  }, [pid]);

  if (state === 'loading') return <div className="fd fd-wait" role="status"><Loader size={16} className="spin" /> Loading your campaigns…</div>;
  if (!project && state === 'ready') return <NoBusiness />;
  const old = flows && flows.of === pid ? flows.rows : [];
  return (
    <div className="fd fd-page" data-testid="fd-campaigns">
      <header className="fd-head">
        <div><h1>Campaigns</h1><p>{project?.name}. Each one looks for one kind of customer.</p></div>
        {!!list.rows.length && <div className="fd-actions">
          {sending ? <button type="button" className="fd-btn" disabled={holding} onClick={() => void hold(true)}><Pause size={15} aria-hidden /> Pause all sending</button>
            : held && <button type="button" className="fd-btn" disabled={holding} onClick={() => void hold(false)}><Play size={15} aria-hidden /> Let them go on</button>}
          <Link to="/campaigns/new" className="fd-btn fd-btn-main"><Plus size={16} aria-hidden /> New campaign</Link></div>}
      </header>
      {refused && <p className="fd-error" role="alert">{refused}</p>}
      {held && <p className="fd-send-note" role="status"><Pause size={16} aria-hidden /> {many(list.rows.filter(c => c.held).length, 'campaign is', 'campaigns are')} paused, and no email goes out from {list.rows.filter(c => c.held).length === 1 ? 'it' : 'them'}. Answers you send from the Inbox still go.</p>}
      {(state === 'unreadable' || list.state === 'unreadable') && (
        <div className="fd-card fd-say" role="alert"><CircleAlert size={18} aria-hidden /><div><b>The campaigns could not be read just now.</b><p>Nothing is lost.</p></div>
          {pid && <button type="button" className="fd-btn" onClick={() => void refreshCampaigns(pid)}>Try again</button>}</div>
      )}
      {list.state === 'loading' && state === 'ready' && <p className="fd-none" role="status"><Loader size={14} className="spin" aria-hidden /> Reading your campaigns…</p>}
      {list.state === 'ready' && !list.rows.length && (
        <section className="fd-card fd-empty"><h2>No campaigns yet</h2>
          <p>Say who you want as a customer, like “Hotels in Dallas”. We find them, check each one, and ask you before anybody is written to.</p>
          <Link to="/campaigns/new" className="fd-btn fd-btn-main"><Plus size={16} aria-hidden /> Start the first one</Link></section>
      )}
      {!!list.rows.length && (
        <section className="fd-card" aria-label="Your campaigns">
          <table className="fd-table fd-camps">
            <thead><tr><th scope="col">Campaign</th><th scope="col">To check</th><th scope="col">Emails sent</th><th scope="col">Came back</th><th scope="col">Answered</th><th scope="col">Interested</th><th scope="col">{COST(!!manage?.spent)}</th></tr></thead>
            <tbody>{list.rows.map(c => <Row key={c.id} c={c} spent={manage?.spent ? manage.spent[c.id] ?? 0 : null} />)}</tbody>
          </table>
        </section>
      )}
      {!!list.rows.length && <FinderManage projectId={project!.id} rows={list.rows} />}
      {!!old.length && (
        <section className="fd-card" aria-labelledby="fd-old">
          <h2 id="fd-old">In AI Autopilot</h2>
          <p className="fd-help">Made there, and worked there. These can send by themselves while they run.</p>
          <ul className="fd-list fd-old">{old.map(f => <li key={f.id}><Link to={`/autopilot?project=${encodeURIComponent(project!.id)}`}><span><b>{f.name}</b></span><span className="fd-pill" data-tone={FLOW[f.status]?.[1]}>{FLOW[f.status]?.[0]}</span><ArrowRight size={14} aria-hidden /></Link></li>)}</ul>
        </section>
      )}
    </div>
  );
}
/** On pay as you go it is money. A monthly plan does not pay by the email, so there it is emails. */
const COST = (money: boolean) => (money ? 'Cost of each interested' : 'Emails for each interested');
function Row({ c, spent }: { c: CampaignView; spent: number | null }) {
  const m = c.mails, each = !m.hot ? 'None yet' : spent === null ? Math.round(m.sent / m.hot).toLocaleString() : creditMoney(Math.round(spent / m.hot));
  return (
    <tr>
      <th scope="row"><Link to={`/campaigns/${encodeURIComponent(c.id)}`}>{c.name}</Link><StatePill c={c} />{c.sendOn && <small>{m.today.toLocaleString()} sent today, {c.share >= 0 ? Math.min(c.share, c.sending.perDay) : c.sending.perDay} at most</small>}</th>
      <td data-label="To check">{c.counts.waiting.toLocaleString()}</td>
      <td data-label="Emails sent">{m.sent.toLocaleString()}</td>
      <td data-label="Came back">{m.bounced.toLocaleString()}</td>
      <td data-label="Answered">{m.replied.toLocaleString()}</td>
      <td data-label="Interested">{m.hot.toLocaleString()}</td>
      <td data-label={spent === null ? 'Emails for each' : 'Cost of each'} data-none={m.hot ? undefined : ''}>{each}</td>
    </tr>
  );
}
