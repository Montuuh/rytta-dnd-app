# ADR 064: a Treasury that finds incoherent economies and suggests rewards

Date: 2026-12-02. Status: accepted for `RYT-208`–`RYT-212`. Design analysis:
[economy-design.md](../economy-design.md).

## Context

A homebrew DM sets prices, resale rates, per-character modifiers and item values by hand across
several shops and packs, and hands out gold with no reference for what the party should hold at
its level. Rytta stores all of that, but nothing checks it. A resale above the purchase price turns
an automatic shop into a gold machine; the same item costs 50 gp in one shop and 900 gp in another;
a +2 sword is marked uncommon. Nobody sees these until a player finds them. Gold history is thin:
`private.move_gold` keeps no journal, and DM edits to gold have no reason.

The owner asked for a DM tool that analyses the economy, finds the incoherences and says how much
gold to give. The design went through three versions (a dashboard, five instruments, then one
engine in five places). The owner answered the options page on 2 December 2026 with every
recommended option.

## Decision

1. **One engine, several doors.** `src/features/economy` holds pure rules that run in the browser
   over a DM-only server snapshot (`get_economy_snapshot`, security definer, read-only, bounded).
   The results show up in five places: the "Tesorería"/"Treasury" panel in the command centre's
   Party group, a row on the command centre home for money machines and contradictions, marks
   beside shop prices and in the storeroom pane, the reward sheet in the loot drawer and at the
   end of combat, and the Forge's stock and loot proposals.
2. **Evidence, not a score.** Findings come in four classes: money machine, contradiction, drift
   and housekeeping. Each class has a default severity, raised or lowered by the shop's exposure.
   Every finding names its subjects and the numbers that prove it, and offers one fix through
   the RPC that already owns the data. There is no health score.
3. **Homebrew is the baseline.** A per-campaign charter sets the wealth factor, magic factor,
   price index, tolerance and rewards per level, and may replace the curve with custom anchors.
   "Intended" stores a fingerprint of the finding's inputs on a log scale, so the finding stays
   silent until those inputs change materially.
4. **SRD 5.2.1 anchors the reference.**
   - Magic item value by rarity, halved for consumables.
   - Base item cost for magic weapons and armor.
   - Rarity implied by plain +1/+2/+3 bonuses.
   - A wealth curve through the "Starting Equipment at Higher Levels" anchors (L20 is a Rytta
     extrapolation), with a band from ÷2 to ×2.
   - A separate magic allotment per tier.

   Wealth and magic are two measures, never one gp total.

5. **Warn, never enforce.** Money machines are reported with their fix. The shop rules and the
   resale formula stay unchanged, and no fix is applied without the DM's tap. A fix carries a
   request id and a revision so a stale screen cannot apply it, and it can be undone.
6. **Rewards as a range.** The suggestion comes from the gap between the party's purse and the
   next level's target. It is divided over the reward moments left in the level and weighted by
   the size of the moment. It is shown as ×0.75–×1.25 with the middle marked, plus a dice
   expression with the same mean, the magic rarity still due, and where each character would land.
7. **Gold with a purpose is phase 2.**
   - A `gold_movements` journal, with existing history reconstructed once and marked as
     reconstructed.
   - `award_gold`, and `charge_gold` for services and fines with a reason.
   - A gold line in `distribute_loot`.
   - DM-only reward promises on quests, which replace the free-text pending reward.

   Lifestyle upkeep is not charged.

8. **Players see nothing new.** Players never read the snapshot, the charter, the findings or the
   reference prices (RYT-156 already keeps `value_gp` from them). Admin access reads as a DM.

## Consequences

- One copy of the purchase and resale formulas is shared with `features/shops`. A parity test runs
  the same cases through the SQL functions in PGlite.
- The engine is only as good as the data. Phase 1 reconstructs gold flows from orders, trades and
  resource events, and says when an analysis is partial.
- The curve, the bands and the heuristics for homebrew properties are versioned data with their
  derivation in tests. Changing them changes findings, so a version bump brings acknowledged
  findings back.
- A later living market (RYT-212) enters the engine as part of the reference price. No other
  rule changes for it.
- Non-goals: automatic balancing, a supply-and-demand simulation, several currencies or banking,
  player-facing wealth comparisons, and judging content packs themselves.

## Addendum: gold reasons reach the recipient (RYT-254, 2026-12-21)

Decision 8 still holds for the snapshot, the charter, the findings and the reference prices. The gold
journal is no longer DM-only for one reader: from the release of
[ADR 072](072-player-news-written-by-observers.md), the Player whose purse changes reads the amount,
the reason and the balance of the `award`, `charge`, `loot` and `manual` movements on their own
character, and an `undo` strikes the row it reverses. Nothing written before the release is shown.
Players never read other characters' movements. "Give gold", "Charge gold", the loot gold line and
the sheet's gold field say under the reason who will read it.
