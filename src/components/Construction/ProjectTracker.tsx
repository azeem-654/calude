/**
 * The project tracker (/project-tracker, menu Sales): every site project,
 * its stages and photos, and — for the business only — its milestone
 * invoices and payments (worker/src/routes/siteProjects.ts).
 *
 * The same screen is the supervisor's phone view: a login named as
 * supervisor sees projects and stages, taps a stage, takes photos (shrunk
 * and stamped with where the phone was) and marks it done. They see no
 * money — a held stage says it waits for a payment, never how much.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Camera, Check, Copy, Download, ExternalLink, Loader, MapPin, Play, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import { BAD, INK, LINE, MUTED, OK, WARN, accountQuery, authedObjectUrl, box, btn, call, chip, day, download, grid, input, label, primary, rs, uploadSitePhoto, whereAmI } from './ui';

interface ProjectSummary {
  id: string; number: string; title: string; clientName: string; clientPhone: string; clientEmail: string; city: string; siteAddress: string;
  status: string; supervisorEmail: string; contractTotal: number; portalPath: string; quoteNumber: string; handedOverAt: string;
  stagesTotal?: number; stagesDone?: number; currentStage?: string; outstanding?: number; updatedAt: string;
}
interface Stage { id: string; position: number; label: string; status: string; startedAt: string; doneAt: string; doneBy: string; note: string; waitingFor: string }
interface Photo { id: string; stageId: string; at: string; lat: number | null; lng: number | null; accuracyM: number | null; note: string; uploadedBy: string; notify: string; notifyDetail: string }
interface Invoice { id: string; seq: number; number: string; label: string; pct: number; amount: number; triggerOn: string; gateStageId: string; status: string; issuedAt: string; dueOn: string; paidAmount: number; reminders: number; sentVia: string; note: string }
interface Payment { id: string; projectId: string; invoiceId: string; amount: number; receivedOn: string; method: string; reference: string; source: string; status: string; why: string; raw: string; hasFile: boolean; payerName: string; confirmedBy: string; createdAt: string }
interface Detail { me: string; canEdit: boolean; isSupervisor: boolean; stopWhenUnpaid: boolean; canInvoice: boolean; project: ProjectSummary; stages: Stage[]; photos: Photo[]; events: { kind: string; detail: string; byWho: string; at: string }[]; invoices?: Invoice[]; payments?: Payment[] }
type Err = { field: string; message: string } | null;

const STATUS: Record<string, [string, string]> = {
  active: ['Active', OK], on_hold: ['On hold', WARN], handed_over: ['Handed over', '#1d4ed8'], cancelled: ['Cancelled', MUTED],
  pending: ['Not started', MUTED], in_progress: ['In progress', WARN], done: ['Done', OK],
  scheduled: ['Not issued', MUTED], issued: ['Issued', WARN], part_paid: ['Part paid', WARN], paid: ['Paid', OK], void: ['Cancelled', MUTED],
  suggested: ['To check', WARN], unmatched: ['Not placed', MUTED], matched: ['Counted', OK], rejected: ['Set aside', MUTED],
};
const Chip = ({ s }: { s: string }) => { const [t, c] = STATUS[s] ?? [s, MUTED]; return <span style={chip(c)}>{t}</span>; };
const when = (iso: string) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const ErrLine = ({ e, field }: { e: Err; field: string }) => e && e.field === field ? <span role="alert" style={{ color: BAD, fontSize: 12.5, fontWeight: 600 }}>{e.message}</span> : null;

function Thumb({ id, onOpen }: { id: string; onOpen: (url: string) => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => { let u = ''; void authedObjectUrl(`/api/site-projects.php?action=file&accountId=${accountQuery()}&id=${id}`).then(x => { u = x; setUrl(x); }); return () => { if (u) URL.revokeObjectURL(u); }; }, [id]);
  return (
    <button type="button" onClick={() => url && onOpen(url)} style={{ padding: 0, border: `1px solid ${LINE}`, borderRadius: 10, overflow: 'hidden', background: '#f1f5f9', aspectRatio: '4 / 3', cursor: 'zoom-in', width: '100%' }} aria-label="Open photo">
      {url ? <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /> : <Loader size={14} className="spin" />}
    </button>
  );
}

export default function ProjectTracker() {
  const [params, setParams] = useSearchParams();
  const openId = params.get('open') ?? '';
  const tab = params.get('payments') === '1' ? 'payments' : 'projects';
  const [list, setList] = useState<{ canEdit: boolean; isSupervisor: boolean; projects: ProjectSummary[]; waiting: { id: string; number: string; clientName: string; total: number; acceptedAt: string }[] } | null>(null);
  const [error, setError] = useState('');
  const load = () => call<NonNullable<typeof list>>('site-projects', 'list').then(r => { if (r.success) setList(r); else setError(r.error || 'Could not load projects.'); });
  useEffect(() => { void load(); }, []);

  const go = (patch: Record<string, string>) => { const n = new URLSearchParams(params); for (const [k, v] of Object.entries(patch)) { if (v) n.set(k, v); else n.delete(k); } setParams(n); };

  return (
    <div style={{ padding: 'clamp(12px, 3vw, 24px)', display: 'grid', gap: 14, maxWidth: 1100, margin: '0 auto', color: INK, minWidth: 0 }}>
      {openId ? <ProjectDetail id={openId} onBack={() => { go({ open: '' }); void load(); }} /> : (
        <>
          <header style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 'clamp(20px, 4vw, 24px)' }}>Project tracker</h1>
              <p style={{ margin: '4px 0 0', color: MUTED, fontSize: 13 }}>Each accepted quote becomes a project: stages, site photos{list?.canEdit ? ', milestone invoices and payments' : ''}.</p>
            </div>
            {list?.canEdit && (
              <div role="tablist" style={{ display: 'flex', gap: 6 }}>
                <button type="button" role="tab" aria-selected={tab === 'projects'} style={tab === 'projects' ? primary : btn} onClick={() => go({ payments: '' })}>Projects</button>
                <button type="button" role="tab" aria-selected={tab === 'payments'} style={tab === 'payments' ? primary : btn} onClick={() => go({ payments: '1' })}>Payments to match</button>
              </div>
            )}
          </header>
          {error && <div role="alert" style={{ ...box, color: BAD, fontSize: 13 }}>{error}</div>}
          {!list && !error && <div style={{ ...box, color: MUTED, fontSize: 13 }}><Loader size={14} className="spin" /> Loading…</div>}
          {list && tab === 'payments' && list.canEdit && <PaymentsQueue />}
          {list && tab === 'projects' && (
            <>
              {list.canEdit && list.waiting.length > 0 && <Waiting rows={list.waiting} onStarted={id => go({ open: id })} />}
              {!list.projects.length && <div style={{ ...box, fontSize: 13, color: MUTED }}>No projects yet. A project starts by itself when a client accepts a quotation.{!list.canEdit && !list.isSupervisor ? ' Projects are moved by the business and its site supervisor.' : ''}</div>}
              <div style={grid(300)}>
                {list.projects.map(p => (
                  <button key={p.id} type="button" onClick={() => go({ open: p.id })} style={{ ...box, textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 8, font: 'inherit', color: INK }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                      <strong style={{ fontSize: 14.5, overflowWrap: 'anywhere' }}>{p.title}</strong><Chip s={p.status} />
                    </div>
                    <div style={{ fontSize: 12.5, color: MUTED }}>{p.number} · {p.clientName}{p.city ? ` · ${p.city}` : ''}</div>
                    <div style={{ height: 6, background: '#eef2f7', borderRadius: 99, overflow: 'hidden' }} aria-label={`${p.stagesDone} of ${p.stagesTotal} stages done`}>
                      <div style={{ width: `${p.stagesTotal ? Math.round(100 * (p.stagesDone ?? 0) / p.stagesTotal) : 0}%`, height: '100%', background: OK }} />
                    </div>
                    <div style={{ fontSize: 12.5, display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <span>{p.currentStage ? `Now: ${p.currentStage}` : 'Every stage done'} · {p.stagesDone}/{p.stagesTotal}</span>
                      {p.outstanding !== undefined && p.outstanding > 0 && <span style={{ color: WARN, fontWeight: 700 }}>{rs(p.outstanding)} due</span>}
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Waiting({ rows, onStarted }: { rows: { id: string; number: string; clientName: string; total: number }[]; onStarted: (id: string) => void }) {
  const [busy, setBusy] = useState(''); const [e, setE] = useState<Err>(null);
  return (
    <section style={{ ...box, display: 'grid', gap: 8 }}>
      <h2 style={{ margin: 0, fontSize: 14.5 }}>Accepted quotes with no project</h2>
      {rows.map(q => (
        <div key={q.id} style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', fontSize: 13 }}>
          <span>{q.number} · {q.clientName} · {rs(q.total)}</span>
          <button type="button" style={btn} data-field="sp.quote" disabled={!!busy} onClick={async () => {
            setBusy(q.id); setE(null);
            const r = await call<{ id: string }>('site-projects', 'create', { quoteId: q.id });
            setBusy('');
            if (r.success) onStarted(r.id); else setE({ field: 'sp.quote', message: r.error || 'Not started.' });
          }}>{busy === q.id ? <Loader size={13} className="spin" /> : <Play size={13} />} Start project</button>
        </div>
      ))}
      <ErrLine e={e} field="sp.quote" />
    </section>
  );
}

function ProjectDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [e, setE] = useState<Err>(null);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [big, setBig] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () => call<Detail>('site-projects', 'get', { id }).then(r => {
    if (!r.success) { setLoadErr(r.error || 'Could not load the project.'); return; }
    setD(r);
    setOpen(o => o || r.stages.find(s => s.status !== 'done')?.id || '');
  });
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loadErr) return <div style={{ display: 'grid', gap: 10 }}><button type="button" style={{ ...btn, justifySelf: 'start' }} onClick={onBack}><ArrowLeft size={14} /> Projects</button><div role="alert" style={{ ...box, color: BAD }}>{loadErr}</div></div>;
  if (!d) return <div style={{ ...box, color: MUTED, fontSize: 13 }}><Loader size={14} className="spin" /> Loading…</div>;
  const p = d.project;
  const mover = d.canEdit || d.isSupervisor;

  const act = async (action: string, extra: Record<string, unknown>, field: string, ok?: (r: Record<string, unknown>) => string) => {
    setBusy(action); setE(null); setMsg('');
    const r = await call<Record<string, unknown>>('site-projects', action, { id, ...extra });
    setBusy('');
    if (!r.success) { setE({ field, message: r.error || 'That did not go through.' }); return false; }
    if (ok) setMsg(ok(r));
    await load();
    return true;
  };
  const addPhotos = async (stageId: string, files: FileList | null) => {
    if (!files?.length) return;
    setBusy('photo'); setE(null); setMsg('');
    const at = await whereAmI();
    let done = 0, last = '';
    for (const f of [...files].slice(0, 10)) {
      const r = await uploadSitePhoto(id, stageId, f, note, at);
      if (r.success) done++; else last = r.error || 'A photo was not saved.';
    }
    setBusy('');
    if (last) setE({ field: 'sp.photo', message: `${done} saved. ${last}` });
    else setMsg(`${done} photo${done === 1 ? '' : 's'} saved${at ? ', with your location' : ' (the phone did not share its location)'}. The client sees them on their project page now, and on WhatsApp within five minutes.`);
    if (fileRef.current) fileRef.current.value = '';
    await load();
  };
  const told = (r: Record<string, unknown>) => {
    const t = r.told as { email: string; whatsapp: string } | undefined;
    const inv = (r.invoices as string[] | undefined) ?? [];
    return [r.handedOver ? 'Every stage is done: the project is handed over.' : 'Marked done.', t && `Client — email: ${t.email}; WhatsApp: ${t.whatsapp}.`, ...inv].filter(Boolean).join(' ');
  };

  return (
    <div style={{ display: 'grid', gap: 14, minWidth: 0 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" style={btn} onClick={onBack}><ArrowLeft size={14} /> Projects</button>
        <Chip s={p.status} />
      </div>
      <header style={{ display: 'grid', gap: 4 }}>
        <h1 style={{ margin: 0, fontSize: 'clamp(19px, 4vw, 23px)', overflowWrap: 'anywhere' }}>{p.title}</h1>
        <div style={{ color: MUTED, fontSize: 13 }}>{p.number} · quote {p.quoteNumber} · {p.clientName}{p.siteAddress ? ` · ${p.siteAddress}` : p.city ? ` · ${p.city}` : ''}</div>
        {d.canEdit && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
            <a style={{ ...btn, textDecoration: 'none' }} href={p.portalPath} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Client’s project page</a>
            <button type="button" style={btn} onClick={() => { void navigator.clipboard?.writeText(`${location.origin}${p.portalPath}`); setMsg('Link copied. Anyone with it sees this project’s page, so share it only with the client.'); }}><Copy size={13} /> Copy link</button>
          </div>
        )}
      </header>
      {msg && <div role="status" style={{ ...box, color: OK, fontSize: 13, fontWeight: 600 }}>{msg}</div>}

      <section style={{ ...box, display: 'grid', gap: 8, padding: 'clamp(10px, 2.5vw, 16px)' }}>
        <h2 style={{ margin: '0 0 2px', fontSize: 15 }}>Stages</h2>
        {d.stages.map(s => {
          const pics = d.photos.filter(x => x.stageId === s.id);
          const isOpen = open === s.id;
          return (
            <div key={s.id} style={{ border: `1px solid ${isOpen ? '#cbd5e1' : LINE}`, borderRadius: 12, overflow: 'hidden' }}>
              <button type="button" onClick={() => setOpen(isOpen ? '' : s.id)} aria-expanded={isOpen}
                style={{ width: '100%', display: 'flex', gap: 10, alignItems: 'center', padding: '12px 12px', background: s.status === 'done' ? '#f6fbf8' : '#fff', border: 'none', cursor: 'pointer', font: 'inherit', color: INK, textAlign: 'left', minHeight: 48 }}>
                <span style={{ width: 24, height: 24, borderRadius: 99, flex: 'none', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 800, background: s.status === 'done' ? OK : s.status === 'in_progress' ? WARN : '#e2e8f0', color: s.status === 'pending' ? MUTED : '#fff' }}>
                  {s.status === 'done' ? <Check size={14} /> : s.position + 1}
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <strong style={{ fontSize: 14 }}>{s.label}</strong>
                  <span style={{ display: 'block', fontSize: 12, color: s.waitingFor ? WARN : MUTED }}>
                    {s.waitingFor ? `On hold: waiting for ${s.waitingFor}` : s.status === 'done' ? `Done ${when(s.doneAt)}` : s.status === 'in_progress' ? `Started ${when(s.startedAt)}` : 'Not started'}{pics.length ? ` · ${pics.length} photo${pics.length === 1 ? '' : 's'}` : ''}
                  </span>
                </span>
              </button>
              {isOpen && (
                <div style={{ padding: '4px 12px 14px', display: 'grid', gap: 10 }}>
                  {s.note && <p style={{ margin: 0, fontSize: 13 }}>{s.note}</p>}
                  {pics.length > 0 && (
                    <div style={grid(120)}>
                      {pics.map(ph => (
                        <figure key={ph.id} style={{ margin: 0, display: 'grid', gap: 3, minWidth: 0 }}>
                          <Thumb id={ph.id} onOpen={setBig} />
                          <figcaption style={{ fontSize: 11, color: MUTED, overflowWrap: 'anywhere' }}>
                            {when(ph.at)}{ph.lat !== null && ph.lng !== null ? <> · <a href={`https://www.google.com/maps?q=${ph.lat},${ph.lng}`} target="_blank" rel="noreferrer" style={{ color: MUTED }}><MapPin size={10} /> ±{Math.round(ph.accuracyM ?? 0)} m</a></> : ' · no location'}
                            {ph.note ? ` · ${ph.note}` : ''}
                            {d.canEdit && <span style={{ display: 'block' }} title={ph.notifyDetail}>{ph.notify === 'queued' ? 'Going to the client' : ph.notify === 'sent' ? 'Sent to the client' : 'Not sent to the client — on their page only'}</span>}
                          </figcaption>
                          {(d.canEdit || (d.isSupervisor && ph.uploadedBy === d.me)) && p.status !== 'cancelled' && (
                            <button type="button" style={{ ...btn, padding: '4px 8px', fontSize: 11.5, justifySelf: 'start' }} onClick={() => { if (confirm('Remove this photo? The client will no longer see it.')) void act('photo_delete', { photoId: ph.id }, 'sp.photo'); }}><Trash2 size={12} /> Remove</button>
                          )}
                        </figure>
                      ))}
                    </div>
                  )}
                  {mover && s.status !== 'done' && p.status === 'active' && (
                    <>
                      <label style={label}>Note for this stage (optional)
                        <textarea data-field="sp.note" style={{ ...input, minHeight: 60, fontSize: 14 }} value={note} onChange={ev => setNote(ev.target.value)} placeholder="What was done, what is next" />
                      </label>
                      <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={ev => void addPhotos(s.id, ev.target.files)} />
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button type="button" data-field="sp.photo" style={{ ...btn, padding: '11px 14px', fontSize: 14 }} disabled={!!busy} onClick={() => fileRef.current?.click()}>
                          {busy === 'photo' ? <Loader size={15} className="spin" /> : <Camera size={15} />} Add photos
                        </button>
                        {s.status === 'pending' && <button type="button" style={{ ...btn, padding: '11px 14px', fontSize: 14 }} disabled={!!busy || !!s.waitingFor} onClick={() => void act('stage_start', { stageId: s.id, note }, 'sp.stage', () => 'Started.')}><Play size={15} /> Start</button>}
                        <button type="button" data-field="sp.stage" style={{ ...primary, padding: '11px 16px', fontSize: 14 }} disabled={!!busy || !!s.waitingFor}
                          onClick={async () => { if (await act('stage_done', { stageId: s.id, note }, 'sp.stage', told)) setNote(''); }}>
                          {busy === 'stage_done' ? <Loader size={15} className="spin" /> : <Check size={15} />} Mark done
                        </button>
                      </div>
                      <ErrLine e={e} field="sp.photo" /><ErrLine e={e} field="sp.stage" />
                    </>
                  )}
                  {d.canEdit && s.status === 'done' && (
                    <button type="button" style={{ ...btn, justifySelf: 'start' }} onClick={() => { const why = prompt('Why reopen this stage?') ?? ''; if (why) void act('stage_reopen', { stageId: s.id, note: why }, 'sp.stage', () => 'Reopened.'); }}><RotateCcw size={13} /> Reopen</button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </section>

      {d.canEdit && d.invoices && <Billing d={d} act={act} busy={busy} e={e} />}
      {d.canEdit && <ProjectSettings d={d} act={act} e={e} />}

      <section style={{ ...box, display: 'grid', gap: 6 }}>
        <h2 style={{ margin: '0 0 4px', fontSize: 15 }}>Activity</h2>
        {d.events.slice(0, 60).map((x, i) => (
          <div key={i} style={{ fontSize: 12.5, display: 'grid', gridTemplateColumns: 'minmax(0, 92px) minmax(0, 1fr)', gap: 8, borderTop: i ? `1px solid ${LINE}` : 'none', paddingTop: i ? 6 : 0 }}>
            <span style={{ color: MUTED }}>{when(x.at)}</span><span style={{ overflowWrap: 'anywhere' }}>{x.detail}{x.byWho ? <span style={{ color: MUTED }}> — {x.byWho}</span> : null}</span>
          </div>
        ))}
      </section>

      {big && (
        <div role="dialog" aria-label="Photo" onClick={() => setBig('')} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.85)', display: 'grid', placeItems: 'center', zIndex: 1000, padding: 16 }}>
          <button type="button" aria-label="Close" style={{ ...btn, position: 'absolute', top: 12, right: 12 }}><X size={16} /></button>
          <img src={big} alt="" style={{ maxWidth: '100%', maxHeight: '90vh', borderRadius: 8 }} />
        </div>
      )}
    </div>
  );
}

type Act = (action: string, extra: Record<string, unknown>, field: string, ok?: (r: Record<string, unknown>) => string) => Promise<boolean>;

function Billing({ d, act, busy, e }: { d: Detail; act: Act; busy: string; e: Err }) {
  const inv = d.invoices ?? [];
  const live = inv.filter(i => i.status !== 'void');
  const open = live.filter(i => i.status === 'issued' || i.status === 'part_paid');
  const [pay, setPay] = useState({ invoiceId: '', amount: '', receivedOn: new Date().toISOString().slice(0, 10), method: 'Bank transfer', reference: '' });
  const [docErr, setDocErr] = useState('');
  const stageLabel = (sid: string) => d.stages.find(s => s.id === sid)?.label ?? '';
  const triggerText = (i: Invoice) => i.triggerOn === 'start' ? 'at the start' : i.triggerOn ? `when ${stageLabel(i.triggerOn)} is done` : '';
  const due = live.reduce((t, i) => t + (['issued', 'part_paid'].includes(i.status) ? i.amount - i.paidAmount : 0), 0);
  const paid = live.reduce((t, i) => t + i.paidAmount, 0);

  return (
    <section style={{ ...box, display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'baseline' }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Milestone invoices</h2>
        <span style={{ fontSize: 12.5, color: MUTED }}>Contract {rs(d.project.contractTotal)} · received {rs(paid)} · due now <strong style={{ color: due ? WARN : INK }}>{rs(due)}</strong></span>
      </div>
      {!d.canInvoice && <div role="note" style={{ fontSize: 12.5, color: WARN }}>Invoices are not sent until your letterhead and a way to pay (a bank account or a Raast ID) are in Estimating → Settings → Payments.</div>}
      {live.map(i => (
        <div key={i.id} style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: 12, display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <strong style={{ fontSize: 13.5 }}>{i.label} <span style={{ color: MUTED, fontWeight: 500 }}>({i.pct}%)</span></strong>
            <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><strong>{rs(i.amount)}</strong><Chip s={i.status} /></span>
          </div>
          {i.status === 'scheduled' ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12.5 }}>
              <label style={{ ...label, display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>Raised
                <select data-field="sp.billing" style={{ ...input, width: 'auto', maxWidth: '100%' }} value={i.triggerOn} onChange={ev => void act('billing_save', { triggers: { [i.id]: ev.target.value } }, 'sp.billing')}>
                  <option value="">— choose when —</option>
                  <option value="start">at the start</option>
                  {d.stages.map(s => <option key={s.id} value={s.id}>when {s.label} is done</option>)}
                </select>
              </label>
              <button type="button" data-field="sp.issue" style={btn} disabled={!!busy} onClick={() => void act('issue', { invoiceId: i.id }, 'sp.issue', r => { const t = r.told as { email: string; whatsapp: string }; return `${String(r.number)} issued. Email: ${t.email}. WhatsApp: ${t.whatsapp}.`; })}>Issue now</button>
              {!i.triggerOn && <span style={{ color: WARN }}>Choose when this is raised, or issue it by hand.</span>}
              {i.note && <span style={{ color: BAD }}>{i.note}</span>}
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12.5, color: MUTED }}>
              <span>{i.number} · issued {day(i.issuedAt)} · due {day(i.dueOn)}{triggerText(i) ? ` · raised ${triggerText(i)}` : ''}{i.paidAmount ? ` · received ${rs(i.paidAmount)}` : ''}{i.reminders ? ` · ${i.reminders} reminder${i.reminders === 1 ? '' : 's'}` : ''}{i.gateStageId && d.stopWhenUnpaid && i.status !== 'paid' ? ` · holds ${stageLabel(i.gateStageId)}` : ''}</span>
              <button type="button" style={{ ...btn, padding: '5px 9px' }} onClick={async () => setDocErr(await download(`/api/site-projects.php?action=invoice_pdf&accountId=${accountQuery()}&id=${i.id}`, `${i.number}.pdf`))}><Download size={12} /> PDF</button>
              {i.status === 'issued' && !i.paidAmount && <button type="button" style={{ ...btn, padding: '5px 9px' }} onClick={() => { const why = prompt(`Cancel ${i.number}? The milestone stays owed and can be issued again. Why?`) ?? ''; if (why) void act('void', { invoiceId: i.id, reason: why }, 'sp.issue', () => `${i.number} cancelled.`); }}>Cancel</button>}
            </div>
          )}
        </div>
      ))}
      <ErrLine e={e} field="sp.issue" /><ErrLine e={e} field="sp.billing" />
      {docErr && <span role="alert" style={{ color: BAD, fontSize: 12.5 }}>{docErr}</span>}

      {open.length > 0 && (
        <div style={{ display: 'grid', gap: 8, borderTop: `1px solid ${LINE}`, paddingTop: 12 }}>
          <h3 style={{ margin: 0, fontSize: 13.5 }}>Record a payment you received</h3>
          <div style={grid(170)}>
            <label style={label}>Invoice
              <select data-field="sp.payInvoice" style={input} value={pay.invoiceId} onChange={ev => setPay({ ...pay, invoiceId: ev.target.value })}>
                <option value="">Choose…</option>
                {open.map(i => <option key={i.id} value={i.id}>{i.number} · {rs(i.amount - i.paidAmount)} due</option>)}
              </select>
              <ErrLine e={e} field="sp.payInvoice" />
            </label>
            <label style={label}>Amount (Rs)<input data-field="sp.payAmount" style={input} type="number" inputMode="numeric" value={pay.amount} onChange={ev => setPay({ ...pay, amount: ev.target.value })} /><ErrLine e={e} field="sp.payAmount" /></label>
            <label style={label}>Received on<input data-field="sp.payDate" style={input} type="date" value={pay.receivedOn} onChange={ev => setPay({ ...pay, receivedOn: ev.target.value })} /><ErrLine e={e} field="sp.payDate" /></label>
            <label style={label}>How
              <select style={input} value={pay.method} onChange={ev => setPay({ ...pay, method: ev.target.value })}>{['Bank transfer', 'Raast', 'Cheque', 'Cash', 'Wallet'].map(m => <option key={m}>{m}</option>)}</select>
            </label>
            <label style={label}>Reference<input style={input} value={pay.reference} onChange={ev => setPay({ ...pay, reference: ev.target.value })} placeholder="Transaction ID" /></label>
          </div>
          <button type="button" style={{ ...primary, justifySelf: 'start' }} disabled={!!busy} onClick={async () => {
            if (await act('pay_record', { ...pay, amount: Number(pay.amount) }, 'sp.payInvoice', r => `Counted to ${String(r.number)}${r.paid ? ': paid in full. The next stage can go ahead.' : '.'} The client is sent a receipt.`)) setPay({ ...pay, amount: '', reference: '' });
          }}>Record payment</button>
        </div>
      )}

      {(d.payments ?? []).length > 0 && (
        <div style={{ display: 'grid', gap: 6, borderTop: `1px solid ${LINE}`, paddingTop: 12 }}>
          <h3 style={{ margin: 0, fontSize: 13.5 }}>Payments on this project</h3>
          {(d.payments ?? []).map(x => (
            <div key={x.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5 }}>
              <Chip s={x.status} /><strong>{rs(x.amount)}</strong>
              <span style={{ color: MUTED }}>{x.receivedOn ? day(x.receivedOn) : day(x.createdAt)} · {x.method || x.source}{x.reference ? ` · ${x.reference}` : ''} · {inv.find(i => i.id === x.invoiceId)?.number ?? ''}</span>
              {x.status === 'matched' && <button type="button" style={{ ...btn, padding: '4px 8px' }} onClick={async () => setDocErr(await download(`/api/site-projects.php?action=receipt_pdf&accountId=${accountQuery()}&id=${x.id}`, `receipt-${x.id}.pdf`))}><Download size={12} /> Receipt</button>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function ProjectSettings({ d, act, e }: { d: Detail; act: Act; e: Err }) {
  const p = d.project;
  const [f, setF] = useState({ title: p.title, clientName: p.clientName, clientPhone: p.clientPhone, clientEmail: p.clientEmail, siteAddress: p.siteAddress, supervisorEmail: p.supervisorEmail, status: p.status });
  const [stages, setStages] = useState(d.stages.map(s => ({ id: s.id, label: s.label, status: s.status })));
  useEffect(() => { setStages(d.stages.map(s => ({ id: s.id, label: s.label, status: s.status }))); }, [d.stages]);
  const field = (k: keyof typeof f, title: string, fieldName: string, type = 'text') => (
    <label style={label}>{title}<input data-field={fieldName} style={input} type={type} value={f[k]} onChange={ev => setF({ ...f, [k]: ev.target.value })} /><ErrLine e={e} field={fieldName} /></label>
  );
  return (
    <details style={{ ...box }}>
      <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 14.5 }}>Project details and stages</summary>
      <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
        <div style={grid(220)}>
          {field('title', 'Project name', 'sp.title')}
          {field('clientName', 'Client', 'sp.clientName')}
          {field('clientPhone', 'Client’s WhatsApp', 'sp.clientPhone', 'tel')}
          {field('clientEmail', 'Client’s email', 'sp.clientEmail', 'email')}
          {field('siteAddress', 'Site address', 'sp.siteAddress')}
          {field('supervisorEmail', 'Supervisor for this project (blank: the one in settings)', 'sp.supervisor', 'email')}
          {p.status !== 'handed_over' && (
            <label style={label}>Status
              <select style={input} value={f.status} onChange={ev => setF({ ...f, status: ev.target.value })}>
                <option value="active">Active</option><option value="on_hold">On hold</option><option value="cancelled">Cancelled (the client’s page closes)</option>
              </select>
            </label>
          )}
        </div>
        <button type="button" style={{ ...primary, justifySelf: 'start' }} onClick={() => void act('save', f, 'sp.clientEmail', () => 'Saved.')}>Save details</button>

        <div style={{ display: 'grid', gap: 6, borderTop: `1px solid ${LINE}`, paddingTop: 12 }}>
          <h3 style={{ margin: 0, fontSize: 13.5 }}>Stages</h3>
          {stages.map((s, i) => (
            <div key={s.id || `n${i}`} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input aria-label={`Stage ${i + 1}`} style={input} value={s.label} onChange={ev => setStages(stages.map((x, j) => j === i ? { ...x, label: ev.target.value } : x))} />
              {s.status === 'pending' && <button type="button" style={btn} aria-label="Remove stage" onClick={() => setStages(stages.filter((_, j) => j !== i))}><Trash2 size={13} /></button>}
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" style={btn} onClick={() => setStages([...stages, { id: '', label: '', status: 'pending' }])}>Add a stage</button>
            <button type="button" data-field="sp.stages" style={primary} onClick={() => void act('stages_save', { stages: stages.map(s => ({ id: s.id, label: s.label })) }, 'sp.stages', () => 'Stages saved.')}>Save stages</button>
          </div>
          <ErrLine e={e} field="sp.stages" />
        </div>
      </div>
    </details>
  );
}

function PaymentsQueue() {
  const [q, setQ] = useState<{ payments: Payment[]; open: { id: string; number: string; outstanding: number; projectId: string }[]; projects: { id: string; number: string; title: string; clientName: string }[] } | null>(null);
  const [e, setE] = useState<Err>(null);
  const [msg, setMsg] = useState('');
  const [pick, setPick] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const load = () => call<NonNullable<typeof q>>('site-projects', 'payments').then(r => { if (r.success) setQ(r); else setE({ field: '', message: r.error || 'Could not load payments.' }); });
  useEffect(() => { void load(); }, []);
  const projectOf = useMemo(() => new Map((q?.projects ?? []).map(p => [p.id, p])), [q]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setE(null); setMsg('');
    const csv = await file.text();
    const r = await call<{ lines: number; already: number; applied: number; suggested: number; unmatched: number; debitsSkipped: number }>('site-projects', 'statement', { csv });
    setBusy(false);
    if (fileRef.current) fileRef.current.value = '';
    if (!r.success) { setE({ field: 'sp.statement', message: r.error || 'The statement was not read.' }); return; }
    setMsg(`${r.lines} payment${r.lines === 1 ? '' : 's'} in: ${r.applied} counted (each named its invoice and paid exactly what was owed), ${r.suggested} to check, ${r.unmatched} not placed${r.already ? `, ${r.already} already uploaded before` : ''}. ${r.debitsSkipped} payments out were ignored.`);
    await load();
  };
  const decide = async (x: Payment, action: 'pay_confirm' | 'pay_reject') => {
    setBusy(true); setE(null); setMsg('');
    const r = await call<{ paid?: boolean; number?: string }>('site-projects', action, { id: x.id, invoiceId: pick[x.id] ?? x.invoiceId });
    setBusy(false);
    if (!r.success) { setE({ field: `pay-${x.id}`, message: r.error || 'That did not go through.' }); return; }
    setMsg(action === 'pay_reject' ? 'Set aside.' : `Counted to ${r.number}${r.paid ? ': paid in full.' : '.'} The client is sent a receipt.`);
    await load();
  };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <section style={{ ...box, display: 'grid', gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>Upload a bank statement</h2>
        <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>Save it from your bank as CSV. A payment that names its invoice number and pays exactly what is owed is counted by itself; anything less certain waits here for you. Uploading the same statement twice counts nothing twice.</p>
        <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={ev => void upload(ev.target.files?.[0])} />
        <button type="button" data-field="sp.statement" style={{ ...primary, justifySelf: 'start' }} disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? <Loader size={14} className="spin" /> : <Upload size={14} />} Choose CSV statement</button>
        <ErrLine e={e} field="sp.statement" />
        {msg && <div role="status" style={{ color: OK, fontSize: 13, fontWeight: 600 }}>{msg}</div>}
        {e && !e.field && <div role="alert" style={{ color: BAD, fontSize: 13 }}>{e.message}</div>}
      </section>
      <section style={{ ...box, display: 'grid', gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 15 }}>To check</h2>
        {!q && <span style={{ color: MUTED, fontSize: 13 }}><Loader size={14} className="spin" /> Loading…</span>}
        {q && !q.payments.length && <span style={{ color: MUTED, fontSize: 13 }}>Nothing waiting. Client receipts and uncertain statement lines appear here.</span>}
        {q?.payments.map(x => (
          <div key={x.id} style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: 12, display: 'grid', gap: 8 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><strong>{rs(x.amount)}</strong><Chip s={x.status} /></span>
              <span style={{ fontSize: 12, color: MUTED }}>{x.source === 'receipt' ? `Receipt from ${x.payerName || 'the client'}` : 'Bank statement'} · {day(x.receivedOn || x.createdAt)}</span>
            </div>
            <div style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>{x.why || x.raw}{x.projectId && projectOf.get(x.projectId) ? <span style={{ color: MUTED }}> · {projectOf.get(x.projectId)?.number} {projectOf.get(x.projectId)?.clientName}</span> : null}{x.reference ? <span style={{ color: MUTED }}> · ref {x.reference}</span> : null}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {x.hasFile && <button type="button" style={btn} onClick={async () => { const u = await authedObjectUrl(`/api/site-projects.php?action=file&accountId=${accountQuery()}&id=${x.id}`); if (u) window.open(u, '_blank', 'noopener'); }}><ExternalLink size={13} /> See the receipt</button>}
              <select aria-label="Invoice" data-field="sp.payInvoice" style={{ ...input, width: 'auto', maxWidth: '100%' }} value={pick[x.id] ?? x.invoiceId} onChange={ev => setPick({ ...pick, [x.id]: ev.target.value })}>
                <option value="">Choose the invoice…</option>
                {q.open.map(i => <option key={i.id} value={i.id}>{i.number} · {projectOf.get(i.projectId)?.clientName ?? ''} · {rs(i.outstanding)} due</option>)}
              </select>
              <button type="button" style={primary} disabled={busy} onClick={() => void decide(x, 'pay_confirm')}><Check size={13} /> It arrived — count it</button>
              <button type="button" style={btn} disabled={busy} onClick={() => void decide(x, 'pay_reject')}>Set aside</button>
            </div>
            {e?.field === `pay-${x.id}` && <span role="alert" style={{ color: BAD, fontSize: 12.5 }}>{e.message}</span>}
          </div>
        ))}
      </section>
    </div>
  );
}
