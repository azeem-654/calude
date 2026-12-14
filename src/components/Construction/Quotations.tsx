/**
 * Quotations (docs/CONSTRUCTION-PLAN.md, Release 4; the route is
 * worker/src/routes/quotes.ts).
 *
 * A quote is made only from a design the engineer approved. The editor
 * previews the price with the same arithmetic the server runs
 * (lib/construction.ts priceQuote) and shows, before sending, whether the
 * owner's limits would hold it. Send runs those limits on the server: inside
 * them the quote goes out by email (PDF attached) and WhatsApp; outside, it
 * is held for the reviewer. Versions are kept, and the client's link shows
 * only the newest one sent.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Copy, Download, FilePlus2, Loader, Plus, Save, Send, Trash2 } from 'lucide-react';
import Header from '../Layout/Header';
import { usePageTitle } from '../../services/pageTitle';
import { getSession } from '../../services/auth';
import { pkr, presetById, type Estimate, type PresetId } from '../../../worker/src/lib/estimating';
import {
  holdReasons, milestoneTotal, priceQuote,
  type ClientFigures, type ConstructionSettings, type InternalFigures, type Milestone, type QuoteTerms,
} from '../../../worker/src/lib/construction';
import Figures from './QuoteFigures';
import { BAD, INK, MUTED, OK, WARN, accountQuery, box, btn, call, chip, day, download, grid, input, label, primary } from './ui';

interface QuoteSummary {
  id: string; jobId: string; number: string; version: number; status: string; clientName: string; clientPhone: string; clientEmail: string;
  city: string; marginPct: number; discountPct: number; total: number; heldReasons: string[]; approvedBy: string; sentAt: string; sentVia: string;
  validUntil: string; expired: boolean; accepted: { name: string; at: string; ip: string } | null; createdAt: string; updatedAt: string;
}
interface QuoteFull extends QuoteSummary { internal: InternalFigures; figures: ClientFigures; terms: QuoteTerms; linkPath: string }
/** The reminder plan as the server sees it (routes/quoteFollowups.ts). `next` is a time, 'off', or ''. */
interface FollowUp { sent: number; of: number; days: number[]; stopped: string; next: string }
interface Who { settings: ConstructionSettings; canEdit: boolean; isReviewer: boolean }
interface JobLite { id: string; title: string; clientName: string; status: string; preset: string }
interface JobFull { job: JobLite & { clientPhone: string; clientEmail: string; approved: Estimate | null; engineerName: string; drawingVersion: number }; estimate: { inputs: { city?: string } } | null }

const STATUS: Record<string, [string, string]> = {
  draft: ['Draft', MUTED], held: ['Held for approval', WARN], ready: ['Approved, not delivered', WARN], sent: ['Sent', '#4338ca'],
  accepted: ['Accepted', OK], declined: ['Declined', BAD], superseded: ['Replaced by a newer version', MUTED],
};
const statusChip = (q: { status: string; expired?: boolean }) => {
  const [t, c] = q.expired ? ['Expired', BAD] : STATUS[q.status] ?? [q.status, MUTED];
  return <span style={chip(c)}>{t}</span>;
};

type View = { kind: 'list' } | { kind: 'new'; jobId: string } | { kind: 'edit'; quote: QuoteFull } | { kind: 'open'; id: string };

export default function Quotations() {
  usePageTitle('Quotations');
  const [params, setParams] = useSearchParams();
  const [who, setWho] = useState<Who | null>(null);
  const [quotes, setQuotes] = useState<QuoteSummary[] | null>(null);
  const [jobs, setJobs] = useState<JobLite[]>([]);
  const [error, setError] = useState('');
  const [view, setView] = useState<View>(() => params.get('job') ? { kind: 'new', jobId: params.get('job')! } : params.get('open') ? { kind: 'open', id: params.get('open')! } : { kind: 'list' });
  const isClient = getSession()?.user?.role === 'client';

  const load = useCallback(async () => {
    const [w, q, j] = await Promise.all([
      call<Who>('design-jobs', 'settings_get'),
      call<{ quotes: QuoteSummary[] }>('quotes', 'list'),
      call<{ jobs: JobLite[] }>('design-jobs', 'list'),
    ]);
    if (w.success) setWho({ settings: w.settings, canEdit: w.canEdit, isReviewer: w.isReviewer });
    if (q.success) setQuotes(q.quotes); else { setQuotes([]); setError(q.error || 'Could not load the quotes.'); }
    if (j.success) setJobs(j.jobs.filter(x => x.status === 'approved'));
  }, []);
  useEffect(() => { void load(); }, [load]);
  const go = (v: View) => { setView(v); setParams({}); };

  /* The newest version of each quote, newest first. */
  const families = useMemo(() => {
    const m = new Map<string, QuoteSummary>();
    for (const q of quotes ?? []) { const cur = m.get(q.number); if (!cur || q.version > cur.version) m.set(q.number, q); }
    return [...m.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [quotes]);
  const quoted = new Set((quotes ?? []).map(q => q.jobId));

  return (
    <div>
      <Header title="Quotations" subtitle="Branded quotes from approved designs, with your approval rules" />
      <div style={{ padding: 'clamp(14px, 3vw, 28px)', display: 'grid', gap: 14, maxWidth: 1100, boxSizing: 'border-box' }}>
        {error && <div role="alert" style={{ ...box, color: BAD, fontSize: 13 }}>{error}</div>}
        {!who || !quotes ? <div style={{ ...box, color: MUTED, fontSize: 13 }}><Loader size={14} className="spin" /> Loading…</div>
          : view.kind === 'new' ? <QuoteEditor who={who} jobId={view.jobId} onSaved={id => { void load(); go({ kind: 'open', id }); }} onCancel={() => go({ kind: 'list' })} />
          : view.kind === 'edit' ? <QuoteEditor who={who} jobId={view.quote.jobId} from={view.quote} onSaved={id => { void load(); go({ kind: 'open', id }); }} onCancel={() => go({ kind: 'open', id: view.quote.id })} />
          : view.kind === 'open' ? <QuoteDetail id={view.id} who={who} onBack={() => go({ kind: 'list' })} onEdit={q => go({ kind: 'edit', quote: q })} onChanged={() => void load()} onOpen={id => go({ kind: 'open', id })} />
          : (
            <>
              {who.canEdit && !isClient && (
                <section style={{ ...box, display: 'grid', gap: 10 }}>
                  <h2 style={{ margin: 0, fontSize: 15 }}>New quote</h2>
                  {jobs.length === 0
                    ? <span style={{ fontSize: 13, color: MUTED }}>Quotes are made from designs the engineer approved. None is approved yet — see Design reviews.</span>
                    : (
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {jobs.map(j => (
                          <button key={j.id} type="button" style={btn} onClick={() => go({ kind: 'new', jobId: j.id })}>
                            <FilePlus2 size={14} /> {j.title}{j.clientName ? ` · ${j.clientName}` : ''}{quoted.has(j.id) ? ' (quoted)' : ''}
                          </button>
                        ))}
                      </div>
                    )}
                </section>
              )}
              {families.length === 0 ? <div style={{ ...box, fontSize: 13, color: MUTED }}>No quotes yet.</div> : families.map(q => (
                <div key={q.number} style={{ ...box, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: INK, fontSize: 14 }}>{q.number} <span style={{ color: MUTED, fontWeight: 600 }}>v{q.version}</span> {statusChip(q)}</div>
                    <div style={{ fontSize: 12, color: MUTED, overflowWrap: 'anywhere' }}>{q.clientName} · {pkr(q.total)}{q.validUntil ? ` · valid until ${day(q.validUntil)}` : ''}</div>
                  </div>
                  <button type="button" style={btn} onClick={() => go({ kind: 'open', id: q.id })}>Open</button>
                </div>
              ))}
            </>
          )}
      </div>
    </div>
  );
}

/* ── Making or changing a quote ── */

function QuoteEditor({ who, jobId, from, onSaved, onCancel }: { who: Who; jobId: string; from?: QuoteFull; onSaved: (id: string) => void; onCancel: () => void }) {
  const s = who.settings;
  const [job, setJob] = useState<JobFull | null>(null);
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState(() => ({
    clientName: from?.clientName ?? '', clientPhone: from?.clientPhone ?? '', clientEmail: from?.clientEmail ?? '',
    marginPct: String(from?.marginPct ?? s.quote.defaultMarginPct ?? ''), discountPct: String(from?.discountPct ?? ''),
    scope: from?.terms.scope ?? s.quote.scope, exclusions: from?.terms.exclusions ?? s.quote.exclusions, terms: from?.terms.terms ?? s.quote.terms,
  }));
  const [ms, setMs] = useState<{ label: string; pct: string }[]>(() => (from?.terms.milestones ?? s.quote.milestones).map(m => ({ label: m.label, pct: String(m.pct) })));

  useEffect(() => {
    void call<JobFull>('design-jobs', 'get', { id: jobId }).then(r => {
      if (!r.success) { setError({ field: 'q.job', message: r.error || 'That design could not be opened.' }); return; }
      setJob(r);
      if (!from) setF(x => ({ ...x, clientName: x.clientName || r.job.clientName, clientPhone: x.clientPhone || r.job.clientPhone, clientEmail: x.clientEmail || r.job.clientEmail }));
    });
  }, [jobId, from]);

  const milestones: Milestone[] = ms.map(m => ({ label: m.label.trim(), pct: Number(m.pct) || 0 }));
  const priced = job?.job.approved ? priceQuote(job.job.approved, f.marginPct, f.discountPct, milestones, s) : null;
  const holds = priced?.ok ? holdReasons({ actualMarginPct: priced.internal.actualMarginPct, discountPct: priced.internal.discountPct, total: priced.client.total, city: job?.estimate?.inputs.city ?? '', preset: (job?.job.preset || 'peb') as PresetId }, s.limits) : [];

  const save = async () => {
    setBusy(true); setError(null);
    const r = await call<{ id: string }>('quotes', 'save', { ...(from ? { id: from.id } : { jobId }), ...f, milestones });
    setBusy(false);
    if (r.success) onSaved(r.id); else setError({ field: r.field || '', message: r.error || 'Not saved.' });
  };
  const err = (field: string) => error?.field === field ? <span role="alert" style={{ color: BAD, fontSize: 12, fontWeight: 600 }}>{error.message}</span> : null;
  const editingDraft = from && (from.status === 'draft' || from.status === 'held');

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <section style={{ ...box, display: 'grid', gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>{from ? (editingDraft ? `Change ${from.number} v${from.version}` : `New version of ${from.number}`) : 'New quote'}{job ? `: ${job.job.title}` : ''}</h2>
        <div data-field="q.job">
          {job && <span style={{ fontSize: 12.5, color: MUTED }}>{presetById(job.job.preset)?.label} · approved by Eng. {job.job.engineerName}, drawing version {job.job.drawingVersion}</span>}
          {err('q.job')}
        </div>
        {!s.company.name && <span role="status" style={{ fontSize: 12.5, color: WARN }}>Add your letterhead in Estimating → Settings before the first quote.</span>}
        <div style={grid(220)}>
          <label style={label}>Client’s name<input data-field="q.clientName" style={input} value={f.clientName} onChange={e => setF({ ...f, clientName: e.target.value })} />{err('q.clientName')}</label>
          <label style={label}>Client’s WhatsApp<input data-field="q.clientPhone" style={input} value={f.clientPhone} placeholder="+92 300 1234567" onChange={e => setF({ ...f, clientPhone: e.target.value })} />{err('q.clientPhone')}</label>
          <label style={label}>Client’s email<input data-field="q.clientEmail" style={input} type="email" value={f.clientEmail} onChange={e => setF({ ...f, clientEmail: e.target.value })} />{err('q.clientEmail')}</label>
        </div>
        <div style={grid(200)}>
          <label style={label}>Margin (% of price before tax)<input data-field="q.margin" style={input} type="number" value={f.marginPct} onChange={e => setF({ ...f, marginPct: e.target.value })} />{err('q.margin')}</label>
          <label style={label}>Discount (%)<input data-field="q.discount" style={input} type="number" value={f.discountPct} onChange={e => setF({ ...f, discountPct: e.target.value })} />{err('q.discount')}</label>
        </div>
        <div style={{ display: 'grid', gap: 8 }} data-field="q.milestones">
          <div style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>Payment milestones <span style={{ fontWeight: 400, color: milestoneTotal(milestones) === 100 ? MUTED : BAD }}>({milestoneTotal(milestones)}% of 100%)</span></div>
          {ms.map((m, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 90px auto', gap: 8 }}>
              <input aria-label={`Milestone ${i + 1}`} style={input} value={m.label} placeholder="Advance with order" onChange={e => setMs(ms.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
              <input aria-label={`Milestone ${i + 1} percent`} style={input} type="number" value={m.pct} onChange={e => setMs(ms.map((x, j) => j === i ? { ...x, pct: e.target.value } : x))} />
              <button type="button" style={btn} aria-label={`Remove milestone ${i + 1}`} onClick={() => setMs(ms.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
            </div>
          ))}
          <button type="button" style={{ ...btn, justifySelf: 'start' }} onClick={() => setMs([...ms, { label: '', pct: '' }])}><Plus size={14} /> Add a milestone</button>
          {err('q.milestones')}
        </div>
        <label style={label}>Scope of work<textarea data-field="q.scope" style={{ ...input, minHeight: 70 }} value={f.scope} onChange={e => setF({ ...f, scope: e.target.value })} /></label>
        <label style={label}>Exclusions<textarea data-field="q.exclusions" style={{ ...input, minHeight: 60 }} value={f.exclusions} onChange={e => setF({ ...f, exclusions: e.target.value })} /></label>
        <label style={label}>Terms<textarea data-field="q.terms" style={{ ...input, minHeight: 60 }} value={f.terms} onChange={e => setF({ ...f, terms: e.target.value })} /></label>
      </section>

      <section style={{ ...box, display: 'grid', gap: 10 }} aria-label="Preview">
        <h2 style={{ margin: 0, fontSize: 15 }}>Preview</h2>
        {!priced ? <span style={{ fontSize: 13, color: MUTED }}>{job ? 'This design has no approved figures.' : 'Loading the design…'}</span>
          : !priced.ok ? <span role="status" style={{ fontSize: 13, color: WARN }}>{priced.error}</span>
          : (
            <>
              <Figures figures={priced.client} />
              <div style={{ fontSize: 12.5, color: '#334155', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                <span>Cost {pkr(priced.internal.cost)}</span>
                <span>Margin after discount <strong>{priced.internal.actualMarginPct}%</strong></span>
              </div>
              {holds.length > 0
                ? <div role="status" style={{ fontSize: 12.5, color: WARN }}><strong>Will be held for approval when sent:</strong><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{holds.map(h => <li key={h}>{h}</li>)}</ul></div>
                : <span role="status" style={{ fontSize: 12.5, color: OK }}>Inside your limits: it will go out when you send it.</span>}
            </>
          )}
      </section>

      {error && !['q.job', 'q.clientName', 'q.clientPhone', 'q.clientEmail', 'q.margin', 'q.discount', 'q.milestones'].includes(error.field) && <div role="alert" style={{ color: BAD, fontSize: 13 }}>{error.message}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={primary} disabled={busy || !job} onClick={() => void save()}>{busy ? <Loader size={14} className="spin" /> : <Save size={14} />} Save as draft</button>
        <button type="button" style={btn} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

/* ── One quote ── */

function QuoteDetail({ id, who, onBack, onEdit, onChanged, onOpen }: { id: string; who: Who; onBack: () => void; onEdit: (q: QuoteFull) => void; onChanged: () => void; onOpen: (id: string) => void }) {
  const navigate = useNavigate();
  const [q, setQ] = useState<QuoteFull | null>(null);
  const [events, setEvents] = useState<{ kind: string; detail: string; byWho: string; at: string }[]>([]);
  const [fu, setFu] = useState<FollowUp | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [outcome, setOutcome] = useState('');
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const r = await call<{ quote: QuoteFull; events: typeof events; followUp: FollowUp }>('quotes', 'get', { id });
    if (r.success) { setQ(r.quote); setEvents(r.events); setFu(r.followUp ?? null); } else setError(r.error || 'Could not open the quote.');
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  if (!q) return error ? <div role="alert" style={{ ...box, color: BAD, fontSize: 13 }}>{error}</div> : <div style={{ ...box, color: MUTED, fontSize: 13 }}><Loader size={14} className="spin" /> Opening…</div>;

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(action); setError(''); setOutcome('');
    const r = await call<{ status?: string; held?: string[]; channels?: { email: string; whatsapp: string } }>('quotes', action, { id, ...extra });
    setBusy('');
    if (!r.success) { setError(r.error || 'That did not work.'); return; }
    if (r.channels) setOutcome(r.status === 'held' ? `Held for approval. Reviewer: ${r.channels.email}; ${r.channels.whatsapp}.` : `Email: ${r.channels.email}. WhatsApp: ${r.channels.whatsapp}.`);
    void load(); onChanged();
  };
  const link = `${window.location.origin}${q.linkPath}`;
  const canApprove = q.status === 'held' && (who.canEdit || who.isReviewer);

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <button type="button" style={{ ...btn, justifySelf: 'start' }} onClick={onBack}>← All quotes</button>
      <section style={{ ...box, display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>{q.number} <span style={{ color: MUTED, fontWeight: 600 }}>version {q.version}</span> {statusChip(q)}</h2>
            <div style={{ fontSize: 12.5, color: MUTED, overflowWrap: 'anywhere' }}>{q.terms.title} · {q.clientName}{q.clientPhone ? ` · ${q.clientPhone}` : ''}{q.clientEmail ? ` · ${q.clientEmail}` : ''}</div>
          </div>
          <button type="button" style={btn} onClick={async () => { const e = await download(`/api/quotes.php?action=pdf&accountId=${accountQuery()}&id=${encodeURIComponent(q.id)}`, `${q.number}-v${q.version}.pdf`); if (e) setError(e); }}><Download size={14} /> PDF</button>
        </div>

        {q.status === 'held' && <div role="status" style={{ fontSize: 13, color: WARN }}><strong>Held:</strong><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{q.heldReasons.map(h => <li key={h}>{h}</li>)}</ul></div>}
        {q.status === 'ready' && <div role="status" style={{ fontSize: 13, color: WARN }}>Approved, but neither email nor WhatsApp could deliver it. Share the client’s link yourself, then mark it as sent.</div>}
        {q.status === 'superseded' && <div role="status" style={{ fontSize: 13, color: MUTED }}>A newer version replaced this one. The client’s link shows the newest version sent.</div>}
        {q.expired && <div role="status" style={{ fontSize: 13, color: BAD }}>Expired on {day(q.validUntil)} — the client can no longer accept it. Make a new version to send a fresh price.</div>}
        {q.accepted && <div role="status" style={{ fontSize: 13, color: OK }}><strong>Accepted</strong> by {q.accepted.name} on {new Date(q.accepted.at).toLocaleString()}{q.accepted.ip ? ` from ${q.accepted.ip}` : ''}.</div>}
        {fu && q.status === 'sent' && (
          <div role="status" style={{ fontSize: 12.5, color: '#334155', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>
              <strong>Reminders</strong> (days {fu.days.join(', ')}): {fu.sent} of {fu.of} sent.{' '}
              {fu.stopped ? `Stopped: ${fu.stopped}.` : fu.next === 'off' ? 'Switched off in Construction settings → Follow-ups.' : fu.next ? `Next ${new Date(fu.next).toLocaleString()}.` : ''}
            </span>
            {who.canEdit && !fu.stopped && fu.next && fu.next !== 'off' && (
              <button type="button" style={btn} disabled={!!busy} onClick={() => { const reason = window.prompt('Stop the reminders? Say why, e.g. "They replied by email" (optional).'); if (reason !== null) void act('followup_stop', { reason }); }}>Stop reminders</button>
            )}
          </div>
        )}
        {outcome && <div role="status" style={{ fontSize: 13, color: '#334155' }}>{outcome}</div>}
        {error && <div role="alert" style={{ fontSize: 13, color: BAD }}>{error}</div>}

        <div style={{ fontSize: 12.5, color: '#334155', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          <span>Cost {pkr(q.internal.cost)}</span><span>Margin {q.internal.marginPct}%</span><span>Discount {q.internal.discountPct}%</span>
          <span>Margin after discount <strong>{q.internal.actualMarginPct}%</strong></span>
          {q.validUntil && <span>Valid until {day(q.validUntil)}</span>}
          {q.sentVia && <span>Sent by {q.sentVia.replace(',', ' and ')}</span>}
          {q.approvedBy && <span>Approved by {q.approvedBy}</span>}
        </div>
        <Figures figures={q.figures} />

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {who.canEdit && q.status === 'draft' && <button type="button" style={primary} disabled={!!busy} onClick={() => void act('send')}>{busy === 'send' ? <Loader size={14} className="spin" /> : <Send size={14} />} Send to the client</button>}
          {canApprove && <button type="button" style={{ ...primary, background: OK }} disabled={!!busy} onClick={() => void act('approve')}>{busy === 'approve' ? <Loader size={14} className="spin" /> : <CheckCircle2 size={14} />} Approve and send</button>}
          {who.canEdit && (q.status === 'draft' || q.status === 'held') && <button type="button" style={btn} onClick={() => onEdit(q)}>Change</button>}
          {who.canEdit && ['sent', 'ready', 'declined'].includes(q.status) && <button type="button" style={btn} onClick={() => onEdit(q)}><FilePlus2 size={14} /> New version</button>}
          {['sent', 'ready', 'accepted'].includes(q.status) && (
            <button type="button" style={btn} onClick={() => { void navigator.clipboard?.writeText(link).then(() => setCopied(true)); }}><Copy size={14} /> {copied ? 'Link copied' : 'Copy the client’s link'}</button>
          )}
          {who.canEdit && q.status === 'ready' && <button type="button" style={btn} disabled={!!busy} onClick={() => void act('mark_sent')}>I sent the link</button>}
          {who.canEdit && q.status === 'sent' && <button type="button" style={{ ...btn, color: BAD }} disabled={!!busy} onClick={() => { if (window.confirm('Mark this quote as declined by the client?')) void act('mark_declined'); }}>Client declined</button>}
          <button type="button" style={btn} onClick={() => navigate(`/design-reviews?open=${encodeURIComponent(q.jobId)}`)}>The design</button>
        </div>
      </section>

      <section style={{ ...box, display: 'grid', gap: 6 }}>
        <h3 style={{ margin: 0, fontSize: 14 }}>History</h3>
        {events.length === 0 ? <span style={{ fontSize: 12.5, color: MUTED }}>Nothing yet.</span> : events.map((e, i) => (
          <div key={i} style={{ fontSize: 12.5, color: '#334155', overflowWrap: 'anywhere' }}>
            <span style={{ color: MUTED }}>{new Date(e.at).toLocaleString()}</span> · <strong>{e.kind.replace('_', ' ')}</strong> — {e.detail}{e.byWho ? ` (${e.byWho})` : ''}
          </div>
        ))}
      </section>
      <VersionLinks number={q.number} current={q.id} onOpen={onOpen} />
    </div>
  );
}

function VersionLinks({ number, current, onOpen }: { number: string; current: string; onOpen: (id: string) => void }) {
  const [rows, setRows] = useState<QuoteSummary[]>([]);
  useEffect(() => { void call<{ quotes: QuoteSummary[] }>('quotes', 'list').then(r => { if (r.success) setRows(r.quotes.filter(q => q.number === number).sort((a, b) => b.version - a.version)); }); }, [number, current]);
  if (rows.length < 2) return null;
  return (
    <section style={{ ...box, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <strong style={{ fontSize: 13 }}>Versions</strong>
      {rows.map(r => <button key={r.id} type="button" style={{ ...btn, ...(r.id === current ? { background: '#17191c', color: '#fff' } : {}) }} onClick={() => onOpen(r.id)}>v{r.version} · {STATUS[r.status]?.[0] ?? r.status}</button>)}
    </section>
  );
}
