/**
 * Customer journey: each customer from found to asked again, and the calls,
 * notes and quotation behind each step (worker/src/routes/callJourney.ts).
 *
 * A step is ticked only when the server recorded it happening. What is next
 * comes from the queue of calls, not from which tick is missing. While a call
 * is due or on, the open customer is read again every few seconds so the
 * screen follows the phones.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Check, Loader, Phone, PhoneOff, Play, Plus, RefreshCw, Route as RouteIcon, Send, Settings2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { askConfirm } from '../shared/ConfirmDialog';
import { featureReady } from '../../services/features';
import { allZones } from '../../services/bookingTime';
import { API_BASE } from '../../services/apiBase';
import { getActiveAccountId } from '../../services/tenancy';
import { getSession } from '../../services/auth';
import { journeyCall, listOf } from '../../services/engagement';
import { PhonesBox, WriteBox, type Phones } from './JourneyPhones';

const INK = '#0f172a', MUTED = '#64748b', LINE = '#e6e9f0', ACCENT = '#5b46e5', BAD = '#b42318', OK = '#047857';
const STEPS: [string, string][] = [['found', 'Found'], ['written', 'Written'], ['called', 'Called'], ['booked', 'Booked'], ['connected', 'Connected'], ['quoted', 'Quoted'], ['paid', 'Paid'], ['coordinated', 'Coordinated'], ['reviewed', 'Reviewed'], ['again', 'Asked again']];

interface Settings { company: string; trade: string; services: string; area: string; prices: string; ownerName: string; ownerPhone: string; ownerTimezone: string; voiceAgentId: string; booking: boolean; currency: string; advancePct: number; validDays: number; terms: string; reviewLink: string }
interface Job { id: string; purpose: string; label: string; to: string; dueAt: string; status: string; attempts: number; note: string }
interface Journey { id: string; name: string; phone: string; email: string; timezone: string; need: string; demo: boolean; status: string; bookingAt: string; steps: Record<string, string>; stoppedAt: string; next?: Job | null }
interface CallLog { id: string; label: string; toNumber: string; status: string; outcome: string; durationSeconds: number; transcript: string; createdAt: string }
interface Notes { work: string; price: number | null; currency: string; startDate: string; advancePct: number | null; nextStep: string; other: string }
interface Meeting { at: string; endedAt: string; endedBy: string; notesOk: number; transcript: string; notes: Notes | null; state: string; error: string }
interface Quote {
  id: string; number: string; version: number; status: string; title: string; currency: string; total: string; totalCents: number; advance: string; advancePct: number; startDate: string; validUntil: string; validDays: number; terms: string;
  rawLines: { item: string; qty: number; unitCents: number }[]; lines: { item: string; qty: number; amount: string }[]; customerEmail: string; customerPhone: string; sentAt: string; sentVia: string; sendNote: string; acceptedAt: string; acceptedName: string; advancePaidAt: string;
  approval: { who: string; at: string; words: string; via: string } | null; link: string;
}
interface Detail { phones: Phones | null; journey: Journey; jobs: Job[]; calls: CallLog[]; meeting: Meeting | null; quotes: Quote[]; consents: { purpose: string; wording: string; method: string; at: string; revokedAt: string }[]; textsOk: boolean; doNotCall: boolean; blocked: { code: string; says: string } | null }
interface Check { key: string; ok: boolean; says: string }
type Reply = Record<string, unknown> & { success?: boolean; error?: string; field?: string };

const card: React.CSSProperties = { background: '#fff', border: `1px solid ${LINE}`, borderRadius: 16, padding: 'clamp(14px, 3vw, 20px)', display: 'grid', gap: 14, minWidth: 0 };
const inp: React.CSSProperties = { width: '100%', padding: '9px 11px', border: `1px solid ${LINE}`, borderRadius: 9, fontSize: 13.5, boxSizing: 'border-box', fontFamily: 'inherit', background: '#fff', minWidth: 0, color: INK };
const lbl: React.CSSProperties = { display: 'grid', gap: 5, fontSize: 11.5, fontWeight: 700, color: '#475569', minWidth: 0, alignContent: 'start' };
const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 12 };
const small: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', border: `1px solid ${LINE}`, borderRadius: 9, background: '#fff', color: INK, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };
const main: React.CSSProperties = { ...small, background: '#17191c', color: '#fff', border: '1px solid #17191c' };
const h4: React.CSSProperties = { margin: 0, fontSize: 13.5, fontWeight: 800, color: INK };
const text: React.CSSProperties = { margin: 0, fontSize: 13, color: '#475569', lineHeight: 1.6, overflowWrap: 'anywhere' };

const when = (iso: string) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const minor = (currency: string) => { try { return 10 ** (new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2); } catch { return 100; } };
const here = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } };

export default function CustomerJourney({ rev }: { rev: number }) {
  const { addNotification } = useApp();
  const ready = featureReady('phone-calls');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [checks, setChecks] = useState<Check[]>([]);
  const [canDemo, setCanDemo] = useState(false);
  const [webPhones, setWebPhones] = useState(false);
  const [voices, setVoices] = useState<{ id: string; name: string }[]>([]);
  const [rows, setRows] = useState<Journey[]>([]);
  const [open, setOpen] = useState('');
  const [detail, setDetail] = useState<Detail | null>(null);
  /* A prospect sent here from their business workspace, to be added with what is already known. */
  const start = (useLocation().state as { addCustomer?: Partial<NewCustomer> } | null)?.addCustomer;
  const [panel, setPanel] = useState<'' | 'setup' | 'add' | 'demo'>(start ? 'add' : '');
  const [loadError, setLoadError] = useState('');
  /* Where an alert's link lands: this card is the third on the tab. */
  const [params] = useSearchParams();
  const top = useRef<HTMLDivElement>(null);
  const asked = params.get('view') === 'journey';
  useEffect(() => { if (asked && settings) top.current?.scrollIntoView({ block: 'start' }); }, [asked, !!settings]); // eslint-disable-line react-hooks/exhaustive-deps
  const openRef = useRef('');
  openRef.current = open;

  const loadList = useCallback(async () => {
    const r = await journeyCall('list') as Reply;
    if (r.success) setRows((r.journeys ?? []) as Journey[]); else setLoadError(String(r.error ?? 'The customers could not be loaded.'));
  }, []);
  const loadStatus = useCallback(async () => {
    const [r, va] = await Promise.all([journeyCall('status') as Promise<Reply>, listOf('voice_agent')]);
    if (!r.success) { setLoadError(String(r.error ?? 'This could not be loaded.')); return; }
    setLoadError(''); setSettings(r.settings as Settings); setChecks(r.checks as Check[]); setCanDemo(!!r.demo); setWebPhones(!!r.webPhones);
    setVoices(((va.success ? va.items ?? [] : []) as { id: string; name: string }[]).map(v => ({ id: v.id, name: v.name })));
  }, []);
  const loadOne = useCallback(async (id: string) => {
    const r = await journeyCall('get', { id }) as Reply;
    /* Somebody who has moved on to another customer must not be shown this one. */
    if (r.success && openRef.current === id) setDetail(r as unknown as Detail);
  }, []);

  useEffect(() => { if (ready) { void loadStatus(); void loadList(); } }, [ready, rev, loadStatus, loadList]);
  useEffect(() => { setDetail(null); if (open) void loadOne(open); }, [open, loadOne]);
  const busySoon = !!detail && (!!detail.phones || detail.jobs.some(j => j.status === 'calling' || (j.status === 'waiting' && Date.parse(j.dueAt) - Date.now() < 10 * 60_000))
    || detail.calls.some(c => c.status === 'active') || !!(detail.meeting && !detail.meeting.endedAt) || detail.quotes[0]?.status === 'sent' || detail.quotes[0]?.status === 'accepted');
  useEffect(() => {
    if (!open || !busySoon) return;
    const id = setInterval(() => { if (!document.hidden) void loadOne(open); }, 4_000);
    return () => clearInterval(id);
  }, [open, busySoon, loadOne]);

  const act = async (action: string, extra: Record<string, unknown> = {}, said = '') => {
    const r = await journeyCall(action, { id: open, ...extra }) as Reply;
    addNotification(r.success ? said || String(r.message ?? 'Saved.') : String(r.error ?? 'That did not work.'), r.success ? 'success' : 'error');
    if (open) await loadOne(open);
    void loadList();
    return r;
  };

  const missing = checks.filter(c => !c.ok);
  const header = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <RouteIcon size={16} color={ACCENT} />
      <h3 style={{ fontSize: 16, fontWeight: 800, color: INK, margin: 0, flex: 1, minWidth: 150 }}>Customer journey</h3>
      {ready && settings && (
        <>
          <button type="button" style={small} aria-pressed={panel === 'setup'} onClick={() => setPanel(p => (p === 'setup' ? '' : 'setup'))}><Settings2 size={13} /> Set-up</button>
          <button type="button" style={small} aria-pressed={panel === 'add'} onClick={() => setPanel(p => (p === 'add' ? '' : 'add'))}><Plus size={13} /> Add customer</button>
          {canDemo && <button type="button" style={small} aria-pressed={panel === 'demo'} onClick={() => setPanel(p => (p === 'demo' ? '' : 'demo'))}><Play size={13} /> Run a demo</button>}
          <button type="button" style={small} aria-label="Refresh the customers" onClick={() => { void loadStatus(); void loadList(); if (open) void loadOne(open); }}><RefreshCw size={13} /></button>
        </>
      )}
    </div>
  );
  if (!ready) return <div style={card}>{header}<p style={text}>Calls that book, connect and quote for you are being tested and are not switched on for this site yet.</p></div>;
  if (!settings) return <div style={card}>{header}<p style={text}>{loadError || 'Loading…'}</p></div>;

  const started = (id: string, message: string) => { addNotification(message, 'success'); setPanel(''); setOpen(id); void loadList(); };

  return (
    <div style={card} ref={top}>
      {header}
      <p style={text}>The AI calls a customer who agreed to it, books a time, joins you both on one call, takes notes, and sends the quotation when you say yes.</p>
      {loadError && <p role="alert" style={{ ...text, color: BAD }}>{loadError}</p>}
      {missing.length > 0 && (
        <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 11, padding: '11px 13px', display: 'grid', gap: 5 }}>
          <strong style={{ fontSize: 12.5, color: INK, display: 'flex', gap: 7, alignItems: 'center' }}><AlertTriangle size={14} color="#b45309" /> Still to do</strong>
          <ul style={{ margin: 0, paddingLeft: 20, fontSize: 12.5, color: '#475569', lineHeight: 1.6 }}>{missing.map(c => <li key={c.key}>{c.says}</li>)}</ul>
        </div>
      )}

      {panel === 'setup' && <Setup value={settings} voices={voices} onSaved={r => { setSettings(r.settings as Settings); setChecks(r.checks as Check[]); setPanel(''); addNotification('Saved.', 'success'); }} />}
      {panel === 'add' && <AddCustomer start={start} onSaved={id => started(id, 'Customer added.')} />}
      {panel === 'demo' && <Demo settings={settings} webPhones={webPhones} onStarted={started} />}

      {open ? (
        detail ? <One d={detail} onBack={() => setOpen('')} act={act} /> : <div><button type="button" style={small} onClick={() => setOpen('')}><ArrowLeft size={13} /> All customers</button><p style={{ ...text, marginTop: 12 }}>Loading…</p></div>
      ) : rows.length === 0 ? <p style={text}>No customers here yet. Add one who has agreed to be called{canDemo ? ', or run a demo with two phones' : ''}.</p> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))', gap: 12 }}>
          {rows.map(j => (
            <button key={j.id} type="button" onClick={() => setOpen(j.id)} style={{ textAlign: 'left', background: '#fff', border: `1px solid ${LINE}`, borderRadius: 13, padding: 14, display: 'grid', gap: 9, cursor: 'pointer', fontFamily: 'inherit', minWidth: 0, color: INK }}>
              <Name j={j} />
              <Steps steps={j.steps} compact />
              <span style={{ fontSize: 12.5, color: MUTED }}>{nextWords(j, j.next ?? null)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function nextWords(j: Journey, next: Job | null): string {
  if (j.stoppedAt) return 'All calls stopped.';
  if (next) return next.status === 'calling' ? `Now: ${next.label}` : `Next: ${next.label}, ${when(next.dueAt)}`;
  return 'Nothing is waiting.';
}

function Name({ j }: { j: Journey }) {
  return (
    <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', minWidth: 0 }}>
      <strong style={{ fontSize: 14.5, overflowWrap: 'anywhere' }}>{j.name || j.phone}</strong>
      {j.demo && <span style={{ fontSize: 11, fontWeight: 800, color: '#92400e', background: '#fef3c7', borderRadius: 6, padding: '2px 7px' }}>Demo</span>}
      {!['active', ''].includes(j.status) && <span style={{ fontSize: 11, fontWeight: 700, color: j.status === 'stopped' ? BAD : OK }}>{j.status[0].toUpperCase() + j.status.slice(1)}</span>}
    </span>
  );
}

function Steps({ steps, compact = false }: { steps: Record<string, string>; compact?: boolean }) {
  if (compact) {
    const done = STEPS.filter(([k]) => steps[k]);
    return (
      <span style={{ display: 'grid', gap: 5 }}>
        <span aria-hidden style={{ display: 'grid', gridTemplateColumns: `repeat(${STEPS.length}, 1fr)`, gap: 3 }}>{STEPS.map(([k]) => <span key={k} style={{ height: 5, borderRadius: 3, background: steps[k] ? OK : LINE }} />)}</span>
        <span style={{ fontSize: 12, fontWeight: 700 }}>{done.length ? done[done.length - 1][1] : 'Not started'}</span>
      </span>
    );
  }
  return (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(104px, 1fr))', gap: 7 }}>
      {STEPS.map(([k, label]) => (
        <li key={k} style={{ border: `1px solid ${steps[k] ? '#a7f3d0' : LINE}`, background: steps[k] ? '#ecfdf5' : '#fff', borderRadius: 10, padding: '8px 9px', display: 'grid', gap: 2, minWidth: 0 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: steps[k] ? OK : MUTED, display: 'flex', gap: 5, alignItems: 'center' }}>{steps[k] && <Check size={12} aria-label="Done" />}{label}</span>
          <span style={{ fontSize: 11, color: MUTED }}>{steps[k] ? when(steps[k]) : 'Not yet'}</span>
        </li>
      ))}
    </ol>
  );
}

/* ── One customer ── */

function One({ d, onBack, act }: { d: Detail; onBack: () => void; act: (action: string, extra?: Record<string, unknown>, said?: string) => Promise<Reply> }) {
  const [busy, setBusy] = useState('');
  const j = d.journey;
  const waiting = d.jobs.filter(x => x.status === 'waiting' || x.status === 'calling').sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const past = d.jobs.filter(x => ['missed', 'failed', 'cancelled'].includes(x.status));
  const run = async (key: string, f: () => Promise<unknown>) => { setBusy(key); try { await f(); } finally { setBusy(''); } };
  const section: React.CSSProperties = { borderTop: `1px solid ${LINE}`, paddingTop: 14, display: 'grid', gap: 9, minWidth: 0 };
  const m = d.meeting;

  return (
    <div style={{ display: 'grid', gap: 14, minWidth: 0 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" style={small} onClick={onBack}><ArrowLeft size={13} /> All customers</button>
        <div style={{ flex: 1, minWidth: 180 }}><Name j={j} /><span style={{ fontSize: 12, color: MUTED, overflowWrap: 'anywhere' }}>{[j.phone, j.email, j.timezone].filter(Boolean).join(' · ')}</span></div>
        {j.stoppedAt ? <button type="button" style={small} disabled={!!busy} onClick={() => void run('resume', () => act('resume', {}, 'Calls are allowed again.'))}>Allow calls again</button> : (
          <button type="button" style={{ ...small, color: BAD, borderColor: '#fecaca' }} disabled={!!busy} onClick={() => void run('stop', async () => {
            if (await askConfirm({ title: `Stop all calls to ${j.name || j.phone}?`, message: 'Every waiting call is cancelled and no new one is placed. The booking and the quotation stay as they are.', confirmLabel: 'Stop all calls' })) await act('stop', {}, 'All calls to this customer are stopped.');
          })}><PhoneOff size={13} /> Stop all calls to this customer</button>
        )}
      </div>
      <Steps steps={j.steps} />

      {d.phones && <div style={section}><PhonesBox phones={d.phones} customer={j.name} /></div>}

      <div style={section}>
        <h4 style={h4}>What is next</h4>
        {waiting.length === 0 && <p style={{ ...text, fontWeight: 600, color: INK }}>{nextWords(j, null)}</p>}
        {waiting.map((x, i) => (
          <div key={x.id} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <p style={{ ...text, flex: '1 1 200px', ...(i === 0 ? { fontWeight: 600, color: INK } : {}) }}>{i === 0 ? nextWords(j, x) : `Then: ${x.label}, ${when(x.dueAt)}`}</p>
            {x.status === 'waiting' && !['owner_alert', 'customer_connect', 'owner_booked'].includes(x.purpose) && <button type="button" style={small} disabled={!!busy} onClick={() => void run(x.id, () => act('job_now', { jobId: x.id }))}><Phone size={13} /> Call now</button>}
          </div>
        ))}
        {j.bookingAt && <p style={text}>Booked for {when(j.bookingAt)}.</p>}
        {past.slice(0, 4).map(x => <p key={x.id} style={text}>{x.label}, {when(x.dueAt)}: <strong>{x.status}</strong>{x.note ? `. ${x.note}` : ''}</p>)}
        {!j.steps.booked && !j.stoppedAt && (
          <div style={{ display: 'grid', gap: 7, justifyItems: 'start' }}>
            <button type="button" style={main} disabled={!!d.blocked || !!busy} onClick={() => void run('call', () => act('call_now'))}>{busy === 'call' ? <Loader size={13} className="spin" /> : <Phone size={13} />} Call to book a time</button>
            {d.blocked && <span style={{ fontSize: 12.5, color: '#92400e' }}>{d.blocked.says}</span>}
            {d.phones && <button type="button" style={small} disabled={!!busy} onClick={() => void run('book', () => act('book_now'))}>Skip the call: book for 3 minutes from now</button>}
          </div>
        )}
        {!j.stoppedAt && <WriteBox to={[j.email, d.textsOk ? 'their phone by text' : ''].filter(Boolean).join(' and ') || 'nobody yet: add an email address'} texts={d.textsOk} done={!!j.steps.written} act={act} />}
      </div>

      <div style={section}>
        <h4 style={h4}>What they agreed to</h4>
        {d.doNotCall && <p style={{ ...text, color: BAD, fontWeight: 700 }}>On your do-not-call list. They will not be called.</p>}
        {d.consents.length === 0 && <p style={text}>Nothing is recorded, so the AI will not call them.</p>}
        {d.consents.map(c => (
          <div key={c.purpose} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline' }}>
            <p style={{ ...text, flex: 1, minWidth: 200 }}><strong style={{ color: INK }}>{c.purpose === 'marketing' ? 'Sales calls by an AI assistant' : 'Calls about their booking, quotation or job'}</strong>{c.revokedAt ? ` — taken back ${when(c.revokedAt)}` : ` — ${c.method}, ${when(c.at)}`}<br />“{c.wording}”</p>
            {!c.revokedAt && <button type="button" style={small} disabled={!!busy} onClick={() => void run('revoke', () => act('consent', { kind: c.purpose, revoke: true }, 'Recorded: they no longer agree.'))}>They changed their mind</button>}
          </div>
        ))}
        <p style={text}>Text messages: {d.textsOk ? 'agreed.' : 'not agreed.'}</p>
      </div>

      {m && (
        <div style={section}>
          <h4 style={h4}>Your call together, {when(m.at)}</h4>
          {!m.endedAt && <p role="status" style={{ ...text, color: OK, fontWeight: 700 }}>You are both on the line now.{m.notesOk === 1 ? ' The AI is listening and taking notes.' : ' The AI is not listening.'}</p>}
          {m.notesOk !== 1 ? <p style={text}>The customer did not agree to notes, so none were taken.</p> : (
            <>
              {m.notes && <p style={text}>{[m.notes.work && `Work: ${m.notes.work}`, `Price: ${m.notes.price === null ? 'not clearly said' : `${m.notes.price.toLocaleString()} ${m.notes.currency}`}`, m.notes.startDate && `Start: ${m.notes.startDate}`, m.notes.advancePct !== null && `Advance: ${m.notes.advancePct}%`, m.notes.nextStep && `Next: ${m.notes.nextStep}`, m.notes.other].filter(Boolean).join(' · ')}</p>}
              {m.state === 'working' && <p style={text}>Writing the notes…</p>}
              {m.error && <p style={{ ...text, color: BAD }}>{m.error}</p>}
              {m.transcript && <Words title="What was said" words={m.transcript} />}
            </>
          )}
        </div>
      )}

      {(d.quotes.length > 0 || j.steps.connected) && (
        <div style={section}>
          <h4 style={h4}>Quotation</h4>
          <QuoteBox key={d.quotes[0]?.id ?? 'new'} j={j} q={d.quotes[0] ?? null} older={d.quotes.slice(1)} act={act} />
        </div>
      )}

      <div style={section}>
        <h4 style={h4}>Calls</h4>
        {d.calls.length === 0 && <p style={text}>No calls yet.</p>}
        {d.calls.map(c => (
          <div key={c.id} style={{ display: 'grid', gap: 5 }}>
            <p style={text}><strong style={{ color: INK }}>{c.label}</strong>, {when(c.createdAt)}{c.status === 'active' ? ' — on now' : ` — ${c.outcome || c.status}${c.durationSeconds ? `, ${Math.floor(c.durationSeconds / 60)}:${String(c.durationSeconds % 60).padStart(2, '0')}` : ''}`}</p>
            {c.transcript && <Words title="Transcript" words={c.transcript} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function Words({ title, words }: { title: string; words: string }) {
  return (
    <details>
      <summary style={{ fontSize: 12.5, fontWeight: 700, cursor: 'pointer', color: INK }}>{title}</summary>
      <pre style={{ margin: '8px 0 0', padding: 12, background: '#f8fafc', borderRadius: 10, fontSize: 12.5, lineHeight: 1.65, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'inherit', color: '#334155', maxHeight: 360, overflowY: 'auto' }}>{words}</pre>
    </details>
  );
}

/* ── The quotation ── */

function QuoteBox({ j, q, older, act }: { j: Journey; q: Quote | null; older: Quote[]; act: (action: string, extra?: Record<string, unknown>, said?: string) => Promise<Reply> }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [how, setHow] = useState('');
  const pdf = q ? `${API_BASE}/api/call-journey.php?action=pdf&accountId=${encodeURIComponent(getActiveAccountId() ?? '')}&id=${encodeURIComponent(q.id)}${getSession()?.token && getSession()?.token !== 'cookie' ? `&token=${encodeURIComponent(getSession()!.token)}` : ''}` : '';
  if (editing || !q) return !q && !editing
    ? <button type="button" style={{ ...small, justifySelf: 'start' }} onClick={() => setEditing(true)}><Plus size={13} /> Write a quotation</button>
    : <QuoteForm q={q} act={act} onDone={() => setEditing(false)} />;
  const state = q.advancePaidAt ? `Advance paid ${when(q.advancePaidAt)}` : q.status === 'accepted' ? `Accepted by ${q.acceptedName}, ${when(q.acceptedAt)}` : q.status === 'sent' ? `Sent ${when(q.sentAt)} by ${q.sentVia}` : 'Draft. Nothing has been sent.';
  return (
    <div style={{ display: 'grid', gap: 9 }}>
      <p style={{ ...text, color: INK, fontWeight: 700 }}>{q.number}{q.version > 1 ? ` version ${q.version}` : ''}: {q.title}, {q.totalCents ? q.total : 'no price yet'}</p>
      <p style={text}>{[q.advance && `${q.advancePct}% in advance: ${q.advance}`, q.startDate && `Starts ${q.startDate}`, q.validUntil && `Valid until ${q.validUntil}`].filter(Boolean).join(' · ')}</p>
      <p style={{ ...text, color: q.status === 'accepted' ? OK : '#475569', fontWeight: 600 }}>{state}</p>
      {q.sendNote && <p style={text}>{q.sendNote}</p>}
      {q.approval && <p style={text}>Your yes: {q.approval.who}, {when(q.approval.at)}, {q.approval.via === 'call' ? `on the call: “${q.approval.words}”` : 'in the app'}</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {q.status === 'draft' && <button type="button" style={main} disabled={busy || !q.totalCents} onClick={() => void (async () => {
          if (!await askConfirm({ title: `Send ${q.number} to ${j.name || j.phone}?`, message: `${q.title} for ${q.total}${q.advance ? `, with ${q.advance} in advance` : ''}. It goes to ${[q.customerEmail, q.customerPhone].filter(Boolean).join(' and ')}, by text only if they agreed to texts.`, confirmLabel: 'Send the quotation' })) return;
          setBusy(true); await act('quote_send', { quoteId: q.id, yes: true }); setBusy(false);
        })()}><Send size={13} /> Send</button>}
        {q.status !== 'accepted' && <button type="button" style={small} onClick={() => setEditing(true)}>{q.status === 'draft' ? 'Change' : 'Make a new version'}</button>}
        <a href={pdf} style={{ ...small, textDecoration: 'none' }}>PDF</a>
        {q.link && <a href={q.link} target="_blank" rel="noreferrer" style={{ ...small, textDecoration: 'none' }}>Customer’s page</a>}
      </div>
      {q.status === 'accepted' && !!q.advance && !q.advancePaidAt && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
          <label style={{ ...lbl, flex: '0 1 230px' }}>Did they pay {q.advance} another way?
            <select data-field="sq.how" style={inp} value={how} onChange={e => setHow(e.target.value)}>
              <option value="">Choose how</option><option value="bank transfer">Bank transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="card, taken by you">Card, taken by me</option>
            </select>
          </label>
          <button type="button" style={small} disabled={busy || !how} onClick={() => void (async () => { setBusy(true); await act('quote_paid', { quoteId: q.id, how }); setBusy(false); })()}>The advance is paid</button>
        </div>
      )}
      {older.length > 0 && <p style={text}>Earlier: {older.map(o => `${o.number} v${o.version} (${o.status === 'superseded' ? 'replaced' : o.status})`).join(', ')}</p>}
    </div>
  );
}

function useForm<T extends object>(start: T) {
  const [f, setF] = useState(start);
  const [err, setErr] = useState<{ field: string; says: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const says = (field: string) => (err?.field === field ? <span role="alert" style={{ color: BAD, fontSize: 12, fontWeight: 600 }}>{err.says}</span> : null);
  const run = async (go: () => Promise<Reply>): Promise<Reply | null> => {
    setBusy(true); setErr(null);
    const r = await go();
    setBusy(false);
    if (!r.success) { setErr({ field: r.field ?? '', says: String(r.error ?? 'That did not work.') }); return null; }
    return r;
  };
  return { f, set: (p: Partial<T>) => setF(o => ({ ...o, ...p })), err, says, busy, run, setBusy };
}
const General = ({ err }: { err: { field: string; says: string } | null }) => (err && !err.field ? <p role="alert" style={{ ...text, color: BAD }}>{err.says}</p> : null);
const formBox: React.CSSProperties = { background: '#f8fafc', border: `1px solid ${LINE}`, borderRadius: 13, padding: 'clamp(12px, 3vw, 16px)', display: 'grid', gap: 13, minWidth: 0 };

function QuoteForm({ q, act, onDone }: { q: Quote | null; act: (action: string, extra?: Record<string, unknown>, said?: string) => Promise<Reply>; onDone: () => void }) {
  const { f, set, err, says, busy, run } = useForm({
    title: q?.title ?? '', currency: q?.currency ?? 'USD', advancePct: String(q?.advancePct ?? 30), startDate: q?.startDate ?? '', validDays: String(q?.validDays ?? 14), terms: q?.terms ?? '', customerEmail: q?.customerEmail ?? '',
    lines: q?.rawLines.length ? q.rawLines.map(l => ({ item: l.item, qty: String(l.qty), price: l.unitCents ? String(l.unitCents / minor(q.currency)) : '' })) : [{ item: '', qty: '1', price: '' }],
  });
  const line = (i: number, p: Partial<{ item: string; qty: string; price: string }>) => set({ lines: f.lines.map((l, k) => (k === i ? { ...l, ...p } : l)) });
  return (
    <div style={formBox}>
      <label style={lbl}>What the quotation is for<input data-field="sq.title" style={inp} value={f.title} onChange={e => set({ title: e.target.value })} /></label>
      <div style={{ display: 'grid', gap: 8 }} data-field="sq.lines">
        {f.lines.map((l, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
            <label style={{ ...lbl, flex: '3 1 180px' }}>Item<input style={inp} value={l.item} onChange={e => line(i, { item: e.target.value })} /></label>
            <label style={{ ...lbl, flex: '1 1 60px' }}>Quantity<input style={inp} inputMode="decimal" value={l.qty} onChange={e => line(i, { qty: e.target.value })} /></label>
            <label style={{ ...lbl, flex: '1 1 90px' }}>Price each<input style={inp} inputMode="decimal" value={l.price} onChange={e => line(i, { price: e.target.value })} /></label>
            {f.lines.length > 1 && <button type="button" style={small} onClick={() => set({ lines: f.lines.filter((_, k) => k !== i) })}>Remove</button>}
          </div>
        ))}
        {says('sq.lines')}
        <button type="button" style={{ ...small, justifySelf: 'start' }} onClick={() => set({ lines: [...f.lines, { item: '', qty: '1', price: '' }] })}><Plus size={13} /> Add a line</button>
      </div>
      <div style={grid}>
        <label style={lbl}>Currency<input data-field="sq.currency" style={inp} maxLength={3} value={f.currency} onChange={e => set({ currency: e.target.value.toUpperCase() })} />{says('sq.currency')}</label>
        <label style={lbl}>Advance, %<input data-field="sq.advancePct" style={inp} inputMode="decimal" value={f.advancePct} onChange={e => set({ advancePct: e.target.value })} />{says('sq.advancePct')}</label>
        <label style={lbl}>Work starts<input data-field="sq.startDate" type="date" style={inp} value={f.startDate} onChange={e => set({ startDate: e.target.value })} />{says('sq.startDate')}</label>
        <label style={lbl}>Valid for, days<input data-field="sq.validDays" style={inp} inputMode="numeric" value={f.validDays} onChange={e => set({ validDays: e.target.value })} />{says('sq.validDays')}</label>
        <label style={lbl}>Customer’s email<input data-field="sq.customerEmail" type="email" style={inp} value={f.customerEmail} onChange={e => set({ customerEmail: e.target.value })} />{says('sq.customerEmail')}</label>
      </div>
      <label style={lbl}>Terms<textarea style={{ ...inp, minHeight: 70 }} value={f.terms} onChange={e => set({ terms: e.target.value })} /></label>
      <General err={err} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={main} disabled={busy} onClick={() => void run(() => act('quote_save', { quoteId: q?.id, quote: { ...f, advancePct: Number(f.advancePct), validDays: Number(f.validDays), lines: f.lines.map(l => ({ item: l.item, qty: Number(l.qty), price: l.price })) } }, 'Draft saved. Nothing has been sent.')).then(r => { if (r) onDone(); })}>Save draft</button>
        <button type="button" style={small} onClick={onDone}>Cancel</button>
      </div>
    </div>
  );
}

/* ── Set-up, a new customer, the demo ── */

function Zone({ value, onChange, field }: { value: string; onChange: (v: string) => void; field: string }) {
  const zones = useMemo(() => allZones(value), [value]);
  return <select data-field={field} style={inp} value={value} onChange={e => onChange(e.target.value)}><option value="">Choose…</option>{zones.map(z => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}</select>;
}

function Setup({ value, voices, onSaved }: { value: Settings; voices: { id: string; name: string }[]; onSaved: (r: Reply) => void }) {
  const { f, set, err, says, busy, run } = useForm({ ...value, ownerTimezone: value.ownerTimezone || here(), advancePct: String(value.advancePct), validDays: String(value.validDays) });
  const line = (k: 'company' | 'trade' | 'area' | 'ownerName' | 'ownerPhone' | 'currency' | 'advancePct' | 'validDays' | 'reviewLink', label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label style={lbl}>{label}<input data-field={`cj.${k}`} style={inp} value={f[k]} onChange={e => set({ [k]: e.target.value })} {...more} />{says(`cj.${k}`)}</label>
  );
  return (
    <div style={formBox}>
      <h4 style={h4}>Your business, as the AI describes it</h4>
      <div style={grid}>{line('company', 'Company name')}{line('trade', 'What you do', { placeholder: 'Plumbing, electrical, cleaning…' })}{line('area', 'Area you work in')}</div>
      <label style={lbl}>Services<textarea data-field="cj.services" style={{ ...inp, minHeight: 60 }} value={f.services} onChange={e => set({ services: e.target.value })} /></label>
      <label style={lbl}>Prices the AI may mention. Anything else it leaves to you.<textarea data-field="cj.prices" style={{ ...inp, minHeight: 60 }} value={f.prices} onChange={e => set({ prices: e.target.value })} /></label>
      <h4 style={h4}>You</h4>
      <div style={grid}>
        {line('ownerName', 'Your name')}{line('ownerPhone', 'Your phone', { type: 'tel', placeholder: '+15551234567' })}
        <label style={lbl}>Your time zone<Zone field="cj.ownerTimezone" value={f.ownerTimezone} onChange={v => set({ ownerTimezone: v })} />{says('cj.ownerTimezone')}</label>
      </div>
      <h4 style={h4}>Calls</h4>
      <div style={grid}>
        <label style={lbl}>Voice agent that makes the calls
          <select data-field="cj.voiceAgentId" style={inp} value={f.voiceAgentId} onChange={e => set({ voiceAgentId: e.target.value })}><option value="">Choose…</option>{voices.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select>{says('cj.voiceAgentId')}
        </label>
        <label style={{ ...lbl, display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13, fontWeight: 600 }}><input data-field="cj.booking" type="checkbox" checked={f.booking} onChange={e => set({ booking: e.target.checked })} /> It may also book a time for people who phone in</label>
      </div>
      <h4 style={h4}>Quotations</h4>
      <div style={grid}>{line('currency', 'Currency', { maxLength: 3 })}{line('advancePct', 'Advance, %', { inputMode: 'decimal' })}{line('validDays', 'Valid for, days', { inputMode: 'numeric' })}{line('reviewLink', 'Your Google review link', { placeholder: 'https://g.page/…' })}</div>
      <label style={lbl}>Terms on every quotation<textarea data-field="cj.terms" style={{ ...inp, minHeight: 60 }} value={f.terms} onChange={e => set({ terms: e.target.value })} /></label>
      <General err={err} />
      <button type="button" style={{ ...main, justifySelf: 'start' }} disabled={busy} onClick={() => void run(() => journeyCall('settings_save', { settings: f }) as Promise<Reply>).then(r => { if (r) onSaved(r); })}>{busy && <Loader size={13} className="spin" />} Save</button>
    </div>
  );
}

interface NewCustomer { name: string; phone: string; email: string; prospectId: string }
function AddCustomer({ start, onSaved }: { start?: Partial<NewCustomer>; onSaved: (id: string) => void }) {
  const { f, set, err, says, busy, run } = useForm({ name: start?.name ?? '', phone: start?.phone ?? '', email: start?.email ?? '', prospectId: start?.prospectId ?? '', timezone: '', need: '', marketing: false, service: false, wording: '', method: '', place: '' });
  const agreed = f.marketing || f.service;
  return (
    <div style={formBox}>
      <h4 style={h4}>Add a customer</h4>
      <div style={grid}>
        <label style={lbl}>Name<input data-field="cj.name" style={inp} value={f.name} onChange={e => set({ name: e.target.value })} />{says('cj.name')}</label>
        <label style={lbl}>Phone<input data-field="cj.phone" type="tel" style={inp} placeholder="+15551234567" value={f.phone} onChange={e => set({ phone: e.target.value })} />{says('cj.phone')}</label>
        <label style={lbl}>Email (optional)<input data-field="cj.email" type="email" style={inp} value={f.email} onChange={e => set({ email: e.target.value })} />{says('cj.email')}</label>
        <label style={lbl}>Their time zone<Zone field="cj.timezone" value={f.timezone} onChange={v => set({ timezone: v })} />{says('cj.timezone')}</label>
      </div>
      <label style={lbl}>What they need<input data-field="cj.need" style={inp} value={f.need} onChange={e => set({ need: e.target.value })} /></label>
      <h4 style={h4}>What they agreed to</h4>
      <p style={text}>The AI calls only people who agreed to it. A number from prospect search has not.</p>
      <label style={{ ...text, display: 'flex', gap: 8 }}><input data-field="cj.consent" type="checkbox" checked={f.marketing} onChange={e => set({ marketing: e.target.checked })} /> Sales calls by an AI assistant, in writing</label>
      <label style={{ ...text, display: 'flex', gap: 8 }}><input type="checkbox" checked={f.service} onChange={e => set({ service: e.target.checked })} /> Calls by an AI assistant about their own booking, quotation or job</label>
      {agreed && (
        <div style={grid}>
          <label style={{ ...lbl, gridColumn: '1 / -1' }}>The words they agreed to<textarea data-field="cj.wording" style={{ ...inp, minHeight: 60 }} value={f.wording} onChange={e => set({ wording: e.target.value })} />{says('cj.wording')}</label>
          <label style={lbl}>How they agreed<input data-field="cj.method" style={inp} placeholder="Website form, signed paper…" value={f.method} onChange={e => set({ method: e.target.value })} />{says('cj.method')}</label>
          <label style={lbl}>Where it is kept (optional)<input style={inp} value={f.place} onChange={e => set({ place: e.target.value })} /></label>
        </div>
      )}
      <General err={err} />
      <button type="button" style={{ ...main, justifySelf: 'start' }} disabled={busy} onClick={() => void run(() => journeyCall('save', { ...f, consents: [f.marketing && 'marketing', f.service && 'service'].filter(Boolean) }) as Promise<Reply>).then(r => { if (r) onSaved(String(r.id)); })}>Add customer</button>
    </div>
  );
}

function Demo({ settings, webPhones, onStarted }: { settings: Settings; webPhones: boolean; onStarted: (id: string, message: string) => void }) {
  const { f, set, err, says, busy, run } = useForm({ ownerPhone: settings.ownerPhone, ownerTimezone: settings.ownerTimezone || here(), name: '', customerPhone: '', customerTimezone: here(), email: '', need: '', agreed: false, textsOk: false, line: webPhones ? 'web' : '' });
  const web = f.line === 'web';
  const go = (start: 'call' | 'booking') => void run(() => journeyCall('demo', { ...f, start }) as Promise<Reply>).then(r => { if (r) onStarted(String(r.id), String(r.message ?? 'Started.')); });
  return (
    <div style={formBox}>
      <h4 style={h4}>Run a demo with two phones</h4>
      {webPhones && (
        <fieldset data-field="cd.line" style={{ border: 0, margin: 0, padding: 0, display: 'grid', gap: 7 }}>
          <legend style={{ ...lbl, padding: 0, marginBottom: 6 }}>Which phones</legend>
          <label style={{ ...text, display: 'flex', gap: 8 }}><input type="radio" name="cd-line" checked={web} onChange={() => set({ line: 'web' })} /> Web phones: two devices open a link, and the AI rings them over the internet. No phone company is needed.</label>
          <label style={{ ...text, display: 'flex', gap: 8 }}><input type="radio" name="cd-line" checked={!web} onChange={() => set({ line: '' })} /> Telephone numbers, through your Twilio account</label>
        </fieldset>
      )}
      <p style={text}>The real AI, real conversations and a real quotation, marked as a demo. The booking is about 5 minutes away: your phone rings when it is made, and again 2 minutes before it. Payment works only with a test key. Calls go out between 8 am and 9 pm on each phone’s own clock.</p>
      <div style={grid}>
        {!web && <label style={lbl}>Your phone (the owner)<input data-field="cd.ownerPhone" type="tel" style={inp} placeholder="+923001234567" value={f.ownerPhone} onChange={e => set({ ownerPhone: e.target.value })} />{says('cd.ownerPhone')}</label>}
        <label style={lbl}>Your time zone<Zone field="cd.ownerTimezone" value={f.ownerTimezone} onChange={v => set({ ownerTimezone: v })} />{says('cd.ownerTimezone')}</label>
        <label style={lbl}>Who plays the customer<input data-field="cd.name" style={inp} value={f.name} onChange={e => set({ name: e.target.value })} />{says('cd.name')}</label>
        {!web && <label style={lbl}>Their phone<input data-field="cd.customerPhone" type="tel" style={inp} value={f.customerPhone} onChange={e => set({ customerPhone: e.target.value })} />{says('cd.customerPhone')}</label>}
        <label style={lbl}>Their time zone<Zone field="cd.customerTimezone" value={f.customerTimezone} onChange={v => set({ customerTimezone: v })} />{says('cd.customerTimezone')}</label>
        <label style={lbl}>Their email, for the quotation<input data-field="cd.email" type="email" style={inp} value={f.email} onChange={e => set({ email: e.target.value })} />{says('cd.email')}</label>
        <label style={lbl}>What they need<input style={inp} placeholder="A new roof, a boiler service…" value={f.need} onChange={e => set({ need: e.target.value })} /></label>
      </div>
      <label style={{ ...text, display: 'flex', gap: 8 }}><input data-field="cd.agreed" type="checkbox" checked={f.agreed} onChange={e => set({ agreed: e.target.checked })} /> This person agreed to be called by an AI assistant that listens and takes notes</label>
      {says('cd.agreed')}
      <label style={{ ...text, display: 'flex', gap: 8 }}><input type="checkbox" checked={f.textsOk} onChange={e => set({ textsOk: e.target.checked })} /> They also agreed to text messages</label>
      <General err={err} />{err?.field.startsWith('cj.') && <p role="alert" style={{ ...text, color: BAD }}>{err.says}</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={main} disabled={busy} onClick={() => go('call')}>{busy ? <Loader size={13} className="spin" /> : <Phone size={13} />} {web ? 'Make the two web phones' : 'Start with the booking call'}</button>
        {!web && <button type="button" style={small} disabled={busy} onClick={() => go('booking')}>Skip it: book for 3 minutes from now</button>}
      </div>
    </div>
  );
}
