# RYT-242 validation: pictures through the MCP server

Status: in progress. Opened on 17 December 2026 from the owner's request and answers (quoted in the
ticket). Design in ADR 067, "Pictures (RYT-242, 2026-12-17)".

## What was built

- Database (`supabase/migrations/20270209120000_mcp_pictures.sql`): `mcp_picture_target` (the
  DM's AI reads a creature's or item's name, picture, revision and whether Players see it),
  `mcp_picture_visible`, the pending kinds `item_picture` and `creature_picture` (run on approval
  with `set_item_image` / `set_combatant_template_image`; preview with the current and new
  picture), and the purge of files of rejected, failed or expired picture changes in
  `media_expired`. The three pending-change functions keep their bodies as `_base` and the new
  ones handle the picture kinds first.
- Media Worker (`workers/media-api/src/index.ts`): passes the MCP server's key and open call on to
  Supabase, only when both are well formed, and only on calls made with the member's token.
- MCP server: `pictures.ts` (download from ChatGPT file links on OpenAI hosts only, 20 MB cap,
  PNG/JPEG/WebP bytes, ImageScript crop/scale to WebP under 1 MB, thumbnails for the model),
  `picture-tools.ts` (`character_picture`, `set_my_portrait`, `creature_picture`,
  `set_creature_picture`, `item_picture`, `set_item_picture`), image results and
  `_meta["openai/fileParams"]` in `server.ts`, the member's media client in `serve.ts`.
- Rytta's approval drawer shows the current and the new picture of a picture change
  (`pending-layer.tsx`, `preview-text.ts`), signed with the member's own rights.

## Checks

- `tests/database/mcp-pictures.test.ts` (PGlite, `public` and `pre`): 8/8. Target denials for
  Player, outsider, DM of another campaign and anon; visibility once an item is carried; a path
  outside the item's folder and a wrong tool never queue; preview fields; approval sets the item
  and the template picture; the purge deletes a rejected file an hour later and keeps one a row
  uses; the purge refuses without the Worker's key.
- `tests/database/mcp-dm-creation.test.ts` guard test reads the `_base` bodies too: 12/12. Other
  MCP and media database tests: 106 passed.
- `tests/functions/mcp-pictures.test.ts`: 14/14 (allowed hosts, IP and port refusals, redirects,
  size, non-image bytes, square and whole preparation, portrait only for the member's own
  character, teammate portrait through the party overview, queue when Players see an item or a
  creature, SRD creature picture, other packs refused, file parameter schema).
  `tests/functions/mcp-server.test.ts`: file parameters listed and image results returned.
- `tests/unit/media-worker-index.test.ts`: header forwarding only when well formed, never on the
  Worker's own confirmation.
- `src/features/ai-connections/domain/ai-connections.test.ts`: picture fields, and malformed
  values shown as no picture.
- e2e `tests/e2e/ai-connections.spec.ts` "RYT-242 a picture change shows the new picture before
  the DM approves it", 390 px and 820 px, axe clean; captures in `captures/`. The guide spec of
  the same file failed on another session's uncommitted guide screenshots (touch target of a
  lazy image), not on this change.
- Measured: a 1254 px ChatGPT PNG decodes, crops and encodes as WebP in about 250 ms.

## Reviews

- Security review: CHANGES_REQUIRED (M1 decompression bomb; lows on the host list, purge ties,
  orphans and the visibility race, the shop rule, the rename convention, docs/security.md), all
  fixed: 12-megapixel limit from headers and while decoding, one thread, size hint; hosts only
  `oaiusercontent.com`; purge only in the change's campaign folder and from its member; a refused
  attach removes its file (a lost connection keeps it); the target read again after the upload;
  convention in the migration header; docs/security.md "MCP pictures". Re-review: PASS. Accepted
  residual (ADR 067): a fight starting in the milliseconds between the second read and the attach.
- UI review (docs/evidence/ui-review/RYT-237/review.md, RYT-242 sections): CHANGES_REQUIRED (the
  admin "Entrar como DM · 2 horas" label), then PASS twice after the label, a retry on a failed
  picture, the alt text from the named field, and focus returning to the card after a retry
  (e2e "RYT-242 a picture that fails to load offers to retry…").

## Not verified yet

- Production: migration, Worker deploy, `mcp` deploy, and a ChatGPT walkthrough (which also
  confirms the host of ChatGPT's file links; the allow-list is `MCP_FILE_HOSTS`, defaulting to
  `oaiusercontent.com`).
- Memory of ImageScript in the Edge runtime with a large picture (measured locally only).
- PRE (`mcp-pre`) has no pictures by design (ADR 067).
