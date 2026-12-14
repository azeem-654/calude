/**
 * Settings → Integrations → WhatsApp: connect the workspace's own WhatsApp
 * Business number through Meta's official Cloud API (worker/src/routes/whatsapp.ts).
 *
 * The access token and app secret go to the server and never come back: the
 * boxes show "Saved" and stay blank, and a blank box keeps what is stored.
 * Changing either, or the number, clears "Connected" until Check with Meta
 * passes again. Until then the card says so — nothing pretends to send.
 */
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Copy, Loader, MessageCircle, RefreshCw } from 'lucide-react';
import { API_BASE } from '../../services/apiBase';
import { sessionToken, getSession } from '../../services/auth';
import { getActiveAccountId } from '../../services/tenancy';
import { useApp } from '../../context/AppContext';

interface Config { phoneNumberId: string; wabaId: string; displayNumber: string; verifyToken: string; hasToken: boolean; hasSecret: boolean; verifiedAt: string; pipelineId: string; stageId: string }
interface Template { name: string; language: string; category: string; status: string; body: string; params: number }
type Answer<T> = T & { success?: boolean; error?: string; field?: string };

export async function waApi<T>(action: string, extra: Record<string, unknown> = {}): Promise<Answer<T>> {
  try {
    const r = await fetch(`${API_BASE}/api/whatsapp.php`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: sessionToken(), accountId: getActiveAccountId(), action, ...extra }),
    });
    return await r.json() as Answer<T>;
  } catch {
    return { success: false, error: 'Could not reach the server. Check your connection and try again.' } as Answer<T>;
  }
}

const INK = '#0f172a', MUTED = '#64748b', LINE = '#e6e9f0';
const input: React.CSSProperties = { width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '9px 11px', borderRadius: 9, border: `1px solid ${LINE}`, fontSize: 13, color: INK, background: '#fff', fontFamily: 'inherit' };
const label: React.CSSProperties = { display: 'grid', gap: 5, fontSize: 12, fontWeight: 700, color: '#334155', minWidth: 0 };
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 9, border: `1px solid ${LINE}`, background: '#fff', color: INK, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };

export default function WhatsAppCard() {
  const { pipelines } = useApp();
  const readOnly = getSession()?.user?.role === 'client';
  const [cfg, setCfg] = useState<Config | null>(null);
  const [hook, setHook] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [form, setForm] = useState({ phoneNumberId: '', wabaId: '', accessToken: '', appSecret: '', pipelineId: '', stageId: '' });
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; field?: string } | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);

  const load = useCallback(async () => {
    const r = await waApi<{ config: Config | null; webhookUrl: string }>('config_get');
    if (r.success) {
      setCfg(r.config); setHook(r.webhookUrl);
      if (r.config) setForm(f => ({ ...f, phoneNumberId: r.config!.phoneNumberId, wabaId: r.config!.wabaId, pipelineId: r.config!.pipelineId, stageId: r.config!.stageId, accessToken: '', appSecret: '' }));
      if (r.config) { const t = await waApi<{ templates: Template[] }>('templates'); if (t.success) setTemplates(t.templates); }
    } else setMsg({ ok: false, text: r.error || 'Could not load the WhatsApp settings.' });
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (what: string, action: string, extra: Record<string, unknown> = {}, done?: (r: Answer<Record<string, unknown>>) => string) => {
    setBusy(what); setMsg(null);
    const r = await waApi<Record<string, unknown>>(action, extra);
    setBusy('');
    if (!r.success) { setMsg({ ok: false, text: r.error || 'That did not work.', field: r.field }); return; }
    setMsg({ ok: true, text: done ? done(r) : 'Saved.' });
    await load();
  };

  const stages = pipelines.find(p => p.id === form.pipelineId)?.stages ?? [];
  const connected = !!cfg?.verifiedAt;
  const bad = (f: string): React.CSSProperties => (msg && !msg.ok && msg.field === f ? { borderColor: '#dc2626' } : {});
  const copy = (t: string) => { void navigator.clipboard?.writeText(t).catch(() => {}); setMsg({ ok: true, text: 'Copied.' }); };

  return (
    <div data-testid="whatsapp-card" style={{ background: '#fff', borderRadius: 18, border: `1px solid ${LINE}`, boxShadow: '0 1px 2px rgba(16,24,40,0.04)', padding: 'clamp(16px, 3vw, 24px)', display: 'grid', gap: 14, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <MessageCircle size={20} color="#16a34a" />
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: INK }}>WhatsApp Business</h3>
        <span style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: connected ? '#dcfce7' : '#f1f5f9', color: connected ? '#166534' : '#475569' }}>
          {!loaded ? 'Loading…' : connected ? `Connected${cfg?.displayNumber ? ` · ${cfg.displayNumber}` : ''}` : cfg ? 'Saved — not checked with Meta yet' : 'Not connected'}
        </span>
      </div>
      <p style={{ margin: 0, fontSize: 13, color: MUTED, lineHeight: 1.55 }}>
        Uses Meta’s official WhatsApp Business Platform with your own number and Meta app, so messages are billed to your Meta account.
        New messages land in your Inbox and become contacts. Free replies are allowed for 24 hours after a customer writes; after that only templates Meta has approved.
        Anyone who writes STOP or “band karo” is never messaged again.
      </p>

      {cfg && (
        <div style={{ display: 'grid', gap: 8, background: '#f8fafc', borderRadius: 12, padding: 12, fontSize: 12.5 }}>
          <strong style={{ color: INK }}>In your Meta app → WhatsApp → Configuration → Webhook:</strong>
          {[['Callback URL', hook], ['Verify token', cfg.verifyToken]].map(([k, v]) => (
            <div key={k} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', minWidth: 0 }}>
              <span style={{ color: MUTED, minWidth: 90 }}>{k}</span>
              <code style={{ overflowWrap: 'anywhere', minWidth: 0, flex: '1 1 200px' }}>{v}</code>
              <button type="button" style={btn} onClick={() => copy(v)} aria-label={`Copy the ${k.toLowerCase()}`}><Copy size={13} /></button>
            </div>
          ))}
          <span style={{ color: MUTED }}>Then subscribe the webhook to <b>messages</b>.</span>
        </div>
      )}

      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))' }}>
        <label style={label}>Phone number ID *
          <input data-field="wa.phoneNumberId" inputMode="numeric" value={form.phoneNumberId} disabled={readOnly} onChange={e => setForm(f => ({ ...f, phoneNumberId: e.target.value }))} style={{ ...input, ...bad('wa.phoneNumberId') }} placeholder="From WhatsApp Manager → API setup" />
        </label>
        <label style={label}>WhatsApp Business Account ID
          <input data-field="wa.wabaId" inputMode="numeric" value={form.wabaId} disabled={readOnly} onChange={e => setForm(f => ({ ...f, wabaId: e.target.value }))} style={{ ...input, ...bad('wa.wabaId') }} placeholder="Needed to read your templates" />
        </label>
        <label style={label}>Access token *
          <input data-field="wa.accessToken" type="password" autoComplete="off" value={form.accessToken} disabled={readOnly} onChange={e => setForm(f => ({ ...f, accessToken: e.target.value }))} style={{ ...input, ...bad('wa.accessToken') }} placeholder={cfg?.hasToken ? 'Saved — leave blank to keep it' : 'A permanent System User token'} />
        </label>
        <label style={label}>App secret *
          <input data-field="wa.appSecret" type="password" autoComplete="off" value={form.appSecret} disabled={readOnly} onChange={e => setForm(f => ({ ...f, appSecret: e.target.value }))} style={{ ...input, ...bad('wa.appSecret') }} placeholder={cfg?.hasSecret ? 'Saved — leave blank to keep it' : 'Meta app → App settings → Basic'} />
        </label>
        <label style={label}>New enquiries become a deal in
          <select value={form.pipelineId} disabled={readOnly} onChange={e => setForm(f => ({ ...f, pipelineId: e.target.value, stageId: '' }))} style={input}>
            <option value="">No deal — contact only</option>
            {pipelines.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {form.pipelineId && (
          <label style={label}>On the stage
            <select value={form.stageId} disabled={readOnly} onChange={e => setForm(f => ({ ...f, stageId: e.target.value }))} style={input}>
              <option value="">Choose a stage</option>
              {stages.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
      </div>

      {msg && <div role={msg.ok ? 'status' : 'alert'} style={{ fontSize: 13, fontWeight: 600, color: msg.ok ? '#15803d' : '#b91c1c' }}>{msg.text}</div>}

      {!readOnly && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" disabled={!!busy} style={{ ...btn, background: '#17191c', color: '#fff', border: 'none' }}
            onClick={() => void run('save', 'config_save', { ...form, stageId: form.pipelineId ? form.stageId : '' }, r => r.verified ? 'Saved.' : 'Saved. Now press Check with Meta.')}>
            {busy === 'save' && <Loader size={14} className="spin" />} Save
          </button>
          {cfg && (
            <button type="button" disabled={!!busy} style={btn} onClick={() => void run('check', 'check', {}, r => `Connected to ${String(r.displayNumber || 'your number')}${r.name ? ` (${String(r.name)})` : ''}.`)}>
              {busy === 'check' ? <Loader size={14} className="spin" /> : <CheckCircle2 size={14} />} Check with Meta
            </button>
          )}
          {cfg && (
            <button type="button" disabled={!!busy} style={btn} onClick={() => void run('sync', 'templates_sync', {}, r => `${String(r.count)} template${r.count === 1 ? '' : 's'} read from Meta.`)}>
              {busy === 'sync' ? <Loader size={14} className="spin" /> : <RefreshCw size={14} />} Sync templates
            </button>
          )}
        </div>
      )}

      {connected && <WhatsAppCalling readOnly={readOnly} templates={templates.filter(t => t.status === 'APPROVED')} />}

      {templates.length > 0 && (
        <div style={{ display: 'grid', gap: 6 }}>
          <strong style={{ fontSize: 13, color: INK }}>Templates</strong>
          {templates.map(t => (
            <div key={`${t.name}:${t.language}`} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline', fontSize: 12.5, borderTop: `1px solid ${LINE}`, paddingTop: 6 }}>
              <code>{t.name}</code><span style={{ color: MUTED }}>{t.language} · {t.category.toLowerCase()}</span>
              <span style={{ fontWeight: 700, color: t.status === 'APPROVED' ? '#15803d' : '#b45309' }}>{t.status.toLowerCase()}</span>
              <span style={{ color: MUTED, flexBasis: '100%', overflowWrap: 'anywhere' }}>{t.body}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── WhatsApp calls answered by the AI voice agent (worker/src/routes/whatsappCalls.ts) ── */

interface Calling { enabled: boolean; enabledAt: string; agentId: string; sipDomain: string; agents: { id: string; name: string; status: string }[]; twilioConnected: boolean; businessNumber: string }

function WhatsAppCalling({ readOnly, templates }: { readOnly: boolean; templates: Template[] }) {
  const [c, setC] = useState<Calling | null>(null);
  const [agentId, setAgentId] = useState('');
  const [to, setTo] = useState('');
  const [tpl, setTpl] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; field?: string } | null>(null);
  const load = useCallback(async () => {
    const r = await waApi<Calling>('calling_get');
    if (r.success) { setC(r); setAgentId(a => a || r.agentId || (r.agents[0]?.id ?? '')); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const run = async (what: string, action: string, extra: Record<string, unknown>) => {
    setBusy(what); setMsg(null);
    const r = await waApi<{ message?: string }>(action, extra);
    setBusy('');
    setMsg(r.success ? { ok: true, text: r.message || 'Done.' } : { ok: false, text: r.error || 'That did not work.', field: r.field });
    if (r.success) void load();
  };
  if (!c) return null;
  const bad = (f: string): React.CSSProperties => (msg && !msg.ok && msg.field === f ? { borderColor: '#dc2626' } : {});
  const [tName, tLang] = tpl.split('|');

  return (
    <div style={{ display: 'grid', gap: 10, borderTop: `1px solid ${LINE}`, paddingTop: 14 }}>
      <strong style={{ fontSize: 14, color: INK }}>WhatsApp calls answered by your AI voice agent</strong>
      <p style={{ margin: 0, fontSize: 12.5, color: MUTED, lineHeight: 1.55 }}>
        Clients tap Call in WhatsApp and your voice agent answers in Urdu or English, puts them through to a person when they ask, and the call is logged on their contact and deal.
        The call reaches the AI through your Twilio account (a secure SIP domain this sets up); calls clients start are free on WhatsApp’s side. Meta requires a messaging limit of at least 2,000 a day on the number.
      </p>
      <div role="status" style={{ fontSize: 12.5, fontWeight: 700, color: c.enabled ? '#15803d' : '#475569' }}>
        {c.enabled ? `On since ${new Date(c.enabledAt).toLocaleString()} — answered by ${c.agents.find(a => a.id === c.agentId)?.name ?? 'a removed agent'}. Not yet tried on a real call: make a test call from your own WhatsApp.` : !c.twilioConnected ? 'Off. Connect Twilio first (Settings → Email & SMS).' : 'Off.'}
      </div>
      {!readOnly && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
          <label style={{ ...label, flex: '1 1 200px' }}>Voice agent that answers
            <select data-field="wa.callAgent" value={agentId} onChange={e => setAgentId(e.target.value)} style={{ ...input, ...bad('wa.callAgent') }}>
              {!c.agents.length && <option value="">Make one in Customer Support → Voice</option>}
              {c.agents.map(a => <option key={a.id} value={a.id}>{a.name}{a.status === 'live' ? '' : ` (${a.status})`}</option>)}
            </select>
          </label>
          <button type="button" disabled={!!busy || !agentId} style={{ ...btn, background: '#17191c', color: '#fff', border: 'none' }} onClick={() => void run('enable', 'calling_enable', { voiceAgentId: agentId })}>
            {busy === 'enable' && <Loader size={14} className="spin" />} {c.enabled ? 'Update' : 'Answer WhatsApp calls'}
          </button>
          {c.enabled && <button type="button" disabled={!!busy} style={btn} onClick={() => { if (window.confirm('Stop answering WhatsApp calls with the AI? Calling is switched off at Meta.')) void run('disable', 'calling_disable', {}); }}>Switch off</button>}
        </div>
      )}
      {!readOnly && c.enabled && (
        <div style={{ display: 'grid', gap: 8, background: '#f8fafc', borderRadius: 12, padding: 12 }}>
          <strong style={{ fontSize: 13, color: INK }}>Call a client on WhatsApp</strong>
          <span style={{ fontSize: 12, color: MUTED }}>WhatsApp lets a business call only after the client allows it. Ask first (one request a day, two a week); when they tap Allow, press Call.</span>
          <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))' }}>
            <label style={label}>Their WhatsApp number
              <input data-field="wa.callTo" value={to} onChange={e => setTo(e.target.value)} style={{ ...input, ...bad('wa.callTo') }} placeholder="+92 300 1234567" inputMode="tel" />
            </label>
            <label style={label}>Ask with (outside 24 hours)
              <select data-field="wa.callTemplate" value={tpl} onChange={e => setTpl(e.target.value)} style={input}>
                <option value="">A message (only within 24 hours of their last message)</option>
                {templates.map(t => <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>{t.name} ({t.language})</option>)}
              </select>
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" disabled={!!busy || !to} style={btn} onClick={() => void run('ask', 'call_permission_ask', { to, ...(tName ? { name: tName, language: tLang } : {}) })}>{busy === 'ask' && <Loader size={14} className="spin" />} Ask permission to call</button>
            <button type="button" disabled={!!busy || !to} style={btn} onClick={() => void run('call', 'call', { to })}>{busy === 'call' && <Loader size={14} className="spin" />} Call on WhatsApp</button>
          </div>
        </div>
      )}
      {msg && <div role={msg.ok ? 'status' : 'alert'} style={{ fontSize: 13, fontWeight: 600, color: msg.ok ? '#15803d' : '#b91c1c' }}>{msg.text}</div>}
    </div>
  );
}
