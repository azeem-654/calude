/**
 * One campaign (docs/CLIENT-FINDER-PLAN.md §7 step 3): on the left a sentence
 * changes it, on the right is what it is: the people, who is looked for, the
 * example email, and how far it is.
 *
 * ── The server holds it ──
 *
 * While there is work, this page asks for the next piece and shows what came
 * back, as the set-up does; closed, the server carries on. Every change answers
 * with the whole campaign, so nothing here has to guess what a change did.
 *
 * ── Nothing is turned away quietly ──
 *
 * A change that would drop businesses already found comes back as a number
 * (`confirm`), and is asked about first. Every change to who is looked for is a
 * line in the chat with Undo on it, whether it was said there or made in a box.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { setCurrentProject } from '../../services/currentProject';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CircleAlert, Loader, MoreHorizontal, Pause, Play, SendHorizontal, Undo2 } from 'lucide-react';
import { inWords } from '../../../worker/src/lib/clientCampaignPlan';
import {
  answerCampaign, chatCampaign, deleteCampaign, readCampaign, retryCampaign, runCampaign, sameCampaign, saveCampaign, stepCampaign, undoCampaign, useCampaigns,
  type Brief, type CampaignReply, type CampaignView, type Opened, type Said,
} from '../../services/clientCampaign';
import CampaignEmail from './CampaignEmail';
import CampaignPeople from './CampaignPeople';
import CampaignProgress from './CampaignProgress';
import CampaignSending from './CampaignSending';
import CampaignWho from './CampaignWho';
import { Refusal, StatePill, Sure, type Question, type Wrong } from './parts';
import { businesses } from './words';
import './finder.css';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const TABS = [['people', 'People'], ['who', 'Who we look for'], ['email', 'Email'], ['sending', 'Sending'], ['progress', 'Progress'], ['chat', 'Ask for a change']] as const;
type Tab = typeof TABS[number][0];
const turnsAway = (n: number) => `This turns away ${businesses(n)} that ${n === 1 ? 'is' : 'are'} waiting for your yes, because ${n === 1 ? 'it was' : 'they were'} found by what you are taking out. Everybody you approved stays.`;

export default function FinderCampaign() {
  const { id = '' } = useParams();
  return <Open key={id} id={id} />;
}

function Open({ id }: { id: string }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [c, setC] = useState<CampaignView | null>(null);
  const [log, setLog] = useState<Said[]>([]);
  const [road, setRoad] = useState<Opened['road']>({ state: 'open', from: '', cap: 0 });
  const [gone, setGone] = useState<'' | 'gone' | 'error'>('');
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<Wrong | null>(null);
  const [busy, setBusy] = useState('');
  const [ask, setAsk] = useState<Question | null>(null);
  const [menu, setMenu] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);

  const take = useCallback((r: Opened): boolean => {
    if (r.success && r.campaign) { setC(r.campaign); if (r.log) setLog(r.log); if (r.road) setRoad(r.road); setOffline(false); return true; }
    if (r.offline) setOffline(true);
    else if (r.code === 'gone') setGone('gone');
    return false;
  }, []);
  useEffect(() => {
    let live = true;
    void readCampaign(id).then(r => {
      if (!live) return;
      /* Opened from a notification, it can belong to another of their businesses: the menu follows it. */
      if (take(r)) setCurrentProject(r.campaign!.projectId);
      else if (r.code !== 'gone') setGone('error');
    });
    return () => { live = false; };
  }, [id, take]);

  /* `run` is here so a change made while it worked starts the asking again. */
  const working = !!c?.job && !c.failed && c.status === 'on';
  const run = c?.run ?? 0;
  useEffect(() => {
    if (!working) return;
    let live = true;
    void (async () => {
      let last = '';
      while (live) {
        const r = await stepCampaign(id);
        if (!live) return;
        take(r);
        if (r.success && (!r.campaign.job || r.campaign.failed)) return;
        await wait(!r.success ? 4_000 : r.campaign.updatedAt === last ? 2_000 : 200);
        if (r.success) last = r.campaign.updatedAt;
      }
    })();
    return () => { live = false; };
  }, [working, run, id, take]);

  /** One press: what it says when refused, and the question when it would turn people away. */
  const act = useCallback(async (name: string, go: (confirm: boolean) => Promise<Opened>, onOk?: (r: Opened) => void): Promise<boolean> => {
    setBusy(name); setError(null);
    const r = await go(false);
    setBusy('');
    if (r.success && r.confirm) {
      take(r);
      setAsk({ title: 'Make this change?', text: <p>{turnsAway(r.confirm)}</p>, yes: 'Make the change', onYes: async () => { const again = await go(true); if (take(again)) onOk?.(again); else setError({ field: again.field ?? '', text: again.error || 'That did not work. Try again.' }); } });
      return true;
    }
    if (take(r)) { onOk?.(r); return true; }
    if (r.code !== 'gone') setError({ field: r.field ?? '', text: r.error || 'That did not work. Try again.' });
    return false;
  }, [take]);
  const save = useCallback((brief: Partial<Brief>) => act('save', confirm => saveCampaign(id, { brief, confirm })), [act, id]);
  const refuse = useCallback((r: CampaignReply) => setError({ field: r.field ?? '', text: r.error || 'That did not work. Try again.' }), []);

  if (gone || !c) {
    return gone ? (
      <div className="fd fd-page"><div className="fd-card fd-say" role="alert"><CircleAlert size={18} aria-hidden />
        <div><b>{gone === 'gone' ? 'This campaign is not in your account.' : 'This campaign could not be opened.'}</b><p>{gone === 'gone' ? 'It may have been deleted, perhaps in another window.' : 'Nothing is lost. Try again in a minute.'}</p></div>
        <Link to="/campaigns" className="fd-btn">All campaigns</Link></div></div>
    ) : <div className="fd fd-wait" role="status"><Loader size={16} className="spin" /> {offline ? 'No connection. Trying again…' : 'Opening the campaign…'}</div>;
  }

  const tabs = TABS.filter(([t]) => c.kind === 'find' || (t !== 'who' && t !== 'chat'));
  const asked = params.get('tab') as Tab | null;
  /* A place or a kind is missing: that is the first thing to see. */
  const tab: Tab = tabs.some(([t]) => t === asked) ? asked! : c.needs ? 'who' : 'people';
  const open = (t: Tab) => { setError(null); setMenu(false); setParams({ tab: t }, { replace: true }); };
  const common = { c, road, act, save, busy, error, setError, refuse, take, working, setAsk };

  return (
    <div className="fd fd-page fd-camp" data-testid="fd-campaign" data-tab={tab}>
      <div><Link to="/campaigns" className="fd-text fd-setup-back"><ArrowLeft size={16} aria-hidden /> Campaigns</Link></div>
      <header className="fd-head">
        <div>
          {naming === null ? <h1>{c.name}</h1> : (
            <form className="fd-adder" onSubmit={e => { e.preventDefault(); void act('name', () => saveCampaign(id, { name: naming.trim() }), () => setNaming(null)); }}>
              <input type="text" autoFocus data-field="campaign.name" aria-label="Name of the campaign" maxLength={80} value={naming} onChange={e => setNaming(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setNaming(null); }} />
              <button type="submit" className="fd-btn" disabled={busy === 'name'}>Save</button>
            </form>
          )}
          <Refusal error={error} field="campaign.name" />
          <p><StatePill c={c} />{offline && <span>No connection. It goes on by itself when you are back online.</span>}</p>
        </div>
        <div className="fd-head-b">
          <button type="button" className="fd-btn" disabled={busy === 'run'} onClick={() => void act('run', () => runCampaign(id, c.status !== 'on'))}>
            {c.status === 'on' ? <><Pause size={15} aria-hidden /> Stop</> : <><Play size={15} aria-hidden /> Start again</>}</button>
          <div className="fd-menu" onKeyDown={e => { if (e.key === 'Escape') setMenu(false); }}>
            <button type="button" className="fd-icon" aria-label="More" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(m => !m)}><MoreHorizontal size={18} aria-hidden /></button>
            {menu && (
              <div className="fd-pop" role="menu">
                <button type="button" role="menuitem" className="fd-pop-row" onClick={() => { setMenu(false); setNaming(c.name); }}>Change the name</button>
                <button type="button" role="menuitem" className="fd-pop-row fd-pop-out" onClick={() => {
                  setMenu(false);
                  setAsk({ title: `Delete ${c.name}?`, bad: true, yes: 'Delete it', text: <p>{c.counts.waiting + c.counts.approved ? `The ${businesses(c.counts.waiting + c.counts.approved)} in it go too. ` : ''}{c.mails.sent ? 'What was already sent stays on the Sent page, and nothing more goes out. ' : ''}This cannot be undone. Anybody you turned down stays turned down.</p>,
                    onYes: async () => { const r = await deleteCampaign(id, c.projectId); if (r.success) navigate('/campaigns', { replace: true }); else refuse(r); } });
                }}>Delete the campaign</button>
              </div>
            )}
          </div>
        </div>
      </header>

      {c.failed && <div className="fd-card fd-say" role="alert"><CircleAlert size={18} aria-hidden /><div><b>{c.failed}</b><p>Nothing found so far is lost.</p></div>
        <button type="button" className="fd-btn" disabled={busy === 'retry'} onClick={() => void act('retry', () => retryCampaign(id))}>Try again</button></div>}
      <Refusal error={error} field="" />

      <div className="fd-camp-cols" data-plain={c.kind === 'import' ? '1' : undefined}>
        {c.kind === 'find' && <Chat c={c} log={log} act={act} take={take} error={error} setError={setError} busy={busy} />}
        <div className="fd-camp-main">
          <div className="fd-tabs" role="tablist" aria-label="Campaign">
            {tabs.map(([t, label]) => <button key={t} type="button" role="tab" id={`tab-${t}`} aria-selected={tab === t} data-tab={t} onClick={() => open(t)}>{label}{badge(t, c) > 0 && <span className="fd-count">{badge(t, c) > 99 ? '99+' : badge(t, c)}</span>}</button>)}
          </div>
          <div role="tabpanel" aria-labelledby={`tab-${tab}`} className="fd-camp-panel">
            {/* On a wide screen the chat is always beside it, so its tab shows the people. */}
            {(tab === 'people' || tab === 'chat') && <CampaignPeople {...common} onWrite={() => open('email')} onWho={() => open('who')} />}
            {tab === 'who' && <CampaignWho {...common} />}
            {tab === 'email' && <CampaignEmail {...common} />}
            {tab === 'sending' && <CampaignSending {...common} />}
            {tab === 'progress' && <CampaignProgress {...common} />}
          </div>
        </div>
      </div>
      {ask && <Sure q={ask} onClose={() => setAsk(null)} />}
    </div>
  );
}

const badge = (t: Tab, c: CampaignView) => (t === 'people' ? c.counts.waiting : t === 'sending' ? c.mails.read : 0);

export interface TabProps {
  c: CampaignView; road: Opened['road']; busy: string; working: boolean; error: Wrong | null; setError: (e: Wrong | null) => void; setAsk: (q: Question) => void;
  act: (name: string, go: (confirm: boolean) => Promise<Opened>, onOk?: (r: Opened) => void) => Promise<boolean>;
  save: (b: Partial<Brief>) => Promise<boolean>; take: (r: Opened) => boolean; refuse: (r: CampaignReply) => void;
}

/* ── The chat ───────────────────────────────────────────────────────────── */

const IDEAS = ['Leave out franchises', 'Only independent ones', 'How many are waiting?'];
function Chat({ c, log, act, take, error, setError, busy }: Pick<TabProps, 'c' | 'act' | 'take' | 'error' | 'setError' | 'busy'> & { log: Said[] }) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState('');
  const [told, setTold] = useState<{ id: string; text: string } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const others = useCampaigns(c.projectId).rows.filter(x => x.id !== c.id && x.kind === 'find').length;
  /* Only its own box scrolls. Moving the page would take the list away from whoever is reading it. */
  useEffect(() => { const box = end.current; if (box) box.scrollTop = box.scrollHeight; }, [log.length, sent]);
  const say = async (words: string) => {
    if (!words.trim() || sent) return;
    setSent(words.trim()); setText(''); setError(null);
    const r = await chatCampaign(c.id, words.trim());
    setSent('');
    /* What they typed comes back to them when it did not go through. */
    if (!take(r)) { setText(words); setError({ field: 'campaign.chat', text: r.error || 'The answer did not come. Try again.' }); }
  };
  const canShare = (l: Said) => others > 0 && !!l.ops?.some(o => !['trades', 'examples', 'offer', 'problem', 'link'].includes(o.field));
  return (
    <section className="fd-card fd-chat" aria-labelledby="fd-chat-h">
      <h2 id="fd-chat-h">Ask for a change</h2>
      <div className="fd-chat-log" ref={end} aria-live="polite" tabIndex={0} role="log" aria-label="What was said">
        {!log.length && !sent && (
          <div className="fd-chat-first"><p>Say who to leave out, or where to look. I show what I changed, and you can undo it.</p>
            {IDEAS.map(i => <button key={i} type="button" className="fd-btn" onClick={() => void say(i)}>{i}</button>)}</div>
        )}
        {log.map(l => {
          const force = !!l.ops?.length && !l.ask && !l.undone && !l.refused;
          return (
            <div key={l.id} className="fd-msg" data-by={l.by} data-off={l.undone || l.refused ? '1' : undefined}>
              <p>{l.text}</p>
              {!!l.ops?.length && <ul>{inWords(l.ops).map(w => <li key={w}>{w}</li>)}</ul>}
              {l.ask ? (
                <div className="fd-msg-b"><p>{turnsAway(l.ask)}</p>
                  <button type="button" className="fd-btn fd-btn-main" disabled={!!busy} onClick={() => void act('answer', () => answerCampaign(c.id, l.id, true))}>Make the change</button>
                  <button type="button" className="fd-btn" disabled={!!busy} onClick={() => void act('answer', () => answerCampaign(c.id, l.id, false))}>Leave it</button></div>
              ) : force ? (
                <div className="fd-msg-b">
                  <button type="button" className="fd-text" disabled={!!busy} onClick={() => void act('undo', confirm => undoCampaign(c.id, l.id, confirm))}><Undo2 size={13} aria-hidden /> Undo</button>
                  {canShare(l) && told?.id !== l.id && <button type="button" className="fd-text" disabled={!!busy} onClick={() => void act('same', confirm => sameCampaign(c.id, l.id, confirm), r => {
                    const n = (r as Opened & { changed?: number }).changed ?? 0;
                    setTold({ id: l.id, text: n ? `Changed in ${n} other ${n === 1 ? 'campaign' : 'campaigns'}.` : 'The others were set that way already.' });
                  })}>Do the same in my other {others === 1 ? 'campaign' : `${others} campaigns`}</button>}
                  {told?.id === l.id && <small role="status">{told.text}</small>}
                </div>
              ) : l.undone ? <small>Undone</small> : l.refused ? <small>Left as it was</small> : null}
            </div>
          );
        })}
        {sent && <><div className="fd-msg" data-by="you"><p>{sent}</p></div><p className="fd-none"><Loader size={14} className="spin" aria-hidden /> Thinking…</p></>}
      </div>
      <form className="fd-chat-in" onSubmit={e => { e.preventDefault(); void say(text); }}>
        <textarea data-field="campaign.chat" aria-label="Ask for a change" rows={2} maxLength={600} value={text} placeholder="Only Austin, and no franchises" aria-invalid={error?.field === 'campaign.chat'}
          onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void say(text); } }} />
        <button type="submit" className="fd-icon" aria-label="Send" disabled={!text.trim() || !!sent}><SendHorizontal size={17} aria-hidden /></button>
      </form>
      <Refusal error={error} field="campaign.chat" />
    </section>
  );
}
