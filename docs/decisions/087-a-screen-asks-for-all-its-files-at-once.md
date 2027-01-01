# ADR 087: A screen asks for all its files at once, and only for its own

Date: 2026-12-31. Status: accepted for `RYT-288`. Amends ADR 040 (the library's link in the menu).

## Context

On a phone with a poor connection (1.6 Mbit/s, 150 ms, a processor four times slower) the party took 12 seconds to
open, the first time and after every release. Three causes, none of them the size of any one screen:

- **Every screen came with the application's frame.** The router loaded them with `import('@/features/characters')`,
  and also imported a small piece of the same index at the top. An index fetched on demand has to be whole, so the
  build joined the sheet, the inventory and the fight to the frame: 867 KB of scripts before the first screen.
- **Files were asked for one after another.** Each was known only when the one that uses it had come and run: the page,
  the texts, the frame, the layers of the campaign one inside another, the screen.
- **A release changed the name of nearly every file**, the libraries too, because they shared files with our code.

## Decision

1. **A feature's index offers its screens already lazy** (`features/<name>/screens.ts`). Nobody fetches an index on
   demand; `check:architecture` refuses it.
2. **`sideEffects` in package.json** says that our modules do nothing by being imported, except those listed. Without
   it an import of one name brings the whole index. An `import './file'` of a module that is not listed is refused by
   the same check: the build would leave it out.
3. **The boot script asks for the files of the route**: the texts right after the first paint, because they say that the
   application is loading, and all the others together once those are here and it runs. The build writes their names in index.html
   (`scripts/lib/boot-files.mts`) and the script chooses the sets by the language, the route and whether there is a session
   (`bootSets`). A part that is in no file stops the build. A file that fails there is marked for `failed-parts.ts`, which
   asks again; so it does now with a style that fails, which used to be left out.
4. **What comes next is fetched behind the first screen.** From My campaigns, the layers of a campaign and its first screen,
   once the page is still. In a campaign, four seconds after it opens, the screens of a game: party, sheets, inventory,
   fight, glossary and the DM's home. While everything came with the frame, a table that lost the signal could go on
   from one to another; it still can. Joining with a code, which works without signal, stays in the frame.
5. **Libraries, icons, drawings and texts have files of their own**, which a release leaves in the browser's cache.
6. **The styles of the screens stay together, in one file and in the order in which the application imports them.** They
   use each other's classes and count on who comes last. Divided by screen they weighed 50 KB less and three screens
   looked different; which ones depended on the way there.
7. **The offline worker takes the browser's copy** of a build file, and asks the server again only when that copy is not
   the file. It used to download again what the page had just fetched. It also keeps the frame, so that Reload after a
   release opens with it already there.
8. **An opening does not read the content library.** It did so on every visit, 0.9 seconds of the database for a super
   admin, to decide whether the menu showed a link that ADR 054 had left without anybody to see it.
9. **The rules of a campaign's packs come in one answer** (`get_campaign_rule_indexes`). The glossary asked for the index
   of each pack and category on its own: fifteen requests in a campaign with six packs, beside the ones of the screen, on a
   small database that then made all of them wait. A pack asked for alone, as when the DM takes a new version of it, is still
   asked for alone.
10. **A limit of weight** in `npm run check` (`scripts/check-weight.mjs`): the first paint, the frame and five screens.

## Alternatives rejected

- **Joining small files by size** (`entriesAwareMergeThreshold`): fewer files, and each screen brought pieces of others
  again: 850 KB.
- **One file per feature**: it is what there was.
- **Dividing the texts by screen**: 80 KB less at most, and a text asked for by a screen that does not have it shows its
  key. Not worth it now.
- **Keeping the campaign's data on the device to open without waiting**: a decision about private data, not about speed.

## Consequences

- A part imports the styles it uses. What another one brings is there only on some of the ways to it.
- A screen may arrive a moment after the change of route. `focusWhenReady` waits on the page while its target is not there
  yet, instead of taking the page's own focus for a decision of the person.
- What is asked for early is imported with `loadPart` or `lazyPart`: WebKit remembers a failed preload and answers the import
  from it, even after a reload, and without a second attempt one lost request kept Rytta shut on an iPhone.
  `tests/unit/boot-files.test.ts` looks at every import of those files.
- Nothing of the application has run when one of the files of index.html itself is lost, so the page watches over them
  (`watchEntry` in `boot-shape.ts`, RYT-289). It reads the file past the cache and, for a style, puts it again in its place;
  for a script it starts again, three times at most until the application runs. When that does not help, it says so with
  words and a button that are in index.html, with their own styles, because those of the application may be what is missing.
- A new screen of a campaign needs a line in `bootSources` to open as fast as the others. Without it, it works and waits.
- The pieces of a screen are many small files (some 130). The host serves them over one connection; a host without
  HTTP/2 would need them joined.
