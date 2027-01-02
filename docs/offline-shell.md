# Offline shell and connection state

RYT-128 (offline shell) and RYT-013 (realtime and recovery). Design chosen by the owner on
2026-11-21 from the options page: a connection line under the header (P1 A), the app with an
offline placeholder when a screen cannot load (P2 A), and a short confirmation when the connection
returns (P3 A).

## Offline shell

- The build writes `sw.js` next to `index.html` (`scripts/lib/service-worker.mts`, plugin
  `offlineShell` in `vite.config.ts`). Its scope is the build's base path (`/` on Cloudflare Pages,
  `/rytta-dnd-app/` in the browser tests).
- What it keeps: `index.html`, the manifest and the build files under `<base>assets/` (hashed),
  plus the brand, icon and empty-state images. The first visit hands over the files it loaded
  before the worker took control; later ones are kept as they are fetched.
- It keeps the frame of the app too (RYT-288), which the boot script asks for on every opening. A build file is taken from the
  browser's own copy, which the page has just fetched, and asked of the server again only when that copy is not the file.
- What it never keeps: anything from another origin (Supabase data, Auth, Storage, Realtime),
  `version.json`, legal pages, art and any request with a query string. No private campaign data
  is stored by the worker; the app's own session storage is unchanged.
- The app (not the worker) keeps the shell of the campaigns opened on the device: id, name, role
  and modules ([ADR 052](decisions/052-campaign-shell-on-device.md), RYT-160). After a reload
  without signal inside a campaign, the header names it, the navigation works and each section
  shows its title and the offline notice; the screens load when the campaign list does.
- Navigations to the app go to the network first; without signal the cached `index.html` opens
  and the screens show the offline line and placeholders.
- After a release the page is already of the new build while the former worker still serves it. The
  page tells the next worker everything it loads for as long as it is open, so the cache that stays has it
  (RYT-268); only a worker found in its first minute, which is of the same build. A device needs that one
  visit with connection after each release.
- One cache per build (`rytta-shell-<build id>`). A new deploy installs a new worker that waits;
  the version notice's Reload asks it to take over (bounded to 3 s) and the old caches are deleted
  when it activates. Navigations never come from the cache while online, so a stale shell cannot
  load.
- The same worker shows the notices on the phone (next section). They leave nothing in its caches.
- Where the worker is not yet in charge, a file of the page that is lost is asked for again by the page itself, and by itself
  (RYT-289, ADR 087). Without an answer in ten seconds it says "No se ha podido abrir Rytta." with its Retry.
  A screen or a sheet that is lost later has the same ten seconds for its second reading (`failed-parts.ts`).
- Development servers never register the worker. Browser tests block it except
  `tests/e2e/offline-shell.spec.ts`.

### The cheat sheet

RYT-268, [ADR 082](decisions/082-the-cheat-sheet-carries-its-rules.md). The DM's cheat sheet works without
connection on a device where it was opened before. It lies in the app's frame, not in a campaign's screen.

| Situation                              | Its button                                                                          |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| Signal lost with the page open         | In the header, as always                                                            |
| Reload inside a campaign               | In the header of the kept shell, if its role is DM                                  |
| The app opened on My campaigns         | In the header, with the mark and while there is no connection                       |
| Reload with a session that has run out | Over the sign-in page, which takes up to 8 s; in a campaign, if the kept role is DM |
| A device where it was never opened     | None                                                                                |

- **The mark**, `rytta-cheat:<user id>` in localStorage: `{ v: 1, kept, leaf }`. It holds nothing of a campaign
  and goes with the campaign shells on signing out.
- **Its files** (the leaves and the whole text of their rules in both languages) are with the build's own
  files, so the worker keeps them once they are fetched. The first opening fetches them; with the mark, every
  later visit asks for them when the page is idle, which leaves them in the cache of each new build.
- **What works**: the four leaves of rules, and each rule whole, without links to other entries and without
  the campaign's house rules. What belongs to the campaign loads when the connection returns; the sheet stays
  open meanwhile, at the same leaf, place and rule.

### Disabling it

- One device: open the site with `?no-sw` (for example `https://rytta.app/?no-sw`); every
  registration of the site is removed. Clearing the site data in the browser does the same.
- Everyone: remove the `offlineShell` plugin and the `registerOfflineShell` call in `src/main.tsx`,
  and publish a `sw.js` that unregisters itself:
  `self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', () => self.registration.unregister())`.

## Notices on the phone

RYT-264, [ADR 079](decisions/079-notices-on-the-phone.md). The worker's part is
`scripts/lib/push-worker.mts`; the page's is `src/features/push`.

- **A push** shows its notice in the place of the last with the same tag. With Rytta on screen it shows
  none, except on Apple, which takes a silent push for a fault and revokes: there it is shown and closed
  at once (`always`, decided by the server from the address). Data that cannot be read is a plain "Rytta"
  that opens the app, treated as on Apple because the browser is not known. On Apple the former notice of
  the tag is closed first; elsewhere the tag replaces it, and closing first would make it ring again.
- **A touch** sends `rytta-open` to the page of an open window (visible, then in that campaign, then any;
  a shared table screen last), which answers at once and goes by a link of the router; then that window
  comes to the front. The order matters: a touch allows one focus or one new window, not both. A page with unsaved work asks as with any link. What was typed in a dialog or a form without a
  guard of its own is asked for by `OpenFromNotice` (`src/app/router.tsx`). A window that does not answer in 0.7 s (a
  former build, a page still starting) is never moved: the screen opens in another one.
  Ajustes closes when a notice leaves the page under it.
- **Addresses**: only a campaign's start, party, combat, tabletop and inventory (`appPath`). The worker
  checks when it shows and when it is touched, and the page again. Anything else opens the start.
- **The worker in use must know how to show a notice.** Before subscribing, the page asks it
  `rytta-push?`. One of a former build says nothing: the newer one is asked to take over
  (`activateNewerShell`) and asked again; without an answer nobody subscribes.
- **What the device keeps**: `rytta.push:<user>` in localStorage, the id of its device and its switches.
  Without it an opening asks the server nothing about notices. `rytta.push.loose` is there while a subscription may exist that
  the server does not know: the next opening ends it.
- **Several tabs** share one subscription: whatever changes it runs under the lock `rytta-push`
  (`navigator.locks`, where there is one) and reads the mark again inside.
- **Signing out** ends the subscription and closes the notices before the session ends, in 2 s at most,
  also without signal; a session found to be over does the same. An account that finds a subscription it
  has no mark for ends it before anything else: it is of whoever used the browser before.
- The status bar's silhouette on Android, `public/icons/badge-96.png`, comes from
  `node scripts/icons/cut-badge.mjs`.

## Connection state

- `src/app/use-connection.ts` follows the browser's online and offline events. The line under the
  header (`ConnectionStrip`) says offline, reconnecting, "connection back · up to date" (3 s) or
  "could not update" with Retry. A polite live region announces each change once.
- "Up to date" only when every query on screen refreshed without error (RYT-161). When the 6 s wait
  ends with something still loading, the line says "connection back" and turns into "up to date"
  once everything has loaded (at most 30 s, then it goes away). When a screen failed on its own,
  the line says "connection back" for 3 s and the screen says the rest.
- "Could not update" means the backend does not answer: after reconnecting, if a query on screen
  failed or the refetch has not settled within 6 s, a request to `/auth/v1/health` decides. A
  screen's own error (no access, one failing call) is shown by that screen, not by the line.
- After a failed refetch, every screen keeps what it had (RYT-161): the campaign list and
  invitations, the campaign shell, party, sheet, inventory, shops, glossary, journal and combat.
  Offline, reconnecting or with the backend unreachable, the line is the only message. Otherwise
  the screen shows one quiet line above its data, "could not update; what you see may be out of
  date", with Retry (`StaleLine`, `src/features/campaigns/ui/stale-line.tsx`), however many of
  its queries failed. Losing access or the thing itself still replaces the data with its error.
- A secondary section that never loaded says so in place (the inventory inside the sheet, the
  glossary's homebrew, the Player's combat history). Combat keeps its own "updated N s ago".
- When the network returns, every query on screen is fetched again. Realtime channels re-subscribe
  by themselves and refetch on `SUBSCRIBED`. Coming back to a hidden tab refetches stale queries
  (TanStack Query focus refetch, 30 s stale time).
- Nothing that changes data is re-sent: mutations use `networkMode: 'always'`, so an action pressed
  without signal fails at once with its own message.
- Changing account clears the query cache and removes every realtime channel; screens are keyed by
  user and campaign, so their channels close with them.
- Published realtime tables (same list in `public` and `pre`): `campaign_roll_signals`,
  `encounter_signals`, `rest_requests`, `tabletop_live`, `trades`. RLS decides what each member
  receives (RYT-119 evidence).
- Player news (RYT-254, ADR 072): offline the bell and the bar dots keep the last count read, a kept
  campaign shell draws them too, the tray says it is offline and nothing is marked as seen until the
  connection returns. `news_signals` is in the realtime publication of `public` and `pre`; a poll every
  20 seconds covers a channel that is down.
