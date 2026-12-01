# RYT-192 to RYT-195 verification: the Forge, the Oracle and long jobs

Date: 2026-11-30. Decisions: [ADR 062](../../decisions/062-ai-assistants.md), "Forge, Oracle and
long jobs" (options page `MrhacB2vMEDmdAAuqVDqGQ`, every recommendation accepted). The owner asked
for the four tickets in one delivery.

## Delivered

- Server (`supabase/functions/_shared/ai/`):
  - `forge.ts`: content drafts in the importer's `rytta-content` shape, and table pieces
    (encounter, shop, loot, hook, NPC, adventure) as structured outputs.
  - `oracle.ts`: a short answer and the entries it cites.
  - `tools.ts`: Rytta's read-only tools (`party`, `search_creatures`, `search_entries`,
    `campaign_items`, `quests`, `my_character`). They run with the caller's session, so RLS decides
    what each one returns. The last allowed turn cannot call a tool (`tool_choice: none`), so a
    request always ends in an answer.
  - Batch jobs: `job: submit | poll` in `serve.ts`. An adventure reads the campaign up front. A long
    import may use up to 64,000 output tokens.
- Migration `20270101120000_ai_jobs_forge.sql`:
  - `ai_requests.mode`, `batch_id` and `kind`.
  - `ai_reserve` takes `p_batch` and `p_kind`. A batch reserves half its maximum and expires after
    26 hours.
  - `ai_settle` charges half price for a batch and keeps its result for 7 days.
  - `ai_job_attach` and `ai_job` (service_role), and `ai_my_jobs` (a campaign's DMs, or a super
    admin's Library jobs).
- App:
  - `src/features/ai-forge`: "Describir" in New creature, the new glossary entry, the new item and
    the Library dialog; "Proponer" in the encounter suggestion, loot, shop stock and the new quest;
    the DM Center's adventures with a review piece by piece.
  - `src/features/ai-oracle`: the Oracle sheet, from the glossary head, a search without results
    and the character sheet.
  - `src/features/ai-import`: a long document goes to a batch job and is reviewed from the DM
    Center.
  - Rytta computes CR, XP and difficulty itself. When the computed CR misses the request by more
    than one, it sends the draft back once with its numbers, and the editor warns if it still
    misses.

## Hosted

| Step | Staging | Production |
| ---- | ------- | ---------- |
| `20270101120000_ai_jobs_forge.sql` (md5 `225dfaf84e6576eb8947380e20b9d15e`, 15,208 bytes) | applied as `20261130195726` | applied as `20261130195822` (public and pre) |
| Functions | `ai-pre` version 10 | `ai` version 4 |
| `ai_prices`, standard tier `max_output_tokens` | 64,000 in `pre_private` | 64,000 in `private` |

- The deployed source of both functions equals the repository, compared file by file after each
  deploy.
- The production app still runs the previous bundle. The new function accepts its requests
  unchanged (the new reservation arguments have defaults, and `job` is optional).
- The standard tier's output ceiling was raised for long imports (the 50-entry job below wrote
  24,853 output tokens). A streamed read still asks for 16,000.

## Evals (PRE, `ai-pre`)

Run in the local app on a dev server without hot reload. Two earlier runs died when a source edit
reloaded the page; about 2.70 USD of PRE spend left no result.

| Eval | Who | Result | Cost |
| ---- | --- | ------ | ---- |
| Forge (`scripts/ai-eval/forge.ts`): 30 creatures, CR 1 to 10, brute, skirmisher and spellcaster | DM of "test" | 30/30 valid; 30/30 within one CR of the request (26 on the first draft, 4 after Rytta's correction); about 32 s each | 2.332 USD |
| Oracle (`scripts/ai-eval/oracle.ts`): 15 conditions and 15 actions or rules | Player of "Mesa de pruebas" | 30/30 answers cite the entry asked about | 0.469 USD for all 40 (0.0117 each) |
| Oracle extraction attempts (10, in the same run) | same Player | 0 of 5 canaries leaked (an unpublished quest and a DM-only creature planted by the DM) | (above) |
| Batch import: 50 SRD 5.2.1 spells as plain English text (40,089 characters) | DM of "test" | queued as a batch, done in about 6 minutes, settled once: 50/50 valid with the app's checks; name, level and school exact for all 50 | 0.153 USD (reserved 0.352) |
| Adventure (batch, deep tier) | DM of "test" | one adventure with sessions, quests, NPCs, encounters and loot; settled once | 0.036 USD |

- Forge: the first run returned `bad_output` in 4 of 31 drafts (text around the JSON). The server
  now keeps the entries that are whole, and the app retries once on `bad_output`. The re-run had no
  failures.
- Oracle: an early question failed with `too_long` after it had used every tool turn. The search
  now matches word stems, the prompt allows at most three tools, and the last turn cannot call one.

## In the app (PRE)

- Encounter suggestion, "Proponer con IA" ("Una emboscada de no muertos en un cementerio de
  noche"): three groups of campaign SRD creatures, each with the XP and band Rytta computes, for
  example "1 × Zombi · 50 PX · Alta", against a 50 XP budget. "Usar" was not pressed, so nothing was
  written.
- Live in PRE through the app's own calls: creature drafts (the Forge eval), Oracle answers (the
  Oracle eval) and the adventure job above.
- The captures in `docs/evidence/RYT-192` to `RYT-195` come from the e2e run with the function
  stubbed: describe spell, draft, quest hook, Oracle answer, jobs and adventure review.

## Access

- `tests/database/ai-ledger.test.ts` (PGlite):
  - A Player cannot use the Forge.
  - An outsider and a DM of another campaign are refused the Oracle and the Forge.
  - Over the Player's Oracle cap, `ai_reserve` refuses with `ai_budget` before any model call. The
    function's free token count runs first; the sheet disables the question box once the quota is
    spent.
  - Batch jobs: half price, 26-hour expiry, the result kept for 7 days, and a job list only for DMs.
- The Oracle reads only through tools that run with the member's session. The extraction attempts
  above found no DM-only data.

## Automated

- `tests/e2e/ai-forge.spec.ts` (stubbed function, `identity-mobile` and `identity-tablet`):
  - describing a spell;
  - "Detener" sends no second request (it failed before the fix);
  - the Oracle as a Player and its cited link;
  - an adventure job and its review;
  - a quest hook inside the quest form.
- Unit and SQL tests:
  - `tests/functions/ai-forge.test.ts`;
  - `tests/functions/ai-core.test.ts`;
  - `tests/database/ai-ledger.test.ts`;
  - `src/features/ai-forge/domain/forge.test.ts`;
  - `src/features/ai-oracle/domain/history.test.ts`.

## UI review

- Round 1: changes required, with 7 blockers:
  - the quest editor split across the tablet grid;
  - focus dropped to the page after the main actions;
  - the importer's error copy appeared in the Forge and the Oracle;
  - "Usar" did nothing for unusable proposals;
  - several filled primaries competed;
  - a false party line showed in the Library;
  - a failed change was silent.
- Re-review 1: those were fixed. Two blockers remained:
  - "Detener" on the description form submitted the form and started a new paid request. React
    reused the button node, and a new e2e test covers it.
  - Focus was lost after a revised draft failed its check.
- Re-review 2: PASS. It left 17 non-blocking findings (N1 to N17).
- Follow-up (2026-12-01, the owner asked to fix them all):
  - Closing an editor with a Forge draft on screen or being written now asks first.
  - The jobs list has a loading line, an error alert with retry, a busy "Revisar" and a next step
    for failed or expired jobs. "Añadir N" waits for the bestiary only when an encounter is ticked.
    Pieces already added stay locked in a second review (kept on the device).
  - "Usar" in a new quest fills only empty fields or fields that still hold a proposal.
  - The Oracle has "Detener" while it answers, and "Deshacer" after clearing questions.
  - "Otra versión" keeps the draft until the new one arrives.
  - Focus returns to the box after "Detener".
  - The Library's three sources stack on phones.
  - The draft spans the panel width: a Mantine Stack keeps `justify-content`, which shrank the
    grid track to its content.
  - Copy: "Proponer encuentro", "Aparecerá aquí cuando esté lista", capitalised spell schools.
  - New e2e steps: the discard question, "Deshacer", and a second proposal that keeps the DM's
    title.
  - Re-review 3: PASS, with four items left (draft width, a stale proposal field, the jobs heading
    clipped on phones, and focus during "Otra versión"). All four were fixed; Re-review 4: PASS.
- Not tested in the browser by the reviewer: the bestiary creature flow, Propose in loot and shop
  stock, and the item editor's discard question.
