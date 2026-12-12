/**
 * The two questions a new account is asked once its sign-in code is accepted
 * (owner's request E1, 2026-12-11): what kind of business, and what first —
 * with their name and the business's name on the same screen.
 *
 * The name is here because a code-only or Google sign-up had none, and the app
 * greeted "Hi aiautomationapp+audit1205!" (build-4 audit). The business type
 * and goals decide which modules the menus start with
 * (services/businessSetup.ts); nothing is installed or removed, and Settings →
 * Features changes it later. Skip keeps today's app and is never asked again.
 *
 * Who is asked: somebody who has just made an account on the sign-up form in
 * this browser (LoginScreen `markNewSignup`), signed in as a single business's
 * own login (not a client login, not the install owner) whose workspace is a
 * few days old and has no answer yet.
 * The answer syncs with the workspace, so a second device is not asked again.
 * Not while the sign-up's own next step is open (the site plan wizard, the
 * AppSumo page) — it waits for the next screen.
 */
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Check, Sparkles } from 'lucide-react';
import { getSession } from '../../services/auth';
import { activeAccount, getActiveAccountId, updateSubAccount } from '../../services/tenancy';
import { isWhiteLabelHost } from '../../services/hosts';
import { accountName } from '../../services/greetingName';
import { useApp } from '../../context/AppContext';
import { recordIndustry } from '../../services/industrySetup';
import {
  BUSINESS_TYPES, GOALS, MAX_GOALS, defaultHidden, loadBusinessSetup, saveBusinessSetup, bookingDefaultsFor,
  askBusinessPending, clearAskBusiness,
  type BusinessType, type Goal,
} from '../../services/businessSetup';
import { featureReady } from '../../services/features';

const NEW_FOR_DAYS = 3;
const INK = '#17191c';

function shouldAsk(pathname: string, search: string): boolean {
  const u = getSession()?.user;
  if (!u || u.role !== 'agency' || !u.accountId) return false;
  if (!askBusinessPending() || isWhiteLabelHost()) return false;
  if (loadBusinessSetup()) { clearAskBusiness(); return false; }
  if (pathname.endsWith('/appsumo') || (pathname.endsWith('/autopilot') && /[?&](new|plan)=/.test(search))) return false;
  const acct = activeAccount();
  if (!acct || acct.id !== u.accountId) return false;
  const made = Date.parse(acct.createdAt || '');
  return Number.isFinite(made) && Date.now() - made < NEW_FOR_DAYS * 86_400_000;
}

export default function BusinessSetup() {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open && shouldAsk(location.pathname, location.search)) setOpen(true);
  }, [location.pathname, location.search, open]);
  if (!open) return null;
  return <SetupDialog onDone={() => setOpen(false)} />;
}

function SetupDialog({ onDone }: { onDone: () => void }) {
  const acct = activeAccount();
  const { schedule, updateSchedule } = useApp();
  /* The password form asks for a full name; a code or Google sign-up may
     have none, or only the address's first part (accountName says which). */
  const given = (() => { const n = accountName(); return n && n !== (acct?.businessName ?? '').trim() ? n : ''; })();
  const [first, setFirst] = useState(() => given.split(/\s+/)[0] ?? '');
  const [last, setLast] = useState(() => given.split(/\s+/).slice(1).join(' '));
  const [biz, setBiz] = useState(() => (acct?.businessName ?? '').trim());
  const [type, setType] = useState<BusinessType | ''>('');
  const [goals, setGoals] = useState<Goal[]>([]);
  const [error, setError] = useState<{ field: string; message: string } | null>(null);

  const toggleGoal = (g: Goal) => setGoals(cur => cur.includes(g) ? cur.filter(x => x !== g)
    : cur.length >= MAX_GOALS ? [...cur.slice(1), g] : [...cur, g]);

  const skip = () => {
    clearAskBusiness();
    saveBusinessSetup({ businessType: '', goals: [], hidden: [], skipped: true, at: new Date().toISOString() });
    onDone();
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!first.trim()) { setError({ field: 'setup.firstName', message: 'Type your first name — it is how the app and your emails greet you.' }); return; }
    if (!type) { setError({ field: 'setup.businessType', message: 'Choose the kind of business, or press Skip to see everything.' }); return; }
    const firstName = first.trim().slice(0, 60);
    const lastName = last.trim().slice(0, 60);
    const businessName = biz.trim().slice(0, 120);
    /* Settings → Profile reads crm_profile, and greetingName/accountName read
       it first, so the name typed here is the one shown everywhere. */
    try {
      const prev = JSON.parse(localStorage.getItem('crm_profile') || 'null') as Record<string, unknown> | null;
      localStorage.setItem('crm_profile', JSON.stringify({ ...(prev ?? {}), firstName, lastName, ...(businessName ? { company: businessName } : {}) }));
    } catch { /* storage off */ }
    const id = getActiveAccountId();
    /* The industry is written as words, not the id: Protron reads it into
       its greeting ("…Rivera Plumbing — home services"). One the site's
       ?industry= link already recorded (HVAC, roofing…) is more exact. */
    const words = type === 'other' ? '' : (BUSINESS_TYPES.find(t => t.id === type)?.label ?? '').toLowerCase();
    if (id) updateSubAccount(id, {
      contactName: `${firstName} ${lastName}`.trim(),
      ...(words && !(acct?.industry ?? '').trim() ? { industry: words } : {}),
      ...(businessName ? { businessName } : {}),
    });
    saveBusinessSetup({ businessType: type, goals, hidden: defaultHidden(type, goals), at: new Date().toISOString() });
    /* The booking page starts as this business would offer it (a plumber's
       free estimate at the house) — only while it is still the stock one. */
    const booking = bookingDefaultsFor(type, schedule);
    if (booking) updateSchedule(booking);
    /* A type with an industry snapshot is recorded for the owner to install. */
    if (type === 'construction') void recordIndustry('construction');
    clearAskBusiness();
    onDone();
  };

  const label: React.CSSProperties = { display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 };
  const inp: React.CSSProperties = { width: '100%', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 10, fontSize: 14, color: INK, background: '#fff', boxSizing: 'border-box', outline: 'none' };
  const bad = (f: string): React.CSSProperties => (error?.field === f ? { borderColor: '#dc2626' } : {});
  const chip = (on: boolean): React.CSSProperties => ({
    textAlign: 'left', padding: '10px 12px', borderRadius: 12, cursor: 'pointer', minWidth: 0,
    border: `1.5px solid ${on ? INK : '#e2e8f0'}`, background: on ? '#f1f2f4' : '#fff', color: INK,
  });

  return (
    <div style={{ position: 'fixed', inset: 0, right: 'var(--pt-dock-w, 0px)', zIndex: 1200, background: 'rgba(15,23,42,0.55)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <form role="dialog" aria-modal="true" aria-labelledby="bs-title" data-testid="business-setup" onSubmit={save}
        style={{ background: '#fff', borderRadius: 18, width: 600, maxWidth: '100%', maxHeight: 'calc(100vh - 24px)', overflowY: 'auto', boxSizing: 'border-box', padding: 'clamp(18px, 5vw, 28px)', boxShadow: '0 24px 48px -12px rgba(16,24,40,0.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#5b46e5', fontSize: 12, fontWeight: 700 }}><Sparkles size={14} /> One quick step</div>
        <h2 id="bs-title" style={{ margin: '6px 0 4px', fontSize: 20, fontWeight: 800, color: INK, letterSpacing: '-0.01em' }}>Tell us about your business</h2>
        <p style={{ margin: '0 0 18px', fontSize: 13, color: '#64748b', lineHeight: 1.5 }}>We will show the features you need first. Everything else stays one switch away in Settings → Features.</p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(160px, 100%), 1fr))', gap: 12 }}>
          <div>
            <label style={label} htmlFor="bs-first">First name *</label>
            <input id="bs-first" data-field="setup.firstName" autoComplete="given-name" autoFocus value={first}
              aria-invalid={error?.field === 'setup.firstName' || undefined}
              onChange={e => { setFirst(e.target.value); if (error?.field === 'setup.firstName') setError(null); }} style={{ ...inp, ...bad('setup.firstName') }} />
          </div>
          <div>
            <label style={label} htmlFor="bs-last">Last name</label>
            <input id="bs-last" data-field="setup.lastName" autoComplete="family-name" value={last} onChange={e => setLast(e.target.value)} style={inp} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={label} htmlFor="bs-biz">Business name</label>
            <input id="bs-biz" data-field="setup.businessName" autoComplete="organization" value={biz} placeholder="e.g. Smith Plumbing" onChange={e => setBiz(e.target.value)} style={inp} />
          </div>
        </div>

        <fieldset data-field="setup.businessType" style={{ border: 0, padding: 0, margin: '18px 0 0', minWidth: 0 }}>
          <legend style={{ ...label, marginBottom: 8 }}>What kind of business? *</legend>
          <div role="radiogroup" aria-label="What kind of business?" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(170px, 100%), 1fr))', gap: 8 }}>
            {BUSINESS_TYPES.filter(t => t.id !== 'construction' || featureReady('construction')).map(t => (
              <button key={t.id} type="button" role="radio" aria-checked={type === t.id} data-testid={`setup-type-${t.id}`}
                onClick={() => { setType(t.id); if (error?.field === 'setup.businessType') setError(null); }} style={chip(type === t.id)}>
                <b style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>{type === t.id && <Check size={13} />}{t.label}</b>
                <small style={{ display: 'block', fontSize: 11.5, color: '#64748b', marginTop: 2, lineHeight: 1.35 }}>{t.hint}</small>
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset data-field="setup.goals" style={{ border: 0, padding: 0, margin: '18px 0 0', minWidth: 0 }}>
          <legend style={{ ...label, marginBottom: 8 }}>What first? <span style={{ fontWeight: 500, color: '#64748b' }}>Up to two</span></legend>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {GOALS.map(g => {
              const on = goals.includes(g.id);
              return (
                <button key={g.id} type="button" aria-pressed={on} data-testid={`setup-goal-${g.id}`} onClick={() => toggleGoal(g.id)}
                  style={{ ...chip(on), borderRadius: 999, padding: '8px 14px', fontSize: 13, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {on && <Check size={13} />}{g.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        {error && <p role="alert" style={{ margin: '16px 0 0', fontSize: 12.5, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '8px 10px' }}>{error.message}</p>}

        <div style={{ display: 'flex', gap: 10, marginTop: 22, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" onClick={skip} data-testid="setup-skip"
            style={{ padding: '10px 16px', border: '1px solid #e2e8f0', borderRadius: 10, fontSize: 13, fontWeight: 600, background: '#fff', color: '#334155', cursor: 'pointer' }}>Skip — show everything</button>
          <button type="submit" data-testid="setup-save"
            style={{ padding: '10px 18px', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 700, background: INK, color: '#fff', cursor: 'pointer' }}>Continue</button>
        </div>
      </form>
    </div>
  );
}
