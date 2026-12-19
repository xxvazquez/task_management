#!/usr/bin/env python3
"""Draws the app's pixel font, icons and stickers from the grids below. Run it after changing one:
  python3 tools/make_pixels.py
Writes fonts/Pixel.ttf and pixels/*.png. Needs only Python 3.
"""
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# ---- letters: seven rows of five pixels (hexadecimal), then up to two rows below the line ----
LETTERS = {
    'A': '0E 11 11 1F 11 11 11', 'B': '1E 11 11 1E 11 11 1E', 'C': '0E 11 10 10 10 11 0E', 'D': '1E 11 11 11 11 11 1E',
    'E': '1F 10 10 1E 10 10 1F', 'F': '1F 10 10 1E 10 10 10', 'G': '0E 11 10 17 11 11 0F', 'H': '11 11 11 1F 11 11 11',
    'I': '0E 04 04 04 04 04 0E', 'J': '07 02 02 02 02 12 0C', 'K': '11 12 14 18 14 12 11', 'L': '10 10 10 10 10 10 1F',
    'M': '11 1B 15 15 11 11 11', 'N': '11 11 19 15 13 11 11', 'O': '0E 11 11 11 11 11 0E', 'P': '1E 11 11 1E 10 10 10',
    'Q': '0E 11 11 11 15 12 0D', 'R': '1E 11 11 1E 14 12 11', 'S': '0F 10 10 0E 01 01 1E', 'T': '1F 04 04 04 04 04 04',
    'U': '11 11 11 11 11 11 0E', 'V': '11 11 11 11 11 0A 04', 'W': '11 11 11 15 15 1B 11', 'X': '11 11 0A 04 0A 11 11',
    'Y': '11 11 0A 04 04 04 04', 'Z': '1F 01 02 04 08 10 1F',
    'a': '0 0 0E 01 0F 11 0F', 'b': '10 10 1E 11 11 11 1E', 'c': '0 0 0E 11 10 11 0E', 'd': '01 01 0F 11 11 11 0F',
    'e': '0 0 0E 11 1F 10 0E', 'f': '06 08 1C 08 08 08 08', 'g': '0 0 0F 11 11 11 0F 01 0E', 'h': '10 10 1E 11 11 11 11',
    'i': '04 0 04 04 04 04 04', 'j': '02 0 02 02 02 02 02 02 0C', 'k': '10 10 12 14 18 14 12', 'l': '04 04 04 04 04 04 04',
    'm': '0 0 1A 15 15 15 15', 'n': '0 0 1E 11 11 11 11', 'o': '0 0 0E 11 11 11 0E', 'p': '0 0 1E 11 11 11 1E 10 10',
    'q': '0 0 0F 11 11 11 0F 01 01', 'r': '0 0 16 18 10 10 10', 's': '0 0 0F 10 0E 01 1E', 't': '08 08 1C 08 08 08 06',
    'u': '0 0 11 11 11 11 0F', 'v': '0 0 11 11 11 0A 04', 'w': '0 0 11 11 15 15 0A', 'x': '0 0 11 0A 04 0A 11',
    'y': '0 0 11 11 11 11 0F 01 0E', 'z': '0 0 1F 02 04 08 1F',
    '0': '0E 11 13 15 19 11 0E', '1': '04 0C 04 04 04 04 0E', '2': '0E 11 01 02 04 08 1F', '3': '1F 02 04 02 01 11 0E',
    '4': '02 06 0A 12 1F 02 02', '5': '1F 10 1E 01 01 11 0E', '6': '06 08 10 1E 11 11 0E', '7': '1F 01 02 04 08 08 08',
    '8': '0E 11 11 0E 11 11 0E', '9': '0E 11 11 0F 01 02 0C',
    '.': '0 0 0 0 0 0 04', ',': '0 0 0 0 0 04 04 08', ':': '0 0 04 0 0 04 0', ';': '0 0 04 0 0 04 04 08', '!': '04 04 04 04 04 0 04',
    '?': '0E 11 01 02 04 0 04', "'": '04 04 08', '’': '04 04 08', '"': '0A 0A', '“': '0A 14', '”': '0A 14', '-': '0 0 0 0E',
    '–': '0 0 0 1F', '—': '0 0 0 1F', '&': '08 14 14 08 15 12 0D', '(': '02 04 08 08 08 04 02', ')': '08 04 02 02 02 04 08',
    '/': '01 01 02 04 08 10 10', '%': '18 19 02 04 08 13 03', '+': '0 04 04 1F 04 04', '=': '0 0 1F 0 1F', '…': '0 0 0 0 0 0 15',
    '‹': '02 04 08 10 08 04 02', '›': '08 04 02 01 02 04 08', '▶': '10 18 1C 1E 1C 18 10', '_': '0 0 0 0 0 0 0 1F',
}
# accent -> pixels (x, y) over a small letter; capitals get them two rows higher
ACCENTS = {'acute': [(3, -1), (2, 0)], 'grave': [(1, -1), (2, 0)], 'dot': [(2, 0)], 'tilde': [(1, 0), (2, -1), (3, 0), (4, -1)],
           'dots': [(1, 0), (3, 0)], 'tail': [(3, 7), (4, 8)], 'stroke': [(1, 4), (3, 2)]}
ACCENTED = {'ą': 'a tail', 'ę': 'e tail', 'ć': 'c acute', 'ń': 'n acute', 'ó': 'o acute', 'ś': 's acute', 'ź': 'z acute', 'ż': 'z dot',
            'ł': 'l stroke', 'Ą': 'A tail', 'Ę': 'E tail', 'Ć': 'C acute', 'Ń': 'N acute', 'Ó': 'O acute', 'Ś': 'S acute',
            'Ź': 'Z acute', 'Ż': 'Z dot', 'Ł': 'L stroke', 'á': 'a acute', 'é': 'e acute', 'ú': 'u acute', 'ñ': 'n tilde', 'è': 'e grave',
            'ä': 'a dots', 'ö': 'o dots', 'ü': 'u dots', 'É': 'E acute'}


def glyph(char):
    """Set of (x, y) pixels and the width, with empty columns at the sides removed."""
    if char in ACCENTED:
        base, accent = ACCENTED[char].split()
        pixels = {(x, y) for x, y in raw(base)}
        up = 2 if base.isupper() and accent not in ('tail', 'stroke') else 0
        pixels |= {(x, y - up) for x, y in ACCENTS[accent]}
    else:
        pixels = raw(char)
    if not pixels:
        return set(), 3
    left = min(x for x, _ in pixels)
    pixels = {(x - left, y) for x, y in pixels}
    return pixels, max(x for x, _ in pixels) + 2


def raw(char):
    rows = [int(v, 16) for v in LETTERS.get(char, '').split()]
    return {(x, y) for y, row in enumerate(rows) for x in range(5) if row >> (4 - x) & 1}


def font(path):
    unit = 128  # 8 pixels to the em, so a font size of 16px makes every pixel 2px
    chars = [' '] + sorted([*LETTERS, *ACCENTED], key=ord)
    glyphs = [({(x, y) for x in range(5) for y in range(7) if x in (0, 4) or y in (0, 6)}, 6)] + [glyph(c) for c in chars]
    glyf, loca, hmtx, boxes, most = b'', [0], b'', [], 0
    for pixels, width in glyphs:
        rects = []
        for y in sorted({y for _, y in pixels}):
            for x in sorted(x for x, yy in pixels if yy == y):
                if rects and rects[-1][2] == y and rects[-1][1] == x:
                    rects[-1][1] += 1
                else:
                    rects.append([x, x + 1, y])
        points = []
        for x0, x1, y in rects:
            top, bottom = (7 - y) * unit, (6 - y) * unit
            points += [(x0 * unit, bottom), (x0 * unit, top), (x1 * unit, top), (x1 * unit, bottom)]
        if points:
            xs, ys = [p[0] for p in points], [p[1] for p in points]
            box = (min(xs), min(ys), max(xs), max(ys))
            data = struct.pack('>h4h', len(rects), *box)
            data += b''.join(struct.pack('>H', 4 * i + 3) for i in range(len(rects))) + struct.pack('>H', 0) + b'\x01' * len(points)
            for values in (xs, ys):
                data += b''.join(struct.pack('>h', b - a) for a, b in zip([0] + values, values))
            glyf += data + b'\0' * (-len(data) % 4)
            boxes.append(box)
            most = max(most, len(rects))
        loca.append(len(glyf))
        hmtx += struct.pack('>Hh', width * unit, 0)
    xmin, ymin = min(b[0] for b in boxes), min(b[1] for b in boxes)
    xmax, ymax = max(b[2] for b in boxes), max(b[3] for b in boxes)
    widest = max(w for _, w in glyphs) * unit
    up, down = 9 * unit, 3 * unit
    codes = [ord(c) for c in chars]
    segments = [(c, c, (i + 1 - c) % 65536) for i, c in enumerate(codes)] + [(65535, 65535, 1)]
    n = len(segments)
    power = 2 ** (n.bit_length() - 1)
    sub = struct.pack('>4H', 2 * n, 2 * power, n.bit_length() - 1, 2 * (n - power))
    sub += b''.join(struct.pack('>H', s[1]) for s in segments) + b'\0\0' + b''.join(struct.pack('>H', s[0]) for s in segments)
    sub += b''.join(struct.pack('>H', s[2]) for s in segments) + b'\0\0' * n
    cmap = struct.pack('>HHHHI', 0, 1, 3, 1, 12) + struct.pack('>HHH', 4, len(sub) + 6, 0) + sub
    names = {1: 'Sticker Pixel', 2: 'Regular', 3: 'Sticker Pixel 1', 4: 'Sticker Pixel', 5: 'Version 1.0', 6: 'StickerPixel-Regular'}
    records, strings = b'', b''
    for key, value in names.items():
        text = value.encode('utf-16-be')
        records += struct.pack('>6H', 3, 1, 1033, key, len(text), len(strings))
        strings += text
    tables = {
        b'OS/2': struct.pack('>HhHHH11h10s4I4sHHHhhhHHIIhhHHH', 4, 600, 400, 5, 0, *[0] * 10, 0, b'\0' * 10, 1, 0, 0, 0, b'NONE', 64,
                             min(codes), max(codes), up, -down, 0, up, down, 1, 0, 5 * unit, 7 * unit, 0, 32, 1),
        b'cmap': cmap, b'glyf': glyf,
        b'head': struct.pack('>IIIIHHQQ4hHHhhh', 0x10000, 0x10000, 0, 0x5F0F3CF5, 3, 8 * unit, 0, 0, xmin, ymin, xmax, ymax, 0, 8, 2, 1, 0),
        b'hhea': struct.pack('>I3hH11hH', 0x10000, up, -down, 0, widest, 0, 0, xmax, 1, *[0] * 7, len(glyphs)),
        b'hmtx': hmtx, b'loca': b''.join(struct.pack('>I', v) for v in loca),
        b'maxp': struct.pack('>IH13H', 0x10000, len(glyphs), 4 * most, most, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0),
        b'name': struct.pack('>3H', 0, len(names), 6 + 12 * len(names)) + records + strings,
        b'post': struct.pack('>IIhhIIIII', 0x30000, 0, 0, 0, 0, 0, 0, 0, 0),
    }
    check = lambda d: sum(struct.unpack(f'>{(len(d) + 3) // 4}I', d + b'\0' * (-len(d) % 4))) % 2 ** 32
    count = len(tables)
    power = 2 ** (count.bit_length() - 1)
    head = struct.pack('>I4H', 0x10000, count, 16 * power, count.bit_length() - 1, 16 * (count - power))
    offset, body = 12 + 16 * count, b''
    for tag, data in sorted(tables.items()):
        head += struct.pack('>4s3I', tag, check(data), offset + len(body), len(data))
        body += data + b'\0' * (-len(data) % 4)
    path.write_bytes(head + body)


# ---- icons: 16 x 16, "#" is ink ----
ICONS = {
    'glass': '''
................
..############..
..#..........#..
..#..........#..
..##########.#..
...#........#...
...#.##.....#...
...#........#...
...#....##..#...
...#........#...
....#......#....
....#.##...#....
....#......#....
....#......#....
....########....
................''',
    'bed': '''
................
................
.#..............
.#..............
.#..............
.#.####.........
.#.#..########..
.#.#..#.......#.
.#.####.......#.
.##############.
.#............#.
.#............#.
.##############.
.#............#.
.#............#.
................''',
    'floss': '''
................
...###....###...
..#...####...#..
.#............#.
.#............#.
.#..#.........#.
.#..#.........#.
..#..........#..
..#..........#..
..#....##....#..
..#...#..#...#..
...#..#..#..#...
...#..#..#..#...
...#.#....#.#...
....##....##....
................''',
    'book': '''
................
................
.######..######.
.#.....##.....#.
.#.....##.....#.
.#.###.##.###.#.
.#.....##.....#.
.#.###.##.###.#.
.#.....##.....#.
.#.###.##.###.#.
.#.....##.....#.
.#.....##.....#.
.######..######.
.......##.......
................
................''',
    'no-phone': '''
.#..............
..#.########....
...#........#...
...##.......#...
...#.#......#...
...#..#.....#...
...#...#....#...
...#....#...#...
...#.....#..#...
...#......#.#...
...#.......##...
...#........#...
...#...##...##..
...#........#.#.
....########...#
................''',
    'pencil': '''
................
...........##...
..........#..#..
.........#....#.
........#.#..#..
.......#...##...
......#....#....
.....#....#.....
....#....#......
...#....#.......
..##...#........
..#.#.#.........
..#..#..........
..###...........
................
................''',
    'plate': '''
................
.#.#.#....###...
.#.#.#...#..#...
.#.#.#...#..#...
.#.#.#...#..#...
.#####...#..#...
...#.....#..#...
...#.....#..#...
...#.....####...
...#........#...
...#........#...
...#........#...
...#........#...
...#........#...
...#........#...
................''',
    'walk': '''
................
.......##.......
......#..#......
.......##.......
......###.......
.....#.##.......
....#..##.#.....
....#..##..##...
....#..##.......
.......##.......
......#..#......
.....#...#......
.....#....#.....
....#.....#.....
...##.....##....
................''',
    'dishwasher-in': '''
.......#........
.......#........
.....#.#.#......
......###.......
.......#........
.##....#.....##.
.#............#.
.##############.
.#............#.
.#...######...#.
.#..#......#..#.
.#..#.####.#..#.
.#..#......#..#.
.#...######...#.
.##############.
................''',
    'spray': '''
................
...#######......
...#.....##.#.#.
...#.....##.....
...#######..#.#.
.....#..#.......
.....#...#......
....######......
...#......#.....
..#........#....
..#.######.#....
..#.#....#.#....
..#.######.#....
..#........#....
..##########....
................''',
}


def png(path, pixels, size=16):
    """pixels: {(x, y): 0 black / 255 white}; everything else is transparent."""
    rows = b''.join(b'\0' + b''.join(bytes((pixels[x, y], 255)) if (x, y) in pixels else b'\0\0' for x in range(size)) for y in range(size))
    chunk = lambda tag, data: struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))
    path.write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>2I5B', size, size, 8, 4, 0, 0, 0))
                     + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b''))


def stickers():
    inside = {(x, y) for x in range(16) for y in range(16) if (x - 7.5) ** 2 + (y - 7.5) ** 2 < 61}
    edge = {(x, y) for x, y in inside if not {(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)} <= inside}
    cross = {(x, y) for x in range(5, 11) for y in range(5, 11) if x == y or x + y == 15}
    dashes = {(x, y) for x, y in edge if (x if y in (0, 15) or abs(y - 7.5) > abs(x - 7.5) else y) % 3 != 1}
    white = dict.fromkeys(inside, 255)
    letter = {(x, y) for x in range(4, 12) for y in range(3, 13)}
    return {
        'slot': {**white, **dict.fromkeys(dashes, 0)},
        'slot-off': {**white, **dict.fromkeys(dashes | cross, 0)},
        'sticker-0': dict.fromkeys(inside, 0),
        'sticker-1': {**white, **dict.fromkeys({(x, y) for x, y in inside - letter if (x + y) % 2}, 0), **dict.fromkeys(edge, 0)},
    }


if __name__ == '__main__':
    font(ROOT / 'fonts/Pixel.ttf')
    for name, drawing in ICONS.items():
        rows = drawing.strip('\n').split('\n')
        assert len(rows) == 16 and all(len(r) == 16 for r in rows), (name, [len(r) for r in rows])
        png(ROOT / f'pixels/{name}.png', {(x, y): 0 for y, r in enumerate(rows) for x, c in enumerate(r) if c == '#'})
    for name, pixels in stickers().items():
        png(ROOT / f'pixels/{name}.png', pixels)
