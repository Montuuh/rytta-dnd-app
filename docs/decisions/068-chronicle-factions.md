# ADR 068: Factions in Crónicas, one thread for a whole faction

Date: 2026-12-17. Status: accepted for `RYT-238`–`RYT-240`. Extends
[ADR 065](065-chronicles.md).

## Context

The map of threads repeats a thread once per member of a group. In the production Astyr campaign,
24 of 78 threads are three bundles of eight identical threads from Evran, Conga and Gobta to every
member of the party. The only differences between the copies are the episodes each member joined
or left the party (Bío from 6, Lilia and Vera from 9, Leovigildo and R0B3RT until 9), plus one real
exception (Conga and Serrano "llevan juntos La Mano Hundida"). A person's faction is a free text
field without episodes, and the cast already holds some groups as people (El consejo de nobles,
Mercenarios del círculo y la estrella).

The owner asked for factions that a thread can start from or reach, so that one thread stands for
every member. The options page was answered on 17 December 2026 with every recommended option:
P1 B, P2 A, P3 A, P4 A, P5 A, P6 A, P7 A, P8 A, P9 A, P10 A, P11 A.

## Decision

1. **A faction is a cast entry.** `chronicle_people.kind` is `person` or `faction`. A faction has a
   name, portrait, description, history, DM-only flag and archive like a person (its colour comes
   from a zone of the same name or from its name, as faction colours do today), and every
   existing element that names a person (threads, notes, plot threads, mentions) can name a faction.
   Threads keep their two ends, so a thread can join a person and a faction or two factions (P9 A).
2. **Membership has episodes.** `chronicle_memberships` holds a person, a faction, the episode they
   join and the episode they leave (P4 A). A person can belong to several factions (P8 A); one
   membership of a person is marked main, which decides where the person is placed. Memberships are
   written through revision-checked RPCs, logged and restorable like other map elements.
3. **A faction thread stands for each member while they are one (P1 B).** The thread a member
   inherits is valid from the later of the thread's start and the member's join, until the earlier
   of their ends. Inherited threads are computed, never stored. One pure function in
   `src/features/chronicles/domain` computes them for the map, the cards and the phone.
4. **A member's own thread wins (P5 A).** When a member has their own thread of the same kind with
   the same other end in an episode, that thread replaces the inherited one for that member in that
   episode.
5. **On the map a faction is a frame with a banner (P2 A).** The frame encloses the faction's
   members active in the selected episode; former and future members show dimmed. When a zone with
   the faction's name holds its members, that zone is the frame. Faction threads end at the banner.
   Rearrange places factions as it places zones. A faction can be folded into one node with its
   members' faces stacked, and every thread between its members and the outside merges per other
   end and kind with a count (P3 A). Folding is a view saved per reader, not data.
6. **People see what reaches them through their factions (P6 A).** The person card and the phone
   list a person's own threads and inherited ones, marked "by <faction>", which opens the faction.
7. **Converting is proposed, never silent (P7 A, P11 A).** A database migration turns each
   person's faction text into a faction entry and a main membership from the person's first episode
   (or 1). It runs with the release that draws factions, so the web before it never shows faction
   entries as people. Rytta then finds bundles: threads identical in other end, kind, motive, certainty and
   DM-only flag to every member of a faction, whose episodes match the memberships. It proposes
   replacing each bundle with one faction thread, shows the before and after counts and the
   deduced memberships, keeps the differing threads as exceptions, and applies the conversion as one
   step that can be undone. Cast entries that are already groups are offered as factions one by
   one.
8. **The whole table edits factions (P10 A).** Players create factions, memberships and faction
   threads as they create threads today. The DM can hide a faction, a membership or a faction
   thread; a hidden faction hides its threads and memberships from Players, and a Player never
   learns about a hidden membership through an inherited thread.

9. **A faction's frame is the only frame (owner, 28 December 2026, `RYT-274`).** This replaces the
   frame of decision 5. Zones are no longer drawn, created or written: their rows stay in the database,
   and one with a faction's name still gives it its colour. Each person stands in one frame, that of
   the main faction they are in at the episode; without one, the last they left, else the next they
   join. The frame is worked out from where its people stand, never stored. Dragging a faction by its
   banner moves its people; Rearrange places factions, and people in none near whoever they know. From
   afar each faction is a card, small ones too, and people in none are one card that opens them in the
   list. A map whose frames cross offers to rearrange itself and moves nothing until someone asks.

## Consequences

- Without zones the server no longer carries what the mover cannot see. When a Player drags or
  rearranges, people only the DM sees stay where they were; the DM's map then shows the frame
  stretched and offers to rearrange.
- The faction text field is no longer written by the app. It stays in the table, filled, for one
  release as a fallback and is dropped by a later migration.
- MCP chronicle tools (ADR 067) read factions and memberships, create and edit faction entries
  (`save_person` with `kind`) and draw threads to factions (`save_thread`). Writing memberships from
  an AI app needs a new kind of change waiting for approval and is left for a later ticket; the
  `faction` argument of `save_person` still writes the old text.
- Reparto lists factions in their own group with their members and timelines.
- The conversion and its undo go through one RPC, `apply_chronicle_batch` (RYT-240), which runs
  thread, membership and person writes in one transaction by calling the RPCs that do each write,
  so every gate, revision, quota, log entry and hiding rule holds as it does one write at a time.
  The client builds the undo as the inverse batch and keeps it on the map's undo stack. A bundle is
  proposed only when every member reads the same threads in every episode afterwards, and, for the
  DM, when Players would too (a hidden copy does not let a visible faction thread through).
- From RYT-240 the card and New person write memberships instead of the faction text: a faction
  typed in New person is found by name or created, with a main membership from the first episode.
- Non-goals: nested factions (a faction inside a faction), automatic membership from zones, and
  rewriting threads already stored when a membership changes.
