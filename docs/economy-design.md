# Economy helper: design analysis

Status: design agreed with the owner, 2026-12-02 (answers in section 12). Nothing here is
implemented. Decision record: [ADR 064](decisions/064-economy-treasury.md); deliveries RYT-208 to
RYT-212 (section 13).

Sources: the Rytta code and ADRs as of `0aa7f8d0` (ADR 014 inventory, ADR 016 shops, ADR 022
trades, ADR 043 money and catalogue, ADR 044 shop types, ADR 049 session continuity, ADR 050
quests, ADR 056 command centre, ADR 058 storeroom, ADR 062 assistants) and SRD 5.2.1
(CC-BY-4.0): "Starting Equipment at Higher Levels" (p. 24), "Selling Equipment" (p. 89),
"Lifestyle Expenses", "Hirelings" and "Spellcasting Services" (pp. 101–102), "Crafting Nonmagical
Items" (p. 103), "Magic Item Rarities and Values" and "Magic Item Crafting Time and Cost"
(pp. 205–206) and the `+1/+2/+3` weapon, armor, shield and ammunition entries.

## 1. The problem at a homebrew table

A DM who runs shops, hands out loot and invents items keeps the whole economy in their head.
What goes wrong, in the order a table notices it:

1. **How much do I give?** Rewards are improvised per session, so the party drifts too rich (gold
   stops mattering, shops are trivial) or too poor (nobody can afford a healing potion).
2. **Prices that contradict each other.** A homebrew `+1` longsword cheaper than a chain shirt;
   the same potion at 50 gp in one shop and 25 gp in another; a magic consumable at the full
   permanent value; items with no value at all.
3. **Money machines.** Rytta's own rules allow them today: a character with a −50 % modifier
   buys at 50 % of list price in a shop whose resale is 60 % of that same list price, and earns
   10 % per round trip, unlimited if the stock is unlimited and the shop sells automatically.
   Buying in one shop and selling in another with a higher quote does the same.
4. **Unfair split.** One character holds most of the gold and the magic; another has nothing.
5. **Nothing to spend on.** Gold piles up because no shop sells anything the party wants at its
   level, or no shop is within reach of its purse.
6. **Forgotten promises.** "The mayor pays 200 gp for the wolves" lives in a free-text field of
   the session handoff and is forgotten.
7. **Unexplained balances.** The DM edits gold by hand (`set_character_resources` writes before
   and after values, no reason), so nobody can say why the party has 3,000 gp.

The helper is a DM instrument that answers 1, detects 2 to 6 with evidence and a remedy, and,
in a later phase, makes 7 impossible.

## 2. What Rytta already has (the data the helper reads)

| Area        | Data                                                                                                                                                                          | Notes for the helper                                                                                 |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Purse       | `character_resources.gold numeric(12,2)`                                                                                                                                      | gp with cents (ADR 043). DM edits set an absolute value.                                             |
| Catalogue   | `item_definitions`: category, rarity, `value_gp` (DM-only), `basic_key`, properties (`attackBonus`, `acBonus`, `rations`, `water`, `container` …), origin                     | Pack entries carry `costCp` and rarity; magic items have rarity but often no price.                  |
| Holdings    | `inventory_items` stacks with `source` dm/player/shop                                                                                                                         | Only dm/shop units are sellable (ADR 016) and give supplies (ADR 043).                               |
| Item ledger | `inventory_events`: grant, use, remove, purchase, sale, revert, trade_in/out, merge                                                                                           | No gold amounts.                                                                                     |
| Shops       | `shops` (kind, mode auto/approval, visibility, open, `resale_percent`), `shop_listings` (price, stock or unlimited, visibility), `shop_modifiers` (−100..100 % per character) | Purchase price rounds half up; resale rounds down from the shop's own list price, else the DM value. |
| Orders      | `shop_orders`, `shop_order_lines` (list, offered, countered, final price, reverted quantity)                                                                                  | Complete record of shop gold flow.                                                                   |
| Trades      | `trades` with gold per side                                                                                                                                                   | Gold moves between characters; creates none.                                                         |
| Loot        | `distribute_loot`, `private.loot_batches`                                                                                                                                     | Items only, no gold.                                                                                 |
| Gold moves  | `private.move_gold(delta)`                                                                                                                                                    | Writes no journal row; gold history must be rebuilt from orders, trades and `character_events`.      |
| Level       | `campaigns.party_level`, `campaign_events` 'party_level'                                                                                                                      | Level-up times are known.                                                                            |
| Encounters  | encounter builder with SRD 5.2.1 XP budget and difficulty                                                                                                                     | A reward can be sized by the difficulty.                                                             |
| Quests      | `quests` with status (rumour, active, completed, failed)                                                                                                                      | No reward field.                                                                                     |
| Session     | `session_handoffs.pending_reward` (free text)                                                                                                                                 | Promises today.                                                                                      |
| Assistants  | Forge proposals for shop stock and loot (ADR 062)                                                                                                                             | Can be checked by the same engine before the DM accepts them.                                        |

Players never read `value_gp` (RYT-156) and never see another character's purse beyond what the
party sharing already shows. The helper is DM-only and must keep it that way.

## 3. Principles

1. **Evidence, not a score.** Every warning names the items, shops and characters involved and
   the numbers that prove it. No single opaque "economy health" figure.
2. **Homebrew is legitimate.** The baseline is the campaign's own economic charter, not the rules
   as written. The DM can mark any finding as intended; it stays silent until its inputs change.
3. **Remedy in place.** Each finding offers the fix it implies through the RPCs that already own
   that data (listing price, resale, item value, rarity, shop mode), previews before and after,
   and never changes anything without the DM's tap.
4. **Coherence before taste.** Contradictions inside the campaign's own data (a money machine,
   one item at two unrelated prices) matter more than distance from a reference curve.
5. **At the table in two taps, in depth at home.** The table needs one answer: "how much for
   this?". Preparation needs the full picture. Same engine, two depths.
6. **Where the decision is made.** A price warning belongs beside the price stepper, a reward
   suggestion inside the loot drawer and at the end of a fight. The Treasury panel is the overview,
   not the only door.
7. **The server stays authoritative.** The helper reads; every write goes through existing or new
   transactional RPCs. The browser never computes a balance it then writes.

## 4. How the design got here

**Version 1: an economy dashboard.** A command centre panel with a health score, a wealth line
chart, a gold-flow chart, a warnings list and a reward calculator form. Rejected after review:

- The score was opaque and punished intended homebrew (a poor, low-magic world scores "bad").
- Charts on a 390 px phone mid-session are unreadable; a dashboard reads as a template, against
  the field-journal identity.
- It assumed a gold history that does not exist (`move_gold` writes no journal, DM edits have no
  reason).
- Warnings without a fix only nag.

**Version 2: Treasury with five instruments.** A charter (baseline knobs), an appraiser, a wealth
"riverbed", a loot calculator and a findings list; a server snapshot feeding a client rules
engine; acknowledgements. Reviewed again:

- Five instruments in one panel is still a destination the DM must remember. The value is in
  context: the price mark in the shop row, the budget in the loot drawer, the reward at the end
  of combat, the count on the command centre home.
- "Expected wealth minus current wealth" was missing: a budget built only from the curve's
  level-to-level difference ignores what the party spent. A gap to the target corrects itself.
- Magic items do not convert to gold at the table. SRD 5.2.1 itself gives coins and magic items
  separately, so wealth and magic must be two measures, not one gp total.
- Without severity classes the list would be noisy; without exposure (auto shop, visible,
  unlimited stock) a harmless contradiction would look as serious as an open money machine.
- Pricing rules duplicated in the browser can drift from SQL; they need a parity test.

**Version 3 (this document).** One analysis engine (`features/economy`) consumed in five places;
a campaign charter; four finding classes with exposure; wealth and magic as separate measures;
a gap-based reward suggestion that can also be rolled with the table's dice; phase 2 makes every
gold movement carry a purpose. Sections 5 to 11 describe it.

## 5. The campaign economic charter

One record per campaign (DM-only) that says what "normal" means here. Presets fill it; every
value can be edited.

| Field             | Presets                                                | Effect                                                                               |
| ----------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Wealth            | Poor ×0.5 · Standard ×1 · Rich ×2 · Hoard ×4           | Scales the wealth curve.                                                             |
| Magic             | None · Low ×0.5 · Standard ×1 · High ×2 · Very high ×3 | Scales the magic allotment.                                                          |
| Price index       | ×0.5 … ×3, default ×1                                  | Local prices relative to the SRD (a frontier town at ×1.5).                          |
| Tolerance         | Strict · Normal · Loose                                | Width of the bands before a drift becomes a finding.                                 |
| Rewards per level | default 8                                              | How many reward moments the DM expects per level (fights with loot, quest payments). |
| Custom curve      | optional anchors per level                             | Replaces the reference curve entirely.                                               |

The charter is shown as one line at the top of the Treasury ("Standard wealth · low magic ·
prices ×1.2") and edited in a sheet. Changing it re-evaluates findings at once.

## 6. Reference values

### 6.1 Price of an item

The engine resolves one reference price per definition, in this order, and always says which:

1. The pack or SRD price of a basic item (`basic_key`, `costCp`) times the price index.
2. For a magic item, the SRD 5.2.1 value by rarity: common 100, uncommon 400, rare 4,000, very
   rare 40,000, legendary 200,000 gp; artifacts are priceless. Halved for a consumable other than
   a spell scroll. A magic weapon or armor adds its base item's cost (the SRD example: rare plate
   armor is 4,000 + 1,500 = 5,500 gp) when the base can be identified.
3. Nothing: the item is "unappraised", a hygiene finding.

`value_gp` is the DM's own price and is compared against the reference, never overwritten.

Rarity bands for "priced outside its rarity" use geometric midpoints between neighbouring values
(uncommon spans about 200–1,265 gp), so a price is judged on a logarithmic ruler, which is the
only honest way to compare 1 cp and 200,000 gp on one screen.

### 6.2 Power implies rarity

SRD 5.2.1 fixes the rarity of plain bonuses: weapon and ammunition +1 uncommon, +2 rare, +3 very
rare; shield +1 uncommon, +2 rare, +3 very rare; armor +1 rare, +2 very rare, +3 legendary. An
item whose properties carry `attackBonus`/`damageBonus` or `acBonus` above its marked rarity is
under-rated. Other homebrew properties (speed, container reduction, supplies per unit) get Rytta
heuristics that are labelled as such and tuned with the owner's own items.

### 6.3 Wealth by level

SRD 5.2.1 gives the wealth of a character who starts above level 1: normal starting equipment at
2–4, then 500 + 1d10×25 gp at 5–10, 5,000 + 1d10×250 gp at 11–16 and 20,000 + 1d10×250 gp at
17–20. Taking the average coin plus about 150 gp of starting equipment gives anchors at levels 1,
5, 11 and 17; level 20 extends the last step by ×1.15 per level (a Rytta assumption). A monotone
cubic curve through the anchors in log space removes the steps of the table:

| Level | Target gp per character | Normal band (÷2 … ×2) | Growth to next level |
| ----- | ----------------------- | --------------------- | -------------------- |
| 1     | 150                     | 75–300                | 80                   |
| 2     | 230                     | 115–455               | 120                  |
| 3     | 350                     | 175–700               | 180                  |
| 4     | 530                     | 265–1,060             | 260                  |
| 5     | 790                     | 395–1,580             | 370                  |
| 6     | 1,160                   | 580–2,310             | 540                  |
| 7     | 1,690                   | 845–3,390             | 765                  |
| 8     | 2,460                   | 1,230–4,920           | 1,040                |
| 9     | 3,500                   | 1,750–7,000           | 1,360                |
| 10    | 4,860                   | 2,430–9,720           | 1,670                |
| 11    | 6,520                   | 3,260–13,050          | 1,910                |
| 12    | 8,430                   | 4,220–16,850          | 2,100                |
| 13    | 10,550                  | 5,270–21,050          | 2,300                |
| 14    | 12,850                  | 6,420–25,650          | 2,520                |
| 15    | 15,350                  | 7,680–30,700          | 2,840                |
| 16    | 18,200                  | 9,100–36,400          | 3,320                |
| 17    | 21,500                  | 10,750–43,050         | 3,560                |
| 18    | 25,100                  | 12,550–50,150         | 3,580                |
| 19    | 28,650                  | 14,350–57,300         | 4,090                |
| 20    | 32,750                  | 16,350–65,500         | —                    |

The curve measures **purse wealth**: gold plus the reference value of non-magic holdings
(consumables included, quest items excluded). Magic items are measured apart (6.4). The charter's
wealth factor multiplies the whole table; tolerance narrows the band (Strict ÷1.5…×1.5) or widens
it (Loose ÷3…×3). The table is data in the engine, versioned, with its derivation in a test.

### 6.4 Magic allotment by tier

The same SRD table gives magic items per character at each start tier: 1 common at 2–4; 1 common
and 1 uncommon at 5–10; 2 common, 3 uncommon and 1 rare at 11–16; 2 common, 4 uncommon, 3 rare
and 1 very rare at 17–20. Times the charter's magic factor, this is the expected count per rarity
a character holds by the end of the tier. Held means a dm or shop stack of a definition with
rarity above common (player stacks do not count, as they mint nothing).

## 7. The analysis engine

`src/features/economy` (public entrypoint only):

- `domain/reference.ts`: price resolution (6.1), rarity bands, power-implies-rarity (6.2).
- `domain/curves.ts`: wealth table, bands, magic allotment, the charter's factors.
- `domain/pricing.ts`: the purchase and resale formulas, reused from `features/shops` so there is
  one copy, with a parity test that runs the same cases through the SQL functions in PGlite.
- `domain/rules/*.ts`: one file per rule: `id`, class, `evaluate(snapshot, charter) → Finding[]`.
- `domain/findings.ts`: severity from class and exposure, grouping, fingerprints.
- `domain/reward.ts`: the reward suggestion (section 9).
- `data/`: the snapshot and charter adapters, validated with zod.
- `ui/`: the Treasury panel, the inline marks and the reward sheet.

### 7.1 Snapshot

`get_economy_snapshot(campaign)` (DM and admin access only, security definer, read-only, one
round trip) returns what the rules need and nothing else: the charter; party level and its
level-up time; active and absent characters with level and gold; holdings aggregated per
character, definition and source; the definitions that are held, listed or priced (with
reference fields: category, rarity, value, basic key, pack price, the properties the rules read);
open and closed shops with mode, visibility, resale and image-free fields; listings with price,
stock and visibility; per-character modifiers; gold flows since a date, aggregated per character
and kind (purchase, sale, revert, trade, manual adjustment) from orders, trades and resource
events (a starting kit's gold, kind `starting`, is left out); quest statuses; and the acknowledgements. Bounded: when a campaign exceeds the limits
(for example 2,000 definitions), the snapshot says so and the panel shows "partial analysis".

The rules run in the browser because they are pure, testable, translated and cheap to change; the
server only gathers.

### 7.2 Finding classes and severity

| Class         | Meaning                                        | Default severity                    | Goes to the command centre home |
| ------------- | ---------------------------------------------- | ----------------------------------- | ------------------------------- |
| Money machine | Gold can be created by repeating legal actions | Critical when exposed, else warning | Yes                             |
| Contradiction | The campaign's own data disagrees with itself  | Warning                             | Yes                             |
| Drift         | Distance from the charter beyond tolerance     | Note, warning when far              | No                              |
| Housekeeping  | Missing data that blinds the analysis          | Note                                | No                              |

Exposure raises or lowers severity: an automatic shop, visible to the party, open, with
unlimited stock is fully exposed; an approval shop is low exposure because the DM sees every
order; a hidden or closed shop is none.

### 7.3 Rules

Money machines:

- **M1 Resale above purchase in one shop.** For a character with modifier `m` in shop S:
  `floor(r × p) > round(p × (1 + m))`. Evidence: price, modifier, quote, profit per unit, stock.
  Fixes: lower resale to `100 + m` %, reduce the modifier, switch the shop to approval.
- **M2 Buy here, sell there.** For any character who sees both shops: cheapest purchase of an
  item in A below the best resale quote in B. Fixes: raise A's price, lower B's resale, limit
  stock in A.
- **M3 Supplies for nothing.** A consumable that gives rations or water at a cost per ration far
  below the SRD Rations price, in a shop the party sees. Fix: set its price from the supplies it
  gives.

Contradictions:

- **C1 One item, unrelated prices.** The same definition listed in several shops with a spread
  beyond tolerance and no per-shop reason (shop types are not a reason by themselves).
  Fix: align to one price, or mark the shop as "expensive" in its note and acknowledge.
- **C2 Price outside its rarity.** A magic item whose DM value or listing price falls outside its
  rarity band. Fix: set the value to the reference, or change the rarity.
- **C3 Under-rated power.** Bonuses imply a higher rarity than marked (6.2). Fix: raise rarity.
- **C4 Consumable at permanent value** and the reverse. Fix: halve or double.
- **C5 Look-alike items, different values.** Two live definitions with the same normalised name
  in one language and values far apart. Fix: merge (the existing `merge_item_definitions`) or
  align values.
- **C6 Unpaid promise** (phase 2): a completed quest with a promised reward not delivered.

Drift:

- **D1 Purse outside the band.** A character's purse wealth outside the band for the party level.
- **D2 Concentration.** One character holds more than a set share of the party's purse or magic.
- **D3 Magic ahead of the tier.** Held magic above the allotment, or an item two rarities above
  the tier (a very rare item at level 4).
- **D4 Nothing to buy.** The median purse exceeds several times the dearest visible listing, or
  no visible shop sells anything of the current tier's rarity.
- **D5 Out of reach.** The median purse cannot pay the cheapest useful listing of a shop.
- **D6 Hoarding.** A character's gold keeps rising across several level-ups with no purchases.

Housekeeping:

- **H1 Unappraised items** held or listed without any price.
- **H2 Manual adjustments without a reason** (phase 2, once the journal exists).

### 7.4 Acknowledgement

"Intended" stores the rule id, the subject (item, shop, character) and a fingerprint of the
inputs bucketed on a log scale, with an optional note. A finding stays silent while its
fingerprint holds; a material change (a price doubles, a resale moves) brings it back with "this
changed since you accepted it". The Treasury lists accepted findings so the DM can revoke them.

### 7.5 Fixes

A fix is a typed action the existing RPCs already accept: listing price (`save_listing`), resale or
mode (`save_shop`), item value or rarity (`save_item_definition`), modifier, merge. The sheet
shows before and after for every affected price and the finding that would disappear. Each fix
carries its request id and revision, so a stale screen cannot apply it. A notification offers
Undo, which re-applies the previous values with a revision check. Fixes that touch several rows
(align one item in five shops) need one batch RPC so they are atomic.

## 8. Where it appears

1. **Treasury panel** (`?panel=treasury`, in the command centre's Party group). The charter line;
   the findings as ledger slips grouped by class, each with its evidence line, its main fix and
   "Intended"; the party's purses on their bands; the level budget and the magic allotment; the
   price ruler on tablets.
2. **Command centre home.** Money machines and contradictions join the pending work as one row
   ("2 money machines in the shops"), loaded after the other home queries.
3. **Shops panel.** A mark beside the price of a listing row that a finding touches, with the
   reference in words ("High for uncommon: reference 400 gp"); the resale slider shows the
   resale at which a money machine opens.
4. **Storeroom item pane.** The reference price, its source and the rarity check.
5. **Loot drawer, end of combat and the quick switcher.** The reward suggestion (section 9). The
   quick switcher gains "Reward" (`?do=reward`).
6. **Forge proposals.** Stock and loot drafted by the Forge are checked before the DM accepts
   them ("this loot gives three rare items at level 4").

7. **The stash (RYT-265).** The Treasury has a row for it: the gold in the purse and what its things are worth.
   Gold that goes in or out of it is neither income nor expense.

Players see nothing new in phase 1.

## 9. Reward suggestion

The question at the table is "how much do I give for this?". The answer:

1. **Target.** By the end of the current level the party should be at the next level's target:
   `T = W(level + 1) × wealth factor × active characters`.
2. **Gap.** `G = T − current purse wealth of the active characters`. Spending lowers the purse
   and raises the gap, so the suggestion replaces what was spent on consumables and services
   without counting them.
3. **Moments left.** `R = rewards per level − reward moments since the last level-up` (phase 1
   counts DM gold increases and loot distributions; phase 2 counts awards), at least 1.
4. **Weight of this moment.** Low fight 0.5, moderate 1, high 1.5, minor quest 1.5, major quest
   2.5, arc ending 4 (charter data).
5. **Suggestion.** `G / R × weight`, shown as a range (×0.75 … ×1.25) with the middle marked.
   When the gap is not positive the suggestion is "no coin: the party is above the curve", with
   non-coin ideas (a favour, a contact, a consumable).
6. **Dice.** The same mean as a dice expression the table can roll with Rytta's dice
   (`3d6 × 10 gp` for a mean of 105), for a DM who wants the randomness.
7. **Magic.** The lowest rarity with allotment left in the current tier, or "none left: a
   consumable of that rarity" (halved value).
8. **Impact.** Before handing it out: where each character lands on the band and how much of the
   level budget remains.

The sheet ends in the existing actions: add items through the loot drawer; in phase 2 also
"Give gold" and "Promise" (section 10).

## 10. Phase 2: gold with a purpose

The analysis is only as good as the gold history. Phase 2 closes the gap:

- **Gold journal.** `gold_movements` (campaign, character, delta, balance after, kind, reason,
  reference to an order, trade, quest, encounter or loot batch, actor, time). `private.move_gold`
  gains a kind and a reference; `set_character_resources` writes a "manual adjustment" when gold
  changes. The kind `starting` (ADR 071) records the gold of a starting kit; it stays out of the
  flows and the river, `undo_gold` refuses it, and the kit's own undo reverses it. Existing history is reconstructed once from orders, trades and resource events and
  marked as reconstructed.
- **Give gold.** `award_gold` (DM): an amount split evenly or per character among active
  characters, with a reason and an optional quest or encounter, idempotent and undoable by the
  DM. `distribute_loot` gains an optional gold line so one reward hands out both.
- **Charge gold.** `charge_gold` (DM): services (spellcasting, hirelings), fines and any other
  charge with its reason, the sinks the campaign has today only by hand. Lifestyle upkeep per
  week or month is not part of it (owner, P9).
- **Promises.** A reward promised on a quest (amount, items, who promised it, DM-only by
  default). Completing the quest raises C6 until it is paid through "Give gold" or voided.
  Promises replace `pending_reward` free text in the session close.
- **Gold river.** With the journal, the Treasury can show where gold came from and where it went
  per level, drawn as a ledger column of sources and sinks, not a chart template.

## 11. Data, security and testing

- New tables (phase 1): `economy_charters` (one row per campaign, revision-checked) and
  `economy_acknowledgements`. RLS on, no client grants; `get_economy_snapshot`,
  `save_economy_charter`, `acknowledge_finding` and `revoke_acknowledgement` are DM-only
  security definer RPCs with request ids and the campaign lock where they write. Admin access
  (ADR of RYT-185) reads as a DM.
- Phase 2 tables: `gold_movements`, `reward_promises`. Gold moves only inside transactional RPCs.
- Players never receive the snapshot, the charter, findings or reference prices. Denial tests for
  anon, outsider, Player and a DM of another campaign on every RPC.
- Gold reasons are visible to the recipient (RYT-254, ADR 072): from the release on, the Player whose
  purse changes reads the amount, the reason and the balance of each `award`, `charge`, `loot` and
  `manual` movement on their own character, through Player news; an `undo` strikes that row. Reasons
  typed before the release are never shown, and no Player reads another character's movements. "Give
  gold", "Charge gold", the loot gold line and the sheet's gold field say under the reason who will
  read it.
- PRE and PROD as usual: tables in `pre`/`pre_private` through the ETL; production migration
  reviewed and applied within the delivery.
- Tests: one fixture campaign per rule (finding present and absent), the pricing parity test
  against SQL, curve derivation, fingerprint stability, reward arithmetic at levels 1, 5, 11, 20
  and with a custom curve; e2e of the panel, the shop mark and the reward sheet at 390 px and
  820 px in both themes and languages, with axe.
- Demo: the demo campaign gets a seeded economy with one finding of each class, labelled as demo.

## 12. Owner decisions

Options page answered on 2 December 2026: every recommended option.

| Question            | Decision                                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| P1 Home             | A Treasury panel, a row on the command centre home and marks in context (shops, storeroom, loot, end of combat, Forge). |
| P2 Findings         | Ledger slips with their evidence, one fix and "Intended". No health score.                                              |
| P3 Party wealth     | Each character's purse on its band, on a log scale, with the party level marked.                                        |
| P4 Reward           | A range with the middle marked and a dice expression to roll it.                                                        |
| P5 Baseline         | The SRD-anchored curve with presets and optional custom anchors.                                                        |
| P6 Money machines   | Warn and propose the fix; the shop rules do not change.                                                                 |
| P7 Phase 2          | Gold journal, Give gold and Charge gold with a reason, promises on quests.                                              |
| P8 Promises         | DM-only; a completed quest with an unpaid promise raises C6.                                                            |
| P9 Lifestyle upkeep | Not now: purchases and services are enough sinks.                                                                       |
| P10 Living market   | A planned ticket for later.                                                                                             |
| P11 Name            | "Tesorería" in Spanish, "Treasury" in English.                                                                          |
| P12 Forge           | Forge stock and loot proposals go through the same analysis before the DM accepts them.                                 |

## 13. Deliveries

1. **RYT-208 Economy engine and Treasury (phase 1, read-only).** Charter, snapshot, rules M1–M3,
   C1–C5, D1–D6, H1, acknowledgements, the panel and the home row. One migration.
2. **RYT-209 Marks in context and fixes.** Shop rows, resale slider, storeroom pane, Forge
   proposals; fixes with Undo and the batch price RPC.
3. **RYT-210 Rewards.** Reward sheet, dice expression, magic suggestion, loot drawer and
   end-of-combat entry, quick switcher action.
4. **RYT-211 Gold with a purpose (phase 2).** Journal and reconstruction, Give gold, Charge gold,
   promises on quests, C6, H2 and the gold river.
5. **RYT-212 Living market (later).** DM-declared events that move prices per category or region,
   read by the engine as part of the reference price.

## 14. Non-goals

- Automatic price or balance changes without the DM's tap.
- A market simulation with supply and demand.
- Several currencies, barter, banking or loans.
- Player-facing wealth comparisons or the DM's reference prices shown to Players.
- Judging content packs themselves: the helper analyses the campaign's use of them.
