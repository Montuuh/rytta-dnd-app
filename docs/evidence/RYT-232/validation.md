# RYT-232 validation

The party level moves to the DM party view: a strip with raise and undo, plates marked for
level up, the settings panel removed.

## Decisions

The owner chose P5 B on the options page (16 December 2026) after the audit: the party level is
the server's gate for level up and the treasury reads it, so it stays, but as a strip at the
top of the DM Party view rather than a separate panel.

- The strip shows the level, how many characters are below it, Raise to N (one tap, then
  Undo) and Another level (stepper and Clear). `?level=set` opens the stepper once.
- DM plates below the party level say «Puede subir a nivel N» under the Player.
- The DM centre no longer lists a Level panel; `?panel=level` (with `do=set`) redirects to the
  Party view. The home, treasury and reward links and the switcher action point there.

## Checks

- `npm run check`: exit 0 (unit tests for `partyLevelHref`, `parseDmPanel('level')` and the
  strip helpers).
- e2e `level-up`, `identity`, `quick-switcher`, `characters` on identity-mobile,
  identity-tablet and identity-desktop passed after the panel tests were pointed at the strip.
- Captures: `party-dm-*` in `docs/evidence/ui-review/ryt-230/`.

## Not tested

- Hosted data: the runs used the e2e fixture backend. No database change.
