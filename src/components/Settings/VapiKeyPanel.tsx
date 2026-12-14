/**
 * The install's Vapi account (worker/src/lib/voiceVapi.ts): the second AI
 * phone-call provider. Owner-only on the server (routes/platform.ts).
 *
 * The install pays Vapi for every minute any workspace uses, so the key is
 * the owner's alone and each workspace's minutes count against its plan. The
 * key goes in encrypted and is never shown again; a blank box keeps it. The
 * model is the owner's choice, as Vapi names it — nothing is assumed.
 */
import { useEffect, useState } from 'react';
import { ExternalLink, Loader, Phone } from 'lucide-react';
import { API_BASE } from '../../services/apiBase';

const INK = '#0f172a', MUTED = '#64748b', LINE = '#e6e9f0';
interface State { hasKey: boolean; model: string; status: string; lastError: string; updatedAt: string }
type Ans = { success?: boolean; error?: string; field?: string; vapi?: State | null };

const call = (action: string, extra: Record<string, unknown> = {}): Promise<Ans> =>
  fetch(`${API_BASE}/api/platform.php`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'cookie', action, ...extra }) })
    .then(r => r.json() as Promise<Ans>).catch(() => ({ success: false, error: 'Could not reach the server.' }));

export default function VapiKeyPanel() {
  const [st, setSt] = useState<State | null>(null);
  const [key, setKey] = useState('');
  const [model, setModel] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; field?: string } | null>(null);
  const load = async () => { const r = await call('vapi_get'); if (r.success) { setSt(r.vapi ?? null); if (r.vapi) setModel(m => m || r.vapi!.model); } };
  useEffect(() => { void load(); }, []);

  const run = async (what: string, action: string, extra: Record<string, unknown>, ok: string) => {
    setBusy(what); setMsg(null);
    const r = await call(action, extra);
    setBusy('');
    setMsg(r.success ? { ok: true, text: ok } : { ok: false, text: r.error || 'That did not work.', field: r.field });
    if (r.success && action === 'vapi_save') setKey('');
    void load();
  };
  const bad = (f: string): React.CSSProperties => (msg && !msg.ok && msg.field === f ? { borderColor: '#dc2626' } : {});
  const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: 9, border: `1px solid ${LINE}`, fontSize: 13, fontFamily: 'inherit', minWidth: 0 };
  const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 9, border: `1px solid ${LINE}`, background: '#fff', color: INK, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };

  return (
    <div style={{ background: '#fff', borderRadius: 18, border: `1px solid ${LINE}`, padding: 'clamp(16px, 3vw, 24px)', display: 'grid', gap: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Phone size={18} color="#5b46e5" />
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: INK }}>Vapi — AI phone calls</h3>
        <span style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: st?.status === 'ok' ? '#dcfce7' : '#f1f5f9', color: st?.status === 'ok' ? '#166534' : '#475569' }}>
          {!st ? 'Not set up' : st.status === 'ok' ? 'Checked' : st.status === 'error' ? 'Refused' : 'Saved — not checked'}
        </span>
      </div>
      <p style={{ margin: 0, fontSize: 13, color: MUTED, lineHeight: 1.55 }}>
        A second way for voice agents to take and make calls, on <strong>your</strong> Vapi account: each voice agent becomes an assistant there, answering the workspace&apos;s Twilio number (imported into Vapi) or a free US test number, or a call in the browser. You pay Vapi for every minute (roughly $0.08–0.13 a minute plus Twilio), and each workspace&apos;s minutes count against its plan. Calls are not recorded; transcripts are kept.
      </p>
      {st?.lastError && <div role="alert" style={{ fontSize: 12.5, color: '#b91c1c' }}>Last check: {st.lastError}</div>}
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))' }}>
        <label style={{ display: 'grid', gap: 5, fontSize: 12, fontWeight: 700, color: '#334155', minWidth: 0 }}>Private API key
          <input data-field="vapi.privateKey" type="password" autoComplete="off" style={{ ...input, ...bad('vapi.privateKey') }} value={key} onChange={e => setKey(e.target.value)} placeholder={st?.hasKey ? 'Saved — leave blank to keep it' : 'dashboard.vapi.ai → API Keys → private'} />
        </label>
        <label style={{ display: 'grid', gap: 5, fontSize: 12, fontWeight: 700, color: '#334155', minWidth: 0 }}>Model (provider/model, as Vapi lists it)
          <input data-field="vapi.model" style={{ ...input, ...bad('vapi.model') }} value={model} onChange={e => setModel(e.target.value)} placeholder="provider/model" />
        </label>
      </div>
      {msg && <div role={msg.ok ? 'status' : 'alert'} style={{ fontSize: 13, fontWeight: 600, color: msg.ok ? '#15803d' : '#b91c1c' }}>{msg.text}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" disabled={!!busy} style={{ ...btn, background: '#17191c', color: '#fff', border: 'none' }} onClick={() => void run('save', 'vapi_save', { privateKey: key, model }, 'Saved. Now press Check with Vapi.')}>{busy === 'save' && <Loader size={14} className="spin" />} Save</button>
        {st && <button type="button" disabled={!!busy} style={btn} onClick={() => void run('check', 'vapi_check', {}, 'Vapi accepted the key. Voice agents can now be prepared on Vapi (Customer Support → Voice).')}>{busy === 'check' && <Loader size={14} className="spin" />} Check with Vapi</button>}
        <a href="https://dashboard.vapi.ai" target="_blank" rel="noreferrer" style={{ fontSize: 12.5, color: INK, display: 'inline-flex', gap: 4, alignItems: 'center' }}>Vapi dashboard <ExternalLink size={12} /></a>
      </div>
    </div>
  );
}
