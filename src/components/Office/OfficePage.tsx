/**
 * Office mode and AI staff (docs/claude/office.md) — the page at /office.
 *
 * Two views of the same staff, switched top right: **Office**, the 3D floor
 * (OfficeView, loaded only when chosen), and **Software**, the Team page
 * below — every staff member as a card, the office bill, hiring. Phones and
 * browsers without WebGL start on Software. The choice is remembered per
 * browser (a convenience, never state).
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Building2, CheckCircle2, LayoutGrid, Loader, Plus, UserPlus } from 'lucide-react';
import {
  CALLER_PLANS, FREE_OFFICE, OFFICE_PLANS, OFFICE_TRIAL, ROLE_COLOR, STATUS_LABEL, TASK_LABEL, addOnPrice, callerPlan, dateOnly, formatAddOn,
  hoursLeft, officeCall, officePlan, payBill, staffRole, workspaceName, type Bill, type OfficeCurrency, type OfficeState,
} from '../../services/office';
import { activeBranding, getActiveAccountId } from '../../services/tenancy';
import { getSession } from '../../services/auth';
import { BAD, LINE, MUTED, OK, WARN, box, btn, chip, grid, input, label, primary } from '../Construction/ui';
import HireWizard from './HireWizard';
import StaffPanel from './StaffPanel';

const OfficeView = lazy(() => import('./OfficeView'));
const VIEW_KEY = 'pc_office_view';
const startView = (): 'office' | 'software' => {
  try { const v = localStorage.getItem(VIEW_KEY); if (v === 'office' || v === 'software') return v; } catch { /* private window */ }
  return window.innerWidth >= 760 ? 'office' : 'software';
};

export default function OfficePage() {
  const [params, setParams] = useSearchParams();
  const [st, setSt] = useState<OfficeState | null>(null);
  const [err, setErr] = useState<{ text: string; code?: string } | null>(null);
  const [view, setView] = useState<'office' | 'software'>(startView);
  const [fallback, setFallback] = useState('');
  const [hiring, setHiring] = useState(false);
  const [open, setOpen] = useState<string | null>(params.get('staff') || params.get('talk'));
  const payment = params.get('payment');

  const load = useCallback(async () => {
    const r = await officeCall<OfficeState>('state');
    if (!r.success) { setErr({ text: r.error || 'Could not open your office.', code: r.code }); return; }
    setErr(null); setSt(r);
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 20_000); return () => clearInterval(t); }, [load]);

  const switchTo = (v: 'office' | 'software') => { setView(v); setFallback(''); try { localStorage.setItem(VIEW_KEY, v); } catch { /* private window */ } };
  const brand = useMemo(() => activeBranding().appName, []);
  const ownerName = (getSession()?.user.name ?? '').split(/\s+/)[0] ?? '';
  const onStaff = st?.staff.filter(s => s.status !== 'interview') ?? [];
  const interviews = st?.staff.filter(s => s.status === 'interview') ?? [];
  const staffOpen = st?.staff.find(s => s.id === open) ?? null;

  if (err?.code === 'office_off') {
    return <Shell><section style={box}><h2 style={{ margin: 0, fontSize: 16 }}>Office mode is not switched on here yet</h2><p style={{ color: MUTED, fontSize: 13.5 }}>It is being tested on the testing site first.</p></section></Shell>;
  }

  return (
    <Shell right={
      <div role="group" aria-label="View" style={{ display: 'inline-flex', background: '#f1f5f9', borderRadius: 999, padding: 3, gap: 2 }}>
        {([['office', 'Office', Building2], ['software', 'Software', LayoutGrid]] as const).map(([v, l, I]) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => switchTo(v)}
            style={{ ...btn, border: 'none', borderRadius: 999, background: view === v ? '#17191c' : 'transparent', color: view === v ? '#fff' : '#334155' }}><I size={14} /> {l}</button>
        ))}
      </div>
    }>
      {payment && <Banner tone={payment === 'paid' || payment === 'card' ? 'ok' : payment === 'failed' ? 'bad' : 'warn'} onClose={() => { params.delete('payment'); setParams(params, { replace: true }); }}>
        {payment === 'paid' ? 'PayFast confirmed the payment. Your staff are at work.' : payment === 'card' ? 'Thank you — the bill is marked paid as soon as the card payment is confirmed, usually within a minute.' : payment === 'failed' ? 'The payment did not go through. Nothing was charged; you can try again below.' : 'The payment is still being confirmed. This page updates by itself.'}
      </Banner>}
      {err && <Banner tone="bad">{err.text}</Banner>}
      {!st && !err && <div style={{ color: MUTED, display: 'flex', gap: 8, alignItems: 'center' }}><Loader size={16} className="spin" /> Opening your office…</div>}
      {st && <>
        <ModeNote st={st} />
        {fallback && <Banner tone="warn">{fallback}</Banner>}
        {view === 'office' && !fallback && (
          <Suspense fallback={<div style={{ ...box, minHeight: 420, display: 'grid', placeItems: 'center', color: MUTED }}>Opening your office…</div>}>
            <OfficeView state={st} brand={brand} ownerName={ownerName} activeId={getActiveAccountId()} onOpenStaff={id => setOpen(id)} onChanged={() => void load()}
              onFallback={why => setFallback(why)} />
            <p style={{ fontSize: 12, color: MUTED, margin: '6px 2px 0' }}>Walk with W A S D, the arrow keys or the joystick; drag to look; tap a person or press E to talk. 3D models: characters by Quaternius, furniture by Kenney (CC0).</p>
          </Suspense>
        )}
        <section style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 16, flex: '1 1 auto' }}>Your team</h2>
            {st.isPayer && st.mode !== 'ended' && <button type="button" style={primary} onClick={() => setHiring(true)}><UserPlus size={14} /> Hire</button>}
          </div>
          {!onStaff.length && <div style={{ ...box, color: MUTED, fontSize: 13.5 }}>Nobody works here yet. {st.isPayer ? 'Press Hire to see the roles, interview someone and give them a desk.' : 'The account owner hires staff.'}</div>}
          <div style={grid(250)}>
            {onStaff.map(s => {
              const r = staffRole(s.role);
              return (
                <button key={s.id} type="button" onClick={() => setOpen(s.id)} style={{ ...box, textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 6, font: 'inherit', color: 'inherit' }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
                    <span aria-hidden style={{ width: 10, height: 10, borderRadius: 99, background: ROLE_COLOR[s.role], flex: 'none' }} />
                    <b style={{ fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</b>
                    <span style={{ ...chip(s.status === 'working' ? OK : s.status === 'on_leave' ? BAD : WARN), marginLeft: 'auto' }}>{STATUS_LABEL[s.status]}</span>
                  </div>
                  <div style={{ fontSize: 12.5, color: MUTED }}>{r?.title} · {workspaceName(s.accountId)}{s.trial ? ' · trial' : ''}</div>
                  <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.task ? `${TASK_LABEL[s.task.status]}: ${s.task.title}` : 'No tasks yet'}</div>
                  {!!s.waiting && <span style={chip('#b9472f')}>{s.waiting} to approve</span>}
                  {!s.workHours.unlimited && <Meter used={hoursLeft(s).used} of={hoursLeft(s).of} label="working hours" />}
                  {r?.allowance.map(a => <Meter key={a.unit} used={s.used[a.unit] ?? 0} of={a.amount} label={a.label} />)}
                </button>
              );
            })}
          </div>
          {!!interviews.length && st.isPayer && <p style={{ fontSize: 12.5, color: MUTED, margin: 0 }}>{interviews.length} interview{interviews.length === 1 ? '' : 's'} not hired yet — press Hire to continue.</p>}
        </section>
        <BillCard st={st} reload={load} />
        {st.isInstallOwner && <PlatformPayFast />}
        {st.isInstallOwner && <OfficeWhatsApp />}
      </>}
      {hiring && st && <HireWizard st={st} onClose={() => setHiring(false)} onDone={async () => { setHiring(false); await load(); }} />}
      {staffOpen && st && <StaffPanel st={st} staff={staffOpen} onClose={() => { setOpen(null); params.delete('staff'); params.delete('talk'); setParams(params, { replace: true }); }} reload={load} />}
    </Shell>
  );
}

function Shell({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div style={{ maxWidth: 1180, margin: '0 auto', padding: 'clamp(12px, 3vw, 24px)', display: 'grid', gap: 16, minWidth: 0 }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 'clamp(20px, 3vw, 26px)' }}>Your AI office</h1>
          <p style={{ margin: '4px 0 0', color: MUTED, fontSize: 13.5 }}>AI staff who draft the work in your brand. Nothing leaves the app — no email, post, invoice or call — until you approve it.</p>
        </div>
        {right}
      </header>
      {children}
    </div>
  );
}

function Banner({ tone, children, onClose }: { tone: 'ok' | 'bad' | 'warn'; children: React.ReactNode; onClose?: () => void }) {
  const c = tone === 'ok' ? OK : tone === 'bad' ? BAD : WARN;
  return (
    <div role="status" style={{ ...box, borderColor: `${c}55`, color: c, fontSize: 13.5, fontWeight: 600, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <span style={{ flex: 1, minWidth: 0 }}>{children}</span>
      {onClose && <button type="button" style={{ ...btn, padding: '4px 8px' }} onClick={onClose}>Dismiss</button>}
    </div>
  );
}

export function Meter({ used, of, label: l }: { used: number; of: number; label: string }) {
  const f = Math.min(1, of ? used / of : 0);
  return (
    <div style={{ display: 'grid', gap: 3 }}>
      <div style={{ fontSize: 11.5, color: MUTED }}>{used.toLocaleString('en-US')} of {of.toLocaleString('en-US')} {l} this month</div>
      <div style={{ height: 6, borderRadius: 99, background: '#eef0f4' }}><div style={{ width: `${f * 100}%`, height: '100%', borderRadius: 99, background: f >= 0.9 ? BAD : f >= 0.8 ? WARN : '#64748b' }} /></div>
    </div>
  );
}

function ModeNote({ st }: { st: OfficeState }) {
  if (st.mode === 'trial') return <Banner tone="ok">Your trial includes a free small office ({officePlan(OFFICE_TRIAL.office)?.workspaces} workspaces) with {OFFICE_TRIAL.managers} manager and {OFFICE_TRIAL.staff} other staff. On a paid plan you keep them at their monthly salary.</Banner>;
  if (st.mode === 'ended') return <Banner tone="warn">Your trial has ended, so your AI staff are on leave — nothing is deleted. Choose a plan on Plan &amp; billing to bring them back and hire more.</Banner>;
  if (st.mode === 'owner') return <Banner tone="ok">Install owner: your own office is free and unlimited, and no bill is made for it.</Banner>;
  return null;
}

/* ── The one monthly bill ── */

function BillCard({ st, reload }: { st: OfficeState; reload: () => Promise<void> }) {
  const o = st.office;
  const [msg, setMsg] = useState<{ ok: boolean; text: string; field?: string } | null>(null);
  const [busy, setBusy] = useState('');
  if (st.mode !== 'paid') return null;
  const cur: OfficeCurrency = o.currency;
  const ro = !st.isPayer;
  const run = async (action: string, extra: Record<string, unknown>) => {
    setBusy(action); setMsg(null);
    const r = await officeCall<Record<string, unknown>>(action, extra);
    setBusy('');
    if (!r.success) { setMsg({ ok: false, text: r.error || 'That did not work.', field: r.field }); return null; }
    await reload();
    return r;
  };
  const [wa, setWa] = useState(o.whatsapp);
  useEffect(() => { setWa(o.whatsapp); }, [o.whatsapp]);
  const pay = async (b: Bill) => {
    setBusy('pay'); setMsg(null);
    const p = await payBill(b.id);
    setBusy('');
    if (p) { setMsg({ ok: false, text: p.error, field: p.field }); await reload(); }
  };
  const bad = (f: string) => (msg && !msg.ok && msg.field === f ? { borderColor: BAD } : {});
  const shownOffice = o.wantedOffice || o.officePlan;
  const shownCaller = o.wantedCaller || o.callerPlan;
  const payable = (b: Bill) => (b.currency === 'PKR' ? st.payWith.payfast : st.payWith.card);

  return (
    <section style={{ ...box, display: 'grid', gap: 12 }}>
      <h2 style={{ margin: 0, fontSize: 15 }}>Office rent, salaries and caller plan — one monthly bill</h2>
      <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>
        {o.periodEnd ? `Paid to ${dateOnly(o.periodEnd)}. Renewal invoice 3 days before; unpaid staff go on leave 3 days after (nothing is deleted).` : 'The first month is prorated to the 1st, then bills renew on the 1st.'} Hiring mid-month is charged for the days left; firing and smaller plans take effect at the period end, without refunds. Yearly is ten months’ price.
      </p>
      <div style={grid(200)}>
        <label style={label}>Office
          <select data-field="office.plan" style={{ ...input, ...bad('office.plan') }} disabled={ro || !!busy} value={o.nextOffice ?? shownOffice} onChange={e => void run('set_office', { plan: e.target.value })}>
            <option value="">{FREE_OFFICE.name} — free</option>
            {OFFICE_PLANS.map(p => <option key={p.id} value={p.id}>{p.name} · {p.workspaces} workspaces — {formatAddOn(addOnPrice(p, cur), cur)}/mo</option>)}
          </select>
        </label>
        <label style={label}>Sales caller
          <select data-field="office.caller" style={{ ...input, ...bad('office.caller') }} disabled={ro || !!busy} value={o.nextCaller ?? shownCaller} onChange={e => void run('set_caller', { plan: e.target.value })}>
            <option value="">No caller plan</option>
            {CALLER_PLANS.map(p => <option key={p.id} value={p.id}>{p.name} · {p.minutes.toLocaleString('en-US')} min — {formatAddOn(addOnPrice(p, cur), cur)}/mo</option>)}
          </select>
        </label>
        <label style={label}>Pay in
          <select data-field="office.currency" style={{ ...input, ...bad('office.currency') }} disabled={ro || !!busy} value={cur} onChange={e => void run('set_billing', { currency: e.target.value })}>
            <option value="USD">US dollars — card</option>
            <option value="PKR">Pakistani rupees — PayFast</option>
          </select>
        </label>
        <label style={label}>Billed
          <select data-field="office.interval" style={input} disabled={ro || !!busy} value={o.nextInterval ?? o.interval} onChange={e => void run('set_billing', { interval: e.target.value, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })}>
            <option value="month">Monthly</option>
            <option value="year">Yearly (ten months’ price)</option>
          </select>
        </label>
      </div>
      <div style={{ fontSize: 12.5, color: MUTED }}>
        In force: {officePlan(o.officePlan)?.name ?? FREE_OFFICE.name} · {callerPlan(o.callerPlan)?.name ?? 'no caller plan'} · staff work for {o.workspacesUsed} of {o.workspaceLimit < 0 ? 'unlimited' : o.workspaceLimit} workspace{o.workspaceLimit === 1 ? '' : 's'}.
        {o.nextOffice !== null && ` From ${dateOnly(o.periodEnd)}: ${officePlan(o.nextOffice)?.name ?? FREE_OFFICE.name}.`}
        {o.nextCaller !== null && ` From ${dateOnly(o.periodEnd)}: ${callerPlan(o.nextCaller)?.name ?? 'no caller plan'}.`}
        {callerPlan(o.callerPlan) && ' Call minutes are used by AI phone calls; your carrier (Twilio) bills its own charges.'}
      </div>
      {st.isPayer && (
        <form style={{ display: 'flex', gap: 6, alignItems: 'flex-end', flexWrap: 'wrap' }} onSubmit={async e => { e.preventDefault(); if (await run('set_billing', { whatsapp: wa })) setMsg({ ok: true, text: wa.trim() ? 'Saved. The renewal invoice also comes to this WhatsApp number.' : 'WhatsApp reminders are off.' }); }}>
          <label style={{ ...label, flex: '1 1 220px' }}>Also send the renewal invoice to my WhatsApp
            <input data-field="office.whatsapp" style={{ ...input, ...bad('office.whatsapp') }} inputMode="tel" placeholder="+92 300 1234567 — blank for email only" value={wa} onChange={e => setWa(e.target.value)} />
          </label>
          <button type="submit" style={btn} disabled={!!busy || wa === o.whatsapp}>Save</button>
        </form>
      )}
      {msg && <div role="status" style={{ fontSize: 13, color: msg.ok ? OK : BAD }}>{msg.text}</div>}
      {st.bills.map(b => (
        <div key={b.id} style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: 12, display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
            <b style={{ fontSize: 14 }}>{b.kind === 'renewal' ? 'Next period' : b.kind === 'change' ? 'Changes this period' : b.kind === 'overtime' ? 'Overtime (one-off)' : 'First bill'} · {dateOnly(b.periodStart)} – {dateOnly(b.kind === 'overtime' ? new Date(Date.parse(b.periodEnd) - 1).toISOString() : b.periodEnd)}</b>
            <span style={{ marginLeft: 'auto', fontWeight: 800 }}>{formatAddOn(b.amount, b.currency)}</span>
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {b.lines.map(l => <li key={l.kind + l.ref} style={{ overflowWrap: 'anywhere' }}>{l.label} — {formatAddOn(l.amount, b.currency)}</li>)}
          </ul>
          {st.isPayer && (payable(b)
            ? <button type="button" style={{ ...primary, justifySelf: 'start' }} disabled={!!busy} onClick={() => void pay(b)}>{busy === 'pay' ? 'Opening…' : b.currency === 'PKR' ? 'Pay with PayFast' : 'Pay by card'}</button>
            : <div style={{ fontSize: 12.5, color: WARN }}>{b.currency === 'PKR' ? 'Paying in rupees opens once the owner connects PayFast for office bills. Switch to US dollars to pay by card.' : 'Card payment is not switched on yet: no payment processor is connected.'}</div>)}
        </div>
      ))}
      {!st.bills.length && <div style={{ fontSize: 13, color: MUTED }}><CheckCircle2 size={14} style={{ verticalAlign: -2 }} /> Nothing to pay right now.</div>}
      {!!st.paidBills.length && (
        <details><summary style={{ fontSize: 13, cursor: 'pointer' }}>Paid bills</summary>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12.5, color: MUTED }}>
            {st.paidBills.map(b => <li key={b.id}>{dateOnly(b.paidAt)} · {formatAddOn(b.amount, b.currency)} · {b.paidVia === 'included' ? 'too small to charge — included' : b.paidVia}</li>)}
          </ul>
        </details>
      )}
    </section>
  );
}

/* ── The install owner's PayFast account for office bills ── */

function PlatformPayFast() {
  const [cfg, setCfg] = useState<{ merchantId: string; merchantName: string; mode: 'sandbox' | 'live'; hasKey: boolean; verifiedAt: string } | null>(null);
  const [hook, setHook] = useState('');
  const [form, setForm] = useState({ merchantId: '', merchantName: '', securedKey: '', mode: 'sandbox' as 'sandbox' | 'live' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string; field?: string } | null>(null);
  const [busy, setBusy] = useState('');
  const load = async () => {
    const r = await officeCall<{ config: typeof cfg; callbackUrl: string }>('payfast_get');
    if (!r.success) return;
    setCfg(r.config); setHook(r.callbackUrl);
    if (r.config) setForm({ merchantId: r.config.merchantId, merchantName: r.config.merchantName, securedKey: '', mode: r.config.mode });
  };
  useEffect(() => { void load(); }, []);
  const run = async (action: string, extra: Record<string, unknown>, done: string) => {
    setBusy(action); setMsg(null);
    const r = await officeCall<Record<string, unknown>>(action, extra);
    setBusy('');
    if (!r.success) { setMsg({ ok: false, text: r.error || 'That did not work.', field: r.field }); return; }
    setMsg({ ok: true, text: done }); void load();
  };
  const bad = (f: string) => (msg && !msg.ok && msg.field === f ? { borderColor: BAD } : {});
  return (
    <section style={{ ...box, display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 15 }}>Office bills in rupees — your PayFast account</h2>
      <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>Install owner only. Customers who pay in PKR pay you here, on Protected Central’s own merchant account — never a customer’s. Use the sandbox first; PayFast’s confirmation address is <code style={{ overflowWrap: 'anywhere' }}>{hook}</code>.</p>
      <div style={{ fontSize: 13, color: cfg?.verifiedAt ? (cfg.mode === 'live' ? OK : WARN) : MUTED }}>
        {cfg?.verifiedAt ? `Checked ${new Date(cfg.verifiedAt).toLocaleString()} — ${cfg.mode === 'live' ? 'live: real money' : 'sandbox: test payments only'}.` : cfg ? 'Saved but not checked — customers cannot pay in rupees until it is.' : 'Not connected. Customers can pay office bills by card in US dollars.'}
      </div>
      <div style={grid(200)}>
        <label style={label}>Merchant ID<input data-field="pf.merchantId" style={{ ...input, ...bad('pf.merchantId') }} inputMode="numeric" value={form.merchantId} onChange={e => setForm({ ...form, merchantId: e.target.value })} /></label>
        <label style={label}>Merchant name<input data-field="pf.merchantName" style={{ ...input, ...bad('pf.merchantName') }} value={form.merchantName} onChange={e => setForm({ ...form, merchantName: e.target.value })} /></label>
        <label style={label}>Secured Key<input data-field="pf.securedKey" type="password" autoComplete="off" style={{ ...input, ...bad('pf.securedKey') }} value={form.securedKey} placeholder={cfg?.hasKey ? 'Saved — leave blank to keep it' : 'From the PayFast merchant portal'} onChange={e => setForm({ ...form, securedKey: e.target.value })} /></label>
        <label style={label}>Mode<select data-field="pf.mode" style={{ ...input, ...bad('pf.mode') }} value={form.mode} onChange={e => setForm({ ...form, mode: e.target.value as 'sandbox' | 'live' })}><option value="sandbox">Sandbox (test payments)</option><option value="live">Live (real money)</option></select></label>
      </div>
      {msg && <div role="status" style={{ fontSize: 13, color: msg.ok ? OK : BAD }}>{msg.text}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={primary} disabled={!!busy} onClick={() => void run('payfast_save', form, 'Saved. Press Check with PayFast before customers can pay in rupees.')}><Plus size={14} /> Save</button>
        <button type="button" style={btn} disabled={!!busy || !cfg} onClick={() => void run('payfast_check', {}, 'PayFast accepted the details.')}>{busy === 'payfast_check' ? 'Checking…' : 'Check with PayFast'}</button>
        {cfg && <button type="button" style={btn} disabled={!!busy} onClick={() => void run('payfast_disconnect', {}, 'Disconnected.')}>Disconnect</button>}
      </div>
    </section>
  );
}

/* ── The install owner's WhatsApp for renewal invoices ── */

function OfficeWhatsApp() {
  type Num = { accountId: string; number: string };
  type Tpl = { accountId: string; name: string; language: string; category: string; params: number };
  const [cfg, setCfg] = useState<{ accountId: string; template: string; language: string } | null>(null);
  const [nums, setNums] = useState<Num[]>([]);
  const [tpls, setTpls] = useState<Tpl[]>([]);
  const [pick, setPick] = useState({ waAccountId: '', tpl: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string; field?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const r = await officeCall<{ config: typeof cfg; numbers: Num[]; templates: Tpl[] }>('wa_get');
    if (!r.success) return;
    setCfg(r.config); setNums(r.numbers); setTpls(r.templates);
    setPick({ waAccountId: r.config?.accountId ?? r.numbers[0]?.accountId ?? '', tpl: r.config ? `${r.config.template}|${r.config.language}` : '' });
  };
  useEffect(() => { void load(); }, []);
  const save = async (off = false) => {
    const [template, language] = pick.tpl.split('|');
    setBusy(true); setMsg(null);
    const r = await officeCall<Record<string, unknown>>('wa_save', off ? { waAccountId: '' } : { waAccountId: pick.waAccountId, template, language });
    setBusy(false);
    if (!r.success) { setMsg({ ok: false, text: r.error || 'That did not work.', field: r.field }); return; }
    setMsg({ ok: true, text: off ? 'Turned off. Renewal invoices go by email and in the app.' : 'Saved. Customers who give a WhatsApp number get the renewal invoice there too.' });
    void load();
  };
  const bad = (f: string) => (msg && !msg.ok && msg.field === f ? { borderColor: BAD } : {});
  const usable = tpls.filter(t => t.accountId === pick.waAccountId && t.category !== 'MARKETING');
  return (
    <section style={{ ...box, display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 15 }}>Renewal invoices by WhatsApp — your number</h2>
      <p style={{ margin: 0, fontSize: 12.5, color: MUTED }}>Install owner only. Sent from one of your own workspaces’ WhatsApp numbers to customers who give theirs on the bill card. WhatsApp only allows an approved template for this: a utility template whose values are, in order, the amount, the due date and the link to pay.</p>
      <div style={{ fontSize: 13, color: cfg ? OK : MUTED }}>{cfg ? `On: template “${cfg.template}” (${cfg.language}) from ${nums.find(n => n.accountId === cfg.accountId)?.number ?? 'your number'}.` : 'Off. Renewal invoices go by email and in the app.'}</div>
      {!nums.length
        ? <div style={{ fontSize: 13, color: WARN }}>None of your workspaces has a checked WhatsApp connection yet. Connect one in Settings → Integrations → WhatsApp Business and press Check with Meta.</div>
        : <>
          <div style={grid(220)}>
            <label style={label}>From number
              <select data-field="owa.number" style={{ ...input, ...bad('owa.number') }} value={pick.waAccountId} onChange={e => setPick({ waAccountId: e.target.value, tpl: '' })}>
                {nums.map(n => <option key={n.accountId} value={n.accountId}>{n.number} · {workspaceName(n.accountId)}</option>)}
              </select>
            </label>
            <label style={label}>Template
              <select data-field="owa.template" style={{ ...input, ...bad('owa.template') }} value={pick.tpl} onChange={e => setPick({ ...pick, tpl: e.target.value })}>
                <option value="">Choose an approved utility template</option>
                {usable.map(t => <option key={t.name + t.language} value={`${t.name}|${t.language}`}>{t.name} ({t.language}, {t.params} value{t.params === 1 ? '' : 's'})</option>)}
              </select>
            </label>
          </div>
          {!usable.length && <div style={{ fontSize: 12.5, color: WARN }}>No approved utility template on that number. Create one in WhatsApp Manager, then Sync templates in Settings → Integrations → WhatsApp.</div>}
        </>}
      {msg && <div role="status" style={{ fontSize: 13, color: msg.ok ? OK : BAD }}>{msg.text}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {!!nums.length && <button type="button" style={primary} disabled={busy || !pick.tpl} onClick={() => void save()}><Plus size={14} /> Save</button>}
        {cfg && <button type="button" style={btn} disabled={busy} onClick={() => void save(true)}>Turn off</button>}
      </div>
    </section>
  );
}
