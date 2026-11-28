import { useEffect, useState } from 'react';
import { Copy, Plus, Trash2, RefreshCw, ListChecks, Sheet, Webhook, Eye, Power } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { askConfirm } from '../shared/ConfirmDialog';
import {
  createHook, curlExample, deleteHook, hookLog, HOOK_TARGETS, listHooks, previewHook, rotateHook, sheetsScript, updateHook,
  type Hook, type HookLogLine, type HookMapping, type HookSettings, type Lead,
} from '../../services/hooks';

/*
 * Settings → Webhooks & Sheets: addresses another tool posts leads to
 * (routes/leadWebhook.ts), one business workspace each.
 *
 * The address is shown once, when it is made or replaced — the server keeps
 * only its hash, like every other credential. So the Google Sheets script is
 * offered at that moment with the address already in it, and "New address"
 * is how to get both again.
 */

const CARD: React.CSSProperties = { backgroundColor: 'white', borderRadius: 18, border: '1px solid #e6e9f0', boxShadow: '0 1px 2px rgba(16,24,40,0.04)', padding: 24 };
const H3: React.CSSProperties = { fontSize: 16, fontWeight: 700, color: '#0f172a', margin: 0 };
const MUTED: React.CSSProperties = { fontSize: 12.5, color: '#64748b', lineHeight: 1.55, margin: 0 };
const INPUT: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: 9, fontSize: 13, outline: 'none', fontFamily: 'inherit', background: 'white', color: '#0f172a', minWidth: 0 };
const BTN: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', border: '1px solid #e2e8f0', borderRadius: 9, background: 'white', color: '#334155', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' };
const DARK: React.CSSProperties = { ...BTN, background: '#17191c', color: 'white', border: '1px solid #17191c' };
const CODE: React.CSSProperties = { margin: 0, padding: 12, background: '#0f172a', color: '#e2e8f0', borderRadius: 10, fontSize: 11.5, lineHeight: 1.5, overflow: 'auto', maxHeight: 260, whiteSpace: 'pre', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' };
const OFF = '-';

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const { addNotification } = useApp();
  return (
    <button type="button" style={BTN} onClick={() => { void navigator.clipboard?.writeText(text).then(() => addNotification('Copied.', 'success')).catch(() => addNotification('Copy did not work in this browser — select the text and copy it.', 'error')); }}>
      <Copy size={13} /> {label}
    </button>
  );
}

/** The address and what to do with it, shown once. */
function FreshAddress({ address, onDone }: { address: string; onDone: () => void }) {
  const [showScript, setShowScript] = useState(false);
  return (
    <div data-testid="hook-address" style={{ border: '2px solid #16a34a', background: '#f0fdf4', borderRadius: 14, padding: 16, display: 'grid', gap: 10 }}>
      <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: '#14532d' }}>Copy this address now. For your security it is shown only once.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <code style={{ flex: '1 1 260px', minWidth: 0, overflowWrap: 'anywhere', fontSize: 12, background: 'white', border: '1px solid #bbf7d0', borderRadius: 8, padding: '8px 10px' }}>{address}</code>
        <CopyButton text={address} label="Copy address" />
      </div>
      <p style={MUTED}>
        Paste it into the tool that should send leads (in AnyChat, Zapier, Make or n8n: an HTTP / webhook step, method POST, JSON body).
        Send a test lead, then come back and press <strong>Fields</strong> to check how its fields were matched.
      </p>
      <details>
        <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: '#334155' }}>Test it from a terminal</summary>
        <pre style={{ ...CODE, marginTop: 8 }}>{curlExample(address)}</pre>
      </details>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={BTN} onClick={() => setShowScript(s => !s)}><Sheet size={13} /> {showScript ? 'Hide' : 'Connect a Google Sheet'}</button>
        <button type="button" style={DARK} onClick={onDone}>I have copied it</button>
      </div>
      {showScript && (
        <div style={{ display: 'grid', gap: 8 }}>
          <ol style={{ ...MUTED, paddingLeft: 18, margin: 0 }}>
            <li>Open the Google Sheet your leads land in. Row 1 must hold the column names (Name, Email, Phone…).</li>
            <li><strong>Extensions → Apps Script</strong>. Delete what is there and paste the script below. Save.</li>
            <li>Choose <strong>setup</strong> at the top and press <strong>Run</strong>. Allow the access Google asks for.</li>
            <li>New rows are sent every 5 minutes. A <strong>Protected Central</strong> menu in the sheet can send now, or send every row again (nothing is duplicated — contacts are matched by email or phone).</li>
          </ol>
          <div><CopyButton text={sheetsScript(address)} label="Copy the script" /></div>
          <pre style={CODE}>{sheetsScript(address)}</pre>
        </div>
      )}
    </div>
  );
}

function FieldsEditor({ hook, onSaved }: { hook: Hook; onSaved: (h: Hook) => void }) {
  const { pipelines, addNotification } = useApp();
  const [mapping, setMapping] = useState<HookMapping>(hook.mapping);
  const [settings, setSettings] = useState<HookSettings>(hook.settings);
  const [tags, setTags] = useState(hook.settings.tags.join(', '));
  const [preview, setPreview] = useState<Lead | { problem: string } | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const keys = Object.keys(hook.sample);
  const pipe = pipelines.find(p => p.id === settings.pipelineId);
  const current = (): HookSettings => ({ ...settings, tags: tags.split(',').map(t => t.trim()).filter(Boolean) });

  const save = async () => {
    setSaving(true);
    const r = await updateHook(hook.id, { mapping, settings: current() });
    setSaving(false);
    if (r.success && r.hook) { onSaved(r.hook); addNotification('Saved. The next lead is read this way.', 'success'); }
    else addNotification(r.error || 'Could not save.', 'error');
  };
  const runPreview = async () => {
    const r = await previewHook(hook.id, mapping, current());
    setPreview(r.success ? (r.preview ?? null) : { problem: r.error || 'Could not preview.' });
  };

  return (
    <div style={{ display: 'grid', gap: 14, borderTop: '1px solid #f1f5f9', paddingTop: 14 }}>
      {keys.length ? (
        <p style={MUTED}>Matched against the last lead received{hook.sampleAt ? ` (${new Date(hook.sampleAt).toLocaleString()})` : ''}. Boxes left on <em>Guess</em> are matched from the field names each time.</p>
      ) : (
        <p style={{ ...MUTED, color: '#b45309' }}>Nothing has been received yet. Send one test lead to this address and the field names it sends will appear here to choose from. Until then, common names (email, phone, name, WhatsApp, empresa…) are matched automatically.</p>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: 10 }}>
        {HOOK_TARGETS.map(t => {
          const guessed = hook.guessed[t.id];
          return (
            <label key={t.id} style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 600, color: '#475569' }}>
              {t.label}
              <select aria-label={`${t.label} comes from`} style={INPUT} value={mapping[t.id] ?? ''}
                onChange={e => setMapping(m => { const n = { ...m }; if (e.target.value) n[t.id] = e.target.value; else delete n[t.id]; return n; })}>
                <option value="">Guess{guessed ? ` (${guessed})` : ''}</option>
                <option value={OFF}>Not used</option>
                {keys.map(k => <option key={k} value={k}>{k}{hook.sample[k] ? ` — ${hook.sample[k].slice(0, 30)}` : ''}</option>)}
                {mapping[t.id] && mapping[t.id] !== OFF && !keys.includes(mapping[t.id]!) && <option value={mapping[t.id]}>{mapping[t.id]}</option>}
              </select>
            </label>
          );
        })}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: 10 }}>
        <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 600, color: '#475569' }}>
          Tags added to every lead
          <input style={INPUT} value={tags} onChange={e => setTags(e.target.value)} placeholder="AnyChat, WhatsApp" />
        </label>
        <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 600, color: '#475569' }}>
          Add a deal to pipeline
          <select style={INPUT} value={settings.pipelineId} onChange={e => {
            const p = pipelines.find(x => x.id === e.target.value);
            setSettings(s => ({ ...s, pipelineId: e.target.value, stageId: p?.stages[0]?.id ?? '' }));
          }}>
            <option value="">No deal — contact only</option>
            {pipelines.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {pipe && (
          <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 600, color: '#475569' }}>
            In stage
            <select style={INPUT} value={settings.stageId} onChange={e => setSettings(s => ({ ...s, stageId: e.target.value }))}>
              {pipe.stages.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, color: '#334155' }}>
        <input type="checkbox" checked={settings.keepOthers} onChange={e => setSettings(s => ({ ...s, keepOthers: e.target.checked }))} style={{ marginTop: 2 }} />
        <span>Keep every other field as a custom field on the contact (so nothing that was sent is lost)</span>
      </label>
      {settings.pipelineId && <p style={MUTED}>A deal is added for a new lead, and for a returning one only when it has no open deal on this pipeline.</p>}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={DARK} disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save fields'}</button>
        {keys.length > 0 && <button type="button" style={BTN} onClick={() => void runPreview()}><Eye size={13} /> Preview the last lead</button>}
      </div>
      {preview !== undefined && (
        <div data-testid="hook-preview" style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 12, fontSize: 12.5, color: '#334155' }}>
          {preview === null ? 'Nothing received yet.'
            : 'problem' in preview ? <span style={{ color: '#b91c1c' }}>{preview.problem}</span>
              : (
                <div style={{ display: 'grid', gap: 3 }}>
                  {([['Name', preview.name], ['Email', preview.email], ['Phone', preview.phone], ['Company', preview.company], ['Tags', preview.tags.join(', ')], ['Note', preview.notes], ['Deal', [preview.dealTitle, preview.dealValue ? String(preview.dealValue) : ''].filter(Boolean).join(' · ')]] as [string, string][])
                    .filter(([, v]) => v).map(([k, v]) => <div key={k}><strong>{k}:</strong> {v}</div>)}
                  {Object.keys(preview.custom).length > 0 && <div><strong>Custom fields:</strong> {Object.keys(preview.custom).join(', ')}</div>}
                </div>
              )}
        </div>
      )}
    </div>
  );
}

function LogView({ hook }: { hook: Hook }) {
  const [lines, setLines] = useState<HookLogLine[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    void hookLog(hook.id).then(r => { if (!alive) return; if (r.success) setLines(r.log ?? []); else setError(r.error || 'Could not load the activity.'); });
    return () => { alive = false; };
  }, [hook.id]);
  const colour: Record<string, string> = { created: '#16a34a', updated: '#2563eb', refused: '#b45309', failed: '#b91c1c' };
  return (
    <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: 12 }}>
      {error ? <p style={{ ...MUTED, color: '#b91c1c' }}>{error}</p>
        : !lines ? <p style={MUTED}>Loading…</p>
          : !lines.length ? <p style={MUTED}>Nothing received yet.</p>
            : (
              <div style={{ display: 'grid', gap: 6 }}>
                {lines.map((l, i) => (
                  <div key={i} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12, color: '#334155' }}>
                    <span style={{ color: '#94a3b8', minWidth: 130 }}>{new Date(l.at).toLocaleString()}</span>
                    <span style={{ fontWeight: 700, color: colour[l.status] ?? '#334155', minWidth: 60 }}>{l.status}</span>
                    <span style={{ flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' }}>{l.detail}</span>
                  </div>
                ))}
              </div>
            )}
    </div>
  );
}

export default function WebhooksPanel() {
  const { addNotification } = useApp();
  const [hooks, setHooks] = useState<Hook[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState('');
  const [fresh, setFresh] = useState<{ id: string; address: string } | null>(null);
  const [open, setOpen] = useState<{ id: string; what: 'fields' | 'log' } | null>(null);

  useEffect(() => {
    let alive = true;
    void listHooks().then(r => { if (!alive) return; if (r.success) setHooks(r.hooks ?? []); else setLoadError(r.error || 'Could not load webhooks.'); });
    return () => { alive = false; };
  }, []);

  const replace = (h: Hook) => setHooks(list => (list ?? []).map(x => (x.id === h.id ? h : x)));
  const create = async () => {
    const r = await createHook(name.trim());
    if (!r.success || !r.hook || !r.address) { setNameError(r.error || 'Could not make the webhook.'); return; }
    setNameError(''); setName('');
    setHooks(list => [...(list ?? []), r.hook!]);
    setFresh({ id: r.hook.id, address: r.address });
  };
  const rotate = async (h: Hook) => {
    if (!await askConfirm({ title: 'Make a new address?', message: `The current address of "${h.name}" stops working at once. Anything sending to it — a Google Sheet script, AnyChat, Zapier — has to be given the new one.`, confirmLabel: 'Make a new address', danger: true })) return;
    const r = await rotateHook(h.id);
    if (r.success && r.address) setFresh({ id: h.id, address: r.address });
    else addNotification(r.error || 'Could not make a new address.', 'error');
  };
  const remove = async (h: Hook) => {
    if (!await askConfirm({ title: `Delete "${h.name}"?`, message: 'Anything still sending to it is refused. Contacts it already created stay.', confirmLabel: 'Delete webhook', danger: true })) return;
    const r = await deleteHook(h.id);
    if (r.success) { setHooks(list => (list ?? []).filter(x => x.id !== h.id)); if (fresh?.id === h.id) setFresh(null); }
    else addNotification(r.error || 'Could not delete.', 'error');
  };
  const toggle = async (h: Hook) => {
    const r = await updateHook(h.id, { enabled: !h.enabled });
    if (r.success && r.hook) replace(r.hook); else addNotification(r.error || 'Could not change it.', 'error');
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ ...CARD, display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <Webhook size={18} color="#17191c" />
          <h3 style={H3}>Incoming webhooks</h3>
        </div>
        <p style={MUTED}>
          Send leads here from another tool: a chat inbox such as AnyChat, a Google Sheet, a website form builder, Zapier, Make or n8n.
          Each lead creates or updates a contact in this business workspace, matched by email or phone, and can add a deal to a pipeline.
          Each business workspace has its own addresses, so each client's leads stay in their own workspace.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            <input data-field="hook.name" style={{ ...INPUT, borderColor: nameError ? '#f87171' : '#e2e8f0' }} value={name}
              onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && name.trim()) void create(); }}
              placeholder="Name it after the sender, e.g. AnyChat or Leads sheet" aria-label="Webhook name" />
            {nameError && <p style={{ margin: '4px 0 0', fontSize: 12, color: '#b91c1c' }}>{nameError}</p>}
          </div>
          <button type="button" style={DARK} disabled={!name.trim()} onClick={() => void create()}><Plus size={14} /> Make a webhook address</button>
        </div>
        {fresh && <FreshAddress address={fresh.address} onDone={() => setFresh(null)} />}
      </div>

      <div style={{ ...CARD, display: 'grid', gap: 12 }}>
        <h3 style={H3}>Your webhooks</h3>
        {loadError ? <p style={{ ...MUTED, color: '#b91c1c' }}>{loadError}</p>
          : !hooks ? <p style={MUTED}>Loading…</p>
            : !hooks.length ? <p style={MUTED}>None yet. Make one above.</p>
              : hooks.map(h => (
                <div key={h.id} data-testid="hook-row" style={{ border: '1px solid #e6e9f0', borderRadius: 14, padding: 14, display: 'grid', gap: 10, opacity: h.enabled ? 1 : 0.7 }}>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                      <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#0f172a' }}>{h.name}{!h.enabled && <span style={{ marginLeft: 8, fontSize: 11, color: '#b45309' }}>Switched off</span>}</p>
                      <p style={{ ...MUTED, fontSize: 12 }}>{h.received ? `${h.received} record${h.received === 1 ? '' : 's'} received · last ${h.lastAt ? new Date(h.lastAt).toLocaleString() : ''}` : 'Nothing received yet'}</p>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button type="button" style={BTN} onClick={() => setOpen(o => (o?.id === h.id && o.what === 'fields' ? null : { id: h.id, what: 'fields' }))}><ListChecks size={13} /> Fields</button>
                      <button type="button" style={BTN} onClick={() => setOpen(o => (o?.id === h.id && o.what === 'log' ? null : { id: h.id, what: 'log' }))}>Activity</button>
                      <button type="button" style={BTN} onClick={() => void rotate(h)} title="The address is shown only once. Make a new one to see it (and the Google Sheets script) again."><RefreshCw size={13} /> New address</button>
                      <button type="button" style={BTN} onClick={() => void toggle(h)}><Power size={13} /> {h.enabled ? 'Switch off' : 'Switch on'}</button>
                      <button type="button" style={{ ...BTN, color: '#b91c1c' }} aria-label={`Delete ${h.name}`} onClick={() => void remove(h)}><Trash2 size={13} /></button>
                    </div>
                  </div>
                  {open?.id === h.id && open.what === 'fields' && <FieldsEditor key={`${h.id}-${h.sampleAt}`} hook={h} onSaved={replace} />}
                  {open?.id === h.id && open.what === 'log' && <LogView hook={h} />}
                </div>
              ))}
      </div>

      <div style={{ ...CARD, display: 'grid', gap: 8 }}>
        <h3 style={H3}>For developers</h3>
        <p style={MUTED}>
          <code>POST</code> the address with a JSON object, a list of up to 100 objects, or a form post. Field names are up to you; email or phone is required to match a contact.
          The secret can also be sent as an <code>X-Hook-Key</code> header. The answer says what happened to each record (<code>created</code>, <code>updated</code> or <code>refused</code> with the reason).
          At most 120 requests a minute per address. A REST API and outgoing webhooks are on the way.
        </p>
      </div>
    </div>
  );
}
