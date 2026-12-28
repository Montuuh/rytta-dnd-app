# RYT-273 validation

One cart for what the DM hands out, and the stash in the DM's sight. Decisions in `design.md`.

## What was built

- `src/features/loot`: the cart (things and gold, for characters and the stash), over any page of the campaign. "Repartir botín", "Dar oro", "Dejar algo", "Repartir entre varios", "Pagar ahora" and `?do=loot` open the same one.
- What the stash has goes out in it, mixed with new things if wanted.
- It is kept on the device under `rytta.loot.<account>.<campaign>`; signing out clears it, with a warning.
- Grupo ends with the stash and its gold. Inventario, for the DM, opens on the stash, first of the row of characters.
- The loot drawer and the "Dar oro" sheet are gone. "Cobrar oro" stays as it was.

## Database

`20270305120000_loot_cart.sql`. `distribute_loot` takes lots and gold out of the stash and gives an amount each; `undo_gold` takes back the stash's part too.

- `tests/database/loot-cart.test.ts`, 24 tests in both schemas: anonymous, outsider, Player, a member who left, an administrator without access, a DM of another campaign, an app's token; lots, characters and promises of another campaign; all or nothing; repeated requests; ids reused; one notice each; undoing, once.
- Security review: safe to apply, nothing critical or high. One medium and seven low findings; all fixed before applying. The medium one: approving an undo asked for by an AI did not say what left the stash. The reviewer also ran 1400 random carts: things and gold matched every time.
- Applied to the hosted project on 28 December 2026, both schemas at once, after a rehearsal that rolled itself back (hand out, preview, undo, take from the stash). Read back: 26315 bytes, md5 `75c3939d…`; the replaced functions match the file.

## Checks

- Unit, 2939 at the last whole run. SQL, 2648 in 141 files.
- `tests/e2e/loot-cart.spec.ts`, at 390 and 820: two languages, two schemes, 360 px, 150% text, axe, touch targets, keyboard, Back, two tabs, an answer that never came, a refusal, no connection, a storeroom that cannot be read.
- With the final source, at 390 and 820: the cart, rewards, session, Treasury and inventory; at 390 the stash; at 820 gold and search. The test of the double tap failed once in five runs of the suite, with the machine loaded, and passed alone. The whole browser suite runs in CI.
- Specs of gold, catalogue, stash, rewards, session, Treasury, search and inventory were adapted to the new places. Nothing they checked was dropped except the waiting of "Dejar algo", which no longer exists: the cart opens at once and says itself when the storeroom cannot be read.

## Reviews

- Design critique, in the working session: "¿Cuánto oro doy?" moved to the gold, and the keyboard comes back to where one goes on.
- UI review: passed on the third round. The first found two blockers (a second Back left the page; on a tablet a delivery left behind the gold being written) and six major points; the second, four faults with promises (gold doubled, a promise replaced, or untied without a word). All fixed, each with its test.
- Left open, minor: with gold in the cart and more being written, the line above the delivery says the whole sum and not what is missing; on a tablet, after asking for a second promise, the first Escape does nothing in sight.

## Not covered

- A signed-in delivery against the hosted project from the interface, a real phone, WebKit and a real screen reader.
- The released web keeps working with the new functions: its calls keep their payload and answer (SQL test). The cart reaches production with the next release.
