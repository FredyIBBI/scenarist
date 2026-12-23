#!/usr/bin/env python3
"""Compose README section headers from real Scenarist screenshots.

No generated imagery: each banner is a crop of an actual QA screenshot,
the vector-logo PNG, hairlines, and typeset labels.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "docs" / "assets"
QA = ROOT / "desktop" / "qa-screenshots"
OUT = ASSETS / "headers"
OUT.mkdir(parents=True, exist_ok=True)

W, H = 1600, 340
INK = (27, 27, 30)
PAPER = (246, 241, 231)
MUTED = (163, 160, 153)
ACCENT = (232, 106, 16)
LINE = (58, 58, 62)

BOLD = "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"
REG = "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"


def font(path, size):
    return ImageFont.truetype(path, size)


# key, screenshot, crop box (relative), EN (kicker,title,sub), RO (...)
SECTIONS = [
    ("write", QA / "editor-strip-light-en.png", (0.18, 0.05, 1.0, 1.0),
     ("01 · WRITE", "The page, with the film under it.", "Courier 12pt · exact pagination · storyboard strip"),
     ("01 · SCRIE", "Pagina, cu filmul sub ea.", "Courier 12pt · paginare exactă · bandă de cadre")),
    ("plan", QA / "corkboard-dark-en.png", (0.05, 0.05, 1.0, 1.0),
     ("02 · PLAN", "Structure you can move.", "Corkboard · beats · outline · bible"),
     ("02 · PLANIFICĂ", "Structură pe care o poți muta.", "Corkboard · beat-uri · outline · bible")),
    ("produce", QA / "example-board-dark-en.png", (0.03, 0.08, 1.0, 1.0),
     ("03 · PRODUCE", "C1 cuts to C2.", "Storyboard arrows · shot list · coverage · schedule"),
     ("03 · PRODU", "C1 taie la C2.", "Săgeți storyboard · shot list · coverage · program")),
    ("analyze", QA / "doctor-dark-en.png", (0.05, 0.05, 1.0, 1.0),
     ("04 · ANALYZE", "Notes with evidence.", "Script Doctor · continuity · table read · analytics"),
     ("04 · ANALIZEAZĂ", "Note cu dovezi.", "Script Doctor · continuitate · table read · analytics")),
    ("formats", QA / "storyboard-export-dialog-dark-en.png", (0.22, 0.10, 0.82, 0.98),
     ("FORMATS", "Your files stay yours.", "Fountain · Final Draft .fdx · PDF · DOCX · CSV"),
     ("FORMATE", "Fișierele rămân ale tale.", "Fountain · Final Draft .fdx · PDF · DOCX · CSV")),
    ("install", QA / "launcher-dark-en.png", (0.04, 0.04, 1.0, 1.0),
     ("INSTALL", "Open the project library.", "Windows · macOS · Linux · PC only"),
     ("INSTALARE", "Deschide biblioteca de proiecte.", "Windows · macOS · Linux · doar PC")),
    ("faq", QA / "tutorial-step1-dark-en.png", (0.04, 0.04, 1.0, 1.0),
     ("FAQ", "Asked, answered plainly.", "Privacy · Final Draft files · SmartScreen · diacritics"),
     ("ÎNTREBĂRI", "Întrebat, răspuns direct.", "Confidențialitate · fișiere Final Draft · SmartScreen · diacritice")),
    ("compare", QA / "coverage-dark-en.png", (0.05, 0.05, 1.0, 1.0),
     ("COMPARISON", "Free, and honest about it.", "What Scenarist does, what it does not — yet"),
     ("COMPARAȚIE", "Gratuit, și cinstit despre asta.", "Ce face Scenarist, ce nu face încă")),
]


def crop_cover(img, box_rel, size):
    w, h = img.size
    box = (int(box_rel[0] * w), int(box_rel[1] * h),
           int(box_rel[2] * w), int(box_rel[3] * h))
    crop = img.crop(box)
    tw, th = size
    scale = max(tw / crop.width, th / crop.height)
    crop = crop.resize((round(crop.width * scale), round(crop.height * scale)),
                       Image.LANCZOS)
    x = (crop.width - tw) // 2
    y = max(0, (crop.height - th) // 3)
    return crop.crop((x, y, x + tw, y + th))


def wrap(draw, text, fnt, max_w):
    words, lines, cur = text.split(), [], ""
    for word in words:
        trial = f"{cur} {word}".strip()
        if draw.textlength(trial, font=fnt) <= max_w or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines


def banner(key, shot, crop_rel, copy, suffix):
    kicker, title, sub = copy
    img = Image.new("RGB", (W, H), INK)
    draw = ImageDraw.Draw(img)

    # Right: real screenshot crop, full-bleed to the edge.
    shot_img = Image.open(shot).convert("RGB")
    panel_w = 760
    panel = crop_cover(shot_img, crop_rel, (panel_w, H))
    img.paste(panel, (W - panel_w, 0))
    draw.line([(W - panel_w, 0), (W - panel_w, H)], fill=ACCENT, width=3)

    # Left: editorial type block.
    x = 72
    logo = Image.open(ASSETS / "logo.png").convert("RGBA").resize((54, 54), Image.LANCZOS)
    img.paste(logo, (x, 52), logo)
    draw.text((x + 72, 62), "SCENARIST", font=font(MONO, 25), fill=MUTED)
    draw.line([(x, 132), (x + 64, 132)], fill=ACCENT, width=4)
    draw.text((x, 150), kicker, font=font(MONO, 27), fill=ACCENT)

    title_font = font(BOLD, 54)
    lines = wrap(draw, title, title_font, 690)
    if len(lines) > 1:
        title_font = font(BOLD, 47)
        lines = wrap(draw, title, title_font, 690)
    y = 190 if len(lines) == 1 else 184
    for line in lines[:2]:
        draw.text((x, y), line, font=title_font, fill=PAPER)
        y += 58 if len(lines) > 1 else 62
    draw.text((x, H - 44), sub, font=font(REG, 24), fill=MUTED)
    draw.line([(0, H - 1), (W, H - 1)], fill=LINE, width=1)

    out = OUT / f"{key}{suffix}.png"
    img.save(out, optimize=True)
    print(out.name, img.size)


for key, shot, crop_rel, en, ro in SECTIONS:
    banner(key, shot, crop_rel, en, "")
    banner(key, shot, crop_rel, ro, "-ro")
