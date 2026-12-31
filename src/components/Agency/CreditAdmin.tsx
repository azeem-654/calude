/**
 * Pay as you go, for the install owner: who is on it, what they bought and
 * spent, credit given by hand, and payments held for a look. On the testing
 * site it also makes a test customer, because sign-up is shut there and the
 * owner's own account is never charged, so there is no other way to see it.
 *
 * In the incubator as `payg`; drawn on Sign-ups & trials only where it is on.
 */
import { useEffect, useState } from 'react';
import { Coins, Loader } from 'lucide-react';
import { FREE_START, creditMoney } from '../../services/allowances';
import { creditOverview, giveCredit, makeTestCustomer, type CreditOverview } from '../../services/credit';

const INK = '#17191c';
const MUTED = '#6b7280';
const LINE = '#e6e9f0';
const BUTTON: React.CSSProperties = { border: `1px solid ${INK}`, borderRadius: 999, padding: '8px 16px', background: INK, color: '#c8f24d', fontWeight: 700, fontSize: 13, cursor: 'pointer' };
const BOX: React.CSSProperties = { minWidth: 0, padding: '7px 10px', border: `1px solid ${LINE}`, borderRadius: 8, fontSize: 13 };

export default function CreditAdmin() {
  const [v, setV] = useState<CreditOverview | null | undefined>(undefined);
  const [email, setEmail] = useState('');
  const [dollars, setDollars] = useState('5');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [login, setLogin] = useState<{ email: string; password: string } | null>(null);
  const load = () => { void creditOverview().then(r => setV(r.success ? r : null)); };
  useEffect(load, []);

  async function give() {
    setBusy('give'); setNote(null);
    const r = await giveCredit(email.trim(), Number(dollars));
    setBusy('');
    if (!r.success) { setNote({ ok: false, text: r.error || 'That did not work.' }); return; }
    setNote({ ok: true, text: `${email.trim()} now has ${creditMoney(r.wallet.balance)} of credit.` });
    load();
  }
  async function make() {
    setBusy('make'); setNote(null);
    const r = await makeTestCustomer();
    setBusy('');
    if (!r.success) { setNote({ ok: false, text: r.error || 'That did not work.' }); return; }
    setLogin({ email: r.email, password: r.password });
  }

  return (
    <section style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 16, padding: 'clamp(14px, 3vw, 22px)' }} aria-labelledby="ca-h" data-credit-admin>
      <h2 id="ca-h" style={{ margin: 0, fontSize: 16, fontWeight: 800, color: INK, display: 'flex', alignItems: 'center', gap: 8 }}><Coins size={16} /> Pay as you go</h2>
      {v === undefined && <p style={{ fontSize: 13, color: MUTED }}><Loader size={13} className="spin" /> Loading…</p>}
      {v === null && <p role="status" style={{ fontSize: 13, color: '#92400e' }}>This could not be read just now.</p>}
      {v && <>
        <p style={{ margin: '6px 0 12px', fontSize: 13, color: MUTED, lineHeight: 1.6 }}>
          {v.freeToday} of today’s {v.freeLimit} free starts given. Each is {creditMoney(FREE_START.credits)}, once per person or business.
        </p>

        {v.testing && (
          <div style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: 14, marginBottom: 14 }} data-test-customer>
            <b style={{ fontSize: 13.5, color: INK }}>Try it as a new customer</b>
            <p style={{ margin: '4px 0 10px', fontSize: 12.5, color: MUTED, lineHeight: 1.55 }}>
              Makes a login on this testing site with nothing given. Sign in with it in a private window, then open Plan &amp; billing.
            </p>
            <button type="button" style={BUTTON} disabled={!!busy} onClick={() => void make()}>{busy === 'make' ? 'Making it…' : 'Make a test customer'}</button>
            {login && <p role="status" style={{ margin: '10px 0 0', fontSize: 13, color: INK, overflowWrap: 'anywhere' }}>
              <b>{login.email}</b><br />Password, shown once: <b>{login.password}</b>
            </p>}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input data-field="credit.email" aria-label="Customer email" placeholder="customer@example.com" value={email} onChange={e => setEmail(e.target.value)} style={{ ...BOX, flex: '1 1 220px' }} />
          <span aria-hidden="true" style={{ fontSize: 13, color: MUTED }}>$</span>
          <input data-field="credit.gift" aria-label="US dollars of credit" inputMode="numeric" value={dollars} onChange={e => setDollars(e.target.value)} style={{ ...BOX, width: 70 }} />
          <button type="button" style={BUTTON} disabled={!email.trim() || !!busy} onClick={() => void give()}>{busy === 'give' ? 'Giving…' : 'Give credit'}</button>
        </div>
        {note && <p role={note.ok ? 'status' : 'alert'} style={{ fontSize: 12.5, margin: '8px 0 0', color: note.ok ? '#065f46' : '#991b1b' }}>{note.text}</p>}

        {v.held.length > 0 && <p role="status" style={{ fontSize: 13, color: '#92400e', lineHeight: 1.55 }}>
          {v.held.length} credit payment{v.held.length === 1 ? '' : 's'} did not match the order, so nothing was added. Check at the payment company: {v.held.map(h => `${h.email} (${creditMoney(h.amountCents)})`).join(', ')}.
        </p>}

        {v.customers.length === 0 ? <p style={{ fontSize: 13, color: MUTED }}>Nobody is on it yet.</p> : (
          <div style={{ overflowX: 'auto', border: `1px solid ${LINE}`, borderRadius: 12, marginTop: 14 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, minWidth: 520 }}>
              <thead><tr style={{ background: '#f7f8fa', color: MUTED, textAlign: 'left' }}>
                {['Customer', 'Has', 'Spent', 'Bought', 'Standing'].map(h => <th key={h} style={{ padding: '8px 10px', fontWeight: 700 }}>{h}</th>)}
              </tr></thead>
              <tbody>{v.customers.map(c => (
                <tr key={c.email} style={{ borderTop: `1px solid ${LINE}` }}>
                  <td style={{ padding: '7px 10px', color: INK, fontWeight: 600, overflowWrap: 'anywhere' }}>{c.email}</td>
                  <td style={{ padding: '7px 10px' }}>{creditMoney(c.balance)}</td>
                  <td style={{ padding: '7px 10px' }}>{creditMoney(c.spent)}</td>
                  <td style={{ padding: '7px 10px' }}>{creditMoney(c.boughtCents)}</td>
                  <td style={{ padding: '7px 10px', color: MUTED }}>{c.paidAt ? 'Has paid' : c.freeUntil ? `Free until ${new Date(c.freeUntil).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'Nothing yet'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </>}
    </section>
  );
}
