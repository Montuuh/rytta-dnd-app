# Design system

A field journal and the things that lie beside it: brass, leather, wax and ruled pages, titles in
Literata and body text in Inter, both self-hosted ([ADR 066](decisions/066-inter-self-hosted.md),
[ADR 083](decisions/083-materials-of-the-interface.md)). Clear hierarchy suits dim tables and short
mobile visits.

## Materials (RYT-270, ADR 083)

**What is pressed has a body, where one writes is a hollow, what is read is a ruled page.** Where an
older passage of this document says otherwise, this section wins.

| Material | What it is for                                 | Tokens (`src/app/materials.css`)                                                                                                      |
| -------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Metal    | The main action, and the mark of where one is  | `--metal-body`, `--metal-ink`, `--metal-edge`, `--metal-lip`, `--metal-shadow`, `--metal-shadow-pressed`, `--metal-letter`            |
| Leather  | Every other action                             | `--leather-body`, `--leather-ink`, `--leather-edge`, `--leather-lip`, `--leather-shadow`, `--leather-shadow-pressed`, `--leather-cut` |
| Sunk     | A key or a toggle that stays down              | `--sunk-body`, `--sunk-ink`, `--sunk-shadow`                                                                                          |
| Wax      | What cannot be undone                          | `--wax-body`, `--wax-ink`, `--wax-edge`, `--wax-shadow`, `--wax-shadow-pressed`                                                       |
| Hollow   | Where one writes                               | `--hollow`, `--hollow-edge`, `--hollow-shadow`                                                                                        |
| Page     | What is read, one level only                   | `--page-body`, `--page-lift`, `--rule`, `--hairline`                                                                                  |
| Mark     | Where one is, what is chosen, whose turn it is | `--mark`, `--marker-shadow`, `--select-rail`, `--select-underline`, `--app-select-tint`                                               |

Each class theme has its own metal, leather, wax, hollow and page, made from its colours by
`src/shared/theme/materials.ts` (a druid's metal is moss enamel, a fighter's steel; the rogue's and the
barbarian's are red, so their wax is nearly black). A place that stays dark in every theme takes Hearth's
materials: add `.dark-ground` to it.

**The accent is not an ink.** Words, icons, titles, links and prices are `--app-text` or `--app-muted`;
lines are `--rule`, `--hairline` or `--quiet-line`; what is chosen is `--mark`. `--app-accent` lies under
the metal and nowhere else, except in the phone's bottom bar, which keeps its look.

### Buttons

A Mantine `Button` or `ActionIcon` takes one of four roles from its variant and colour (`buttonRole` in
`src/app/theme.ts`). Do not give a button a background, a border or a shadow of its own.

| Role          | Mantine                                | By hand              | Use                                                      |
| ------------- | -------------------------------------- | -------------------- | -------------------------------------------------------- |
| Metal         | `filled` (the default)                 | `btn-metal`          | The one main action of a screen or a dialog              |
| Leather       | `default`, `light`, `outline`          | `btn-leather`        | Every other action that needs a body                     |
| Quiet         | `subtle`, `transparent`                | `btn-quiet`          | A word over a fine line; in an `ActionIcon`, a bare mark |
| Wax, red word | `color="red"` with a body, or `subtle` | `btn-wax`, `btn-red` | What removes, deletes or cannot be undone                |

- A button or a link drawn by hand is `className="btn btn-leather"` (`btn` is its box, 44px).
- Pressed, it sinks 2px in `--press` (80ms); with reduced motion it only darkens. A toggle with
  `aria-pressed="true"` stays sunk, whatever its role.
- Disabled (`disabled`, `data-disabled` or `aria-disabled`) it has no body, only a dashed edge. Busy
  (`loading` or `aria-busy`) it keeps the body and shows the spinner in its own ink.
- Several actions in one plate with a cut: `Button.Group`, or `.btn-split` around buttons of one role.
- The lip under a button takes 3px: leave at least 4px of padding under a row of buttons inside anything
  that scrolls or hides what overflows, and 10px between two rows.

### Tabs, filters and views

- **Tabs** change the part of the page that is read: words over a rule with a piece of metal under the
  open one. Mantine `Tabs`; `.ink-segments` around links or buttons with `aria-current`; `.view-switch` on
  a `SegmentedControl`; the row of sections of a tablet.
- **Filters and ways of seeing** are a strip of keys with the one in force sunk. A Mantine
  `SegmentedControl` is one by itself. For your own row, `className="key-strip"` on the container and
  nothing on the keys, which can be buttons, links, `ActionIcon`s or `Chip`s:

  ```tsx
  <div className="key-strip" role="group" aria-label={t('inventory.filter')}>
    <UnstyledButton aria-pressed={on} onClick={choose}>
      <Icon size={18} aria-hidden="true" /> {label}
    </UnstyledButton>
  </div>
  ```

  The key in force is the one with `aria-pressed`, `aria-current`, `aria-selected` or `aria-checked` (or the
  checked `Chip`). What does not fit slides sideways and the last key is seen cut. `data-grow` shares the
  whole width among the keys.

- **Chips** in a row that wraps are keys one by one: choices of which several can be on.

### Fields and choices

Inputs, selects, text areas and searches are hollows; a field drawn by hand takes `.hollow`. A checkbox and
a radio are small hollows that fill with metal. A switch says its state by the place of its thumb and by a
ring (off) or a bar (on) in the room the thumb leaves, never by colour alone.

### Links

A link in a text is ink over a fine line: Mantine `Anchor`, or `.quiet-word` by hand.

### Measures

- Corners: `--r-1` 4px (a mark, a tag), `--r-2` 9px (a control), `--r-3` 14px (a page, a sheet),
  `--r-round`. A corner inside another follows it: `calc(var(--r-2) - 1px)`.
- Heights: `--lift-1` (rests on the page), `--lift-2` (floats: menus, notices), `--lift-3` (dialogs).
- Letters: the tokens of "Type scale" below. Titles take `--font-title`, long reading in
  Crónicas `--font-book`; figures that are data take `.tabular` (lining, one width).
- `npm run check:style` refuses literal corners, letter sizes and faces in every stylesheet, and literal
  colours, shadows and the accent wherever the new materials are in. A feature that still has its old
  colours is in the `pending` list of `scripts/check-style.mjs` and leaves it when it is converted. An
  exception carries its reason, on the declaration or on the line over it: `/* style-ok: reason */`.

## Shared pieces (RYT-270)

- **Health with numbers** is a `HealthTube`: dim when full, broken and hatched when critical, a striped second tone for
  temporary points. Without numbers it stays a band. Each feature passes its own band as `tone`.
- **Initiative** and other stamped numbers are a `PlateNumber`, of metal only for whoever acts.
- **Rarity** is a `RarityMark`: each rarity has its own outline, and its word where there is room.
- **Quantity** is a `QuantityTag`; one of something draws nothing.
- **Tables** are `table.ledger` in a `LedgerFrame`: figures at the right, a head that sorts, and on a phone the first
  column stays while the rest slides.
- **Lists** are `.rows`, hairlines and not a card for each row. What is read is one `.page-card`; a card inside another
  loses its body and becomes a ruled part.
- **Things** lie without frames (`ItemThing`, from inventory) on `.wood` or on a dark page, and are small prints on a
  light one, from 32px up. No parent of a `Thing` may isolate it (opacity, transform, z-index). Things that lie
  diagonally are masked along themselves: after adding paintings run `scripts/art-gen/lean.py`.

- **An item is read** through `ItemReadout`, or `ItemPlate` with other words: the painting on wood and the figures in
  `.fact-lines`. On wood use `LyingThing` inside `.lying`. A container with `container-type` needs a ground of its own, or
  the paintings melt into nothing.
- **A choice among a few** is a `.choice-key`, a leather key that stays sunk, without a seal: categories and rarities of
  an item, the groups of tiles in the bestiary (`TileGroup`). In sheets of a character it is `.pick-lines` (ruled
  lines with a ring) or `.pick-keys`.
- **The figures of a character**: armour and initiative are a `.figure-medal`; what is left of a resource is a
  `UseMeter`, never as bright as health.
- **The fight**: the actions on a combatant are one `.key-strip.combat-keys`, with the glyph of damage and healing in its
  colour. Whoever acts is lit with `--metal-2` and a rail of `--mark`; the tube of the defeated is grey.
- **Commerce**: a product is one ruled line with its painting, name, rarity and weight, price, what one owns and how many
  are left. Its key is leather; metal is for the cart and for buying. An order is a receipt whose foot is the gold. A
  trade lies on `.wood` and is closed with wax. The Treasury's sheets share `economy/ui/sheet.css`; the tone of a slip is
  in its torn edge and always comes with words.

## Appearance and language

Dark is the first-visit default, regardless of the OS preference. The warm hearth palette
uses background #140F0B, surface #1E1610, raised surface #2A1F16, warm cream text #F5EBD6,
secondary sand text #CBB699 and amber/orange accents #EDA145. Warm gold #F6C478 is the focus
indicator. The main action is brass with deep espresso letters.

Light mode uses warm parchment #F7EFE2, surface #FFFDF9, text #2A1C11, secondary text #664F3A
and a roasted chestnut accent (#6E3410); its main action is brass too. Focus uses #844112. Both palettes preserve the same hierarchy; the palette is a product choice verified
with contrast tests. The dark values are the default Hearth theme and the light values are
Parchment; every theme owns one scheme (RYT-069, ADR 034).

Semantic tokens live in src/app/tokens.css and feed Mantine variables. Avoid hardcoded
light backgrounds or white text on pale dark-mode accents. The header has no left sidebar.
Row 1 shows the logo, the RYTTA brand and the campaign name, plus the search and a unified Profile
menu (My campaigns, the open campaign's own group for its DM, Settings, Sign out and, last and apart,
leaving the campaign). The DM enters the Player
view from that group, from the search or from Active modules (RYT-262). Theme and language are changed
only in the Settings drawer (RYT-033, RYT-069, ADR 021, ADR 034). Tablets and laptops show reachable modules in a second row: one non-wrapping,
scrollable line. Phones (< 48em) use a fixed bottom bar with up to five destinations; when
there are more, the extras go in a `More` drawer. Planned modules are never navigation items.
They fold into the campaign home `Coming soon` accordion and the DM module switch list. One thin
sticky line under the header marks the Player preview and leads back. All controls have 44px targets. Preferences persist
locally and remain usable in memory if storage is blocked (ADR 015).

## Type scale and layout

Use the fluid tokens instead of literal sizes: `--fs-display` (HP), `--fs-h1..h3`,
`--fs-stat` (stat values), `--fs-body` (16px; never shrink body copy on phones),
`--fs-meta` (14px) and `--fs-tag` (12px minimum for badges and labels). Between them stand fixed
steps named by their size: `--fs-13`, `--fs-15`, `--fs-17`, `--fs-18`, `--fs-20`, `--fs-22`, `--fs-24`,
`--fs-28`, `--fs-32`, `--fs-40` and `--fs-48`. Badges are sentence case. Content width is `--content-max` (1280px); DM layouts use 1360px. Reuse
`RefreshControl` for refresh actions (icon button plus a relative timestamp, visible on tablets and laptops and announced on phones),
`PullToRefresh` as a touch-only addition, `useLongPress` for ×5 steppers, `Switch` for
visibility toggles, `Chip` for multi-select states, pips for spendable uses and `Tabs` for
panels that are shown one at a time.

Spanish is the first-visit language even on English browsers. English is selectable.
Use src/shared/i18n catalogs and typed keys for visible text, accessible names, loading,
empty/error states and route titles. Update the document language. Never machine-translate
user campaign content. Sample campaign copy is localized because it is application-owned.

Two kits, one owner per job ([ADR 059](decisions/059-shadcn-kit-beside-mantine.md)). Mantine
owns the shell, forms and inputs, modals, menus, tabs and notifications. The shadcn kit in
`src/shared/ui/kit` (added with `npx shadcn add <name>`, then edited as our own source) is for
widgets Mantine lacks: rich list rows (`Item`), designed empty states (`Empty`), content-shaped
skeletons, sheets that follow the finger, command lists and carousels. Never show two versions
of one control on a screen: buttons, switches, text inputs and modals are Mantine's. Kit
utilities carry the `tw:` prefix and read the same semantic tokens (`tw:bg-card` is
`--app-surface`); adjust every kit component to 44px targets and the gold focus ring before
use. Lucide supplies icons.

Tokens: src/app/tokens.css and materials.css. Controls: src/app/controls.css and theme.ts. Layout:
src/app/styles.css. Keep campaign art optional; the compass is decorative. Self-host future fonts and
document licenses.

## Empty pages and emblems (RYT-269)

A page with nothing in it yet is `EmptyPage` (`src/shared/ui/empty-page.tsx`), and nothing else: a
painting, what is missing as a heading ("Aún no hay…", "No … yet"), one sentence and the action, which
goes back to its usual place once there is something. In the dark themes the painting reaches the
page's edges (`--page-pad`) and the words rest on its foot, over a shade that hangs from them and holds
4.5:1 over pure white; in the light ones it is a framed print over the words, and with a phone lying
down a print beside them in every theme. The box is 3:2 on phones and 16:8 from 48em, at most half the
screen; it has its size before the picture and keeps it when the file is lost. A new painting gets its
own crop in `empty-page.css`: what a wide page keeps of its height, and how far the words may climb.
Empty parts inside a page (a shelf, a tray) stay a line of text.

A character without a portrait wears the emblem of their class filling the plate, or the adventurer.
At 52px and below it is drawn closer and lighter; under 36px the initial stays, and so it does on the
tokens of a fight. While it is not known whether there is a portrait or a pack picture nothing stands
in for it: plain ground, then the picture.

## Interaction

- Prioritize glanceable resources and the next useful action.
- Minimum 44px touch targets; essential information cannot depend on hover.
- Focus trapping, Escape and return focus for overlays; focus content on navigation.
- Preserve reduced motion, text zoom, landmarks and heading hierarchy.
- Show loading, empty, error, forbidden, stale and offline states where relevant.
- No fake mutations. Planned screens clearly say they are planned.
- WCAG AA contrast; never convey roles/status by color alone.

## Verification

Playwright covers an 820px tablet and a 390px touch phone profile; 1440px desktop runs the demo specs and the signed-in specs with wide-layout assertions.
Inspect captures and exercise keyboard, drawer/Escape, direct links, 150% text and reduced motion.
Axe supplements visual/touch review; mobile Chromium emulation does not verify iOS Safari.
Every interface change gets an independent UI review.

## DM tools and item lists (RYT-027)

The DM Command Center is a home board plus panels in three groups (At the table, Party, Settings).
Panels are links with a current-page mark, in a side navigation from 48em and in a sheet opened
from the panel name on phones, never tabs (ADR 056); counts are numerals in the row, and the home
keeps one filled action, the live encounter.
DM-only tools live in the DM Command Center panels (`?panel=` deep links), not in separate
navigation items. Item collections use dense 64px rows (rarity-tinted icon, name, one meta
line, icon actions) with an optional compact grid. Actions that fit stay as 44px icon buttons
with accessible names; on phones they fold into one ⋯ menu. Avoid stacks of plain text
buttons on cards. Campaign pages share one width for every role.

Amounts (RYT-104, ADR 043): every gp field is the inventory `GpInput`: two decimals, the
interface language's separator, the decimal keypad on phones, and half-typed decimals ("12,")
kept until they parse. Weights are `WeightFields`: one fieldset with two linked fields (the
reader's unit first, "=" between, 1 lb = 0.5 kg); editing either updates the other. Shop images
(RYT-107, ADR 044) are a header banner of fixed aspect, at most 260px or a third of the viewport tall, with the name on a fixed dark scrim and
cream ink in every theme, never a page background; the picture is its own button to the image
viewer.

## Settings and themes (RYT-033, RYT-069)

Settings is a right-hand drawer opened from the profile menu, the single home for language
and theme (RYT-069, ADR 034). It is a medium panel (`calc(min(100vw - 1.5rem, 30rem))`) over
the current screen; the route and title stay, Escape or the 44px close button closes it and
focus returns to the profile button. Old `#/settings` links open it over the home screen. The
drawer title is the h2; each preference is a section with an h3 and one line of help, then one
radio group: Language first, then Weight (kg or lb, RYT-104), then Theme. Radio cards are native radios kept in the
accessibility tree and painted as cards (`.choice-card`). They have a 1px border, a 2px `--mark`
border plus a check badge when selected (never color alone), a 3px `--app-focus` ring on
keyboard focus and at least 56px of height. Arrow keys move the selection, and Tab moves
between groups. Do not reintroduce quick toggles in the profile menu or elsewhere.

- Language: Español and English cards with a language-tagged label, side by side when a name
  fits whole and stacked on narrow phones or at enlarged text (names never break inside a word).
- Theme: one radio group of 14 swatch tiles split into a Dark and a Light subgroup
  (`role="group"`, an h4 with a moon or sun glyph and a one-line hint). There is no separate
  light/dark switch: each theme owns its scheme (ADR 034). Each tile is painted in its own
  theme's background, border and text, with a round seal in the theme's surface showing the
  class glyph in the accent and a secondary ring, and the name below; the tagline is the
  radio's screen-reader description. Tiles are at least 4.75rem wide: five a row in the drawer,
  four on phones, fewer at 150% text. The glyphs are Lucide icons: Compass, Music, HandHeart,
  Leaf, Swords, HandFist, ShieldHalf, BowArrow, VenetianMask, Flame, Feather, Axe, Eye and
  WandSparkles.

Dark themes: Hearth (default, campfire amber), Bard (velvet and rose), Cleric (radiant gold),
Druid (moss and bark), Fighter (tempered steel), Monk (saffron and jade), Paladin (gold and
silver), Ranger (forest and leather), Rogue (charcoal and crimson) and Sorcerer (dragonfire).
Light themes: Parchment (ink on paper), Barbarian (blood and embers), Warlock (eldritch violet)
and Wizard (arcane blue). Each class sits in the scheme where its color reads best (ADR 034).

How it works:

- Source of truth: `src/shared/theme/class-themes.ts`. Each theme has a `scheme`, a Mantine
  10-shade palette (lightest first) tuned for that scheme and one token set covering `--app-bg`,
  `--app-surface`, `--app-raised`, `--app-hover`, `--app-border`, `--app-hero`, `--app-text`,
  `--app-muted`, `--app-accent`, `--app-accent-secondary`, `--app-focus` and `--app-on-accent`.
  Dark themes also override Mantine's `dark-4..8` slots.
- `--app-accent` is always the Mantine filled shade: `palette[3]` in dark themes and
  `palette[8]` in light themes. It is the colour the theme's metal is made from.
- The materials come from the same tokens through `src/shared/theme/materials.ts`; what a theme's
  colours do not give is written there by hand (`drawn`), Hearth and Parchment whole.
- `src/app/class-themes.css` is generated. Do not edit it by hand. After changing the
  source, run `UPDATE_THEME_CSS=1 npx vitest run tests/unit/class-themes.test.ts`. Hearth and
  Parchment stay in `src/app/tokens.css` and `materials.css`, and the tests keep them equal.
- Applied as `html[data-rytta-theme]` together with `data-mantine-color-scheme`, which always
  follows the theme. The `index.html` bootstrap sets both before the first paint, the theme
  store sets both on change and `MantineProvider` gets `forceColorScheme`. One effect in
  `providers.tsx` keeps `<meta name="theme-color">` equal to the theme background. The theme
  persists in `localStorage['rytta-theme']`. Invalid values fall back to `default`; a legacy
  `rytta-color-scheme` of `light` with the default theme becomes Parchment. Blocked storage
  keeps the choice in memory.
- Contrast is enforced in `tests/unit/class-themes.test.ts` for each theme in its own scheme.
  Text, muted, accent and secondary accent need 4.5:1 on bg, surface, raised and hero.
  On-accent needs 4.5:1 on the accent and on the filled hover shade, and Mantine's light and
  outline variants need 4.5:1. `tests/unit/materials.test.ts` asks 4.5:1 of ink on every stop of metal,
  leather, wax and a sunk key, and 3:1 of the edges of metal, leather and hollow, of `--mark` and of
  `--quiet-line` on bg, surface and raised. The focus ring needs 3:1 on every surface. A new theme must
  pass this test, and axe on Settings, before it ships.
- Never hardcode a theme color in components. Use the tokens. Resource and status colors
  (gold, water, rations, danger, success, rarity) keep their meaning across themes.

## Primary action and selection (RYT-151)

Metal marks one action per screen: the one the DM uses at the table. Item
storeroom (RYT-206): New item, split from a chevron that lists the other ways to create (blank,
from an existing item, describe with AI, import); Distribute loot sits beside it in leather, and
`···` keeps Import items and Manage catalogue. Members: Invite
player. Party level: Raise to level N (Set level N under "Another level" is leather). Content:
Review changes, only while a pack version waits. Dice, Modules and Audit have none. Shops: Add item (New shop in leather). Combat: the fight-flow button (Start, Next turn);
adding party members or creatures is leather. Bestiary: Add to encounter in the
stat block (New creature in the `···` menu). Dialogs and drawers are their own screen with their own fill.

Selection is never the metal of an action. The chosen row of a list or a card takes `--app-select-tint`
with a 3px rail of `--mark` at its side (`--select-rail`) or under it (`--select-underline`), and its words
stay ink; tabs and strips of keys have their own marks (Materials, above). `.tabular` is for figures.

An icon-only control that gives, shows to the group, cancels or deletes carries a visible verb
(Add, Remove) or sits in a named ⋯ menu; the cross only closes. Hit points, gold and initiative
use tabular figures with their unit (PG/HP, po/gp, a visible or visually hidden "Initiative").

## Page heads, phone overlays and destructive actions (RYT-035)

Every page starts with `PageHead`: the h1, one short lede, primary actions and the
`RefreshControl` on one band (ADR 023). On phones the refresh button sits beside the h1 and its
relative timestamp is announced through `aria-describedby` instead of a separate visible row;
pages whose frame already names them (the DM Command Center panels) hide the lede and the
repeated panel title on phones. Inside a
campaign the phone header drops the RYTTA wordmark for the campaign name, which wraps to at most
three lines before it is cut (RYT-257), and bottom-bar labels stay on one line. Keep ledes to one line on laptops. Overlays that mount on
open use `usePhone`/`useWide` so phones never paint the desktop variant first. Destructive and
dismissive actions (remove, reject, decline, leave) use `color="red"`: a red word with `subtle`, wax
with any other variant. Visibility toggles are labelled switches. Read-only
exhaustion is a dot meter; the DM gets six 44px numbered pips on one row.

## Glossary (RYT-008)

The glossary reads like a field dictionary: serif headwords and rules text, a quiet sans UI.

- The page opens on its categories (RYT-257): one row each with its count and three examples, a link,
  so Back works. The tab strip appears inside a category, never on that first page. The licence is one
  44px line at the foot that unfolds the attribution in place.
- Search is the page's lead element: one large serif field (press `/`), Enter opens the best
  match, ArrowDown/ArrowUp move through the results, Escape clears or returns to search. The
  field owns its value and mirrors it to the URL (`?q=`) after a short pause. Categories are underlined `Tabs`
  with counts. Results are ranked; without a query the index is alphabetical with a thumb index
  (44px letter targets, one Tab stop with arrow keys) and sticky letter rules. No card grids or pills.
- From 62em the index and the reader sit side by side; below, the reader is its own route with
  a back link. Entries show category glyph, headword, the other language's name as a gloss,
  a stat-block "At a glance" list (Lucide icons, ruled like a monster stat block), the rules
  text, house rules in a gold callout, the 2014 rule in an Accordion and the SRD page.
- Inline terms anywhere: dotted accent underline, no background, 44px hit area via a
  pseudo-element. They open the reference sheet (bottom sheet on phones that hugs its content
  up to 86dvh, side sheet from 48em, z-index above other drawers). The headword is the dialog
  title and takes focus on every move through nested terms. Never wrap a term inside another
  control.
- Homebrew uses a side drawer form (full-height sheet on phones) with a sticky footer: delete icon
  at the left, Cancel and Save changes at the right. Entry actions are 44px icon buttons (pencil,
  red trash, each with a tooltip and a named accessible label) on the kind line of a homebrew
  entry and on the title row of a house rule inside an SRD entry; from phones (< 48em) they fold
  into one ⋯ menu. An SRD entry offers a single "Add a house rule" icon. The reference sheet
  shows edit and delete for homebrew definitions; the editor and the delete modal open above the
  sheet (z-index 410), Escape closes only the topmost, and focus returns to the control that
  opened them. Delete asks in a modal titled with the entry name, Cancel holds the initial focus
  and the wax confirm names the action. A stale revision shows a recoverable conflict
  alert (load the current version or save yours over it). Saving moves focus to the saved
  headword instead of showing a toast (top-right toasts would cover entry actions).

## Campaign search (RYT-257, ADR 074)

The search reads as a page of the field journal: what each thing is stands in the margin, in italics,
and the thing itself on the page. Mantine owns the `Drawer`, the field and the buttons; the kit supplies
`Skeleton`. The option rows are hand-built, since neither kit has a listbox whose first option is an
answer.

- **Trigger**: a magnifier in the header, 44px, with its word where there is room.
- **Surface**: on phones a sheet with the field beside the keyboard, whose height does not change while
  typing; from 48em a 440px panel at the right, where the reference sheet also stands. A light veil
  keeps the turn in sight.
- **Keyboard**: focus stays in the field (combobox and listbox) while the arrows move. Enter takes the
  first result of typed words and does nothing on an empty field. The cross clears the words first and
  closes when there are none. Closing returns focus to the control that opened it.
- **Best match**: readable where it stands. A spell answers with its dice, saving throw and reach, not
  with how it looks; a condition with what it does. It keeps the room of its text from the start.
- **Groups**: three rows by kind in a fixed order, then "Ver los N" in place. What arrives late goes
  below what is on screen.
- **Marks** ("Oculto para los jugadores", "Terminada", "Cerrada", "En el archivo") are words, never
  colour alone. Rows carry an icon, not a painted thumbnail.
- **Notes** (what is still loading, what failed with Retry, no connection) sit below every row.

## Combat tokens and health bands (RYT-043)

Combatants stand on tokens, the bases of tabletop miniatures (ADR 027). The shape carries the side:
round party, rounded-square ally, hexagonal enemy, crenellated keep for the lair; the rim uses the
side's status colour (`--info`, `--success`, `--danger`, muted). Rows carry no extra side glyph: the
skull is reserved for defeated and dead. The image (portrait or bestiary image) is cropped to the
shape; without one, a monogram of up to two initials in the heading face (a castle glyph for the
lair) sits on a radial wash of the rim colour and is decorative. In order rows AC closes the name
line and moves under the name when it needs the room; the hit point value and the band phrase never
break inside, so the full-width bar keeps its length on phones. The acting token's rim becomes `--app-accent` with a
soft glow; defeated tokens use a grey rim and a colourless image; tokens hidden from Players have a
broken rim (DM only). Sizes come from `--token-size` set by the context: 44px in the console order
(36px on phones),
60px in the table order (44px on phones), 56–104px for "Now" in the table banner, 36px in the turn
bar (hidden below 30em) and recap rows, 64px in the bestiary and 72px in the DM detail (a creature
with art opens on its plate instead, below).

Health without exact numbers is a band, never a bar: a 26px seal (36px in the table, 32px on
phones) with one glyph per band (heart, heart minus, droplets, cracked heart, heart off, skull, eye
off) and the band's name in `--app-text`. The seal ring and glyph take the band tone; near death is
the only filled seal. "Not shared" stays quiet (meta size, muted, small seal) because it marks
missing information. Exact hit points keep the proportional bar, numbers and band word.

The bestiary token is its own image picker: a visually hidden file input labelled "Add an image of
…" / "Change the image of …", the token as its label, a camera seal on the rim and the focus ring
around the token. Progress and success are announced; failures appear under the card.

## Bestiary and storeroom at the table (RYT-181, ADR 058)

This section takes precedence over older passages below where they differ (rows with a CR chip
and a star, removable filter chips, the stat block led by its plate, the storeroom row menu).

Both screens open on the search with Filters and one `···` menu beside it (New creature and
Creature packs; New item and Manage catalogue). Search ranks names that start with the query, then
names where a word starts with it, then the rest; Enter opens the first. Active filters are one
muted line with a text button to clear them; a filter is removed one by one in the Filters sheet.
Rows are one button with one tab stop and no badge: a creature row is about 57px (32px token, name,
"type · AC · HP", "CR n" as text; a small bookmark after the name marks a favourite; RYT-227: its
origin, "SRD", the pack in a few words or the campaign's own, in accent text, as on the cards), an item row
about 64px (icon, name, "category · rarity · weight", price as text). Rare actions live inside the
open creature or item.

Stat block (RYT-226, the table book; RYT-227, the plate): a creature with a picture leads with it
across the head, shown whole on a blurred copy of itself (at most 22rem tall; pressing it opens the
picture's window), then the name, kind, the origin in full and the CR under it, and armor class,
hit points, initiative and speed as four tiles (two by two on phones) with the book's extra text
small under each number. Without a picture: an 84px portrait beside the name (image editing is also
in `···`), the meta line with the CR ("CR 3 estimated" and one line
saying for which level, when the book gives none), a parts index of text links (44px rows) that
brings each heading to the top and focuses it, then armor class, hit points, initiative and speed,
then actions, bonus actions, reactions, traits and legendary actions, then Abilities (scores, saves,
details). Once the strip has scrolled away a condensed head (name, AC, HP, initiative; a visual copy
hidden from assistive technology) stays under the pane's bar or at the top of the sheet, wrapping
to two lines with large text. The source stays at the foot: SRD 5.2.1 with its page and
attribution, or the pack's title with its page, the pack alone when it stores none. Its bar is one row: the main action and `···`.
RYT-227: from the cards and the list alike it opens in one window centred over them (full screen
on phones). Its head steps to the creature before or after in the list as filtered and sorted
(arrows with their names and "3 of 330", the left and right keys, a sideways swipe on touch; no
wrap at the ends; names hide when the head is narrow); each step starts at the top, replaces the
history entry and is announced, and the list behind marks the creature. Escape, the close button
and Back close it onto the row or card of the creature that was open. With an
encounter in progress, or the one opened last in the session, the bar is a count stepper and "Add
to {encounter}"; a ruled status line above the bar says what was added, with Undo and a link to
the encounter. The dialog stays for another encounter, a new one or other options, under `···`.

Storeroom (RYT-206): the whole panel width; one toolbar (search, list/table/cards toggle, Sort,
Filters | Distribute loot, New item, `···`) that takes two rows below a 1120px panel (below a
700px panel Sort shows its glyph and New item its short label) and on phones keeps Distribute loot docked above the bottom
bar; category tabs with counts; Filters holds rarity, price and templates; Sort is not a filter.
The proposals row shows only while one waits and opens the proposal itself when it is the only
one. An item opens in a pane beside the items from an 832px panel (↑/↓ move it, Escape closes
it), otherwise in a side or bottom sheet: a large picture, both names, the properties, weight and
price, then Give (filled), Edit and `···`. The item form is a wide window with the live card
beside it (one row above the steps on phones and narrow windows), in three steps: names and
descriptions in both languages with the picture, type and rules, value and delivery; a new
storeroom item first chooses how to start. Giving is quantity, the characters as a radio list and "Give to
{character}"; the result is a status line on the list. Loot is one line per item (recipients as
toggles in ink and underline, an All toggle, quantity per recipient), a searchable alphabetical
picker, a summary per character and one pinned "Deliver n items" action that says why when it
cannot act. A proposal offers "Accept and give to {character}" when its draft is valid, "Review
first" and Reject. Status lines keep their region mounted and use the rail line; a quick creature
or a new item with typed content asks before it is discarded.

## Importer (RYT-191, ADR 062)

- One sheet (`ContentSheet`, tall) opened from the bestiary menu, the glossary head and the
  storeroom menu of a campaign whose DM has the importer. The Library import dialog offers the same
  runner as its second mode.
- Composer: one textarea for text or a link, then "Foto" and "PDF" as default buttons (an
  attachment replaces the box with a chip and a 44px remove button), then one full-width "Leer"
  and the quiet spend line.
- While reading, the status line and "Detener" stay pinned above the cards; cards arrive one by
  one (a short fade, none under reduced motion) and a skeleton holds the next place.
- Each proposal is a slip with a 1px border in its destination's colour (bestiary red, glossary
  accent, storeroom blue) and a real preview: mini stat block, glossary card or item row. The whole
  head (tick, name and destination) is the tick's target; "Editar" changes the name and the
  summary or description and ends with "Listo". A refused card says why in one plain line.
- "Importar otra cosa" and the one primary "Añadir N" sit in the sheet's pinned footer; the primary
  is hidden when nothing can be ticked. A failed save stays ticked so "Añadir" retries it.
- Closing over proposals not yet added, or during a read, asks in the footer first ("Seguir
  revisando" / "Descartar"); closing ends the read like "Detener".

## Forge and Oracle (RYT-192 to RYT-195, ADR 062)

- "Describir" is one more way to create, never a separate menu: the fifth start of "Nueva
  criatura", and a section above the form of a new glossary entry or a new item. It holds a
  description, the kind's two or three fields (CR and role, level and school, rarity) prefilled from
  the party, one primary "Crear borrador" and the quiet spend line.
- While it works, one status line names the step ("Buscando en el bestiario") beside "Detener".
  The draft then reads as what it will become (the full stat block, a glossary card, an item) and
  takes focus; a creature shows Rytta's computed CR under it, on a gold-tinted box when it still
  misses the request. Below: "Cambiar" (one line and "Aplicar cambio"), then "Otra versión" and the
  primary "Abrir en el editor", which fills the place's own editor; nothing saves until the DM does.
- "Proponer" (encounter, shop stock, loot, quest hook, NPC) is a light button inside the form that
  uses it. It opens a short description and lists the proposals as bordered rows: a title, the line
  the place computes (XP and difficulty, item names) and "Usar".
- The Oracle is a tall sheet opened from "Preguntar" in the glossary head, from a glossary search
  without results and from "Preguntar sobre mi personaje" on one's own sheet. Answers read as notes:
  the question in the display face, a short answer, the cited entries as links to the glossary
  page, and the DM-decides line. The question box, "Preguntar" and the approximate questions left
  sit in the pinned footer; the first opening shows the provider notice there instead.
- "Aventuras con IA" sits above the campaign's content in the DM Center: "Nueva aventura" (premise,
  sessions), then the list of jobs with their state and cost and "Revisar" for ready ones. The
  review is a sheet of sessions whose pieces are checkboxes, with one "Añadir N".

## Bestiary (ADR 028)

The bestiary is a DM Command Center panel (`?panel=bestiary`, `&creature=` deep link), never a
navigation item. It reads like a field guide: a large search first (both languages, accents ignored,
Enter opens the best match, ArrowDown enters the list, `/` focuses it from anywhere on the panel)
with the Filters button beside it (active count; popover from 48em, bottom drawer on phones: CR
range slider, type and size chips, sort), then a source segmented control (all, SRD, campaign,
favourites) and the live count on one row. Active filters and a CR sort show below as removable
44px chips that name what they remove ("Remove the Dragon filter"); removing one keeps focus on the
next chip or returns it to Filters (RYT-050). Without a query the list reads like an index: serif
letter rules by name or CR rules when sorted by challenge, each with its size (sticky inside the
laptop list); a query keeps the ranked order without rules. Rows are 60px buttons with a hexagonal
token (campaign creatures keep their side's shape and image), the name, the other language's name on
its own italic line, one meta line (type · size · AC · HP) and a fixed CR chip on the row's edge;
only campaign creatures carry a source badge. The star is a separate 44px toggle. Arrow keys, Home
and End move through rows across groups.

From 62em the stat block sits beside the sticky list, its action bar pinned to the top of the
viewport while the block scrolls; below it opens in a full-screen bottom sheet
titled "Bestiary" with a sticky action bar (add to an encounter first). The stat block is ruled like a
printed one: core numbers between accent rules, six ability tiles (score, modifier, save; the full
reading is visually hidden text), detail lines, section headings in the accent and italic entry names;
rules terms and spells link to the glossary. SRD blocks show their page and licence; the panel ends
with the official SRD 5.2.1 statement and Rytta's adaptations.

Dialogs that open from the sheet stack above it (z-index 400; their menus 410–420). The editor is a
full-screen modal on phones and a wide one from 62em with the live preview beside the form (a
segmented switch below), accordion sections, entries with 44px move and remove buttons and a sticky
footer with the balance hint ("numbers like CR x–y") and Save.

Bestiary instruments (RYT-051, ADR 029) replace generic pills, segmented controls and selects:
painted tile groups over native radios or checkboxes (accent border, inset ring and a check seal),
type tiles with a glyph per creature type, a size scale of miniature bases drawn to scale, a side
toggle that shows the token shape, number dials (serif value between 44px steppers; hold for ±5), a
CR spin button with a ladder and XP/PB, choice cards for hit points and sort, CR bands under the
Filters slider, a token stack for the count and a seal for saving throw proficiency. Favourites are
a bookmark ribbon. Selects stay only for long textual lists (SRD creature, trait library, usage).

Critique pass (RYT-052): on phones and tablets the search row sticks to the top of the panel while
the list scrolls, and the filters sheet keeps Clear and "Show N creatures" in a sticky footer. List
tokens without an image show the creature type's glyph instead of initials. Add to an encounter asks
for the encounter, the count and hit points; side, table name, hidden and shared initiative fold under
"Table options" with a one-line summary. The submit names the target ("Add 3 to Crypt") and the
success state shows the tokens, the hit point mode and visibility. Customise is the one way to copy an
SRD creature (its editor title says what it is based on); Duplicate stays for campaign creatures.
Notices avoid gendered participles ("Saved to the bestiary: X."). Delete says it cannot be undone. Console trackers are 44px: a recharge toggle with a
battery glyph and its state in words, and daily uses as numbered round pips (crossed when spent).

Creature art (RYT-053, RYT-088, ADR 030): every SRD creature shows its painted art in its list
token, and the stat block leads with it as a plate: the print on the raised mat (12px, inset hairline)
held by four 16px accent photo corners, full width above the name on phones (at most 416px or 44svh).
From a 31rem pane (RYT-091) the plate sits beside the name and the core numbers (hit points on their
own row) and the rest of the stat block runs underneath at full width; from 44rem it leads a stat
column with the core numbers and the abilities beside the reading, which stays in view in sheets
when it fits between the header and the action bar (on short sheets the abilities lead the reading
and the plate shrinks). In dark themes list
thumbnails and prints are toned down slightly. The print is a button that opens the viewer; a 44px
round pencil in the mat's corner changes the image, or opens a short menu (change, then restore the
original art for an SRD creature with the DM's image, or remove the image of a campaign creature,
which asks first). Without any image the token beside the name stays the file picker with the filled
accent seal. Saving, saved and removed notices show in words under the plate or token. The DM's
combat detail opens on a 112px portrait (88px on phones; dimmed when defeated, dashed when hidden)
that opens the viewer. Creature art opens in the shared image viewer (below) with a museum label as
its caption: italic terms for author, licence and source in 44px rows, underlined links with an
external-link glyph and "opens in a new tab" for screen readers, and the adaptation note. The DM's
own image says it is the campaign's; when it cannot load, the viewer shows the bundled art with its
credit, as the token does. The plate's print develops from sepia in 220ms unless motion is reduced.
No licence badges or art pills.

Creature and combat pictures open a window over the dimmed page (RYT-226, `ArtViewer`), full screen
on phones: the picture as large as it fits, the name and what the creature is in the title, the
credit in one line (author and licence) with a Details disclosure for the museum label above, then
the actions on its last row, which stays reachable when details make the window scroll: Change
image, the removal or restoring of the DM's own image, and Full screen, which opens the shared image
viewer below. Escape closes the image viewer alone, then the window; ×, a tap outside and Back close
it too, and focus returns to the picture that opened it (after a change made from the window, to
the portrait).

## Image viewer (RYT-098)

Every real picture (character portraits and item pictures directly; creature art and combat
portraits through their window's Full screen) opens the same full-screen viewer, `ImageViewer` in
`src/shared/ui`: a dark curtain that looks the same in every
theme (its colours are custom properties in `image-viewer.css`; the app and Mantine tokens are
redeclared inside it with the Hearth values), the whole picture centred with `object-fit: contain` and
never cropped, a bar with the name in the heading face, a 44px zoom toggle (`aria-pressed`) and a 44px
close button, an optional caption under the picture (a creature's credit) and optional actions at
the foot (Change portrait and Remove portrait with an inline question, Change image). A double tap or
double click zooms 2× where it lands and back; while zoomed a drag pans; two fingers pinch between 1×
and 4×. The zoom resets when it closes and has no animation with reduced motion. It shows a loader
while a signed address arrives and one sentence when the picture is missing or broken. Escape closes
only the topmost viewer, also over a drawer or sheet, and focus returns to the picture that opened it.

The picture is its own button (at least 44px, `aria-haspopup="dialog"`, "View the portrait of …" or
"View the image of …"), never nested in another control. Where a picture sat inside a row or card
that acts (bestiary rows, shop listings, the DM's stock rows) it moves beside that button, which keeps
its action; without a picture the glyph stays inside. Thumbnails under 44px inside a dense control
(satchel tiles and rows, paper doll sockets, initiative rows, the turn bar, roster chips, rest
accordion rows) stay as they are: the drawer or detail they open has the viewable picture. Monograms
and icon fallbacks are never buttons. The tabletop board does not use it.

## Encounter builder (RYT-054, ADR 031)

A draft (and an encounter collecting initiative) shows a difficulty card under the flow strip of the
DM console, labelled "Encounter difficulty" for screen readers. It reads like an instrument, not a
slider or a progress bar with chips: a 44px seal with the band's glyph (scale: no enemies, feather:
Low, swords: Moderate, flame: High, skull: over High, the only filled seal) beside the band as an h2
in the heading face, then one reading line in tabular numbers ("1100 de 1500 PX; quedan 400"; Spanish groups thousands from five digits).
Numbers use the interface language, and a no-break space keeps each number with its unit.

The gauge is a ruled track on a fixed scale (a quarter past the party's High budget): three notches
for the Low, Moderate and High budgets, each band's word in italics in the middle of its own stretch
(Low and High below, Moderate above, so they never collide) with "up to N" under it from 30em, the
spent XP as the fill and a 3px pointer with a caret (moved by transform), and the stretch beyond High
hatched in `--danger`. A fight beyond the scale pins the pointer at the end with a chevron.

Below sit the party it is measured against, the one action "Suggest creatures" (light variant; full
width on phones, under the reading where the thumb is; beside the reading from 48em; replaced by a
quiet line once the High budget is spent), SRD notes as margin notes (italic heading face, a pen
glyph in the secondary accent and a hairline above; never alert boxes or a thick side rule; a note
also names characters without a sheet) and a quiet 44px disclosure for the party and creature
ledgers (hairline-ruled rows, tabular XP, not-counted rows in italics with the reason in words) and
the SRD source line. "Ask for initiative" stays the console's primary action. One polite live region
announces changes from anywhere, never the first reading; the add notice is plain text and leaves
with the next change of the draft.

The suggestion dialog (full screen on phones) keeps its choices between openings. Difficulty uses
bestiary tiles that show the XP left ("Already reached" and disabled otherwise): three columns from
48em, one row each on phones and with large text. Kinds are choice tiles with a glyph, title and help
(two columns on phones with the help visually hidden); "A leader and its band" is always one leader
with two or more lesser creatures of its type. The creature type is a select with type glyphs and a
real "Any type" option; until the DM picks one it follows the most common enemy type in the draft.
"Other ideas" sits beside the Ideas heading, announces how many new ideas came and stays
`aria-disabled` once there are none. Idea cards show overlapping hexagon tokens, the composition as
the heading, one line per creature with its type glyph, CR and XP, the total and the resulting band,
and one "Add" button whose accessible name carries the composition and the encounter. Buttons stay
focusable while saving (`aria-disabled`), so a failure keeps focus where it was. The dialog unmounts
on close and returns focus to "Suggest creatures"; a successful add closes it and shows the notice.

## Tabletop (RYT-055–063, ADR 032)

The map is the hero; the chrome around it stays quiet. The DM's tabletop (library and editor) is the one
section whose main area spans the window from 48em, with a small fluid gutter; the header and navigation
keep the shell's measure, and the dock grows a little on wide screens (RYT-063). On the DM board each
room carries a key: a small parchment plate with a sepia serif numeral above the fog, in the first
corner of the room (top-left first, then the centre) that holds no note, event or token, so it never covers
what the DM placed. Generated passages are reveal areas
numbered apart (P1, P2…); their dashed, italic keys appear only while the DM uses Fog or has a door or an
event selected, and the reveal list groups rooms and passages. Props on painted maps are painted
sprites (a centred contact shadow, a warm halo for lights); on ink maps and parchment grids they stay
line drawings, so each map keeps one visual language (RYT-064). Painted props with a picture made for
them (RYT-066, [generated sprite art](sprite-art.md)) use it: seen from above, lit from overhead, at their
real share of their squares, mirrored or turned a quarter by item so repeats differ, and shown together
once decoded; the others keep the drawn sprite until their pictures exist, and a picture that fails to
load falls back to it. The look travels with the table projection
(never the recipe), so the table and phones match the DM. On uploaded maps the picture already draws its
doors: Rytta shows the DM dashed handles only and the table nothing extra. The Universal VTT preview tints
each fog area with its number (sized to the picture), draws the file's doors and says what is not imported
(RYT-065). The DM editor has a compact head (back, the scene
name in the serif, the "On the table" seal or the one primary action "Put on the table", "Move the table
here" and "Open the table screen"), then the option strip, the board and the dock. The tool kit is one
radio group of square keys (glyph, word and the key letter engraved in a corner): a left rail from 62em,
one row of nine keys under the board on portrait tablets, and a bottom tray of five keys plus "More" on
phones. Arrows, Home and End move the choice; the letters V, M, A, F, D, N, E, P and X work while focus is
in the editor, outside text fields (entering the editor focuses its title). The option strip shows only the
active tool's instruments (painted tiles, number dials, switches, the measuring readout with feet as a large
serif figure); on phones it is one scrolling row so the board keeps its height.

Panels (Tokens, Props, Story, Audio, Scene) open from disclosure keys (`aria-expanded`): beside the board
from 75em, as a sheet floating over the board from 62em, below the board on portrait tablets, and as a
bottom drawer at 75dvh on phones. The selection opens the
inspector in the same place; door toggles never open the phone sheet. The board is one Tab stop with a
square cursor: arrows move it (Shift: five squares) and announce what is there, Enter does what a tap does
with the current tool, and with Select it opens the item's inspector and moves focus to its heading
(Escape returns to the board). Delete removes and H hides what is under the cursor, or the selection; Undo
follows a removal. Items are named buttons but not Tab stops. Tokens and props also move by drag (snapped)
or by "Move to a square", which waits for a tap or the cursor; areas turn with two 15° keys. Two fingers pan
and zoom in every tool; one finger acts with the tool; the zoom keys sit outside the board element.

The table frame (RYT-075) is the TV's calibrated size, drawn on the DM board as a dashed amber
rectangle. Its tab moves it: drag the tab, or tap it and then a square (Escape cancels). The tab is
grip dots and "Table · cols × rows", at least 40 px tall at any zoom, outside the frame. While the frame
moves, what the table will not show is dimmed. It snaps to whole squares inside the map. It is
prepared before the scene goes on the table, and once there it moves the table screen. "Move the table
here" centres it on the board cursor, and a frame as large as the map is only a label. Deleting a scene
(RYT-076) sits in the plate's menu after a divider and always confirms in a dialog that names the scene
and what goes with it.

Placing a prop (RYT-077) shows the chosen prop at 62 % on a dashed footprint, under the pointer or the
cursor, or under the finger and placed on release. The preview is the exact picture and turn that will
be placed. The option strip, never an overlay on the board, holds the prop's name, its turn (two
quarter-turn keys, R and Shift+R), "Another version", "Change prop" and "Done".

Board art: ink-on-parchment and painted map looks, original line-art props
(2.5px outlines at 64px per square), tokens in the combat token shapes with a name plate and a breathing
amber double ring for the active turn (static with reduced motion), translucent fog for the DM and opaque
fog with paper fibre and feathered edges on the table and phones, an amber measuring tape over a dark halo
with a diamond per counted square, and areas filled at 28 % in their damage colour with corner ticks on
caught squares and the shape and damage named in words. The table screen has no chrome: the map at the
calibrated scale, a small status corner (scene, connection in words, ruler, mute and Leave), a turn
plate while a fight is live (below), a start overlay for the one tap browsers need, and story cards on a
parchment plate set large.

## Level up (RYT-130)

The DM sets the party level in the DM Command Center (Party level panel, RYT-180, ADR 057): the
level as a display numeral with how many characters are below it, a filled action for the next
level, and "Another level" with the 44px −/value/+ stepper (it starts at the highest finished
sheet), Set level N and Clear. A change saves at once: no sheet changes until its Player confirms,
so instead of a confirmation the panel keeps a status line with Undo until the DM leaves or
changes the level again. Each request carries one id, so the retry after a failure never applies
twice. A ruled list names the characters with their level, those below first.

A Player below the party level sees one prompt on the sheet with a single action. It opens the
guided level-up: a full-screen sheet on phones and a modal from 48em, owned by the overlay wrappers
(Back and Escape close it, focus returns to the prompt or the sheet name). Four steps with a
segmented progress bar and a sticky footer: hit points (hit-die average plus Constitution, or a
typed roll within the die, with the new maximum), what the level grants (class features by name with
glossary links, resources, proficiency bonus, spell slots), the required choices (subclass,
ability increase or feat, new spells; status in words and an icon, never colour alone) and a
review. The confirm stays unavailable while a choice is missing and writes everything in one
transactional call; a failure leaves the character unchanged and the same button retries the same
request. After the write the sheet shows what changed. The manual level field of a finished sheet
is replaced by the locked value and a pointer for Players; the DM keeps the stepper.

## The table screen for combat (RYT-131, ADR 046)

One chrome-less screen at `#/campaign/:id/tabletop-table`, read-only, for every member of the campaign.
It reads the table projection only, so hidden creatures, real names behind an alias and DM fields are
never in the page, whoever opens it. The way in is a "Table screen" link: in the header of the fight's
table view for Players (same tab; focus returns to the link on the way back) and in the bar above both
views for the DM (a new tab, so a stray key on a shared display never reaches the DM's interface).
Escape or the "Leave the table screen" key in the status bar (44px, always visible) goes back to where
it was opened; a screen opened on its own closes its tab, or goes to the campaign where the browser
refuses. Leaving ends full screen. Escape first closes the ruler or the browser's full screen. The
order screen has a "Full screen" key in the bar. A Player whose DM has not opened the map module is
refused the map once: the screen shows the order, makes no further map calls beyond a slow re-check,
opens no map channel and shows no start card; with no fight it says no fight is running, and a
network failure of the fight says so with a retry.

- With a scene on the table: the map fills the screen and the turn plate sits over a corner while a
  fight is live. The plate is a raised surface in the semantic tokens with an accent border (so it
  reads over any map in Hearth and in Parchment): the round, a 44px move key and a 44px shrink key,
  then "Now" (token and name in the serif) and "Up next" under a hairline. It moves by dragging the
  move key (it follows the pointer and snaps to the corner it is released in), by the arrow keys on
  that key, or by pressing it (next corner clockwise); each move is said in a live region. Shrinking
  keeps the acting name alone. A hidden creature's turn shows only "Hidden turn", and collecting
  initiative shows how many are ready. The corner and size live in `localStorage['rytta-table-plate']`
  and fall back to top left and full size when storage is blocked. Bottom corners stay above the
  status bar. On a table turned 180 degrees the arrow keys and the named corner follow the screen,
  not the plate's own frame. Position changes are instant, so reduced motion has nothing to cut. A
  stale plate has a dashed border and an "offline" strip; the age stays in the status bar. Names take
  at most two lines and break at word boundaries; "Hidden turn" never wraps. The ruler's distance
  readout sits at the top centre, clear of the corners.
- Without a scene (or where the Player's DM has not opened the map): the order is the screen, in the
  semantic tokens of the chosen theme. A header carries the fight, the round, "Now" in display size
  (up to 5rem) and "Up next". Below, the whole turn order reads down two or three columns
  (`orderLayout`: one column up to 4 combatants, two up to 10, three beyond that from 1000px; a tablet
  keeps two). Each row is as tall as the screen allows (container units), so 16 combatants fit without
  scrolling at 1280x720, 1920x1080 and 820x1180, with names from 26px to 40px; a longer order scrolls
  and the acting row is scrolled into view. The acting row has a chevron, bold weight, the raised mat
  and a ruled accent bar, never colour alone. Names take at most two lines at word boundaries and then
  end in an ellipsis (the full name is the tooltip and the accessible name), so a row never spills
  into the next one or under the status bar, also at 150% text; tokens scale with the row. Below
  640px the order is one column read in rows. The list is a Tab stop so a long order can be scrolled
  by keyboard. Defeated rows are struck through with a skull and the word. Initiative totals sit at the row's edge with a visually hidden "Initiative N".
- Each turn change (and each new round) is announced once by a polite live region, emptied just before
  each sentence so two turns with the same words are both read out ("Arin's turn, round
  2"; a hidden creature's turn is announced without a name). The first state after opening is not
  announced. The full-screen strip reserved by `scrollbar-gutter` is off while the screen is open.

## The map on a phone (RYT-132, ADR 046)

On a phone (under 48em wide, or a short screen up to 60em wide, so landscape too) the Player's map at
`#/campaign/:id/tabletop` is the page: the header, notices and bottom bar are removed, not covered, and
the page does not scroll. A compact turn strip (semantic tokens, 56px) leads: a 44px back link to the
campaign, "Now" with the acting token and name, "Up next", and the round. On the Player's own turn the
strip turns to the accent and says "Your turn!" with a glyph (never colour alone); a hidden creature's
turn says only "Hidden turn"; collecting initiative shows how many are ready; stale data adds a dashed
rule and an "offline" line. With no fight the strip names the scene. The map fills the rest edge to
edge (no frame, no radius) and keeps pan, pinch and wheel zoom. Three round 48px keys float at the
thumb's edge, over the map, in this order: centre on my token (fits the map when the Player has no
token), measure (a toggle that opens the existing measure; a chip at the bottom left gives the hint,
the distance and "Clear") and, only for a token the DM lets act on the map, effects (the existing
effects list in a bottom sheet). Centring puts the token and its name in the largest area the keys
leave free, at a zoom where tokens read, so it never sits under a key (`centreOnToken`). Focus is a
3px ring; Back closes the measure or the sheet before it leaves the page, and Escape does the same.
Name plates, the acting ring and the measuring readout keep their size on screen at every zoom
(`--tt-label-k`, the inverse of the zoom). Tablets and laptops keep the page layout. The phone map
reads the Player projection only: hidden creatures, notes, events, secret doors, the room list and
fog stay as hidden as on the page layout.

RYT-132 review changes: the map opens on the own token at a zoom where the map covers the screen
(covering the screen, centred, when the Player has no token); it keeps the world point at its centre
across rotation and a layout switch. Name plates appear from a zoom where a square can hold them
(`labelMinZoom`), are at most three squares wide, and give way to the tokens' monograms below it.
Long names and scene titles end in an ellipsis (the full text stays in the page); the strip reflows
without overlap at large text (round first, then "next" on its own row). Notices that ask for
something (a rest vote, leaving the Player view) stay, right under the strip, and the update notice
moves to the top. The page chrome is removed by `html.tt-pm-mode`, a class the map sets itself.
Decision (RYT-135): the round keys stay on the right edge, with no setting to move them. The measure
readout sits at the opposite corner, so the two never share a side, and every key is a secondary way of
doing what a finger on the map already does (pan, pinch, tap). Only the "fit the map" job of the first key
has a keyboard equivalent (`0`); "centre on my token" has none yet, and the arrows pan from wherever the view is. A per-device switch would add a setting for three
secondary keys; revisit it if left-handed Players ask for it.

The first round key always has a way to the whole map: it fits the map, and once fitted it centres on
the Player's token again (its name and icon change with what it will do). The board is a keyboard stop on
the phone map: `+` and `-` zoom, `0` fits the map (as in the editor). Without a token of the Player's,
the map opens framing the tokens on the table (the whole map when there are none). Name plates are one
line with an ellipsis, at most two squares wide, and show from 0.9 zoom up. The notices stack under the
strip (preview and rest first, then the update notice); on a phone on its side they share one scrolling
row and the update notice moves to the bottom left. While initiative is collected, the Player's own
roll is the main line and "n of m ready" the small one.

RYT-135 polish: the board is a keyboard stop at every width and announces its keys (`aria-keyshortcuts`
and a description): the arrows pan the map by 96px, `+` and `-` zoom, `0` fits (while measuring the arrows
move the cursor, as before). Its focus ring is a 3px border drawn above the map on all four edges. On a
phone a long name keeps its trailing number outside the ellipsis ("Goblin arquero 14" and "… 15" stay
apart), and a token right above another wears its name plate inside its own foot instead of covering the
token below. On its side, the update notice stacks above the measure readout while it shows.

## Dice (RYT-133, ADR 046)

The DM sets the table's dice in the DM Command Center, panel "Dice" (RYT-180, ADR 057): two rows
with the current value (how the table rolls: physical dice, dice in the app, each Player chooses;
who sees the rolls: the roller and the DM, the whole table, only the roller). A row opens a sheet
(bottom drawer on phones, dialog from 48em) with its three options, a mark and one line of what
each means; arrow keys move without committing. Choosing another option asks once, for that
change, saying what it does to earlier rolls; failures focus the reason and the retry repeats the
same request. There is no Apply button. "Each Player chooses" is kept on the Player's
device (`rytta-dice-choice:<user>:<campaign>` in localStorage, in memory for the session where storage
is blocked): a two-way control "Physical / In the app" on the sheet, the initiative entry and the hit
dice, physical until it is used.

In app mode Rytta rolls: the server rolls (`log_roll` with source `app`) and its dice and total are the
only ones there are. Typed results (physical mode) are stored as `recorded`; the result card and the
strip say which it was ("Rolled by Rytta" / "Recorded"). The 3D engine cannot land on chosen faces, so
the dice are decoration: a short tumble that fades out while the dice are still in the air, started
beside the request; the result appears in the card when the server has answered. With reduced motion
nothing is animated and the engine is not loaded. A request that fails shows nothing rolled and, for a
network failure or the rate limit, a retry that repeats the same request id (the server returns the
roll it already made). When the DM has changed the mode, the refusal says so, the campaign is read
again and the sheet switches.

A rollable number on the sheet is the number itself with a solid accent underline (the glossary keeps
its dotted one), a 44px target, never a chip or a button face. With physical dice the number reads as
what to roll (`d20 + 5`, `1d8 + 3`; `d20+5` inside the ability medals) and a tap opens a dialog where
the dice are typed and checked; with dice in the app the modifier stays and a tap rolls. Its accessible
name holds what is on screen plus what a tap does. Checks, saves, skills, attack, damage and two-handed
damage lines are rollable; a flat damage (unarmed without a die) is not. The result is one card, under
the abilities or at the foot of the open block: total in the display face, the dice and the modifier,
the formula, and the source and the visibility the roll was stored with. It is announced from a status
region that is always mounted. The recent rolls strip lists the newest three (the rest in a drawer),
refetched on the realtime signal with polling behind it; it shows what the database returns and
nothing else, and credits "DM" only to a roll with no character. Labels of checks and saves are stored
as keys and read in the viewer's language.

## Casting spells (RYT-134, ADR 046)

"Lanzar" is a quiet 44px text action on each cantrip and prepared spell, never a bar of filled
buttons. A levelled spell opens a dialog that offers only the slot levels from the spell's own up
that still have a slot (pact slots as the one pact level); a spell with no usable slot shows a
muted reason instead of a button. A concentration spell says it will be marked on the sheet and
names the marker it replaces. A cast is one write: it spends the slot and sets the marker
together, and a failure leaves the sheet as it was with the alert inside the dialog and a retry
that resends the same request.

- Rituals: any prepared spell with the Ritual tag can be cast as a ritual and spends no slot (the
  2024 SRD rule, no spellbook needed). A ritual that marks nothing writes nothing.
- The marker lives in the sheet hero, wraps at large text (two lines, then an ellipsis) and ends
  by hand with a short undo. The table-ruling edit (mark or end it, any slot by hand) sits below
  the spell list behind "Concentración a mano".
- The result of a cast shows in a note that stays in view at the top of the spell list, with
  what was spent and what is left; level headings show the slots left.
- The encounter tracks the combatant's concentration apart from the sheet. During a live
  encounter the hero and the dialog say the DM keeps a separate record.

## Treasury (RYT-208, ADR 064)

The DM's economy panel (`?panel=treasury`, Party group). Mantine owns the shell, the charter sheet
(a bottom `Drawer` on phones, a `Modal` from 48em), segmented choices, switch, text areas, buttons
and alerts; the kit supplies `Empty` and `Skeleton`. Four widgets are hand-built because neither
kit has them, all on semantic tokens and readable in Hearth and Parchment:

- **Ledger slip** (`tr-slip`): a perforated left edge, the kind line with its icon, a one-sentence
  headline naming the subjects, the evidence with the real numbers, a light "Fix" button when the
  engine confirms a fix (otherwise the fix written as a sentence) and "It is intended" (a note is
  optional). Tone (`--danger`,
  `--warn`, `--info`, muted) always travels with words and an icon, never alone.
- **Purse on its band** (`role="meter"`, after the inventory Balanza): a log track, the band shaded,
  a target notch and a token; outside the band the token is a diamond. The status is written under it.
- **Pips**: filled circle held within the allotment, ring still due, diamond ahead of time; the count
  is written beside them.
- **Price ruler** (from 48em, `role="img"`): log scale 1 to 1,000,000 gp, the SRD band of each rarity,
  a tick per priced magic item; flagged items have a heavy tick and also appear in a text list.

Steppers are two 44px icon buttons around the value. A finding of the accepted list is revoked with
its own button. Findings lists, loading skeleton, empty invitation, retry alert and the partial-analysis
notice are part of the panel; the home row is hidden while the snapshot loads or fails.

### Marks and fixes (RYT-209)

The DM's Treasury reaches the shops and items screens through `treasury-context` (DM only; a Player
mounts none of it). All of it is quiet warn text with an icon, never colour alone; red appears only in
the merge confirmation.

- **Listing mark** (`fx-mark`): one line under the stock meta, linked to the row toggle with
  `aria-describedby`; the open editor shows the note with its evidence and a light "Fix".
- **Fix sheet**: a Mantine `Drawer` (bottom on phones, right from 48em) titled with the finding in
  the serif face. Radio cards choose among the fixes the engine confirms (a reversible fix is the
  default, a merge never), hairline-ruled before and after rows, and one filled action: "Apply N
  changes". Slips use a leather Fix, so metal stays one action per screen.
- **Undo notice**: a Mantine notification that stays until used or closed; the result replaces it in
  place, so no second toast moves the button. Focus returns to the row or slip, or to the next slip.
- **Merge**: a two-step confirmation; the confirming button is `color="red"` `variant="light"` (a filled
  red fails contrast in Hearth). It has no Undo.
- **Hints**: the resale and modifier lines sit under their sliders; a permanent visually hidden status
  region announces only a change between safe and over. The Forge check is a quiet warn line.

## Gold with a purpose (RYT-211, ADR 064)

The DM's gold tools: Give gold and Charge gold (one sheet, two directions), the gold journal, and
promised rewards on quests and in the session close. DM only; a Player mounts none of it. A bottom
`Drawer` on phones (`gd-sheet`, up to 92dvh) and a full-height side `Drawer` from 48em. Mantine owns
fields, the split `SegmentedControl` (its labels wrap at large text), buttons and notifications; the
kit supplies `Empty` and `Skeleton`. Ledger pages, not cards: ruled lines, tabular numerals, no pills.

- **Give and Charge** (`gd-*`): a `<form>`, so Enter sends it while the action is enabled. The people
  list is ruled rows with the purse after the move written in the row (`+33,34 → 3033,34 po`; a deficit
  uses the true minus and a "Short by" line with an icon). One filled action pinned in the footer, with
  a status line above it that stays mounted and says what is missing. The cents hint shows only when
  cents are left over. Charge starts with nobody ticked.
- **Focus**: the host remembers the control that opened a sheet and gives focus back when it closes,
  after a confirm too, so the Undo notice is near. A promise form does the same with its row or link.
- **Undo notice**: a Mantine notification that closes itself after 20 s, never while the pointer or
  focus is on it. A refused Undo replaces the line in place and stays. The journal's own Undo says its
  result inline (a status line), never in a toast that would cover the sheet's close button.
- **Journal**: a river per level (a ledger of sources and sinks, empty groups omitted, the current level
  open), then movements under day headers. An entry is the reason with its amount on one line and the
  kind, character, time and purse on the next; the kind is not repeated when the reason says it. A run of
  three or more plain movements of one kind for one character folds into one line ("Bera · 9 ventas").
  Every fold shows a chevron that turns when it opens.
- **Promise rows**: the row is the edit button and "Pay now" is its only action (a light button; the
  metal stays one per screen). Void lives in the form, in the danger tone. "Promise a reward" is a
  quiet link beside the heading. Settled promises fold under "Settled (n)" with a chevron.
- **Loot gold line**: "Add gold" and "Remove" move focus to the amount field and back to "Add gold".

## Living market (RYT-212, ADR 064)

The **Mercado** section closes the Treasury's side column. Mantine owns the new-event sheet (a bottom
`Drawer` on phones, a full-height side drawer from 48em), the end `Modal`, radios, checkbox groups,
switch, chips and notifications; the kit supplies `Empty` and `Skeleton`.

- **Event slip** (`mk-event`): neutral border, the perforated edge carries the tone (`--warn` dearer,
  `--success` cheaper); name left and the signed percent right as a tabular figure, the scope in one
  quiet line ("Armas y consumibles en El Yunque y Puerto"), what Players read, and one quiet "End".
  Ended events fold under a toggle.
- **New-event sheet**: starting point (whole-row radios, 52px), name, categories, shops (each group
  has its select-all key beside the legend, wrapping under it at large text), the percent stepper
  (press and hold repeats) with five quick values, the Players notice (a template never re-enables a
  switch the DM turned off nor replaces text the DM typed), and "what changes" before to after,
  grouped by shop, with one primary action.
- **End dialog**: what returns and what stays ("Se quedan") with the shop and the price.
- **Storefront notice** (`market-note`): one quiet dashed line per active event above the listings;
  never a percentage.

## Your AI (RYT-233 to RYT-237, ADR 067)

The member's own AI app in Rytta, from the options page answers (all A, 17 December 2026).

- Consent at `/oauth/consent`: one card with the app's seal (its initial in a disc), name and real
  return host, a first-time line, the campaigns as a tick list (those whose DM has not switched the
  AI on stay disabled with the reason), what it can do, the DM toolsets folded behind a disclosure
  row with the count chosen, a warning with an accent rule, and one primary action, Allow. Refused
  apps and expired requests get their own notice with no action.
- DM toolsets come in two groups: Create (ticked by default) and Run the game (unticked, with one
  line saying its changes need approval). A group switches its toolsets together.
- Settings has a "Your AI" section: one row per connection (seal, name, host and campaigns, last
  use) opening a modal to change campaigns and toolsets or disconnect (confirmed). The modal tells
  the Settings drawer it is open, so Escape closes it first.
- The DM Command Center's Settings group has "External AI": the module switch rows for the DMs' and
  the Players' AI, then the members' connections with a confirmed, subtle "Cut off".
- Changes waiting for approval: a strip with an accent rule at the top of the DM home and above
  Party for Players, with one action, Review; a right-hand drawer lists each change with its title
  (Rytta's words), a "Players will see it" mark, the database preview as a definition list (unchanged
  lines left out), the AI's own words only quoted, who asked and when it expires, and Reject and
  Approve; Approve all and Reject all stay at the foot when more than one waits. A short notice with
  "See" tells the member when their AI asks for something new.
- The guide at `/connect-ai` shows the address with Copy, one tab per app with numbered steps and
  the plans that allow it, and the date it was checked.

## Crónicas cover and summary (RYT-258, ADR 075)

The cover is the front of the table's own book: the campaign's painting with the title on it, the last
summary as its first page and the episodes hanging from one thread. The book font is for what the table
wrote; red belongs to the drop cap alone, as in the Libro. Mantine owns the "+" sheet (a `Menu` from
48em), fields and buttons; the kit supplies `Skeleton`. The painting, the thread and the pages are
hand-built.

- **Front** (`cov-front`): a fixed band, so a late or lost painting moves nothing. The scrim hangs from
  the words, so the title reads on every painting at any text size.
- **Pages**: one column on phones; from 48em the two pages of an open book, the last summary at the left
  and the thread at the right.
- **Thread**: a knot per chapter, a hollow one for an episode nobody has told. Up to five chapters show
  their summary and picture; in a longer chronicle the three latest earlier ones do and the rest are
  titles. Twenty rows, then "Ver los N anteriores" in place.
- **Tabs**: none while the cover is the only place. At large text they scroll inside their row.
- **First steps**: three rows that say in words who did each. The next one is the filled action.
- **Summary box**: a title and one text. The first prompt is the placeholder; the other two add a line
  when touched. The count says what is left or in excess, and nothing is ever cut.
- **Two texts**: when someone else saved first, both show together with the two choices named by
  what they do; keeping the other text asks first and says that one's own is lost.
- **La última vez** (`last-time-card`): one line at the top of Grupo, a single link. Its room is kept from
  the first paint, and nothing is drawn when there is no summary.
- **Close**: the row with the reason and "Guardar y cerrar" stays in reach on a phone. The box has no
  picture: that is chosen on the episode's page.

## Lines, notes and the edit line (RYT-262, ADR 076, ADR 077)

- **Party line** (`party-line`): one row per character at every width. The row is a button with
  `aria-expanded`; its counters open in place and several rows may be open. The "⋯" menu stays on the row,
  apart from the button. From 48em the row also gives water, rations and gold as values.
- **Nota** (`<NoteSlot place="turn|head" />`): never fixed over the page. It sits beside the turn actions of a
  fight or in the page's header, where `PageHead` draws it. A page that already offers a note of its
  own passes `note={false}`.
- **Distances**: always `useDistanceFormat`; fields use `DistanceInput`. Never a number with "pies" in a
  component or a catalogue.
- **Edit line of the sheet** (`edit-line`): one owner for "Editando", Cancelar and Guardar, fixed over
  the bottom bar on phones and at the bottom of wide screens. Errors show in it, above the buttons.
- **Waiting page** (`PageFrame`): the header stays mounted and the page shows its shape. A new route
  with a shape of its own adds it to `page-frame.tsx`, which also feeds the static start page.
- **Player view line** (`preview-line`): one thin line under the header with a single way back.
- **Creating beside a search**: "+" beside the field, with a menu when there are two ways; "⋯" by the title
  keeps what is not creating.

## The next session (RYT-263, ADR 078)

- **The date plate** (`DatePlate`) is a leaf torn from a calendar: weekday, number, month. It is one image
  with the whole date as its name. Struck for the day that no longer counts, dashed with a calendar when
  there is no date, and with "hoy" on the day itself. It is not a badge: it appears once per card.
- **The hour** (`When`) is the largest text of the card, with the place under it and how many days are left.
  Days are counted in the zone of the session. Who reads it from another zone gets their own hour below.
- **Who comes** (`WhoComes`) is a row of faces. The answer is a shape and a word, never colour alone: a tick,
  a cross, or a dashed ring with an empty circle. The notes of the others go under the faces.
- **An answer folds.** "Voy" is filled only while it is the question of the page. Once answered it is one line
  with "Cambiar", and the sheet or the inventory below has its filled action back (`useClaimMainAction`,
  `useMainActionClaimed` in `src/shared/ui/main-action.ts`). Use the pair whenever a card above asks for
  an answer.
- **A card keeps its room** while its answer is read, from the size it had last time on that device, so
  nothing under it moves. Without a date there is no card and no gap.
- **The month grid** (`month-grid.tsx`) is for choosing one day: Monday first, one stop of the keyboard, arrows
  by day and week, Page Up and Page Down by month. Past days are passed over. Cells are 44 px or more.
- **What a change erases is said before the button**, in the same place and only when it is true: moving the
  date to another day clears the answers; another hour or place does not and says nothing.

## The stash (RYT-265, ADR 080)

- **The table** (`StashTable`) is wood with things on it, large and without frames: no card, no border, one
  number on the corner when there is more than one. The purse is on the same wood, at the top.
- **Nothing moves under the finger.** Each place keeps room for the line that says who took from it, and an
  emptied place stays, dimmed, for a few seconds before the others close up.
- **A thing opens its sheet** (`StashSheet`), whose filled action says the amount: "Coger 2". What a request did is
  one notice at the foot, with the way back in it ("Devolver", "Ver el alijo").
- **Destinations** (`destinations.tsx`): the sack first and square, a rule, then the people, round. The one
  who has not come is dashed and says it in words. "Todos" is under the sack and never in a row of its own.
- **Names under a face** break between words only. `nameFit` (`src/shared/lib/name-fit.ts`) makes a long one smaller
  and cuts one that still does not fit with "…"; the whole name is in its title.
- **From 25 things on** the search, "Dejar algo" and "Movimientos" are together over the table.
- **The stash is always the sack** (`SackIcon`), never a box or a chest.

## Answers that do not come (RYT-265)

- **A request without an answer is not a failure.** The screen stays as it was, its controls locked, and says
  that nobody knows whether it was done. "Reintentar" sends the same request, never another.
- **While a write is on its way** its sheet cannot be closed: the cross is dimmed and, after a second and a half
  or when somebody tries, the sheet says why.
- **The second tap of a double tap does nothing** (`ignoreSecondTap`). Call it where what is under the finger
  changes: a sheet that closes, a step that takes the place of another.
- **A list that is read after a press** says it on what was pressed, and opens only if the person is still there.

## Showing to the table (RYT-266, ADR 081)

- **The papers** (`Paper`): a letter with folds and a seal, a torn note, a poster with nails. The text is real text
  in the reading face; only the signature is handwritten. They look the same in every theme, over a dark
  curtain, and grow with "Ampliar". A picture on a poster gets a light sepia, never a darker blend.
- **On a dark curtain** the buttons are Hearth's in every theme: the curtain is in the list of dark places
  of `src/app/materials.css`, which `tests/unit/curtain-contrast.test.ts` reads.
- **It never takes over.** With something being written, bought or confirmed (`inUse`), or a dialog open, the
  Player gets one line at the top and opens it when they want.
- **The button says who**: "Mostrar a los 3", "Mostrar solo a Ilse". Without anybody it is off and says why. Whoever
  the DM takes out stays out, whatever happens to them meanwhile.
- **The strip** (`ShowStrip`) is one row: what, how many have opened it, "Ver" and "Dejar de mostrar". On a page
  the faces go under it, on phones up to four people. The tick is green only when everybody has opened it. On
  a screen the table looks at, it says "Mostrando algo" and nothing else, for everybody or for some: if the two
  differed, the table would know.
- **What lies at the top of a page** publishes its height as `--notices-h` (`src/app/use-notices-height.ts`).
  Every bar that sticks uses it: `top: var(--notices-h)`. Over a map it lies on the board and moves nothing.
- **What closes everybody's phone can be undone**: "Ya no se muestra · Deshacer", eight seconds, waiting while it is
  touched, and gone when something else is shown.

## Beside the page: the DM's cheat sheet (RYT-268, ADR 082)

- **One sheet, four frames** (`src/features/cheat-sheet/ui`): from below on phones, over the page at the right,
  **at the side** of the fight and the map (`beside.tsx`), and **whole**, four leaves at once (`whole.tsx`). The leaf,
  its open rule and how far each leaf was read go from one frame to another; what a leaf holds is mounted again, so
  anything typed lives outside it.
- **At the side it is a part of the page**, an `aside` after `main`: it takes no focus but at its opening, Escape in
  it only leaves a rule, and Back leaves the page. It stays until it is closed there. On a page that is not a fight or
  a map it goes away, and comes back with them without taking focus.
- **It is offered only with room**: 48 of the reader's letters across and 30 down (`domain/beside.ts`). Without it the
  sheet opens over, and nothing is said about it. A keyboard that lowers the window while somebody writes in the sheet
  is not a loss of room (`use-room.ts`).
- **It never brings the DM's own paper by itself** to a fight that shows the view of the table: left at "Lo tuyo", it
  comes back at its first leaf.
- **In the DM's fight the header's row stays**, with the sheet's button, while the sheet is not at the side and the
  window has height for it (`use-head-height.ts`). What sticks under it adds `--head-h` to `--notices-h`: 0 elsewhere.
- **What the page has left** is `--aside-w` (0 without the column). Anything fixed that is centred uses it:
  `left: calc(50% - var(--aside-w) / 2)` and `100vw - var(--aside-w)`. Layout in code asks `usePageAtLeast(em)`
  (`src/shared/ui/use-page-at-least.ts`), never a media query, on a screen the sheet can stand beside. Styles use
  `html[data-aside='narrow']`: the page is under 40 letters, as on a phone. No container goes around the turn bar.
- **Whole** is read from a distance: text of 14 px, names of 13. Its rows are the one accepted exception to targets of
  44 px: 24 at least, as WCAG 2.5.8 (AA) asks. They touch each other, the whole row is the target, and a slip only
  opens the rule beside, which is left at a touch. Its head keeps 44. One of its rules opens in the place of its leaf and the other three stay. Under 70 letters it is two by two.
  On a tablet lying down nothing scrolls in either language, with nobody's turn over the actions: a line too long for
  that has a shorter wording (`glance`, in the feature's `content`), used only there, and its tests say what it keeps.
- **The party stands on a ruler** (`ruler.tsx`): brass from 5 to 30, each face over its passive value with a stem to its
  mark. Who notices is said in words ("CD 13: Sael y Bruna") and with a tick, never only by its glow. One mark, moved by
  dragging, touching or the arrows; what is under the ruler does not move with it.
- **"Ahora"** heads the fight's leaf while there is one: whoever has the turn, then whoever has something on them. When
  it grows or shrinks, the line being read stays where it was.
- **"Fijar"** is one control (`PinSlot`, `src/shared/ui/pin-slot.tsx`), a pin beside the name of a rule, a spell, a
  creature or an item: empty for a DM only where it can be used, filled when it is on their leaf. Taking one off on the
  leaf leaves its line there with "Deshacer".
- **The paper saves itself**: every key is on the device first and leaves it when the server has it. Two devices are
  joined by lines, so nobody is asked which one is right.
