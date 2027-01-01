# ADR 088: A campaign says what changed, and a screen reads only that again

Date: 2027-01-01. Status: accepted for `RYT-300`. Completes RYT-114, which did it for trades and rests.

## Context

The fight, the map, the stash, the quests, the chronicles, the trades and the rests have a signal: the database says that they changed
and the screen reads them again. The sheet, the satchel, the party and the storeroom had none. Each one asked for all it shows every 10 or
20 seconds, and the phone stays open on the table for hours.

Production's own numbers on 1 January 2027: one sheet left open made 306 of the 384 requests of an hour. A round was eight requests, and one
of them was the whole list of the campaign's things, up to 216 kB. What the DM gave could take 20 seconds to be seen.

## Decision

1. **The database says which part of a campaign changed**, in `public.campaign_changes`: the campaign, the part and the moment. Triggers
   write it on the tables each part is read from, once for each part and transaction, and only when a row is another one.
   Neither which row, nor who, nor what.
2. **The screens ask for stamps, not for data.** `get_campaign_stamps` gives each part a stamp that is another one after any change. The
   application asks when the signal arrives, once a minute in any case, and every ten seconds while there is no live channel. It reads
   again only what shows a part whose stamp moved (`src/features/campaigns/domain/changes.ts`). One question at a time and a second
   between two: a fight, or somebody with a script, neither starves it nor multiplies it.
3. **A reading that is covered hardly asks by itself**: every five minutes, in case a change was never told (`quietInterval`). When the
   stamps cannot be had, each one goes back to its own interval at once; so does one that failed, because its change is told only once.
4. **The list of the campaign's things is read apart.** The satchel used to bring it in every reading. Now it takes the one at hand, unless a
   thing that is carried is not in it.
5. **What changed while a screen was opening is read once more.** There are no stamps from before to compare with, so each comes with its age.

## Consequences

- A sheet open and untouched for five minutes goes from 242 requests to 64, the satchel from 162 to 41 and the party from 147 to 53. What is
  left belongs to other readings.
- A change is on the other screens in about a second. Without the live channel, in ten seconds at most, and that is one small request.
- One's own operation is read twice: after its answer, as always, and after its signal. To tell them apart would take knowing when the
  transaction ended, which the database does not say.
- **A change can arrive in the middle of a press.** Whoever shows something before the server answers has to keep the readings away
  meanwhile, as the party's counters do, and whoever edits sends the revision they opened, never the one that came later.
- **A reading that shows something new must say so** in `shows`. If a column of another table decides what it returns, that table needs its
  trigger. Without it the change is seen only after five minutes.
- **A fight that is being prepared says nothing, nor does a creature that joins or leaves one.** A fight speaks while it runs, when it can lock a
  sheet. A Player can know that one of the other parts changed and when, also by something they cannot read: the health of somebody who
  does not share it, or a thing of the storeroom. Never what nor whose. They read the rows of the last minute only.
- A character that changes hands has all that `shows` lists read again, because whose it is decides what may be read. Somebody whose role changes
  starts from nothing. The pictures and the characters that can be claimed keep their own interval: what hides a fighter or invites
  somebody says nothing here.
- Somebody who is taken out of the campaign may see for about a minute what was on their screen, until the next question is refused. It
  was 20 seconds.
- The rows are deleted every night once they are a day old.

## Rejected

- **Only asking less often.** With 60 seconds the DM's gift takes up to a minute, and the things are still read whole.
- **A revision for each part in one row of the campaign.** Every change of a sheet would queue behind that row, inside operations that hold
  other locks.
- **Sending the change itself.** What a Player may see is decided by the policies and the functions that read; a payload would have to
  decide it again.
- **The time of the last change as the stamp.** Two operations can end in another order than they began, and the first would be hidden. The
  stamp also counts.
- **A foreign key to the campaign.** It takes a lock on the campaign's row in every change of a sheet, in the opposite order to the
  operations with gold.
