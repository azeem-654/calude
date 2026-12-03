# Brief for a local session — every screen at phone and small-tablet size

Written 2026-12-03 by the cloud session, for the local session working in the
owner's Chrome on their Windows PC.

## Goal

The app has a new phone layout (bottom bar, Menu, new Home and Support
screens, light/dark/match phone — `docs/claude/app-ui.md`, "The phone layout").
Everything else is still the desktop screen squeezed to phone width. Go through
**every screen and every feature** at phone and small-tablet size on
**testing.protectedcentral.com**, and write down everything that is hidden, cut
off, overlapping, unreadable, unreachable or broken. Example the owner found:
on Contacts, a contact's full information is not visible in the first view;
part of it is hidden.

The cloud session fixes what you find. You report; you do not fix.

## Rules

- **Do not change code**, and do not push to `main` or `staging`. Do not
  promote to live.
- **Testing site only**: testing.protectedcentral.com, never
  app.protectedcentral.com. The owner is signed in there in Chrome.
- **Use features, but harmlessly.** You may open every screen, tab, menu,
  dialog and form, and you may create records **in the owner's own workspace
  only**, each named starting with `TEST mobile audit`, and delete them at the
  end. Never send an email, SMS, campaign or invitation to a real person;
  never publish a site, funnel, post or video; never connect, disconnect or
  change a provider, key, payment, plan, domain or setting that is saved;
  never pay for anything. If a test needs one of those, stop at the last
  screen before it is sent or saved, note it, and move on.
- **Ask the owner before anything that cannot be undone.**
- Never put a password, code, token or customer's personal details in the
  report, a screenshot or the chat. Blur or crop them out.
- When finished, write `docs/audit/2026-12-03-mobile-audit-results.md` (and the
  screenshots in `docs/audit/mobile-audit-2026-12/`) and push **only those** to
  the branch `local/results`.

## How to see the phone size in Chrome

The owner's way: right-click the page → **Inspect** → press the **Toggle device
toolbar** button (or Ctrl+Shift+M) → pick a device from the list at the top →
reload the page (so the app picks the phone layout from the start). Keep
DevTools open: device mode lasts only while it is open, and only in that tab.
If you cannot operate DevTools yourself, ask the owner to switch it on and pick
the device, then you drive the page.

Check each screen at these sizes (the phone layout applies up to 820 px wide):

| Device in Chrome's list | Size | Why |
|---|---|---|
| iPhone SE | 375 × 667 | small phone, short screen |
| Pixel 7 | 412 × 915 | a typical Android phone |
| Samsung Galaxy S8+ | 360 × 740 | narrow Android |
| iPad Mini (portrait) | 768 × 1024 | small tablet |

Do every screen at **Pixel 7 in light mode** first. Then repeat the worst
screens at the other three sizes, and once in **dark mode** (Menu → Appearance →
Dark). Also rotate the iPad Mini to landscape once: wider than 820 px, it should
switch to the normal desktop layout.

## What to check on every screen

1. **Sideways scroll.** In DevTools Console, run
   `document.documentElement.scrollWidth - document.documentElement.clientWidth`;
   anything above 0 is a page that wobbles sideways. Also swipe tables and rows
   sideways: is information hidden off the edge with no sign it is there?
2. **Hidden or cut-off information.** Columns, fields, names, emails, phone
   numbers, buttons or labels that are cut off ("…"), squashed, or missing at
   phone size but present on a computer. Compare with a normal-width tab if
   unsure.
3. **Overlaps.** Anything under the header or the bottom bar (especially the
   last row or the Save button at the bottom of a long page), dropdowns or
   panels that open off-screen, two things drawn on top of each other.
4. **Dialogs and sheets.** Do they fit? Can you reach the close button and the
   main button without the keyboard or the bottom bar covering them? Does the
   page behind scroll instead of the dialog?
5. **Tap targets and text.** Buttons or links smaller than a fingertip (about
   40 px), text too small to read, icons with no label whose meaning is unclear.
6. **Forms.** Every input reachable and readable; the keyboard does not hide
   the field being typed in (try one form with DevTools' "show keyboard" off
   and on if available); error messages appear next to the box they are about.
7. **Dark mode.** Text that becomes unreadable, white boxes on dark, images or
   logos inverted.
8. **Errors and speed.** Red errors in the DevTools Console; any screen that
   takes more than about 3 seconds to show its content, or freezes while
   scrolling.

## Screens

Go through **Menu**, top to bottom, every item, and inside each screen every
tab, filter, button, row, card, dialog and form it has. At least:

- **Home** (and "Full dashboard" at the bottom), **Support** (search, the
  filters, opening a chat and a ticket, replying is fine only on a `TEST`
  conversation you created yourself)
- **Contacts**: the list, a contact opened (all its details, tabs, history,
  notes, tags), Add contact, filters, lists, import (stop before importing),
  export (stop before downloading if it emails anything)
- **Unified Inbox**, **Customer Support** (every tab: Overview, Customers,
  Problem fixes, Conversations, Live help, Tickets, Forms, Submissions, AI
  agents, Knowledge, Widgets, Meetings, Delivery log, Voice, Settings)
- **Deals** (the board, moving a TEST deal, a deal card, its tasks),
  **Calendar**, **Booking pages**
- **AI Autopilot**, **AI Prospecting**, **Email campaigns**, **Funnels**,
  **Websites**, **Blog & SEO**, the social and video tools that are open on
  testing, **Reports**
- **Agency**, **Billing**, **Settings** (every tab), the account menu
- Owner-only screens: **Signups**, **Moderation**, **Lead directory**,
  **Snapshots**, **Platform services**, **Medical billing** (if open)
- The **help button** (Menu → Help and live chat) and **Report a problem**
  (open the sheet, do not send)
- The sign-in page and the sign-up page, signed out, at phone size

## Owner and customer must look different — check both

**Signed in as the owner** (azeem@…):
- Bottom bar: **Home, Support, Contacts, Menu**; Support shows a red count when
  somebody is waiting.
- Menu starts with **Supporting your customers**: Support, Problem fixes,
  Unified Inbox.
- Home shows the dark **Waiting for a reply in Support** card.

**Signed in as a regular customer.** Ask the owner for a customer account on
the testing site, or ask them to sign one up in a separate Chrome profile with
an address they own; never use a real customer's login.
- Bottom bar: **Home, Contacts, Deals, Menu**. No Support tab.
- Menu has **no** "Supporting your customers" block and **no** Problem fixes,
  Signups, Moderation, Lead directory, Snapshots or Platform services.
- Home shows the **AI Autopilot** card instead of the Support card (unless that
  customer runs a support desk of their own, with a widget, chat or ticket).
- Their own Customer Support is still reachable from Menu.

Report anything the customer can see that only the owner should, as **top
severity**.

## The report

`docs/audit/2026-12-03-mobile-audit-results.md`:

1. **Top 10**: the problems that most stop someone using the app on a phone.
2. **Owner vs customer**: each check above, passed or failed, with what you saw.
3. **Every finding**, one row each:

| # | Screen and place | Size | Theme | What is wrong | What should happen | Severity | Screenshot |
|---|---|---|---|---|---|---|---|

   Severity: **blocks use** (cannot do the task), **hidden information**,
   **looks broken**, **polish**.
4. **Screens with no problems**, listed, so the cloud session knows they were
   checked.
5. **Not checked, and why** (needed a real send, a payment, a provider, or
   could not be reached).
6. **TEST records** you made and confirmed deleted.
