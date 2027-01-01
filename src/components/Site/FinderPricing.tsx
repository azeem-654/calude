/**
 * /pricing while the product is the client finder (the `client-finder`
 * switch): pay as you go first, then the two agency plans and Custom, on what
 * the client finder offers and nothing that is hidden. PricingPage.tsx is the
 * page it replaces and is untouched.
 *
 * Every number is the plan table's (worker/src/lib/allowances.ts), which the
 * server enforces; the install owner's changes arrive with usePlanTable.
 */
import { useState } from 'react';
import { Check, Loader } from 'lucide-react';
import HelpLauncher from '../shared/HelpLauncher';
import { agencyLines, paygLines, priceFaq } from '../../../worker/src/lib/finderWords';
import { CREDIT, annualSaving, creditMoney, dollars, sendEnquiry } from '../../services/allowances';
import { usePageTitle } from '../../services/pageTitle';
import { usePlanTable } from './usePlanTable';
import { hasYearly } from './pricingTerms';
import { Bar, CostSum, Foot, Questions, StartLink } from './finderParts';
import '../Finder/finder.css';
import './finderSite.css';

export default function FinderPricing() {
  usePageTitle('Prices | Protected Central');
  const table = usePlanTable();
  const [yearly, setYearly] = useState(false);
  const year = yearly && hasYearly(table), payg = table.plans.find(p => p.kind === 'usage'), agencies = table.plans.filter(p => p.kind === 'self');
  const faq = priceFaq(table.trial.limits, agencies, hasYearly(table));
  return (
    <div className="fd fs">
      <HelpLauncher signedIn={false} />
      <Bar home={false} />
      <main>
        <section className="fs-wrap fs-page-h"><h1>Pay for the emails you send</h1><p className="fd-lead">No monthly fee for one business. Monthly plans for agencies that run it for their clients.</p></section>

        {payg && <section className="fs-wrap" aria-labelledby="fs-payg-h"><div className="fs-payg" data-plan={payg.id}>
          <div>
            <h2 id="fs-payg-h">{payg.name}</h2>
            <p className="fs-big"><b>{creditMoney(CREDIT.email)}</b> an email sent</p>
            <ul className="fs-ticks">
              {paygLines(payg).map(t => <li key={t}><Check size={16} aria-hidden />{t}</li>)}
            </ul>
            <StartLink />
            <p className="fd-help">7 days free first. No card.</p>
          </div>
          <CostSum />
        </div></section>}

        <section className="fs-wrap fs-agencies" aria-labelledby="fs-agency-h">
          <div className="fs-agencies-h"><div><h2 id="fs-agency-h">For agencies</h2><p>Each client in an account of their own, under your name, at the price you set. They pay you, not us.</p></div>
            {hasYearly(table) && <div className="fd-segs" role="radiogroup" aria-label="Pay by">{([[false, 'By the month'], [true, 'By the year']] as const).map(([v, t]) => <label key={t} data-on={yearly === v ? '1' : undefined}><input type="radio" name="fs-pay" checked={yearly === v} onChange={() => setYearly(v)} />{t}</label>)}</div>}
          </div>
          <div className="fs-plans">
            {agencies.map(p => (
              <article key={p.id} data-plan={p.id}>
                <h3>{p.name}</h3>
                <p className="fs-big"><b>${dollars(year ? p.annualCents : p.monthlyCents)}</b> a {year ? 'year' : 'month'}</p>
                <p className="fd-help">{year ? `Saves $${dollars(annualSaving(p))} a year. ` : ''}7 days free first. Renews until you cancel.</p>
                <dl>{agencyLines(p).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
                <StartLink />
              </article>
            ))}
          </div>
        </section>

        <section className="fs-ask fs-wrap" id="questions" aria-labelledby="fs-pq-h"><h2 id="fs-pq-h">About paying</h2><Questions items={faq} /></section>
        <section className="fs-custom fs-wrap" id="custom" aria-labelledby="fs-custom-h"><div><h2 id="fs-custom-h">Need more than this?</h2><p>More clients, more emails, or something it does not do yet. Tell us, and a person answers by email with a price.</p></div><Ask /></section>
      </main>
      <Foot />
    </div>
  );
}

/** Lands where the old page's Custom form does (Sign-ups & trials → enquiries). */
function Ask() {
  const [f, setF] = useState({ name: '', email: '', company: '', message: '', url: '' });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setF(x => ({ ...x, [k]: e.target.value })); setError(null); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    const r = await sendEnquiry({ ...f, needs: ['limits'] });
    setBusy(false);
    if (r.success) setSent(true); else setError({ text: r.error || 'That could not be sent. Try again in a moment.', field: r.field });
  };
  const box = (k: 'name' | 'email' | 'message') => ({ 'data-field': `enquiry.${k}`, 'aria-invalid': error?.field === `enquiry.${k}`, value: f[k], onChange: set(k) });
  if (sent) return <p role="status" className="fd-card" data-enquiry-sent>Thank you, it is with us. A person answers at <b>{f.email}</b>.</p>;
  return (
    <form className="fd-form" onSubmit={e => void submit(e)} noValidate data-enquiry>
      <label className="fd-field"><span>Your name</span><input {...box('name')} autoComplete="name" /></label>
      <label className="fd-field"><span>Email</span><input {...box('email')} type="email" autoComplete="email" /></label>
      <label className="fd-field fd-field-wide"><span>What do you need?</span><textarea {...box('message')} rows={4} placeholder="How many clients, and about how many emails a month" /></label>
      {/* For scripts only: a person never sees this box. */}
      <label className="fs-hp" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={f.url} onChange={set('url')} /></label>
      {error && <p role="alert" className="fd-error fd-field-wide">{error.text}</p>}
      <button type="submit" className="fd-btn fd-btn-main" disabled={busy}>{busy && <Loader size={15} className="spin" aria-hidden />} Send</button>
    </form>
  );
}
