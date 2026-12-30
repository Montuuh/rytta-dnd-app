#!/usr/bin/env python3
"""Turns a picture downloaded from Gemini into the PNG source the image queue expects (docs/art-queue.md).
Local tool, never imported by the app.

Usage: python -I scripts/art-queue/from_download.py <download> <source.png> [--opaque]

Gemini saves a JPEG and has no transparency, so its sheets are asked for on flat magenta (#FF00FF).
Magenta is taken out as light: a pixel's share of it is how far red and blue stand above green, so soft
edges, thin ropes and the holes of a ring come out clean, without a pink rim. --opaque only changes the
format (textures, and effects painted on black).

The PNG keeps where it came from in text chunks: the generator named by the download's C2PA manifest and
the download's own SHA-256, since the manifest itself signs the JPEG and cannot be carried over.
"""

from __future__ import annotations

import argparse
import hashlib
from pathlib import Path

import numpy as np
from PIL import Image
from PIL.PngImagePlugin import PngInfo

FLOOR, CEILING = 0.05, 0.94  # shares of magenta: below, the object itself; above, the background


def without_magenta(im: Image.Image) -> Image.Image:
    rgb = np.asarray(im.convert("RGB")).astype(np.float32)
    corner = np.concatenate([rgb[y : y + 12, x : x + 12].reshape(-1, 3) for y in (4, -16) for x in (4, -16)])
    key = np.median(corner, axis=0)
    strength = min(key[0], key[2]) - key[1]
    if strength < 150:
        raise SystemExit(f"The corners are not magenta ({key.astype(int).tolist()}): ask for the sheet again, or use --opaque.")
    share = (np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]) / strength
    share = np.clip((share - FLOOR) / (CEILING - FLOOR), 0, 1)
    alpha = 1 - share
    colour = (rgb - key * share[..., None]) / np.maximum(alpha, 1e-3)[..., None]
    # What is left of the key in a soft edge would read as a pink line: its red and blue meet its green.
    edge = share > 0
    limit = colour[..., 1] + 12
    for channel in (0, 2):
        spill = edge & (np.minimum(colour[..., 0], colour[..., 2]) > limit)
        colour[..., channel] = np.where(spill, np.minimum(colour[..., channel], limit), colour[..., channel])
    colour[alpha == 0] = 0
    out = np.dstack([np.clip(colour, 0, 255), alpha * 255]).round().astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("download", type=Path)
    parser.add_argument("source", type=Path)
    parser.add_argument("--opaque", action="store_true", help="keep the background")
    args = parser.parse_args()
    data = args.download.read_bytes()
    image = Image.open(args.download)
    info = PngInfo()
    info.add_text("Source", "Google Gemini" if b"c2pa" in data and b"Google" in data else "unknown")
    info.add_text("Source-SHA256", hashlib.sha256(data).hexdigest())
    out = image.convert("RGB") if args.opaque else without_magenta(image)
    args.source.parent.mkdir(parents=True, exist_ok=True)
    out.save(args.source, format="PNG", pnginfo=info)
    print(f"{args.source}: {out.size[0]}x{out.size[1]} {out.mode}")


if __name__ == "__main__":
    main()
