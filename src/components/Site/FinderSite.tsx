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
import { CREDIT, FREE_START, creditMoney } from '../../services/allowances';
import { usePageTitle } from '../../services/pageTitle';
import { rememberArrival } from '../../services/strategyCall';
import { track } from '../../services/funnel';
import { Answers, Finds, Learns, Reads, Yes } from './finderExample';
import { Bar, CostSum, Foot, Questions, WebsiteBox } from './finderParts';
import '../Finder/finder.css';
import './finderSite.css';

const STEPS: { title: string; text: string; Screen: () => React.ReactNode }[] = [
  { title: 'It reads your website', text: 'What you sell, where, and what to sell first. Each answer shows the page it came from, and you correct what is wrong.', Screen: Reads },
  { title: 'It finds who buys from you', text: 'Groups of businesses, how well each fits and why, and how many of them can really be emailed.', Screen: Finds },
  { title: 'You say yes to the people', text: 'Read the list and the email. Take anybody off. Nothing goes out before you press the button.', Screen: Yes },
  { title: 'It sends, and sorts the answers', text: 'Interested people come first, each with an answer drafted from your own prices and facts.', Screen: Answers },
  { title: 'It sends more where it works', text: 'Campaigns that bring interest can get more of the day’s emails. One that brings none is paused, and you read why.', Screen: Learns },
];

const PROMISES: [string, string][] = [
  ['Nothing is sent without your yes', 'No clock runs out. A list you have not approved waits for you, however long that takes.'],
  ['The place you name is the place', 'Ask for dentists in Leeds and you get Leeds. If there are too few, you are told how many and asked before we look further.'],
  ['You set the most it may do', 'A limit for the day, a limit for each campaign, and one button that pauses everything.'],
  ['Your real name and company', 'Emails are signed by you, with your postal address and a way to stop them. No made-up senders.'],
  ['The bad numbers are on the same screen', 'Addresses that did not exist and people who asked to stop stand beside the answers.'],
  ['Your own mailbox is never at risk', 'Emails go from addresses we own and look after, never from your company’s domain.'],
];

const FAQ = [
  { q: 'Do I need to connect my mailbox?', a: 'No. We send from our own addresses, under your name, and the answers arrive in your inbox here. You can connect your own mailbox too, for your ordinary email.' },
  { q: 'Where do the businesses come from?', a: 'From our own index of more than 70 million businesses worldwide, built from open business directories. About 32 million of them publish an email address. When a business has a website we read it before we say it fits, and we check that its address can receive email.' },
  { q: 'How many answers will I get?', a: 'We do not know, and nobody honestly can before the first emails go out. It depends on what you offer and to whom. Start with a small list, and the campaign table shows what each one brings.' },
  { q: 'Who writes the answers?', a: 'AI drafts one from the prices and facts you saved, and you press Send. You can let simple answers go by themselves. One that names a price, a period or a link you never gave is always left for you.' },
  { q: 'Am I allowed to email businesses I do not know?', a: 'In many countries yes, if the email says who you are and how to stop it, which every one of ours does. Some, such as Germany, ask for permission first. We tell you when you choose such a place. You are the sender, so check the rules where you sell.' },
  { q: `Who gets the free ${creditMoney(FREE_START.credits)}?`, a: `Each business, once, when it starts on pay as you go. It lasts ${FREE_START.days} days and sends up to ${FREE_START.perDay / CREDIT.email} emails a day. No card is asked for.` },
];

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
          <h1>Find your next customers</h1>
          <p className="fd-lead">Paste your website. We work out who buys from you, find them, and write to them for you.</p>
          <WebsiteBox id="fs-top" />
          <p className="fs-free">Free for 7 days, then {creditMoney(CREDIT.email)} an email, with the first {creditMoney(FREE_START.credits)} on us. No card.</p>
        </section>

        <section className="fs-how fs-wrap" id="how" aria-labelledby="fs-how-h">
          <h2 id="fs-how-h">From your website to an answer</h2>
          <ol className="fs-steps" ref={steps}>
            {STEPS.map((s, i) => (
              <li key={s.title} data-on={at === i ? '1' : undefined}>
                <button type="button" aria-expanded={at === i} aria-controls={`fs-step-${i}`} onClick={() => go(i)}><i aria-hidden>{i + 1}</i><span><b>{s.title}</b><small>{s.text}</small></span></button>
                <div id={`fs-step-${i}`} className="fs-stage" hidden={at !== i}><s.Screen /><p className="fs-made-up">An example. These businesses and figures are made up.</p></div>
              </li>
            ))}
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
            <p>Finding people, checking addresses and writing are in that price. You add credit first, from {creditMoney(CREDIT.packs[0])}, and your card is never charged by itself.</p>
            <p>Running clients? Agencies have monthly plans, with their own brand on it.</p>
            <a className="fd-btn fd-btn-big" href="/pricing">See all prices <ArrowRight size={16} aria-hidden /></a>
          </div>
          <CostSum />
        </section>

        <section className="fs-ask fs-wrap" id="questions" aria-labelledby="fs-ask-h"><h2 id="fs-ask-h">Questions</h2><Questions items={FAQ} /></section>

        <section className="fs-end" aria-labelledby="fs-end-h"><div className="fs-wrap"><h2 id="fs-end-h">See who would buy from you</h2><p>You see real businesses and a real email before you decide anything.</p><WebsiteBox id="fs-end" /></div></section>
      </main>
      <Foot />
    </div>
  );
}
