/**
 * One staff member's page: what they are doing, their drafts (each waits for
 * the owner's OK, and an approved one is saved as a draft in its module where
 * the module keeps drafts), talking to them by text or voice, their working
 * hours and allowance, overtime when the hours run out, and — for the account
 * owner — pause, fire (at the period end), swap role, and who they report to.
 * A manager takes goals and hands them out as tasks.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Clock, Copy, ExternalLink, Loader, Volume2, VolumeX, X } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  OVERTIME_PACKS, STAFF_ROLES, STAFF_WORK_MINUTES, STATUS_LABEL, TASK_LABEL, addOnPrice, dateOnly, formatAddOn, hoursLeft, officeCall, payBill, staffRole, workspaceName,
  type Message, type OfficeState, type Staff, type Task,
} from '../../services/office';
import VoiceControl from '../Autopilot/voice/VoiceControl';
import { browserSpeaker } from '../../services/protron/voice';
import { BAD, LINE, MUTED, OK, WARN, box, btn, chip, input, primary } from '../Construction/ui';
import { Meter } from './OfficePage';

export default function StaffPanel({ st, staff: s, onClose, reload }: { st: OfficeState; staff: Staff; onClose(): void; reload: () => Promise<void> }) {
  const r = staffRole(s.role);
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [msgs, setMsgs] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [say, setSay] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; field?: string } | null>(null);
  const isMgr = s.role === 'manager';
  const managers = st.staff.filter(x => x.role === 'manager' && x.id !== s.id && !['interview', 'leaving'].includes(x.status));
  const team = st.staff.filter(x => x.managerId === s.id && x.status !== 'interview');
  const [params] = useSearchParams();
  const hrs = hoursLeft(s);
  const held = tasks.filter(t => t.status === 'overtime').length;
  const otBill = st.bills.find(b => b.kind === 'overtime' && b.lines.some(l => l.ref === s.id));
  const offerOvertime = st.isPayer && st.mode === 'paid' && !s.workHours.unlimited && ['working', 'paused', 'leaving'].includes(s.status)
    && (!!held || !!otBill || params.get('overtime') === '1' || hrs.left < Math.max(2, hrs.of * 0.2));
  const otRef = useRef<HTMLElement | null>(null);
  useEffect(() => { if (params.get('overtime') === '1') otRef.current?.scrollIntoView({ block: 'center' }); }, [params]);
  const [aloud, setAloud] = useState(() => { try { return localStorage.getItem('pc_staff_aloud') === '1'; } catch { return false; } });
  const sayAloud = (on: boolean) => { setAloud(on); if (!on) browserSpeaker.stop(); try { localStorage.setItem('pc_staff_aloud', on ? '1' : '0'); } catch { /* private window */ } };
  useEffect(() => () => browserSpeaker.stop(), []);

  const load = useCallback(async () => {
    const a = await officeCall<{ messages: Message[]; tasks: Task[] }>('messages', { staffId: s.id });
    if (a.success) { setMsgs(a.messages); setTasks(a.tasks); }
  }, [s.id]);
  useEffect(() => { void load(); const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 15_000); return () => clearInterval(t); }, [load]);

  const run = async (action: string, extra: Record<string, unknown>, done?: string) => {
    setBusy(action); setMsg(null);
    const a = await officeCall<Record<string, unknown>>(action, { staffId: s.id, ...extra });
    setBusy('');
    if (!a.success) { setMsg({ ok: false, text: a.error || 'That did not work.', field: a.field }); return false; }
    if (done) setMsg({ ok: true, text: done });
    await Promise.all([load(), reload()]);
    return true;
  };
  const bad = (f: string) => (msg && !msg.ok && msg.field === f ? { borderColor: BAD } : {});
  const talk = async (message: string) => {
    if (!message.trim()) return false;
    setBusy('talk'); setMsg(null);
    const a = await officeCall<{ reply: string }>('talk', { staffId: s.id, message });
    setBusy('');
    if (!a.success) { setMsg({ ok: false, text: a.error || 'That did not work.', field: a.field }); return false; }
    if (aloud && browserSpeaker.supported()) void browserSpeaker.speak(a.reply);
    await load();
    return true;
  };
  const buyOvertime = async (pack: string) => {
    setBusy('overtime'); setMsg(null);
    const a = await officeCall<{ billId: string }>('overtime', { staffId: s.id, pack });
    if (!a.success) { setBusy(''); setMsg({ ok: false, text: a.error || 'That did not work.', field: a.field }); return; }
    await reload();
    const p = await payBill(a.billId);
    setBusy('');
    if (p) setMsg({ ok: false, text: `${p.error} The overtime bill is waiting under Office rent, salaries and caller plan.`, field: p.field });
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={`${s.name}, ${r?.title}`} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.45)', zIndex: 4500, display: 'flex', justifyContent: 'flex-end' }} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ background: '#fff', width: 'min(620px, 100%)', height: '100%', overflow: 'auto', padding: 'clamp(14px, 3vw, 22px)', display: 'grid', gap: 14, alignContent: 'start', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 18, overflowWrap: 'anywhere' }}>{s.name}</h2>
            <div style={{ fontSize: 13, color: MUTED }}>{r?.title} · {workspaceName(s.accountId)} · {s.hours.replace('-', '–')}{s.trial ? ' · trial' : ''}</div>
          </div>
          <span style={chip(s.status === 'working' ? OK : s.status === 'on_leave' ? BAD : WARN)}>{STATUS_LABEL[s.status]}</span>
          <button type="button" style={btn} aria-label="Close" onClick={onClose}><X size={14} /></button>
        </div>
        {s.status === 'leaving' && <div style={{ fontSize: 13, color: WARN }}>Leaves on {dateOnly(s.leavesAt)}, when the paid period ends.</div>}
        {s.status === 'unpaid' && <div style={{ fontSize: 13, color: WARN }}>Starts work when the office bill with their salary is paid.</div>}
        {s.nextRole && <div style={{ fontSize: 13, color: WARN }}>Becomes {staffRole(s.nextRole)?.title} at the period end.</div>}
        {s.workHours.unlimited
          ? <div style={{ fontSize: 12.5, color: MUTED }}><Clock size={12} style={{ verticalAlign: -2 }} /> Unlimited working hours (install owner) — {hrs.used} hours worked this month.</div>
          : <Meter used={hrs.used} of={hrs.of} label={`working hours${s.workHours.extra ? ` (${s.workHours.extra} overtime)` : ''}`} />}
        {r?.allowance.map(a => <Meter key={a.unit} used={s.used[a.unit] ?? 0} of={a.amount} label={a.label} />)}
        {offerOvertime && (
          <section ref={otRef} data-field="overtime.pack" style={{ border: `1px solid ${held ? '#b9472f55' : LINE}`, borderRadius: 12, padding: 12, display: 'grid', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 14 }}>{hrs.left <= 0 ? `${s.name} has used this month's working hours` : `${s.name} has ${hrs.left} working hours left this month`}</h3>
            <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>
              Their salary includes {s.workHours.included} hours a month: a task or goal takes {STAFF_WORK_MINUTES.task} minutes, a message {STAFF_WORK_MINUTES.talk}. {held ? `${held} task${held === 1 ? ' waits' : 's wait'} for hours. ` : ''}
              Add overtime for the rest of this month? It is a one-off charge, never renewed; the waiting work starts as soon as it is paid. Otherwise their hours start again on the 1st.
            </p>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {OVERTIME_PACKS.map(p => (
                <button key={p.id} type="button" style={btn} disabled={!!busy} onClick={() => void buyOvertime(p.id)}>
                  {busy === 'overtime' ? <Loader size={13} className="spin" /> : <Clock size={13} />} +{p.hours} hours — {formatAddOn(addOnPrice(p, st.office.currency), st.office.currency)}
                </button>
              ))}
            </div>
            {otBill && <div style={{ fontSize: 12.5, color: WARN }}>An overtime bill for {formatAddOn(otBill.amount, otBill.currency)} is waiting to be paid. Choosing again replaces it.</div>}
          </section>
        )}
        {isMgr && <div style={{ fontSize: 13, color: MUTED }}>{team.length ? `Team: ${team.map(t => t.name).join(', ')}.` : 'Nobody reports to them yet — choose them as manager when you hire.'} Sends a summary every morning at 9 AM your time.</div>}

        <section style={{ display: 'grid', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 14 }}>{isMgr ? 'Give them a goal' : 'Give them a task'}</h3>
          <form style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} onSubmit={async e => {
            e.preventDefault();
            if (await run(isMgr ? 'goal' : 'task', isMgr ? { goal: text } : { title: text }, isMgr ? 'Handed out — the team starts within five minutes.' : undefined)) setText('');
          }}>
            <input data-field={isMgr ? 'goal.text' : 'task.title'} style={{ ...input, ...bad(isMgr ? 'goal.text' : 'task.title'), flex: '1 1 240px' }} value={text} onChange={e => setText(e.target.value)}
              placeholder={isMgr ? 'e.g. Get more enquiries from last month’s visitors' : r?.interview} maxLength={isMgr ? 500 : 300} />
            <button type="submit" style={primary} disabled={!!busy || text.trim().length < 4}>{busy === 'task' || busy === 'goal' ? <><Loader size={14} className="spin" /> Working…</> : isMgr ? 'Hand it out' : 'Do it'}</button>
          </form>
          {msg && <div role="status" style={{ fontSize: 13, color: msg.ok ? OK : BAD }}>{msg.text}</div>}
        </section>

        <section style={{ display: 'grid', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 14 }}>Work</h3>
          {!tasks.length && <div style={{ fontSize: 13, color: MUTED }}>No tasks yet.</div>}
          {tasks.map(t => (
            <div key={t.id} style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: 10, display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <b style={{ fontSize: 13.5, flex: '1 1 200px', overflowWrap: 'anywhere' }}>{t.title}</b>
                <span style={chip(t.status === 'waiting' ? '#b9472f' : t.status === 'failed' ? BAD : t.status === 'approved' || t.status === 'done' ? OK : MUTED)}>{TASK_LABEL[t.status]}</span>
              </div>
              <div style={{ fontSize: 11.5, color: MUTED }}>{t.byWhom === 'manager' ? 'From their manager' : 'From you'} · {new Date(t.createdAt).toLocaleString()}</div>
              {t.error && t.status !== 'waiting' && <div style={{ fontSize: 12.5, color: t.status === 'failed' ? BAD : WARN }}>{t.error}</div>}
              {t.placed && (
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5, color: OK }}>
                  <Check size={13} /> {t.placed.label}
                  {t.placed.route && <button type="button" style={{ ...btn, padding: '3px 8px' }} onClick={() => navigate(t.placed!.route)}><ExternalLink size={12} /> Open</button>}
                </div>
              )}
              {t.output?.note && <div style={{ fontSize: 12.5, color: MUTED }}>{t.output.note}</div>}
              {t.output?.items.map((it, i) => (
                <div key={i} style={{ background: '#f8fafc', borderRadius: 10, padding: 10, fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', position: 'relative' }}>
                  {it}
                  <button type="button" style={{ ...btn, padding: '3px 7px', float: 'right', marginLeft: 6 }} aria-label="Copy" onClick={() => void navigator.clipboard?.writeText(it)}><Copy size={12} /></button>
                </div>
              ))}
              {t.status === 'waiting' && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button type="button" style={primary} disabled={!!busy} onClick={() => void run('decide', { taskId: t.id, decision: 'approve' }, r?.id === 'email_marketer' || r?.id === 'social_manager' || r?.id === 'designer' ? 'Approved and saved as a draft in its module. Nothing is sent or posted until you do it there.' : 'Approved. Copy it into place to use it — staff do not send anything themselves.')}><Check size={14} /> Approve</button>
                  <button type="button" style={btn} disabled={!!busy} onClick={() => void run('decide', { taskId: t.id, decision: 'reject' })}>Set aside</button>
                  {r?.module && <button type="button" style={btn} onClick={() => navigate(r.module!.path)}><ExternalLink size={13} /> Open {r.module.label}</button>}
                </div>
              )}
            </div>
          ))}
        </section>

        <section style={{ display: 'grid', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 14 }}>Talk to {s.name}</h3>
          <div style={{ display: 'grid', gap: 6, maxHeight: 260, overflow: 'auto' }}>
            {!msgs.length && <div style={{ fontSize: 13, color: MUTED }}>Ask what they are working on, or what they need.</div>}
            {msgs.map((m, i) => (
              <div key={i} style={{ justifySelf: m.who === 'owner' ? 'end' : 'start', maxWidth: '88%', background: m.who === 'owner' ? '#17191c' : m.kind === 'summary' ? '#fff7ed' : '#f1f5f9', color: m.who === 'owner' ? '#fff' : '#0f172a', borderRadius: 12, padding: '7px 10px', fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {m.kind === 'summary' && <b style={{ display: 'block', fontSize: 11.5 }}>Morning summary</b>}{m.kind === 'ideas' && <b style={{ display: 'block', fontSize: 11.5 }}>Ideas for this week</b>}{m.body}
              </div>
            ))}
          </div>
          <form style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }} onSubmit={async e => { e.preventDefault(); if (await talk(say)) setSay(''); }}>
            <input data-field="talk.message" style={{ ...input, ...bad('talk.message'), flex: '1 1 200px', minWidth: 0 }} value={say} onChange={e => setSay(e.target.value)} placeholder={`Message ${s.name}`} maxLength={600} />
            <button type="submit" style={primary} disabled={!!busy || !say.trim()}>{busy === 'talk' ? '…' : 'Send'}</button>
            {browserSpeaker.supported() && (
              <button type="button" style={btn} aria-pressed={aloud} title={aloud ? 'Stop reading replies aloud' : 'Read replies aloud'} aria-label={aloud ? 'Stop reading replies aloud' : 'Read replies aloud'} onClick={() => sayAloud(!aloud)}>
                {aloud ? <Volume2 size={14} /> : <VolumeX size={14} />}
              </button>
            )}
          </form>
          {/* Speak instead of typing: what was heard is sent as the message (the transcript stays in the talk above). */}
          <VoiceControl compact disabled={!!busy} onResult={v => { const t = v.text.trim(); if (!t) return; if (v.doubtful) { setSay(t); setMsg({ ok: true, text: 'Check what was heard, then press Send.' }); } else void talk(t); }} />
        </section>

        {st.isPayer && (
          <section style={{ display: 'grid', gap: 8, borderTop: `1px solid ${LINE}`, paddingTop: 12 }}>
            <h3 style={{ margin: 0, fontSize: 14 }}>Manage</h3>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {s.status === 'working' && <button type="button" style={btn} disabled={!!busy} onClick={() => void run('pause', {}, 'Paused. Their salary continues until you fire them.')}>Pause</button>}
              {s.status === 'paused' && <button type="button" style={btn} disabled={!!busy} onClick={() => void run('resume', {}, 'Back at work.')}>Resume</button>}
              {s.status === 'leaving'
                ? <button type="button" style={btn} disabled={!!busy} onClick={() => void run('keep', {}, 'They stay.')}>Keep them</button>
                : <button type="button" style={{ ...btn, color: BAD }} disabled={!!busy} onClick={() => { if (window.confirm(`Fire ${s.name}? ${s.paidThrough && !s.trial ? 'They work until the paid period ends; there is no refund.' : 'They leave now.'}`)) void run('fire', {}, 'Done.'); }}>Fire</button>}
            </div>
            {!isMgr && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <label style={{ fontSize: 12.5, display: 'grid', gap: 4, flex: '1 1 200px' }}>Swap role
                  <select data-field="staff.role" style={{ ...input, ...bad('staff.role') }} value={s.nextRole ?? s.role} disabled={!!busy} onChange={e => void run('swap_role', { role: e.target.value }, s.status === 'unpaid' || s.trial || st.mode !== 'paid' ? 'Role changed.' : 'Their new role and salary start at the period end.')}>
                    {STAFF_ROLES.filter(x => x.id !== 'manager').map(x => <option key={x.id} value={x.id}>{x.title}</option>)}
                  </select>
                </label>
                <label style={{ fontSize: 12.5, display: 'grid', gap: 4, flex: '1 1 200px' }}>Reports to
                  <select data-field="staff.manager" style={{ ...input, ...bad('staff.manager') }} value={s.managerId ?? ''} disabled={!!busy} onChange={e => void run('move', { managerId: e.target.value }, 'Moved.')}>
                    <option value="">You directly</option>
                    {managers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </label>
              </div>
            )}
          </section>
        )}
        {s.sample && <details><summary style={{ fontSize: 13, cursor: 'pointer' }}>Their interview sample</summary><div style={{ fontSize: 13, whiteSpace: 'pre-wrap', color: '#334155', marginTop: 6, overflowWrap: 'anywhere' }}>{s.sample}</div></details>}
      </div>
    </div>
  );
}
