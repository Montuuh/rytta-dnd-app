# RYT-191 verification: importer from text, a web page, a photo or a PDF

Date: 2026-11-30. Decisions: [ADR 062](../../decisions/062-ai-assistants.md), "Importer choices"
(options page `KS6JcdKXMKAfG1CsqgvyzU`, every recommendation accepted).

## Delivered

- Server: the importer assistant in `supabase/functions/_shared/ai/importer.ts` with three modes:
  read (pasted text, one public https page through the provider's web fetch limited to that
  host and one fetch, a photo resized on the device, a PDF up to 6 MB), repair (one entry and the
  app's reason, once) and translate (the fast tier fills a missing language).
- The output shape is the JSON schema generated from the app's zod schemas
  (`src/features/ai-import/domain/schema.ts`, committed as `import-schema.json` and checked by
  `schema.test.ts`). Structured outputs cannot hold it (the provider allows 24 optional and 16
  union fields; the Rytta shapes need about 70 and 95), so the schema and three SRD examples go
  in the cached system prompt and the app validates every proposal with the same zod schemas.
- Reservation: the function asks the ledger for the tier's model (`ai_model`, service_role only),
  counts the request's input with the provider's free token count and reserves on that count
  (plus 40 000 tokens per turn for a fetched page). A turn the provider refuses before starting
  costs nothing; a turn that started or was stopped is charged its whole input bound.
- Migration `20261231140000_ai_importer_library.sql`: the importer runs without a campaign for
  super admins (Library imports); `ai_model`.
- App: `src/features/ai-import` (feature) with the import sheet offered by the campaign layer
  (`CampaignImportLayer`, shared `ImportLauncherContext`) to the bestiary menu, the glossary
  head and the storeroom menu; the Library import dialog gains "From text, web, photo or PDF"
  beside the JSON file and feeds the same dry run. Proposal cards show a real preview (stat block,
  glossary card, item), are ticked by default, can be edited (name and summary or description),
  and are saved through the existing actions: `saveTemplate`, homebrew `save`, item `define`.
  Each saved entry keeps its source; a creature whose name exists is flagged and saved as a copy.
  A pasted creature that the bestiary's own parser reads completely needs no model call.

## Hosted

| Step                                 | Staging                                      | Production                                   |
| ------------------------------------ | -------------------------------------------- | -------------------------------------------- |
| `ai_importer_library` md5 / bytes    | `785a0f19ad8d1056b9855b181a3f19dd` / 7,473   | same                                         |
| Actor check                          | admin without campaign reserved; DM without campaign 42501; forge without campaign 42501; authenticated `ai_model` 42501 | grants: service_role only on `ai_model` and `pre.ai_model` |

- Functions: `ai-pre` version 5 and `ai` version 2 deployed; the deployed source of both equals
  the repository (compared file by file after each deploy).
- PRE: the campaign "test" (its DM is the super admin) was given the importer in
  `pre_private.ai_access`; the fast tier's output ceiling is 16 000 tokens in both environments.
- First provider attempts failed with 400 "too many optional parameters (71), limit 24"; the
  schema then moved into the prompt as described above.

## In the app (PRE, signed in as the super admin, Spanish)

- Glossary, "Importar": a pasted homebrew spell became one card "Conjuro, al glosario" with level,
  time, range and summary; "Añadir 1" saved a campaign glossary entry with category spell, the
  facts Nivel, Tiempo de lanzamiento, Alcance, Componentes, Duración and Fuente "texto pegado".
- Bestiary menu, "Importar desde texto, web, foto o PDF": a pasted stat block became a creature
  card with its mini stat block; "Añadir 1" saved the template "Lobo de ceniza", CA 13, PG 22, VD 1.
- Storeroom menu: a pasted magic weapon became an item card (500 po, 3 lb); "Añadir 1" saved
  "Hoja de ascuas", weapons, rare.
- Library-shaped read of an SRD cantrip: one valid entry streamed, 0.040 USD with the prompt
  written to cache; a second read with the cache warm cost 0.0096 USD. Translation to English
  (fast tier) 0.0023 USD, converting 18 m to 60 feet.

## Each source (PRE, Library shape, English)

| Source | Result | Cost |
| ------ | ------ | ---- |
| Spell page URL (`dnd5eapi.co`, Fireball) | one valid spell, level 3, components MSV | 0.0139 USD |
| Photo of a printed creature (rendered page, "Ash Wolf") | one valid creature, CR 1, AC 13, HP 22, beast | 0.0363 USD |
| Homebrew PDF (one page, feat "Ember Heart") | one valid feat, general, level 4 | 0.0082 USD |
| Page the fetch tool cannot read (`5esrd.com`) | first run: `bad_output` (the model answered in prose); after the fix: no entries | 0.0479 USD |

- Fix: the system prompt now asks for `{ "entries": [] }` when the page cannot be fetched or holds
  nothing to convert, and the sheet shows "No hay nada que importar. Si es un enlace y la página no
  se deja leer, pega su texto." instead of an empty review with "Añadir 0". `bad_output` has its own
  message too. Deployed as `ai-pre` version 6 and `ai` version 3; both equal the repository.

## Eval

`scripts/ai-eval/importer.ts` (`runImporterEval()`), run in the local app against `ai-pre`, signed
in as the super admin: 20 SRD 5.2.1 spells, 12 creatures and 8 items rendered as plain English
text, each imported in the Library shape and compared with the published entry (spell: name,
level, school, components; creature: name, CR, AC, HP, type; item: name, category, cost, weight).

| Run | Source | Valid | Fields exact | Cost |
| --- | ------ | ----- | ------------ | ---- |
| 1   | text   | 20/40 | n/a          | n/a  |
| 2   | text   | 40/40 | 99.4 %       | 0.2768 USD |
| 3   | HTML page markup pasted as text | 40/40 | 100 % | 0.2809 USD |
| 4   | photo of the printed page (JPEG, 1000 px wide) | 40/40 | 100 % | 0.3095 USD |

- Run 1: every spell failed validation because the model left `index.es` empty for an English
  import. `normalizeProposal` now fills the glossary index (category, id and both names) from the
  entry's names and drops empty language bodies before validation (unit test in
  `convert.test.ts`).
- Run 2: the only miss is the name of `holySymbolReliquary` (the model wrote a different casing
  and wording of the item name); every other field matched. Acceptance asks for 95 %.
- `runImporterEval(40, variant)` takes `text`, `html` or `photo`. Every run passes the
  acceptance bar (every entry valid, 95 % of fields exact).

## Automated

- `tests/e2e/ai-import.spec.ts` (identity fixture, stubbed server function, no provider call):
  passed on `identity-mobile` and `identity-tablet`. It reads a pasted spell, checks the card, the
  refused subclass, the request body, 44 px targets and axe, then saves and checks the
  `save_glossary_entry` payload with the source fact. Captures: `import-idle-*`, `import-review-*`.
- The first mobile run timed out: on phones the glossary head's "Importar" and "Nueva entrada"
  overlapped because `.page-head-actions` is `display: contents` there; they now sit in their own
  wrapping row (`.gl-head-actions`).
- Unit and SQL tests: `tests/functions/ai-importer.test.ts`, `tests/functions/ai-core.test.ts`,
  `tests/database/ai-ledger.test.ts`, `src/features/ai-import/domain/*.test.ts`.

## Not done

- "Editar" changes the name and the summary or description inline; it does not open the full
  bestiary, glossary or storeroom editor.

## UI review

- Round 1: changes required (3 blocking, 4 major, 8 minor). Blocking: the tick reacted only on its
  20 px box, closing the sheet lost a paid read without asking, and closing during a read did not
  end it. Fixed: the card head is one 44 px tick target; the host keeps the import session, asks
  in the pinned footer before discarding, and ends the read on close; the footer and the reading
  status are pinned; a failed save stays ticked to retry; refused proposals say one plain line;
  the Library dialog keeps its AI cards and runs the dry run from "Usar N". The e2e covers keep,
  discard and checkbox targets.
- Re-review 1: 13 of 15 fixed; two new major findings (the pinned footer cut its buttons at 150 %
  text on a phone; the Library dry run stayed after cards changed) and focus gaps. Fixed: the
  footers wrap (the spec checks 150 % at 390 and fails on the old layout), any change to the taken
  cards clears the dry run, and focus returns after "Listo", "Quitar" and "Seguir revisando".
- Re-review 2: PASS. Open (minor): a second Back after the discard question leaves the page, the
  known limit of the shared Back handling.
