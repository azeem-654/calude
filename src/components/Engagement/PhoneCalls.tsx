/**
 * Phone calls: the part of the Voice tab that makes a voice agent ring.
 *
 * Everything here is what the server says is true for this workspace
 * (worker/src/routes/voiceCalls.ts `status`): whether Twilio is connected,
 * whether the install has an AI key that can talk live, which numbers are on
 * the Twilio account and whether each already points here. Nothing is
 * assumed in the browser, and the Twilio credentials never reach it.
 *
 * Held back to the testing site (`phone-calls` in services/features.ts):
 * on the live app this says so instead of offering buttons that work.
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Check, Copy, Loader, Phone, PhoneOff, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { askConfirm } from '../shared/ConfirmDialog';
import { featureReady } from '../../services/features';
import { listOf, phoneCall, phoneConnectNumber, phoneHangup, phoneNumbers, phoneSessions, phoneStatus, phoneVapi } from '../../services/engagement';

const INK = '#0f172a';
const MUTED = '#64748b';
const LINE = '#e6e9f0';
const ACCENT = '#5b46e5';
const BAD = '#b42318';

interface Status {
  twilioConnected?: boolean; aiReady?: boolean; httpsReady?: boolean;
  voiceUrl?: string; statusUrl?: string;
  minutes?: { ok: boolean; left?: number; message?: string };
  /** The install offers Vapi (the owner's key and model are set). */
  vapi?: { ready: boolean; checked: boolean };
}
interface VoiceNumber { sid: string; number: string; friendly: string; voice: boolean; pointsHere: boolean }
interface Session {
  id: string; voiceAgentId: string; direction: string; fromNumber: string; toNumber: string;
  durationSeconds: number; transcript: string; outcome: string; status: string; createdAt: string; channel?: string; provider?: string;
}
interface VoiceAgent { id: string; name: string; phone_number: string; provider: string; status: string; agent_id: string; vapi_assistant_id?: string; vapi_phone_number_id?: string }

export default function PhoneCalls({ rev }: { rev: number }) {
  const { addNotification } = useApp();
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status | null>(null);
  const [agents, setAgents] = useState<VoiceAgent[]>([]);
  const [chosen, setChosen] = useState('');
  const [numbers, setNumbers] = useState<VoiceNumber[] | null>(null);
  const [numbersError, setNumbersError] = useState('');
  const [sid, setSid] = useState('');
  const [to, setTo] = useState('');
  const [callError, setCallError] = useState('');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [busy, setBusy] = useState('');
  const ready = featureReady('phone-calls');

  const load = useCallback(async () => {
    if (!ready) return;
    const [st, va] = await Promise.all([phoneStatus(), listOf('voice_agent')]);
    setStatus(st.success ? st as Status : { twilioConnected: false });
    const list = (va.success ? va.items ?? [] : []) as VoiceAgent[];
    setAgents(list);
    setChosen(c => (list.some(a => a.id === c) ? c : list[0]?.id ?? ''));
    if (st.success && st.twilioConnected) {
      const n = await phoneNumbers();
      setNumbers(n.success ? (n.numbers ?? []) as VoiceNumber[] : []);
      setNumbersError(n.success ? '' : String(n.error ?? 'Twilio would not list the numbers.'));
    }
  }, [ready]);

  const loadSessions = useCallback(async () => {
    if (!ready) return;
    const r = await phoneSessions(chosen);
    setSessions(r.success ? (r.sessions ?? []) as Session[] : []);
  }, [ready, chosen]);

  useEffect(() => { void load(); }, [load, rev]);
  useEffect(() => { void loadSessions(); }, [loadSessions, rev]);

  const agent = agents.find(a => a.id === chosen) ?? null;

  const card: React.CSSProperties = { background: '#fff', border: `1px solid ${LINE}`, borderRadius: 16, padding: 20, display: 'grid', gap: 14, minWidth: 0 };
  const inp: React.CSSProperties = { width: '100%', padding: '9px 11px', border: `1px solid ${LINE}`, borderRadius: 9, fontSize: 13.5, outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit', background: '#fff', minWidth: 0 };
  const lbl: React.CSSProperties = { display: 'block', fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 5 };
  const note = (text: React.ReactNode, tone: 'warn' | 'plain' = 'plain') => (
    <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start', padding: '11px 12px', borderRadius: 11, background: tone === 'warn' ? '#fffbeb' : '#f8fafc', border: `1px solid ${tone === 'warn' ? '#fde68a' : LINE}` }}>
      <AlertTriangle size={15} color={tone === 'warn' ? '#b45309' : MUTED} style={{ flexShrink: 0, marginTop: 1 }} />
      <div style={{ margin: 0, fontSize: 12.5, color: '#475569', lineHeight: 1.6, minWidth: 0 }}>{text}</div>
    </div>
  );

  const header = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <Phone size={16} color={ACCENT} />
      <h3 style={{ fontSize: 16, fontWeight: 800, color: INK, margin: 0, flex: 1 }}>Phone calls</h3>
      {ready && <button type="button" onClick={() => { void load(); void loadSessions(); }} style={smallBtn} aria-label="Refresh phone calls"><RefreshCw size={12} /> Refresh</button>}
    </div>
  );

  if (!ready) {
    return <div style={card}>{header}{note('AI phone calls are being tested and are not switched on for this site yet. Your voice agents are saved and will be ready when they are.')}</div>;
  }
  if (!status) return <div style={card}>{header}<p style={{ fontSize: 13, color: MUTED, margin: 0 }}>Loading…</p></div>;

  if (!status.twilioConnected && !status.vapi?.ready) {
    return (
      <div style={card}>
        {header}
        {note(<>
          Twilio is not connected to this workspace, so a voice agent cannot answer or make calls. Calls use the same Twilio account as your texts: add its Account SID and auth token in{' '}
          <button type="button" onClick={() => navigate('/settings?tab=email-sms')} style={linkBtn}>Settings → Email &amp; SMS</button>, then come back here.
        </>, 'warn')}
      </div>
    );
  }

  const connect = async () => {
    const n = numbers?.find(x => x.sid === sid);
    if (!agent || !n) return;
    if (!await askConfirm({
      title: `Answer ${n.number} with “${agent.name}”?`,
      message: `This changes ${n.number} in your Twilio account: its incoming calls will come to this voice agent instead of wherever they go now. Texts to the number are not affected.`,
      confirmLabel: 'Use this number',
    })) return;
    setBusy('connect');
    const r = await phoneConnectNumber(agent.id, n.sid);
    setBusy('');
    if (!r.success) { addNotification(String(r.error ?? 'Twilio would not change the number.'), 'error'); return; }
    addNotification(String(r.message ?? 'Number connected.'), 'success');
    await load();
  };

  const ring = async () => {
    if (!agent) return;
    setCallError('');
    setBusy('call');
    const r = await phoneCall(agent.id, to.trim());
    setBusy('');
    if (!r.success) { setCallError(String(r.error ?? 'The call could not be placed.')); return; }
    addNotification(String(r.message ?? 'Calling…'), 'success');
    setTimeout(() => { void loadSessions(); }, 4000);
  };

  const hangup = async (id: string) => {
    const r = await phoneHangup(id);
    if (!r.success) addNotification(String(r.error ?? 'Could not end the call.'), 'error');
    void loadSessions();
  };

  const copy = (text: string) => {
    void navigator.clipboard.writeText(text)
      .then(() => addNotification('Copied.', 'success'))
      .catch(() => addNotification('Could not copy — select it from the box instead.', 'error'));
  };

  const voiceNumbers = (numbers ?? []).filter(n => n.voice);
  const current = agent ? (numbers ?? []).find(n => n.number === agent.phone_number) : undefined;

  return (
    <div style={card}>
      {header}
      <p style={{ fontSize: 13, color: MUTED, margin: 0, lineHeight: 1.6, maxWidth: '72ch' }}>
        Your voice agent answers a number on your Twilio account and can ring people for you. Twilio bills its call charges to your Twilio account; the AI’s time counts against your plan’s phone minutes.
      </p>

      {!status.aiReady && note(`This install has no AI key that can hold a live spoken conversation (a Google AI key), so calls through Twilio would not be answered. Callers hear a short apology and nothing is dialled until one is added.${status.vapi?.ready ? ' Agents on Vapi are not affected.' : ''}`, 'warn')}
      {!status.httpsReady && note('This address is not https, so Twilio cannot reach it. Calls only work on the real site.', 'warn')}
      {status.minutes && !status.minutes.ok && note(status.minutes.message ?? 'This month’s phone minutes are used.', 'warn')}
      {status.minutes?.ok && typeof status.minutes.left === 'number' && status.minutes.left >= 0 && (
        <p style={{ fontSize: 12, color: MUTED, margin: 0 }}>{status.minutes.left.toLocaleString()} phone minutes left this month.</p>
      )}

      {agents.length === 0 ? (
        <p style={{ fontSize: 13, color: MUTED, margin: 0 }}>Make a voice agent above first.</p>
      ) : (
        <>
          <label style={{ display: 'block' }}>
            <span style={lbl}>Voice agent</span>
            <select style={inp} value={chosen} onChange={e => setChosen(e.target.value)}>
              {agents.map(a => <option key={a.id} value={a.id}>{a.name}{a.status === 'live' ? '' : ' (draft — will not answer calls)'}</option>)}
            </select>
          </label>

          {agent && !status.twilioConnected && note(<>Twilio is not connected, so this agent can use Vapi only (below). To answer your own number, add Twilio in{' '}
            <button type="button" onClick={() => navigate('/settings?tab=email-sms')} style={linkBtn}>Settings → Email &amp; SMS</button>.</>)}
          {agent && status.twilioConnected && (
            <div style={{ display: 'grid', gap: 10 }}>
              <span style={lbl}>Its number</span>
              <p style={{ fontSize: 13, color: INK, margin: 0, lineHeight: 1.6 }}>
                {agent.provider === 'vapi'
                  ? <>On Vapi{agent.phone_number ? <>, answering <strong>{agent.phone_number}</strong></> : ''} — see Vapi below. Choosing a Twilio number here moves it back to Twilio.</>
                  : agent.phone_number && agent.provider === 'twilio'
                  ? <>Answers <strong>{agent.phone_number}</strong>{current ? (current.pointsHere ? ' — Twilio sends its calls here.' : ' — but Twilio sends its calls somewhere else. Use it again below.') : ' — not found on your Twilio account.'}</>
                  : 'No number yet. Choose one of your Twilio numbers.'}
              </p>
              {numbersError ? note(numbersError, 'warn') : numbers === null ? (
                <p style={{ fontSize: 12, color: MUTED, margin: 0 }}>Reading your Twilio numbers…</p>
              ) : voiceNumbers.length === 0 ? (
                note(<>Your Twilio account has no number that takes voice calls. Buy one in the Twilio console (Phone Numbers → Buy a number, tick <em>Voice</em>), then press Refresh.</>, 'warn')
              ) : (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <select style={{ ...inp, flex: '1 1 220px', width: 'auto' }} value={sid} onChange={e => setSid(e.target.value)} data-field="voiceNumber" aria-label="Twilio number">
                    <option value="">Choose a number…</option>
                    {voiceNumbers.map(n => <option key={n.sid} value={n.sid}>{n.number}{n.friendly && n.friendly !== n.number ? ` — ${n.friendly}` : ''}{n.pointsHere ? ' (points here)' : ''}</option>)}
                  </select>
                  <button type="button" onClick={() => void connect()} disabled={!sid || busy === 'connect'} style={{ ...smallBtn, background: ACCENT, color: '#fff', border: 'none', padding: '9px 14px' }}>
                    {busy === 'connect' ? <Loader size={12} className="spin" /> : <Check size={12} />} Use this number
                  </button>
                </div>
              )}
              <details style={{ fontSize: 12, color: MUTED, lineHeight: 1.55 }}>
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Or set it in Twilio yourself</summary>
                <p style={{ margin: '6px 0' }}>Twilio console → Phone Numbers → your number → Voice configuration. <em>A call comes in</em>: Webhook, HTTP POST, this address. <em>Call status changes</em>: this second address.</p>
                {[status.voiceUrl ?? '', status.statusUrl ?? ''].map((u, i) => (
                  <span key={i} style={{ display: 'flex', gap: 6, marginTop: 6, minWidth: 0 }}>
                    <input readOnly value={u} onFocus={e => e.currentTarget.select()} aria-label={i ? 'Call status address' : 'Incoming call address'}
                      style={{ ...inp, fontSize: 11.5, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: MUTED, background: '#f8fafc', flex: 1 }} />
                    <button type="button" style={smallBtn} onClick={() => copy(u)} aria-label="Copy address"><Copy size={11} /></button>
                  </span>
                ))}
              </details>

              <span style={{ ...lbl, marginTop: 6 }}>Call me to test</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input style={{ ...inp, flex: '1 1 200px', width: 'auto' }} type="tel" inputMode="tel" placeholder="+15551234567" value={to}
                  onChange={e => { setTo(e.target.value); setCallError(''); }} data-field="callTo" aria-label="Your phone number" />
                <button type="button" onClick={() => void ring()} disabled={!to.trim() || busy === 'call'} style={{ ...smallBtn, background: ACCENT, color: '#fff', border: 'none', padding: '9px 14px' }}>
                  {busy === 'call' ? <Loader size={12} className="spin" /> : <Phone size={12} />} Call me
                </button>
              </div>
              {callError && <span style={{ fontSize: 12, color: BAD, lineHeight: 1.5 }}>{callError}</span>}
              <span style={{ fontSize: 11, color: MUTED, lineHeight: 1.5 }}>Your agent rings this number from its Twilio number and talks to you as it would to a customer. It uses your phone minutes and costs what any Twilio call costs.</span>
            </div>
          )}
        </>
      )}

      {agent && status.vapi?.ready && (
        <VapiSection agent={agent} numbers={voiceNumbers} twilio={!!status.twilioConnected} onChanged={() => { void load(); void loadSessions(); }} />
      )}

      <div style={{ display: 'grid', gap: 8 }}>
        <span style={lbl}>Call log</span>
        {sessions.length === 0 ? (
          <p style={{ fontSize: 13, color: MUTED, margin: 0 }}>No calls yet.</p>
        ) : sessions.map(c => {
          const live = c.status && c.status !== 'ended';
          const other = c.direction === 'outbound' ? c.toNumber : c.fromNumber;
          return (
            <details key={c.id} style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: '10px 12px', minWidth: 0 }}>
              <summary style={{ cursor: 'pointer', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 13, color: INK }}>
                <strong>{c.channel === 'web' ? 'Browser test' : c.direction === 'outbound' ? `To ${other || '—'}` : `From ${other || 'a withheld number'}`}</strong>
                {(c.channel === 'whatsapp' || c.provider === 'vapi') && <span style={{ fontSize: 10.5, fontWeight: 800, color: MUTED }}>{[c.channel === 'whatsapp' && 'WHATSAPP', c.provider === 'vapi' && 'VAPI'].filter(Boolean).join(' · ')}</span>}
                <span style={{ color: MUTED }}>{new Date(c.createdAt).toLocaleString()}</span>
                <span style={{ color: MUTED }}>{c.durationSeconds >= 60 ? `${Math.floor(c.durationSeconds / 60)} min ${c.durationSeconds % 60} s` : `${c.durationSeconds} s`}</span>
                <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '0.04em', color: live ? '#0f7b3d' : MUTED }}>{(live ? c.status : c.outcome || 'ended').toUpperCase()}</span>
                {live && <button type="button" onClick={e => { e.preventDefault(); void hangup(c.id); }} style={{ ...smallBtn, color: BAD }}><PhoneOff size={11} /> End call</button>}
              </summary>
              <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'inherit', fontSize: 12.5, color: '#334155', lineHeight: 1.6, margin: '10px 0 0' }}>
                {c.transcript || (live ? 'The transcript appears when the call ends.' : 'No words were transcribed on this call.')}
              </pre>
            </details>
          );
        })}
      </div>
    </div>
  );
}

/* ── Vapi: the install's second provider (worker/src/routes/vapiWebhook.ts) ── */

function VapiSection({ agent, numbers, twilio, onChanged }: { agent: VoiceAgent; numbers: VoiceNumber[]; twilio: boolean; onChanged: () => void }) {
  const { addNotification } = useApp();
  const [busy, setBusy] = useState('');
  const [sid, setSid] = useState('');
  const [area, setArea] = useState('');
  const [room, setRoom] = useState('');
  const [err, setErr] = useState<{ field: string; text: string } | null>(null);
  const run = async (what: string, action: string, extra: Record<string, unknown> = {}) => {
    setBusy(what); setErr(null);
    const r = await phoneVapi(action, agent.id, extra);
    setBusy('');
    if (!r.success) { setErr({ field: String(r.field ?? ''), text: String(r.error ?? 'Vapi did not do that.') }); return null; }
    if (r.message) addNotification(String(r.message), 'success');
    onChanged();
    return r;
  };
  const prepared = !!agent.vapi_assistant_id;
  const box: React.CSSProperties = { display: 'grid', gap: 10, borderTop: `1px solid ${LINE}`, paddingTop: 14 };
  const inp: React.CSSProperties = { padding: '9px 11px', border: `1px solid ${LINE}`, borderRadius: 9, fontSize: 13.5, fontFamily: 'inherit', background: '#fff', minWidth: 0, boxSizing: 'border-box' };
  const primary: React.CSSProperties = { ...smallBtn, background: ACCENT, color: '#fff', border: 'none', padding: '9px 14px' };
  return (
    <div style={box}>
      <span style={{ fontSize: 13, fontWeight: 800, color: INK }}>Vapi</span>
      <p style={{ fontSize: 12.5, color: MUTED, margin: 0, lineHeight: 1.6 }}>
        Run this agent on Vapi instead of Twilio and Gemini Live: Vapi handles the voice and the call; the agent’s knowledge and rules are the same. Calls are not recorded; transcripts come to the call log. {agent.provider === 'vapi' ? <strong>This agent is on Vapi now.</strong> : 'This agent is on Twilio now.'}
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={primary} disabled={!!busy} onClick={() => void run('sync', 'vapi_sync')}>{busy === 'sync' && <Loader size={12} className="spin" />} {prepared ? 'Update on Vapi' : 'Prepare on Vapi'}</button>
        {prepared && <button type="button" style={smallBtn} disabled={!!busy} onClick={async () => { setRoom(''); const r = await run('web', 'web_test'); if (r?.url) setRoom(String(r.url)); }}>{busy === 'web' ? <Loader size={12} className="spin" /> : <Phone size={12} />} Talk to it in your browser</button>}
        {agent.provider === 'vapi' && <button type="button" style={smallBtn} disabled={!!busy} onClick={() => void run('back', 'vapi_use_twilio')}>Move back to Twilio</button>}
      </div>
      {room && <span style={{ fontSize: 12.5, color: INK }}>Your test call is ready: <a href={room} target="_blank" rel="noreferrer" style={{ fontWeight: 700, color: ACCENT }}>open it and allow the microphone</a>. It counts against your phone minutes.</span>}
      {prepared && twilio && numbers.length > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select data-field="vapiNumber" style={{ ...inp, flex: '1 1 220px' }} value={sid} onChange={e => setSid(e.target.value)} aria-label="Twilio number for Vapi">
            <option value="">Answer one of your Twilio numbers on Vapi…</option>
            {numbers.map(n => <option key={n.sid} value={n.sid}>{n.number}</option>)}
          </select>
          <button type="button" style={smallBtn} disabled={!sid || !!busy} onClick={async () => {
            const n = numbers.find(x => x.sid === sid);
            if (!n || !await askConfirm({ title: `Answer ${n.number} on Vapi?`, message: `Vapi takes over ${n.number} in your Twilio account: its calls go to Vapi and this agent there. Calls out use it too. Choose it under "Its number" later to bring it back here.`, confirmLabel: 'Move it to Vapi' })) return;
            void run('import', 'vapi_import_number', { sid });
          }}>{busy === 'import' && <Loader size={12} className="spin" />} Use on Vapi</button>
        </div>
      )}
      {prepared && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input data-field="vapiArea" style={{ ...inp, width: 110 }} inputMode="numeric" maxLength={3} placeholder="Area code" value={area} onChange={e => setArea(e.target.value)} aria-label="US area code" />
          <button type="button" style={smallBtn} disabled={!area || !!busy} onClick={() => void run('free', 'vapi_free_number', { areaCode: area })}>{busy === 'free' && <Loader size={12} className="spin" />} Free US test number</button>
          <span style={{ fontSize: 11, color: MUTED }}>US only, answers calls only, a few per Vapi account.</span>
        </div>
      )}
      {err && <span role="alert" style={{ fontSize: 12, color: BAD, lineHeight: 1.5 }}>{err.text}</span>}
    </div>
  );
}

const smallBtn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 11px',
  border: `1px solid ${LINE}`, borderRadius: 8, background: '#fff',
  color: INK, fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
};
const linkBtn: React.CSSProperties = {
  border: 'none', background: 'none', color: INK, fontWeight: 700, cursor: 'pointer', padding: 0,
  fontSize: 'inherit', textDecoration: 'underline', textUnderlineOffset: 2, fontFamily: 'inherit',
};
