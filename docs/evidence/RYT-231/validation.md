# RYT-231 validation

Creature picture in the create and edit forms with the art prompt, and a flat bestiary list
when sorted by challenge.

## Decisions

The owner chose P6 A and P7 A on the options page (16 December 2026).

- The creature editor and the quick creature open with a picture block: the picture, the
  table token, Change, Copy art prompt and Remove (or Restore the original art). Nothing
  uploads while the form is open; the pick (`creature-picture.ts`) is applied after the
  creature is saved, when it has an id and a revision. If the picture fails, the creature is
  saved and the form says so with Retry and Close without the picture.
- The content library editor stores stat blocks itself and has no picture block.
- Sorting by challenge rating is one list or grid with no headings and no jump bar; each row
  and card shows its rating. Sorting by type keeps its headings and by name its letters.

## Checks

- `npm run check`: exit 0.
- e2e `bestiary` on identity-mobile, identity-tablet and identity-desktop passed, including
  the new "RYT-231 a new creature takes its picture and the art prompt from the form; the
  picture goes up once it is saved" (no upload before save; the template has a `.webp` image
  path and revision 1 after).
- Captures: `quick-empty-*`, `quick-picture-*`, `editor-es-hearth-*`, `bestiary-cr-*` in
  `docs/evidence/ui-review/ryt-230/`.

## Not tested

- The full editor's picture upload end to end (the quick creature path covers the shared code).
- The clipboard fallback in this form (the shared `CopyArtPrompt` is covered elsewhere).
- Hosted storage: the runs used the e2e fixture backend.
