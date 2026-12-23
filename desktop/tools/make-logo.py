#!/usr/bin/env python3
"""Scenarist vector logo (v2.2.0, Fredy chose flat film-strip S concept).

Hand-authored geometry: a flat geometric S drawn as a film-strip ribbon
(cubic centerline, constant ribbon width, butt caps) with perforation
holes along one long edge. Burnt orange #E86A10 on charcoal #1B1B1E
rounded square. This script writes the master SVGs (primary, transparent,
mono) and renders every raster size/container from the SAME geometry at
4x supersampling, so PNG/ICO/ICNS match the vector.

The old raster logo is preserved as assets/logo-legacy-raster.png.
Re-run: python3 desktop/tools/make-logo.py
"""
import io
import math
import struct
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
DESKTOP = ROOT / 'desktop'
ASSETS = DESKTOP / 'app' / 'assets'
MOBILE = DESKTOP / 'mobile'
TAURI = DESKTOP / 'src-tauri' / 'icons'

ORANGE = '#E86A10'
CHARCOAL = '#1B1B1E'
# Cubic centerline segments (1024 viewBox), ribbon width 158.
SEGS = [((700, 330), (620, 235), (465, 210), (395, 285)),
        ((395, 285), (325, 360), (345, 458), (448, 502)),
        ((448, 502), (548, 545), (662, 568), (674, 668)),
        ((674, 668), (686, 772), (558, 838), (444, 822)),
        ((444, 822), (358, 810), (302, 758), (292, 688))]
WIDTH = 158
PERF_W, PERF_H, PERF_R = 52, 40, 9


def cubic(p, t):
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = p
    u = 1 - t
    return (u**3 * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t**3 * x3,
            u**3 * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t**3 * y3)


def centerline(n=300):
    pts = []
    for p in SEGS:
        for i in range(n // len(SEGS)):
            pts.append(cubic(p, i / (n // len(SEGS))))
    pts.append(SEGS[-1][3])
    return pts


def perforations():
    """(cx, cy, angle_deg) along the right long edge of the ribbon."""
    pts = centerline()
    out = []
    # arc-length sampling, skip near the butt caps
    dist = [0.0]
    for a, b in zip(pts, pts[1:]):
        dist.append(dist[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    total = dist[-1]
    d = 120.0
    while d < total - 110:
        i = next(k for k, v in enumerate(dist) if v >= d)
        x, y = pts[i]
        x2, y2 = pts[min(i + 4, len(pts) - 1)]
        ang = math.atan2(y2 - y, x2 - x)
        nx, ny = math.sin(ang), -math.cos(ang)  # right of travel
        off = WIDTH / 2 - 36
        out.append((x + nx * off, y + ny * off, math.degrees(ang)))
        d += 118.0
    return out


def path_d():
    d = f'M{SEGS[0][0][0]} {SEGS[0][0][1]}'
    for _, c1, c2, end in SEGS:
        d += f' C{c1[0]} {c1[1]} {c2[0]} {c2[1]} {end[0]} {end[1]}'
    return d


def svg(variant):
    perfs = '\n'.join(
        f'      <rect x="{-PERF_W/2}" y="{-PERF_H/2}" width="{PERF_W}" '
        f'height="{PERF_H}" rx="{PERF_R}" fill="#000" '
        f'transform="translate({cx:.1f} {cy:.1f}) rotate({a:.1f})"/>'
        for cx, cy, a in perforations())
    ribbon = (f'<path d="{path_d()}" fill="none" stroke="#fff" '
              f'stroke-width="{WIDTH}" stroke-linecap="butt"/>')
    if variant == 'primary':
        bg = f'  <rect x="32" y="32" width="960" height="960" rx="220" fill="{CHARCOAL}"/>\n'
        fill = ORANGE
    elif variant == 'transparent':
        bg, fill = '', ORANGE
    else:  # mono: single ink, holes are true cutouts via mask
        bg, fill = '', CHARCOAL
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<!-- Scenarist logo: flat film-strip S, hand-authored vector (v2.2.0). -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" role="img" aria-label="Scenarist">
  <defs>
    <mask id="ribbon" maskUnits="userSpaceOnUse">
      {ribbon}
{perfs}
    </mask>
  </defs>
{bg}  <rect x="0" y="0" width="1024" height="1024" fill="{fill}" mask="url(#ribbon)"/>
</svg>
'''


def render(size, variant='primary', ss=4):
    """Rasterize the same geometry (supersampled polygon ribbon)."""
    S = size * ss
    k = S / 1024
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if variant == 'primary':
        d.rounded_rectangle([32 * k, 32 * k, 992 * k, 992 * k],
                            radius=220 * k, fill=(27, 27, 30, 255))
    pts = centerline(600)
    left, right = [], []
    for i, (x, y) in enumerate(pts):
        x2, y2 = pts[min(i + 3, len(pts) - 1)]
        x0, y0 = pts[max(i - 3, 0)]
        ang = math.atan2(y2 - y0, x2 - x0)
        nx, ny = math.sin(ang), -math.cos(ang)
        left.append(((x - nx * WIDTH / 2) * k, (y - ny * WIDTH / 2) * k))
        right.append(((x + nx * WIDTH / 2) * k, (y + ny * WIDTH / 2) * k))
    mask = Image.new('L', (S, S), 0)
    md = ImageDraw.Draw(mask)
    md.polygon(left + right[::-1], fill=255)
    for cx, cy, a in perforations():
        rad = math.radians(a)
        corners = []
        for dx, dy in [(-PERF_W/2, -PERF_H/2), (PERF_W/2, -PERF_H/2),
                       (PERF_W/2, PERF_H/2), (-PERF_W/2, PERF_H/2)]:
            corners.append(((cx + dx * math.cos(rad) - dy * math.sin(rad)) * k,
                            (cy + dx * math.sin(rad) + dy * math.cos(rad)) * k))
        md.polygon(corners, fill=0)
    fill = (232, 106, 16, 255) if variant != 'mono' else (27, 27, 30, 255)
    ribbon = Image.new('RGBA', (S, S), fill)
    im.paste(ribbon, (0, 0), mask)
    return im.resize((size, size), Image.LANCZOS)


def png_bytes(im):
    buf = io.BytesIO()
    im.save(buf, 'PNG')
    return buf.getvalue()


def write_icns(path, master):
    entries = [(b'icp4', 16), (b'icp5', 32), (b'icp6', 64), (b'ic07', 128),
               (b'ic08', 256), (b'ic09', 512), (b'ic10', 1024),
               (b'ic11', 32), (b'ic12', 64), (b'ic13', 256), (b'ic14', 512)]
    body = b''
    for typ, size in entries:
        data = png_bytes(master.resize((size, size), Image.LANCZOS))
        body += typ + struct.pack('>I', len(data) + 8) + data
    path.write_bytes(b'icns' + struct.pack('>I', len(body) + 8) + body)


def main():
    ASSETS.mkdir(parents=True, exist_ok=True)
    (MOBILE / 'icons').mkdir(parents=True, exist_ok=True)
    TAURI.mkdir(parents=True, exist_ok=True)
    # preserve the old raster logo once, as legacy
    legacy = ASSETS / 'logo-legacy-raster.png'
    if not legacy.exists() and (ASSETS / 'logo.png').exists():
        legacy.write_bytes((ASSETS / 'logo.png').read_bytes())
    (ASSETS / 'logo.svg').write_text(svg('primary'))
    (ASSETS / 'logo-transparent.svg').write_text(svg('transparent'))
    (ASSETS / 'logo-mono.svg').write_text(svg('mono'))
    master = render(1024)
    for size in (16, 32, 48, 64, 128, 192, 256, 512, 1024):
        master.resize((size, size), Image.LANCZOS).save(ASSETS / f'icon-{size}.png')
    master.resize((512, 512), Image.LANCZOS).save(ASSETS / 'logo.png')
    render(512, 'mono').save(ASSETS / 'logo-mono.png')
    render(512, 'transparent').save(ASSETS / 'logo-transparent.png')
    master.resize((512, 512), Image.LANCZOS).save(DESKTOP / 'app' / 'icon.png')
    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64),
                 (128, 128), (256, 256)]
    master.resize((256, 256), Image.LANCZOS).save(ASSETS / 'favicon.ico', sizes=ico_sizes)
    master.resize((256, 256), Image.LANCZOS).save(DESKTOP / 'scenarist.ico', sizes=ico_sizes)
    write_icns(ASSETS / 'icon.icns', master)
    master.resize((32, 32), Image.LANCZOS).save(TAURI / '32x32.png')
    master.resize((128, 128), Image.LANCZOS).save(TAURI / '128x128.png')
    master.resize((256, 256), Image.LANCZOS).save(TAURI / '128x128@2x.png')
    master.resize((256, 256), Image.LANCZOS).save(TAURI / 'icon.ico', sizes=ico_sizes)
    write_icns(TAURI / 'icon.icns', master)
    master.resize((192, 192), Image.LANCZOS).save(MOBILE / 'icons' / 'icon-192.png')
    master.resize((512, 512), Image.LANCZOS).save(MOBILE / 'icons' / 'icon-512.png')
    canvas = Image.new('RGBA', (512, 512), (27, 27, 30, 255))
    inner = master.resize((410, 410), Image.LANCZOS)
    canvas.alpha_composite(inner, (51, 51))
    canvas.save(MOBILE / 'icons' / 'icon-maskable-512.png')
    print('vector logo assets regenerated (SVG primary + rasters)')


if __name__ == '__main__':
    main()
