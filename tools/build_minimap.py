"""Gera o PNG do minimapa (cidade inteira): hillshade do DEM distante + ruas + água.

Uso:  py tools\\build_minimap.py   ->  web/data/minimap.jpg (2048x2048)
"""
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SIZE = 2048


def main():
    meta = json.loads((ROOT / "web" / "data" / "dem_far.json").read_text(encoding="utf-8"))
    elev = np.fromfile(ROOT / "web" / "data" / "dem_far.bin", dtype="<f4").reshape(meta["nz"], meta["nx"]).astype(np.float64)
    gy, gx = np.gradient(elev, meta["cell"])
    # normal do terreno -> sombra com sol do SE (como na foto do Mirante)
    nx_ = -gx
    ny_ = gy  # linhas crescem pra sul; normal y invertido abaixo
    nz_ = np.ones_like(elev)
    norm = np.sqrt(nx_ ** 2 + ny_ ** 2 + nz_ ** 2)
    az = math.radians(135)
    eln = math.radians(50)
    sx, sy, sz = math.cos(eln) * math.sin(az), math.cos(eln) * math.cos(az), math.sin(eln)
    shade = np.clip((nx_ * sx + ny_ * (-sy) + nz_ * sz) / norm, 0, 1)
    t = np.clip(elev / 2200.0, 0, 1)
    low = np.array([52, 74, 42], dtype=np.float64)
    high = np.array([150, 140, 120], dtype=np.float64)
    base = low[None, None, :] * (1 - t[..., None]) + high[None, None, :] * t[..., None]
    img_arr = np.clip(base * (0.45 + 0.75 * shade[..., None]), 0, 255).astype(np.uint8)
    img = Image.fromarray(img_arr).resize((SIZE, SIZE), Image.BILINEAR).convert("RGB")
    draw = ImageDraw.Draw(img, "RGB")

    W, E, N, S = meta["west"], meta["east"], meta["north"], meta["south"]

    def px(lon, lat):
        return ((lon - W) / (E - W) * SIZE, (N - lat) / (N - S) * SIZE)

    water = json.loads((ROOT / "data" / "processed" / "water.geojson").read_text(encoding="utf-8"))["features"]
    for f in water:
        geom = f["geometry"]
        lines = [geom["coordinates"]] if geom["type"] == "LineString" else geom["coordinates"] if geom["type"] == "MultiLineString" else []
        for line in lines:
            if len(line) > 1:
                draw.line([px(c[0], c[1]) for c in line], fill=(70, 140, 190), width=2)

    roads = json.loads((ROOT / "data" / "processed" / "roads.geojson").read_text(encoding="utf-8"))["features"]
    PATHS = {"footway", "path", "steps", "cycleway", "track", "bridleway"}
    for f in roads:
        hw = f["properties"].get("highway", "")
        if hw in PATHS:
            continue
        if hw in ("motorway", "trunk"):
            color, width = (255, 210, 63), 3
        elif hw in ("primary", "secondary"):
            color, width = (245, 245, 240), 2
        elif hw == "tertiary":
            color, width = (216, 216, 216), 2
        else:
            color, width = (154, 160, 163), 1
        geom = f["geometry"]
        lines = [geom["coordinates"]] if geom["type"] == "LineString" else geom["coordinates"] if geom["type"] == "MultiLineString" else []
        for line in lines:
            if len(line) > 1:
                draw.line([px(c[0], c[1]) for c in line], fill=color, width=width)

    out = ROOT / "web" / "data" / "minimap.jpg"
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, quality=84, optimize=True)
    print(f"[minimap] {out} {out.stat().st_size/1e6:.1f} MB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
