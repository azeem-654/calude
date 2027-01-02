/** How far a campaign is, every business counted once, and who was left out and why. */
import type { TabProps } from './FinderCampaign';
import { about, businesses, inDirectory, many } from './words';

export default function CampaignProgress({ c }: TabProps) {
  const t = c.tally; const n = c.counts; const m = c.mails;
  const own = c.kind === 'import';
  const rows: [string, string, string][] = [
    ...(own ? [] : [['In the business directory', c.found ? about(inDirectory(c), c.found.more) : 'Not counted yet', `${c.sites ? 'with an email address or a website' : 'with an email address'}, in the places you chose`] as [string, string, string],
      ['Looked at', t.looked.toLocaleString(), 'so far']] as [string, string, string][]),
    ...((own ? [] : [['Left out, the same company or known already', t.same, 'in Contacts, in another campaign, or a second branch']]) as [string, number, string][]).filter(r => r[1]).map(r => [r[0], r[1].toLocaleString(), r[2]] as [string, string, string]),
    ...([['Left out, no working email address', t.dead, ''], ['Left out, did not fit your rules', t.notfit, ''], ['Left out, asked not to be emailed', t.stopped, ''], ['Left out, nobody there to write to', t.nobody, c.brief.reach === 'person' ? 'no work address of their own was found' : 'no address at all was found'],
      ['The right person, at their own address', t.own, 'of those that fit'], ['A name, at our best guess of their address', t.guess, 'built from how the company writes addresses, confirmed by the first send'], ['A name, at the shared address', t.named, 'their own address was not found'], ['No name, only the shared address', t.shared, '']] as [string, number, string][]).filter(r => r[1]).map(r => [r[0], r[1].toLocaleString(), r[2]] as [string, string, string]),
    ...(n.finding ? [['Looking for the right person', n.finding.toLocaleString(), '']] as [string, string, string][] : []),
    ...(n.checking ? [['Being checked', n.checking.toLocaleString(), '']] as [string, string, string][] : []),
    ['Waiting for your yes', n.waiting.toLocaleString(), ''], ['Approved', n.approved.toLocaleString(), ''], ['Turned down by you', n.no.toLocaleString(), ''],
    ['Emails sent', m.sent.toLocaleString(), m.sent ? `to ${many(m.wrote, 'business', 'businesses')}, follow-ups included` : 'You start sending on the Sending tab.'],
    ...(m.sent ? [['Answered', m.replied.toLocaleString(), ''], ['Interested', m.hot.toLocaleString(), 'of those who answered'], ['Came back', m.bounced.toLocaleString(), 'the address takes no mail']] as [string, string, string][] : []),
  ];
  return (
    <section className="fd-card" aria-label="Progress">
      <dl className="fd-steps">{rows.map(([h, v, d]) => <div key={h}><dt>{h}{d && <small>{d}</small>}</dt><dd>{v}</dd></div>)}</dl>
      {!!c.away.length && (
        <details className="fd-more"><summary>See who did not fit, and why</summary>
          <ul>{c.away.map(a => <li key={a.name}>{a.name}{a.why ? `: ${a.why}` : ''}</li>)}</ul>
          <p className="fd-help">The last {businesses(c.away.length)}. If good ones are on it, loosen a rule under “Who we look for”.</p></details>
      )}
    </section>
  );
}
