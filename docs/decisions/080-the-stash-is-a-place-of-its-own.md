# ADR 080: The stash is a place of its own, and nothing gets in or out of it unwritten

Date: 2026-12-23. Status: accepted for `RYT-265`; the five migrations are applied to the hosted project.

## Context

The owner chose on 2026-12-23 (G1–G10, in `docs/evidence/RYT-265/design.md`) that the group has a stash:
anybody leaves things and takes them at once, a common purse is shared out, the DM hands out loot to it, a
sale can pay it, and everybody reads who took what.

Until now a stack always had a character. About twenty functions, the row policies, the armor class, the
trades, the shops and the economy read it that way. And two people will touch the same thing at the same
moment, at a table, on bad Wi-Fi.

## Decision

1. **Tables of its own.** `private.stashes` (one purse per campaign), `private.stash_lots` (the things) and
   `private.stash_moves` (the journal of both). No client reaches them: nine functions read and write.
2. **A thing is five things.** Definition, source, own name, own picture and note. Units join only when the
   five are equal, in the stash and on arriving in a satchel. Equal units are alike: nobody can tell which
   one came from where, and no rule pretends to.
3. **Four functions touch units and one touches the gold.** `lot_add` and `lot_take` for the stash,
   `stack_add` and `stack_take` for a satchel, `stash_gold` for the purse. Each operation is one transaction
   under the campaign lock. A deferred trigger refuses, at commit, a change of the stash's gold without its
   move, as the purses have (ADR 064).
4. **A request id is one intent.** A repeated request answers what moved then and the stash as it is now.
   What is stored is the group and the amount, never a copy of the stash.
5. **"Not used" is a quantity.** What can be given back of a taking is the lesser of what was taken and not
   returned, and the loose units of that identity in that satchel. It does not expire. Renamed, annotated or
   worn, it is no longer that thing; "leave in the stash" still works.
6. **The ledger says `trade_in` and `trade_out`, with a mark.** The released web refuses a satchel's whole
   ledger when it meets a kind it does not know. `after_value.stash` holds the request. **Any reader of
   those two kinds must look at the mark**: without it, a taking looks like a trade.
7. **New shapes are asked for.** The journal's kind `stash` reads `manual`, and a saved batch with a line for
   the stash is left out, unless the caller passes `with_stash`. A sale for the stash is an option of the
   call. Requests of the web of before keep their payload, digest and answer.
8. **A sale is paid in one place.** `complete_order` serves the automatic sale, the DM's approval and the
   accepted counter offer. The order remembers `pays_stash`, so an undo takes the gold from where it went,
   and refuses whole when it is no longer there. The move is the seller's, whoever approves.
9. **Sharing is whole gold, once.** The rest stays. The caller sends the balance they saw, so a second person
   who pressed at the same moment does not share out the remainder.
10. **Who has not come receives and does not act.** The DM may give to an absent character; its Player reads
    the stash and can move nothing until back. The news, the card and the notice wait for them too. That is
    presentation, not a secret: the movements and their own satchel already say it.
11. **A shared picture outlives its owner's change.** Units that travel name the file of whoever painted
    them. Nobody can replace or delete a copy's file while a stack or a lot names it.
12. **What a Player reads has no price and no account.** `value_gp` is null, `created_by` only their own, and
    the DM is a username or nothing. The storeroom's row policy is not widened: the stash is read through its
    function, and only the picture of what is or was there opens to the group.

## Alternatives rejected

- **`character_id` null for what is in the stash.** One missed `is null` in any of those twenty functions is
  a leak or a lost thing. The price of the other way is that units are copied between two tables.
- **A hidden character that owns the stash.** It would appear in every list of characters, and in the count of
  the budget.
- **New kinds in the ledger.** Every open tab would lose the satchel until reloading.
- **Undo by revision, as a grant has.** It breaks as soon as the same person takes another.
- **A stack apart for what came from the stash.** The satchel would show the same potion twice.
- **Asking the revision to take something.** At a table two people touch the stash all the time; only the
  quantity matters.

## Consequences

- The older functions (`grant_units`, `shop_add_units`, `trade_complete`, `unequip_item`, and the merge of two
  items inside a satchel) still join by definition and source alone. A plain potion can land in the one
  somebody named, and then cannot be given back as plain. Nothing is lost. `stack_add` is what a separate fix
  would call.
- A grant whose units went to the stash answers `Undo conflict`; a starting kit undone after leaving part of
  it reports the rest as gone.
- A lot stays at zero for its moves, and is filled again when an identical thing returns. Past 1000 empty lots
  in a campaign, a new one takes away those that moved longest ago, with their moves, but never one whose
  units can still be given back.
- A stash holds at most 300 different things. One more refuses the whole operation with `Stash full`, also a
  DM's loot (accepted): a batch handed out by halves is worse, and the DM's drawer says why.
- A Player reads a move without a name when it was for a character of the DM's own that they cannot know of.
- Moving gold in and out is neither income nor expense; the economy has to be told so.
- The seller must be in play to ask that a sale pays the stash, not to accept a counter offer later: the choice
  was already made.
- Notes travel with the thing and the whole group reads them. The screen says it before leaving it.

## Since then

- 2026-12-28 (`RYT-273`): `distribute_loot` is also a way out of the stash. In one transaction the DM's delivery
  takes lots (`lot_id`) and gold (`from_stash`) for characters, before anything new comes in, and gives new
  things and an amount of new gold to each and to the stash. The DM alone can call it. Out of the stash it writes
  the same moves as a taking, and gold that only changes place is still no income. `undo_gold` takes back the
  stash's part of a delivery too; that move names the batch it reverses (`reverses_group`) and the economy
  counts neither. A delivery that took gold out of the stash is not undone.
