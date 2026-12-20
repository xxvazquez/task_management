#!/usr/bin/env python3
"""Builds icons.svg, the one file that holds every icon, twice: as lines (name) and as pixels (px-name).

  python3 tools/make_icons.py TABLER_FOLDER

TABLER_FOLDER is "icons/outline" of the @tabler/icons package. To add an icon, add its name to TABLER
or draw it in OWN (24 x 24 grid), then run this again. Needs Google Chrome.
"""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from make_pixels import CREATURES, ICONS as DRAWN

ROOT = Path(__file__).resolve().parent.parent
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

# our name: name in the Tabler set
TABLER = dict(pair.split(':') if ':' in pair else (pair, pair) for pair in '''
basin:wash-hand basket bath bed bin:trash bolt bone book bottle bowl bricks:wall bulb:bulb cake calendar candle car
chair:armchair-2 chat:message clock coffee desk drop:droplet dumbbell:barbell duster:feather egg filter fish floss:dental
flower fridge gift grill:grill handle:door heart hexagon hoover:vacuum-cleaner hot-drink:mug house:home key language leaf
lotus:yoga magnet mail microwave money:cash moon music no-phone:device-mobile-off no-screen:device-desktop-off oven:cooker
paw pencil person:user phone pill pillow plant plate:tools-kitchen-2 recycle run shirt shopping:shopping-bag sofa soup
spray star stopwatch stretch:stretching sun vent:air-conditioning walk wheat wind window'''.split())

MACHINE = '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 8h16M7.500 5.500h.01"/>'
OWN = {
    'broom': '<path d="M19 3l-8 9M8 11l5 4-2 6H4zM7 21l1.500-4"/>',
    'bubbles': '<circle cx="9" cy="14" r="6"/><circle cx="18" cy="6" r="3"/><circle cx="19" cy="17" r="1.500"/>',
    'cloth': '<path d="M4 5h16v9l-5 5H4zM20 14h-5v5M8 9h5"/>',
    'cupboard': '<path d="M4 3h16v16H4zM12 3v16M6 19v2M18 19v2M10 10v2M14 10v2"/>',
    'dishwasher': MACHINE + '<circle cx="12" cy="14.500" r="3.500"/><path d="M12 13v3"/>',
    'dishwasher-in': '<path d="M4 10h16v11H4zM12 2v5M9.500 5L12 7.500 14.500 5M7 14v3M12 14v3M17 14v3"/>',
    'dishwasher-out': '<path d="M4 10h16v11H4zM12 7.500v-5M9.500 5L12 2.500 14.500 5M7 14v3M12 14v3M17 14v3"/>',
    'drain': '<circle cx="12" cy="12" r="9"/><path d="M9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01"/>',
    'dryer': MACHINE + '<circle cx="12" cy="14.500" r="4"/><path d="M10 14.500q1-1.500 2 0t2 0"/>',
    'duvet': '<path d="M3 6h18v13H3zM3 11h18M9 11v8M15 11v8"/>',
    'glass': '<path d="M5 3h14l-2 18H7zM6 10h12"/>',
    'jar': '<path d="M7 3h10v4H7zM6 7h12v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2zM6 12h12"/>',
    'mat': '<path d="M3 7h18v10H3zM6 10h12v4H6zM3 17v3M9 17v3M15 17v3M21 17v3"/>',
    'mattress': '<path d="M3 9h18v8H3zM3 13h18M7 9v4M12 9v4M17 9v4"/>',
    'mirror': '<ellipse cx="12" cy="9" rx="6" ry="7"/><path d="M12 16v5M8 21h8M10 8l3-3"/>',
    'mop': '<path d="M12 3v9M7 12h10v3H7zM7 15l-2 6M10.500 15L10 21M13.500 15l.5 6M17 15l2 6"/>',
    'pot': '<path d="M5 9h14v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM2 12h3M19 12h3M4 9h16M12 9V6h-2"/>',
    'radiator': '<path d="M4 8h16v10H4zM8 8v10M12 8v10M16 8v10M6 18v3M18 18v3M9 2v3M15 2v3"/>',
    'seal': '<rect x="3" y="3" width="18" height="18" rx="4"/><rect x="7" y="7" width="10" height="10" rx="2"/>',
    'shirt-dark': '<path fill="currentColor" d="M15 4l6 2v5h-3v8a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-8H3V6l6-2a3 3 0 0 0 6 0"/>',
    'shower': '<path d="M5 21V6a3 3 0 0 1 6 0v1M7 11a4 4 0 0 1 8 0zM8 15v1M11 15v1M14 15v1M8 19v1M11 19v1M14 19v1"/>',
    'sink': '<path d="M3 12h18v3a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM12 12V6a2 2 0 0 1 4 0v1M9 12V9"/>',
    'sponge': '<rect x="3" y="8" width="18" height="10" rx="2"/><path d="M3 14h18M7 11h.01M12 11h.01M17 11h.01"/>',
    'tablet': '<circle cx="12" cy="12" r="9"/><path d="M6 18L18 6"/>',
    'toilet': '<path d="M5 3h5v9H5zM5 12h14a6 6 0 0 1-6 6H9a4 4 0 0 1-4-4zM9 18v3h6v-3"/>',
    'tongue': '<path d="M3 8q9 5 18 0M7 10v5a5 5 0 0 0 10 0v-5M12 11v4"/>',
    'towel': '<path d="M3 4h18M6 4v16h12V4M6 15h12M6 17.500h12"/>',
    'tube': '<path d="M6 3h12l-2 13H8zM9 16v4h6v-4M10 8h4"/>',
    'washing-machine': MACHINE + '<circle cx="12" cy="14.500" r="4"/>',
}


def lines(folder):
    icons = dict(OWN)
    for name, source in TABLER.items():
        svg = (folder / f'{source}.svg').read_text()
        body = re.search(r'<svg[^>]*>(.*)</svg>', svg, re.S).group(1)
        icons[name] = ''.join(line.strip() for line in body.splitlines()).replace(' />', '/>')
    return icons


def pixels(icons):
    """Draws every icon on a 16 x 16 canvas in Chrome and keeps the dark pixels."""
    page = '''<script type=module>const I=%s,out={};for(const [n,b] of Object.entries(I)){const i=new Image();
i.src='data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
 stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(-.75 -.75) scale(1.0625)">${b}</g></svg>`);
await i.decode();const c=new OffscreenCanvas(16,16).getContext('2d');c.drawImage(i,0,0);const d=c.getImageData(0,0,16,16).data;
out[n]=Array.from({length:16},(_,y)=>Array.from({length:16},(_,x)=>d[(y*16+x)*4+3]>112?'#':'.').join(''))}
document.body.textContent=JSON.stringify(out)</script><body>''' % json.dumps(icons)
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / 'page.html').write_text(page)
        html = subprocess.run([CHROME, '--headless=new', f'--user-data-dir={tmp}/profile', '--virtual-time-budget=20000', '--dump-dom',
                               f'file://{tmp}/page.html'], capture_output=True, text=True, check=True).stdout
    drawn = json.loads(re.search(r'<body>(\{.*\})', html, re.S).group(1))
    drawn.update({name: rows.strip('\n').split('\n') for name, rows in DRAWN.items()})
    return drawn


def runs(rows):
    """Rows of pixels -> one path."""
    return ''.join(f'M{m.start()} {y}h{len(m.group())}v1h-{len(m.group())}z' for y, row in enumerate(rows) for m in re.finditer('#+', row))


if __name__ == '__main__':
    icons = dict(sorted(lines(Path(sys.argv[1])).items()))
    small = pixels(icons)
    out = ['<svg xmlns="http://www.w3.org/2000/svg">']
    for name, body in icons.items():
        out.append(f'<symbol id="{name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.600" '
                   f'stroke-linecap="round" stroke-linejoin="round">{body}</symbol>')
        out.append(f'<symbol id="px-{name}" viewBox="0 0 16 16" fill="currentColor" shape-rendering="crispEdges"><path d="{runs(small[name])}"/></symbol>')
    for name, drawing in CREATURES.items():
        path = runs(drawing.strip('\n').split('\n'))
        for prefix in ('', 'px-'):
            out.append(f'<symbol class="creature" id="{prefix}{name}" viewBox="0 0 16 16" fill="currentColor" shape-rendering="crispEdges"><path d="{path}"/></symbol>')
    (ROOT / 'icons.svg').write_text('\n'.join(out) + '\n</svg>\n')
    print(len(icons), 'icons:', ' '.join(icons))
