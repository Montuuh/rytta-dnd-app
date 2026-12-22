# ADR 077: The page has its shape before the application runs

Date: 2026-12-22. Status: accepted for `RYT-262`. Extends the static start screen of `index.html`.

## Context

Every opening showed a compass on an empty page, then the header, then the page, and things moved at
each step (audit finding F-001). The owner chose on 2026-12-22 (B6, in
`docs/evidence/RYT-262/design.md`) that the page has its shape from the start and the compass stays
for the first visit on a device.

## Decision

1. **One pure function decides, `bootShape`:** the compass, the header alone, the campaign list or a
   campaign page. It reads the address, whether the application has opened here before and the names of
   the keys on the device, never their values.
2. **The build writes it into `index.html`.** The decision and the shapes come from the application's
   own sources (`src/shared/lib/boot-shape.ts`, `src/app/boot-frames.ts`), so the static page and the
   waiting page of React are the same markup and nothing moves when one takes over. The security policy
   goes on hashing the scripts of the built page.
3. **Nothing private is kept or drawn.** The device keeps one new key, `rytta-opened`, which holds "1"
   and stays after signing out, since it says nothing about anybody. The shapes name nobody and no
   campaign.
4. **Without a stored session there is no list.** A visitor who comes back signed out sees the header
   alone, never the shape of a campaign list.
5. **The table screens keep the compass**, since they have no header.

## Alternatives rejected

- **Keeping the last campaign's name and cover for the next opening.** It would be there for whoever
  opens the device next, also after signing out.
- **A skeleton for each page.** Many shapes to maintain by hand, and a wrong one moves more than a
  plain one.

## Consequences

- A stored session that has expired shows the shape of the list for a moment, then the sign-in page.
- `bootShape` is copied as text into the page: it may use nothing from outside its own body. A unit
  test runs the built script.
