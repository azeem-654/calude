# Protron sun dashboard: drop-in build for Protected Central

Built 20 Dec 2026 against `azeem-654/calude` branch `claude/gohighlevel-app-testing-5sNjJ` (4e3a89b). Type-checked with `strict`, `verbatimModuleSyntax` and `erasableSyntaxOnly` like `tsconfig.app.json`. Testing site only: put it behind the new flag and do not promote.

Preview (same components, sample data): `docs/protron-sun/preview/` (stand-alone page source; not part of the app build), live at https://claude.ai/artifact/RUG3b1G4rrUQLFbhbUzs43. Screenshots: `screenshots/`.

## What it is (revised 20 Dec, 13:05: screens stay on the map, several open, movable; Shorts and blog screens)

The main dashboard becomes Protron's sun, on one endless canvas (drag, wheel or pinch to zoom, Escape to close or zoom out):
- **Centre:** Protron as the app's own moving orb (`OrbAvatar` from `shared/UserFace.tsx`, the milky glass sphere with the blue, violet and pink ribbon), on a lilac halo with its 8 abilities around it. The scene keeps the orb element on the centre and scales it with zoom; it swells a little with Protron's voice; one spoke per built-in service (24, `services.ts`, names and paths from `navModel.ts`): status segments, health %, a capsule for the week's volume, and the service's orb and name. Click a service to light up the workspaces that use it.
- **Outside the ring:** every business workspace as a **work block, already open**: its orb (tied to the sun by a string with data flowing in), a card per service it uses (each card linked to that service's orb on the ring), and every piece of work fanned out from its card with its number and status (up to 8 per card, "+N more"). Blocks keep well clear of the services ring (`CLEAR`, 760 world units past the ring) and of each other (`BLOCK_GAP`, 160), pushed outward until nothing overlaps, so the map keeps growing as workspaces are added. Links from a block's cards to the services ring are drawn only for the block or service you hover or open, so the map stays calm. Far out, a block shows its name and status bars; zoom in and every name and number appears.
- **Live view:** click any piece of work and its **real screens** open on the canvas beside the block, side by side (`LiveScreen.tsx`, a DOM element the scene moves and scales every frame). Each screen is one of `WorkItem.screens`: the module's own page in the app (`app`), a published site (`site`), a site in the customer's Chrome (`chrome`), or the summary card (`preview`). A website opens three: the live website, the website editor and the form replies; an email campaign opens its editor and its results; a Short or video opens its player and its editor; a blog post opens the live post and the blog editor; a listing opens the site form in Chrome and the marketplace monitor. The screen Protron is working in is lit, with its pointer, the words it types and a line on what happened.
- **Several views at once, all on the map:** each piece of work you click (or Protron opens) keeps its view open beside its block, in the nearest free spot: views never open on top of each other, a work block or the services ring, and when several are open the map frames them all if they still read at that size; every view pans and zooms with the map (the wheel over a view zooms the map). Drag a view by its top bar to put it anywhere. Clicking a view brings it to the front and makes it what "this" means when you talk to Protron. Each view has its own ×; "Close N screens" closes all; Escape closes the one in front.
- **Working in a window with the mouse:** a window you haven't clicked into lets the wheel zoom the map, and its embedded pages sit under a clear cover. Click a screen in it and, if it is too small to work in, the map first zooms that screen up to working size (that click only zooms); after that the whole window is yours: the cover lifts, the wheel scrolls it, every click, drag and keystroke goes to the real page (buttons, tabs, fields, the video player), and its border turns orange with "In use". Move the mouse off it and it hands the mouse back to the map. The top bar always drags the window. An edit in the editor screen shows on the live screen beside it once the page saves or previews, as it does in the app today.
- **Toolbar:** All workspaces, Find a workspace, zoom, Fit, Hide panel (the map takes the full width).
- Rays follow Protron's voice level; a pulse ring while listening or working; Protron's pointer moves to what it is working on.

## Files (copy into the repo at the same paths)

```
src/components/ProtronSun/types.ts               data shape (Network, SceneEvent, SunCommand, SUN_EVENT)
src/components/ProtronSun/services.ts            the 24 services on the ring
src/components/ProtronSun/icons.ts               canvas line icons
src/components/ProtronSun/sampleNetwork.ts       sample network (preview, ?demo=sun)
src/components/ProtronSun/scene/paint.ts         sprites and drawing helpers
src/components/ProtronSun/scene/Scene.ts         the canvas: sun, spokes, work blocks, live-screen placement, camera, input, LOD
src/components/ProtronSun/scene/liveSize.ts      screens per item and the live view's size
src/components/ProtronSun/LiveScreen.tsx         a piece of work's live view: its real screens side by side (embedded pages), or a host's own renderer
src/components/ProtronSun/ProtronSunDashboard.tsx  host: canvas, toolbar, side panel, ask bar (adapter-based)
src/components/ProtronSun/DetailPanel.tsx        side panel
src/components/ProtronSun/AskBar.tsx             text box and Talk live
src/components/ProtronSun/protronSun.css         styles (ps- prefix)
src/components/ProtronSun/ProtronSunPage.tsx     the in-app page: wires the real Protron
src/services/network.ts                          client for /api/network.php
src/services/protron/sunBridge.ts                window events: caption, live, step
src/services/protron/sunActions.ts               read-tier actions: sun_overview, sun_open_workspace (with `item`: opens its live screen), sun_show_service; showLive() for handlers
worker/src/routes/network.ts                     /api/network.php
```

## Wiring (small edits to existing files)

**Done 2026-12-20** on `claude/gohighlevel-app-testing-5sNjJ`, testing only (see
`docs/INCUBATOR.md`, `protron-sun`). Differences from the list below: the sun
actions are added to `ACTIONS` only where `protron-sun` is on (live is never
offered a map that is not there; `test/protron.test.mts` checks it, and
`test/protronSun.test.mts` checks the three on the testing host); the
`ASSIST_SYSTEM` line says "when ACTIONS lists them"; embed mode is read once
per frame (a link clicked inside a view stays bare), runs none of the
background loops, and hands an Escape the page did not use to the map
(`{ type: 'back' }`); the dashboard uses its own width (a container query,
`ps-page`) rather than the window's, because Protron's docked panel leaves a
1024px window ~600px; the page sizes itself to the room under the top bar and
trial bar.

1. `src/services/features.ts`: add `'protron-sun'` to the REHEARSING list and the `Feature` type.
2. `src/App.tsx`: in `HomeScreen`, when `featureReady('protron-sun')` and not a phone home, render `ProtronSunPage` (lazy, like `Dashboard`); keep the old dashboard at `/reports` or behind a "Reports" link.
3. `worker/src/index.ts`: `import { handleNetwork } from './routes/network'` and add `'/api/network.php': handleNetwork` to `ROUTES`.
4. `src/services/protron/actions.ts`: `import { SUN_ACTIONS } from './sunActions'` and spread `...SUN_ACTIONS` at the end of `ACTIONS`. Add a test row per action in `test/protron.test.mts` (read tier, args checked).
5. `src/components/Protron/Protron.tsx`, the `PROTRON_OPEN` listener: when `detail.talk === true` open the panel and start Talk live (the same path as the Talk live button); when `false`, stop it.
6. `src/components/Protron/ProtronPanel.tsx` (import from `services/protron/sunBridge`):
   - in the LiveVoice `onCaption` handler: `emitCaption({ role, text, final })`;
   - in `onState`: `emitLive(true)` on `'live'`, `emitLive(false)` on `'ended'`/`'error'` and on Stop;
   - where a step card is shown: `emitStep({ text, kind: 'work' })`, and `'done'`/`'stop'` when a run finishes or is stopped.
7. Live prompt (`worker/src/routes/live.ts` `ASSIST_SYSTEM`): one line, "On the dashboard, use sun_open_workspace / sun_show_service to show the customer what you are talking about before you work on it."
8. Hide the Office toggle and menu while `protron-sun` is on (`office-mode` stays off; nothing deleted).
9. **Embed mode** (for the real screens). `src/components/Layout/` (the app shell): when the URL has `embed=1` **and** the page is inside a frame (`window.self !== window.top`), render the route's page alone, without the top menu, icon rail, Protron panel, banners or the bug button. Same origin, same sign-in, nothing else changes. Pages that read a query to open one record need to honour it: `/marketing?campaign=<id>` (and `&tab=results`), `/websites?site=<slug>` (and `&tab=forms`), `/funnels?funnel=<id>` (and `&tab=submissions`), `/blog-automation?post=<id>`, `/video-studio?tab=shorts&item=<id>` (and `&view=play` for the player alone), `/scheduling`, `/calendar`, `/sell?tab=channels`. Where one doesn't yet, it shows the module's list, which is still the real screen. Check the worker's `X-Frame-Options` / CSP `frame-ancestors` allow `'self'`.

## Speed

The map redraws every frame only while it moves (pan, zoom, fly, Protron's pointer). Standing still it redraws about 30 times a second for the flowing data, and while the pointer or keyboard is inside a live view about 8 times a second (`scene.setQuiet`), so the screen being edited answers at once. Views and the orb are moved by writing their transform only when it changes; the canvas is drawn at no more than 1.5× pixel density; no backdrop blur or filter sits over the moving canvas; `LiveScreen` is memoised so captions and steps elsewhere don't redraw open views.

## Live screens: what the server sends

`WorkItem.screens` (types.ts, `LiveTab[]`, up to 3) says which real screens a piece of work opens. `network.ts` should send them per item, e.g. for a website `[{ id: 'site', label: 'Live website', kind: 'site', src: '/s/<slug>' }, { id: 'editor', label: 'Website editor', kind: 'app', src: '/websites?site=<slug>' }, { id: 'forms', label: 'Form replies', kind: 'app', src: '/websites?site=<slug>&tab=forms' }]` (sampleNetwork.ts `screensFor` has the full set). Without `screens`, one `app` screen opens at the item's `path` (or its service's path). `app` and `site` screens are the real pages in embed mode; a `chrome` screen (another site, worked in the customer's Chrome) shows the summary card, since another site can't be framed. Protron's handler says which screen it is in with `showLive({ itemId, screen: 'editor', ... })`; inside an embedded page Protron's own cursor (`ProtronCursor`) shows where it clicks. `sun_open_workspace` with `item` opens a view (others stay open); `{ type: 'closeLive', itemId }` and `{ type: 'closeAllLive' }` close them. `onLiveChange` reports the view in focus, so "this" in a request means that piece of work.

`WorkItem.preview` (types.ts) is what a live screen shows. Fill it from the module's own record: for an email campaign its from-name, subject, preview text, heading, first paragraphs and button label; for a listing its site, title, price and fields; for a store its products, prices and notes; for a page its address, heading and section names; for booking pages the week's slots and bookings. Never contacts or message bodies sent to people. Without `preview` the screen shows the item's number and a link into the module.

While Protron changes a piece of work, its action handler calls `showLive({ itemId, working: true, cursor, typing, patch, banner })` (sunActions.ts) so the customer watches it happen, then `showLive({ itemId, banner: 'Draft saved. Nothing sent.' })`. The rules in `docs/claude/protron.md` don't change: sends, publishes, price changes and posts still need the customer's yes.

## Data: what is real in v1

`/api/network.php` returns business workspaces from `crm_projects`, each with its recent AI Autopilot steps (`crm_autopilot_actions` per `project_id`: done = on track, awaiting = watch, failed = needs work), the last hour's step count as the string's flow, and 7-day totals for Email and SMS (`crm_delivery_log`) and Autopilot. Every other service shows no volume and no items until its counter is added in `COUNTERS` and its items per project are added to the workspace groups. The map leaves out what is null; it never shows a made-up number. Next counters to wire, in order: booking pages, funnels, websites and blog, reviews, inbox, video and Shorts, prospecting, deals, quotations.

## Checks before reporting

- `npm run typecheck` / build, the existing tests, plus the new action tests.
- On testing: click a screen of a small window: it zooms to working size, then its buttons, fields and video controls respond. An email campaign, a website (three screens), a Short (player and editor), a blog post and a listing each open their real screens in embed mode with no app chrome inside; several stay open together, each drags by its top bar and zooms with the map; clicking into a screen lets you edit there.
- On testing: the sun view and workspace view at 1440, 1024 and 390 wide; zoom, pan, pinch; click a service, a workspace, a card, an item; Escape goes back; reduced motion stops rotation and flow.
- Talk live from the ask bar starts the same live session as the panel; captions and steps appear; Protron can call `sun_open_workspace`.
- Report what was built and checked, at which widths, and what is left. Do not promote to live.
