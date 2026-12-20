# RYT-246 validation

## Data layer (20 December 2026)

- `20270211120000_campaign_ready_to_play.sql`: `create_campaign_with_content` takes the Player
  modules, a cover, the basic item set and a request id, all optional, so earlier three-argument
  calls keep working; the column default and `create_campaign` are unchanged; the basic set enters
  in the same transaction as the campaign; `count_basic_items`; `campaign_starts` with
  `get_campaign_start`, `update_campaign_start` and `undo_starter_items`; `campaigns.cover`
  returned by `list_my_campaigns_with_modules`; `take_pack_item` built on a shared draft helper
  with unchanged behaviour.
- PGlite: `campaign-ready.test.ts` (create with modules, cover, basic set and replay; bad input
  creates nothing; the server's basic set equals the storeroom's "basic" preset; denial for anon,
  outsider, Player, cross-campaign DM, removed DM and inactive member in both schemas).

## Security review

Verdict on this migration: sound, with denial tests missing for a removed DM, an inactive member
and the PRE schema, since added.

## Found on the way

`item_definitions_basic_key_check` requires a key that starts with a letter, so a pack item whose
reference starts with a digit cannot enter the storeroom today, by any route. The basic set skips
those items. It needs its own ticket.

## Checks

- `npm run check` on the integrated layer of the three tickets: 248 test files, 2400 tests, build
  included. Run after each round of fixes.
- Independent security review of the migration before any hosted change, verdict PASS after its
  findings were fixed and reviewed again (see below).
- Not done yet: nothing is applied to a hosted database; the screens, their e2e, captures, design
  critique and UI review; real concurrency and live delivery, which PGlite cannot show.
