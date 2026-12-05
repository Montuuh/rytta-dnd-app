# RYT-211 validation

Frontend delivered on 3 December 2026 (the journal, Give gold, Charge gold, promised rewards and
the rules C6 and H2). The database side is `supabase/migrations/20270108120000_gold_journal.sql`.
Design analysis: [economy-design.md](../../economy-design.md), [ADR 064](../../decisions/064-economy-treasury.md).

## What was verified

- `npx tsc -b`, `npm run lint` and `npm run check:architecture` pass for this ticket. Lint reports one
  warning in `src/features/shops/ui/stock-list.tsx`, a file this ticket does not own.
- `npx vitest run src`: 126 files, 939 tests pass. They include the gold arithmetic (even split with
  the cents rule, planning and refusals) and the rules C6 and H2.
- `tests/e2e/gold.spec.ts`, 390 px and 820 px, Spanish and English, default and parchment themes:
  52 pass. They cover
  - give evenly and per character, the cents note shown only when cents are left, the share written
    in the purse column, the reason required, Undo, and focus returning to the opener after Undo;
  - charge refusing a purse below zero before and after the server answers, with the true minus;
  - the journal: river per level (empty groups hidden), day headers, a run of nine or more sales
    folded into one line, an undone entry, a rebuilt entry that offers no Undo, paging, filter,
    focus on the entry after Undo, and its loading, empty and error states;
  - an undo the server refuses says why and keeps Undo;
  - Give gold tied to a quest (`Ligado a`);
  - the reward sheet handing its suggestion to Give gold; the loot drawer gold line; the optional
    reason on both character gold editors;
  - promises: create, edit, void from the form, reopen, Pay now after the quest completes, and the
    session close list; the C6 slip action and the H2 note in the Treasury;
  - axe (wcag2a, 2aa, 21aa), horizontal overflow and 44 px targets inside each open sheet.
- Regression: `treasury`, `quests`, `session-journal`, `inventory`, `reward` specs pass in the same run
  (201 passed, 22 skipped, with `characters` also run; 1 failure). `reward.spec.ts` (RYT-210) failed once per run in about one of three runs at English,
  parchment, on "focus lands on the page, not on BODY" and passed in the two reruns (22 of 22):
  a load flake in a spec this ticket does not own.
- UI review round (3 December 2026, F1 to F11): focus returns to the opener on Escape, confirm and
  close of Give, Charge and the journal, and on Escape of the promise form (assertions in
  `gold.spec.ts`); the Undo notice stays while it has focus or the pointer; the side drawer is full
  height at 820 px (measured) and only the phone sheet stops at 92dvh; the split control wraps at 150 %
  text (no label clipped, no horizontal overflow, measured); the loot gold line moves focus on add and
  remove; folds show a chevron; purse and name stay on one line in grouped entries; the resources
  editor says the reason is about the gold; Spanish plural for who cannot pay; an empty total asks for
  the total; Enter sends Give and Charge; Pay now on the C6 slip is a light button; Void is in the
  danger tone; the journal's Undo says its result inline instead of a toast.
- Fixture rules mirror the server's (`tests/e2e/fixtures/gold.ts`): charge and undo refuse a purse
  below zero, the journal is newest first, `balance_after` steps with each movement.

## Captures (390 and 820 px)

All in this folder, `-mobile` and `-tablet`: `give-*`, `give-done-*`, `give-linked`,
`give-from-reward`, `reward-give-button`, `charge-short-*`, `undo-refused`, `journal-top`,
`journal-entries`, `journal-older`, `journal-rebuilt`, `journal-undone`, `journal-loading`,
`journal-empty`, `journal-error`, `loot-gold`, `reason-gold-editor`, `reason-resources-editor`,
`promise-editor-*`, `promise-owed-*`, `session-promises`, `findings-c6`, `findings-h2`.

## Not verified

- Hosted Supabase: every RPC is a fixture mock; the server's rules are tested in
  `tests/database/gold-journal.test.ts` (PGlite, not hosted).
- The Treasury gold desk is another delivery's file; its own test lives in `treasury.spec.ts`.
- H2 fires at three or more unreasoned adjustments worth 5 % or more of the band target: this
  is the implementer's reading of the lead decision.
- Gold handed out from the loot drawer has no Undo.
- Independent UI review PASS on its third round (3 December 2026).

## Acceptance (3 December 2026)

The owner accepted RYT-208 to RYT-212 as Done after the combined UI review passed (Re-review 8)
and CI on `next` was green, without a check on a real iPhone or iPad or with VoiceOver. Those
layers stay untested. A WebKit accessibility-tree read at 390 px named every finding, purse
meter (value and status), section and dialog control.
