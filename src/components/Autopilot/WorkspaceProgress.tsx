/**
 * What each workflow has done, prospect by prospect, on the business
 * workspace's Overview: the calls going on now, the totals, and under every
 * workflow the people it found or was given, each with their whole journey.
 *
 * The server reads it all from the records themselves
 * (worker/src/lib/prospectProgress.ts); nothing here adds a number of its own.
 * Where nothing has happened it says so in words, not with a drawn-up zero.
 *
 * One reading serves the page: `useWorkspaceProgress` is held by ProjectCard,
 * which draws each workflow, so the filter and the opened prospect are shared
 * between the panel at the top and the lists under the diagrams.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown } from 'lucide-react';
import {
  liveProgress, prospectProgress, workspaceProgress,
  type LiveCall, type ProspectDetail, type ProspectProgress, type WorkspaceProgress,
} from '../../services/finders';
import { featureReady } from '../../services/features';
import { T } from './theme';
import './workspaceProgress.css';

const STEPS: [string, string][] = [['found', 'Found'], ['written', 'Written'], ['called', 'Called'], ['booked', 'Booked'], ['connected', 'Connected'],
  ['quoted', 'Quoted'], ['paid', 'Paid'], ['coordinated', 'Coordinated'], ['reviewed', 'Reviewed'], ['again', 'Asked again']];
const FILTERS = [['all', 'Everyone'], ['booked', 'Appointment booked'], ['replied', 'Replied'], ['called', 'Called'], ['needs', 'Needs you']] as const;
type Filter = typeof FILTERS[number][0];
const fits = (p: ProspectProgress, f: Filter) => f === 'all' || (f === 'booked' ? p.booked : f === 'replied' ? p.replies > 0 : f === 'called' ? p.calls > 0 : p.needsYou);
const FIRST = 5, STEP = 10;

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const when = (iso: string) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const dayOf = (iso: string) => {
  const d = new Date(iso), t = new Date();
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime()) / 86_400_000);
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
};
const cash = (minor: number, currency: string) => {
  try {
    const f = new Intl.NumberFormat(undefined, { style: 'currency', currency });
    const v = minor / 10 ** (f.resolvedOptions().maximumFractionDigits ?? 2);
    return Number.isInteger(v) ? new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(v) : f.format(v);
  } catch { return `${(minor / 100).toFixed(2)} ${currency}`; }
};
const lasted = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`);
const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : more}`;

export interface ProgressView {
  data: WorkspaceProgress | null; error: string; live: LiveCall[];
  filter: Filter; setFilter: (f: Filter) => void;
  open: string; setOpen: (id: string) => void;
  /** Open one prospect and bring it into view, whatever the filter hid. */
  show: (id: string) => void;
}

/** `on` is whether the Overview is what is being looked at: another tab reads nothing. */
export function useWorkspaceProgress(projectId: string, on: boolean): ProgressView {
  const [data, setData] = useState<WorkspaceProgress | null>(null);
  const [error, setError] = useState('');
  const [live, setLive] = useState<LiveCall[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState('');
  const seen = useRef('');

  const load = useCallback(async () => {
    const r = await workspaceProgress(projectId);
    if (!r.success) { setError(r.error || 'The progress of this business workspace could not be read.'); return; }
    setError(''); setData(r); setLive(r.live); seen.current = r.live.map(l => l.id).join();
  }, [projectId]);

  useEffect(() => {
    if (!on) return;
    void load();
    /* Every three minutes, not every few seconds: this reads every prospect. A call is watched on its own, below. */
    const id = setInterval(() => { if (!document.hidden) void load(); }, 180_000);
    return () => clearInterval(id);
  }, [on, load]);

  const ours = useMemo(() => new Set((data?.prospects ?? []).map(p => p.journeyId).filter(Boolean)), [data]);
  useEffect(() => {
    if (!on || !ours.size || !featureReady('phone-calls')) return;
    const id = setInterval(async () => {
      if (document.hidden) return;
      const r = await liveProgress(projectId);
      if (!r.success) return;
      const mine = r.live.filter(l => ours.has(l.journeyId));
      const key = mine.map(l => l.id).join();
      setLive(mine);
      /* A call began or ended: what it changed (a booking, an outcome) is read once. */
      if (key !== seen.current) { seen.current = key; void load(); }
    }, 10_000);
    return () => clearInterval(id);
  }, [on, ours, projectId, load]);

  const show = useCallback((id: string) => {
    setFilter('all'); setOpen(id);
    setTimeout(() => document.getElementById(`wp-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  }, []);
  return { data, error, live, filter, setFilter, open, setOpen, show };
}

function Elapsed({ since }: { since: string }) {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(id); }, []);
  return <>{lasted(Math.max(0, Math.round((Date.now() - Date.parse(since)) / 1000)))}</>;
}

function LiveNow({ v, flows }: { v: ProgressView; flows: { id: string; name: string }[] }) {
  return (
    <>
      {v.live.map(l => {
        const p = v.data?.prospects.find(x => x.journeyId === l.journeyId);
        if (!p) return null;
        const flow = flows.find(f => f.id === p.workflowId)?.name;
        const who = `${p.name}${p.business ? `, ${p.business}` : ''}`;
        return (
          <div key={l.id} className="wp-live" data-testid="wp-live">
            <span className="wp-dot" aria-hidden />
            <div style={{ flex: '1 1 260px', minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#14532d' }}>
                Live now: {l.withOwner ? `the AI is on a call with you about ${who}` : l.joined ? `you are on a call with ${who}` : l.ringing ? `the AI is ringing ${who}` : `the AI is on a call with ${who}`}
              </p>
              <p style={{ margin: '3px 0 0', fontSize: 12.5, color: '#166534' }}>
                {l.label}, <Elapsed since={l.startedAt} /> so far{flow ? `. Workflow: ${flow}` : ''}
              </p>
            </div>
            <button type="button" className="press wp-show" onClick={() => v.show(p.id)}>Show this prospect</button>
          </div>
        );
      })}
    </>
  );
}

/** The top of the Overview: calls now, the totals, how many reached each step, and the filter. */
export function WorkspaceProgressPanel({ v, flows }: { v: ProgressView; flows: { id: string; name: string }[] }) {
  const d = v.data;
  if (v.error && !d) return <p role="alert" style={{ margin: 0, fontSize: 12.5, color: T.warn }}>{v.error}</p>;
  if (!d) return null;
  const { totals: t } = d;
  if (!d.prospects.length) {
    return (
      <div className="wp-box" data-testid="wp-panel">
        <h3 className="wp-h">Progress of this workspace</h3>
        <p className="wp-p">Nobody has been found or written to here yet. Each prospect appears under its workflow, with their emails, replies, calls and appointments, as soon as there is one.</p>
      </div>
    );
  }
  const money = (k: 'quoted' | 'paid') => Object.entries(t.money).filter(([, m]) => m[k] > 0).map(([c, m]) => cash(m[k], c)).join(' + ') || '0';
  const tiles: [string, string][] = [['Emails sent', t.emails.toLocaleString()], ['Replies', t.replies.toLocaleString()], ['Calls', t.calls.toLocaleString()],
    ['Appointments ahead', t.appointments.toLocaleString()], ['Quoted', money('quoted')], ['Paid', money('paid')]];
  const top = Math.max(1, ...STEPS.map(([k]) => t.reached[k] ?? 0));
  return (
    <div style={{ display: 'grid', gap: 12, minWidth: 0 }} data-testid="wp-panel">
      <LiveNow v={v} flows={flows} />
      <div className="wp-box">
        <h3 className="wp-h">Progress of this workspace</h3>
        <dl className="wp-tiles">
          {tiles.map(([k, n]) => <div key={k} className="wp-tile"><dt>{k}</dt><dd>{n}</dd></div>)}
        </dl>
        <p style={{ margin: '16px 0 10px', fontSize: 12.5, fontWeight: 600, color: T.ink }}>How many prospects have reached each step</p>
        <ul className="wp-steps">
          {STEPS.map(([k, label]) => {
            const n = t.reached[k] ?? 0;
            return (
              <li key={k}>
                <span className="wp-bar" aria-hidden><span style={{ height: n ? `${Math.max(7, (n / top) * 100)}%` : 0 }} /></span>
                <b style={{ fontSize: 15.5, fontVariantNumeric: 'tabular-nums' }}>{n.toLocaleString()}</b>
                <span className="wp-label">{label}</span>
              </li>
            );
          })}
        </ul>
        {d.more > 0 && <p className="wp-p" style={{ marginTop: 12 }}>The newest {d.prospects.length.toLocaleString()} are listed below. The other {d.more.toLocaleString()} are on the Prospects tab.</p>}
      </div>
      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }} role="group" aria-label="Which prospects to show">
        {FILTERS.map(([id, label]) => (
          <button key={id} type="button" className="press wp-chip" aria-pressed={v.filter === id} onClick={() => v.setFilter(id)}>
            {label} <span style={{ opacity: 0.75, fontVariantNumeric: 'tabular-nums' }}>{d.prospects.filter(p => fits(p, id)).length.toLocaleString()}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const TONE: Record<string, [string, string]> = { booked: ['#3b2bb0', T.accentSoft], live: ['#166534', '#dcfce7'], good: ['#166534', T.goodSoft], needs: ['#92400e', '#fef3c7'], plain: ['#3b4250', '#eef1f6'], quiet: ['#5b6472', '#f3f5f9'] };
function tagOf(p: ProspectProgress, live: boolean): [string, keyof typeof TONE] {
  if (live) return ['On a call now', 'live'];
  switch (p.state) {
    case 'booked': return [`Appointment ${dayOf(p.appointmentAt)}, ${time(p.appointmentAt)}`, 'booked'];
    case 'needs': return ['Reply needs you', 'needs'];
    case 'paid': return [`Advance paid${p.quote ? `, ${cash(p.quote.advanceCents, p.quote.currency)}` : ''}`, 'good'];
    case 'accepted': return [`Quotation accepted${p.quote ? `, ${cash(p.quote.totalCents, p.quote.currency)}` : ''}`, 'good'];
    case 'quoted': return [`Quotation sent${p.quote ? `, ${cash(p.quote.totalCents, p.quote.currency)}` : ''}`, 'plain'];
    case 'replied': return ['Replied', 'plain'];
    case 'called': return ['Called', 'plain'];
    case 'written': return ['No reply yet', 'quiet'];
    case 'no_email': return ['No email found', 'quiet'];
    default: return ['Not written to yet', 'quiet'];
  }
}

function Item({ a, b }: { a: string; b?: string }) {
  return (
    <div>
      <p style={{ margin: 0, fontSize: 12.5, fontWeight: 600, lineHeight: 1.45, color: T.ink }}>{a}</p>
      {b && <p style={{ margin: '2px 0 0', fontSize: 12, color: '#5b6472', lineHeight: 1.5 }}>{b}</p>}
    </div>
  );
}

function Detail({ projectId, p, live }: { projectId: string; p: ProspectProgress; live: boolean }) {
  const navigate = useNavigate();
  const [d, setD] = useState<ProspectDetail | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let gone = false;
    void prospectProgress(projectId, p.id).then(r => { if (gone) return; if (r.success) { setD(r.prospect); setError(''); } else setError(r.error || 'This prospect could not be read.'); });
    return () => { gone = true; };
    /* Read again when the list has news of them, a call beginning or ending above all. */
  }, [projectId, p.id, p.lastAt, live]);
  if (error) return <p className="wp-detail" role="alert" style={{ margin: 0, fontSize: 12.5, color: T.warn }}>{error}</p>;
  if (!d) return <p className="wp-detail" style={{ margin: 0, fontSize: 12.5, color: T.muted }}>Loading…</p>;

  const callsOn = featureReady('phone-calls');
  const mail = [
    ...d.mails.map(m => ({ at: m.at, a: `${m.status === 'failed' ? 'Not delivered' : m.status === 'bounced' ? 'Came back' : 'Sent'}: ${m.subject || 'an email'}`, b: when(m.at) })),
    ...d.replies.map(r => ({ at: r.at, a: `They replied: “${(r.words || r.subject).trim().slice(0, 160)}”`, b: when(r.at) })),
  ].sort((x, y) => y.at.localeCompare(x.at));
  const gone = p.emails - d.mails.filter(m => m.status !== 'failed' && m.status !== 'bounced').length;
  const journey = () => navigate('/engagement?tab=voice&view=journey');
  const next = live ? 'the call is still going.'
    : d.waitingReply ? 'an answer to them is written and waiting for your yes.'
      : d.nextCall ? `${d.nextCall.label.charAt(0).toLowerCase()}${d.nextCall.label.slice(1)}, ${when(d.nextCall.at)}.`
        : p.booked ? `your appointment, ${when(p.appointmentAt)}.`
          : p.nextStepAt ? `the workflow's next step for them, ${Date.parse(p.nextStepAt) < Date.now() ? 'within a few minutes' : when(p.nextStepAt)}.`
            : !p.email ? 'nothing can be sent until they have an email address.'
              : p.replies ? 'read what they wrote and choose what to do.' : 'nothing is planned for them.';
  return (
    <div className="wp-detail">
      <div>
        <h5>Emails and replies</h5>
        <div className="wp-items">
          {mail.map((m, i) => <Item key={i} a={m.a} b={m.b} />)}
          {!mail.length && <Item a="Nothing sent yet" b={p.email ? undefined : 'No email address was found for them.'} />}
          {gone > 0 && mail.length > 0 && <Item a={`And ${many(gone, 'earlier email')}`} />}
        </div>
      </div>
      <div>
        <h5>Calls</h5>
        <div className="wp-items">
          {d.calls.map((c, i) => <Item key={i} a={c.label} b={`${when(c.at)}. ${c.status !== 'ended' ? 'On now' : `${c.outcome ? c.outcome.charAt(0).toUpperCase() + c.outcome.slice(1) : 'Ended'}${c.seconds ? `, ${lasted(c.seconds)}` : ''}`}`} />)}
          {!d.calls.length && <Item a="No calls" b={!callsOn ? 'AI phone calls are not switched on for this site yet.'
            : d.stoppedAt ? 'They asked not to be called.' : d.mayCall ? undefined : 'They have not agreed to be called by an AI, so it will not ring them.'} />}
          {callsOn && (d.journeyId
            ? <button type="button" className="wp-link" onClick={journey}>Open their customer journey</button>
            : <button type="button" className="wp-link" onClick={() => navigate('/engagement?tab=voice&view=journey', { state: { addCustomer: { name: d.person || d.name, phone: d.phone, email: d.email, prospectId: d.id } } })}>They agreed to a call</button>)}
        </div>
      </div>
      <div>
        <h5>Appointment, quotation, payment</h5>
        <div className="wp-items">
          {p.booked && <Item a={`Appointment ${dayOf(p.appointmentAt)}, ${time(p.appointmentAt)}`} />}
          {d.meeting && <Item a="You spoke together" b={`${when(d.meeting.at)}${d.meeting.work ? `. ${d.meeting.work}` : ''}`} />}
          {d.quotes.map(q => <Item key={`${q.number}${q.sentAt}`} a={`Quotation ${q.number}, ${cash(q.totalCents, q.currency)}`}
            b={q.paidAt ? `Advance of ${cash(q.advanceCents, q.currency)} paid, ${when(q.paidAt)}` : q.acceptedAt ? `Accepted, ${when(q.acceptedAt)}` : `Sent, ${when(q.sentAt)}`} />)}
          {!p.booked && !d.meeting && !d.quotes.length && <Item a="Nothing booked yet" />}
        </div>
      </div>
      <p className="wp-next">
        <b>Next:</b> {next}{' '}
        {(d.waitingReply || (p.replies > 0 && !d.nextCall && !live)) && <button type="button" className="wp-link" onClick={() => navigate('/conversations')}>Open the inbox</button>}
      </p>
    </div>
  );
}

function Prospect({ v, p, projectId }: { v: ProgressView; p: ProspectProgress; projectId: string }) {
  const open = v.open === p.id, live = v.live.some(l => l.journeyId === p.journeyId);
  const [tag, tone] = tagOf(p, live);
  const at = STEPS.reduce((a, [k], i) => (p.steps[k] ? i : a), -1);
  return (
    <li id={`wp-${p.id}`} className="wp-person" data-testid="wp-person" style={p.booked ? { background: '#fbfbff' } : undefined}>
      <button type="button" className="wp-row" aria-expanded={open} onClick={() => v.setOpen(open ? '' : p.id)}>
        <span style={{ flex: '1 1 180px', minWidth: 0 }}>
          <span className="wp-name">{p.name}</span>
          {p.business && <span style={{ display: 'block', marginTop: 2, fontSize: 12, color: '#5b6472', overflowWrap: 'anywhere' }}>{p.business}</span>}
        </span>
        <span style={{ fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 8, color: TONE[tone][0], background: TONE[tone][1] }}>{tag}</span>
        <span className="wp-counts"><span>Emails <b>{p.emails}</b></span><span>Replies <b>{p.replies}</b></span><span>Calls <b>{p.calls}</b></span></span>
        <ChevronDown size={16} color="#5b6472" aria-hidden style={{ flexShrink: 0, transform: open ? 'rotate(180deg)' : undefined }} />
      </button>
      <ol className="wp-steps wp-track" aria-label={`How far ${p.name} has come`}>
        {STEPS.map(([k, label], i) => {
          const done = !!p.steps[k];
          return (
            <li key={k} title={done ? `${label}: ${when(p.steps[k])}` : `${label}: not yet`}>
              <span style={{ display: 'flex', alignItems: 'center' }}>
                <span className="wp-tick" data-done={done || undefined}>{done && <Check size={11} color="#fff" strokeWidth={4} />}</span>
                {i < STEPS.length - 1 && <span className="wp-line" data-done={i < at || undefined} />}
              </span>
              <span className="wp-label" style={done ? { color: T.ink, fontWeight: 600 } : undefined}>{label}<span className="wp-sr">{done ? ', done' : ', not yet'}</span></span>
            </li>
          );
        })}
      </ol>
      {open && <Detail projectId={projectId} p={p} live={live} />}
    </li>
  );
}

/** One workflow's results: a sentence, then its prospects, appointments first. `flowId` '' is everyone no workflow holds. */
export function WorkflowResults({ v, flowId, projectId }: { v: ProgressView; flowId: string; projectId: string }) {
  const [shown, setShown] = useState(FIRST);
  const mine = useMemo(() => (v.data?.prospects ?? []).filter(p => p.workflowId === flowId), [v.data, flowId]);
  useEffect(() => setShown(FIRST), [v.filter]);
  /* "Show this prospect" must be able to find them, however far down they are. */
  const listed = mine.filter(p => fits(p, v.filter));
  const top = listed.filter(p => p.booked), rest = listed.filter(p => !p.booked);
  const openAt = rest.findIndex(p => p.id === v.open);
  const upTo = Math.max(shown, openAt + 1);
  if (!v.data || (!flowId && !mine.length)) return null;

  const looked = v.data.looked[flowId];
  const total = (k: 'emails' | 'replies' | 'calls') => mine.reduce((a, p) => a + p[k], 0);
  const paid = Object.entries(mine.reduce<Record<string, number>>((a, p) => { if (p.steps.paid && p.quote) a[p.quote.currency] = (a[p.quote.currency] ?? 0) + p.quote.advanceCents; return a; }, {}));
  const did = [
    total('emails') && `${many(total('emails'), 'email')} sent`, total('replies') && many(total('replies'), 'reply', 'replies'), total('calls') && many(total('calls'), 'call'),
    top.length || mine.some(p => p.booked) ? many(mine.filter(p => p.booked).length, 'appointment') : 0,
    mine.some(p => p.quote) && many(mine.filter(p => p.quote).length, 'quotation'), ...paid.map(([c, n]) => `${cash(n, c)} paid`),
  ].filter(Boolean).join(', ');
  const group = (title: string, color: string, people: ProspectProgress[]) => people.length > 0 && (
    <>
      <h4 style={{ margin: 0, padding: '13px 14px 7px', fontSize: 12.5, fontWeight: 700, color }}>{title}</h4>
      <ul className="wp-list">{people.map(p => <Prospect key={p.id} v={v} p={p} projectId={projectId} />)}</ul>
    </>
  );
  return (
    <div className="wp-results" data-testid="wp-results" data-flow={flowId}>
      {!mine.length ? (
        <p className="wp-p" style={{ padding: '12px 14px' }}>
          {looked?.looked ? `${many(looked.looked, 'business', 'businesses')} looked at, and nobody to write to yet.` : 'No prospects in this workflow yet.'}
        </p>
      ) : (
        <>
          <p className="wp-sum">
            {many(mine.length, 'prospect')}{looked?.looked ? ` from ${many(looked.looked, 'business', 'businesses')} looked at` : ''}, {mine.filter(p => p.emails).length.toLocaleString()} emailed. {did ? `${did}.` : 'Nothing sent yet.'}
          </p>
          {group('Appointment booked', '#3b2bb0', top)}
          {group(top.length ? 'Everyone else' : 'Prospects', '#3b4250', rest.slice(0, upTo))}
          {!listed.length && <p className="wp-p" style={{ padding: 14 }}>Nobody in this workflow matches that yet.</p>}
          {rest.length > upTo && (
            <button type="button" className="wp-more" onClick={() => setShown(upTo + STEP)}>Show {Math.min(STEP, rest.length - upTo)} more {rest.length - upTo === 1 ? 'prospect' : 'prospects'} ({(rest.length - upTo).toLocaleString()} left)</button>
          )}
        </>
      )}
    </div>
  );
}
