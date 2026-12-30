"""Draws openfoh.svg's shapes again as openfoh.png and as openfoh.res, the icon that build.rs puts in the Windows program.
Only needed after changing the logo (also change it in ui/index.html): pip install pillow, then python logo/make.py"""
import io, struct
from pathlib import Path
from PIL import Image, ImageDraw

def draw(size):
    k = size * 8 / 16
    big = Image.new('RGBA', (size * 8, size * 8))
    d = ImageDraw.Draw(big)
    box = lambda x0, y0, x1, y1: (round(x0 * k), round(y0 * k), round(x1 * k) - 1, round(y1 * k) - 1)
    d.rounded_rectangle(box(0, 0, 16, 16), 3 * k, '#15171a')
    for x in (4, 8, 12): d.rectangle(box(x - .5, 2, x + .5, 14), '#666')
    for x, y in ((2, 10), (6, 5), (10, 8)): d.rectangle(box(x, y - 1.25, x + 4, y + 1.25), '#ff9f1c')
    out = io.BytesIO()
    big.resize((size, size), Image.LANCZOS).save(out, 'PNG')
    return out.getvalue()

def entry(kind, name, data):
    """One resource: its header, then its data, filled up to 4 bytes."""
    return struct.pack('<IIHHHHIHHII', len(data), 32, 0xffff, kind, 0xffff, name, 0, 0x1010, 0x409, 0, 0) + data + bytes(-len(data) % 4)

here = Path(__file__).parent
(here / 'openfoh.png').write_bytes(draw(512))
sizes = [16, 24, 32, 48, 64, 256]
icons = [draw(s) for s in sizes]
group = struct.pack('<HHH', 0, 1, len(sizes)) + b''.join(struct.pack('<BBBBHHIH', s % 256, s % 256, 0, 0, 1, 32, len(i), n) for n, (s, i) in enumerate(zip(sizes, icons), 1))
(here / 'openfoh.res').write_bytes(struct.pack('<IIHHHHIHHII', 0, 32, 0xffff, 0, 0xffff, 0, 0, 0, 0, 0, 0) + b''.join(entry(3, n, i) for n, i in enumerate(icons, 1)) + entry(14, 1, group))
