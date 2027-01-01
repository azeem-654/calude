/** Who a campaign looks for. Each change is made at once, and is a line in the chat with Undo on it. */
import { useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { apartPlaces, coveredBy, placeLabel } from '../../../worker/src/lib/clientSetupPlan';
import { findPlace } from '../../services/clientSetup';
import { coldEmailNote } from '../../services/emailRules';
import type { Brief } from '../../services/clientCampaign';
import type { TabProps } from './FinderCampaign';
import { Adder, Chip } from './parts';
import { about, inDirectory } from './words';

type ListKey = 'trades' | 'roles' | 'must' | 'not' | 'examples' | 'never';
const LISTS: { k: ListKey; h: string; help: string; label: string; hint: string; max: number }[] = [
  { k: 'trades', h: 'What they are', help: 'The words a business directory lists them under.', label: 'Add a kind of business', hint: 'Hotels', max: 8 },
  { k: 'roles', h: 'Who should get it there', help: 'The jobs of the people who can say yes, the most important first. Without any, we choose them from your offer.', label: 'Add a job title', hint: 'Production Manager', max: 6 },
  { k: 'must', h: 'Each one must be', help: 'Everybody is checked against this, from their website and listing.', label: 'Add a rule they must meet', hint: 'Open all year', max: 10 },
  { k: 'not', h: 'And must not be', help: '', label: 'Add who to leave out', hint: 'Part of a chain', max: 10 },
  { k: 'never', h: 'Never write to', help: 'Single businesses: your customers, your rivals.', label: 'Add a business never to write to', hint: 'The name of a business', max: 60 },
  { k: 'examples', h: 'Like these', help: 'Customers you would like more of. They are never written to because of this.', label: 'Add an example', hint: 'The name of a good customer', max: 10 },
];
const SIZES: [Brief['size'], string][] = [['any', 'Any size'], ['small', 'Small and independent'], ['large', 'Larger companies']];

const REACHES: [Brief['reach'], string][] = [['any', 'A named person, or the business when nobody is found'], ['person', 'Only people with their own work address']];

export default function CampaignWho({ c, save, busy, error, setError, refuse }: TabProps) {
  const b = c.brief;
  const [looking, setLooking] = useState(false);
  const off = !!busy || c.job === 'draft';
  const addPlace = async (typed: string): Promise<boolean> => {
    setLooking(true); setError(null);
    const r = await findPlace(typed);
    setLooking(false);
    if (!r.success) { refuse({ ...r, field: 'campaign.place' }); return false; }
    const has = coveredBy(b.places, r.place.name);
    if (has === r.place.name) return true;
    if (has) { setError({ field: 'campaign.place', text: `${placeLabel(has)} is on the list, and covers it. Remove that one to look only in ${r.place.name.split(',')[0]}.` }); return false; }
    return save({ places: apartPlaces([...b.places, r.place]).slice(0, 20) });
  };
  const add = (l: typeof LISTS[number]) => (text: string) => {
    if (b[l.k].length >= l.max) { setError({ field: `campaign.${l.k}`, text: `${l.max} is the most. Remove one first.` }); return false; }
    return save({ [l.k]: [...b[l.k], text] });
  };
  const wider = [...new Set(b.places.map(p => p.wider).filter(w => w && !coveredBy(b.places, w)))].slice(0, 4);
  const note = coldEmailNote(b.places.map(p => p.cc));
  return (
    <section className="fd-card fd-who" aria-label="Who we look for">
      {c.found && <p className="fd-help">{inDirectory(c) ? `The business directory has ${about(inDirectory(c), c.found.more)} of these${c.sites ? '' : ' with an email address'}.` : 'The business directory has none of these with an email address.'} We choose by kind, place and your rules. Then we look for the right person at each one: on its own website{c.sites ? ' first, then with our supplier of business contacts' : ''}.</p>}
      <fieldset className="fd-set"><legend>Where</legend>
        <div className="fd-chips">{b.places.map(p => <Chip key={p.name} name={placeLabel(p.name)} onRemove={off ? undefined : () => void save({ places: b.places.filter(x => x.name !== p.name) })}>{placeLabel(p.name)}</Chip>)}</div>
        {c.lost && !b.places.length && <p className="fd-error">We could not find “{c.lost}”. Try the town with its state or country, like “Dallas, Texas”.</p>}
        <Adder field="campaign.place" label="Add a town, state or country" placeholder="A town, a state or a country" busy={looking} off={off} error={error} onAdd={addPlace} />
        {!!wider.length && <p className="fd-help fd-wider">Look wider: {wider.map(w => <button key={w} type="button" className="fd-text" disabled={looking || off} onClick={() => void addPlace(w)}>all of {placeLabel(w)}</button>)}</p>}
        {b.places.some(p => p.why) && <p className="fd-help">{[...new Set(b.places.map(p => p.why).filter(Boolean))].join(' ')}</p>}
        {note && <p className="fd-law"><CircleAlert size={16} aria-hidden /><span>{note}</span></p>}
      </fieldset>
      {LISTS.map(l => (
        <fieldset key={l.k} className="fd-set"><legend>{l.h}</legend>
          {l.help && <p className="fd-help">{l.help}</p>}
          <div className="fd-chips">{b[l.k].map(x => <Chip key={x} name={x} onRemove={off ? undefined : () => void save({ [l.k]: b[l.k].filter(y => y !== x) })}>{x}</Chip>)}</div>
          {l.k === 'trades' && !!c.reworded.length && <p className="fd-help">We changed these words ourselves, because the first ones did not find the right businesses.</p>}
          <Adder field={`campaign.${l.k}`} label={l.label} placeholder={l.hint} off={off} error={error} onAdd={add(l)} />
          {l.k === 'roles' && <div className="fd-segs">{REACHES.map(([k, label]) => <label key={k} data-on={b.reach === k ? '1' : undefined}><input type="radio" name="fd-reach" disabled={off} checked={b.reach === k} onChange={() => void save({ reach: k })} />{label}</label>)}</div>}
          {l.k === 'roles' && <p className="fd-help">{b.reach === 'person' ? 'A business where we find nobody’s own address is left out. You will have fewer, and each email reaches somebody by name.' : 'When we find a name but not their address, the email greets them at the shared address of the business.'}</p>}
        </fieldset>
      ))}
      <fieldset className="fd-set"><legend>Size</legend>
        <div className="fd-segs">{SIZES.map(([k, label]) => <label key={k} data-on={b.size === k ? '1' : undefined}><input type="radio" name="fd-size" disabled={off} checked={b.size === k} onChange={() => void save({ size: k })} />{label}</label>)}</div>
        <p className="fd-help">Judged from each website and listing. Not every business says how big it is.</p>
      </fieldset>
    </section>
  );
}
