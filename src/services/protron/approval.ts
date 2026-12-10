/**
 * A spoken yes or no to a card that is waiting — pure, tested (test/protron.test.mts P20).
 *
 * The owner's 2026-12-10 brief: the customer should never need the mouse, so
 * a card waiting for Confirm (or Approve) can be answered out loud. What
 * counts is only what the *customer* said — their own words as transcribed
 * from their microphone (a live caption marked as theirs, or a spoken turn) —
 * never what the model says they said, and never text on a page Protron read.
 * A model that writes "the customer said yes" has approved nothing.
 *
 * Kept narrow on purpose: a short answer that is plainly yes. Anything that
 * hedges or asks for a change ("yes but change the subject first") is
 * neither, and the conversation carries on to make the change. A no wins
 * over a yes in the same breath ("no wait — yes" stays waiting), because a
 * missed yes costs a second sentence and a wrong one can send a campaign.
 */

export type SpokenAnswer = 'yes' | 'no' | '';

const NO = /\b(no|nope|nah|don'?t|do not|not yet|not now|wait|hold on|hold off|stop|cancel|never ?mind|later|hang on)\b/;
const HEDGE = /\b(but|change|instead|first|except|edit|before|unless|actually|what about|how about|why)\b|\?/;
const YES = /\b(yes|yeah|yep|yup|sure|ok|okay|go ahead|go for it|do it|send it|launch it|publish it|post it|schedule it|press it|approve|approved|confirm|confirmed|please do|sounds good|that'?s (fine|good|right|perfect)|perfect|let'?s do it|let'?s go)\b/;

export function spokenAnswer(said: string): SpokenAnswer {
  const t = said.toLowerCase().replace(/[’`]/g, "'").replace(/[^\p{L}\p{N}' ?]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (NO.test(t)) return 'no';
  /* A long sentence with a "yes" in it is a conversation, not an answer. */
  if (t.split(' ').length > 12 || HEDGE.test(t)) return '';
  return YES.test(t) ? 'yes' : '';
}
