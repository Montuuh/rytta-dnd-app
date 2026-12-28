# ADR 085: the fight is run on the map

- Status: accepted, 28 December 2026
- Tickets: RYT-280, RYT-281, RYT-282, RYT-283, RYT-284

## Context

The DM ran a fight on two pages: the map moved the tokens and Combat held turns and hit points. The map took a third of a
tablet's screen, nothing could be undone, and an encounter knew nothing of its map. An audit of both modules listed 43
findings; the owner answered its ten questions on 28 December 2026.

## Decision

1. The map is the whole page, with floating controls. The app's header and tab bar make way while it is open.
2. The turn order stands over the map, and tapping a token opens hit points, damage and conditions. Combat stays
   as the page without a map, and both use the same commands.
3. Starting an encounter that has a map puts that map on the table with the tokens in place. It can be undone.
4. The DM picks a room for each side and Rytta spreads the tokens over free floor. It never places one in rock.
5. Tokens carry a ring with the state that Players already see in Combat, never figures.
6. Unexplored ground is a dark mist on the table and on phones, and a plain veil for the DM.
7. Only the DM moves tokens.
8. The table is played with real miniatures on the television, so by default a character's token is a ring to stand on.
9. Generated maps are fuller. Doors are drawn inside the wall, and painted leaves are asked for in the image queue.

## Consequences

- Undo lives in the browser of whoever did the thing: it sends the opposite change and says so when the thing is gone.
  Reloading the page forgets it.
- A creature has one hidden state, kept by the database, and what the fog covers is not sent to anybody else.
- The table screen is laid out for a television flat on a table: rings read from every side.
