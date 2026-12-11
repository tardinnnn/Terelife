#!/usr/bin/env python
"""Baixa um subconjunto do Microsoft Rocketbox (MIT) pra web/assets/rocketbox/.

Uso:
  py tools/rocketbox_fetch.py                 # baixa a seleção padrão + animações
  py tools/rocketbox_fetch.py Female_Adult_01 # baixa só este avatar

Por avatar: FBX (sem o _facial), miniatura JPG 320 (do preview do repo),
texturas *_body_color/*_head_color (.tga -> .jpg 1024) e *_opacity_color
(.tga -> .png 1024 com alfa, cabelo). Specular/normal originais são
descartados; o runtime mapeia normal/specular pra um normal neutro.
Animações: idle/wave de all_animations_max_motextr_static e walk/run de
all_animations_max_motextr_xy (com deslocamento; o three.js remove o
track de posição da raiz na hora de aplicar).
"""
import io
import json
import os
import sys
import urllib.request
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web", "assets", "rocketbox")
RAW = "https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master"
API = "https://api.github.com/repos/microsoft/Microsoft-Rocketbox/contents"

# Seleção inicial (personagens jogáveis + pedestres + guarda). Catálogo completo
# em ROCKETBOX_NPCS.md (raiz do projeto).
CATEGORIES = {}
for _n in range(1, 5):
    CATEGORIES[f"Female_Adult_{_n:02d}"] = "Adults"
    CATEGORIES[f"Male_Adult_{_n:02d}"] = "Adults"
CATEGORIES["Female_Party_01"] = "Adults"
CATEGORIES["Business_Female_01"] = "Professions"
CATEGORIES["Business_Male_01"] = "Professions"
CATEGORIES["Police_Male_01"] = "Professions"
CATEGORIES["Dog_Beagle_01"] = "Animals"

ANIMS = [
    ("all_animations_max_motextr_static", "m_idle_neutral_01.max.fbx"),
    ("all_animations_max_motextr_static", "f_idle_neutral_01.max.fbx"),
    ("all_animations_max_motextr_static", "m_wave_01.max.fbx"),
    ("all_animations_max_motextr_xy", "m_walk_neutral_01.max.fbx"),
    ("all_animations_max_motextr_xy", "f_walk_neutral_01.max.fbx"),
    ("all_animations_max_motextr_xy", "m_run_neutral_01.max.fbx"),
    ("all_animations_max_motextr_xy", "f_run_neutral_01.max.fbx"),
]


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "terelife-rocketbox-fetch"})
    with urllib.request.urlopen(req) as r:
        return r.read()


def api_list(path):
    return json.loads(fetch(f"{API}/{path}"))


def save(data, dest):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, "wb") as f:
        f.write(data)
    print(f"  {dest} ({len(data) / 1024:.0f} KB)", flush=True)


def tga_to(data, dest, size, mode, quality=82):
    img = Image.open(io.BytesIO(data))
    if img.mode != mode:
        img = img.convert(mode)
    img.thumbnail((size, size), Image.LANCZOS)
    buf = io.BytesIO()
    if mode == "RGB":
        img.save(buf, "JPEG", quality=quality)
    else:
        img.save(buf, "PNG", optimize=True)
    save(buf.getvalue(), dest)


def fetch_avatar(aid):
    cat = CATEGORIES.get(aid)
    if not cat:
        print(f"desconhecido (sem categoria mapeada): {aid}")
        return
    base = f"Assets/Animals/{aid}" if cat == "Animals" else f"Assets/Avatars/{cat}/{aid}"
    out = os.path.join(ROOT, aid)
    print(f"== {aid} ({cat})")
    # malha/esqueleto (o Beagle pode trazer vários FBX no Export/)
    exports = [d["name"] for d in api_list(f"{base}/Export") if d["name"].endswith(".fbx")]
    wanted = exports if aid.startswith("Dog_") else [f"{aid}.fbx"]
    for name in wanted:
        if name.endswith("_facial.fbx"):
            continue
        save(fetch(f"{RAW}/{base}/Export/{name}"), os.path.join(out, name))
    # miniatura pro seletor de personagem
    try:
        png = fetch(f"{RAW}/{base}/{aid}.png")
        img = Image.open(io.BytesIO(png)).convert("RGB")
        img.thumbnail((320, 320), Image.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=80)
        save(buf.getvalue(), os.path.join(out, f"{aid}_thumb.jpg"))
    except Exception as e:  # preview é opcional
        print(f"  sem preview: {e}")
    # texturas de cor (corpo/cabeça) e opacidade (cabelo)
    for entry in api_list(f"{base}/Textures"):
        name = entry["name"]
        if not name.endswith(".tga"):
            continue
        stem = name[:-4]
        if stem.endswith("_body_color") or stem.endswith("_head_color") or stem.endswith("_color"):
            tga_to(fetch(entry["download_url"]), os.path.join(out, stem + ".jpg"), 1024, "RGB")
        elif stem.endswith("_opacity_color"):
            tga_to(fetch(entry["download_url"]), os.path.join(out, stem + ".png"), 512, "RGBA")
    # normal neutro (plano) pros mapas normal/specular que o FBX referencia
    neutral = Image.new("RGB", (256, 256), (128, 128, 255))
    buf = io.BytesIO()
    neutral.save(buf, "JPEG", quality=90)
    save(buf.getvalue(), os.path.join(out, "neutral_normal.jpg"))


def fetch_anims():
    out = os.path.join(ROOT, "anims")
    for folder, name in ANIMS:
        dest = os.path.join(out, name)
        if os.path.exists(dest):
            continue
        save(fetch(f"{RAW}/Assets/Animations/{folder}/{name}"), dest)


def main():
    ids = sys.argv[1:] or list(CATEGORIES.keys())
    for aid in ids:
        fetch_avatar(aid)
    fetch_anims()
    print("OK ->", os.path.normpath(ROOT))


if __name__ == "__main__":
    main()
