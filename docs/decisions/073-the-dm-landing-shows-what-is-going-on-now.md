# ADR 073: the DM landing shows what is going on now

Date: 2026-12-21. Status: accepted for `RYT-255`. Builds on [ADR 056](056-dm-command-centre-home-and-navigation.md)
(the command centre home) and revises decision K1 of [ADR 070](070-a-new-campaign-is-ready-to-play.md)
(see its addendum). Applied to the hosted project (PROD and PRE) on 2026-12-21.

## Context

The DM command centre was a menu of equal tiles and did not show what was going on (audit finding
F-038). "Ahora" appeared only during an encounter; "Pendiente" was rows that led elsewhere; six equal
tiles and seven campaign rows followed; "Prepara tu mesa" never showed for campaigns older than it.

The owner answered an options page on 2026-12-21 (M1–M11, in `docs/evidence/RYT-255/design.md`) and
accepted the recommended option for every point of the technical plan (R1–R7).

## Decision

1. **One pure function decides "Ahora".** `dmNow` (`src/features/campaigns/domain/dm-now.ts`) takes
   the live encounter, other live encounters, the open session, the thread of the last session, the
   preparation card, a rest request and the join requests, and returns the main card, its thin lines
   and the one filled action. No condition about "Ahora" lives in JSX. The main card is a fight (name,
   round, whose turn, who follows; "Continuar"), an open session (elapsed time, last note; "Añadir
   nota"), the thread of the last session (next scene, pending reward; "Empezar sesión"), a first
   session, loading or an error. Under a live card at most three thin lines: an open session, other
   live fights and a rest request. `dm-now.test.ts` has a test per state.
2. **Requests, orders and proposals always wait in one place.** Join requests, shop orders and item
   proposals are never lines under the card; they wait in "Te esperan", hidden when empty. A rest
   request belongs to the moment: a line during a fight or an open session, otherwise in "Te esperan".
   Each request appears once.
3. **Settling in place is held five seconds.** Accepting a join request, approving a shop order at the
   listed price or deciding a rest shows the outcome at once with "Deshacer"; nothing is sent until the
   five seconds pass (R2). Leaving the page (unmount, `pagehide`) sends what is still held; a tab
   closed before that leaves the request pending, never lost. An order with a price the Player offered
   opens the ledger instead (R7). Granting a rest from the landing rests the whole group now (R3).
4. **One read for the landing.** `get_dm_home` returns, for an active DM of the campaign only, what
   has no cheaper source: the five oldest pending orders (with whether a price was offered), the
   counts of pending orders, proposals, live invitations and Players without a character, and the
   facts of the preparation card. Counts are capped at 1000. Every part is an index read bounded per
   campaign. Measured over 60 seconds on the landing: 26.3 requests per minute before, 18.3 after.
5. **A session is opened explicitly.** `open_chronicle_session` opens the live session from "Empezar
   sesión", also with Crónicas off for Players (R1). It returns the open session when there is one,
   is idempotent by request id under the campaign lock and keeps one open session per campaign. It
   bumps no signal: a session stays out of Players' sight until its first shared note, as a DM-only
   note does. "Cerrar sesión" opens the existing close (journal, then chapter, R5).
6. **The preparation list is worked out for older campaigns (M9).** `get_dm_home` reads the facts for
   every campaign, and `table-prep.ts` decides each line from them: modules done when they equal a
   preset or Players see more than the party, storeroom, invite, encounter and session from what the
   campaign holds. Nothing is written for an older campaign until its DM presses "Ocultar":
   `update_campaign_start('hide_prep')` then stores a row with `origin = 'hidden'`. `get_campaign_start`
   and `undo_starter_items` read only `created` rows, so the storeroom notice and the starter undo are
   unchanged for older campaigns.
7. **The side list leaves the landing below 1200 px.** On the landing the side list of panels shows
   from 75em only (R6); it stays on wider screens and inside every panel. Where it shows, the landing
   does not repeat its destinations: the campaign settings row and the compact shortcuts to the
   bestiary and the storeroom are not drawn there. Two columns from 820 px with a place kept for the
   next-session module; on a phone the bottom bar starts with "Inicio".
8. **Hidden creatures are unnamed on the card (R4).** "Ahora" shows what the table screen shows: a
   hidden creature's turn reads "Turno oculto" and hidden creatures are left out of who follows.

## Alternatives rejected

- **"Ahora" decided in the components.** Each block would need its own copy of the state rules, and
  the order of lines would drift between them. One function is tested state by state.
- **Sending a decision at once with a compensating undo.** Undoing would remove the new member or
  revert the order where Players see it, and a rest cannot be undone at all. A confirmation every
  time was also rejected: too slow at the table. Holding the tap five seconds needs neither.
- **The existing lists for the landing.** `list_shop_orders` (the whole ledger with lines) and
  `get_shop_admin` (every shop with listings) are too heavy for a page opened at every visit; one
  bounded read lowers the requests.
- **Keeping the side list everywhere**, with two columns only from laptop width. The tablet would stay
  in one column, against M10.
- **Writing a start record for every older campaign.** It would rewrite existing campaigns (K1); the
  facts are read instead and only the DM's "Ocultar" writes.

## Consequences

- A DM who closes the tab within the five seconds leaves the request pending.
- `campaign_starts` has an `origin` column; a `hidden` row is not a start.
- The session date and attendance remain a later module.

## What remains to verify

- PGlite covers `get_dm_home`, `open_chronicle_session` and `hide_prep` with denial for anon,
  outsider, inactive member, Player and a DM of another campaign.
- Real sessions on the test schema with two accounts, a fight watched from a second device, a screen
  reader and iOS Safari. See `docs/evidence/RYT-255/validation.md`.

## Addendum: the last summary opens the cover (RYT-258, 2026-12-22)

On the thread of the last session, whether there is a summary to read comes from `hasSummary` in
`get_session_continuity`, and its link opens the cover of Crónicas instead of the journal
([ADR 075](075-chronicles-opens-on-a-cover-and-grows-with-the-table.md)). `dmNow` is unchanged and the
landing makes no new request.

## Addendum: the date of the next session is part of "Ahora" (RYT-263, 2026-12-23)

The place kept in the side column for the next session is gone. Between games "Ahora" is the date, with
who comes and what was left from the last time, and `dmNow` stays the only place that decides it
([ADR 078](078-the-next-session-is-one-row-and-an-answer-belongs-to-its-day.md)):

- a date ahead: "Preparar" is the filled action, or the first pending step of "Prepara tu mesa" while that
  list shows, and "Empezar sesión" stays outlined;
- the day of the date: "Empezar" is the filled action;
- no date: the card is the one of before, with a thin line under it to set one;
- a session open on its day: a line for each character whose Player said no.

The landing reads one thing more, every 30 seconds while it is on screen: 20.3 requests a minute at rest,
under the limit of 26.3.
