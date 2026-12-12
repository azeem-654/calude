/**
 * Estimating — steel estimates from the workspace's own rate library
 * (docs/CONSTRUCTION-PLAN.md, Release 3; the arithmetic is
 * worker/src/lib/estimating.ts, imported here for the live preview and run
 * again by /api/estimates.php on save).
 *
 * Three tabs: a new estimate, the saved ones, and the rate library. A number
 * the library does not have is never filled in for them: the line says
 * "needs your rate" and links to the library. Every result reads
 * "Preliminary — needs engineer approval".
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calculator, FileText, Loader, Plus, Save, Trash2 } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Header from '../Layout/Header';
import ConstructionSettingsPanel from './Settings';
import { API_BASE } from '../../services/apiBase';
import { sessionToken, getSession } from '../../services/auth';
import { getActiveAccountId } from '../../services/tenancy';
import { usePageTitle } from '../../services/pageTitle';
import {
  ALLOWANCE_KEYS, BLANK_INPUTS, EMPTY_LIBRARY, INPUT_LABEL, LIBRARY_LABEL, PRELIMINARY, PRESETS, RATE_KEYS,
  estimate, pkr, presetById, type Estimate, type EstimateInputs, type PresetId, type RateLibrary,
} from '../../../worker/src/lib/estimating';

const INK = '#0f172a', MUTED = '#64748b', LINE = '#e6e9f0', WARN = '#b45309';
const box: React.CSSProperties = { background: '#fff', borderRadius: 16, border: `1px solid ${LINE}`, padding: 'clamp(14px, 3vw, 20px)', minWidth: 0 };
const input: React.CSSProperties = { width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '8px 10px', borderRadius: 9, border: `1px solid ${LINE}`, fontSize: 13, fontFamily: 'inherit', color: INK, background: '#fff' };
const label: React.CSSProperties = { display: 'grid', gap: 5, fontSize: 12, fontWeight: 700, color: '#334155', minWidth: 0 };
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 9, border: `1px solid ${LINE}`, background: '#fff', color: INK, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };
const primary: React.CSSProperties = { ...btn, background: '#17191c', color: '#fff', border: 'none' };

type Answer<T> = T & { success?: boolean; error?: string; field?: string };
async function api<T>(action: string, extra: Record<string, unknown> = {}): Promise<Answer<T>> {
  try {
    const r = await fetch(`${API_BASE}/api/estimates.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: sessionToken(), accountId: getActiveAccountId(), action, ...extra }),
    });
    return await r.json() as Answer<T>;
  } catch {
    return { success: false, error: 'Could not reach the server. Check your connection and try again.' } as Answer<T>;
  }
}

interface Saved { id: string; title: string; client: string; preset: PresetId; steelKg: number | null; subtotal: number; status: string; updatedAt: string }

type Tab = 'new' | 'saved' | 'rates' | 'settings';
const TABS: Tab[] = ['new', 'saved', 'rates', 'settings'];

export default function Estimating() {
  usePageTitle('Estimating');
  /* ?tab= lets Design reviews and Quotations link straight to the settings. */
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => (TABS as string[]).includes(params.get('tab') ?? '') ? params.get('tab') as Tab : 'new');
  const [lib, setLib] = useState<RateLibrary | null>(null);
  const [libError, setLibError] = useState('');
  const [editing, setEditing] = useState<{ id: string; title: string; client: string; preset: PresetId; inputs: EstimateInputs } | null>(null);
  const isClient = getSession()?.user?.role === 'client';

  const loadLib = useCallback(async () => {
    const r = await api<{ library: RateLibrary }>('rates_get');
    if (r.success) { setLib(r.library); setLibError(''); } else { setLib(EMPTY_LIBRARY); setLibError(r.error || 'The rate library could not be loaded.'); }
  }, []);
  useEffect(() => { void loadLib(); }, [loadLib]);

  const tabBtn = (id: Tab, text: string) => (
    <button type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
      style={{ ...btn, borderRadius: 999, ...(tab === id ? { background: '#17191c', color: '#fff', borderColor: '#17191c' } : {}) }}>{text}</button>
  );

  return (
    <div>
      <Header title="Estimating" subtitle="Steel estimates from your own rates — preliminary until the engineer approves" />
      <div style={{ padding: 'clamp(14px, 3vw, 28px)', display: 'grid', gap: 14, maxWidth: 1100, boxSizing: 'border-box' }}>
        <div role="tablist" aria-label="Estimating" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {tabBtn('new', editing ? 'Edit estimate' : 'New estimate')}
          {tabBtn('saved', 'Saved estimates')}
          {tabBtn('rates', 'Rate library')}
          {tabBtn('settings', 'Settings')}
        </div>
        {libError && <div role="alert" style={{ ...box, color: '#b91c1c', fontSize: 13 }}>{libError}</div>}
        {tab === 'settings' ? <ConstructionSettingsPanel readOnly={isClient} />
          : !lib ? <div style={{ ...box, display: 'flex', gap: 8, alignItems: 'center', color: MUTED, fontSize: 13 }}><Loader size={14} className="spin" /> Loading your rates…</div>
          : tab === 'new' ? <NewEstimate key={editing?.id ?? 'new'} lib={lib} editing={editing} readOnly={isClient}
              onSaved={() => { setEditing(null); setTab('saved'); }} onRates={() => setTab('rates')} />
          : tab === 'saved' ? <SavedList readOnly={isClient} onOpen={e => { setEditing(e); setTab('new'); }} />
          : <RateLibraryPanel lib={lib} readOnly={isClient} onSaved={l => setLib(l)} />}
      </div>
    </div>
  );
}

/* ── A new (or reopened) estimate ── */

function NewEstimate({ lib, editing, readOnly, onSaved, onRates }: {
  lib: RateLibrary; readOnly: boolean;
  editing: { id: string; title: string; client: string; preset: PresetId; inputs: EstimateInputs } | null;
  onSaved: () => void; onRates: () => void;
}) {
  const [preset, setPreset] = useState<PresetId>(editing?.preset ?? 'peb');
  const [title, setTitle] = useState(editing?.title ?? '');
  const [client, setClient] = useState(editing?.client ?? '');
  const [inputs, setInputs] = useState<EstimateInputs>(editing?.inputs ?? { ...BLANK_INPUTS });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: string; message: string } | null>(null);
  const meta = presetById(preset)!;
  /* The preview is the same function the server runs on save. */
  const result = useMemo(() => estimate(preset, inputs, lib), [preset, inputs, lib]);
  const set = <K extends keyof EstimateInputs>(k: K, v: EstimateInputs[K]) => setInputs(p => ({ ...p, [k]: v }));

  const save = async () => {
    setError(null);
    if (!title.trim()) { setError({ field: 'est.title', message: 'Give the estimate a name, such as the client and the building.' }); return; }
    setBusy(true);
    const r = await api<{ id: string }>('save', { id: editing?.id, preset, title, client, inputs });
    setBusy(false);
    if (!r.success) { setError({ field: r.field || 'est.inputs', message: r.error || 'Not saved.' }); return; }
    onSaved();
  };

  return (
    <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))', alignItems: 'start' }}>
      <div style={{ ...box, display: 'grid', gap: 12 }}>
        <label style={label}>What is being built
          <select data-field="est.preset" value={preset} onChange={e => setPreset(e.target.value as PresetId)} style={input} disabled={readOnly}>
            {PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label style={label}>Estimate name *
          <input data-field="est.title" value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Khan Poultry — 60 × 300 shed" style={{ ...input, ...(error?.field === 'est.title' ? { borderColor: '#dc2626' } : {}) }}
            aria-invalid={error?.field === 'est.title' || undefined} disabled={readOnly} />
        </label>
        <label style={label}>Client
          <input value={client} onChange={e => setClient(e.target.value)} placeholder="Client or company name" style={input} disabled={readOnly} />
        </label>
        <div data-field="est.inputs" style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(min(140px, 100%), 1fr))' }}>
          {meta.inputs.map(k => {
            const v = inputs[k];
            if (typeof v === 'boolean') {
              return (
                <label key={k} style={{ ...label, display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                  <input type="checkbox" checked={v} onChange={e => set(k, e.target.checked as never)} disabled={readOnly} /> {INPUT_LABEL[k]}
                </label>
              );
            }
            if (k === 'city') {
              return (
                <label key={k} style={label}>{INPUT_LABEL[k]}
                  <input list="est-cities" value={inputs.city} onChange={e => set('city', e.target.value)} placeholder="e.g. Lahore" style={input} disabled={readOnly} />
                  <datalist id="est-cities">{lib.transport.map(t => <option key={t.city} value={t.city} />)}</datalist>
                </label>
              );
            }
            if (k === 'craneDays' && !inputs.crane) return null;
            const map: Record<string, string> = meta.kind === 'canopy' ? { span: 'Projection (ft)', eave: 'Height (ft)', bay: 'Column spacing (ft)' }
              : meta.kind === 'mezzanine' ? { span: 'Width (ft)', eave: 'Floor height (ft)' }
              : meta.kind === 'tank-rect' ? { span: 'Width (ft)' } : {};
            return (
              <label key={k} style={label}>{map[k] ?? INPUT_LABEL[k]}
                <input type="number" inputMode="decimal" min={0} value={v === 0 ? '' : String(v)} disabled={readOnly}
                  onChange={e => set(k, (e.target.value === '' ? 0 : Number(e.target.value)) as never)} style={input} />
              </label>
            );
          })}
        </div>
        {error && <div role="alert" style={{ color: '#b91c1c', fontSize: 12.5, fontWeight: 600 }}>{error.message}</div>}
        {!readOnly && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => void save()} disabled={busy} style={primary}>
              {busy ? <Loader size={14} className="spin" /> : <Save size={14} />} {editing ? 'Save changes' : 'Save estimate'}
            </button>
          </div>
        )}
      </div>
      <Preview result={result} onRates={onRates} />
    </div>
  );
}

function Preview({ result, onRates }: { result: Estimate; onRates?: () => void }) {
  return (
    <div style={{ ...box, display: 'grid', gap: 12 }} data-testid="estimate-preview">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Calculator size={16} color={INK} />
        <strong style={{ fontSize: 15, color: INK }}>Estimate</strong>
        <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 999, background: '#fef3c7', color: '#92400e' }}>{PRELIMINARY}</span>
      </div>
      {result.needs.length > 0 && <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>Fill in {result.needs.join(', ').toLowerCase()} to measure it.</p>}
      {result.quantities.length > 0 && (
        <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(150px, 100%), 1fr))', gap: 8 }}>
          {result.quantities.map(q => (
            <div key={q.key} style={{ background: '#f8fafc', borderRadius: 10, padding: '8px 10px', minWidth: 0 }}>
              <dt style={{ fontSize: 11, color: MUTED }}>{q.label}</dt>
              <dd style={{ margin: 0, fontSize: 14, fontWeight: 700, color: INK }}>{q.value.toLocaleString('en-US')} {q.unit}</dd>
            </div>
          ))}
        </dl>
      )}
      {result.lines.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, minWidth: 420 }}>
            <thead><tr style={{ textAlign: 'left', color: MUTED }}>
              <th style={{ padding: '6px 4px' }}>Item</th><th style={{ padding: '6px 4px', textAlign: 'right' }}>Qty</th>
              <th style={{ padding: '6px 4px', textAlign: 'right' }}>Rate</th><th style={{ padding: '6px 4px', textAlign: 'right' }}>Amount</th>
            </tr></thead>
            <tbody>
              {result.lines.map(l => (
                <tr key={l.key} style={{ borderTop: `1px solid ${LINE}` }}>
                  <td style={{ padding: '6px 4px', color: INK }}>{l.item}</td>
                  <td style={{ padding: '6px 4px', textAlign: 'right', whiteSpace: 'nowrap' }}>{l.qty.toLocaleString('en-US')} {l.unit}</td>
                  <td style={{ padding: '6px 4px', textAlign: 'right', whiteSpace: 'nowrap' }}>{l.rate === null ? <span style={{ color: WARN }}>needs your rate</span> : l.unit.startsWith('%') ? `${l.rate}%` : l.rate.toLocaleString('en-US')}</td>
                  <td style={{ padding: '6px 4px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 600 }}>{l.amount === null ? '—' : pkr(l.amount)}</td>
                </tr>
              ))}
              <tr style={{ borderTop: `2px solid ${INK}` }}>
                <td colSpan={3} style={{ padding: '8px 4px', fontWeight: 800 }}>{result.missing.length ? 'Subtotal of the priced lines' : 'Subtotal (before margin and tax)'}</td>
                <td style={{ padding: '8px 4px', textAlign: 'right', fontWeight: 800, whiteSpace: 'nowrap' }}>{pkr(result.subtotal)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {result.missing.length > 0 && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: '10px 12px', fontSize: 12.5, color: '#78350f' }}>
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            <strong>Not priced until your rate library has:</strong> {result.missing.join('; ')}.
            {onRates && <> <button type="button" onClick={onRates} style={{ border: 'none', background: 'none', padding: 0, color: '#1d4ed8', fontWeight: 700, cursor: 'pointer', fontSize: 12.5 }}>Open the rate library</button></>}
          </div>
        </div>
      )}
      {result.notes.map(n => <p key={n} style={{ margin: 0, fontSize: 12, color: MUTED }}>{n}</p>)}
    </div>
  );
}

/* ── Saved estimates ── */

const STATUS_WORDS: Record<string, [string, string]> = {
  preliminary: ['Preliminary', WARN], in_review: ['With the engineer', '#4338ca'], approved: ['Approved by the engineer', '#047857'],
};

function SavedList({ onOpen, readOnly }: { readOnly: boolean; onOpen: (e: { id: string; title: string; client: string; preset: PresetId; inputs: EstimateInputs }) => void }) {
  const navigate = useNavigate();
  const [rows, setRows] = useState<Saved[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ id: string; result: Estimate; ratesDate: string } | null>(null);
  const load = useCallback(async () => {
    const r = await api<{ estimates: Saved[] }>('list');
    if (r.success) setRows(r.estimates); else { setRows([]); setError(r.error || 'Could not load the saved estimates.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const view = async (id: string) => {
    const r = await api<{ estimate: { result: Estimate; rates: RateLibrary; updatedAt: string } }>('get', { id });
    if (r.success) setOpen({ id, result: r.estimate.result, ratesDate: r.estimate.updatedAt.slice(0, 10) });
    else setError(r.error || 'Could not open it.');
  };
  const edit = async (id: string) => {
    const r = await api<{ estimate: Saved & { inputs: EstimateInputs } }>('get', { id });
    if (r.success) onOpen({ id, title: r.estimate.title, client: r.estimate.client, preset: r.estimate.preset, inputs: r.estimate.inputs });
  };
  const remove = async (id: string) => {
    if (!window.confirm('Delete this estimate? This cannot be undone.')) return;
    const r = await api('delete', { id });
    if (!r.success) { setError(r.error || 'Not deleted.'); return; }
    setOpen(null); void load();
  };

  if (!rows) return <div style={{ ...box, color: MUTED, fontSize: 13 }}><Loader size={14} className="spin" /> Loading…</div>;
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {error && <div role="alert" style={{ ...box, color: '#b91c1c', fontSize: 13 }}>{error}</div>}
      {rows.length === 0 ? (
        <div style={{ ...box, fontSize: 13, color: MUTED, display: 'flex', gap: 8, alignItems: 'center' }}><FileText size={15} /> No saved estimates yet. Start one under New estimate.</div>
      ) : rows.map(r => (
        <div key={r.id} style={{ ...box, display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, color: INK, fontSize: 14, overflowWrap: 'anywhere' }}>
                {r.title}{' '}
                <span style={{ fontSize: 11, fontWeight: 700, color: (STATUS_WORDS[r.status] ?? STATUS_WORDS.preliminary)[1], whiteSpace: 'nowrap' }}>· {(STATUS_WORDS[r.status] ?? STATUS_WORDS.preliminary)[0]}</span>
              </div>
              <div style={{ fontSize: 12, color: MUTED }}>
                {presetById(r.preset)?.label ?? r.preset}{r.client ? ` · ${r.client}` : ''} · {r.steelKg !== null ? `${(r.steelKg / 1000).toFixed(1)} t` : 'weight not set'} · {pkr(r.subtotal)} · {r.updatedAt.slice(0, 10)}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" style={btn} onClick={() => open?.id === r.id ? setOpen(null) : void view(r.id)}>{open?.id === r.id ? 'Close' : 'View'}</button>
              {!readOnly && r.status === 'preliminary' && <button type="button" style={btn} onClick={() => void edit(r.id)}>Edit</button>}
              {!readOnly && r.status === 'preliminary' && r.steelKg !== null && <button type="button" style={btn} onClick={() => navigate(`/design-reviews?estimate=${encodeURIComponent(r.id)}`)}>Send to engineer</button>}
              {r.status !== 'preliminary' && <button type="button" style={btn} onClick={() => navigate('/design-reviews')}>Design review</button>}
              {!readOnly && r.status === 'preliminary' && <button type="button" style={btn} aria-label={`Delete ${r.title}`} onClick={() => void remove(r.id)}><Trash2 size={14} /></button>}
            </div>
          </div>
          {open?.id === r.id && (
            <>
              <p style={{ margin: 0, fontSize: 12, color: MUTED }}>Priced with the rates as they were when it was saved ({open.ratesDate}). Editing and saving prices it again with today’s rates.</p>
              <Preview result={open.result} />
            </>
          )}
        </div>
      ))}
    </div>
  );
}

/* ── The rate library ── */

function RateLibraryPanel({ lib, readOnly, onSaved }: { lib: RateLibrary; readOnly: boolean; onSaved: (l: RateLibrary) => void }) {
  const [draft, setDraft] = useState<RateLibrary>(() => JSON.parse(JSON.stringify(lib)) as RateLibrary);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const field = (group: 'allowances' | 'rates', k: string) => {
    const cur = (draft[group] as Record<string, { v: number | null; at: string } | undefined>)[k];
    return (
      <label key={k} style={label}>{LIBRARY_LABEL[k as keyof typeof LIBRARY_LABEL]}
        <input type="number" inputMode="decimal" min={0} disabled={readOnly} data-field={`rates.${k}`}
          value={cur?.v ?? ''} placeholder="Not set"
          onChange={e => {
            const v = e.target.value === '' ? null : Number(e.target.value);
            setDraft(d => ({ ...d, [group]: { ...d[group], [k]: { v, at: cur?.at ?? '' } } }));
          }} style={input} />
        {cur?.at && <span style={{ fontSize: 11, fontWeight: 500, color: MUTED }}>Set {cur.at}</span>}
      </label>
    );
  };

  const save = async () => {
    setBusy(true); setMsg(null);
    const r = await api<{ library: RateLibrary }>('rates_save', { library: draft });
    setBusy(false);
    if (!r.success) { setMsg({ ok: false, text: r.error || 'Not saved.' }); return; }
    setDraft(r.library); onSaved(r.library);
    setMsg({ ok: true, text: 'Saved. New estimates use these rates; saved ones keep the rates they were priced with.' });
  };

  const grid: React.CSSProperties = { display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))' };
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div style={{ ...box, display: 'grid', gap: 12 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 15, color: INK }}>Engineering allowances</h3>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: MUTED }}>Your engineer’s numbers. Nothing is filled in for you: an estimate leaves a line unpriced until its number is here.</p>
        </div>
        <div style={grid}>{ALLOWANCE_KEYS.map(k => field('allowances', k))}</div>
      </div>
      <div style={{ ...box, display: 'grid', gap: 12 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 15, color: INK }}>Rates (PKR)</h3>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: MUTED }}>Each rate shows the date it was last changed. Update steel weekly.</p>
        </div>
        <div style={grid}>{RATE_KEYS.map(k => field('rates', k))}</div>
      </div>
      <div style={{ ...box, display: 'grid', gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 15, color: INK }}>Transport by city (PKR per truck trip)</h3>
        {draft.transport.map((t, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) auto', gap: 8, alignItems: 'end' }}>
            <label style={label}>City
              <input value={t.city} disabled={readOnly} onChange={e => setDraft(d => ({ ...d, transport: d.transport.map((x, j) => j === i ? { ...x, city: e.target.value } : x) }))} style={input} />
            </label>
            <label style={label}>Per trip
              <input type="number" min={0} value={t.perTrip || ''} disabled={readOnly} onChange={e => setDraft(d => ({ ...d, transport: d.transport.map((x, j) => j === i ? { ...x, perTrip: Number(e.target.value) || 0 } : x) }))} style={input} />
            </label>
            {!readOnly && <button type="button" style={btn} aria-label={`Remove ${t.city || 'this city'}`} onClick={() => setDraft(d => ({ ...d, transport: d.transport.filter((_, j) => j !== i) }))}><Trash2 size={14} /></button>}
          </div>
        ))}
        {!readOnly && <button type="button" style={{ ...btn, justifySelf: 'start' }} onClick={() => setDraft(d => ({ ...d, transport: [...d.transport, { city: '', perTrip: 0, at: '' }] }))}><Plus size={14} /> Add a city</button>}
      </div>
      {msg && <div role={msg.ok ? 'status' : 'alert'} style={{ fontSize: 13, fontWeight: 600, color: msg.ok ? '#15803d' : '#b91c1c' }}>{msg.text}</div>}
      {!readOnly && (
        <button type="button" onClick={() => void save()} disabled={busy} style={{ ...primary, justifySelf: 'start' }}>
          {busy ? <Loader size={14} className="spin" /> : <Save size={14} />} Save rates
        </button>
      )}
    </div>
  );
}
