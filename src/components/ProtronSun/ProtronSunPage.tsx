import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ProtronSunDashboard, { type ActivityLine, type SunAdapter } from './ProtronSunDashboard';
import { sampleNetwork } from './sampleNetwork';
import { loadNetwork } from '../../services/network';
import { openProtron } from '../../services/protron/open';
import { onVoiceLevel } from '../../services/protron/level';
import { liveSupported } from '../../services/protron/live';
import { featureReady } from '../../services/features';
import { getSession } from '../../services/auth';
import AiBloom from '../shared/AiBloom';
import { CORE_PX } from './scene/Scene';
import { SUN_CAPTION, SUN_LIVE, SUN_STEP, type CaptionDetail, type LiveDetail, type StepDetail } from '../../services/protron/sunBridge';

/**
 * The dashboard inside Protected Central (route "/" when `protron-sun` is on).
 *
 * Protron itself stays where it is (Protron.tsx and its panel own the live
 * session, the tools and the approvals); this page only shows the network,
 * hands typed requests and Talk live to Protron, and follows what it does:
 * captions, steps and the voice level through window events (sunBridge.ts),
 * and where to look through SUN_EVENT (sunActions.ts).
 *
 * Protron at the centre is the app's own AI bloom (AiBloom: the flower that marks AI Autopilot and
 * AI Prospecting in the top bar), opening faster while Protron talks; not a drawing.
 * A live view's 'app' and 'site' screens are the real pages, opened in the
 * app's embed mode (see README-INTEGRATION.md, "Embed mode").
 *
 * `?demo=sun` draws the sample network, for sales demos and screenshots.
 */
export default function ProtronSunPage() {
  const navigate = useNavigate();
  const demo = typeof location !== 'undefined' && new URLSearchParams(location.search).get('demo') === 'sun';
  const [talking, setTalking] = useState(false);
  const [caption, setCaption] = useState<{ you?: string; protron?: string }>({});
  const [activity, setActivity] = useState<ActivityLine[]>([]);
  const seq = useRef(0);

  useEffect(() => {
    const cap = (e: Event) => {
      const d = (e as CustomEvent<CaptionDetail>).detail;
      if (!d) return;
      setCaption(c => d.role === 'you' ? { you: d.text, protron: c.protron } : { you: c.you, protron: d.text });
    };
    const live = (e: Event) => { const d = (e as CustomEvent<LiveDetail>).detail; setTalking(!!d?.on); if (!d?.on) setCaption({}); };
    const step = (e: Event) => {
      const d = (e as CustomEvent<StepDetail>).detail;
      if (d?.text) setActivity(a => [...a.slice(-40), { id: ++seq.current, text: d.text, kind: d.kind }]);
    };
    window.addEventListener(SUN_CAPTION, cap);
    window.addEventListener(SUN_LIVE, live);
    window.addEventListener(SUN_STEP, step);
    return () => { window.removeEventListener(SUN_CAPTION, cap); window.removeEventListener(SUN_LIVE, live); window.removeEventListener(SUN_STEP, step); };
  }, []);

  const adapter = useMemo<SunAdapter>(() => ({
    load: demo ? async () => sampleNetwork() : loadNetwork,
    /* who Protron is working for, as Protron.tsx works it out: the same rules decide what it may do in the map's windows */
    who: (() => {
      const session = getSession();
      return {
        isClient: session?.user.role === 'client',
        isOwner: !!session && session.user.accountId == null && session.user.role === 'agency',
        hands: featureReady('protron-hands'), acts: featureReady('protron-acts'),
      };
    })(),
    ask: text => openProtron(text),
    /* Protron.tsx: PROTRON_OPEN with `talk` starts (true) or stops (false) live talk in the panel. */
    talk: on => window.dispatchEvent(new CustomEvent('pc-protron-open', { detail: { talk: on } })),
    onLevel: onVoiceLevel,
    open: path => navigate(path),
    talkUnavailable: !featureReady('protron-live') ? 'Live talk is not switched on for this account yet. Type instead.'
      : !liveSupported() ? 'This browser cannot hold a live voice session. Type instead.' : undefined,
  }), [demo, navigate]);

  /* Fill the window below whatever sits above the page (top menu, trial bar,
     banners — their height varies by account and width), so the ask bar is
     never pushed off the bottom and the page itself never scrolls. */
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(68);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    /* …and above the shell's bottom padding (room for the phone's tab bar). */
    const fit = () => {
      const main = el.closest('main');
      const pad = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      setTop(Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY + pad)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(document.body);
    window.addEventListener('resize', fit);
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); };
  }, []);

  return (
    <div ref={box} style={{ height: `calc(100dvh - ${top}px)`, minHeight: 420, containerType: 'inline-size', containerName: 'ps-page' }}>
      <ProtronSunDashboard adapter={adapter} talking={talking} caption={caption} activity={activity}
        coreOrb={<AiBloom size={CORE_PX} fast={talking} />} />
    </div>
  );
}
