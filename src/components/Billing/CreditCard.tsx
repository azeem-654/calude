/**
 * Credit on Plan & billing: what pay as you go has left, the free start, the
 * daily budget, buying more, and where it went. On Agency and Agency Plus the
 * same card is about extra AI emails only.
 *
 * Everything said about eligibility and refusals is the server's own sentence
 * (worker/src/routes/credit.ts); every price is the plan table's. In the
 * incubator as `payg`: while that is off this is never drawn.
 */
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Coins, Loader } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CREDIT, FREE_START, creditMoney, meterOf } from '../../services/allowances';
import { canBuyPlans } from '../../services/nativeApp';
import { buyCredit, claimFree, setDailyBudget, startPayg, type Answer, type CreditStatus, type HistoryRow } from '../../services/credit';

const INK = '#17191c';
const MUTED = '#6b7280';
const LINE = '#e6e9f0';
const CARD: React.CSSProperties = { background: '#fff', borderRadius: 18, padding: 'clamp(18px, 4vw, 28px)', marginBottom: 18 };
const button = (primary: boolean, off = false): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, padding: '10px 18px', borderRadius: 12, fontSize: 14, fontWeight: 700,
  border: `1px solid ${INK}`, background: primary ? INK : '#fff', color: primary ? '#c8f24d' : INK, cursor: off ? 'default' : 'pointer', opacity: off ? 0.5 : 1,
});

function Failed({ text }: { text: string }) {
  return (
    <div role="alert" style={{ marginTop: 12, display: 'flex', alignItems: 'flex-start', gap: 8, background: '#fee2e2', color: '#991b1b', padding: '10px 14px', borderRadius: 10, fontSize: 13, lineHeight: 1.5 }}>
      <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} /> {text}
    </div>
  );
}

/** Where credit went, in a customer's words. */
const WHAT: Record<string, [string, string]> = {
  email: ['AI email sent', 'AI emails sent'], ai_emails: ['extra AI email', 'extra AI emails'],
};
function line(h: HistoryRow): string {
  if (h.kind === 'free') return 'Free credit';
  if (h.kind === 'gift') return 'Credit from Protected Central';
  if (h.kind === 'purchase') return 'Credit added';
  if (h.kind === 'reversal') return 'Payment refunded';
  const [one, many] = WHAT[h.what] ?? (() => { const m = meterOf(h.what); return m ? [m.one, `${m.one}s`] : ['item', 'items']; })();
  if (h.kind === 'back') return `Given back: ${h.n} ${h.what === 'email' ? `AI email${h.n === 1 ? '' : 's'} not delivered` : `${h.n === 1 ? one : many} not made`}`;
  /* An extra-emails row is one campaign, not one email. */
  return h.what === 'ai_emails' ? 'Extra AI emails' : `${h.n.toLocaleString('en-US')} ${h.n === 1 ? one : many}`;
}

/** The plan card that starts it, beside the monthly plans. */
export function PaygPlanCard({ onStarted }: { onStarted: (c: CreditStatus) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function start() {
    setBusy(true); setError('');
    const r = await startPayg();
    setBusy(false);
    if (r.success && r.credit) onStarted(r.credit); else setError(r.error || 'That did not work. Try again in a moment.');
  }
  return (
    <div data-plan="payg" style={{ background: '#fff', border: `2px solid ${INK}`, borderRadius: 16, padding: 18, display: 'grid', gap: 10, alignContent: 'start' }}>
      <div style={{ fontWeight: 800, color: INK }}>Pay as you go</div>
      <div style={{ fontSize: 26, fontWeight: 800, color: INK }}>{creditMoney(CREDIT.email)}<small style={{ fontSize: 13, color: MUTED, fontWeight: 600 }}>/email sent</small></div>
      <div style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.45 }}>No monthly fee. For one business that wants customers.</div>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 6, fontSize: 13, color: '#3f4247' }}>
        {[`${creditMoney(FREE_START.credits)} of free credit once your mailbox is connected`, 'Finding businesses is free, up to 2,000 a month', 'You set the most it may spend in a day'].map(f => (
          <li key={f} style={{ display: 'flex', gap: 7 }}><CheckCircle2 size={14} color="#047857" style={{ flexShrink: 0, marginTop: 2 }} /> {f}</li>
        ))}
      </ul>
      <button type="button" disabled={busy} onClick={() => void start()} style={{ ...button(true, busy), marginTop: 4 }}>
        {busy ? <Loader size={15} className="spin" /> : 'Start pay as you go'}
      </button>
      {error && <Failed text={error} />}
    </div>
  );
}

export default function CreditCard({ credit, onChange }: { credit: CreditStatus; onChange: (c: CreditStatus) => void }) {
  const { wallet: w, onPayg } = credit;
  const [busy, setBusy] = useState('');
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const [saved, setSaved] = useState('');
  const [budget, setBudget] = useState(String(w.setBudget / 100));
  const back = new URLSearchParams(window.location.search).get('credit');

  async function run(name: string, f: () => Promise<Answer<{ credit: CreditStatus }>>, done = '') {
    setBusy(name); setError(null); setSaved('');
    const r = await f();
    setBusy('');
    if (r.success && r.credit) { onChange(r.credit); setSaved(done); } else setError({ text: r.error || 'That did not work. Try again in a moment.', field: r.field });
  }
  async function buy(pack: number) {
    setBusy(`buy${pack}`); setError(null); setSaved('');
    const r = await buyCredit(pack);
    if (r.success && r.url) { window.location.href = r.url; return; }
    setBusy(''); setError({ text: r.error || 'The payment page could not be opened.' });
  }

  const emails = Math.floor(Math.max(0, w.balance) / CREDIT.email);
  const until = w.freeUntil ? new Date(w.freeUntil).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) : '';

  return (
    <section aria-labelledby="credit-h" data-credit-card style={CARD}>
      <h2 id="credit-h" style={{ margin: 0, fontSize: 17, fontWeight: 800, color: INK, display: 'flex', alignItems: 'center', gap: 8 }}>
        <Coins size={18} strokeWidth={2.4} /> Credit
      </h2>
      {!onPayg && <p style={{ color: MUTED, fontSize: 13.5, lineHeight: 1.55, margin: '8px 0 0' }}>
        Only for AI-written emails past your plan’s monthly number: {creditMoney(CREDIT.email)} each. Without credit they wait for next month, and nothing is charged.
      </p>}

      {back === 'paid' && <p role="status" style={{ margin: '12px 0 0', background: '#d1fae5', color: '#065f46', borderRadius: 10, padding: '10px 14px', fontSize: 13.5, lineHeight: 1.5 }}>
        Thank you. Your credit appears here as soon as the payment company confirms it, usually within a minute. Refresh the page to check.
      </p>}

      <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(min(190px, 100%), 1fr))', margin: '16px 0 0' }}>
        <div data-credit-balance>
          <div style={{ fontSize: 12.5, color: MUTED }}>You have</div>
          <div style={{ fontSize: 30, fontWeight: 800, color: w.balance <= 0 && w.state !== 'none' ? '#b91c1c' : INK, fontVariantNumeric: 'tabular-nums' }}>{creditMoney(w.balance)}</div>
          <div style={{ fontSize: 12.5, color: MUTED }}>about {emails.toLocaleString('en-US')} AI email{emails === 1 ? '' : 's'}</div>
        </div>
        <div>
          <div style={{ fontSize: 12.5, color: MUTED }}>Spent today</div>
          <div style={{ fontSize: 30, fontWeight: 800, color: INK, fontVariantNumeric: 'tabular-nums' }}>{creditMoney(w.spentToday)}</div>
          <div style={{ fontSize: 12.5, color: MUTED }}>{w.budget ? `of ${creditMoney(w.budget)} allowed a day` : 'nothing yet'}</div>
        </div>
      </div>

      {w.state === 'free' && <p style={{ color: MUTED, fontSize: 13, lineHeight: 1.55, margin: '12px 0 0' }}>
        Free credit can be used until {until}, up to {creditMoney(FREE_START.perDay)} a day. Add credit and both limits go: your own daily budget applies, and what is left stays yours.
      </p>}
      {w.state === 'over' && <p style={{ color: '#92400e', fontSize: 13, lineHeight: 1.55, margin: '12px 0 0' }}>
        {w.freeUntil ? 'Your free days are over. Add credit to carry on; what is left of the free credit comes back with it.' : 'Nothing can be spent until you have credit.'}
      </p>}

      {onPayg && !credit.free.given && credit.isPayer && (
        <div data-free-start style={{ marginTop: 16, border: `1px solid ${LINE}`, borderRadius: 14, padding: 16 }}>
          <div style={{ fontWeight: 800, color: INK, fontSize: 14.5 }}>{creditMoney(FREE_START.credits)} of free credit</div>
          <p style={{ color: MUTED, fontSize: 13, lineHeight: 1.55, margin: '4px 0 12px' }}>
            {credit.free.ready ? `Your mailbox is connected, so it is yours: about ${(FREE_START.credits / CREDIT.email).toLocaleString('en-US')} emails, for ${FREE_START.days} days.` : credit.free.why}
          </p>
          {credit.free.ready
            ? <button type="button" disabled={!!busy} onClick={() => void run('free', claimFree, `${creditMoney(FREE_START.credits)} added.`)} style={button(true, !!busy)}>{busy === 'free' ? <Loader size={15} className="spin" /> : `Get ${creditMoney(FREE_START.credits)} free`}</button>
            : credit.free.need === 'mailbox' ? <Link to="/settings?tab=email-sms" style={{ ...button(true), textDecoration: 'none' }}>Connect my mailbox</Link> : null}
        </div>
      )}

      {credit.isPayer && canBuyPlans() && (
        <div style={{ marginTop: 18 }}>
          <div style={{ fontWeight: 800, color: INK, fontSize: 14.5 }}>Add credit</div>
          <p style={{ color: MUTED, fontSize: 13, lineHeight: 1.55, margin: '4px 0 10px' }}>Paid once, in US dollars. Your card is never charged again by itself.</p>
          <div data-field="credit.pack" style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))' }}>
            {CREDIT.packs.map(p => (
              <button key={p} type="button" data-pack={p} disabled={!!busy || !credit.buy.ok} onClick={() => void buy(p)} style={button(false, !!busy || !credit.buy.ok)}>
                {busy === `buy${p}` ? <Loader size={15} className="spin" /> : creditMoney(p)}
              </button>
            ))}
          </div>
          {!credit.buy.ok && <p role="status" style={{ color: '#92400e', fontSize: 13, lineHeight: 1.55, margin: '10px 0 0' }}>{credit.buy.why}</p>}
        </div>
      )}

      {credit.isPayer && (
        <form style={{ marginTop: 18 }} onSubmit={e => { e.preventDefault(); void run('budget', () => setDailyBudget(Number(budget)), 'Daily budget saved.'); }} noValidate>
          <label htmlFor="credit-budget" style={{ fontWeight: 800, color: INK, fontSize: 14.5 }}>Daily budget</label>
          <p style={{ color: MUTED, fontSize: 13, lineHeight: 1.55, margin: '4px 0 10px' }}>The most a day may spend, in US dollars. Past it, emails wait for the next day.</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: `1px solid ${error?.field === 'credit.budget' ? '#b91c1c' : '#cfd4dc'}`, borderRadius: 12, padding: '0 12px', minHeight: 44 }}>
              <span aria-hidden="true" style={{ color: MUTED }}>$</span>
              <input id="credit-budget" data-field="credit.budget" inputMode="numeric" value={budget} onChange={e => setBudget(e.target.value)}
                style={{ width: 70, border: 'none', outline: 'none', fontSize: 16, fontFamily: 'inherit', background: 'transparent' }} />
            </span>
            <button type="submit" disabled={!!busy} style={button(false, !!busy)}>{busy === 'budget' ? <Loader size={15} className="spin" /> : 'Save'}</button>
          </div>
        </form>
      )}

      {saved && <p role="status" style={{ color: '#065f46', fontSize: 13.5, fontWeight: 700, margin: '12px 0 0' }}>{saved}</p>}
      {error && <Failed text={error.text} />}

      {credit.history.length > 0 && (
        <details style={{ marginTop: 18 }} data-credit-history>
          <summary style={{ cursor: 'pointer', fontWeight: 700, color: INK, fontSize: 13.5, minHeight: 32, display: 'flex', alignItems: 'center', gap: 6 }}>The last 30 days <ChevronDown size={15} aria-hidden="true" /></summary>
          <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'grid', gap: 6, fontSize: 13, color: '#3f4247' }}>
            {credit.history.map(h => (
              <li key={`${h.day}${h.kind}${h.what}`} style={{ display: 'flex', gap: 10, justifyContent: 'space-between', borderTop: `1px solid ${LINE}`, paddingTop: 6 }}>
                <span style={{ minWidth: 0 }}><span style={{ color: MUTED }}>{new Date(`${h.day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</span> {line(h)}</span>
                <span style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: h.credits > 0 ? '#047857' : INK }}>{h.credits > 0 ? '+' : ''}{creditMoney(h.credits)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
