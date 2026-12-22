# RYT-258 validation

Decisions: [design.md](design.md) and
[ADR 075](../../decisions/075-chronicles-opens-on-a-cover-and-grows-with-the-table.md).

## What was built

- `20270222120000_chronicle_cover.sql`: `chronicle_chapters.written` and `shared_at`,
  `session_publications.saved_at`, `private.chronicle_places`, and the RPCs `get_last_summary`,
  `write_chronicle_summary` and `open_chronicle_place`; `get_chronicles` carries the shelf.
- `20270223120000_session_summary_in_the_episode.sql`: the session close writes the summary into the
  episode's chapter, the journal leaves the old recap alone and the recap reads return the last summary.
- `src/features/chronicles`: the cover, the episode page, the summary editor, the view with both texts,
  the last step of the close and "La última vez" in Grupo and `/session`. "Episodio 3" is written out
  everywhere.

## Checks

- `npm run check` green on 22 December 2026 on `a74aa668`: 306 test files, 3131 tests, build included.
- Database: `tests/database/chronicles-cover.test.ts`, public and PRE: denial for anon, outsider,
  inactive member, Player with the module off, a DM of another campaign and an OAuth token; sharing; the
  shelf; the close; existing data byte-equal.
- e2e on private configurations: `chronicles-cover.spec.ts` at 390, 820 and 1440; summary, close, session
  journal, book, blocks and live notes 140 passed, 16 skipped; a wider Crónicas run 556 passed. The only
  failures were the sign-in checks that expect the standard port.
- Full suite on the standard configuration, 22 December 2026 on `688f79b4`: 2996 passed, 457 skipped, 24 failed in one run on a loaded machine; all 24 passed when repeated alone. One of them, a glossary check that opens several pages in a row, had failed at the three sizes for lack of time and now has a longer limit.

## Security review

First verdict changes required:

- the shared mark outlived the text: a later private summary was read by Players with the module off;
- an untick of "Los jugadores lo leen" was lost when the close was retried;
- the published client's close could fold into a Player's chapter;
- three low findings.

All fixed. The second pass asked for one more line; with it, passed.

## Hosted (22 December 2026)

Both migrations applied to production and the test schema, after a dry run of each.

| Migration                                        | md5 of the stored statement        | Bytes |
| ------------------------------------------------ | ---------------------------------- | ----- |
| `20270222120000_chronicle_cover`                 | `f95f1c54ca9c6808d61d54e3c916ba03` | 31058 |
| `20270223120000_session_summary_in_the_episode`  | `1e27dc7461c413f1859f4193e027fef6` | 20483 |

- Before applying, the hosted bodies of the six recreated functions matched the repository.
- Existing chronicle data is identical by count and md5 before and after.
- Anonymous and outsider probes refused.
- The published client's open, close, retry and save were verified in the test schema and rolled back.
- With the module off, an unshared summary is not returned.

## Design critique

Fixed from it:

- closing a session never loses a typed summary: it stays on the device, and leaving or skipping asks;
- choosing between two people's texts says what is lost;
- the save row stays in reach on a phone;
- the title reads on every painting at any text size.

Left on purpose: the box in the session close has no picture (it is chosen on the episode's page), and
the desktop checks of Crónicas run at 1440, not 1280.

## UI review

Two rounds on 22 December 2026, rendered by the reviewer in a browser at 390, 820 and 1280, both themes and languages, at 150% text, with storage working and refused and slow and failed answers.

- Round 1, changes required: a typed summary could be lost on some ways out when the browser refused to keep a copy; with Crónicas off, the DM's Player view showed a summary that was not shared; focus was lost on two ways back.
- Round 2, PASS on source digest `fb37a01169a46a17931887aad15a91cdee7725bbb72fffb62941bf83cc9c66ad`. Only the search changed afterwards, and its last review saw Crónicas and Grupo unchanged on `b57de5d8`.

Left open, not blocking and earlier than this ticket: the Álbum overflows on a phone at 150% text (RYT-256). The reviewer read the cover as the table's own book.

## Not verified

- Real sessions on the test schema.
- Closing a session with notes on the hosted project.
- A real phone keyboard.
- iOS Safari.
- A screen reader.
- Real concurrency.
