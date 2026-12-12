/**
 * Design reviews — the engineer's queue (docs/CONSTRUCTION-PLAN.md,
 * Release 3; the route is worker/src/routes/designJobs.ts).
 *
 * The business sends a saved estimate for review (it is then locked). The
 * engineer uploads drawings by version, enters the final steel weight, and
 * approves or sends it back with a note. Approve and Send back appear only
 * to the login named as engineer in Estimating → Settings, and the server
 * checks it again. An approved design is what a quotation is made from.
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Download, FileUp, Loader, RotateCcw, Send, Trash2, XCircle } from 'lucide-react';
import Header from '../Layout/Header';
import { usePageTitle } from '../../services/pageTitle';
import { getSession } from '../../services/auth';
import { pkr, presetById, type Estimate } from '../../../worker/src/lib/estimating';
import type { ConstructionSettings } from '../../../worker/src/lib/construction';
import { BAD, INK, LINE, MUTED, OK, WARN, accountQuery, box, btn, call, chip, day, download, grid, input, label, primary, tonnes, uploadDrawing } from './ui';

interface Job {
  id: string; estimateId: string; title: string; clientName: string; clientPhone: string; clientEmail: string; status: string; dueAt: string;
  prelimSteelKg: number | null; finalSteelKg: number | null; drawingVersion: number; engineerName: string; engineerPec: string;
  decidedBy: string; decidedAt: string; note: string; preset: string; createdAt: string; updatedAt: string;
  brief?: string; approved?: Estimate | null;
}
interface DFile { id: string; version: number; name: string; mime: string; bytes: number; uploadedBy: string; at: string }
interface Who { settings: ConstructionSettings; isEngineer: boolean; canEdit: boolean }

const STATUS: Record<string, [string, string]> = {
  open: ['Waiting for the engineer', '#4338ca'], rejected: ['Sent back', BAD], approved: ['Approved', OK], cancelled: ['Cancelled', MUTED],
};
type Filter = 'open' | 'rejected' | 'approved' | 'all';

export default function DesignReviews() {
  usePageTitle('Design reviews');
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [who, setWho] = useState<Who | null>(null);
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [openId, setOpenId] = useState(params.get('open') ?? '');
  const [error, setError] = useState('');
  const sendEstimate = params.get('estimate') ?? '';
  const isClient = getSession()?.user?.role === 'client';

  const load = useCallback(async () => {
    const [w, l] = await Promise.all([
      call<Who>('design-jobs', 'settings_get'),
      call<{ jobs: Job[] }>('design-jobs', 'list'),
    ]);
    if (w.success) setWho({ settings: w.settings, isEngineer: w.isEngineer, canEdit: w.canEdit });
    if (l.success) setJobs(l.jobs); else { setJobs([]); setError(l.error || 'Could not load the design jobs.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const shown = (jobs ?? []).filter(j => filter === 'all' || j.status === filter);
  const count = (f: Filter) => (jobs ?? []).filter(j => f === 'all' || j.status === f).length;

  return (
    <div>
      <Header title="Design reviews" subtitle="The engineer checks and signs every design before it is quoted" />
      <div style={{ padding: 'clamp(14px, 3vw, 28px)', display: 'grid', gap: 14, maxWidth: 1100, boxSizing: 'border-box' }}>
        {who && !who.settings.engineer.email && (
          <div role="status" style={{ ...box, fontSize: 13, color: WARN, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            No engineer is named yet, so nothing can be approved.
            {!isClient && <button type="button" style={btn} onClick={() => navigate('/estimating?tab=settings')}>Name the engineer</button>}
          </div>
        )}
        {who?.isEngineer && <div role="status" style={{ ...box, fontSize: 13, color: OK }}>You are signed in as the engineer ({who.settings.engineer.name}, PEC No. {who.settings.engineer.pec}). Your approvals carry these details.</div>}
        {error && <div role="alert" style={{ ...box, color: BAD, fontSize: 13 }}>{error}</div>}

        {sendEstimate && who?.canEdit && (
          <SendForReview estimateId={sendEstimate} onDone={id => { setParams({}); setOpenId(id); setFilter('open'); void load(); }} onCancel={() => setParams({})} />
        )}

        <div role="tablist" aria-label="Design jobs" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {(['open', 'rejected', 'approved', 'all'] as Filter[]).map(f => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
              style={{ ...btn, borderRadius: 999, ...(filter === f ? { background: '#17191c', color: '#fff', borderColor: '#17191c' } : {}) }}>
              {{ open: 'Waiting', rejected: 'Sent back', approved: 'Approved', all: 'All' }[f]} ({count(f)})
            </button>
          ))}
        </div>

        {!jobs ? <div style={{ ...box, color: MUTED, fontSize: 13 }}><Loader size={14} className="spin" /> Loading…</div>
          : shown.length === 0 ? (
            <div style={{ ...box, fontSize: 13, color: MUTED }}>
              {filter === 'open' ? 'Nothing is waiting for the engineer. Send a saved estimate from Estimating → Saved estimates → Send to engineer.' : 'Nothing here.'}
            </div>
          ) : shown.map(j => (
            <div key={j.id} style={{ ...box, display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, color: INK, fontSize: 14, overflowWrap: 'anywhere' }}>{j.title} <span style={chip((STATUS[j.status] ?? STATUS.open)[1])}>{(STATUS[j.status] ?? STATUS.open)[0]}</span></div>
                  <div style={{ fontSize: 12, color: MUTED }}>
                    {presetById(j.preset)?.label ?? 'Structure'}{j.clientName ? ` · ${j.clientName}` : ''} · preliminary {tonnes(j.prelimSteelKg)}
                    {j.finalSteelKg ? ` · approved ${tonnes(j.finalSteelKg)}` : ''}{j.dueAt && j.status === 'open' ? ` · due ${day(j.dueAt)}` : ''}
                  </div>
                </div>
                <button type="button" style={btn} onClick={() => setOpenId(openId === j.id ? '' : j.id)}>{openId === j.id ? 'Close' : 'Open'}</button>
              </div>
              {openId === j.id && who && <JobDetail id={j.id} who={who} onChanged={() => void load()} />}
            </div>
          ))}
      </div>
    </div>
  );
}

/* ── Sending an estimate to the engineer ── */

function SendForReview({ estimateId, onDone, onCancel }: { estimateId: string; onDone: (id: string) => void; onCancel: () => void }) {
  const [est, setEst] = useState<{ title: string; client: string; steelKg: number | null; status: string } | null>(null);
  const [f, setF] = useState({ clientName: '', clientPhone: '', clientEmail: '', dueAt: '', brief: '' });
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void call<{ estimate: { title: string; client: string; steelKg: number | null; status: string } }>('estimates', 'get', { id: estimateId }).then(r => {
      if (r.success) { setEst(r.estimate); setF(x => ({ ...x, clientName: r.estimate.client })); } else setError({ field: 'dj.estimate', message: r.error || 'That estimate could not be opened.' });
    });
  }, [estimateId]);
  const send = async () => {
    setBusy(true); setError(null);
    const r = await call<{ id: string }>('design-jobs', 'create', { estimateId, ...f });
    setBusy(false);
    if (r.success) onDone(r.id); else setError({ field: r.field || '', message: r.error || 'Not sent.' });
  };
  const err = (field: string) => error?.field === field ? <span role="alert" style={{ color: BAD, fontSize: 12, fontWeight: 600 }}>{error.message}</span> : null;
  return (
    <section style={{ ...box, display: 'grid', gap: 12, borderColor: '#c7d2fe' }}>
      <h2 style={{ margin: 0, fontSize: 15 }}>Send for review{est ? `: ${est.title}` : ''}</h2>
      <div data-field="dj.estimate">{est && <span style={{ fontSize: 12.5, color: MUTED }}>Preliminary steel {tonnes(est.steelKg)}. The estimate is locked while the engineer has it.</span>}{err('dj.estimate')}</div>
      <div style={grid(220)}>
        <label style={label}>Client’s name<input data-field="dj.clientName" style={input} value={f.clientName} onChange={e => setF({ ...f, clientName: e.target.value })} /></label>
        <label style={label}>Client’s WhatsApp<input data-field="dj.clientPhone" style={input} value={f.clientPhone} placeholder="+92 300 1234567" onChange={e => setF({ ...f, clientPhone: e.target.value })} /></label>
        <label style={label}>Client’s email<input data-field="dj.clientEmail" style={input} type="email" value={f.clientEmail} onChange={e => setF({ ...f, clientEmail: e.target.value })} />{err('dj.clientEmail')}</label>
        <label style={label}>Review due by<input data-field="dj.due" style={input} type="date" value={f.dueAt} onChange={e => setF({ ...f, dueAt: e.target.value })} />{err('dj.due')}</label>
      </div>
      <label style={label}>Notes for the engineer
        <textarea data-field="dj.brief" style={{ ...input, minHeight: 70 }} value={f.brief} placeholder="Site conditions, the client's wishes, what was seen on the survey" onChange={e => setF({ ...f, brief: e.target.value })} />
      </label>
      {error && !['dj.estimate', 'dj.clientEmail', 'dj.due'].includes(error.field) && <div role="alert" style={{ color: BAD, fontSize: 13 }}>{error.message}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={primary} disabled={busy || !est} onClick={() => void send()}>{busy ? <Loader size={14} className="spin" /> : <Send size={14} />} Send to the engineer</button>
        <button type="button" style={btn} onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}

/* ── One job ── */

function JobDetail({ id, who, onChanged }: { id: string; who: Who; onChanged: () => void }) {
  const navigate = useNavigate();
  const [data, setData] = useState<{ job: Job; files: DFile[]; quotes: { id: string; number: string; version: number; status: string; total: number }[]; estimate: { result: Estimate } | null } | null>(null);
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [finalKg, setFinalKg] = useState('');
  const [note, setNote] = useState('');
  const [newVersion, setNewVersion] = useState(false);
  const [auto, setAuto] = useState<Record<string, unknown> | null>(null);

  const load = useCallback(async () => {
    const r = await call<NonNullable<typeof data>>('design-jobs', 'get', { id });
    if (r.success) { setData(r); setFinalKg(k => k || String(r.job.prelimSteelKg ?? '')); } else setError({ field: '', message: r.error || 'Could not open the job.' });
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  if (!data) return error ? <div role="alert" style={{ color: BAD, fontSize: 13 }}>{error.message}</div> : <div style={{ color: MUTED, fontSize: 13 }}><Loader size={14} className="spin" /> Opening…</div>;

  const { job, files } = data;
  const canFiles = job.status === 'open' && (who.canEdit || who.isEngineer);
  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(action); setError(null);
    const r = await call<{ auto?: Record<string, unknown> | null }>('design-jobs', action, { id, ...extra });
    setBusy('');
    if (!r.success) { setError({ field: r.field || '', message: r.error || 'That did not work.' }); return; }
    if (r.auto) setAuto(r.auto);
    setNote(''); void load(); onChanged();
  };
  const upload = async (file: File) => {
    setBusy('upload'); setError(null);
    const r = await uploadDrawing(id, file, newVersion);
    setBusy('');
    if (!r.success) { setError({ field: 'dj.file', message: r.error || 'Not uploaded.' }); return; }
    setNewVersion(false); void load(); onChanged();
  };
  const err = (field: string) => error?.field === field ? <span role="alert" style={{ color: BAD, fontSize: 12, fontWeight: 600 }}>{error.message}</span> : null;
  const versions = [...new Set(files.map(f => f.version))].sort((a, b) => b - a);
  const prelim = data.estimate?.result;

  return (
    <div style={{ display: 'grid', gap: 12, borderTop: `1px solid ${LINE}`, paddingTop: 12 }}>
      {error && !error.field && <div role="alert" style={{ color: BAD, fontSize: 13 }}>{error.message}</div>}
      <div style={grid(240)}>
        <div style={{ fontSize: 12.5, color: '#334155', display: 'grid', gap: 3 }}>
          <strong>Client</strong>
          <span>{job.clientName || '—'}</span>
          {job.clientPhone && <span>{job.clientPhone}</span>}
          {job.clientEmail && <span style={{ overflowWrap: 'anywhere' }}>{job.clientEmail}</span>}
        </div>
        {prelim && (
          <div style={{ fontSize: 12.5, color: '#334155', display: 'grid', gap: 3 }}>
            <strong>Preliminary measurements</strong>
            {prelim.quantities.slice(0, 6).map(q => <span key={q.key}>{q.label}: {q.value.toLocaleString('en-US')} {q.unit}</span>)}
          </div>
        )}
      </div>
      {job.brief && <p style={{ margin: 0, fontSize: 12.5, color: '#334155', whiteSpace: 'pre-wrap' }}><strong>Notes for the engineer:</strong> {job.brief}</p>}
      {job.status === 'rejected' && <div role="status" style={{ fontSize: 13, color: BAD }}><strong>Sent back {day(job.decidedAt)}:</strong> {job.note}</div>}

      {/* Drawings */}
      <div style={{ display: 'grid', gap: 8 }}>
        <strong style={{ fontSize: 13 }}>Drawings{job.drawingVersion ? ` (current version ${job.drawingVersion})` : ''}</strong>
        {files.length === 0 && <span style={{ fontSize: 12.5, color: MUTED }}>No drawings yet. The engineer uploads the concept drawing (PDF, DWG or a model export) before approving.</span>}
        {versions.map(v => (
          <div key={v} style={{ display: 'grid', gap: 4 }}>
            <span style={{ fontSize: 12, color: MUTED, fontWeight: 700 }}>Version {v}</span>
            {files.filter(f => f.version === v).map(f => (
              <div key={f.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5 }}>
                <span style={{ overflowWrap: 'anywhere', minWidth: 0 }}>{f.name}</span>
                <span style={{ color: MUTED }}>{(f.bytes / 1048576).toFixed(1)} MB · {day(f.at)}</span>
                <button type="button" style={btn} aria-label={`Download ${f.name}`} onClick={async () => { const e = await download(`/api/design-jobs.php?action=file&accountId=${accountQuery()}&id=${encodeURIComponent(f.id)}`, f.name); if (e) setError({ field: '', message: e }); }}><Download size={13} /></button>
                {canFiles && <button type="button" style={btn} aria-label={`Remove ${f.name}`} onClick={() => void act('file_delete', { fileId: f.id })}><Trash2 size={13} /></button>}
              </div>
            ))}
          </div>
        ))}
        {canFiles && (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }} data-field="dj.file">
            <label style={{ ...btn, position: 'relative' }}>
              {busy === 'upload' ? <Loader size={14} className="spin" /> : <FileUp size={14} />} Upload a drawing
              <input type="file" accept=".pdf,.dwg,.dxf,.ifc,.std,.zip,.png,.jpg,.jpeg" style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}
                onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void upload(file); }} />
            </label>
            {job.drawingVersion > 0 && (
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5 }}>
                <input type="checkbox" checked={newVersion} onChange={e => setNewVersion(e.target.checked)} /> As a new version ({job.drawingVersion + 1})
              </label>
            )}
            {err('dj.file')}
          </div>
        )}
      </div>

      {/* The engineer's decision */}
      {job.status === 'open' && who.isEngineer && (
        <div style={{ display: 'grid', gap: 10, background: '#f8fafc', borderRadius: 12, padding: 12 }}>
          <strong style={{ fontSize: 13 }}>Your decision</strong>
          <div style={grid(220)}>
            <label style={label}>Final steel weight from your design (kg)
              <input data-field="dj.finalSteel" style={input} type="number" min={1} value={finalKg} onChange={e => setFinalKg(e.target.value)} />
              <span style={{ fontWeight: 400, color: MUTED, fontSize: 11.5 }}>Preliminary: {job.prelimSteelKg?.toLocaleString('en-US') ?? '—'} kg. The quote is priced on your figure.</span>
              {err('dj.finalSteel')}
            </label>
            <label style={label}>Note (required to send back)
              <textarea data-field="dj.note" style={{ ...input, minHeight: 60 }} value={note} onChange={e => setNote(e.target.value)} />
              {err('dj.note')}
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" style={{ ...primary, background: OK }} disabled={!!busy} onClick={() => void act('approve', { finalSteelKg: Number(finalKg), note })}>
              {busy === 'approve' ? <Loader size={14} className="spin" /> : <CheckCircle2 size={14} />} {job.drawingVersion ? `Approve drawing version ${job.drawingVersion}` : 'Approve'}
            </button>
            <button type="button" style={{ ...btn, color: BAD }} disabled={!!busy} onClick={() => void act('reject', { note })}>
              {busy === 'reject' ? <Loader size={14} className="spin" /> : <XCircle size={14} />} Send back
            </button>
          </div>
        </div>
      )}
      {job.status === 'open' && !who.isEngineer && <span style={{ fontSize: 12.5, color: MUTED }}>Waiting for {who.settings.engineer.name || 'the engineer'} to approve or send it back.</span>}

      {job.status === 'approved' && (
        <div style={{ display: 'grid', gap: 8, background: '#ecfdf5', borderRadius: 12, padding: 12 }}>
          <strong style={{ fontSize: 13, color: OK }}>Approved by Eng. {job.engineerName}, PEC No. {job.engineerPec}</strong>
          <span style={{ fontSize: 12.5, color: '#334155' }}>Drawing version {job.drawingVersion} · {new Date(job.decidedAt).toLocaleString()} · final steel {tonnes(job.finalSteelKg)} · signed in as {job.decidedBy}</span>
          {job.note && <span style={{ fontSize: 12.5, color: '#334155' }}>Note: {job.note}</span>}
          {job.approved && (
            <span style={{ fontSize: 12.5, color: '#334155' }}>
              Cost at the estimate’s rates: {pkr(job.approved.subtotal)}
              {job.approved.missing.length > 0 && <span style={{ color: WARN }}> — needs your rate: {job.approved.missing.join(', ')}</span>}
            </span>
          )}
          {auto && (
            <span role="status" style={{ fontSize: 12.5, color: auto.error ? WARN : OK }}>
              Automatic quote: {auto.error ? String(auto.error) : auto.status === 'held' ? 'made and held for the reviewer.' : auto.status === 'sent' ? 'made and sent.' : 'made, but not delivered — share the link from Quotations.'}
            </span>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {who.canEdit && <button type="button" style={primary} onClick={() => navigate(`/quotations?job=${encodeURIComponent(job.id)}`)}>Make a quote</button>}
            {data.quotes.map(q => (
              <button key={q.id} type="button" style={btn} onClick={() => navigate(`/quotations?open=${encodeURIComponent(q.id)}`)}>{q.number} v{q.version} · {q.status} · {pkr(q.total)}</button>
            ))}
          </div>
        </div>
      )}

      {who.canEdit && (job.status === 'rejected' || job.status === 'open') && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {job.status === 'rejected' && (
            <>
              <button type="button" style={btn} onClick={() => navigate('/estimating')}>Edit the estimate</button>
              <button type="button" style={btn} disabled={!!busy} onClick={() => void act('reopen')}><RotateCcw size={14} /> Send for review again</button>
            </>
          )}
          <button type="button" style={{ ...btn, color: MUTED }} disabled={!!busy} onClick={() => { if (window.confirm('Cancel this review? The estimate becomes editable again.')) void act('cancel'); }}>Cancel review</button>
        </div>
      )}
    </div>
  );
}
