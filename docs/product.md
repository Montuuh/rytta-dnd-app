# Product brief

## Purpose and roles

Rytta supports a group playing custom D&D campaigns in the same room. Players use
phones/tablets to consult information that otherwise requires paper bookkeeping.
A screen lying on the table shows the battle map under physical miniatures: Rytta's tabletop
(ADR 032) or another map tool. Keep the table playing.

- DM controls campaign content, character resources, merchants, prices and visibility.
- Players consult authorized information and eventually buy, sell, equip and use items
  through validated operations. They cannot directly edit gold, food, water or exhaustion.
- A future table display is a read-only projection, never a blindly mirrored DM session.

Roles belong to campaigns. A user can be a DM in one and a player in another.
Bootstrap creates the first DM. Players join by a table code, link or QR that the DM accepts
request by request (ADR 069), or by an email-addressed in-app invitation; multiple DMs may share
management. Promote another DM before stepping down or leaving. Creator
attribution confers no special privileges. The campaign hub lists campaigns and invitations.
A new campaign is ready to play: the DM chooses at creation what Players see (full table,
essential or custom) and whether the basic items enter the storeroom, and a preparation list
guides the first session (ADR 070). A quick character gets its class's starting equipment, gold and
suggested spells once, which the DM can undo (ADR 071). The screens for these three are being
finished.

A Player sees what others did for or to them outside combat: loot, gold with its amount and the DM's
reason, trades, decisions on their proposals and orders, quests, shops, chronicles revealed, a level
up and rests. A bell with a count on every campaign screen opens a tray of the last 30 days; a short
notice shows new arrivals while the app is open, loot gets a one-time card with its picture, and dots
mark the bar and the hub. Players see only their own things, and the DM does not see whether they
saw them (ADR 072). The tray starts empty at release. The DM's landing shows what is going on now: the
live encounter with whose turn and the party's life, an open session, or the thread of the last one;
the party at a glance; join requests, orders, proposals and rests waiting in one place, settled in
place with five seconds to undo; and shortcuts by moment (ADR 073).

Everyone has one search in the header of every campaign screen: the rules, in Spanish or English and
with small mistakes forgiven, and whatever that person can already see in the campaign. The best match
reads without opening it, a rule opens over the current screen, and before typing it offers what
affects the reader now. Nothing hidden from a Player appears, not even as a count (ADR 074). The
glossary stays a module, to read at leisure and for the house rules.

Crónicas opens on a cover: the last summary and the earlier episodes. A new campaign starts with three
first steps, and the other places appear as the table uses them; one short summary per session, written
by anyone in one box, is enough. Closing a session writes that session's summary and never replaces an
earlier one, and "La última vez" at the top of Grupo opens it (ADR 075).

Accepted requirement for RYT-003: the DM creates a character before inviting its Player.
The invitation targets that character; acceptance links it to the Player in the same campaign.
Initially each Player has at most one assigned character per campaign, and a character has
at most one assigned Player. Characters can await assignment without a player account.
Multiple characters per Player and character activation/deactivation are deferred.
This flow is not yet implemented; see [ADR 004](decisions/004-player-character-assignment.md).

## Delivery strategy

This delivery establishes code, contracts, UI primitives, navigation and docs.
First playable milestone: identity → campaign invitations → DM resources →
inventory/equipment/use/undo → merchants. Each is a separate verified slice.
Quests, glossary and combat follow; atlas, album, stronghold and crafting are later modules.

## Assumptions and decisions to settle

- D&D edition and encumbrance variant are not yet chosen; support homebrew.
- Store money in integer copper; weight, water and travel units need a ruleset decision.
- Mano Hundida is an instance of the stronghold domain, not a global hardcoded subsystem.
- Interface languages are Spanish (default) and English, selected per device. Dark mode
  is the default; light mode is optional. User-authored campaign content is preserved.
- Start online. Offline mutation queues require explicit conflict/economy semantics.
- Google is the only initial identity provider, with open registration and no email allowlist.
  Email invitations last seven days and appear inside Rytta; no email notifications are sent. A table
  code lasts seven days and a request waits 48 hours for the DM.
- Before affected tickets, settle character reassignment details, public HP visibility, undo limits, resale rounding,
  supported browser floor and glossary sources.

## Non-goals

Remote-play chat, player-moved tokens, IR touch hardware, 3D dice, autonomous DM and
subscriptions.
The in-person table supports shared exploration and light; only the DM moves miniatures
on the digital map ([ADR 042](decisions/042-tabletop-visibility.md)).
No brainstorming item is implicitly promised for the first release.
