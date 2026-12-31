/**
 * Things that are built but not yet for customers.
 *
 * ── Why a flag and not an unmerged branch ──
 *
 * Because an unmerged branch rots. It drifts from `main`, stops compiling
 * against it, and the day somebody wants the feature they find a week of merge
 * work rather than a switch. A flag keeps the code in the build, typechecked
 * and tested on every push, and simply not reachable by a paying customer.
 *
 * ── Why the flag is the *environment*, not a boolean somebody edits ──
 *
 * `testing.protectedcentral.com` exists so that unfinished work can be used in
 * anger without a customer meeting it. So a rehearsing feature is fully live
 * there and on a developer's machine, and says "coming soon" on the real app —
 * from the same build, with no separate bundle to get out of step.
 *
 * ── Turning one on for real ──
 *
 * Move its name out of `REHEARSING`. That is the whole ceremony: one line, in
 * one file, reviewable on its own, and it goes live the next time staging is
 * promoted.
 */
import { isRehearsal } from './hosts';

/**
 * THE INCUBATOR: built, usable on the testing site, and deliberately not
 * offered on the live one yet. Each entry is listed in docs/INCUBATOR.md —
 * "what is in the incubator?" is answered there.
 *
 * `prospects` was here until 2026-10-01: OpenStreetMap alone was too thin in
 * too many towns to be a button every customer presses once and judges the
 * product by. It went live once it searched Google Maps on the owner's key,
 * with a per-workspace budget and nothing after a trial ends (routes/prospects.ts).
 * The name stays in `Feature` so the next held-back feature has a pattern.
 */
const REHEARSING = new Set<string>([
  /* `protron` (the floating chat) was here from 2026-11-12 and was released
     to live by the owner on 2026-11-13. Two of its parts came back on
     2026-11-14 (owner: "it keeps on failing", "that's making the thing
     complex", and the AppSumo review must not meet them half-finished): */
  'protron-live',    // real-time speech-to-speech (wizard and panel) and hands-free Talk mode
  'protron-hands',   // Protron working the screen: pointer, pressing buttons, typing into forms, driving the wizard; the site's film of it
  /* 2026-11-14, later the same day — owner: "just keep the floating Protron
     for the customer support and not for establishing and executing things". */
  'protron-acts',    // the floating Protron's executor: creating records, searches, workflow drafts, set-up plans. Off: Protron is support
  /* 2026-11-14 — owner: "hide the features of video editing and creating
     shorts from the live site … several problems there need fixing". */
  'video-studio',    // AI Video Studio's editing and Shorts (projects, editor, Quick Shorts, Repurpose). Off: only its Media Library is open
  /* 2026-11-18 — owner: reviews need a paid Google Maps key ("that needs $30 …
     by the time I arrange this money"), and the trade, shop and medical-billing
     side is not part of the current product. */
  'reviews',         // Reputation / Reviews (Google reviews read through the Maps key). Off: no menu, no Autopilot review solution
  'jobs-revenue',    // Jobs & revenue — the contractor lead-to-revenue ledger
  'online-shop',     // the Online shop and Autopilot's e-commerce store set-up
  'trade-services',  // the growth service for plumbers, electricians, HVAC and roofing: agreements, performance fee, industry snapshots, the trade microsites
  'medical-billing', // Medical billing (RCM) and its microsite
  /* 2026-12-10 — built and waiting for a first real call on testing: the
     Twilio number, the AI answering and calling out, the call log. */
  'phone-calls',     // AI phone calls (Customer Support → Voice → Phone calls). Off: the voice agent screen says calls are not switched on here
  /* 2026-12-10 — Phase 2 of docs/PROTRON-ROADMAP.md: the extension is loaded
     by hand until it is in the Chrome Web Store. */
  'protron-chrome',  // Protron for Chrome (Settings → Integrations). Off: the card is not shown
  /* 2026-12-12 — docs/CONSTRUCTION-PLAN.md (Al-Azeem Engineering): built on
     testing release by release, released by the owner when tried. */
  'whatsapp',        // WhatsApp Business (Settings → Integrations card, WhatsApp threads in the Inbox). Off: no card, no WhatsApp replies
  'construction',    // the Construction business type, Estimating (rate library, steel estimates) and what follows it. Off: not offered, no menu
  /* 2026-12-16 — docs/office-mode/SPEC.md: built on testing only; the owner
     tries it there first. The server also needs OFFICE_MODE=on (staging only). */
  'office-mode',     // the AI office: 3D office and Team page, hiring AI staff, the office bill (card / PayFast). Off: no menu, no toggle, /office says coming soon
  /* 2026-12-20 — docs/protron-sun/README-INTEGRATION.md: the owner asked for it
     on testing only, replacing the office as the main dashboard. */
  'protron-sun',     // the dashboard is Protron's sun (components/ProtronSun); the old dashboard stays at /reports. On: the Office toggle and menu are hidden
  /* 2026-12-20 — the owner asked for the Marketplace monitor with the sun's data. */
  /* 2026-12-26 — the owner: "I want to follow the payment plans like eXplee",
     then "Build with $30 free". Testing only: no price on live has changed. The
     server also needs PAYG=on (staging only). */
  'payg',            // pay as you go and credit, and the monthly plans sold as Agency and Agency Plus. Off: the plans and prices are exactly as they were
  /* 2026-12-31 — docs/CLIENT-FINDER-PLAN.md: the owner is moving the product to
     finding customers, everything else hidden "for now". Ask through
     services/clientFinder.ts, which also knows the old layout was asked for. */
  'client-finder',   // the left menu, the one-box home and only the client-finding screens. Off: the app is exactly as it was
  'marketplace-monitor', // Marketplace monitor (/marketplaces): your listings' public pages read daily. Off: no menu, the page says it is coming
]);

/**
 * Parked: off on BOTH sites until the owner asks for it back. Kept in the
 * build so it does not rot (see above), listed in docs/INCUBATOR.md.
 */
const PARKED = new Set<string>([
  'protron-speaks-first',  // the panel opening by itself (idle, errors, a frozen page) — owner, 2026-11-14: "only when it's clicked"
]);

export type Feature = 'prospects' | 'protron' | 'protron-live' | 'protron-hands' | 'protron-acts' | 'protron-speaks-first' | 'video-studio'
  | 'reviews' | 'jobs-revenue' | 'online-shop' | 'trade-services' | 'medical-billing' | 'phone-calls' | 'protron-chrome' | 'construction' | 'whatsapp'
  | 'office-mode' | 'protron-sun' | 'marketplace-monitor' | 'payg' | 'client-finder';

/** Whether this visitor, on this hostname, may actually use it. */
export function featureReady(name: Feature): boolean {
  if (PARKED.has(name)) return false;
  if (!REHEARSING.has(name)) return true;
  return isRehearsal();
}

/** True once it is out of the incubator, whichever site this is — for a price list, which must not sell what customers do not have. */
export const featureReleased = (name: Feature): boolean => !REHEARSING.has(name) && !PARKED.has(name);

/** True when it exists but is being held back *here*. Draws the "Soon" label. */
export function featureComingSoon(name: Feature): boolean {
  return REHEARSING.has(name) && !isRehearsal();
}
