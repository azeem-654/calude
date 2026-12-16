/**
 * Hiring (docs/office-mode/SPEC.md, Hiring flow): the catalogue, the new
 * hire's details, a short interview — one sample task in the workspace's own
 * brand, before paying — then hire. On a paid plan the salary joins the one
 * monthly bill, prorated; in the trial and for the install owner it is free.
 */
import { useState } from 'react';
import { ArrowLeft, Loader, X } from 'lucide-react';
import {
  LOOKS, ROLE_COLOR, STAFF_ROLES, addOnPrice, formatAddOn, officeCall, staffRole, workspaceName,
  type OfficeState, type StaffRoleId,
} from '../../services/office';
import { getActiveAccountId } from '../../services/tenancy';
import { BAD, LINE, MUTED, box, btn, grid, input, label, primary } from '../Construction/ui';

export default function HireWizard({ st, onClose, onDone }: { st: OfficeState; onClose(): void; onDone(): void }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [role, setRole] = useState<StaffRoleId | null>(null);
  const active = getActiveAccountId() ?? '';
  const spaces = [...new Set([active, ...st.workspaces].filter(Boolean))];
  const managers = st.staff.filter(s => s.role === 'manager' && !['interview', 'leaving'].includes(s.status));
  const [f, setF] = useState({ name: '', look: 0, desk: -1, workspaceId: active, from: '09:00', to: '17:00', managerId: managers[0]?.id ?? '' });
  const [msg, setMsg] = useState<{ text: string; field?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sample, setSample] = useState<{ staffId: string; text: string } | null>(null);
  const cur = st.office.currency;
  const r = role ? staffRole(role) : undefined;
  const bad = (k: string) => (msg?.field === k ? { borderColor: BAD } : {});
  const free = st.mode === 'trial' || st.mode === 'owner';

  const interview = async () => {
    if (!role) return;
    setBusy(true); setMsg(null);
    const a = await officeCall<{ staffId: string; sample: string }>('interview', {
      role, name: f.name, look: f.look, desk: f.desk, workspaceId: f.workspaceId, hours: `${f.from}-${f.to}`,
      managerId: role === 'manager' ? '' : f.managerId,
    });
    setBusy(false);
    if (!a.success) { setMsg({ text: a.error || 'The interview did not happen.', field: a.field }); setStep(a.field === 'hire.role' ? 1 : 2); return; }
    setSample({ staffId: a.staffId, text: a.sample }); setStep(3);
  };
  const hire = async () => {
    if (!sample) return;
    setBusy(true); setMsg(null);
    const a = await officeCall('hire', { staffId: sample.staffId, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    setBusy(false);
    if (!a.success) { setMsg({ text: a.error || 'Could not hire them.', field: a.field }); if (a.field === 'hire.role') setStep(1); else if (a.field) setStep(2); return; }
    onDone();
  };
  const discard = async () => { if (sample) await officeCall('discard', { staffId: sample.staffId }); setSample(null); setStep(2); };

  const desks = [0, 1, 2, 3];
  const taken = new Set(st.staff.filter(s => s.accountId === f.workspaceId && !['interview'].includes(s.status)).map(s => s.desk));

  return (
    <div role="dialog" aria-modal="true" aria-label="Hire AI staff" style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.45)', zIndex: 4500, display: 'grid', placeItems: 'center', padding: 12 }}>
      <div style={{ ...box, width: 'min(860px, 100%)', maxHeight: 'calc(100vh - 24px)', overflow: 'auto', display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {step > 1 && <button type="button" style={btn} aria-label="Back" onClick={() => setStep(step === 3 ? 2 : 1)}><ArrowLeft size={14} /></button>}
          <h2 style={{ margin: 0, fontSize: 17, flex: 1 }}>{step === 1 ? 'Hire AI staff' : step === 2 ? `Your new ${r?.title.toLowerCase()}` : `Interview: ${f.name}`}</h2>
          <button type="button" style={btn} aria-label="Close" onClick={onClose}><X size={14} /></button>
        </div>

        {step === 1 && <>
          <p style={{ margin: 0, fontSize: 13, color: MUTED }}>{free ? (st.mode === 'trial' ? 'Free during your trial: one manager and two other staff.' : 'Free for the install owner.') : `A monthly salary each, added to your one office bill (${cur === 'PKR' ? 'PayFast in rupees' : 'card in US dollars'}), prorated for this month.`} They draft; you approve anything that leaves the app.</p>
          {msg && <div role="status" style={{ fontSize: 13, color: BAD }}>{msg.text}</div>}
          <div data-field="hire.role" style={grid(240)}>
            {STAFF_ROLES.map(x => (
              <button key={x.id} type="button" onClick={() => { setRole(x.id); setF(v => ({ ...v, name: v.name || '' })); setStep(2); setMsg(null); }}
                style={{ ...box, textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 6, font: 'inherit', color: 'inherit', borderColor: role === x.id ? '#17191c' : LINE }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span aria-hidden style={{ width: 10, height: 10, borderRadius: 99, background: ROLE_COLOR[x.id] }} />
                  <b style={{ fontSize: 14 }}>{x.title}</b>
                  <span style={{ marginLeft: 'auto', fontWeight: 800, fontSize: 13.5 }}>{free ? 'Free' : `${formatAddOn(addOnPrice(x, cur), cur)}/mo`}</span>
                </div>
                <div style={{ fontSize: 12.5 }}>{x.does}</div>
                <div style={{ fontSize: 12, color: MUTED }}>{x.oversees ? `Oversees up to ${x.oversees} staff.` : `Each month: ${x.allowance.map(a => `${a.amount.toLocaleString('en-US')} ${a.label}`).join(', ')}.`}</div>
                <div style={{ fontSize: 12, color: MUTED }}>Sample of work: {x.interview}</div>
              </button>
            ))}
          </div>
        </>}

        {step === 2 && r && <>
          <div style={grid(220)}>
            <label style={label}>Name<input data-field="hire.name" style={{ ...input, ...bad('hire.name') }} value={f.name} maxLength={40} placeholder="What they are called in your office" onChange={e => setF({ ...f, name: e.target.value })} /></label>
            <label style={label}>Look<select data-field="hire.look" style={input} value={f.look} onChange={e => setF({ ...f, look: Number(e.target.value) })}>{LOOKS.map((l, i) => <option key={l} value={i}>{l}</option>)}</select></label>
            <label style={label}>Works for<select data-field="hire.workspace" style={{ ...input, ...bad('hire.workspace') }} value={f.workspaceId} onChange={e => setF({ ...f, workspaceId: e.target.value })}>{spaces.map(id => <option key={id} value={id}>{workspaceName(id)}</option>)}</select></label>
            {r.id !== 'manager' && r.id !== 'receptionist' && (
              <label style={label}>Desk on the team floor<select data-field="hire.desk" style={input} value={f.desk} onChange={e => setF({ ...f, desk: Number(e.target.value) })}>
                <option value={-1}>Any free desk</option>
                {desks.map(d => <option key={d} value={d} disabled={taken.has(d)}>Desk {d + 1}{taken.has(d) ? ' (taken)' : ''}</option>)}
              </select></label>
            )}
            <label style={label}>Working hours
              <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input data-field="hire.hours" type="time" style={{ ...input, ...bad('hire.hours') }} value={f.from} onChange={e => setF({ ...f, from: e.target.value })} aria-label="From" />
                <span style={{ color: MUTED }}>to</span>
                <input type="time" style={{ ...input, ...bad('hire.hours') }} value={f.to} onChange={e => setF({ ...f, to: e.target.value })} aria-label="To" />
              </span>
            </label>
            {r.id !== 'manager' && (
              <label style={label}>Reports to<select data-field="hire.manager" style={{ ...input, ...bad('hire.manager') }} value={f.managerId} onChange={e => setF({ ...f, managerId: e.target.value })}>
                <option value="">You directly</option>
                {managers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select></label>
            )}
          </div>
          {msg && <div role="status" style={{ fontSize: 13, color: BAD }}>{msg.text}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" style={primary} disabled={busy} onClick={() => void interview()}>{busy ? <><Loader size={14} className="spin" /> Interviewing…</> : 'Interview them'}</button>
            <span style={{ fontSize: 12.5, color: MUTED }}>They do one sample task in your brand first: {r.interview.toLowerCase()} Uses one AI credit.</span>
          </div>
        </>}

        {step === 3 && r && sample && <>
          <p style={{ margin: 0, fontSize: 13, color: MUTED }}>{f.name}’s sample, written for {workspaceName(f.workspaceId)}:</p>
          <div style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: 12, whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.5, overflowWrap: 'anywhere' }}>{sample.text}</div>
          {msg && <div role="status" style={{ fontSize: 13, color: BAD }}>{msg.text}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" style={primary} disabled={busy} onClick={() => void hire()}>{busy ? 'Hiring…' : `Hire ${f.name}`}</button>
            <button type="button" style={btn} disabled={busy} onClick={() => void discard()}>Not this one</button>
            <span style={{ fontSize: 12.5, color: MUTED }}>{free ? 'Free.' : `${formatAddOn(addOnPrice(r, cur), cur)} a month, added to your office bill, prorated for this month. They start when it is paid.`}</span>
          </div>
        </>}
      </div>
    </div>
  );
}
