/**
 * Which countries' rules a cold business email follows, in a sentence.
 *
 * ── Why it is on the import panel ──
 *
 * The business index covers the whole world, and the rule that applies is the
 * recipient's, not the sender's. Finding ten thousand dentists in Germany is
 * one search; emailing them unasked is, generally, not allowed. Somebody who
 * has only ever sold in the US has no reason to know that, so it is said where
 * they tick the box, naming the countries in front of them.
 *
 * ── What it is not ──
 *
 * Legal advice, or a block. National rules differ on what counts as consent
 * (a published business address sometimes does) and change; so the words say
 * "generally" and send them to check. A country that is not listed says
 * nothing rather than implying it is fine.
 */
const CONSENT = new Set(['DE', 'AT', 'IT', 'ES', 'PL', 'DK', 'NL', 'CA', 'AU', 'NZ']);

const nameOf = (cc: string) => {
  try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) ?? cc; } catch { return cc; }
};
const list = (xs: string[]) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;

/** The note for these countries, or '' when there is nothing particular to say. */
export function coldEmailNote(countries: (string | undefined)[]): string {
  const seen = [...new Set(countries.filter((c): c is string => !!c))];
  const ask = seen.filter(c => CONSENT.has(c)).map(nameOf).sort();
  const out: string[] = [];
  if (ask.length) {
    out.push(`${list(ask)} generally ${ask.length > 1 ? 'require' : 'requires'} consent before a marketing email, even to a business. `
      + 'Check the rule there, or call or write to them first, before adding these to a campaign.');
  }
  if (seen.includes('GB')) out.push('In the UK, companies can be emailed with a way to opt out, but sole traders and most partnerships must agree first.');
  return out.join(' ');
}
