/**
 * Pay as you go on the price cards and the comparison (docs/PRICING.md, "Pay
 * as you go"). In the incubator as `payg`: while it is off, PricingParts draws
 * exactly what it always has and nothing here is rendered.
 *
 * Every price is CREDIT's and FREE_START's (worker/src/lib/allowances.ts).
 * These cards rehearse what the live site would sell, so they leave out what
 * customers do not have yet even though the testing site has it switched on.
 */
import { useState } from 'react';
import { ArrowRight, Check, ChevronDown } from 'lucide-react';
import { appHref, isCrossOrigin } from '../../services/hosts';
import { CREDIT, FREE_START, creditMoney, type PlanTable } from '../../services/allowances';

const n = (v: number) => v.toLocaleString('en-US');

export function PaygCard({ table }: { table: PlanTable }) {
  const [open, setOpen] = useState(false);
  const p = table.plans.find(x => x.kind === 'usage');
  if (!p) return null;
  const signup = appHref('/signup');
  const lines = [
    `Finding businesses and their email addresses: free, up to ${n(p.limits.prospects_found)} a month`,
    'AI writes each email and sends it from your own mailbox, once you approve',
    `${creditMoney(FREE_START.credits)} of free credit: about ${n(Math.floor(FREE_START.credits / CREDIT.email))} emails`,
    'You set the most it may spend in a day',
    'CRM, one inbox, booking page, websites and forms included',
  ];
  return (
    <div data-plan={p.id} className="dc-plan featured">
      <span className="dc-plan-flag">No monthly fee</span>
      <h3>{p.name}</h3>
      <div className="dc-plan-price"><span>$</span>{(CREDIT.email / 100).toFixed(2)}<small>/email sent</small></div>
      <p className="dc-plan-tag">{p.tagline}</p>
      <ul>{lines.map(f => <li key={f}><Check size={12} /> {f}</li>)}</ul>
      <button type="button" className="dc-plan-more" aria-expanded={open} aria-controls="pd-payg" onClick={() => setOpen(o => !o)}>
        {open ? 'Hide full details' : 'Show full details'} <ChevronDown size={14} className={open ? 'up' : ''} />
      </button>
      {open && (
        <div id="pd-payg" className="dc-plan-details">
          <div>
            <h4>What credit pays for</h4>
            <dl>
              <div><dt>An AI-written email, sent</dt><dd>{creditMoney(CREDIT.email)}</dd></div>
              <div><dt>A blog article</dt><dd>{creditMoney(CREDIT.price.blog_articles!)}</dd></div>
              <div><dt>A social post, or another AI request</dt><dd>{creditMoney(CREDIT.price.social_posts!)}</dd></div>
              <div><dt>Finding a business, or a reply draft</dt><dd>Free</dd></div>
            </dl>
          </div>
          <div>
            <h4>The free {creditMoney(FREE_START.credits)}</h4>
            <dl>
              <div><dt>Who gets it</dt><dd>Once per person or business, when your business or mailbox is set up</dd></div>
              <div><dt>How long it lasts</dt><dd>{FREE_START.days} days, up to {creditMoney(FREE_START.perDay)} a day</dd></div>
              <div><dt>Businesses found before you add credit</dt><dd>{n(FREE_START.prospects)}</dd></div>
            </dl>
          </div>
        </div>
      )}
      <a className="dc-btn dc-btn-primary" href={signup} {...(isCrossOrigin(signup) ? { rel: 'noopener' as const } : {})}>Start free <ArrowRight size={14} /></a>
      <small className="dc-plan-note">No card needed to start</small>
      <small className="dc-plan-note dc-plan-terms">USD, paid before you use it, from {creditMoney(CREDIT.packs[0])}. It never charges your card by itself.</small>
    </div>
  );
}
