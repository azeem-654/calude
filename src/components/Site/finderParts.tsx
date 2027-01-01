/**
 * What the client finder's two public pages share (FinderSite.tsx,
 * FinderPricing.tsx): the bar, the website box, the sum, and the foot.
 * Every price is worker/src/lib/allowances.ts's; none is typed here.
 */
import { useRef, useState } from 'react';
import { ArrowRight, Globe } from 'lucide-react';
import { LogoMark } from '../shared/Logo';
import { appHref, isCrossOrigin } from '../../services/hosts';
import { CREDIT, FREE_START, creditMoney } from '../../services/allowances';
import { startHref, websiteOf } from '../../services/startSite';
import { strategyCallHref } from '../../services/strategyCall';
import { track } from '../../services/funnel';
import { FOUNDER, SUPPORT_EMAIL } from './company';

const cross = (href: string) => (isCrossOrigin(href) ? { rel: 'noopener' as const } : {});
const n = (v: number) => v.toLocaleString('en-US');

export function StartLink({ children = 'Start free', plain = false }: { children?: React.ReactNode; plain?: boolean }) {
  const href = appHref('/signup');
  return <a className={`fd-btn${plain ? '' : ' fd-btn-main'} fd-btn-big`} href={href} {...cross(href)} onClick={() => track('trial_cta_clicked')}>{children} <ArrowRight size={16} aria-hidden /></a>;
}

export function Bar({ home }: { home: boolean }) {
  const login = appHref('/login'), signup = appHref('/signup'), at = home ? '' : '/';
  return (
    <header className="fs-bar">
      <div className="fs-wrap">
        <a className="fs-brand" href={home ? '#top' : '/'}><LogoMark size={28} /><span>Protected Central</span></a>
        <nav aria-label="Pages"><a href={`${at}#how`}>How it works</a><a href="/pricing" aria-current={home ? undefined : 'page'}>Pricing</a><a href={`${at}#questions`}>Questions</a><a href="/guides">Guides</a></nav>
        <div className="fs-bar-end"><a className="fs-in" href={login} {...cross(login)}>Sign in</a><a className="fd-btn fd-btn-main" href={signup} {...cross(signup)} onClick={() => track('trial_cta_clicked')}>Start free</a></div>
      </div>
    </header>
  );
}

/** "Paste your website": the same box the app opens with, which carries on there. */
export function WebsiteBox({ id }: { id: string }) {
  const [site, setSite] = useState('');
  const [error, setError] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const website = websiteOf(site);
    if (!website) {
      setError(site.trim() ? 'That does not look like a website address. Try something like yourbusiness.com.' : 'Paste your website address first.');
      box.current?.focus();
      return;
    }
    track('hero_cta_clicked');
    window.location.assign(startHref({ website }));
  };
  return (
    <form className="fs-start" onSubmit={go} noValidate>
      <div className="fd-box" data-bad={error ? '1' : undefined}>
        <Globe size={20} aria-hidden />
        <input ref={box} type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="url" aria-label="Your website address" placeholder="yourbusiness.com"
          aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} value={site} onChange={e => { setSite(e.target.value); setError(''); }} />
        <button type="submit" className="fd-btn fd-btn-main">Find customers <ArrowRight size={16} aria-hidden /></button>
      </div>
      {error && <p id={`${id}-error`} role="alert" className="fd-error">{error}</p>}
      <a className="fd-text" href={startHref({ describe: true })}>No website? Describe your business instead</a>
    </form>
  );
}

/** What a campaign costs at most: people × emails each × the price. Nothing about replies, which nobody can promise. */
export function CostSum() {
  const [people, setPeople] = useState(250);
  const [follow, setFollow] = useState(2);
  const emails = people * (1 + follow), cost = emails * CREDIT.email, free = FREE_START.credits;
  return (
    <div className="fs-sum" data-testid="fs-sum">
      <label className="fs-range"><span>People to write to <b>{n(people)}</b></span>
        <input type="range" min={50} max={1000} step={50} value={people} onChange={e => setPeople(Number(e.target.value))} /></label>
      <fieldset className="fd-set"><legend>Follow-ups, if they do not answer</legend>
        <div className="fd-segs">{[0, 1, 2, 3].map(f => <label key={f} data-on={follow === f ? '1' : undefined}><input type="radio" name="fs-follow" checked={follow === f} onChange={() => setFollow(f)} />{f || 'None'}</label>)}</div></fieldset>
      <p className="fs-sum-out" aria-live="polite"><span>At most</span><b>{creditMoney(cost)}</b><span>for {n(emails)} emails</span></p>
      <p className="fd-help">{follow ? 'Follow-ups stop as soon as somebody answers, so it is usually less. ' : ''}{cost <= free ? `The free ${creditMoney(free)} covers it.` : `The first ${creditMoney(free)} is free, which leaves ${creditMoney(cost - free)}.`}</p>
    </div>
  );
}

export function Questions({ items }: { items: { q: string; a: string }[] }) {
  return <div className="fs-faq">{items.map(f => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>;
}

export function Foot() {
  const login = appHref('/login');
  return (
    <footer className="fs-foot">
      <div className="fs-wrap">
        <div className="fs-foot-cols">
          <div className="fs-foot-brand"><a className="fs-brand" href="/"><LogoMark size={24} /><span>Protected Central</span></a><p>Every step, in the open.</p></div>
          <nav aria-label="Product"><b>Product</b><a href="/#how">How it works</a><a href="/pricing">Pricing</a><a href="/changelog">What’s new</a><a href={login} {...cross(login)}>Sign in</a></nav>
          <nav aria-label="Learn"><b>Learn</b><a href="/guides">Guides</a><a href="/guides/cold-email-rules-uk">UK cold email rules</a><a href="/guides/find-businesses-without-a-website">Businesses without a website</a></nav>
          <nav aria-label="Rules"><b>Rules</b><a href="/security">Security and privacy</a><a href="/privacy">Privacy policy</a><a href="/terms-of-service">Terms of service</a><a href="/terms">Acceptable use</a><a href="/refund-policy">Refunds</a><a href="/cookie-policy">Cookies</a></nav>
          <nav aria-label="Talk to us"><b>Talk to us</b><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL.split('@')[0]}@<wbr />{SUPPORT_EMAIL.split('@')[1]}</a><a href={strategyCallHref('main')}>Book a call</a></nav>
        </div>
        <p className="fs-foot-base">© {new Date().getFullYear()} Protected Central. Founded by {FOUNDER}.</p>
      </div>
    </footer>
  );
}
