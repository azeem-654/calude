/**
 * Sending a campaign: who signs, how many a day, the follow-ups, and every
 * email before it goes (docs/CLIENT-FINDER-PLAN.md §7 step 4).
 *
 * Starting is the customer's press and says what it will do, with the numbers.
 * Whether an email can go today depends on our mailboxes too, and when they
 * are not ready this says so, rather than showing a campaign that looks like
 * it is running.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CircleAlert, Loader, Pause, Play, Send } from 'lucide-react';
import { editMail, okMails, pauseSending, readMails, setSending, skipMail, startSending, writeNext, type Mails, type MailView, type Sending, type Show } from '../../services/clientSending';
import type { Opened } from '../../services/clientCampaign';
import { cleanSending, notReady, unwritten } from '../../../worker/src/lib/sendNetworkPlan';
import type { TabProps } from './FinderCampaign';
import { Refusal } from './parts';
import { businesses, many, when } from './words';

const PAGE = 25;
const myZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } };
const HOURS = Array.from({ length: 15 }, (_, i) => i + 6);
const clock = (h: number) => `${((h + 11) % 12) + 1} ${h < 12 ? 'am' : 'pm'}`;
const gaps = (f: number[]) => (f.length ? `${many(f.length, 'follow-up', 'follow-ups')}, ${f.map((d, i) => `${i ? 'then ' : ''}${many(d, 'day', 'days')} later`).join(', ')}` : 'no follow-ups');

export default function CampaignSending({ c, road, act, busy, error, setError, setAsk, take }: TabProps) {
  const [s, setS] = useState<Sending>({ ...c.sending, zone: c.sending.zone || myZone() });
  const on = c.sendOn && c.status === 'on';
  const approved = c.counts.approved;
  const dirty = JSON.stringify({ ...s, zone: '' }) !== JSON.stringify({ ...c.sending, zone: '' });
  const set = (p: Partial<Sending>) => { setS(x => ({ ...x, ...p })); setError(null); };
  /* Kept as the server cleaned it: a limit it lowered is the one shown. */
  const back = (r: Opened) => setS({ ...r.campaign.sending, zone: r.campaign.sending.zone || myZone() });

  /* While this is open the next ones are written without waiting for the minute. */
  const id = c.id;
  useEffect(() => {
    if (!on) return;
    let live = true, t = 0;
    const next = async () => {
      if (!document.hidden) {
        const r = await writeNext(id);
        if (!live) return;
        take(r);
        t = window.setTimeout(() => void next(), r.success && r.wrote ? 300 : 20_000);
      } else t = window.setTimeout(() => void next(), 5_000);
    };
    t = window.setTimeout(() => void next(), 300);
    return () => { live = false; window.clearTimeout(t); };
  }, [on, id, take]);

  const left = unwritten(s, c.mails, approved) + c.mails.first;
  /* Written already, or follow-ups still to come: they go on after a pause, also when nobody new is left. */
  const open = c.mails.read + c.mails.ready + c.mails.later;
  const ask = () => setAsk({
    title: left ? `Start writing to ${businesses(left)}?` : `Carry on with ${many(open, 'email', 'emails')}?`, yes: c.mails.sent ? 'Carry on sending' : 'Start sending',
    text: <><p>{left ? `Each gets its own email, signed ${s.from.trim() || 'with your name'}, with ${gaps(s.follow)} if they do not answer.` : 'Everybody approved has had a first email. These are the follow-ups, for those who do not answer.'} At most {s.perDay} a day, in their working hours.</p>
      <p>{s.read ? 'You read every email first. None goes until you say so.' : 'They go without you reading them first.'}</p>
      {road.state !== 'open' && <p>{roadWords(road)}</p>}</>,
    onYes: async () => { await act('start', () => startSending(id, s), back); },
  });
  /* What is missing is said before the question, not after the yes. The offer is the server's to judge. */
  const start = () => { const miss = notReady(cleanSending(s), 'x'); if (miss) setError(miss); else ask(); };

  return (
    <div className="fd-stack">
      <section className="fd-card fd-stack" aria-label="Sending">
        <div className="fd-people-top">
          <div><h2 className="fd-send-h">{on ? 'Sending is on' : c.sendOn ? 'The campaign is stopped' : c.pausedWhy ? 'We paused sending' : c.held ? 'Paused with your other campaigns' : c.mails.sent ? 'Sending is paused' : 'Ready when you are'}</h2>
            <p className="fd-help">{on ? summary(c) : !approved ? 'Approve people first, under People. They are the only ones who are written to.' : `${businesses(approved)} approved${c.mails.wrote ? `, ${c.mails.wrote.toLocaleString()} written to` : ''}. Nothing goes out until you start.`}</p></div>
          {c.sendOn && <button type="button" className="fd-btn" disabled={busy === 'pause'} onClick={() => void act('pause', () => pauseSending(id))}><Pause size={15} aria-hidden /> Pause sending</button>}
        </div>
        {c.pausedWhy && <p className="fd-send-note" role="status"><CircleAlert size={16} aria-hidden /> {c.pausedWhy} It stays paused until you start it again.</p>}
        {(on || approved > 0) && road.state !== 'open' && <p className="fd-send-note" role="status"><CircleAlert size={16} aria-hidden /> {roadWords(road)}</p>}
        {on && c.sendWhy && <p className="fd-send-note" role="alert"><CircleAlert size={16} aria-hidden /> {c.sendWhy}</p>}

        <Settings open={!c.sendOn} on={c.sendOn} s={s} set={set} error={error} />
        {error?.field === 'campaign.offer' && <p className="fd-error" role="alert">{error.text}</p>}
        {!c.sendOn
          ? <div className="fd-actions"><button type="button" className="fd-btn fd-btn-main fd-btn-big" disabled={!approved || (!left && !open) || c.status !== 'on' || !!busy} onClick={start}><Play size={16} aria-hidden /> {c.mails.sent ? 'Carry on sending' : 'Start sending'}</button>
            {c.status !== 'on' ? <span className="fd-help">This campaign is stopped. Start it again at the top first.</span> : approved > 0 && !left && !open ? <span className="fd-help">Everybody approved has been written to.</span> : null}</div>
          : dirty && <div className="fd-actions"><button type="button" className="fd-btn fd-btn-main" disabled={!!busy} onClick={() => void act('set', () => setSending(id, s), back)}>{busy === 'set' && <Loader size={15} className="spin" aria-hidden />} Save these settings</button>
            <button type="button" className="fd-text" onClick={() => { setError(null); setS({ ...c.sending }); }}>Put them back</button></div>}
      </section>
      {(c.sendOn || c.mails.sent + c.mails.read + c.mails.ready + c.mails.stopped + c.mails.failed + c.mails.bounced > 0) && <MailList c={c} act={act} busy={busy} error={error} setError={setError} setAsk={setAsk} />}
    </div>
  );
}

const summary = (c: TabProps['c']) => {
  const m = c.mails;
  return [m.sent ? `${many(m.sent, 'email', 'emails')} sent, ${m.today.toLocaleString()} of them today` : 'None has gone yet', m.replied ? `${many(m.replied, 'answer', 'answers')}` : '', m.read ? `${m.read.toLocaleString()} for you to read` : '', c.share >= 0 && c.share < c.sending.perDay ? `Automatic management gives it ${c.share.toLocaleString()} of its ${c.sending.perDay.toLocaleString()} a day` : ''].filter(Boolean).join('. ') + '.';
};
const roadWords = (road: TabProps['road']) => road.state === 'warming'
  ? `Our sending mailboxes are new and being warmed up. The first emails can go from about ${new Date(road.from).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}. Until then they are written, and wait.`
  : 'Our sending mailboxes are not ready yet, so no email can go out today. Yours are written and wait, and they go when the mailboxes open.';

/* ── How it sends ── */

function Settings({ open, on, s, set, error }: { open: boolean; on: boolean; s: Sending; set: (p: Partial<Sending>) => void; error: TabProps['error'] }) {
  const follow = (n: number) => set({ follow: [3, 5, 7].map((d, i) => s.follow[i] ?? d).slice(0, n) });
  const body = (
    <div className="fd-stack">
      <div className="fd-two">
        <label className="fd-field"><span>Your name</span><input type="text" autoComplete="name" maxLength={60} data-field="sending.from" aria-invalid={error?.field === 'sending.from'} value={s.from} onChange={e => set({ from: e.target.value })} /><Refusal error={error} field="sending.from" /></label>
        <label className="fd-field"><span>Your postal address <small>under every email, as the law asks</small></span><input type="text" autoComplete="street-address" maxLength={200} data-field="sending.address" aria-invalid={error?.field === 'sending.address'} placeholder="Street and number, town, country" value={s.address} onChange={e => set({ address: e.target.value })} /><Refusal error={error} field="sending.address" /></label>
      </div>
      <fieldset className="fd-send-read"><legend className="fd-sr">Who reads them first</legend>
        {([[true, 'I read every email before it goes', 'They wait for you, here and under Approvals.'], [false, 'Send them without me', 'Each goes as soon as it is written and it is the right time there.']] as const).map(([v, t, d]) => (
          <label key={t} data-on={s.read === v ? '1' : undefined}><input type="radio" name="fd-read" checked={s.read === v} onChange={() => set({ read: v })} /><span><b>{t}</b><small>{d}</small></span></label>))}
      </fieldset>
      <details className="fd-more"><summary>Limits, follow-ups and hours</summary>
        <div className="fd-stack">
          <div className="fd-two">
            <label className="fd-field"><span>Most in one day <small>follow-ups count too</small></span><input type="number" min={1} max={200} inputMode="numeric" value={s.perDay || ''} onChange={e => set({ perDay: Number(e.target.value) })} /></label>
            <label className="fd-field"><span>Most people in all <small>empty for everybody approved</small></span><input type="number" min={0} max={1000} inputMode="numeric" value={s.most || ''} onChange={e => set({ most: Number(e.target.value) })} /></label>
            <label className="fd-field"><span>If they do not answer</span><select value={s.follow.length} onChange={e => follow(Number(e.target.value))}>{['No follow-up', 'One follow-up', 'Two follow-ups', 'Three follow-ups'].map((t, i) => <option key={t} value={i}>{t}</option>)}</select></label>
            {!!s.follow.length && <div className="fd-field"><span>Days to wait <small>before each one</small></span><div className="fd-days">{s.follow.map((d, i) => <input key={i} type="number" min={1} max={30} inputMode="numeric" aria-label={`Days before follow-up ${i + 1}`} value={d || ''} onChange={e => set({ follow: s.follow.map((x, j) => (j === i ? Number(e.target.value) : x)) })} />)}</div></div>}
            <div className="fd-field"><span>Hours <small>in their own time, on working days</small></span><div className="fd-days">
              <select aria-label="From" value={s.hours[0]} onChange={e => { const h = Number(e.target.value); set({ hours: [h, Math.max(h + 1, s.hours[1])] }); }}>{HOURS.map(h => <option key={h} value={h}>{clock(h)}</option>)}</select>
              <select aria-label="Until" value={s.hours[1]} onChange={e => set({ hours: [s.hours[0], Number(e.target.value)] })}>{HOURS.map(h => h + 1).filter(h => h > s.hours[0]).map(h => <option key={h} value={h}>{clock(h)}</option>)}</select></div></div>
            <label className="fd-field"><span>Language</span><select value={s.lang} onChange={e => set({ lang: e.target.value as Sending['lang'] })}><option value="en">English</option><option value="theirs">The language of their country</option></select></label>
          </div>
          <p className="fd-help">Weekends are left out, and 25 December and 1 January. Other holidays of each country are not known to us, so an email can go on one.</p>
        </div>
      </details>
    </div>
  );
  return open ? body : <details className="fd-more"><summary>{on ? 'Change how it sends' : 'How it sends'}</summary>{body}</details>;
}

/* ── The emails ── */

const LISTS: [Show, string, (c: TabProps['c']) => number][] = [
  ['read', 'To read', c => c.mails.read], ['ready', 'Going out', c => c.mails.ready], ['sent', 'Sent', c => c.mails.sent], ['later', 'Follow-ups', c => c.mails.later], ['not', 'Not sent', c => c.mails.failed + c.mails.stopped],
];
function MailList({ c, act, busy, error, setError, setAsk }: Pick<TabProps, 'c' | 'act' | 'busy' | 'error' | 'setError' | 'setAsk'>) {
  const [show, setShow] = useState<Show>(c.mails.read || !c.mails.sent ? 'read' : 'sent');
  const [data, setData] = useState<Mails | null>(null);
  const [bad, setBad] = useState(false);
  const size = useRef(PAGE), turn = useRef(0);
  const load = useCallback(async (what: Show) => {
    const mine = ++turn.current;
    let all: Mails | null = null;
    for (let at = 0; at < size.current; at += PAGE) {
      const r = await readMails(c.id, what, at);
      if (mine !== turn.current) return;
      if (!r.success) { setBad(true); return; }
      all = all ? { ...r, mails: [...all.mails, ...r.mails] } : r;
      if (all.mails.length >= r.total) break;
    }
    setBad(false); setData(all);
  }, [c.id]);
  const n = LISTS.find(l => l[0] === show)![2](c);
  /* The offer changed, and they are written again: as many as before, and not the same ones. */
  // eslint-disable-next-line react-hooks/set-state-in-effect -- set after the server answers
  useEffect(() => { void load(show); }, [load, show, n, c.updatedAt]);
  const list = data?.show === show ? data : null;
  const again = () => void load(show);
  const sendAll = () => {
    if (!list) return;
    const { total, last } = list;
    setAsk({ title: `Send ${many(total, 'email', 'emails')}?`, yes: `Send ${total === 1 ? 'it' : `all ${total.toLocaleString()}`}`, text: <p>They go out one by one, in working hours there, at most {c.sending.perDay} a day. Until an email has gone you can still take it back.</p>,
      onYes: async () => { await act('ok-all', () => okMails(c.id, { all: true, before: last, expect: total })); again(); } });
  };
  return (
    <section className="fd-card" aria-label="Emails">
      <div className="fd-people-top">
        <div className="fd-segs" role="group" aria-label="Show">
          {LISTS.filter(l => l[0] === show || l[2](c) > 0 || l[0] === 'read' || l[0] === 'sent').map(([k, label, count]) => <button key={k} type="button" className="fd-seg" aria-pressed={show === k} onClick={() => { size.current = PAGE; setError(null); setShow(k); }}>{label} <b>{count(c).toLocaleString()}</b></button>)}
        </div>
        {show === 'read' && n > 1 && <button type="button" className="fd-btn fd-btn-main" disabled={!list || !!busy} onClick={sendAll}><Send size={15} aria-hidden /> Send all {n.toLocaleString()}</button>}
      </div>
      <Refusal error={error} field="" />
      {bad ? <div className="fd-none" role="alert"><CircleAlert size={15} aria-hidden /> The emails could not be read. <button type="button" className="fd-text" onClick={again}>Try again</button></div>
        : !list || (!list.mails.length && n > 0) ? <p className="fd-none"><Loader size={14} className="spin" aria-hidden /> Reading…</p>
        : !list.mails.length ? <p className="fd-none">{show === 'read' && c.sendOn && !c.sendWhy && unwritten(c.sending, c.mails, c.counts.approved) > 0 ? <><Loader size={14} className="spin" aria-hidden /> Writing the next ones. Each takes up to half a minute.</> : NONE[show]}</p>
        : <ul className="fd-mails">{list.mails.map(m => <MailItem key={m.id} m={m} show={show} busy={busy} error={error} act={act} id={c.id} after={again} />)}</ul>}
      {list && list.mails.length < list.total && <button type="button" className="fd-btn" onClick={() => { size.current += PAGE; again(); }}>Show more of {list.total.toLocaleString()}</button>}
    </section>
  );
}
const NONE: Record<Show, string> = { read: 'Nothing waits for you to read.', ready: 'Nothing is on its way out.', later: 'No follow-ups are planned.', sent: 'None has gone yet.', not: 'Nothing was held back.' };

function MailItem({ m, show, busy, error, act, id, after }: { m: MailView; show: Show; busy: string; error: TabProps['error']; act: TabProps['act']; id: string; after: () => void }) {
  const [edit, setEdit] = useState<{ subject: string; body: string } | null>(null);
  const mine = busy === `m-${m.id}`;
  const press = (go: () => Promise<Opened>) => void act(`m-${m.id}`, go, () => { setEdit(null); after(); });
  const can = show === 'read' || show === 'ready';
  return (
    <li className="fd-mail-item">
      <div className="fd-mail-top"><div><b>{m.to}</b><small>{m.email}</small></div><span className="fd-pill" data-tone={TONE[m.status]}>{status(m)}</span></div>
      {edit ? (
        <form className="fd-stack" onSubmit={e => { e.preventDefault(); press(() => editMail(id, m.id, edit.subject, edit.body)); }}>
          <label className="fd-field"><span>Subject</span><input type="text" maxLength={120} data-field="mail.subject" disabled={m.step > 0} value={edit.subject} onChange={e => setEdit({ ...edit, subject: e.target.value })} /></label><Refusal error={error} field="mail.subject" />
          <label className="fd-field"><span>Email</span><textarea rows={10} maxLength={3000} data-field="mail.body" value={edit.body} onChange={e => setEdit({ ...edit, body: e.target.value })} /></label><Refusal error={error} field="mail.body" />
          <div className="fd-lead-b"><button type="submit" className="fd-btn fd-btn-main" disabled={!!busy}>Save</button><button type="button" className="fd-btn" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      ) : (
        <>
          {m.subject && <p className="fd-mail-subject">{m.subject}</p>}
          {m.body && <div className="fd-mail-body">{m.body}</div>}
          {m.known && can && <p className="fd-help">What it uses about them: {m.known}</p>}
          {m.error && <p className="fd-help">{m.error}</p>}
          {(can || show === 'later') && (
            <div className="fd-lead-b">
              {show === 'read' && <button type="button" className="fd-btn fd-btn-main" disabled={!!busy} onClick={() => press(() => okMails(id, { ids: [m.id] }))}>{mine ? <Loader size={14} className="spin" aria-hidden /> : <Check size={14} aria-hidden />} Send it</button>}
              {can && <button type="button" className="fd-btn" disabled={!!busy} onClick={() => setEdit({ subject: m.subject, body: m.body })}>Change it</button>}
              <button type="button" className="fd-text" disabled={!!busy} onClick={() => press(() => skipMail(id, m.id))}>Do not send</button>
            </div>)}
        </>
      )}
    </li>
  );
}
const TONE: Partial<Record<MailView['status'], string>> = { sent: 'good', read: 'warn', failed: 'warn', unsure: 'warn' };
function status(m: MailView): string {
  const f = m.step ? `Follow-up ${m.step}` : '';
  switch (m.status) {
    case 'sent': return m.bounced ? 'Came back' : `${f ? `${f}, sent` : 'Sent'} ${when(m.sentAt)}`;
    case 'unsure': return 'Sent, not confirmed';
    case 'later': return `${f}, about ${when(m.dueAt, true)}`;
    case 'read': return f || 'First email';
    case 'ready': return Date.parse(m.dueAt) > Date.now() ? `${f || 'Goes'} ${when(m.dueAt)}` : f ? `${f}, next` : 'Next';
    case 'sending': return 'Going now';
    case 'failed': return 'Did not go';
    default: return 'Not sent';
  }
}
