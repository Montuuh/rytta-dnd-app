# ADR 082: The cheat sheet carries its rules and opens where no campaign can be read

Date: 2026-12-24. Status: accepted for `RYT-268`. Amends [ADR 051](051-campaign-content-packs.md), which said
that the app never falls back to a bundled SRD and left offline copies for a later decision. Extends
[ADR 052](052-campaign-shell-on-device.md) and the [offline shell](../offline-shell.md).

## Context

The owner chose on 2026-12-24 (D1–D10, in `docs/evidence/RYT-268/design.md`) a cheat sheet for the DM that opens
from the header in one touch and works without connection on a device where it was opened before, also after a
reload.

The rules of a campaign come from its packs (ADR 051): they are read from the library and kept in memory. After a
reload without signal nothing of them is left, and no screen of the campaign runs either, only the app's frame with
the kept shell. With a session that has run out not even the campaign is known.

## Decision

1. **The sheet carries its own rules.** The short lines are a typed catalogue in the feature. The whole text of the 41
   entries they come from is a generated copy (`scripts/glossary/cheat-sheet.mjs`), in both languages, without the
   2014 rules. Tests compare every number and effect with the Glossary's entry, or with the page of the SRD where
   there is none.
2. **It is an exception, and a closed one.** Only the cheat sheet reads the copy. Everything else goes on as ADR 051
   says: without the library it offers a retry.
3. **The campaign's text wins when it is at hand.** A rule opened whole shows the pack's entry and the house rules once
   the glossary has them, and the copy until then. A line whose entry has a house rule says "de la casa". The short
   lines are the SRD's: they do not follow a pack that changes a rule.
4. **It lives in the app's frame**, above the routes, so it is there when no campaign screen is, and a connection that
   returns does not take away what is being read. The glossary of the campaign reaches it through a bridge.
5. **A mark says that it was opened here**: `rytta-cheat:<user id>` in localStorage, with the last leaf and whether it
   stays at the side. Nothing of a campaign. With the mark, the sheet's files are asked for when the page is idle, so
   every new build has them, and the button is also offered outside a campaign while there is no connection: on the
   campaigns page and over the sign-in page. Signing out removes it.
6. **Who has it** is one pure function (`domain/reach.ts`): the DM, never a Player, the Player view, a table screen or an
   administrator inside a campaign. Without signal the role is the one kept with the campaign's shell; when it is not
   known there is no button. It is presentation: what is private in the sheet is decided by the database.
7. **The page also hands its files to the worker that waits.** After a release the first visit is served by the former
   worker, whose cache is deleted with it. If the tabs were then closed, the next opening without signal had only the
   shell and the app did not start. Now the page tells the worker that waits what it loads, for as long as it is open.

## Alternatives rejected

- **More entries in the SRD pack.** Campaigns pin versions, so a DM would not get them until they update, and nothing
  of it would survive a reload without signal.
- **Keeping the campaign's packs on the device.** Private packs hold bought books, and the text of a campaign would
  stay on a shared tablet. It would also need its own rules to refresh and to forget.
- **The service worker caching the library's answers.** The worker stores no backend answer (RYT-128), and that is what
  makes it safe to reason about.
- **The sheet in the campaign's route layer, as the search.** It would not exist in any of the cases it is promised for.

## Consequences

- The copy weighs about 11 KB compressed for each language and is fetched only by who opens the sheet. The first load
  grows by about 3 KB.
- A rule corrected in the Library does not change the short line nor the copy: the fixture is corrected and the
  script run again, and both arrive with a release.
- After a release, a device needs one visit with connection before it can be used without it.
- Safari may delete a site's files after days without use when it is not installed; nothing here prevents it.
- With a session that has run out and no signal, the app waits up to eight seconds before the frame and the button
  appear. Trusting a stored session to shorten it is a security decision outside this ticket.
