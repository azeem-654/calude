/**
 * The public home page while the product is the client finder
 * (docs/CLIENT-FINDER-PLAN.md §5 and §7 step 7; the `client-finder` switch).
 * SiteHome.tsx is the page it replaces and is untouched.
 *
 * One box, the work shown step by step, what it will not do, the price, the
 * questions. It says only what the product does, and no figure about results:
 * there is none of our own to quote yet.
 */
import { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import HelpLauncher from '../shared/HelpLauncher';
import { HERO, HOME_FAQ, PRICE_LINES, PROMISES, STEPS } from '../../../worker/src/lib/finderWords';
import { CREDIT, creditMoney } from '../../services/allowances';
import { usePageTitle } from '../../services/pageTitle';
import { rememberArrival } from '../../services/strategyCall';
import { track } from '../../services/funnel';
import { Answers, Finds, Learns, Reads, Yes } from './finderExample';
import { Bar, CostSum, Foot, Questions, WebsiteBox } from './finderParts';
import '../Finder/finder.css';
import './finderSite.css';

/* The words are worker/src/lib/finderWords.ts's: the Worker writes the same ones for a search engine. */
const SCREENS: (() => React.ReactNode)[] = [Reads, Finds, Yes, Answers, Learns];

export default function FinderSite() {
  usePageTitle('Find Customers and Email Them, With Your Yes | Protected Central');
  const [at, setAt] = useState(0);
  const steps = useRef<HTMLOListElement>(null);
  /* On a phone the one above closes and the pressed one slides up: brought back under the bar. */
  const go = (i: number) => { setAt(i); requestAnimationFrame(() => steps.current?.children[i]?.querySelector('button')?.scrollIntoView({ block: 'nearest' })); };
  useEffect(() => { rememberArrival(); track('homepage_view'); }, []);
  return (
    <div className="fd fs" id="top">
      <HelpLauncher signedIn={false} />
      <Bar home />
      <main>
        <section className="fs-hero fs-wrap">
          <h1>{HERO.h1}</h1>
          <p className="fd-lead">{HERO.lead}</p>
          <WebsiteBox id="fs-top" />
          <p className="fs-free">{HERO.free}</p>
        </section>

        <section className="fs-how fs-wrap" id="how" aria-labelledby="fs-how-h">
          <h2 id="fs-how-h">From your website to an answer</h2>
          <ol className="fs-steps" ref={steps}>
            {STEPS.map((s, i) => { const Screen = SCREENS[i]; return (
              <li key={s.title} data-on={at === i ? '1' : undefined}>
                <button type="button" aria-expanded={at === i} aria-controls={`fs-step-${i}`} onClick={() => go(i)}><i aria-hidden>{i + 1}</i><span><b>{s.title}</b><small>{s.text}</small></span></button>
                <div id={`fs-step-${i}`} className="fs-stage" hidden={at !== i}><Screen /><p className="fs-made-up">An example. These businesses and figures are made up.</p></div>
              </li>
            ); })}
          </ol>
        </section>

        <section className="fs-say" aria-labelledby="fs-say-h">
          <div className="fs-wrap">
            <h2 id="fs-say-h">You stay in charge</h2>
            <dl>{PROMISES.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
          </div>
        </section>

        <section className="fs-price fs-wrap" id="pricing" aria-labelledby="fs-price-h">
          <div>
            <h2 id="fs-price-h">{creditMoney(CREDIT.email)} an email. No monthly fee.</h2>
            {PRICE_LINES.map(t => <p key={t}>{t}</p>)}
            <a className="fd-btn fd-btn-big" href="/pricing">See all prices <ArrowRight size={16} aria-hidden /></a>
          </div>
          <CostSum />
        </section>

        <section className="fs-ask fs-wrap" id="questions" aria-labelledby="fs-ask-h"><h2 id="fs-ask-h">Questions</h2><Questions items={HOME_FAQ} /></section>

        <section className="fs-end" aria-labelledby="fs-end-h"><div className="fs-wrap"><h2 id="fs-end-h">See who would buy from you</h2><p>You see real businesses and a real email before you decide anything.</p><WebsiteBox id="fs-end" /></div></section>
      </main>
      <Foot />
    </div>
  );
}
