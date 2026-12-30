# Image queue

Rytta's painted pictures are made in the author's own accounts, in the ChatGPT app or in Gemini
("Create image"): no image API is paid for. The image queue is the single place where a delivery asks
for a picture, it is painted, and the delivery checks and imports it. Since 2026-12-29 the author also
lets a delivery paint its own requests in the author's browser, one conversation per batch, and download
them; each one still goes through the queue. It replaces separate prompt lists for new work; the sprite and bestiary catalogues
([sprite art](sprite-art.md), [bestiary art credits](bestiary-art-credits.md)) keep the record of
what was imported before it, and the [interface art](interface-art.md) rules still apply.

## Files

| File                                    | What it is                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------ |
| `art/queue/requests.json`               | The queue: batches and requests with their status and every attempt (tracked). |
| `scripts/art-queue/queue.mjs`           | Command line: add, list, mark, check, approve, reject, import, cancel.         |
| `scripts/art-queue/server.mjs`          | The author's panel, `npm run art:queue`, on http://127.0.0.1:5190 only.        |
| `scripts/art-queue/inspect.py`          | Automatic checks of one picture (Pillow).                                      |
| `scripts/art-queue/from_download.py`    | Turns a Gemini download into the PNG source (see below).                       |
| `art/<set>/source/…`, `art/generated/…` | The PNG sources at each request's path (not committed, C2PA inside).           |

All of them are local tools; the application never imports them.

## Flow

| Status      | Who      | What happens                                                                                                                                                                                                     |
| ----------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pending`   | delivery | Request added: purpose, full prompt, aspect, background, minimum size, path, acceptance criteria.                                                                                                                |
| `generated` | either   | Painted in ChatGPT or Gemini, downloaded with its download button and dropped on the request in the panel (the panel saves it at the path), or saved there by hand and marked. The automatic checks run at once. |
| `approved`  | delivery | The picture was looked at against the acceptance criteria and passes the automatic checks.                                                                                                                       |
| `pending`   | delivery | Rejected: the reason is recorded on the attempt and the prompt is corrected for the next one.                                                                                                                    |
| `held`      | author   | Rejected three times: the author decides whether to change the request, accept it or cancel it.                                                                                                                  |
| `imported`  | delivery | The set's import ran (WebP, thumbnails, the lists the app reads) and the result was checked in the app.                                                                                                          |
| `cancelled` | either   | No longer needed; the reason is kept in the notes.                                                                                                                                                               |

Requests of one set that share a style form a **batch**: the author opens a new ChatGPT
conversation per batch. In the panel each request has one **Copy prompt** button that copies the
full prompt, the request's own description followed by its batch style, so one paste is enough.

## Pictures from Gemini

Gemini saves a 2048 px JPEG and never a transparent background. What worked for the ten sheets of RYT-284:

1. Open "Create image" and paste the prompt with its batch style as one line (a line break sends it). For a
   transparent sheet, replace the background sentence with "one flat, uniform pure magenta (#FF00FF) filling
   the whole image behind the objects, no texture, no gradient; no magenta or pink inside the objects".
   Effects stay on black.
2. Paint the first sheet of a batch with the full style. Ask for the next ones in the same conversation as
   "another sheet in exactly the same style, palette, outline weight, layout, strict top-down view and magenta
   background", and describe only the objects.
3. Judge it on screen and correct it there: name what is wrong and what must stay ("redraw only the top right
   one and keep the other three"). The usual fault is a front or a side that shows; say which part must
   disappear and what replaces it.
4. Download each one with the picture's own menu, then convert it and mark it:

```text
python -I scripts/art-queue/from_download.py <download.jpeg> <request path>            magenta to transparency
python -I scripts/art-queue/from_download.py <download.jpeg> <request path> --opaque   textures and effects
node scripts/art-queue/queue.mjs mark IMG-001
```

The PNG names Gemini and the SHA-256 of the download in its text chunks: the download's C2PA manifest signs
the JPEG and cannot be carried over.

## Automatic checks

`inspect.py` refuses a file that is not a real PNG (a renamed JPEG or WebP), is smaller than the
request's minimum side, has the wrong aspect (a warning instead when the importer crops), or has no
real transparency when a transparent background was asked for (a painted checkerboard). It warns
when the picture says nothing of where it comes from (ChatGPT's C2PA manifest, or the text chunks of a
converted Gemini download), which usually means a screenshot or a clipboard copy rather than the download
button. Approval refuses a picture that fails a check or
changed after it was marked.

## Sets

| Set         | Source folder         | Defaults                     | Import                                     |
| ----------- | --------------------- | ---------------------------- | ------------------------------------------ |
| `bestiary`  | `art/bestiary/source` | 1:1, opaque, 512 px          | `python -I scripts/bestiary/import_art.py` |
| `sprites`   | `art/sprites/source`  | 1:1, transparent, 1024 px    | `python scripts/sprites/import_sheets.py`  |
| `interface` | `art/generated/<set>` | 16:9 cropped, opaque, 720 px | `python scripts/art-gen/build.py`          |
| `other`     | `art/queue/source`    | 1:1, opaque, 1024 px         | none: the request's ticket wires it        |

The bestiary and the class and item paintings land in `art/paintings/`; after their import run
`npm run paintings:sync` and commit `art/paintings/uploaded.json` with the files (RYT-198).

A new sprite sheet also needs its row in `scripts/sprites/catalogue.py` (layout and footprint); a
bestiary file is named by the SRD creature id; a new interface folder needs its rule in
`scripts/art-gen/build.py`. New interface art is painted like the rest;
`scripts/art-gen/generate.mjs` stays only to render the existing batch again.

## Adding requests

```text
node scripts/art-queue/queue.mjs add requests.json
```

```json
{
  "batches": [{ "id": "shops-2", "title": "Shop banners, second set", "style": "Style: …" }],
  "requests": [
    {
      "set": "interface",
      "batch": "shops-2",
      "ticket": "RYT-000",
      "title": "Shop banner: alchemist",
      "purpose": "Default banner of alchemist shops without an uploaded image.",
      "prompt": "Create a wide 16:9 painting of …",
      "aspect": "16:9",
      "path": "art/generated/shops/alchemist.png",
      "acceptance": ["Lower third dark for the title", "No text, people or faces"]
    }
  ]
}
```

Prompts follow the rules of their set: no artist, studio, product or existing work (the command
refuses the common ones), no text, people or faces unless the set allows them, and the conventions
of [sprite art](sprite-art.md) for map pieces. Every request names at least one acceptance
criterion that can be judged by looking at the picture.

## Reviewing and importing

```text
node scripts/art-queue/queue.mjs check                         every generated request
node scripts/art-queue/queue.mjs approve IMG-001 --note "…"
node scripts/art-queue/queue.mjs reject IMG-001 --reason "…" --prompt-file corrected.txt
node scripts/art-queue/queue.mjs import                        every approved request, set by set
```

Look at every picture before approving it. An import that fails marks nothing imported. After the
import, check the picture where the app shows it (390 px and tablet) and record the attempt in the
set's provenance log or credits.
