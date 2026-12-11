# Build-4 audit fixes — hand-off (2026-12-11)

From `docs/audit/2026-12-06-build4-results.md` (branch `local/results`). Work is on
`staging` (testing.protectedcentral.com) and, since the third session, **live**
(promoted 2026-12-11 at the owner's word, `main` at `1e066340`); the Play
Console, `review@protectedcentral.com` and the owner's account were not touched.

## What changed

| # | Fix | Where |
|---|---|---|
| 1 | Graphics Designer light mode: the dialogs are portalled outside `.dz-gallery`, so their `--dz-*` colours were empty — "Use this template", "Create design" and the selected format chip were white on white. The overlay now carries the colours, and stays clear of the docked Protron panel (it covered the dialog's main button at 1280). | `SocialCreator/design/design.css` |
| 2 | Customers menu (and every group panel, the bell, tasks and appointments trays) solid in dark mode (`.pc-menu`). | `Layout/TopNav.tsx`, `TaskBadge`, `AppointmentsBadge`, `index.css` |
| 3 | Account menu: name or business first, the email once (alone when there is no name), badge only "Agency" for an agency that runs clients or "Client" for a client login. Same rule for Protron, which said "Hi aiautomationapp+…!". The phone's account button is the same menu. | `services/greetingName.ts` (`accountName`), `TopNav.tsx`, `protron/identity.ts` |
| 4 | One "Email & SMS" entry with tabs: Mailbox · Sending domain & deliverability · SMS. Old `?tab=deliverability`, `?tab=digital-setup` land on the domain tab (the latter scrolled to the domains); `?tab=sms` on SMS. Every in-app sentence naming the old entries was reworded. | `Settings/Settings.tsx`, `protron/actions.ts`, alert texts |
| 5 | Android "Download PNG": a download handler in the shell — saves to Pictures/Downloads › Protected Central (Android 10+) or opens the share sheet; the web app hands blob/data downloads to it. **Needs phone build 5.** | `mobile/customer/android/.../ShellDownloads.java`, `MainActivity.java`, `services/nativeDownloads.ts` |
| 6a | Booking page publish: a waiting publish goes at once after 4 s instead of restarting forever; the screen says the link works once it reads live; **Open Page** publishes first if the page is not live yet. | `Scheduling/Scheduling.tsx` |
| 6b | Calendar dots sit 7 px under the date's centre, clear of the number at every size. | `Scheduling/bookingPage.css` |
| 6c | The link is one line without `https://`, cut with an ellipsis; buttons wrap. | `Scheduling/Scheduling.tsx` |
| 7 | Customer Support Overview starts with **Put chat on your website** (shows the code to copy, or "Make my chat window" opens the form). On a phone the 13–15 tabs are a **Section** list. | `Engagement/Engagement.tsx`, `EngageBuilder.tsx` |
| 8 | Public **https://protectedcentral.com/delete-account**: the steps, what is deleted, what is kept and for how long. Linked from `/privacy` (in the text and the footer), in the sitemap, own title. | `Site/legalText.ts`, `LegalPage.tsx`, `App.tsx`, `lib/publicPages.ts`, `lib/industryPages.ts` |

Smaller ones:
- Conversations → Close: the row shows CLOSED at once, the thread is put away, a message says so.
- After deleting an account: the remembered "Continue as …" is forgotten and the sign-in page says "Your account has been deleted." (not "Your session ended").
- "Delete permanently" is grey until DELETE is typed.
- "Getting this working" shows no count until it has read ("0 of 0" is gone).
- Owner's funnel: no percentage when a step has more people than the one above (the 500 % / 560 %).
- Campaign example: "A spring offer: …" with no name when the business has none (was "from My workspace").

Not changed, with why:
- **"Appointments, 1 new" on a brand-new account:** not reproduced. The badge only counts real bookings in `crm_bookings` for that workspace (only the public booking form creates them), and a fresh local account showed no badge. Most likely the TEST account had a booking from the booking-link job. Left as is.
- **`review@protectedcentral.com` missing from Sign-ups & trials:** nothing in the code filters a domain. The list is every login with `role = 'agency'` and its own workspace. An address created as a client login (Agency & clients) or a team invite is not a sign-up, so it is not listed. Check how review@ was made. If it was made as a client, it is listed under Agency & clients instead.
- **Booking stall on live:** not reproduced locally (a new page published in ~2 s). The fixes above remove the endless wait I could find and make the screen honest. Recheck on testing with a fresh sign-up.

## Checked

- `npm run typecheck`, the Worker's `tsc`, `test:protron` (all passed), `test:hosts` (37/37).
- `test:forms` on a fresh database: **84/84 passed**, including the three Email & SMS tabs. To get there, two of its locators were scoped, because Protron's docked panel is also a dialog and has its own Send. The "Find businesses" dialog was also moved out from under that panel (its Close was covered), the same fix as the design dialogs.
- The real app (local Worker + D1, fresh code-only-style account named after its address) at 390 and 1280 (Customers menu at 1700, calendar at 1536), dark and light, no `pageerror`, no sideways overflow:
  - Graphics Designer, light: "Use this template" and "Create design" are ink buttons with white text. The selected chip "Portrait 4:5" is ink. The main button is clickable beside the docked Protron panel.
  - Customers panel, dark: solid (`.pc-menu`).
  - Account menu: the address alone, no badge. Protron: "Hi! I'm Protron…".
  - Settings: `/settings`, `?tab=deliverability`, `?tab=digital-setup`, `?tab=sms` each open the right tab. Neither old entry is in the menu. The tabs wrap at 390.
  - Customer Support: the card, then the Section list on a phone. "Make my chat window" opens the form, and after saving, the card shows the code.
  - Booking pages: "Booking page live" in ~2 s. The link is truncated neatly, and Open Page opens the page. Dots sit clear of the numbers at 390 and 1536.
  - Deleting an account: the button is grey, then red. Afterwards: `/login`, "Your account has been deleted.", no "Continue as", remembered sign-in cleared.
  - `/delete-account` at 390 and 1280: 200, its own title, steps and retention present. `/privacy` links to it twice.
- The Android Java compiles against the Android 14 API (with stubs for Capacitor and androidx). There is no Android SDK here, so build 5 on a phone is the real test.

## Needs a phone build

**Build 5 of the customer app** is needed for "Download PNG" (fix 5). The web half is harmless without it. Nothing else here needs a phone build. Build phone apps was not run.

## For Google Play

Set Data safety's **Delete account URL** to **https://protectedcentral.com/delete-account** — **testing was promoted to live on 2026-12-11 (third session), so this can be done now** (`OWNER-CHECKLIST.md`).

## The owner's product requests — built (2026-12-11, second session)

The owner said "build them all at once". All three are on `staging`; details in
`docs/claude/app-ui.md` (A, B) and `docs/claude/platform.md` (C).

### A. Sign-up asks the business type, then shows only matching features
- After the sign-up form succeeds, one screen asks: first and last name (filled
  from the password form when it had a real name), business name, **What kind
  of business?** (home services, health, beauty & wellness, professional
  services, shop or restaurant, agency, something else) and **What first?**
  (up to two). **Skip — show everything** keeps today's app.
- The menus (top bar, More, phone Menu) start without what that kind of
  business does not use; a goal keeps its modules. Hidden is only hidden:
  search finds it, its address works, and opening it puts it back.
- **Settings → Features**: a switch per module, the business type with "Use its
  starting set", and "Show everything".
- Existing accounts are not asked and keep everything. Accounts made by tests,
  invites or the API are not asked either (only the sign-up form marks a
  browser). Site-plan and AppSumo buyers are not asked: they already chose.
- **Second step, built (third session)**: per-type words and defaults —
  Contacts says patients / clients / customers, the quick Add form gains
  Address or Company, and an untouched booking page starts as that business's
  appointment (`docs/claude/app-ui.md`).

### B. Quick "Add customer"
- Contacts → Add opens **Name, Email, Phone (optional), Save**. **Advanced
  options** shows the full form with what was typed kept. Edit still shows
  everything. The top bar's "+" has **Add customer**, straight to the form.
- The form now sits above the trial's welcome card (which covered Save) and
  clear of the docked Protron panel.

### C. Simpler help
- **Report a problem** opens on **What's wrong?** and **Submit**, with "A
  screenshot of this screen goes with it · Don't send it" under the box. **Add
  more details, a voice note or a screenshot** shows the rest. One line makes
  the same ticket as before.
- Not changed: the help button's own widget (`public/widget.js`, the same file
  on customers' websites) — its ticket form is unchanged.

### Checked
- Typecheck; `test:protron`; `test:forms` on a fresh database **86/86** (the
  report-sheet checks now open it folded, and a server refusal naming a folded
  box must unfold it).
- The real app (local Worker + D1) at 390 and 1280, dark: sign-up through the
  form → the questions (name carried over at 390, an address-like name left
  blank), both refusals name their box, Continue stores the type and hides
  Video Studio/Blog/Shop for home services with "Online booking" + "More
  customers"; the More panel and the phone Menu drop them; opening
  `/blog-automation` by address put it back; a Features switch survives a
  reload; not asked again after reload or Skip. Quick add: 3 boxes → Advanced
  11 with the name kept → saved and listed; "+" → Add customer works, also
  while on Contacts. Report sheet folded, empty Submit refused, unfolds to the
  kinds and voice. No `pageerror`, no sideways scroll anywhere.
