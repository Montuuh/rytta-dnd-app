# RYT-257 validation

Decisions: [design.md](design.md) and
[ADR 074](../../decisions/074-one-search-over-what-the-reader-already-has.md).

## What was built

- `src/features/search`: the magnifier, the sheet and panel, one hook per kind over the queries the
  pages already use, the documents, the ranking, the best answer and what shows before typing.
- `src/shared/lib/text-search.ts`: the scoring the search and the glossary page share.
- `src/features/glossary`: the page opens on its categories, the licence folds to one line at the foot,
  the reference sheet goes back to the search it was opened from, and the recent entries are kept per
  account.
- The DM's quick switcher is gone; its panels, actions and shortcuts are in the search.
- The campaign name in the phone header wraps to three lines before it is cut.
- No migration.

## Checks

- `npm run check` green on 22 December 2026 on `a74aa668`: 306 test files, 3131 tests, build included.
- Database: `tests/database/search-visibility.test.ts` holds one hidden thing per kind and checks who
  receives it from every read the search uses.
- e2e on private configurations: `table-search.spec.ts` 77 passed; the search's wider set 369 passed;
  glossary and pack rules passed at their sizes. The only failures were the sign-in checks that expect
  the standard port.
- Full suite on the standard configuration: Pending at the time of writing.

## Cost

- Opened cold: about 12 requests for a Player and 10 for the DM. None while closed, and an open search
  does not poll.
- An idle page loads none of the search; the first touch brings 44 kB gzip.

## Defects found on the way

- **House rules leak, fixed.** With the glossary turned off mid-session a Player went on reading the
  house rules from the cache, and so did the DM in Player view. They leave with the module now.
- **WebKit keeps a failed module preload after a reload.** A part of the application that failed to load
  once kept failing. Handled for the search (`src/shared/lib/failed-parts.ts`); the application's other
  lazy parts still have it.

## Design critique

Fixed from it:

- a spell answers with its dice and reach; its description used to fill the answer before them;
- Enter does nothing on an empty field;
- the cross clears the words before it closes;
- the search costs nothing until it is first touched;
- a glossary category carries its name and shows its first entry at once.

Left on purpose: results carry icons, not painted thumbnails.

## UI review

Pending at the time of writing.

## Not verified

- Real sessions on the test schema.
- A real phone keyboard.
- iOS Safari.
- A screen reader.
