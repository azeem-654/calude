/**
 * Which buttons Protron may press — pure, no page needed.
 *
 * One copy of the rules for every place Protron presses something: the app
 * (screen.ts), Protron for Chrome (extension/, bundled from this file) and
 * the server, which checks a browser plan before handing it over
 * (worker/src/routes/extension.ts). Tested in test/protron.test.mts P12, P20.
 */

/* ── Pressing a button, visibly (owner, 2026-11-12: "the pointer may start clicking") ──
 *
 * Protron may press only controls that show or move: a tab, a section that
 * opens and closes, a link to another screen, and buttons whose words say
 * they only open, show or move (Open, View, Next, Back, Close, New…).
 * Anything whose words say it saves, sends, spends or removes is never
 * pressed — Protron points at it and the customer presses it. Words are a
 * judgement on what a button says, so the refusals are checked first and
 * "Save", "Send", "Generate", "Delete", "Pay" and the like win over anything. */

/** Words on a control that change, send or spend something: never pressed by Protron. */
export const PRESS_NEVER = /\b(send|publish|post|delete|remove|erase|pay|charge|refund|buy|purchase|order|checkout|subscribe|upgrade|downgrade|plan|billing|activate|deactivate|launch|go live|switch|turn on|turn off|enable|disable|import|invite|approve|accept|decline|reject|save|submit|confirm|apply|generate|regenerate|run|start|stop|sign ?out|log ?out|connect|disconnect|verify|test|book|schedule|export|download|upload|archive|duplicate|copy|create|finish|complete|reset|clear|restore|transfer|withdraw|merge|assign|unsubscribe|subscription|block|close (my |this )?(account|workspace))\b/i;
/** Words on a button that only open, show or move. */
export const PRESS_SAFE = /^(open|view|show|hide|see|next|back|previous|prev|close|cancel|more|less|expand|collapse|details|edit|new|filter|sort|browse|explore|preview|menu|help|learn more|overview|all)\b/i;

export type PressKind = 'tab' | 'disclosure' | 'link' | 'button';

/** '' when Protron may press it; otherwise why not, in a sentence. Pure — tested. */
export function pressSafety(label: string, kind: PressKind): string {
  const l = label.replace(/\s+/g, ' ').trim();
  if (!l) return 'That control has no name I can be sure of.';
  if (PRESS_NEVER.test(l)) return `“${l}” changes, sends or spends something — that one is yours to press.`;
  if (kind === 'tab' || kind === 'disclosure' || kind === 'link') return '';
  return PRESS_SAFE.test(l) ? '' : `I only press buttons that open or show things — “${l}” is yours to press.`;
}


/* ── Pressing a button that does something, once the customer has said yes ──
 *
 * The owner's 2026-12-10 brief: Protron sets a campaign up while the customer
 * talks, and presses Launch itself — "completely free from keyboard and
 * mouse". So a control whose words save, send, publish, schedule or generate
 * may be pressed, but only through the `press_after_ok` action, whose card
 * waits for the customer's own yes (a button, or their spoken words — never
 * the model's). The line it never crosses even with a yes: deleting, money,
 * plans and billing, who can get in (invites, connections, signing out) and
 * bringing data in or out. Those stay the customer's press, because a wrong
 * one cannot be taken back by a second message and is not what a voice
 * misheard in a noisy room should be able to do. */

/** Never pressed by Protron, approved or not. */
export const PRESS_NEVER_EVEN_APPROVED = /\b(delete|remove|erase|destroy|pay|payment|charge|refund|buy|purchase|checkout|subscribe|upgrade|downgrade|plan|billing|invoice|card|transfer|withdraw|payout|invite|connect|disconnect|password|sign ?out|log ?out|unsubscribe|subscription|block|ban|close (my |this )?(account|workspace)|import|export|download|upload|reset|restore|merge|deactivate|disable|turn off)\b/i;
/*
 * "Order" on its own is not money (local test D4, 2026-12-14): "Submit order"
 * on a test form is a form submit, and blocking every "order" meant its yes
 * card never appeared. Words that place or pay for an order still never
 * pass, and an "order" button on a page that takes payment (card boxes, a
 * payment frame — `takesPayment`, read by page.ts at the moment of the
 * press) stays the customer's even with a yes.
 */
export const ORDER_SPEND = /\b(place|confirm|complete|finali[sz]e|pay|buy|check ?out)\b[\w\s]{0,20}\border\b|\border\b\s*(now|and pay|& pay)\b|^\s*order\s*$/i;

/** What an approved press is for: words that make something happen in the app. */
export const PRESS_APPROVABLE = /\b(send|launch|schedule|publish|post|go live|save|create|generate|regenerate|submit|start|run|activate|enable|turn on|finish|complete|book|apply|add|update|approve|confirm|continue|next|done)\b/i;

/** '' when Protron may press it once the customer has approved; otherwise why not. Pure — tested. */
export function approvedPressSafety(label: string, page: { takesPayment?: boolean } = {}): string {
  const l = label.replace(/\s+/g, ' ').trim();
  if (!l) return 'That control has no name I can be sure of.';
  if (ORDER_SPEND.test(l) || (page.takesPayment && /\border\b/i.test(l))) return `“${l}” places an order that may spend money — that one stays yours to press, even with your OK.`;
  if (PRESS_NEVER_EVEN_APPROVED.test(l)) return `“${l}” deletes, spends, changes access or moves your data — that one stays yours to press, even with your OK.`;
  return PRESS_APPROVABLE.test(l) ? '' : `“${l}” is not a button I press for you — I only press ones that send, save, publish, schedule or create.`;
}

