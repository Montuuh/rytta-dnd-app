"""Draws the papers of "Mostrar" (RYT-266): the grain of each stock and its torn edges.

    python scripts/show-papers.py

Needs numpy and Pillow. Writes public/art/papers/{letter,note,poster,card}.webp, tiles that repeat
without a seam, so a letter of one line and one of thirty have the same grain, and
src/features/showing/ui/paper-edges.css, whose depths are lengths for the same reason. Every seed is
fixed: the same script writes the same files.
"""
import random
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / 'public/art/papers'
EDGES = ROOT / 'src/features/showing/ui/paper-edges.css'


def wrapped(grid, width, height):
    """The grid enlarged to a tile whose sides meet."""
    rows, cols = grid.shape
    pad = 3
    big = np.pad(grid, pad, mode='wrap')
    sx, sy = width / cols, height / rows
    image = Image.fromarray((big * 255).astype('uint8'))
    box = (pad * sx, pad * sy)
    image = image.resize((round((cols + 2 * pad) * sx), round((rows + 2 * pad) * sy)), Image.BICUBIC)
    left, top = round(box[0]), round(box[1])
    return np.asarray(image.crop((left, top, left + width, top + height))).astype(float) / 255 - 0.5


def noise(width, height, step, rng):
    return wrapped(rng.random((round(height / step), round(width / step))), width, height)


def stock(name, size, base, seed, mottle, grain, laid=0.0, quality=80):
    """Slow stains, short fibres and, for a letter, the lines of a laid sheet."""
    width, height = size
    rng = np.random.default_rng(seed)
    value = noise(width, height, 96, rng) * mottle + noise(width, height, 32, rng) * mottle * 0.55
    value += noise(width, height, 3, rng) * grain
    value += wrapped(rng.random((height // 2, width // 16)), width, height) * grain * 1.1
    if laid:
        y, x = np.mgrid[0:height, 0:width]
        value += np.sin(y * 2 * np.pi / 4) * laid * 0.5 - (x % 64 < 1.3) * laid * 1.6
    tint = np.array([0.85, 1.0, 1.25])
    pixels = np.array(base, float)[None, None] + value[..., None] * tint
    path = ART / f'{name}.webp'
    Image.fromarray(pixels.clip(0, 255).astype('uint8')).save(path, 'WEBP', quality=quality, method=6)
    print(path.relative_to(ROOT).as_posix(), f'{path.stat().st_size / 1024:.1f} KB')


def torn(seed, teeth, depth, sides='trbl', worn=0.1, push=0.0):
    """A clip-path: the listed sides are torn `depth` em deep, the others a little worn. `push` leaves
    more of the sheet: the pale fibre that shows under a tear."""
    rng = random.Random(seed)
    points = []
    for side in 'trbl':
        most = depth if side in sides else worn
        for k in range(teeth):
            along = 100 * k / teeth + (rng.uniform(-0.9, 0.9) if k else 0)
            bite = rng.random() ** 1.5 + (0.9 * rng.random() if k % 4 == 0 else 0)
            deep = max(0.0, most * bite - (push if side in sides else 0))
            cut, at = f'{round(deep, 2):g}em', round(along, 1)
            near, far = cut, f'calc(100% - {cut})'
            go, back = f'{at:g}%', f'{round(100 - at, 1):g}%'
            if k == 0 and side == 'b' and {'r', 'b'} <= set(sides) and depth > 0.4:
                continue  # Where two tears meet the corner is gone, not left as a sliver.
            points.append(
                {'t': f'{go} {near}', 'r': f'{far} {go}', 'b': f'{back} {far}', 'l': f'{near} {back}'}[side]
            )
    return 'polygon(\n    ' + ',\n    '.join(points) + '\n  )'


def edges():
    note = dict(seed=17, teeth=30, depth=0.62, sides='rb', worn=0.09)
    rules = {
        '--paper-edge-letter': torn(5, 22, 0.16),
        '--paper-edge-note': torn(**note),
        '--paper-edge-note-fibre': torn(**note, push=0.2),
        '--paper-edge-poster': torn(31, 24, 0.3),
    }
    lines = ['/* Written by scripts/show-papers.py. */', '.paper {']
    lines += [f'  {name}: {value};' for name, value in rules.items()]
    EDGES.write_text('\n'.join(lines) + '\n}\n', encoding='utf-8', newline='\n')
    print(EDGES.relative_to(ROOT).as_posix(), f'{EDGES.stat().st_size / 1024:.1f} KB')


if __name__ == '__main__':
    ART.mkdir(parents=True, exist_ok=True)
    stock('letter', (512, 512), (232, 213, 176), 4, 24, 6, laid=2.2)
    stock('note', (512, 512), (214, 205, 182), 9, 22, 11)
    stock('poster', (512, 512), (214, 178, 122), 21, 46, 16)
    stock('card', (384, 384), (233, 223, 200), 13, 12, 5)
    edges()
