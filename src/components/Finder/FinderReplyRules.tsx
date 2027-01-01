/**
 * How answers are written, and who sends them: the facts, a few words of the
 * customer's own, where people book a time, and whether an answer may go by
 * itself. That last one is off until it is chosen here, and it cannot be
 * chosen without a place to book.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, CircleAlert, Loader, RefreshCw, Trash2 } from 'lucide-react';
import { factsFromSite, readRules, saveRules, type Fact, type Rules, type RulesReply } from '../../services/clientReplies';
import { MOST_COPIES, MOST_FACTS } from '../../../worker/src/lib/clientRepliesPlan';
import { Adder, Chip, NoBusiness, Refusal, type Wrong } from './parts';
import { useBusiness } from './useBusiness';
import { many, siteName, when } from './words';
import './finder.css';

const DELAYS = [0, 1, 2, 4, 8, 12, 24];
const MONEY = /[£$€₹¥]\s?\d|\b(rs\.?|pkr|usd|gbp|eur|aed)\s?\d|\d\s?(pounds?|dollars?|euros?|rupees?)\b/i;
const sent = (r: Rules, f: Fact[]) => JSON.stringify([r, f.map(x => [x.id, x.text])]);

export default function FinderReplyRules() {
  const { project, state } = useBusiness();
  const pid = project?.id;
  const [was, setWas] = useState<(RulesReply & { project: string }) | null>(null);
  const [rules, setRules] = useState<Rules | null>(null);
  const [facts, setFacts] = useState<Fact[]>([]);
  const [lost, setLost] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState<Wrong | null>(null);
  const [told, setTold] = useState('');
  const take = useCallback((r: RulesReply, project: string) => { setWas({ ...r, project }); setRules(r.rules); setFacts(r.facts); }, []);
  const load = useCallback(async () => { if (!pid) return; const r = await readRules(pid); if (r.success) { take(r, pid); setLost(''); } else setLost(r.error || 'This could not be read.'); }, [pid, take]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the server answers
  useEffect(() => { void load(); }, [load]);

  if (state === 'loading') return <div className="fd fd-wait" role="status"><Loader size={16} className="spin" /> Opening…</div>;
  if (!project || !pid) return state === 'ready' ? <NoBusiness /> : <div className="fd fd-wait" role="alert"><CircleAlert size={16} /> This could not be read just now.</div>;
  if (!was || !rules || was.project !== pid) return <div className="fd fd-wait" role={lost ? 'alert' : 'status'}>{lost ? <>{lost} <button type="button" className="fd-text" onClick={() => void load()}>Try again</button></> : <><Loader size={16} className="spin" /> Opening…</>}</div>;

  const set = (p: Partial<Rules>) => { setRules(r => r && { ...r, ...p }); setError(null); setTold(''); };
  const change = (next: Fact[]) => { setFacts(next); setError(null); setTold(''); };
  const dirty = sent(rules, facts) !== sent(was.rules, was.facts), link = rules.meet === 'page' ? was.page : rules.meet === 'link' ? rules.link : '';
  const act = async (what: string, go: () => Promise<RulesReply>, say: (r: RulesReply) => string) => {
    setBusy(what); setError(null); setTold('');
    const r = await go();
    setBusy('');
    if (r.success) { take(r, pid); setTold(say(r)); } else setError({ field: r.field || what, text: r.error || 'That did not work. Try again.' });
  };
  /* What was changed on this page is saved first: reading the website must not throw it away. */
  const readSite = () => act('facts', async () => { if (dirty) { const s = await saveRules(pid, { rules, facts }); if (!s.success) return s; } return factsFromSite(pid); }, r => `Your website was read: ${many(r.facts.filter(f => f.url).length, 'fact', 'facts')} found.`);
  const save = () => act('save', () => saveRules(pid, { rules, facts }), r => (rules.auto && !r.rules.auto ? 'Saved. Automatic answers are off, because there is nowhere to book a time.' : 'Saved.'));
  const full = facts.length >= MOST_FACTS;
  return (
    <div className="fd fd-page fd-narrow" data-testid="fd-reply-rules">
      <header className="fd-head"><div><Link to="/replies" className="fd-setup-back"><ArrowLeft size={15} aria-hidden /> Inbox</Link><h1>How we answer</h1><p>For {project.name}. Every drafted answer is written from this.</p></div></header>

      <section className="fd-card fd-stack" aria-labelledby="fr-facts">
        <div className="fd-people-top"><div><h2 id="fr-facts">Facts</h2><p className="fd-help">An answer states nothing else as true. {facts.length} of {MOST_FACTS}{was.factsAt ? `, website read ${when(was.factsAt, true)}` : ''}.</p></div>
          {was.site && <button type="button" className="fd-btn" disabled={!!busy} onClick={() => void readSite()}>{busy === 'facts' ? <Loader size={15} className="spin" aria-hidden /> : <RefreshCw size={15} aria-hidden />} {was.factsAt ? 'Read my website again' : 'Read my website'}</button>}</div>
        {busy === 'facts' && <p className="fd-help" role="status">Reading {siteName(was.site)}. This takes up to half a minute.</p>}
        <Refusal error={error} field="facts" />
        {!!facts.length && <ul className="fd-facts">{facts.map((f, i) => (
          <li key={f.id}><div><textarea rows={2} maxLength={240} aria-label={`Fact ${i + 1}`} value={f.text} onChange={e => change(facts.map(x => (x.id === f.id ? { ...x, text: e.target.value.replace(/\n/g, ' ') } : x)))} />
            <small>{f.url && was.facts.some(x => x.id === f.id && x.text === f.text) ? <>From <a href={f.url} target="_blank" rel="noreferrer noopener">{siteName(f.url)}{new URL(f.url).pathname.replace(/\/$/, '')}</a></> : 'Typed by you'}</small></div>
            <button type="button" className="fd-icon" aria-label={`Remove fact ${i + 1}`} onClick={() => change(facts.filter(x => x.id !== f.id))}><Trash2 size={16} aria-hidden /></button></li>))}</ul>}
        {!!facts.length && !facts.some(f => MONEY.test(f.text)) && <p className="fd-help">There is no price here. Add one if answers may name it; otherwise a question about price is left for you.</p>}
        {full ? <p className="fd-help">That is as many as there can be. Remove one to add another.</p>
          : <Adder field="replies.fact" label="Add a fact" placeholder="For example: We answer call-outs within 2 days" error={error} onAdd={text => { if (text.length < 3) { setError({ field: 'replies.fact', text: 'Type a fact first.' }); return false; } change([...facts, { id: `new-${Date.now()}`, text: text.slice(0, 240), url: '' }]); return true; }} />}
      </section>

      <section className="fd-card fd-stack" aria-labelledby="fr-how">
        <h2 id="fr-how">Answers</h2>
        <label className="fd-field"><span>In your own words <small>optional</small></span>
          <textarea rows={3} maxLength={1500} value={rules.say} placeholder="For example: keep it short, never discuss prices by email, offer a call" onChange={e => set({ say: e.target.value })} /></label>
        <fieldset className="fd-set fd-meet" data-field="replies.meet" tabIndex={-1}><legend>When somebody wants to talk</legend>
          <div className="fd-stack">
            <label className="fd-tick"><input type="radio" name="meet" checked={rules.meet === 'page'} onChange={() => set({ meet: 'page' })} /><span>Send them to my booking page here<small>{was.page || <>You have none yet. <Link to="/scheduling">Set one up</Link></>}</small></span></label>
            <label className="fd-tick"><input type="radio" name="meet" checked={rules.meet === 'link'} onChange={() => set({ meet: 'link' })} /><span>Send them another link</span></label>
            {rules.meet === 'link' && <label className="fd-field"><span>The link</span><input type="text" inputMode="url" data-field="replies.link" value={rules.link} placeholder="calendly.com/your-name" aria-invalid={error?.field === 'replies.link'} onChange={e => set({ link: e.target.value })} /></label>}
            <Refusal error={error} field="replies.link" />
            <label className="fd-tick"><input type="radio" name="meet" checked={rules.meet === 'none'} onChange={() => set({ meet: 'none' })} /><span>Ask which day suits them</span></label>
          </div><Refusal error={error} field="replies.meet" /></fieldset>
        <label className="fd-tick"><input type="checkbox" checked={rules.nudge} onChange={e => set({ nudge: e.target.checked })} /><span>Nudge an interested person who goes quiet<small>One short email, two working days after your answer. {rules.auto ? 'It goes by itself.' : 'It is drafted, and waits for your press.'}</small></span></label>
      </section>

      <section className="fd-card fd-stack" aria-labelledby="fr-who">
        <h2 id="fr-who">Who sends them</h2>
        <fieldset className="fd-send-read"><legend className="fd-sr">Who sends answers</legend>
          <label data-on={rules.auto ? undefined : '1'}><input type="radio" name="auto" checked={!rules.auto} onChange={() => set({ auto: false })} /><span><b>I do</b><small>Each answer is drafted and waits for you.</small></span></label>
          <label data-on={rules.auto ? '1' : undefined}><input type="radio" name="auto" checked={rules.auto} onChange={() => { set({ auto: true }); if (!link && rules.meet !== 'link') setError({ field: 'replies.meet', text: 'Choose where people book a time first. Answers go by themselves only when they can offer one.' }); }} /><span><b>They go by themselves</b><small>Only to interested people and questions, and only when your facts cover it. The rest waits for you.</small></span></label></fieldset>
        {rules.auto && <label className="fd-field"><span>Time for you to change one first</span><select value={rules.delay} onChange={e => set({ delay: Number(e.target.value) })}>{[...new Set([...DELAYS, rules.delay])].sort((a, b) => a - b).map(h => <option key={h} value={h}>{h ? many(h, 'hour', 'hours') : 'None, send at once'}</option>)}</select></label>}
        <div className="fd-field"><span>Copies to colleagues <small>optional</small></span><p className="fd-help">They get what interested people write, and your answers, by email.</p></div>
        {!!rules.copies.length && <div className="fd-chips">{rules.copies.map(c => <Chip key={c} name={c} onRemove={() => set({ copies: rules.copies.filter(x => x !== c) })}>{c}</Chip>)}</div>}
        {rules.copies.length < MOST_COPIES && <Adder field="replies.copies" label="A colleague's email" placeholder="sam@yourcompany.com" error={error} onAdd={text => { if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(text)) { setError({ field: 'replies.copies', text: text ? `"${text}" is not an email address.` : 'Type an email address first.' }); return false; } set({ copies: [...new Set([...rules.copies, text.toLowerCase()])] }); return true; }} />}
      </section>

      <div className="fd-save-bar" data-on={dirty ? '1' : undefined}>
        {told && !dirty && <p className="fd-told" role="status"><Check size={15} aria-hidden /> {told}</p>}
        <Refusal error={error} field="save" />
        <button type="button" className="fd-btn fd-btn-main fd-btn-big" disabled={!dirty || !!busy} onClick={() => void save()}>{busy === 'save' && <Loader size={15} className="spin" aria-hidden />} Save</button>
      </div>
    </div>
  );
}
