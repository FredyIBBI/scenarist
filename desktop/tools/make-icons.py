#!/usr/bin/env python3
"""Regenerate every Scenarist icon from Fredy's FIRST logo image itself.

Final decision (Fredy): "Vreau pur si simplu primul logo, nu-l recrea" --
use the first logo image, do not recreate/redraw it. The source artwork
(curling orange film-strip S on a near-black rounded square) is therefore
the master; this script only:
  1. converts WebP -> PNG,
  2. cleans the white corner artifacts OUTSIDE the rounded square to
     transparent (flood fill from the corners through light pixels only;
     the near-black square and the orange S are untouched),
  3. resizes (Lanczos) for each icon size / container (.ico/.icns/PWA),
  4. derives the mono variant as a plain grayscale of the same image,
  5. pads the maskable PWA icon with the sampled near-black background
     colour so platform masks do not crop the S.
No redrawing, no vector recreation, no shape/colour change to the S.

Source: ~/workspace/imagine_media/media-generation-scenarist-logo-
        filmstrip-s-0-972730fb-13e5-4b4d-9049-ee8bb5953278.webp
Re-run: python3 desktop/tools/make-icons.py [path-to-source.webp]
"""
import io
import struct
import sys
from collections import deque
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]          # screenwriting-app/
DESKTOP = ROOT / 'desktop'
ASSETS = DESKTOP / 'app' / 'assets'
MOBILE = DESKTOP / 'mobile'
TAURI = DESKTOP / 'src-tauri' / 'icons'
DEFAULT_SOURCE = (Path.home() / 'workspace' / 'imagine_media' /
                  'media-generation-scenarist-logo-filmstrip-s-0-'
                  '972730fb-13e5-4b4d-9049-ee8bb5953278.webp')


def load_master(source: Path) -> Image.Image:
    """WebP -> RGBA PNG master with white corners made transparent."""
    im = Image.open(source).convert('RGBA')
    w, h = im.size
    px = im.load()

    def luminance(x, y):
        r, g, b, _a = px[x, y]
        return 0.2126 * r + 0.7152 * g + 0.0722 * b

    # Flood fill from the four corners through light pixels only. The
    # white corner artifacts (and their anti-aliased fringe) are light;
    # the near-black rounded square is a hard barrier, so the fill can
    # never reach the orange S.
    seen = bytearray(w * h)
    queue = deque()
    for seed in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
        if luminance(*seed) > 70:
            queue.append(seed)
            seen[seed[1] * w + seed[0]] = 1
    cleaned = 0
    while queue:
        x, y = queue.popleft()
        r, g, b, _a = px[x, y]
        px[x, y] = (r, g, b, 0)
        cleaned += 1
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx]:
                if luminance(nx, ny) > 70:
                    seen[ny * w + nx] = 1
                    queue.append((nx, ny))
    print(f'source {source.name}: {w}x{h}, corner pixels cleaned: {cleaned}')
    return im


def resized(master: Image.Image, size: int) -> Image.Image:
    return master.resize((size, size), Image.LANCZOS)


def mono(master: Image.Image, size: int) -> Image.Image:
    """Plain grayscale of the same image (alpha preserved)."""
    im = resized(master, size)
    gray = im.convert('L')
    return Image.merge('RGBA', (gray, gray, gray, im.getchannel('A')))


def maskable(master: Image.Image, size: int = 512) -> Image.Image:
    """Same image at 80% on its own near-black background colour."""
    bg = master.getpixel((master.width // 2, 8))  # near-black square
    canvas = Image.new('RGBA', (size, size), (bg[0], bg[1], bg[2], 255))
    inner = resized(master, round(size * 0.8))
    offset = (size - inner.width) // 2
    canvas.alpha_composite(inner, (offset, offset))
    return canvas


def png_bytes(im: Image.Image) -> bytes:
    buf = io.BytesIO()
    im.save(buf, 'PNG')
    return buf.getvalue()


def write_icns(path: Path, master: Image.Image) -> None:
    entries = [(b'icp4', 16), (b'icp5', 32), (b'icp6', 64),
               (b'ic07', 128), (b'ic08', 256), (b'ic09', 512),
               (b'ic10', 1024), (b'ic11', 32), (b'ic12', 64),
               (b'ic13', 256), (b'ic14', 512)]
    body = b''
    for typ, size in entries:
        data = png_bytes(resized(master, size))
        body += typ + struct.pack('>I', len(data) + 8) + data
    path.write_bytes(b'icns' + struct.pack('>I', len(body) + 8) + body)


def main() -> None:
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SOURCE
    master = load_master(source)
    ASSETS.mkdir(parents=True, exist_ok=True)
    (MOBILE / 'icons').mkdir(parents=True, exist_ok=True)
    TAURI.mkdir(parents=True, exist_ok=True)

    for size in (16, 32, 48, 64, 128, 192, 256, 512, 1024):
        resized(master, size).save(ASSETS / f'icon-{size}.png')
    resized(master, 512).save(ASSETS / 'logo.png')
    mono(master, 512).save(ASSETS / 'logo-mono.png')
    resized(master, 512).save(DESKTOP / 'app' / 'icon.png')

    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64),
                 (128, 128), (256, 256)]
    resized(master, 256).save(ASSETS / 'favicon.ico', sizes=ico_sizes)
    resized(master, 256).save(DESKTOP / 'scenarist.ico', sizes=ico_sizes)
    write_icns(ASSETS / 'icon.icns', master)

    resized(master, 32).save(TAURI / '32x32.png')
    resized(master, 128).save(TAURI / '128x128.png')
    resized(master, 256).save(TAURI / '128x128@2x.png')
    resized(master, 256).save(TAURI / 'icon.ico', sizes=ico_sizes)
    write_icns(TAURI / 'icon.icns', master)

    resized(master, 192).save(MOBILE / 'icons' / 'icon-192.png')
    resized(master, 512).save(MOBILE / 'icons' / 'icon-512.png')
    maskable(master, 512).save(MOBILE / 'icons' / 'icon-maskable-512.png')
    print('icons regenerated from the first logo image (no redraw)')


if __name__ == '__main__':
    main()
