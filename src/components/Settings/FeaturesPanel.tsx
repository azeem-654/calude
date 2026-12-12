/**
 * Settings → Features: every module with a switch and one line on what it is
 * for (owner's request E1, 2026-12-11). Off only takes it out of the menus —
 * its address, its data and search all stay (services/businessSetup.ts).
 *
 * The business type is here too, so somebody who skipped the sign-up
 * questions, or answered them wrong, can start from a type's set later —
 * its menus, its word for the people they serve, and (if untouched) its
 * booking page.
 */
import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { NAV_GROUPS, runsClients } from '../Layout/navModel';
import { getSession } from '../../services/auth';
import {
  ALWAYS_SHOWN, BUSINESS_SETUP_EVENT, BUSINESS_TYPES, defaultHidden, loadBusinessSetup, saveBusinessSetup, setHidden, bookingDefaultsFor,
  type BusinessType,
} from '../../services/businessSetup';
import { featureReady } from '../../services/features';
import { useApp } from '../../context/AppContext';

export default function FeaturesPanel({ onSaved }: { onSaved: (msg: string) => void }) {
  const [, setTick] = useState(0);
  const { schedule, updateSchedule } = useApp();
  useEffect(() => {
    const on = () => setTick(n => n + 1);
    window.addEventListener(BUSINESS_SETUP_EVENT, on);
    return () => window.removeEventListener(BUSINESS_SETUP_EVENT, on);
  }, []);
  const setup = loadBusinessSetup();
  const hidden = new Set(setup?.hidden ?? []);
  const u = getSession()?.user;
  const isClient = u?.role === 'client';
  const isOwner = u?.accountId == null && u?.role === 'agency';
  const agencyWork = runsClients(isOwner, u?.accountId);
  /* The same rows the menus could show this login — an owner-only or agency
     screen that is not theirs to see is not theirs to switch. */
  const groups = NAV_GROUPS.map(g => ({
    ...g,
    items: g.items
      .filter(i => !(i.agencyOnly && isClient)).filter(i => !(i.ownerOnly && !isOwner)).filter(i => !(i.forAgencies && !agencyWork))
      .filter(i => !ALWAYS_SHOWN.has(i.path)),
  })).filter(g => g.items.length > 0);
  const [type, setType] = useState<BusinessType | ''>(setup?.businessType ?? '');

  const applyType = () => {
    if (!type) return;
    const goals = setup?.goals ?? [];
    saveBusinessSetup({ businessType: type, goals, hidden: defaultHidden(type, goals), at: new Date().toISOString() });
    /* Same rule as the sign-up questions: the booking page follows only while
       nobody has changed it, so this never overwrites a page they made. */
    const booking = bookingDefaultsFor(type, schedule);
    if (booking) updateSchedule(booking);
    onSaved(`Menus${booking ? ', words and booking page' : ' and words'} set for ${BUSINESS_TYPES.find(t => t.id === type)?.label.toLowerCase() ?? 'your business'}.`);
  };
  const showAll = () => {
    saveBusinessSetup({ ...(setup ?? { businessType: '', goals: [], at: '' }), hidden: [], at: new Date().toISOString() });
    onSaved('Every feature is on the menu.');
  };

  const card: React.CSSProperties = { background: 'white', borderRadius: 18, border: '1px solid #e6e9f0', boxShadow: '0 1px 2px rgba(16,24,40,0.04)', padding: 'clamp(16px, 3vw, 24px)' };
  return (
    <div style={{ display: 'grid', gap: 16 }} data-testid="features-panel">
      <div style={card}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#17191c' }}>Features</h3>
        <p style={{ margin: '6px 0 14px', fontSize: 13, color: '#64748b', lineHeight: 1.5 }}>
          Choose what shows in your menus. Turning a feature off only hides it: nothing is deleted, search still finds it, and opening it from a link turns it back on.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <label htmlFor="feat-type" style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>Kind of business</label>
          <select id="feat-type" data-field="features.businessType" value={type} onChange={e => setType(e.target.value as BusinessType | '')}
            style={{ padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 9, fontSize: 13, background: '#fff', color: '#17191c', minWidth: 0, maxWidth: '100%' }}>
            <option value="">Not chosen</option>
            {BUSINESS_TYPES.filter(t => t.id !== 'construction' || featureReady('construction')).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <button type="button" onClick={applyType} disabled={!type}
            style={{ padding: '8px 12px', border: 'none', borderRadius: 9, fontSize: 12.5, fontWeight: 600, background: type ? '#17191c' : '#cbd5e1', color: '#fff', cursor: type ? 'pointer' : 'default' }}>
            Use its starting set
          </button>
          <button type="button" onClick={showAll} disabled={hidden.size === 0}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', border: '1px solid #e2e8f0', borderRadius: 9, fontSize: 12.5, fontWeight: 600, background: '#fff', color: hidden.size ? '#17191c' : '#94a3b8', cursor: hidden.size ? 'pointer' : 'default' }}>
            <RotateCcw size={13} /> Show everything
          </button>
        </div>
        <p style={{ margin: '10px 0 0', fontSize: 12, color: '#64748b', lineHeight: 1.5 }}>
          The kind of business also sets what Contacts calls the people you serve (patients, clients or customers) and, if you have not changed it yet, your booking page's starting appointment.
        </p>
      </div>

      {groups.map(g => (
        <div key={g.id} style={card}>
          <h4 style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{g.label}</h4>
          {g.items.map(i => {
            const on = !hidden.has(i.path);
            const id = `feat-${i.path.replace(/[^a-z0-9]/gi, '')}`;
            return (
              <div key={i.path} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: '1px solid #f1f5f9' }}>
                <i.icon size={17} color="#475569" style={{ flexShrink: 0 }} aria-hidden="true" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <label htmlFor={id} style={{ display: 'block', fontSize: 13.5, fontWeight: 600, color: '#17191c', cursor: 'pointer' }}>{i.label}</label>
                  <span style={{ display: 'block', fontSize: 12, color: '#64748b', lineHeight: 1.4 }}>{i.desc}</span>
                </div>
                <button id={id} type="button" role="switch" aria-checked={on} aria-label={`${i.label} in the menus`} data-testid={`feature-${i.path.slice(1) || 'home'}`}
                  onClick={() => setHidden(i.path, on)}
                  style={{ flexShrink: 0, width: 42, height: 24, borderRadius: 999, border: 'none', padding: 2, cursor: 'pointer', background: on ? '#16a34a' : '#cbd5e1', display: 'flex', justifyContent: on ? 'flex-end' : 'flex-start', transition: 'background .15s' }}>
                  <span style={{ width: 20, height: 20, borderRadius: '50%', background: '#fff', boxShadow: '0 1px 2px rgba(0,0,0,.25)' }} />
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
