#!/usr/bin/env python3
"""Thematic section-header images for the GitHub README (EN + RO).

Each header IS the section title: a wide banner (1600x260) composed
from a real Scenarist screenshot crop, the vector-logo PNG, hairlines
and a large typeset section name — readable at GitHub column width
and on a phone. No generated imagery.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageEnhance

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "docs" / "assets"
OUT = ASSETS / "headers"
OUT.mkdir(parents=True, exist_ok=True)

W, H = 1600, 260
INK = (20, 20, 22)
PAPER = (246, 241, 231)
MUTED = (168, 165, 158)
ACCENT = (232, 106, 16)
LINE = (52, 52, 56)

BOLD = "/usr/share/fonts/truetype/noto/NotoSans-ExtraBold.ttf"
REG = "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"


def font(path, size):
    return ImageFont.truetype(path, size)


# key, screenshot (docs/assets), EN (title, sub), RO (title, sub)
SECTIONS = [
    ("why", "editor.png",
     ("Why Scenarist?", "Directors don't stop at the page"),
     ("De ce Scenarist?", "Regizorii nu se opresc la pagină")),
    ("screenshots", "storyboard.png",
     ("Screenshots", "The actual build — every image is real"),
     ("Screenshot-uri", "Programul real — fiecare imagine e adevărată")),
    ("features", "production.png",
     ("Features", "Write · Plan · Produce · Analyze"),
     ("Funcții", "Write · Plan · Produce · Analyze")),
    ("write", "editor.png",
     ("1 · Write", "The page, with the film under it"),
     ("1 · Write", "Pagina, cu filmul dedesubt")),
    ("plan", "corkboard.png",
     ("2 · Plan", "Structure you can move"),
     ("2 · Plan", "Structură pe care o muți")),
    ("produce", "storyboard.png",
     ("3 · Produce", "C1 cuts to C2"),
     ("3 · Produce", "C1 taie la C2")),
    ("analyze", "doctor.png",
     ("4 · Analyze", "Notes with evidence"),
     ("4 · Analyze", "Note cu dovezi")),
    ("launcher", "launcher.png",
     ("Project launcher", "A library before you enter a project"),
     ("Launcher de proiecte", "O bibliotecă înainte să intri în proiect")),
    ("comparison", "coverage.png",
     ("Comparison", "Free, and honest about it"),
     ("Comparație", "Gratuit, și cinstit despre asta")),
    ("install", "launcher.png",
     ("Install", "Windows · macOS · Linux — PC only"),
     ("Instalare", "Windows · macOS · Linux — doar PC")),
    ("formats", "storyboard-export.png",
     ("Formats", "Fountain · Final Draft .fdx · PDF"),
     ("Formate", "Fountain · Final Draft .fdx · PDF")),
    ("shortcuts", "snippet.png",
     ("Keyboard shortcuts", "Hands on the keys, eyes on the film"),
     ("Scurtături de tastatură", "Mâinile pe taste, ochii pe film")),
    ("status", "analytics.png",
     ("Status & roadmap", "Honest limits, plainly stated"),
     ("Stare și planuri", "Limite cinstite, spuse direct")),
    ("faq", "tutorial.png",
     ("FAQ", "Asked, answered plainly"),
     ("FAQ", "Întrebat, răspuns direct")),
    ("development", "editor-dark.png",
     ("Development", "Core engine, desktop app, QA standard"),
     ("Dezvoltare", "Motor, aplicație desktop, standard QA")),
    ("license", "package.png",
     ("License", "GPL-3.0 — free, and stays free"),
     ("Licență", "GPL-3.0 — gratuit, și rămâne gratuit")),
]


def crop_cover(img, size):
    tw, th = size
    scale = max(tw / img.width, th / img.height)
    img = img.resize((round(img.width * scale), round(img.height * scale)),
                     Image.LANCZOS)
    x = (img.width - tw) // 2
    y = max(0, (img.height - th) // 3)
    return img.crop((x, y, x + tw, y + th))


def banner(key, shot, copy, suffix):
    title, sub = copy
    img = Image.new("RGB", (W, H), INK)
    draw = ImageDraw.Draw(img)

    # Right: real screenshot crop, slightly dimmed, accent divider.
    panel_w = 470
    panel = crop_cover(Image.open(ASSETS / shot).convert("RGB"), (panel_w, H))
    panel = ImageEnhance.Brightness(panel).enhance(0.82)
    img.paste(panel, (W - panel_w, 0))
    draw.line([(W - panel_w, 0), (W - panel_w, H)], fill=ACCENT, width=3)

    # Left: logo + section title as the headline.
    x = 64
    logo = Image.open(ASSETS / "logo.png").convert("RGBA").resize((54, 54), Image.LANCZOS)
    img.paste(logo, (x, 34), logo)
    draw.text((x + 72, 48), "SCENARIST", font=font(MONO, 27), fill=MUTED)

    # Big title: ~92px ExtraBold so it stays legible scaled down to
    # GitHub's ~830px column and to a ~360px phone.
    size = 92
    title_font = font(BOLD, size)
    while draw.textlength(title, font=title_font) > 980 and size > 62:
        size -= 3
        title_font = font(BOLD, size)
    draw.text((x, 96), title, font=title_font, fill=PAPER)
    draw.text((x + 3, H - 52), sub, font=font(REG, 30), fill=MUTED)
    draw.line([(0, H - 1), (W, H - 1)], fill=LINE, width=1)

    out = OUT / f"{key}{suffix}.png"
    img.save(out, optimize=True)
    print(out.name, img.size)


for key, shot, en, ro in SECTIONS:
    banner(key, shot, en, "")
    banner(key, shot, ro, "-ro")
