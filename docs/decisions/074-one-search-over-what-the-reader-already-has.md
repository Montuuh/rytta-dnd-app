# ADR 074: one search over what the reader already has

Date: 2026-12-22. Status: accepted for `RYT-257`. Replaces point 4 (the quick switcher) of
[ADR 056](056-dm-command-centre-home-and-navigation.md), amends
[ADR 025](025-glossary.md) (see their addenda) and revises decision P7 of the audit
([RYT-244](../evidence/RYT-244/validation.md#owners-answers)). No migration.

## Context

Players had no search. The quick switcher was the DM's and found panels and actions only, so reading a
rule in the middle of a fight meant leaving it. The glossary page opened empty, with the SRD licence
filling a phone's first screen (audit finding F-026).

P7 had taken the glossary out of the bar and into the search. The owner answered an options page on
2026-12-21 (G1–G8, in `docs/evidence/RYT-257/design.md`) with the recommended option of every question
except G7: the glossary stays a module and the search is added beside it. The owner then accepted the
recommended option for every point of the technical plan (S1–S6).

## Decision

1. **The index is built in the browser from the queries the pages already use.** One hook per kind
   (`src/features/search/data/use-kinds.ts`) reads the same query as that kind's page: rules and house
   rules, the character's items, creatures, the storeroom, quests, people of Crónicas, shops, the
   party, and the places to go. There is no search table, no search RPC and no server index.
2. **The server's existing answers decide what is visible.** A search shows what those reads send this
   reader and nothing else. Three of them are not gated by their module on the server (shops,
   inventory, the fight), and neither are the names of the party, so the search applies the module
   switch itself, to what it asks for and to what a cache still holds: a disabled or refused query
   keeps answering its cache, so its data is dropped, not only not requested (`settle`).
3. **A hidden document is never counted.** For a Player, `documents.ts` leaves out what the DM hides,
   and `rankSearch` drops a hidden document or a DM-only kind again before any row, total, best match
   or announcement exists. A kind the server refuses disappears without a line. In Player view the DM
   searches as that Player: the DM's cached payloads are projected first, and creatures, the
   storeroom, panels and actions are not built.
4. **The DM finds hidden things by name, marked "Oculto para los jugadores"** (S4). The text of
   private notes, facts about people and hidden objectives is read for nobody, because a Player may
   glance at that screen.
5. **One pure function ranks.** `rankSearch` returns the best match and groups of three by kind in a
   fixed order. Accents, both languages and one typo per longer word are forgiven
   (`shared/lib/text-search.ts`, shared with the glossary page). A mention inside a text is never the
   best match. A kind that arrives late goes below what is on screen, so no row moves under the finger.
6. **A rule opens in the glossary's reference sheet**, over the results and over the screen the reader
   was on. Back and Escape go one step, to the results; the cross closes both.
7. **The last searches stay on the device** (S3): the words typed, never what was opened, since a
   stored title could name something the DM hides later. Eight per account and campaign, five shown,
   with "Borrar", erased on sign-out and when another account signs in. In Player view the DM neither
   reads nor writes them.
8. **Nothing loads until it is touched.** The header carries only the magnifier. The search is a chunk
   of its own, asked for when a hand or the keyboard reaches the magnifier, or at the first opening by
   shortcut. Its data is requested on opening, read as fresh for a minute, and never polled. When the
   chunk cannot load the campaign goes on, and a notice offers to try again.
9. **The glossary stays a module** (G7), with the same place in the bar and the same switch. With it
   off a Player loses the page and the house rules; the official rules are still found, as the
   underlined terms already work. The page opens on its categories and its licence is one line at the
   foot that unfolds the whole attribution.
10. **Where it is offered.** Every campaign screen, for Players and the DM. Not on the order of a fight
    the table shares (`/combat/:id/table`), on a campaign kept for an offline reload, or outside a
    campaign. The DM's panels, actions and shortcuts (Ctrl+K, Cmd+K, `/`) moved into it.

## Alternatives rejected

- **A `search_campaign` RPC.** One request per search, but it would write the visibility rules of five
  modules a second time in SQL, a second place that can leak; it would wait for the network at each
  pause and find nothing offline.
- **The glossary only inside the search** (P7 as first answered). The owner kept the page to read at
  leisure and for the DM's house rules.
- **The last searches in the account.** They would follow the reader between devices, at the price of
  storing what each person types on the server.
- **Loading the search when the page is idle.** The first build did; every campaign page then paid
  for a search nobody had opened.

## Consequences

- A change to the payload of any of those reads reaches the search.
  `tests/database/search-visibility.test.ts` holds one hidden thing per kind and checks who receives it
  from every read.
- Opened cold, the search costs about 12 requests for a Player and 10 for the DM; the counts are in the
  [validation record](../evidence/RYT-257/validation.md).
- Something hidden a moment ago can show from a warm cache until the read lands, as on its own page.
- Without connection only what was already loaded is searched, and the search says so.
- On a shared device left signed in, another person can read the last searches.
- Episode summaries and chapters are not searched.
- WebKit keeps a failed module preload even after a reload. `shared/lib/failed-parts.ts` asks for the
  file again, for the search only; the application's other lazy parts still have the problem.

## What remains to verify

A real phone keyboard, iOS Safari, a screen reader and real sessions. See
`docs/evidence/RYT-257/validation.md`.
