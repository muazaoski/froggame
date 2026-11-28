"""Draw the Unfrog City app icons (street-art style frog face).

Writes public/icons/: icon-192.png, icon-512.png, icon-maskable-512.png,
apple-touch-icon.png (180). Run:  python scripts/make-icons.py
"""
from pathlib import Path
from PIL import Image, ImageDraw

INK = (21, 19, 28)
SUN = (255, 210, 63)
CORAL = (255, 122, 107)
GREEN = (69, 196, 96)
GREEN_DARK = (40, 150, 72)
WHITE = (255, 253, 246)
PINK = (255, 143, 196)

OUT = Path(__file__).resolve().parent.parent / 'public' / 'icons'


def frog(size, safe=1.0, rounded=True, bg=SUN):
    """Render at 4x then downsample for clean edges. `safe` shrinks the
    artwork toward the centre (maskable icons need an 80% safe zone)."""
    S = size * 4
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    lw = round(S * .035)
    if rounded:
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=round(S * .22), fill=bg)
    else:
        d.rectangle([0, 0, S, S], fill=bg)
    # sunburst stripes behind the frog
    cx, cy = S / 2, S * .56
    import math
    for k in range(12):
        a0 = k * math.pi / 6
        a1 = a0 + math.pi / 12
        r = S * 1.2
        d.polygon([(cx, cy), (cx + math.cos(a0) * r, cy + math.sin(a0) * r), (cx + math.cos(a1) * r, cy + math.sin(a1) * r)], fill=(255, 196, 40))
    if rounded:  # clip the burst back to the rounded square
        mask = Image.new('L', (S, S), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=round(S * .22), fill=255)
        im.putalpha(mask)
        d = ImageDraw.Draw(im)

    def P(x, y):  # artwork coords (0..1) -> pixels, scaled by `safe`
        return (S / 2 + (x - .5) * S * safe, S / 2 + (y - .5) * S * safe)

    def ellipse(x0, y0, x1, y1, fill, outline=True, w=None):
        a, b = P(x0, y0), P(x1, y1)
        d.ellipse([a, b], fill=fill, outline=INK if outline else None, width=(w or lw) if outline else 0)

    # hard offset shadow, then the head
    off = .025
    ellipse(.14 + off, .34 + off, .86 + off, .86 + off, INK, outline=False)
    ellipse(.14, .34, .86, .86, GREEN)
    # cel highlight on the head (light from top-left)
    ellipse(.24, .42, .5, .56, (120, 222, 140), outline=False)
    # eyes: green bulbs with big whites and a sparkle
    for ex in (.30, .70):
        ellipse(ex - .15 + off, .2 + off, ex + .15 + off, .5 + off, INK, outline=False)
        ellipse(ex - .15, .2, ex + .15, .5, GREEN)
        ellipse(ex - .085, .265, ex + .085, .435, WHITE, w=round(lw * .5))
        ellipse(ex - .035, .305, ex + .045, .395, INK, outline=False)
        ellipse(ex - .01, .315, ex + .02, .345, WHITE, outline=False)
    # cheeks
    for cxx in (.27, .73):
        ellipse(cxx - .06, .63, cxx + .06, .7, PINK, outline=False)
    # smile
    a, b = P(.33, .5), P(.67, .74)
    d.arc([a, b], 20, 160, fill=INK, width=lw)
    return im.resize((size, size), Image.LANCZOS)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    frog(192).save(OUT / 'icon-192.png')
    frog(512).save(OUT / 'icon-512.png')
    # Maskable: full-bleed background, artwork inside the 80% safe zone.
    frog(512, safe=.78, rounded=False).save(OUT / 'icon-maskable-512.png')
    # iOS applies its own rounding and dislikes transparency.
    frog(180, safe=.9, rounded=False).convert('RGB').save(OUT / 'apple-touch-icon.png')
    print('icons written to', OUT)


if __name__ == '__main__':
    main()
