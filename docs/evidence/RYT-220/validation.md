# RYT-220 validation

Started on 3 December 2026 after the item proposals options page (P1 A, P2 A: a Player's proposal
carries a picture and the art prompt). Implemented on 3 and 4 December 2026 with RYT-221 to
RYT-225, which share this rollout.

## Database

- Migration `supabase/migrations/20270113120000_item_proposal_pictures_and_changes.sql`:
  `item_proposals.image_path` (a picture in the private `item-images` bucket, under the proposal's
  folder), `set_proposal_image` for the proposer of a pending proposal, and the storage router
  reading proposal pictures: the DM always, the proposer while pending, anyone who can read the
  item it became afterwards. Accepting a proposal keeps its picture on the new item; a change
  (RYT-224) keeps the proposal's picture or the item's.
- Merging a proposal into an existing item: the DM chooses "Use the proposed picture" (on by
  default); the picture is copied in the browser onto the chosen item after the merge, through the
  same upload and `set_item_image` path as any storeroom picture. No server change.
- `tests/database/item-proposal-changes.test.ts` (PGlite): proposal pictures (who may set, read and
  clear them; paths outside the proposal's folder refused), change proposals and own copies.

## Hosted rollout (the four migrations of RYT-220 to RYT-225)

Applied with LF content, staging first, then the production project (PRE and PROD). Checked
against `supabase_migrations.schema_migrations` (md5 of the joined statements, length):

| Migration | md5 | Bytes | Staging | Production |
| --- | --- | --- | --- | --- |
| `20270112120000_oracle_party_sheets` | `55488de55af0e756e4a290e4d138ecc5` | 4850 | match | match |
| `20270113120000_item_proposal_pictures_and_changes` | `697c2c050508e30f8be8d06fb133d56f` | 36063 | match | match |
| `20270114120000_players_take_pack_items` | `21488013a85d3f8d9faa89cf5d35b591` | 12617 | match | match |
| `20270115120000_player_item_forge` | `3e2edda473010f762de0a31bb3a1d91a` | 10094 | match | match |

After the apply: the new RPCs exist in `public` and `pre` with `search_path` pinned, anon cannot
execute any of them, authenticated cannot execute the private helpers; a rolled-back check as anon
and as an outsider was refused. Advisors showed only the usual RPC-only notices.

Edge functions: `ai-pre` (version 14) and then `ai` (version 8) deployed from the repo
(`ai-pre/index.ts` or `ai/index.ts` plus `_shared/ai/{serve,core,importer,forge,tools,oracle}.ts`
and `_shared/ai/import-schema.json`, JWT verified) and compared file by file with the deployed
source: all eight files identical.

## Interface

- Player proposal form: the picture field with its art prompt on the first step, then the balance
  note; the Forge lead when the campaign has AI (RYT-221).
- DM review: the proposal picture in the list and the card head (or the item's own or pack
  picture for a change), in the live preview of "Review first", and the merge choice above.
- `tests/e2e/item-proposals.spec.ts` at 390px and 820px: a proposal with picture, art prompt and
  balance note in es and en, Hearth and Parchment; the change flow and the Player's copy; the DM
  change review; the takes notice and switch; a Player taking a pack item.
- Other suites run on this code: campaign-items, pack-items, ai-forge, character-sheet, reward,
  shops and magic-items (all passed).
- `npm run check` (typecheck, lint, contracts, unit and SQL tests, build): passed.
- The Player Forge in the browser with the AI stubbed: it drafts inside the proposal form with no
  page load, the request is marked as a proposal, "Abrir en el editor" fills the name and the
  balance note, and the form's action bar stays on screen at 390px and 820px.
- UI review (ui-ux, `docs/evidence/ui-review/ryt-220/review.md`): CHANGES_REQUIRED in the first
  three rounds (focus after "Keep editing", the change scope default, the merge picture choice,
  the Forge pushing the action bar off screen, among others), all fixed; PASS on 2026-12-04 in
  rounds 3 and 4 (source digest 455fa8d7).

## Untested

- Real devices, VoiceOver and TalkBack.
- The Player Forge against a real AI provider (errors, the spend line, a slow reply); the browser
  checks stub the AI, and the server side is covered by `tests/functions/ai-forge.test.ts` and
  `tests/database/ai-ledger.test.ts`.
- A successful pack picture copy and accepting a proposal end to end against the hosted backend.
