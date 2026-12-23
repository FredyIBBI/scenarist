#!/usr/bin/env python3
"""Regenerate the NSIS MUI installer bitmaps from the exact first logo.

Fredy's rule: use the first logo image itself, never redraw it. This
script only resizes/composites desktop/app/assets/logo.png (the orange
film-strip S) onto an original dark panel with the word "Scenarist"
and the app's Write / Plan / Produce / Analyze workflow line. The
dark-panel + orange-accent layout is generic professional-tool
branding; no third-party artwork, logos or trade dress are copied.

Outputs (NSIS MUI2 bitmap sizes, 24-bit BMP):
  desktop/installer-assets/welcome.bmp   164x314  (welcome/finish)
  desktop/installer-assets/header.bmp    150x57   (page header)

Background and accent colours are sampled from logo.png itself.
Re-run: python3 desktop/tools/make-installer-assets.py
"""
from collections import Counter
import json, sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

DESKTOP = Path(__file__).resolve().parents[1]
LOGO = DESKTOP / 'app' / 'assets' / 'logo.png'
OUT_DIR = DESKTOP / 'installer-assets'
SS = 4  # supersample factor for smooth text, downscaled at the end

FONT_CANDIDATES = {
    'bold': [
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
    ],
    'regular': [
        '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
        '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
    ],
}


def font(kind: str, size: int) -> ImageFont.FreeTypeFont:
    for path in FONT_CANDIDATES[kind]:
        if Path(path).exists():
            return ImageFont.truetype(path, size * SS)
    return ImageFont.load_default(size=size * SS)


def sample_colours(logo: Image.Image):
    """Near-black panel colour + dominant orange, taken from the logo."""
    bg = logo.getpixel((logo.width // 2, max(2, logo.height // 25)))[:3]
    oranges = Counter(
        p[:3] for p in logo.getdata()
        if p[3] > 200 and p[0] > 150 and 50 < p[1] < 180 and p[2] < 100)
    accent = oranges.most_common(1)[0][0] if oranges else (254, 140, 44)
    return bg, accent


def panel(w: int, h: int, bg, accent, glow: int = 14) -> Image.Image:
    """Vertical dark gradient with a soft accent glow near the top."""
    top = bg
    bottom = tuple(min(255, c + 14) for c in bg)
    img = Image.new('RGB', (w * SS, h * SS), top)
    draw = ImageDraw.Draw(img, 'RGBA')
    for y in range(h * SS):
        t = y / max(1, h * SS - 1)
        draw.line([(0, y), (w * SS, y)],
                  fill=tuple(round(top[i] + (bottom[i] - top[i]) * t)
                             for i in range(3)))
    # Subtle radial glow behind where the logo will sit.
    cx, cy, r = w * SS // 2, int(h * SS * 0.30), int(w * SS * 0.62)
    for i in range(r, 0, -SS):
        alpha = round(glow * (1 - i / r))
        draw.ellipse([cx - i, cy - i, cx + i, cy + i],
                     fill=accent + (alpha,))
    return img


def paste_logo(img: Image.Image, logo: Image.Image,
               cx: int, cy: int, size: int) -> None:
    """Composite the exact logo (resized only) centred at (cx, cy)."""
    mark = logo.resize((size * SS, size * SS), Image.LANCZOS)
    img.paste(mark, (cx * SS - size * SS // 2, cy * SS - size * SS // 2),
              mark)


def centred(draw, cx, y, text, fnt, fill, tracking=0):
    if tracking:
        widths = [draw.textlength(ch, font=fnt) for ch in text]
        total = sum(widths) + tracking * SS * (len(text) - 1)
        x = cx * SS - total / 2
        for ch, wch in zip(text, widths):
            draw.text((x, y * SS), ch, font=fnt, fill=fill)
            x += wch + tracking * SS
    else:
        draw.text((cx * SS, y * SS), text, font=fnt, fill=fill,
                  anchor='ma')


def fit_font(draw, kind, text, start, max_width):
    size = start
    while size > 8 and draw.textlength(text, font=font(kind, size)) \
            > max_width * SS:
        size -= 1
    return font(kind, size)


def app_version() -> str:
    if len(sys.argv) > 1:
        return sys.argv[1]
    pkg = DESKTOP / 'app' / 'package.json'
    return json.loads(pkg.read_text())['version']


def welcome(logo, bg, accent, version) -> Image.Image:
    w, h = 164, 314
    img = panel(w, h, bg, accent)
    draw = ImageDraw.Draw(img)
    white, grey = (245, 245, 247), (168, 168, 176)

    paste_logo(img, logo, w // 2, 82, 118)
    centred(draw, w // 2, 150, 'Scenarist',
            fit_font(draw, 'bold', 'Scenarist', 27, w - 40), white)
    # Accent rule under the wordmark.
    draw.rectangle([(w // 2 - 18) * SS, 190 * SS,
                    (w // 2 + 18) * SS, 193 * SS], fill=accent)
    centred(draw, w // 2, 202, 'Screenwriting &', font('regular', 11), grey)
    centred(draw, w // 2, 217, 'pre-production', font('regular', 11), grey)
    # The app's own workflow, as a quiet footer line.
    centred(draw, w // 2, 252, 'WRITE · PLAN', font('bold', 9), accent,
            tracking=1)
    centred(draw, w // 2, 266, 'PRODUCE · ANALYZE', font('bold', 9), accent,
            tracking=1)
    # Film-strip perforations down both edges.
    for y in range(10, h - 14, 22):
        for x in (3, w - 9):
            draw.rounded_rectangle([x * SS, y * SS, (x + 6) * SS,
                                    (y + 11) * SS], radius=2 * SS,
                                   fill=(72, 72, 80))
    # Version pill.
    label = f'Version {version}'
    tw = draw.textlength(label, font=font('bold', 9)) / SS
    draw.rounded_rectangle([(w // 2 - tw / 2 - 10) * SS, 286 * SS,
                            (w // 2 + tw / 2 + 10) * SS, 304 * SS],
                           radius=9 * SS, outline=accent, width=SS)
    centred(draw, w // 2, 289, label, font('bold', 9), white)
    draw.rectangle([0, (h - 4) * SS, w * SS, h * SS], fill=accent)
    return img.resize((w, h), Image.LANCZOS)


def header(logo, bg, accent) -> Image.Image:
    w, h = 150, 57
    img = panel(w, h, bg, accent, glow=0)
    draw = ImageDraw.Draw(img)
    white = (245, 245, 247)

    paste_logo(img, logo, 29, h // 2, 46)
    draw.text((58 * SS, 12 * SS), 'Scenarist',
              font=fit_font(draw, 'bold', 'Scenarist', 16, w - 64),
              fill=white, anchor='la')
    draw.rectangle([59 * SS, 36 * SS, 83 * SS, 38 * SS], fill=accent)
    draw.text((59 * SS, 41 * SS), 'SETUP', font=font('bold', 8),
              fill=accent, anchor='la')
    return img.resize((w, h), Image.LANCZOS)


def main() -> None:
    logo = Image.open(LOGO).convert('RGBA')
    bg, accent = sample_colours(logo)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    version = app_version()
    for name, img in (('welcome.bmp', welcome(logo, bg, accent, version)),
                      ('header.bmp', header(logo, bg, accent))):
        path = OUT_DIR / name
        img.convert('RGB').save(path, 'BMP')  # 24-bit BMP for NSIS MUI
        print(f'{path}: {img.width}x{img.height} '
              f'({path.stat().st_size} bytes)')
    print(f'version {version}; logo {LOGO} ({logo.width}x{logo.height}) composited as-is; '
          f'panel bg={bg} accent={accent} sampled from it')


if __name__ == '__main__':
    main()
