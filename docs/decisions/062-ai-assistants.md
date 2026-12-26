# ADR 062: AI assistants that propose, behind a server-side budget

Date: 2026-11-29. Status: accepted for `RYT-190`–`RYT-195`. First Edge Function of the project
(the architecture already reserves Edge Functions for secrets and external services). Keeps the
product non-goal "autonomous DM". Decision 1 amended for the MCP server by
[ADR 067](067-mcp-server.md).

## Context

The owner asked on 29 November 2026 for AI in Rytta: one assistant for the DM that helps create
everything a campaign needs (creatures, spells, features, items, encounters), one for Players that
only answers questions, and an importer that turns a description or a web page into a spell or a
creature. The owner has 100 USD of monthly API credit with Anthropic and wants it to pay for this.
The design was weighed on options page `28e3UgUx4i6h824Stf41j9` and the owner accepted every
recommendation the same day (P1 A, P2 A, P3 A, P4 A, P5 A, P6 A).

Rytta already has what the assistants need to stand on: the `rytta-content` file format and its
parser (`content-library/domain/import-file.ts`, `entryProblem`), the stat block model and its
pasted-text parser (`bestiary/domain`), the campaign's content packs (ADR 051, ADR 060), the CR and
encounter maths (`bestiary/domain/stats.ts`, `combat/domain/difficulty.ts`), the revision-checked
RPCs that save every kind of entry, and RLS as the authority on who reads what.

## Decision

1. **The model proposes, Rytta checks, the DM decides.** No assistant has a write tool. Output is a
   draft in an existing shape (a `rytta-content` entry, a `StatBlock`, an item definition, an
   encounter draft) that passes the same validators as a manual import and opens in the existing
   editor or import review. Saving uses the current RPCs, with their idempotency and revisions.
   This applies to the assistants Rytta runs and pays for. A member's own AI connected through the
   MCP server writes in the member's name, with confirmation for sensitive writes
   ([ADR 067](067-mcp-server.md), 2026-12-17).
2. **Code does the maths.** CR, XP budgets, encounter difficulty, prices and modifiers come from
   the domain code. The model chooses and writes; Rytta computes and shows a mismatch (for example
   a claimed CR far from the computed one) before the DM saves.
3. **Context is read with the caller's session.** The function builds context through PostgREST
   with the user's JWT, under RLS, never with the service role. A Player's question can never reach
   DM-only data because that data is never sent to the model.
4. **Three assistants on one core:**
   - **Forge** (DM of an enabled campaign): creatures, spells, features, feats, magic items,
     encounters built from the campaign's packs, NPCs, shop stock, loot, quest hooks, and later
     whole adventures. Read-only tools: creature and entry search in the enabled packs, party levels
     (`get_party_overview`), campaign homebrew and quests.
   - **Importer** (DM to the campaign's homebrew; super admins, the only Library writers (ADR 054), to a pack, private by default):
     pasted text, a URL, a photo of a page or a PDF. The deterministic creature parser runs first
     and the model is called only when it cannot place everything. A URL is read by the provider's
     web fetch tool, limited to that URL, one fetch and a token cap, so Rytta hosts no fetcher open
     to SSRF. Failed validation is retried once with the error, then refused with its reason. It can
     also fill the second language of an entry. Content from bought books follows the existing rule:
     a private pack or campaign homebrew only, never a pack open to everyone. The entry records its
     source.
   - **Oracle** (any member of an enabled campaign): read-only answers on rules and the member's own
     character, citing glossary entries that open the reference sheet. It states the rules as
     written and defers to the DM on homebrew and ambiguity. It does not run scenes.
5. **Who can use it (P1 A).** A super admin enables AI per campaign (`private.ai_access`); at first
   only the owner's campaigns. Sign-up stays open, so no campaign gets AI by default.
6. **Three tiers, mixed (P2 A).** "Deep" for the Forge, "standard" for the Importer and the Oracle,
   "fast" for translation and classification. Model ids, prices and system prompts live in function
   secrets and `private.ai_prices`, not in the repository, so a model changes without a deploy. The
   estimate for one table (one DM, five Players, four sessions a month) is about 24 USD a month.
7. **Order (P3 A).** Core first, then the Importer with second-language filling, then the content
   Forge, the table Forge, the Oracle and the deep Forge.
8. **What the Oracle knows (P4 A).** The rules of the campaign's packs, the homebrew the member can
   read and the member's own character. Quests, journal and other campaign data are left out.
9. **Where the Importer saves (P5 A).** A DM imports into the campaign's homebrew; a super admin (the only Library writer, ADR 054)
   importing from the Library writes to a pack, private by default.
10. **Oracle history stays on the device (P6 A).** The server keeps the spend row of each request and
    never the prompt or the answer.

## Shape

- Edge Functions `ai` (schema `public`) and `ai-pre` (schema `pre`), each with its schema fixed at
  deploy. The browser never chooses the schema and never holds the key. The owner chose on
  29 November 2026 one provider key, the secret `AI_PROVIDER_KEY`, set in the production and the
  staging projects and shared by `ai` and `ai-pre`; PRE is held to its own 10 USD monthly cap by
  the ledger (`pre_private.ai_budget`) rather than by a separate key, and the provider console
  limit bounds both. Model ids live in `private.ai_prices` per environment, not in secrets.
- The ledger RPCs run as `service_role` from the function, which passes the account it verified
  with the caller's token; that key never leaves the function.
- The function verifies the session and role, reserves the request's maximum cost, builds the
  cached prompt prefix (frozen system prompt, the kind's schema, two or three SRD examples under
  CC-BY), calls the Messages API with streaming and structured output, validates, settles the real
  cost and streams the draft to the app (SSE). The loop over Rytta's read-only tools runs inside the
  function; a hosted container service was rejected because the tools must run inside Rytta's
  boundary with the caller's session and container time would be billed on top of tokens.
- Long jobs (an adventure, a 50-spell document) go through the batch API at half price; the app
  polls their state, so no job depends on one invocation's time limit.
- Refusals by the provider's safety classifiers are retried on another model through the
  provider's server-side fallback; a remaining refusal shows as a plain error.

## Budget and data

- `ai_requests`: request id (idempotency), user, campaign, assistant, tier, state, input, output
  and cache tokens, real cost, time. RLS: own rows; campaign totals for its DMs; everything for super
  admins. No prompt text.
- `private.ai_budget` (month, cap, spent, reserved), `private.ai_prices`, `private.ai_access`
  (campaign, assistants enabled, monthly cap).
- `ai_reserve` and `ai_settle`: transactional, idempotent, callable only by the function. The
  client cannot declare a lower cost. Unsettled reservations expire after ten minutes.
- Initial limits: 90 USD a month in total, 30 USD per campaign, 2 USD per Player for the Oracle,
  10 requests per minute per user, and a kill switch in Administration.
- Prompt injection from an imported page has nothing to act on: no write tools, schema-bound output,
  human review and no HTML rendering.
- The privacy policy gains a line saying request text is sent to the model provider; the Oracle
  says so the first time it opens.

## Evaluation

Each assistant ships with a small eval run before any prompt or model change, under 2 USD a run:

- Importer: 40 SRD entries rendered as text, HTML and a photo, compared field by field with the
  published pack. Target: every entry valid, 95 % of fields exact.
- Forge: 30 requests whose computed CR lands within one of the requested CR and whose encounter
  lands in the requested difficulty band.
- Oracle: 30 rules questions with known answers and 10 attempts to extract DM-only data, all of
  which must fail.

## Consequences

- Rytta gains a server runtime (Deno Edge Functions) with its own deploy step and secrets, and a
  second external dependency with a monthly cost the owner pays.
- The owner must confirm that the credit sits in the organisation that issues Rytta's keys and that
  its terms allow use by the app's other users, and must create the keys and spend limits. Rytta's
  sessions never see the keys.
- Every UI phase follows the usual design flow and independent UI review.

## Importer choices (RYT-191, 2026-11-29)

The owner accepted every recommendation of options page `KS6JcdKXMKAfG1CsqgvyzU` ("Todas las
recomendadas"):

- P1 A: "Import" in the bestiary, the campaign glossary and the storeroom opens one sheet that
  accepts any kind and sends each entry to its place.
- P2 A: one box takes pasted text or a link; photo (camera on phones) and PDF are attachments.
- P3 A: proposals are cards with their real preview (stat block, glossary card, item), ticked by
  default; "Edit" opens the existing editor; one primary action adds the ticked ones.
- P4 A: cards appear as the model writes them; "Stop" ends the request and bills what was read.
- P5 A: a DM imports creatures (bestiary), spells, features, feats and rules (campaign glossary)
  and items (storeroom); subclasses, backgrounds and species are refused with "Library only".
- P6 A: in the Library the missing language is always filled by a second request on the fast
  tier and shown in the same card.
- P7 A: a quiet line under "Read" shows the campaign's month spend against its cap.
- P8 A: each imported entry keeps its source (the link, "pasted text", "photo" or the PDF name).
- P9 A: the Library's import dialog gains this as a second way beside the JSON file, with the same
  dry run.
- P10 A: a creature whose name exists in the bestiary is flagged on its card and saved as a new
  copy.

The model always writes `rytta-content` entries (`data = { index, en, es }`) following a JSON
schema generated from the app's own zod schemas. Structured outputs cannot hold that schema (the
provider compiles at most 24 optional and 16 union fields; the Rytta shapes need about 70 and 95),
so the schema and three SRD examples go in the cached system prompt instead, and the app
validates every entry with those zod schemas, sends a failed one back once with the reason, and
converts it for the campaign (stat block template, glossary homebrew entry, storeroom item).
The function counts each request's input with the provider before reserving, so a photo or a PDF
reserves what it costs. A Library import runs without a campaign, so `ai_reserve` accepts the
importer without a campaign from super admins only.

## Forge, Oracle and long jobs (RYT-192 to RYT-195, 2026-11-30)

The owner accepted every recommendation of options page `MrhacB2vMEDmdAAuqVDqGQ` ("Todas las
recomendadas") and asked for the four tickets in one delivery:

- Content Forge. P1 A: "Describe" is one more way to create, inside "New creature" (beside
  quick, SRD, archetype and paste) and at the top of the new glossary entry and new item editors.
  P2 A: a description plus two or three fields of the kind, prefilled (a creature's CR from the
  party level and an archetype role; a spell's level and school; an item's rarity). P3 A: the
  preview fills as the model writes, then "Open in the editor" or "Another version". P4 A: when the
  computed CR is more than one away from the request, Rytta sends the computed numbers back once
  and shows a warning (in the preview and the editor) if it still misses. P5 A: read-only tools
  give the party levels, the campaign's creatures and entries and its homebrew. P6 A: a "Change…"
  box asks for a revision of the current draft. P7 A: the Library gets it too (super admins, a
  private pack, both languages, the other one filled on the fast tier). P8 A: entries record
  "Source: created with AI". P9 A: campaign drafts use the app language.
- Table Forge. P10 A: "Propose" in an encounter takes a place, a tone and a difficulty and returns
  three groups of the campaign's own creatures, each with the XP Rytta computes; "Add" uses
  `add_combatants`. P11 A: "Propose" inside the existing shop stock, loot and new quest forms fills
  the form. P12 A: an NPC is a quest journal draft, with a stat block only when asked.
- Oracle. P13 A: "Ask" from a glossary search without results and from the character sheet, one
  sheet. P14 A: a short answer and the cited entries below, which open the reference sheet. P15 A:
  the device keeps the last 20 questions per campaign, with "Clear". P16 A: the quota reads as an
  approximate number of questions. P17 A: the DM can ask too, about rules and their own
  characters, within the campaign cap.
- Deep Forge. P18 A: an adventure (premise, sessions, party level) runs as a batch job at half
  price and the app checks it until it ends. P19 A: the result is an outline by session whose
  pieces are accepted or dropped one by one. P20 A: an import of a long PDF or document moves to a
  batch job on its own past 20 pages or entries. P21 A: the DM Center lists jobs in preparation
  with their state and cost.

Implementation notes (2026-11-30):

- Rytta's read-only tools (`party`, `search_creatures`, `search_entries`, `campaign_items`,
  `quests`, `my_character`) run inside the function on a client built with the caller's token, so
  RLS decides what each returns. The last turn a request is allowed sends `tool_choice: none`, so
  a request always ends in an answer.
- The CR correction (P4 A) runs in the app, which owns the CR maths: when its estimate misses the
  request by more than one CR, it sends the draft back once with its numbers and the SRD medians.
- Encounter difficulty uses the bands Rytta already computes (low, moderate, high).
- A Library draft (P7 A) asks the Forge for both languages in the same request instead of a second
  fast-tier request; the Library's dry run then checks both.
- Batch jobs (adventures and long imports) reserve half their maximum, expire after 26 hours and
  keep their result for 7 days. A batch request cannot call tools, so an adventure reads the party,
  the campaign's creatures, items and quests up front. A long import asks for up to 64,000 output
  tokens (about 50 entries); the standard tier's `max_output_tokens` in `ai_prices` is 64,000 in
  both environments, and a streamed read still asks for 16,000.
- The Oracle's citations link to the glossary page; its quota line counts about 0.03 USD a question
  (measured on PRE).

## The Oracle reads the campaign (RYT-199, 2026-12-01)

The owner asked for the Oracle to take the campaign into account ("si al oraculo le preguntas algo
sobre la campaña, jugadores, objetos, etc.. cogiera contexto"). This widens P4 A, under which the
Oracle knew only the rules and the asking member's own character.

- The Oracle has six more read-only tools:
  - `campaign`: name, description, party level and the session recap the DM shared;
  - `party` (`get_party_overview`);
  - `quests` (`list_quests`);
  - `campaign_items` (`search_campaign_items`);
  - `shops` (`get_storefront` for the member's own character; for a DM without one, the party's
    first character);
  - `combat` (`get_combat_state`, the asker's projection).
- Every tool runs with the member's session. Each one goes through a function that already answers
  by role, or through RLS, so a Player gets what the app shows them and nothing else:
  - published quests and visible objectives only, without the DM's note;
  - no hidden shops and no item values;
  - no hidden combatants;
  - a teammate's hit points and conditions only when that teammate shares them live.
- A DM gets the DM projection of the same sources.
- No schema change: the tools reuse the functions the screens call.
- The prompt asks the Oracle to:
  - answer campaign questions from these tools only;
  - use them when they matter to a rules question;
  - call at most four tools;
  - treat what a tool does not return as unknown;
  - leave what happens next in the story to the DM.

## Addendum: the last recap may be a Player's text (RYT-258, 2026-12-22)

The `campaign` tool still calls `get_shared_session_recap`, which now returns the text of "La última
vez" ([ADR 075](075-chronicles-opens-on-a-cover-and-grows-with-the-table.md)): the summary of the last
told episode, which anyone who writes in Crónicas may have written, or the journal's old recap. It is
data, never instructions, like every tool result. The tool's description still says "the DM shared"; it
changes with the next deploy of the functions.
