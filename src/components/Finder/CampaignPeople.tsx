/** The people of a campaign: waiting for a yes, approved, turned down. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CircleAlert, Loader, ThumbsDown } from 'lucide-react';
import { approvePeople, moreCampaign, movePeople, readPeople, writeCampaign, type People, type Person, type Stage } from '../../services/clientCampaign';
import type { TabProps } from './FinderCampaign';
import { Refusal } from './parts';
import { about, businesses, cap, inDirectory, many, notSent, siteName, whoseAddress } from './words';

const STAGES: [Stage, string][] = [['waiting', 'To check'], ['approved', 'Approved'], ['no', 'Turned down']];
const PAGE = 50;

export default function CampaignPeople({ c, act, busy, working, error, setError, setAsk, onWrite, onWho }: TabProps & { onWrite: () => void; onWho: () => void }) {
  const [stage, setStage] = useState<Stage>(c.counts.waiting || !c.counts.approved ? 'waiting' : 'approved');
  const [data, setData] = useState<People | null>(null);
  const [bad, setBad] = useState(false);
  const [told, setTold] = useState('');
  const [no, setNo] = useState<{ id: string; why: string } | null>(null);
  const shown = useRef(PAGE);
  const turn = useRef(0);

  const load = useCallback(async (s: Stage) => {
    const mine = ++turn.current;
    let all: People | null = null;
    for (let at = 0; at < shown.current; at += PAGE) {
      const r = await readPeople(c.id, s, at);
      if (mine !== turn.current) return;
      if (!r.success) { setBad(true); return; }
      all = all ? { ...r, people: [...all.people, ...r.people] } : r;
      if (all.people.length >= r.total) break;
    }
    setBad(false); setData(all);
  }, [c.id]);
  const have = c.counts[stage];
  /* Read again when the number moves, and when the rules changed (`run`). */
  // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the server answers
  useEffect(() => { void load(stage); }, [load, stage, have, c.run]);

  const list = data?.stage === stage ? data : null;
  const noun = c.kind === 'import' ? (n: number) => many(n, 'person', 'people') : businesses;
  const move = (what: 'unapprove' | 'remove' | 'restore', p: Person, why = '') => act(`p-${p.id}`, () => movePeople(c.id, what, [p.id], why), () => setNo(null));
  const approve = (p: Person) => act(`p-${p.id}`, () => approvePeople(c.id, { ids: [p.id] }));
  const approveAll = () => {
    if (!list) return;
    const { total, last, kinds, noSite, own } = list;
    setAsk({
      title: `Approve ${noun(total)}?`, yes: `Approve ${total.toLocaleString()}`,
      text: <><p>{notSent(c.sendOn)}</p>
        {!!kinds.length && <p>They are listed as: {kinds.map(k => `${k.kind} (${k.n.toLocaleString()})`).join(', ')}.</p>}
        {c.kind === 'find' && <p>{own ? `${many(own, 'goes', 'go')} to a person at their own work address${total > own ? `, ${(total - own).toLocaleString()} to a shared address of the business` : ''}.` : 'All of them go to a shared address of the business, like info@.'}</p>}
        {noSite > 0 && c.kind === 'find' && <p>{many(noSite, 'has', 'have')} no website we could read, so {noSite === 1 ? 'it was' : 'they were'} judged by {noSite === 1 ? 'its' : 'their'} directory entry alone.</p>}</>,
      onYes: async () => {
        await act('all', () => approvePeople(c.id, { all: true, before: last, expect: total }), r => {
          const x = r as typeof r & { approved: number; left: number };
          setTold(`${noun(x.approved)} approved.${x.left ? ` ${many(x.left, 'has', 'have')} asked not to be emailed, and ${x.left === 1 ? 'was' : 'were'} left out.` : ''}`);
        });
        void load(stage);
      },
    });
  };

  const reserve = Math.max(0, inDirectory(c) - c.tally.looked);
  const canMore = c.kind === 'find' && !working && c.status === 'on' && !c.failed && !c.needs && inDirectory(c) > 0 && !c.dry;
  const more = <button type="button" className="fd-btn" disabled={busy === 'more'} onClick={() => { setStage('waiting'); setTold(''); void act('more', () => moreCampaign(c.id)); }}>{busy === 'more' && <Loader size={15} className="spin" aria-hidden />} Find 50 more</button>;

  return (
    <section className="fd-card" aria-label="People">
      <div className="fd-people-top">
        <div className="fd-segs" role="group" aria-label="Show">
          {STAGES.map(([s, label]) => <button key={s} type="button" className="fd-seg" aria-pressed={stage === s} onClick={() => { shown.current = PAGE; setTold(''); setNo(null); setError(null); setStage(s); }}>{label} <b>{c.counts[s].toLocaleString()}</b></button>)}
        </div>
        {stage === 'waiting' && have > 0 && c.status === 'on' && <button type="button" className="fd-btn fd-btn-main" disabled={!list || !!busy} onClick={approveAll}><Check size={16} aria-hidden /> Approve all {have.toLocaleString()}</button>}
      </div>
      {told && <p className="fd-told" role="status"><Check size={15} aria-hidden /> {told}</p>}
      {c.whoNote && c.counts.finding + c.counts.waiting > 0 && <p className="fd-help">{c.whoNote === 'limit' ? 'Today’s limit for looking up people is used up. Where a website names nobody, the shared address of the business is used.' : 'Our supplier of business contacts does not answer properly just now. Names come from each company’s own website until it does.'}</p>}
      {working && <p className="fd-told" role="status"><Loader size={15} className="spin" aria-hidden /> {doing(c)}</p>}

      {bad ? <div className="fd-none" role="alert"><CircleAlert size={15} aria-hidden /> The list could not be read. <button type="button" className="fd-text" onClick={() => void load(stage)}>Try again</button></div>
        : !list ? (have > 0 ? <p className="fd-none"><Loader size={14} className="spin" aria-hidden /> Reading the list…</p> : null)
        : !list.people.length ? <Nobody c={c} stage={stage} working={working} onWho={onWho} />
        : (
          <>
            {stage === 'waiting' && <p className="fd-help">{c.kind === 'import' ? 'Look through them, and turn down anybody you would rather not write to.' : 'Look through them. Saying who does not fit teaches the next search.'}</p>}
            <ul className="fd-leads fd-people">
              {list.people.map(p => (
                <li key={p.id} data-fit={stage === 'no' ? 'bad' : undefined}>
                  <div className="fd-lead-who">
                    <b>{p.name}</b>
                    <span>{c.kind === 'import' ? [p.person !== p.name && p.person, p.role].filter(Boolean).join(', ') : `${cap(p.category)}${p.address ? `, ${p.address}` : ''}`}</span>
                    {c.kind === 'find' && p.person && <span className="fd-lead-person"><b>{p.person}</b>{p.role ? `, ${p.role}` : ''}{p.who?.profile ? <> · <a href={p.who.profile} target="_blank" rel="noreferrer noopener">LinkedIn</a></> : p.who?.page ? <> · <a href={p.who.page} target="_blank" rel="noreferrer noopener">Where we read it</a></> : null}</span>}
                    <span className="fd-lead-at">{p.email}{p.website && <> · <a href={/^https?:/.test(p.website) ? p.website : `https://${p.website}`} target="_blank" rel="noreferrer noopener">{siteName(p.website)}</a></>}</span>
                    {p.who && stage !== 'no' && <span className="fd-lead-own" data-own={p.who.own ? '1' : undefined}>{whoseAddress(p.person, p.who, p.email)}</span>}
                    {stage === 'no' ? p.no && <p>{p.no}</p> : p.why && <p>{p.why}</p>}
                  </div>
                  {no?.id === p.id ? (
                    <form className="fd-adder" onSubmit={e => { e.preventDefault(); void move('remove', p, no.why); }}>
                      <input type="text" autoFocus maxLength={200} aria-label={`What is wrong with ${p.name}?`} placeholder="What is wrong? (optional)" value={no.why} onChange={e => setNo({ id: p.id, why: e.target.value })} onKeyDown={e => { if (e.key === 'Escape') setNo(null); }} />
                      <button type="submit" className="fd-btn" disabled={!!busy}>Turn down</button>
                    </form>
                  ) : (
                    <div className="fd-lead-b">
                      {stage === 'waiting' && <>
                        <button type="button" className="fd-btn" disabled={!!busy || c.status !== 'on'} onClick={() => void approve(p)}><Check size={14} aria-hidden /> Approve</button>
                        <button type="button" className="fd-btn" disabled={!!busy} onClick={() => setNo({ id: p.id, why: '' })}><ThumbsDown size={14} aria-hidden /> Not a fit</button></>}
                      {stage === 'approved' && <button type="button" className="fd-btn" disabled={!!busy} onClick={() => void move('unapprove', p)}>Take back</button>}
                      {stage === 'no' && <button type="button" className="fd-btn" disabled={!!busy} onClick={() => void move('restore', p)}>Bring back</button>}
                      {stage !== 'no' && c.status === 'on' && <button type="button" className="fd-text" disabled={!!busy || working} onClick={() => void act('write', () => writeCampaign(c.id, p.ref), onWrite)}>Write to this one</button>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {list.people.length < list.total && <button type="button" className="fd-btn" onClick={() => { shown.current += PAGE; void load(stage); }}>Show more of {list.total.toLocaleString()}</button>}
          </>
        )}
      <Refusal error={error} field="campaign.people" />
      {canMore && (c.counts.waiting + c.counts.approved > 0 || c.tired) && (
        <div className="fd-reserve"><p>{c.tired ? `We read ${businesses(c.tally.looked)} and few fit, so we stopped. ` : ''}{c.found!.more || reserve ? `The directory has ${about(Math.max(reserve, 1), c.found!.more)} more${c.sites ? '' : ' with an email address'}, not read yet.` : ''}</p>{more}</div>
      )}
      {c.kind === 'find' && <p className="fd-note-line">Business data: Overture Maps Foundation, Foursquare, © OpenStreetMap contributors</p>}
    </section>
  );
}

const doing = (c: TabProps['c']) => c.job === 'draft' ? 'Working out who to look for…'
  : c.job === 'count' ? 'Counting them in the business directory…'
  : c.job === 'recheck' ? `Checking the ${c.counts.checking.toLocaleString()} found again, with your new rules…`
  : c.job === 'who' ? `Finding who decides at each one${c.counts.finding ? `. ${c.counts.finding.toLocaleString()} to go` : ''}…`
  : c.job === 'reword' ? 'Few of them fit. Looking for better words to search with…'
  : c.job === 'mail' ? `Checking the addresses. ${c.counts.checking.toLocaleString()} to go…`
  : c.job === 'write' ? 'Writing an example email…'
  : `Searching and checking. ${businesses(c.tally.looked)} looked at. You can close this page: it goes on.`;

function Nobody({ c, stage, working, onWho }: { c: TabProps['c']; stage: Stage; working: boolean; onWho: () => void }) {
  if (stage === 'approved') return <p className="fd-none">Nobody is approved yet. {notSent()}</p>;
  if (stage === 'no') return <p className="fd-none">You have not turned anybody down.</p>;
  if (working) return null;
  if (c.counts.finding) return <p className="fd-none">For {c.counts.finding.toLocaleString()} we still look for the right person.</p>;
  if (c.counts.checking) return <p className="fd-none">{c.counts.checking.toLocaleString()} still to be checked.</p>;
  if (c.counts.approved) return <p className="fd-none"><Check size={15} aria-hidden /> Nobody is waiting for you.</p>;
  if (c.kind === 'import') return <p className="fd-none">Nobody on the list can be written to. Progress says why.</p>;
  const why = c.lost ? `We could not find “${c.lost}” on the map.` : c.needs === 'places' ? 'Say where to look, and the search starts.' : c.needs ? 'Say what kind of business to look for, and the search starts.'
    : c.found && !inDirectory(c) ? 'The business directory has none of these there that can be emailed. Try a wider area, or another word for them.'
    : c.brief.reach === 'person' && c.tally.nobody ? `We found nobody with a work address of their own. ${businesses(c.tally.nobody)} fitted but ${c.tally.nobody === 1 ? 'was' : 'were'} left out for that.`
    : c.status === 'stopped' ? 'The campaign is stopped. Start it again to go on looking.' : 'Nobody found yet fits your rules.';
  return <div className="fd-none"><span>{why}</span> <button type="button" className="fd-text" onClick={onWho}>Change who we look for</button></div>;
}
