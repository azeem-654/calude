# Google Play — local results, 2026-11-25 to 2026-11-30

Local session on the owner's Windows PC, working in the owner's Chrome (Play Console signed in as the developer account "Evergreen Apps CA"). Brief: `docs/audit/LOCAL-SESSION-PLAY-BRIEF.md`. No secrets are in this file. Owner checklist item 27 on `staging` is up to date and has the same facts.

## Where it stands

| Step | Status |
|---|---|
| Both apps created (owner chose both, not one) | **Done.** `com.protectedcentral.app` (Protected Central) and `com.protectedcentral.support` (PC Support) |
| Upload key + `ANDROID_*` GitHub secrets | **Done.** A **new** upload key was made 2026-11-29 (the old one was never found). The owner keeps it outside the repo. **Build phone apps #2** (1.0, build 2, from `main`) is signed. **The next upload must be build 3.** |
| Internal testing | **Done, both apps.** Testers: the "Owner" list and list "1". Install links are in checklist item 27. |
| Store listing | **Done, both.** Texts from MOBILE-APPS part 6, icon, feature graphic, 4 phone + 2 + 2 tablet screenshots. Marked "not AI-generated": icons are script-drawn and screenshots are real screens. |
| Category, contact | **Done.** Business; support@protectedcentral.com and https://protectedcentral.com (shown publicly) |
| Privacy policy / ads / government / financial / health | **Done.** https://protectedcentral.com/privacy; no ads; not a government app; no financial features; no health features |
| Data safety | **Saved as a draft.** 14 data types (incl. voice notes, screenshots), collected and not shared, encrypted in transit, deletion explained on /privacy. Play won't take it until Target audience is done. |
| Content rating | **Done, both (2026-11-30).** IARC terms accepted at the owner's yes; contact email support@ (see below) |
| App access (review account) | **Waiting on the owner.** See "review@" below |
| Target audience (18+) | **Blocked** until App access is done |
| Closed test, 12+ testers for 14 days | **Not started.** Required for a *personal* developer account before production |
| Trader status | Declare in Play Console by February 2027 |

## Content ratings

**PC Support:** Social or Communication → Communication. Answers came from the code:

- Precise location shared: No
- Digital goods sold: No (plans are hidden in apps, `canBuyPlans`)
- Block users: **No.** There is no block-a-visitor feature.
- Report users or content: **No.** "Report a problem" is for app bugs, not a person or message.
- Chat moderation: **Yes.** `contentGate` screens `chat` in both directions.
- Invited friends only: No

Result: general ages, "Users Interact"; PEGI "Parental guidance".

**Protected Central:** All Other App Types.

- No rating-relevant content in the package.
- Users interact: Yes. User-generated content is not the main content, with no public nudity or violence.
- Block / report: No. Chat moderation: Yes.
- Online / AI content: Yes, with no violence, sex, offensive language or drugs.
- No age-restricted goods, location sharing, digital goods, browser or news.
- Cash rewards: **No** (see the code change below).

Result: ESRB Everyone, PEGI 3, USK all ages, 3+ elsewhere, "Users Interact".

## Code change, pushed to `staging` at the owner's explicit request

Commit `db43bb8`: **Phone apps: hide the affiliate program; content ratings done for both**. CLAUDE.local.md says this local session doesn't push app code. The owner told it to this time ("Yes, push to staging").

- **Why:** the Affiliate program (40% cash commission) could be opened inside the apps, so "cash rewards" had to be Yes. That rated Protected Central ESRB Mature 17+, PEGI 18, and Germany "Gambling with Cash Payouts". The owner chose to hide it in the apps instead.
- **What:** `canJoinAffiliate()` in `src/services/nativeApp.ts` (false inside either app's user agent). The `/affiliate` entry is in `HELD` in `navModel.ts`, so it's out of the menu, palette and rail. In `App.tsx`, `/affiliate` redirects to `/` inside an app. The website is unchanged.
- **Test:** `test:nativeapp` has a new round: the app sends `/affiliate` home and lists no link, and the browser opens it. Locally, 14/14 passed against `wrangler dev`. ESLint is clean. `npm run typecheck` shows only the existing Windows `Changelog.tsx`/`changelog.ts` casing errors.
- **Not checked:** a positive control that the browser's menu DOM holds the `/affiliate` link. The local server's 5-sign-ups-an-hour limit stopped it.
- **Must be live before either app is sent for review.** The apps load app.protectedcentral.com, and the rating says "no cash rewards".

## For the cloud session to consider (no code was changed for these)

1. **Block and report in chats.** Google Play's user-generated content policy expects apps where people exchange content to let users report objectionable content and users, and to block them. Neither app has either today; the ratings say so honestly. A review could raise it.
   - Suggestion: a "Block this visitor" action on a conversation (stops their widget messages reaching the inbox).
   - Also a "Report" action that files into the owner's `/moderation` queue.
   - If added, the content rating answers should be updated to Yes.
2. **An account-deletion page.** Play's Data safety asks for a deletion link. A dedicated public page (e.g. protectedcentral.com/delete-account) explaining how to delete the account and data is safer than pointing at /privacy.
3. **Next Android upload** must use build number 3.

## review@protectedcentral.com

Play needs a working login for reviewers under **App access → Sign in details**.

- **Mail history:** the six company mailboxes (support@, azeem@, ceo@, sales@, marketing@, accounts@) were set up by a local session on 2026-11-23 (`docs/audit/2026-11-23-email-setup-results.md`). They send through Cloudflare Email Service and receive via "Receive mail here" → Worker `crmpro`. They were made in the app on live, not by the cloud session.
- **Why review@ needs a mailbox:** a password sign-up sends a six-digit code to the address once the install has a mailbox (`auth.ts` register, `installMailbox`). So review@ has to receive mail before the account can be made.
- **Done 2026-11-30 (receive only):** the owner no longer had the Cloudflare token, and a new mailbox's *sending* side asks for it. review@ only has to receive the code, and the code is sent from support@ (System email). So the mailbox **Review** `<review@protectedcentral.com>` was saved in the owner's workspace with plain **Save**: Cloudflare Email Service, account ID filled, **no token**. Its list row says "Sending: not set up", which is correct. Platform services → **Receive mail here** used the token already saved there. It now shows "Receiving here", and Cloudflare routes review@ → Worker `crmpro`.
- **Not yet tested:** a real mail arriving at review@. The first one will be the sign-up code.
- **Owner next:** sign up review@ in a private window on app.protectedcentral.com. Read the code in the Unified Inbox (owner's workspace), set a password and add a little sample data. Then enter the email and password in Play → App access → Sign in details for **both** apps. The password goes only into Play, never into a file or chat.
- **Small UI finding:** right after "Receive mail here", the row still read "Sends only — mail to it does not arrive anywhere here". A few seconds later it showed "Receiving here" with a "Done." note. The mailbox list on Email & SMS also still says "Sends through Cloudflare, which does not receive mail" for receiving addresses (already noted 2026-11-23).

## Owner's list after this

1. Promote testing to live, so `db43bb8` is live.
2. Make the review account (review@ now receives) and enter it in Play for both apps.
3. The local session then does Target audience (18+) and submits Data safety.
4. Recruit 12+ testers for a 14-day closed test, then apply for production.
5. Apple Developer Program, push alerts (Firebase / APNs) and trader status remain from item 27.
