/**
 * Plan & billing — where a customer chooses a plan and pays for it.
 *
 * Every trial customer arrives here from the trial bar's "Choose a plan", so
 * this screen has to offer a choice. It used to show one "current plan" read
 * from this browser's registry (whatever placeholder plan it held, at that
 * plan's price) and a single "Subscribe now" for it — and for a new customer,
 * whose workspace was not in the registry at all, only "No workspace is
 * selected".
 *
 * What it says about the account comes from the server (`myAccount`, the same
 * reader as the trial bar): paid, on trial, ended, or the install owner. The
 * old status came from `stripe-config.php`'s `record`, an action that endpoint
 * never had, so it could only ever say "Not subscribed" — even to somebody who
 * had paid.
 *
 * The processor is never named. The server withholds it from sub-accounts on
 * purpose (billing.ts `config`): a reseller's customers should not learn whose
 * rails the product runs on, and it may not be Stripe at all.
 */
import { canBuyPlans } from '../../services/nativeApp';
import { useState, useEffect } from 'react';
import { CreditCard, CheckCircle2, AlertTriangle, Loader, ExternalLink, ShieldCheck, Clock, Lock } from 'lucide-react';
import { getSession } from '../../services/auth';
import { activeAccount } from '../../services/tenancy';
import { DEFAULT_TABLE, SOLD_PLANS, annualSaving, dollars, featureLines, fetchPlans, type PlanTable } from '../../services/allowances';
import { appHref, siteOrigin } from '../../services/hosts';
import { appsumoStanding, type AppsumoStanding } from '../../services/appsumo';
import UsageCard from './UsageCard';
import CreditCardPanel, { PaygPlanCard } from './CreditCard';
import { creditStatus, type CreditStatus } from '../../services/credit';
import { featureReady } from '../../services/features';
import { refreshAllowances } from '../../services/allowances';
import { billingFor, openBillingPortal, createClientCheckout } from '../../services/billing';
import { fetchOperatorBilling } from '../../services/operatorBilling';
import { myAccount, onMyAccount, type MyAccount } from '../../services/customers';

const INK = '#17191c';
const MUTED = '#8a8f98';
const FAINT = '#b0b4ba';

export default function ClientBilling() {
  const session = getSession();
  const account = activeAccount();
  const accountId = account?.id || session?.user.accountId || '';

  /* undefined while asking; null when the server could not be asked. */
  const [acct, setAcct] = useState<MyAccount | null | undefined>(undefined);
  /* Whether the operator has connected a processor at all. null: unknown, so
     the buttons stay live and the server's own refusal says why. */
  const [payments, setPayments] = useState<boolean | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  /* The packages as the server holds them — the numbers it enforces. */
  const [table, setTable] = useState<PlanTable>(DEFAULT_TABLE);
  const [yearlyAsked, setYearly] = useState(false);
  useEffect(() => { void fetchPlans().then(t => { if (t) setTable(t); }); }, []);
  /* Pay as you go and credit (the incubator's `payg`): null where it is off or could not be read, and the screen is then as it always was. */
  const [credit, setCredit] = useState<CreditStatus | null>(null);
  useEffect(() => {
    if (!featureReady('payg')) return;
    let alive = true;
    void creditStatus().then(r => { if (alive && r.success) setCredit(r.credit); });
    return () => { alive = false; };
  }, []);
  const creditChanged = (c: CreditStatus) => { setCredit(c); refreshAllowances(); void myAccount(true).then(setAcct); };
  /* The switch appears only while a plan on sale has a yearly price (back since 2026-10-29). */
  const offersYearly = SOLD_PLANS(table.plans).some(p => p.annualCents > 0);
  const yearly = yearlyAsked && offersYearly;

  /* "Paid" covers a processor subscription, an AppSumo deal and a plan given by
     hand; only the first has a payment provider's portal to send anyone to. */
  const [deal, setDeal] = useState<AppsumoStanding | null>(null);
  useEffect(() => {
    let alive = true;
    void appsumoStanding().then(s => { if (alive) setDeal(s); });
    void myAccount(true).then(a => { if (alive) setAcct(a); });
    const off = onMyAccount(a => { if (alive) setAcct(a); });
    void fetchOperatorBilling().then(r => { if (alive) setPayments(r.success ? !!r.billing?.connected : null); });
    return () => { alive = false; off(); };
  }, []);

  const trial = acct?.trial;
  const paid = trial?.kind === 'paid';
  const owner = trial?.kind === 'owner';
  const source = deal?.activePlan?.source ?? '';
  const onDeal = paid && source === 'appsumo';
  const given = paid && source === 'manual';
  const payg = !!credit?.onPayg;
  const portal = paid && !onDeal && !given && !payg;
  /* Only meaningful for accounts older than trials, which the server cannot
     yet answer for: a checkout started from this browser and not finished. */
  const awaiting = !trial || trial.kind === 'legacy' ? billingFor(accountId).status === 'checkout_sent' : false;

  async function manage() {
    if (!session) return;
    setBusy('portal'); setError('');
    const res = await openBillingPortal(accountId, session.token);
    setBusy('');
    if (res.ok && res.url) window.location.href = res.url;
    else setError(res.error || 'Could not open the billing portal.');
  }

  async function subscribe(planId: string, planName: string) {
    if (!session || !accountId) return;
    setBusy(planId); setError('');
    const res = await createClientCheckout({
      accountId, token: session.token, planId,
      productName: `${planName} plan${yearly ? ' (yearly)' : ''}${account?.name ? ` — ${account.name}` : ''}`,
      customerEmail: account?.contactEmail || session.user.email,
      interval: yearly ? 'year' : 'month',
    });
    setBusy('');
    if (res.ok && res.url) window.location.href = res.url;
    else setError(res.error || 'Could not start checkout.');
  }

  if (!accountId) {
    return (
      <div style={{ padding: 40, maxWidth: 720, margin: '0 auto' }}>
        <div style={{ background: '#fff', borderRadius: 18, padding: 40, textAlign: 'center', color: MUTED }}>
          No workspace is selected.
        </div>
      </div>
    );
  }

  const status = acct === undefined
    ? { Icon: Loader, label: 'Checking…', color: MUTED, bg: '#f1f2f4', line: '' }
    : owner
      ? { Icon: ShieldCheck, label: 'Install owner', color: '#047857', bg: '#d1fae5', line: 'You run this installation, so this account is never billed. How your customers pay you is set in Settings → Billing.' }
      : payg
        ? { Icon: CheckCircle2, label: 'Pay as you go', color: '#047857', bg: '#d1fae5', line: 'No monthly fee. You pay for what the AI makes and sends, from the credit below.' }
      : onDeal
        ? { Icon: CheckCircle2, label: 'AppSumo lifetime deal', color: '#047857', bg: '#d1fae5', line: `${deal?.tier?.name ?? 'Your AppSumo tier'} — ${deal?.license ? 'activated from your AppSumo account' : `${deal?.codes ?? 0} of ${deal?.max ?? 3} codes redeemed`}. Paid once on AppSumo: nothing to pay here, and it does not renew or expire.` }
      : given && deal?.reviewer
        ? { Icon: CheckCircle2, label: 'AppSumo lifetime deal', color: '#047857', bg: '#d1fae5', line: `${deal.tier?.name ?? 'AppSumo Tier 3'} — a reviewer login, given by Protected Central with the same allowances a buyer with three codes has. Nothing to pay here, and it does not renew or expire. Redeeming a code on /appsumo still works and counts.` }
      : given
        ? { Icon: CheckCircle2, label: 'Plan active', color: '#047857', bg: '#d1fae5', line: 'Your plan was arranged with Protected Central directly, so there is no card or subscription to manage here.' }
      : paid
        ? { Icon: CheckCircle2, label: 'Subscribed', color: '#047857', bg: '#d1fae5', line: 'Your subscription is active. Thank you.' }
        : trial?.kind === 'trial'
          ? { Icon: Clock, label: trial.daysLeft === 1 ? 'Last day of your trial' : `${trial.daysLeft} days left in your trial`, color: '#3f4a1d', bg: '#f3f8e6', line: 'No card needed until you choose a plan. Everything you make during the trial stays yours.' }
          : trial?.kind === 'ended'
            ? { Icon: Lock, label: 'Trial ended', color: '#b91c1c', bg: '#fee2e2', line: 'Choose a plan to switch the AI back on — everything you made is still here.' }
            : awaiting
              ? { Icon: Loader, label: 'Awaiting payment', color: '#b45309', bg: '#fef3c7', line: 'A checkout was started from this browser and has not been confirmed yet.' }
              : { Icon: CreditCard, label: 'Not subscribed', color: MUTED, bg: '#f1f2f4', line: 'Choose a plan below.' };

  return (
    <div style={{ padding: 'clamp(18px, 4vw, 32px) clamp(14px, 4vw, 40px)', maxWidth: 920, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
        <CreditCard size={22} color={INK} strokeWidth={2.4} />
        <h1 style={{ fontSize: 24, fontWeight: 800, color: INK, letterSpacing: '-0.03em', margin: 0 }}>Plan &amp; billing</h1>
      </div>
      <p style={{ color: MUTED, fontSize: 14, margin: '0 0 22px' }}>
        Your plan and payment method{account?.name ? <> for <strong style={{ color: INK }}>{account.name}</strong></> : null}.
      </p>

      <div style={{ background: '#fff', borderRadius: 18, padding: 'clamp(18px, 4vw, 28px)', marginBottom: 18 }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: status.bg, color: status.color, padding: '7px 13px', borderRadius: 999, fontSize: 13, fontWeight: 700 }}>
          <status.Icon size={14} strokeWidth={2.6} className={status.Icon === Loader ? 'spin' : undefined} /> {status.label}
        </div>
        {status.line && <p style={{ color: '#3f4247', fontSize: 14, lineHeight: 1.55, margin: '12px 0 0' }}>{status.line}</p>}

        {onDeal && deal && !deal.license && deal.codes < deal.max && (
          <a href={appHref('/appsumo')} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 16, background: INK, color: '#fff', borderRadius: 12, padding: '12px 20px', fontSize: 14, fontWeight: 700, textDecoration: 'none' }}>
            Redeem another AppSumo code
          </a>
        )}
        {portal && canBuyPlans() && (
          <div style={{ marginTop: 18 }}>
            <p style={{ color: MUTED, fontSize: 13.5, margin: '0 0 14px', lineHeight: 1.5 }}>
              Update your card, download invoices or cancel in the payment provider's secure portal.
            </p>
            <button onClick={manage} disabled={busy === 'portal'}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: INK, color: '#fff', border: 'none', borderRadius: 12, padding: '12px 20px', fontSize: 14, fontWeight: 700, cursor: busy ? 'default' : 'pointer', opacity: busy === 'portal' ? 0.7 : 1 }}>
              {busy === 'portal' ? <Loader size={15} className="spin" /> : <ExternalLink size={15} strokeWidth={2.4} />}
              Manage billing &amp; payment method
            </button>
          </div>
        )}
      </div>

      {credit && (credit.onPayg || (credit.kind === 'plan' && (credit.planId === 'growth' || credit.planId === 'scale'))) && (
        <CreditCardPanel credit={credit} onChange={creditChanged} />
      )}

      <UsageCard />

      {/* In the phone apps plans are not sold (services/nativeApp.ts — the stores' billing rules). */}
      {!canBuyPlans() && !owner && (
        <p style={{ color: MUTED, fontSize: 13.5, lineHeight: 1.55, margin: '0 0 18px' }}>
          Plans and payments are not available in the app. Everything in your workspace works here the same as anywhere else.
        </p>
      )}
      {(!paid || payg) && !owner && acct !== undefined && canBuyPlans() && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', margin: '4px 0 12px' }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: INK }}>{payg ? 'Running clients? Move to a monthly plan' : 'Choose a plan'}</div>
            {!offersYearly && <div style={{ fontSize: 12.5, color: MUTED }}>US dollars, billed monthly · renews until you cancel</div>}
            {offersYearly && <div role="radiogroup" aria-label="Billing period" style={{ display: 'inline-flex', background: '#eceef1', borderRadius: 999, padding: 3, gap: 2 }}>
              {([['month', 'Monthly'], ['year', 'Yearly · 2 months free']] as const).map(([k, label]) => {
                const on = (k === 'year') === yearly;
                return (
                  <button key={k} type="button" role="radio" aria-checked={on} onClick={() => setYearly(k === 'year')}
                    style={{ border: 'none', borderRadius: 999, padding: '6px 12px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', background: on ? '#fff' : 'transparent', color: on ? INK : MUTED, boxShadow: on ? '0 1px 3px rgba(0,0,0,0.12)' : 'none' }}>
                    {label}
                  </button>
                );
              })}
            </div>}
          </div>
          {payments === false && (
            <div role="status" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: '#fef3c7', color: '#92400e', padding: '12px 14px', borderRadius: 12, fontSize: 13.5, lineHeight: 1.5, marginBottom: 14 }}>
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>Subscriptions cannot be started yet — payments have not been switched on for this app. Nothing is lost while you wait: everything you make stays in your workspace.</span>
            </div>
          )}
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(195px, 100%), 1fr))' }}>
            {credit?.canStart && <PaygPlanCard onStarted={creditChanged} />}
            {SOLD_PLANS(table.plans).map(p => (
              <div key={p.id} data-plan={p.id} style={{ background: '#fff', border: p.featured && !credit?.canStart ? `2px solid ${INK}` : '1px solid #e3e6ea', borderRadius: 16, padding: 18, display: 'grid', gap: 10, alignContent: 'start' }}>
                <div style={{ fontWeight: 800, color: INK }}>{p.name}</div>
                <div style={{ fontSize: 26, fontWeight: 800, color: INK }}>
                  ${dollars(yearly ? p.annualCents : p.monthlyCents)}<small style={{ fontSize: 13, color: MUTED, fontWeight: 600 }}>/{yearly ? 'year' : 'month'}</small>
                </div>
                {yearly && <div style={{ fontSize: 12, color: '#047857', fontWeight: 700, marginTop: -6 }}>Saves ${dollars(annualSaving(p))} a year</div>}
                <div style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.45 }}>{p.tagline}</div>
                <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 6, fontSize: 13, color: '#3f4247' }}>
                  {featureLines(p).map(f => (
                    <li key={f} style={{ display: 'flex', gap: 7 }}><CheckCircle2 size={14} color="#047857" style={{ flexShrink: 0, marginTop: 2 }} /> {f}</li>
                  ))}
                </ul>
                <button type="button" disabled={!!busy || payments === false} onClick={() => void subscribe(p.id, p.name)}
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 4, padding: '11px 14px', borderRadius: 12, fontSize: 14, fontWeight: 700,
                    border: `1px solid ${INK}`, background: p.featured && !credit?.canStart ? INK : '#fff', color: p.featured && !credit?.canStart ? '#c8f24d' : INK,
                    cursor: busy || payments === false ? 'default' : 'pointer', opacity: payments === false ? 0.45 : 1 }}>
                  {busy === p.id ? <Loader size={15} className="spin" /> : <>Choose {p.name}</>}
                </button>
              </div>
            ))}
          </div>
          <p style={{ color: MUTED, fontSize: 12.5, lineHeight: 1.6, margin: '12px 0 0' }}>
            <strong style={{ color: INK }}>Every plan includes:</strong> {table.included.join(' · ')}.
          </p>
          <p style={{ color: MUTED, fontSize: 12.5, lineHeight: 1.6, margin: '8px 0 0' }}>
            Need more than {SOLD_PLANS(table.plans).at(-1)?.name ?? 'Scale'}, done-for-you setup or invoiced billing?{' '}
            <a href={`${siteOrigin()}/pricing#custom`} target="_blank" rel="noopener noreferrer" style={{ color: INK, fontWeight: 700 }}>Ask about a Custom plan</a>
            {' '}· <a href={`${siteOrigin()}/pricing#compare`} target="_blank" rel="noopener noreferrer" style={{ color: INK, fontWeight: 700 }}>Compare every feature</a>
            {' '}· <a href={appHref('/appsumo')} style={{ color: INK, fontWeight: 700 }}>Redeem an AppSumo code</a>
          </p>
        </>
      )}

      {error && (
        <div role="alert" style={{ marginTop: 16, display: 'flex', alignItems: 'center', gap: 8, background: '#fee2e2', color: '#b91c1c', padding: '10px 14px', borderRadius: 10, fontSize: 13, fontWeight: 600 }}>
          <AlertTriangle size={15} strokeWidth={2.4} style={{ flexShrink: 0 }} /> {error}
        </div>
      )}

      {!owner && (
        <div style={{ marginTop: 20, display: 'flex', alignItems: 'center', gap: 7, color: FAINT, fontSize: 12 }}>
          <ShieldCheck size={14} strokeWidth={2.2} style={{ flexShrink: 0 }} /> You pay on the payment provider's secure checkout. This app never sees or stores your card.
        </div>
      )}
    </div>
  );
}
