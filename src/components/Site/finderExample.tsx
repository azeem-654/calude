/**
 * The worked example on the client finder's home page: the product's own five
 * screens, drawn small, for a business that does not exist. Nothing here is a
 * customer, a result or a promise, and the page says so beside it.
 */
import { Check, CircleAlert, Pause, Send } from 'lucide-react';

const Pill = ({ tone, children }: { tone?: string; children: React.ReactNode }) => <span className="fd-pill" data-tone={tone}>{children}</span>;

export function Reads() {
  return (
    <div className="fs-screen">
      <h3>Is this your business?</h3>
      <dl className="fs-facts">
        <div><dt>What you do</dt><dd>Service and repair of sterilisers</dd><dd className="fs-from">from hartley-sterilisers.example/services</dd></div>
        <div><dt>Sell first</dt><dd>A yearly service, with the certificate</dd><dd className="fs-from">from /yearly-service</dd></div>
        <div><dt>Where</dt><dd>Leeds and York</dd><dd className="fs-from">from /contact</dd></div>
      </dl>
      <span className="fs-press">That’s right</span>
    </div>
  );
}

export function Finds() {
  const rows: [string, string, string, string, boolean][] = [
    ['Dental practices', 'Strong fit', 'good', 'Each must have its steriliser serviced every year. About 180 can be emailed.', true],
    ['Veterinary clinics', 'Good fit', 'good', 'They sterilise instruments daily. About 60 can be emailed.', true],
    ['Tattoo studios', 'Possible', '', 'Smaller machines, often replaced instead of serviced. About 40 can be emailed.', false],
  ];
  return (
    <div className="fs-screen">
      <h3>Who buys from you?</h3>
      <ul className="fs-groups">
        {rows.map(([name, fit, tone, why, on]) => (
          <li key={name} data-on={on ? '1' : undefined}><i aria-hidden>{on && <Check size={13} strokeWidth={3} />}</i><div><b>{name}</b> <Pill tone={tone || undefined}>{fit}</Pill><p>{why}</p></div></li>
        ))}
      </ul>
    </div>
  );
}

export function Yes() {
  return (
    <div className="fs-screen fs-screen-two">
      <div>
        <h3>3 of 42 to check</h3>
        <ul className="fs-people">
          <li><b>Mill Lane Dental</b><small>Leeds. Two surgeries, in-house sterilising.</small></li>
          <li><b>Northgate Dental Care</b><small>York. New practice, opened this spring.</small></li>
          <li data-off="1"><b>Oakwood Orthodontics</b><small>Taken off: they send instruments away.</small></li>
        </ul>
      </div>
      <div className="fs-letter">
        <small>To Mill Lane Dental</small>
        <b>Your two sterilisers in Leeds</b>
        <p>Hello,</p>
        <p>Your website says both surgeries sterilise on site. We service sterilisers for practices around Leeds, and leave the certificate the same day.</p>
        <p>Is yours due this year?</p>
        <p>Dana Hartley</p>
        <span className="fs-press"><Check size={15} aria-hidden /> Approve these people</span>
      </div>
    </div>
  );
}

export function Answers() {
  return (
    <div className="fs-screen fs-screen-two">
      <div>
        <h3>Inbox</h3>
        <ul className="fs-people">
          <li data-on="1"><b>Mill Lane Dental</b> <Pill tone="good">Interested</Pill><small>“Ours is due in March. What does it cost?”</small></li>
          <li><b>Northgate Dental Care</b> <Pill>Later</Pill><small>“Please ask again after the summer.”</small></li>
          <li><b>Harbour Vets</b> <Pill>Asked to stop</Pill><small>Never written to again.</small></li>
        </ul>
      </div>
      <div className="fs-letter">
        <small>Answer drafted for you</small>
        <p>Thank you. A yearly service is £140 for each machine, with the certificate included. Would a morning in March suit you?</p>
        <p className="fs-fact"><Check size={14} aria-hidden /> The price is in your saved answers.</p>
        <span className="fs-press"><Send size={14} aria-hidden /> Send it</span>
      </div>
    </div>
  );
}

export function Learns() {
  const rows: [string, React.ReactNode, string, string, string][] = [
    ['Dentists in Leeds', <Pill key="a" tone="good">Sending</Pill>, '220', '9', '25 a day'],
    ['Dentists in York', <Pill key="b" tone="good">Sending</Pill>, '180', '2', '8 a day'],
    ['Vets in Yorkshire', <Pill key="c" tone="warn">We paused it</Pill>, '207', '0', 'None'],
  ];
  return (
    <div className="fs-screen">
      <h3>Campaigns</h3>
      <table className="fs-table">
        <thead><tr><th scope="col">Campaign</th><th scope="col">Written to</th><th scope="col">Interested</th><th scope="col">Now gets</th></tr></thead>
        <tbody>{rows.map(([name, state, sent, hot, now]) => <tr key={name}><th scope="row">{name} {state}</th><td data-label="Written to">{sent}</td><td data-label="Interested">{hot}</td><td data-label="Now gets">{now}</td></tr>)}</tbody>
      </table>
      <p className="fs-note"><CircleAlert size={15} aria-hidden /> Vets in Yorkshire: 207 people were written to and nobody was interested, so it stopped.</p>
      <span className="fs-press fs-press-plain"><Pause size={14} aria-hidden /> Pause all sending</span>
    </div>
  );
}
