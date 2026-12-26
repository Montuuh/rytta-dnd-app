# ADR 083: Materials of the interface

Date: 2026-12-25. Status: accepted for `RYT-270`, `RYT-271` and `RYT-272`. Amends
[ADR 034](034-one-scheme-per-theme.md) (what a theme is made of), [ADR 059](059-shadcn-kit-beside-mantine.md)
(Lucide as the only icon set) and [ADR 066](066-inter-self-hosted.md) (Georgia for headings). No database change.

## Context

The owner asked on 25 December 2026 to raise the art of the interface itself: buttons, icons, tables and grids.
Buttons, fields, chips, cards and the row in force were all the same rounded box with a border, and the accent
colour was at once the main action, the links, the icons, the prices and what is chosen, so it pointed at nothing.
Titles were in Georgia, which Android and Linux do not have. Corners had about 40 different values and letters about 60
sizes.

The owner chose one of three painted proposals (`docs/evidence/RYT-270/design.md`), and that the phone's bottom bar
stays as it was.

## Decision

1. **What is pressed has a body, where one writes is a hollow, what is read is a ruled page.** Metal is the main
   action, leather any other, wax what cannot be undone; a quiet action is a word over a fine line. Their values are
   tokens in `src/app/materials.css`.
2. **Every theme has its own materials**, made from its own colours by a function (`src/shared/theme/materials.ts`)
   that moves an edge until it reads at 3:1 on the page and its surfaces. Hearth and Parchment are written by hand,
   and a theme can change what the function gives: the rogue and the barbarian have red metal, so their wax is nearly
   black. A light theme keeps dark letters on brass (Parchment) or white ones on enamel (the rest). Tests measure ink
   and edges in the fourteen.
3. **The accent is not an ink.** Words, icons, prices and links are the text's colour. The theme's colour is in its
   metal and in `--mark`: where one is, what is chosen, whose turn it is.
4. **The looks reach the application through Mantine's theme**, not screen by screen: `buttonRole` gives each `Button`
   and `ActionIcon` one of the roles by its variant and colour, and `src/app/controls.css` draws them, the fields, the
   switches, one look for tabs and one for filters (`.key-strip`). Mantine's inline colours on buttons are taken away
   so that a stylesheet can reach them.
5. **Titles are in Literata**, already served for the book, by one token (`--font-title`). For titles its line box is
   declared as tall as its letters: by its own measures it is half as tall again, and a title that hides what overflows
   would lose the tail of a "g" (such a title also keeps a tenth of its size under it, for the engines that ignore
   those measures, as older Safari does). While it arrives, Georgia or Noto Serif stand for it with their width and lines
   adjusted to the same measures, so nothing moves. It is not preloaded, as Inter is not. The book and the summaries
   keep the face by its own measures (`--font-book`), and the papers shown to the table keep theirs.
6. **The things of the game are silhouettes from game-icons.net** (CC BY 3.0), one drawing for one concept in every
   screen, written as small modules by `scripts/glyphs`; their authors are credited in the application and in
   [glyph credits](../glyph-credits.md). The verbs of the interface (search, add, close) stay Lucide.
7. **Measures are few and checked**: three corners and a round one, three heights of shadow, one scale of letters.
   `scripts/check-style.mjs`, in `npm run check:fast`, refuses literals, literal colours (also by their names) and
   shadows, sizes of letters in shares of the window or of the text, corners in shares of their box, and the accent as
   an ink. It lets pass, on purpose, `50%` (a circle), and letters in `em` or `cqi`: a mark follows the size of the
   text it stands in, and an initial that of its disc. The papers shown to the table are the exception: they have
   their own ink in every theme.
8. **What a notice says by its colour is in the theme's inks**: `theme.ts` gives Mantine's red, yellow, blue and green
   the application's `--danger`, `--warn`, `--info` and `--success`.

## Alternatives rejected

- **The other two proposals** (an illuminated manuscript, a plain modern look): the owner's choice.
- **One metal for every theme**, brass: a class theme would have lost the colour that names it.
- **Overriding Mantine's palette** so that its own variants gave the looks: a body is a gradient, an edge, a lip and a
  shadow, and Mantine's variables hold flat colours.
- **Literata with its optical sizes**: finer large titles for twice the bytes (110 KB against 52 KB).
- **A linter for stylesheets**: a new dependency for four rules that take eighty lines.

## Consequences

- A button needs 3px of room under it for its lip.
- Literata is about a tenth wider than Georgia: a long title breaks its line a little sooner.
- The first visit downloads 52 KB more (Literata, Latin) and, where a title is in italics, another 54 KB.
- A new theme needs its colours only; what its materials look like must still be seen, and the tests must pass.
- Sizes of letters were rounded up to the scale, never down.
