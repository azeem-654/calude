/**
 * Stand-alone preview of the Protron sun dashboard: the same components as
 * the app, with the sample network and a scripted Protron (no microphone or
 * server here). Built with esbuild into one HTML page.
 */
import { StrictMode, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import ProtronSunDashboard, { sendSun, type ActivityLine, type SunAdapter } from '../src/components/ProtronSun/ProtronSunDashboard';
import { sampleExtra, sampleNetwork, serviceStats } from '../src/components/ProtronSun/sampleNetwork';
import type { LiveState, Network, Status } from '../src/components/ProtronSun/types';
import { healthOf } from '../src/components/ProtronSun/sampleNetwork';
import { CORE_PX } from '../src/components/ProtronSun/scene/Scene';
import { PreviewOrb, renderMock } from './appMocks';

type Level = (v: number) => void;
const levelFns = new Set<Level>();

function App() {
  const [net, setNet] = useState<Network>(() => sampleNetwork());
  const [talking, setTalking] = useState(false);
  const [caption, setCaption] = useState<{ you?: string; protron?: string }>({});
  const [activity, setActivity] = useState<ActivityLine[]>([]);
  const [card, setCard] = useState<ReactNode>(null);
  const [perm, setPerm] = useState<((v: string) => void) | null>(null);
  const run = useRef(0);
  const seq = useRef(0);
  const extra = useRef(0);
  const nx = useRef(0);

  const log = (text: string, kind?: ActivityLine['kind']) => setActivity(a => [...a.slice(-40), { id: ++seq.current, text, kind }]);
  const wait = (ms: number, id: number) => new Promise<void>((ok, no) => setTimeout(() => (id === run.current ? ok() : no(new Error('stop'))), ms));

  const say = async (text: string, id: number) => {
    const words = text.split(' ');
    let out = '';
    for (let i = 0; i < words.length; i++) {
      if (id !== run.current) throw new Error('stop');
      out += (i ? ' ' : '') + words[i];
      setCaption(c => ({ ...c, protron: out }));
      const v = 0.35 + 0.65 * Math.abs(Math.sin(i * 1.7));
      levelFns.forEach(f => f(v));
      await new Promise(r => setTimeout(r, 95));
    }
    levelFns.forEach(f => f(0));
    await wait(380, id);
  };

  const ask = (title: string, body: string, choices: string[], id: number) => new Promise<number>((ok, no) => {
    setCard(
      <section className="ps-card ps-approve">
        <p className="ps-k">Needs your yes</p>
        <h3 className="ps-h">{title}</h3>
        <p className="ps-hint" style={{ marginTop: 0 }}>{body}</p>
        <div className="ps-row">
          {choices.map((c, i) => <button key={c} type="button" className={`ps-btn${i ? '' : ' ps-go'}`} onClick={() => { setCard(null); if (id === run.current) ok(i); else no(new Error('stop')); }}>{c}</button>)}
        </div>
      </section>,
    );
  });

  const setItem = (wsId: string, service: string, itemId: string, metric: string, status: Status) => setNet(n => {
    const workspaces = n.workspaces.map(w => w.id !== wsId ? w : {
      ...w,
      groups: w.groups.map(g => g.service !== service ? g : { ...g, items: g.items.map(i => i.id === itemId ? { ...i, metric, status } : i) }),
    });
    return { ...n, workspaces: workspaces.map(w => ({ ...w, health: healthOf(w.groups) })), services: serviceStats(workspaces, Object.fromEntries(n.services.filter(s => s.volume !== null).map(s => [s.id, [s.volume as number, s.volumeLabel ?? '']]))) };
  });

  const itemId = (ws: string, service: string, i: number) => net.workspaces.find(w => w.id === ws)?.groups.find(g => g.service === service)?.items[i]?.id ?? '';

  const liveRef = useRef<{ workspaceId: string; itemId: string } | null>(null);
  const setLive = (state: LiveState | null) => sendSun({ type: 'liveState', state });
  /** Types text into a field of the live screen, a few letters at a time, like a person. */
  const typeInto = async (itemId: string, key: string, value: string, id: number, extra: Partial<LiveState> = {}) => {
    for (let i = 1; i <= value.length; i += 2) {
      if (id !== run.current) throw new Error('stop');
      setLive({ itemId, working: true, cursor: key, typing: { key, text: value.slice(0, i) }, ...extra });
      await new Promise(r => setTimeout(r, 45));
    }
  };

  const scripts: Record<string, { you: string; go: (id: number) => Promise<void> }> = {
    email: {
      you: "Northside's winter offer email isn't converting. Fix it.",
      go: async id => {
        const it = itemId('ws-northside', 'email', 0);
        await say('On it. Opening Winter offer from Northside Motors.', id);
        sendSun({ type: 'openLive', workspaceId: 'ws-northside', itemId: it });
        setLive({ itemId: it, working: true, cursor: 'subject', banner: 'Reading the last 7 days of results…' });
        log('Opened Northside Motors, Email campaigns, Winter offer', 'work');
        await wait(900, id);
        await say("People open it, but almost nobody clicks. The subject doesn't name the offer, and the button sits under a long paragraph.", id);
        setLive({ itemId: it, working: true, cursor: 'subject', banner: 'Re-optimisation engine: comparing with your best emails in every workspace…' });
        await say("Smile Dental's best email put the price in the subject. I'll do the same here.", id);
        const subject = "Your car's winter check: £49, book in 30 seconds";
        await typeInto(it, 'subject', subject, id, { banner: 'Writing a new subject line…' });
        const patch: Record<string, unknown> = { subject };
        setLive({ itemId: it, working: true, cursor: 'cta', patch, banner: 'Moving the button to the top…' });
        log('Rewrote the subject with the price in it', 'work');
        await wait(900, id);
        patch.ctaTop = true;
        setLive({ itemId: it, working: true, cursor: 'cta', patch, banner: 'Draft saved as version B. Nothing has been sent.' });
        log('Moved the booking button above the text', 'work');
        await wait(900, id);
        setLive({ itemId: it, working: true, screen: 'results', cursor: 'versionB', patch, banner: 'Version B sits beside version A in Results, ready to test.' });
        await say("Version B is ready. I'd test it on 300 people first. Should I send it?", id);
        setLive({ itemId: it, working: false, screen: 'editor', cursor: 'send', patch, banner: 'Waiting for your yes to send a test to 300 contacts.' });
        const a = await ask('Send version B to 300 contacts?', 'The other 2,100 wait until we see which version gets more clicks.', ['Send to 300', 'Not now'], id);
        if (a === 0) {
          log('You said yes. Test send queued for 300 contacts', 'done');
          setLive({ itemId: it, working: false, patch, banner: "Test send to 300 queued. I'll compare clicks tomorrow at 9." });
          setItem('ws-northside', 'email', it, 'Testing version B', 'watch');
          await say("Done. I'll compare clicks tomorrow at 9. Tell me if you want anything else changed while we're here.", id);
        } else { log('You said not now. Nothing sent', 'stop'); setLive({ itemId: it, patch, banner: 'Version B is saved as a draft. Nothing was sent.' }); await say('Fine, version B stays a draft.', id); }
      },
    },
    site: {
      you: "Smile Dental's website: make the headline about new patients and check the form replies.",
      go: async id => {
        const it = itemId('ws-smile', 'websites', 0);
        await say("Opening Smile Dental's clinic website: the live site, the editor and the form replies.", id);
        sendSun({ type: 'openLive', workspaceId: 'ws-smile', itemId: it });
        setLive({ itemId: it, working: true, screen: 'site', cursor: 'heading', banner: 'Reading the live home page…' });
        log('Opened Smile Dental Studio, Websites, Clinic website', 'work');
        await wait(1100, id);
        await say('Most visitors come from "new patient dentist" searches, but the headline never says you take new patients.', id);
        const heading = 'New patients welcome: check-up and clean £65';
        await typeInto(it, 'heading', heading, id, { screen: 'editor', banner: 'Changing the headline in the website editor…' });
        const patch: Record<string, unknown> = { heading, sections: ['Book today and we can usually see you this week', 'Teeth whitening, implants and Invisalign', 'Open late Thursdays and Saturday mornings', 'Book online in under a minute'] };
        setLive({ itemId: it, working: true, screen: 'site', cursor: 'heading', patch, banner: 'This is how the live site will look. Not published yet.' });
        log('Wrote a new headline and sub-headline', 'work');
        await wait(1300, id);
        await say('Two people asked about Saturdays and new patients on the form today. I drafted a reply to the newest one.', id);
        const draft = "Hi Amira, yes, we're taking new patients and can see both children this Saturday at 10. Shall I book it?";
        await typeInto(it, 'draft', draft, id, { screen: 'forms', patch: { ...patch, draft }, banner: 'Drafting a reply. Nothing is sent.' });
        patch.draft = draft;
        setLive({ itemId: it, working: false, screen: 'editor', cursor: 'publish', patch, banner: 'Waiting for your yes to publish the headline.' });
        const a = await ask('Publish the new headline?', 'It goes live on smiledentalstudio.example straight away. The reply to Amira stays a draft.', ['Publish', 'Not now'], id);
        if (a === 0) { log('You said yes. Published the new headline', 'done'); setLive({ itemId: it, screen: 'site', patch, banner: "Published. I'll compare bookings from the site next week." }); await say("It's live. The reply to Amira is ready whenever you want to send it.", id); }
        else { log('You said not now. Headline kept as a draft', 'stop'); setLive({ itemId: it, screen: 'editor', patch, banner: 'Saved as a draft. Nothing published.' }); await say('Okay, it stays a draft.', id); }
      },
    },
    shorts: {
      you: "Peak Fitness's workout Short: make the opening grab people, then show me.",
      go: async id => {
        const it = itemId('ws-peak', 'shorts', 0);
        await say("Opening Peak Fitness's workout Short: it's playing on the left, the editor is on the right.", id);
        sendSun({ type: 'openLive', workspaceId: 'ws-peak', itemId: it });
        setLive({ itemId: it, working: true, screen: 'player', cursor: 'hook', banner: 'Watching where people stop: most leave in the first 2 seconds.' });
        log('Opened Peak Fitness, AI Shorts, Workout Shorts', 'work');
        await wait(1400, id);
        await say('The opening line is a list title. A question that names the pain works better.', id);
        const hook = 'Knees hurt on stairs? Try these 3 moves';
        await typeInto(it, 'hook', hook, id, { screen: 'editor', banner: 'Rewriting the opening line in the Shorts editor…' });
        const patch: Record<string, unknown> = { hook };
        setLive({ itemId: it, working: true, screen: 'player', cursor: 'hook', patch, banner: 'Playing the new version. Nothing is posted.' });
        log('Rewrote the opening line', 'work');
        await say("Here it is playing with the new opening. You can change any caption in the editor and watch it here.", id);
        setLive({ itemId: it, working: false, screen: 'editor', cursor: 'post', patch, banner: 'Waiting for your yes to post it.' });
        const a = await ask('Post the new version?', 'It goes to YouTube Shorts and Instagram Reels for Peak Fitness straight away.', ['Post it', 'Not now'], id);
        if (a === 0) { log('You said yes. Posted the new version', 'done'); setLive({ itemId: it, screen: 'player', patch, banner: "Posted. I'll compare the first 2 seconds with the old version tomorrow." }); await say("Posted. I'll tell you tomorrow whether more people stay past the opening.", id); }
        else { log('You said not now. Nothing posted', 'stop'); setLive({ itemId: it, screen: 'editor', patch, banner: 'Saved as a draft. Nothing posted.' }); await say('Okay, it stays a draft.', id); }
      },
    },
    blog: {
      you: "Ironworks' warehouse blog post is slipping in Google. Fix it.",
      go: async id => {
        const it = itemId('ws-ironworks', 'seo', 1);
        await say("Opening Ironworks' warehouse post: the live post and the blog editor.", id);
        sendSun({ type: 'openLive', workspaceId: 'ws-ironworks', itemId: it });
        setLive({ itemId: it, working: true, screen: 'site', cursor: 'heading', banner: 'Reading the post and the searches it shows up for…' });
        log('Opened Ironworks Sheds, Blog & SEO, Warehouse page', 'work');
        await wait(1200, id);
        await say('People search for warehouse prices, and the post never gives one. I\'ll add a short price section.', id);
        const added = 'Prices: a 5,000 sq ft steel warehouse usually costs £60,000 to £90,000 built, depending on height, doors and insulation. We give a fixed quote after a free site visit.';
        await typeInto(it, 'added', added, id, { screen: 'editor', patch: { added: '' }, banner: 'Writing a price section in the blog editor…' });
        const patch: Record<string, unknown> = { added };
        setLive({ itemId: it, working: false, screen: 'site', cursor: 'added', patch, banner: 'This is how the post will read. Not updated yet. You can edit any line in the editor.' });
        log('Wrote a price section', 'work');
        const a = await ask('Update the live post?', 'The new price section goes live on the Ironworks blog straight away. The price range is a draft for you to check.', ['Update it', 'Not now'], id);
        if (a === 0) { log('You said yes. Updated the post', 'done'); setLive({ itemId: it, screen: 'site', patch, banner: "Updated. I'll check its Google position again on Friday." }); await say("It's live. I'll check where it ranks on Friday.", id); }
        else { log('You said not now. Post unchanged', 'stop'); setLive({ itemId: it, screen: 'editor', patch, banner: 'Saved as a draft. The live post is unchanged.' }); await say('Okay, it stays a draft.', id); }
      },
    },
    ecom: {
      you: "Watch Brightline's Amazon, eBay, Walmart and Shopify stores.",
      go: async id => {
        const it = itemId('ws-brightline', 'marketplaces', 0);
        await say("Opening Brightline's Amazon store.", id);
        sendSun({ type: 'openLive', workspaceId: 'ws-brightline', itemId: it });
        setLive({ itemId: it, working: true, cursor: 'row0', banner: 'Checking prices against other sellers…' });
        log('Read prices and listings from the Amazon store', 'work');
        await wait(900, id);
        await say('The blender lost the Buy Box yesterday to a seller at £41.99, and the kettle title is missing "fast boil".', id);
        await typeInto(it, 'price0', '£41.99', id, { screen: 'editor', banner: 'Preparing a price match…' });
        setLive({ itemId: it, working: true, screen: 'chrome', cursor: 'price0', typing: { key: 'price0', text: '£41.99' }, banner: 'Seller Central open in your Chrome, price filled in. Stopped before Save.' });
        await wait(1400, id);
        const w = net.workspaces.find(x => x.id === 'ws-brightline');
        const pv = w?.groups.find(g => g.service === 'marketplaces')?.items[0]?.preview;
        const rows = pv && pv.kind === 'store' ? pv.rows.map((r, i) => i === 0 ? { ...r, price: '£41.99', note: 'Matches the lowest seller', status: 'good' as Status } : i === 1 ? { ...r, note: 'New title: Steel kettle 1.7 L, fast boil', status: 'good' as Status } : r) : [];
        setLive({ itemId: it, working: false, cursor: 'row1', patch: { rows }, banner: 'Changes prepared. Nothing changed on Amazon yet.' });
        const a = await ask('Make these 2 Amazon changes?', 'Blender to £41.99, and the new kettle title.', ['Make the changes', 'Not now'], id);
        if (a === 0) { log('You said yes. 2 Amazon changes made', 'done'); setItem('ws-brightline', 'marketplaces', it, 'Buy Box back', 'good'); setLive({ itemId: it, patch: { rows }, banner: "Done. I'll check competitor prices every hour." }); await say("Done. I'll watch competitor prices every hour and tell you when one moves.", id); }
        else { log('You said not now. Nothing changed', 'stop'); setLive({ itemId: it, banner: 'Nothing changed on Amazon.' }); await say('Okay, the plan is saved.', id); }
      },
    },
    cars: {
      you: "List Northside's cars on AutoTrader and find buyers.",
      go: async id => {
        const it = itemId('ws-northside', 'marketplaces', 0);
        await say("Opening the 2019 Ford Focus listing. Its photos are cropped, brightened and the plates are blurred.", id);
        sendSun({ type: 'openLive', workspaceId: 'ws-northside', itemId: it });
        setLive({ itemId: it, working: true, screen: 'chrome', cursor: 'Photos', banner: '6 photos ready.' });
        log('Optimised photos for the 2019 Ford Focus', 'work');
        await wait(900, id);
        await say('To fill the listing on AutoTrader I need your browser.', id);
        const p = await new Promise<string>((ok, no) => setPerm(() => (v: string) => { setPerm(null); if (id === run.current) ok(v); else no(new Error('stop')); }));
        if (p === 'no') { log("You didn't allow the browser. Listing kept as a draft", 'stop'); setLive({ itemId: it, banner: 'Kept as a draft you can copy over yourself.' }); await say('No problem. The listing stays a draft.', id); return; }
        log(p === 'once' ? 'Allowed once on autotrader.co.uk' : 'Always allowed on autotrader.co.uk', 'done');
        const fields: [string, string][] = [['Mileage', ''], ['Fuel', ''], ['Gearbox', ''], ['Owners', ''], ['Photos', '6 ready, plates blurred']];
        const values: [string, string][] = [['Mileage', '38,200 miles'], ['Fuel', 'Petrol'], ['Gearbox', 'Manual'], ['Owners', '2']];
        for (const [k, v] of values) {
          await typeInto(it, k, v, id, { screen: 'chrome', patch: { fields: [...fields] }, banner: 'Filling the AutoTrader form in your Chrome…' });
          const f = fields.find(x => x[0] === k); if (f) f[1] = v;
        }
        await typeInto(it, 'price', '£9,495', id, { screen: 'chrome', patch: { fields: [...fields] }, banner: 'Setting the price from similar cars nearby…' });
        const patch = { fields: [...fields], price: '£9,495' };
        log('Filled the AutoTrader listing', 'work');
        setLive({ itemId: it, working: false, screen: 'chrome', cursor: 'publish', patch, banner: 'Ready. Stopped before Publish.' });
        await say('The listing is filled in. Should I publish it?', id);
        const a = await ask('Publish the Ford Focus on AutoTrader?', 'It goes live for buyers straight away, at £9,495.', ['Publish', 'Not now'], id);
        if (a === 1) { log('You said not now. Listing left unpublished', 'stop'); setLive({ itemId: it, patch, banner: "Waiting in your AutoTrader drafts." }); await say("Okay, it's waiting in your drafts.", id); return; }
        setItem('ws-northside', 'marketplaces', it, 'Live on AutoTrader', 'good');
        setLive({ itemId: it, patch: { ...patch, status: 'Live' }, banner: 'Published. Drafted an email to 140 past enquirers, waiting for your yes.' });
        log('You said yes. Published the Ford Focus', 'done');
        await say("Published. 140 people asked about a Focus last year. I've drafted an email to them, and it waits for your yes.", id);
      },
    },
  };

  /** A request while a live screen is open: Protron keeps working on that item. */
  const followUp = async (text: string, id: number) => {
    const l = liveRef.current;
    if (!l) return;
    const w = net.workspaces.find(x => x.id === l.workspaceId);
    const item = w?.groups.flatMap(g => g.items).find(i => i.id === l.itemId);
    if (!item) return;
    const key = item.preview?.kind === 'video' ? 'hook' : item.preview?.kind === 'email' ? 'heading' : item.preview?.kind === 'listing' ? 'title' : item.preview?.kind === 'page' ? 'heading' : item.preview?.kind === 'store' ? 'row0' : item.preview?.kind === 'sms' ? 'msg0' : '';
    const screen = item.preview?.kind === 'listing' ? 'chrome' : item.screens?.some(t => t.id === 'editor') ? 'editor' : undefined;
    setCaption({ you: `You: ${text}` });
    setTalking(true);
    sendSun({ type: 'working', on: true });
    setLive({ itemId: item.id, working: true, screen, cursor: key, banner: `Working on: "${text}"` });
    log(`Working on ${item.name}: ${text}`, 'work');
    try {
      await say(`On it. I'm changing that in ${item.name} now.`, id);
      await wait(1200, id);
      setLive({ itemId: item.id, working: false, screen, cursor: key, banner: 'Change drafted. Nothing is sent or published until you say yes.' });
      await say("That's drafted. Anything else while we're here?", id);
    } catch { return; }
    if (id === run.current) { setTalking(false); sendSun({ type: 'working', on: false }); }
  };

  const start = async (key: string, voice: boolean) => {
    const id = ++run.current;
    setCard(null); setPerm(null);
    const s = scripts[key];
    setCaption({ you: (voice ? 'You said: ' : 'You: ') + s.you });
    setTalking(true);
    sendSun({ type: 'working', on: true });
    try {
      await s.go(id);
    } catch { return; }
    if (id === run.current) { setTalking(false); sendSun({ type: 'working', on: false }); }
  };

  const stop = () => { run.current++; setTalking(false); setCard(null); setPerm(null); setLive(null); levelFns.forEach(f => f(0)); sendSun({ type: 'working', on: false }); setCaption({ protron: 'Stopped. What would you like instead?' }); log('You stopped Protron', 'stop'); };

  const pick = useCallback((t: string): string | null => {
    const s = t.toLowerCase();
    if (/email|campaign|convert|subject/.test(s)) return 'email';
    if (/amazon|ebay|shopify|walmart|store|competitor|buy box/.test(s)) return 'ecom';
    if (/car|autotrader|pakwheels|listing/.test(s)) return 'cars';
    if (/\bshorts?\b|\breels?\b|\bvideo|\bhook\b/.test(s)) return 'shorts';
    if (/blog|post|google|seo|rank/.test(s)) return 'blog';
    if (/website|headline|site|form/.test(s)) return 'site';
    return null;
  }, []);

  const adapter = useMemo<SunAdapter>(() => ({
    load: async () => net,
    ask: (text: string) => {
      const k = pick(text);
      if (!k && liveRef.current) { void followUp(text, ++run.current); return; }
      if (k) { void start(k, false); return; }
      const w = net.workspaces.find(x => text.toLowerCase().includes(x.name.toLowerCase().split(' ')[0]));
      if (w) { sendSun({ type: 'focusWorkspace', workspaceId: w.id }); setCaption({ you: `You: ${text}`, protron: `Here's ${w.name}: its services and what each one is doing.` }); log(`Opened ${w.name}`, 'done'); return; }
      setCaption({ you: `You: ${text}`, protron: "In this preview, try the sample commands, open a workspace by name, or click any piece of work and tell me what to change. In the app I'd do this for real." });
    },
    talk: (on: boolean) => {
      if (!on) { stop(); return; }
      const id = ++run.current;
      setTalking(true);
      setCaption({ protron: "I'm listening…" });
      const k = ['email', 'site', 'shorts', 'blog', 'cars', 'ecom'][nx.current++ % 6];
      setTimeout(() => { if (id === run.current) void start(k, true); }, 1500);
    },
    onLevel: (fn: Level) => { levelFns.add(fn); return () => { levelFns.delete(fn); }; },
    open: (path: string) => setCaption({ protron: `In the app this opens ${path}.` }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [net]);

  const add = () => {
    const w = sampleExtra(extra.current++);
    setNet(n => {
      const workspaces = [...n.workspaces, w];
      return { ...n, workspaces, services: serviceStats(workspaces, Object.fromEntries(n.services.filter(s => s.volume !== null).map(s => [s.id, [s.volume as number, s.volumeLabel ?? '']]))) };
    });
    log(`Connected ${w.name} to Protron`, 'done');
  };

  return (
    <>
      <header className="pv-top">
        <span className="pv-brand"><i />Protected Central</span>
        <span className="pv-note">Preview with sample workspaces. Click any piece of work to open its screens on the map: several can stay open, drag one by its top bar, scroll to zoom, and type in an editor to see the live page change. Talk live plays a sample conversation, because this page can't use your microphone.</span>
      </header>
      <div className="pv-body">
        <ProtronSunDashboard
          adapter={adapter}
          network={net}
          talking={talking}
          caption={caption}
          activity={activity}
          card={card}
          tools={<button type="button" className="pv-add" onClick={add}>+ Add a workspace</button>}
          onLiveChange={l => { liveRef.current = l; }}
          coreOrb={<PreviewOrb size={CORE_PX} />}
          renderScreen={renderMock}
        />
      </div>
      <div className="pv-tries" aria-label="Sample commands">
        {Object.entries(scripts).map(([k, s]) => <button key={k} type="button" onClick={() => void start(k, false)}>"{s.you}"</button>)}
      </div>
      {perm && (
        <div className="pv-modal">
          <div className="pv-dlg" role="dialog" aria-modal="true" aria-labelledby="pv-perm">
            <h3 id="pv-perm">Let Protron use your browser on autotrader.co.uk?</h3>
            <p>Protron for Chrome will work in a new tab, signed in as you, and you can watch every step.</p>
            <ul><li>Open the "Sell my car" form</li><li>Type the car details and add the photos</li><li>Stop before Publish and ask you</li></ul>
            <button type="button" className="ps-btn ps-go" onClick={() => perm('once')} autoFocus>Allow once</button>
            <button type="button" className="ps-btn" onClick={() => perm('always')}>Always allow on this site</button>
            <button type="button" className="ps-btn" onClick={() => perm('no')}>Don't allow</button>
            <p className="pv-small">You can take this back any time in Settings, Protron for Chrome.</p>
          </div>
        </div>
      )}
    </>
  );
}

const el = document.getElementById('root');
if (el) createRoot(el).render(<StrictMode><App /></StrictMode>);
