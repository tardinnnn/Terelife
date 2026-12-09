"""Anel externo de relevo (90 m) até a Baixada e a Baía de Guanabara.

Mesma fonte do DEM principal (MDE RJ25 do IBGE, folhas 2715-2718), grade
grossa cobrindo lon -43.40..-42.60 / lat -22.90..-22.30, pro horizonte sul
não virar um plano branco. Exporta dem_far.bin/dem_far.json (datum = mesmo
do dem.json principal). Uso:  py tools\\build_dem_far.py
"""
import json
import math
import re
import urllib.request
import zipfile
from array import array
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.merge import merge

ROOT = Path(__file__).resolve().parent.parent
IBGE_DIR = ROOT / "data" / "dem" / "ibge"
BASE = "https://geoftp.ibge.gov.br/modelos_digitais_de_superficie/modelo_digital_de_elevacao_mde/rj25/tif/"

W, E, ND, S = -43.40, -42.60, -22.30, -22.90
ORIGIN_LAT, ORIGIN_LON = -22.4374, -42.9777
MLAT = 111320.0
MLON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))
CELL = 90.0
PREFIXES = None  # baixa todas as folhas do RJ25 e seleciona por sobreposição de bounds


def fetch_zip(name):
    IBGE_DIR.mkdir(parents=True, exist_ok=True)
    dest = IBGE_DIR / name
    if not dest.exists() or dest.stat().st_size < 10000:
        req = urllib.request.Request(BASE + name, headers={"User-Agent": "Mozilla/5.0 terelife-dem/0.1"})
        with urllib.request.urlopen(req, timeout=300) as r:
            dest.write_bytes(r.read())
        print(f"[far] baixado {name}")
    return dest


def tifs_of(zip_path):
    out = []
    with zipfile.ZipFile(zip_path) as z:
        for m in z.namelist():
            if m.lower().endswith((".tif", ".tiff")):
                folder = IBGE_DIR / zip_path.name.replace(".zip", "")
                folder.mkdir(parents=True, exist_ok=True)
                z.extract(m, folder)
                out.append(folder / m)
    return out


def main():
    tr = Transformer.from_crs("EPSG:4326", "EPSG:32723", always_xy=True)
    corners = [tr.transform(lon, lat) for lon, lat in [(W, S), (E, S), (W, ND), (E, ND)]]
    minx = min(c[0] for c in corners); maxx = max(c[0] for c in corners)
    miny = min(c[1] for c in corners); maxy = max(c[1] for c in corners)
    print(f"[far] recorte UTM: E {minx:.0f}..{maxx:.0f}  N {miny:.0f}..{maxy:.0f}")

    req = urllib.request.Request(BASE, headers={"User-Agent": "Mozilla/5.0 terelife-dem/0.1"})
    with urllib.request.urlopen(req, timeout=180) as r:
        html = r.read().decode("utf-8", "replace")
    hrefs = sorted(set(re.findall(r'href="(mde_[^"]+\.zip)"', html)))
    hrefs = [h for h in hrefs if PREFIXES is None or any(h.startswith(f"mde_{p}") for p in PREFIXES)]
    print(f"[far] candidatos: {len(hrefs)}")

    paths = []
    for name in hrefs:
        for tif in tifs_of(fetch_zip(name)):
            with rasterio.open(tif) as ds:
                b = ds.bounds
                if b.right < minx or b.left > maxx or b.top < miny or b.bottom > maxy:
                    continue
                paths.append(tif)
    print(f"[far] folhas sobrepostas: {len(paths)}")
    datasets = [rasterio.open(p) for p in paths]
    try:
        mosaic, transform = merge(datasets)
    finally:
        for ds in datasets:
            ds.close()
    mosaic = mosaic[0].astype(np.float64)
    mh, mw = mosaic.shape
    print(f"[far] mosaico {mw}x{mh}")

    x_min = (W - ORIGIN_LON) * MLON
    x_max = (E - ORIGIN_LON) * MLON
    z_min = (ORIGIN_LAT - ND) * MLAT
    z_max = (ORIGIN_LAT - S) * MLAT
    nx = int(round((x_max - x_min) / CELL)) + 1
    nz = int(round((z_max - z_min) / CELL)) + 1
    xs = x_min + np.arange(nx) * CELL
    zs = z_min + np.arange(nz) * CELL
    lons = ORIGIN_LON + xs / MLON
    lats = ORIGIN_LAT - zs / MLAT
    lon_grid, lat_grid = np.meshgrid(lons, lats)
    utm_x, utm_y = tr.transform(lon_grid.ravel(), lat_grid.ravel())
    utm_x = np.asarray(utm_x).reshape(nz, nx)
    utm_y = np.asarray(utm_y).reshape(nz, nx)
    a, e, c0, f0 = transform.a, transform.e, transform.c, transform.f
    cols = (utm_x - c0) / a - 0.5
    rows = (utm_y - f0) / e - 0.5
    ix0 = np.floor(cols).astype(int)
    iy0 = np.floor(rows).astype(int)
    fx = cols - ix0
    fy = rows - iy0
    ix0c = np.clip(ix0, 0, mw - 2)
    iy0c = np.clip(iy0, 0, mh - 2)
    v00 = mosaic[iy0c, ix0c]
    v10 = mosaic[iy0c, ix0c + 1]
    v01 = mosaic[iy0c + 1, ix0c]
    v11 = mosaic[iy0c + 1, ix0c + 1]
    sampled = (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy
    inside = (cols >= 0) & (cols <= mw - 1) & (rows >= 0) & (rows <= mh - 1) & (sampled > 0)
    print(f"[far] cobertura IBGE: {inside.mean():.1%} (resto = 0 m, Baia/planicie)")

    existing = ROOT / "web" / "data" / "dem.json"
    datum = json.loads(existing.read_text(encoding="utf-8"))["datumElev"] if existing.exists() else 969.1
    grid = array("f", bytes(4 * nx * nz))
    flat = sampled.ravel()
    inside_f = inside.ravel()
    for idx in range(nx * nz):
        grid[idx] = float(flat[idx]) if inside_f[idx] else 0.0

    meta = {
        "cell": CELL, "nx": nx, "nz": nz,
        "minX": x_min, "minZ": z_min,
        "originLat": ORIGIN_LAT, "originLon": ORIGIN_LON,
        "datumElev": datum,
        "west": W, "east": E, "north": ND, "south": S,
        "source": "IBGE MDE RJ25 reamostrado para 90 m (anel externo); 0 m onde nao ha folha (Baia)",
    }
    for dest_dir in [ROOT / "data" / "processed", ROOT / "web" / "data"]:
        dest_dir.mkdir(parents=True, exist_ok=True)
        (dest_dir / "dem_far.bin").write_bytes(grid.tobytes())
        (dest_dir / "dem_far.json").write_text(json.dumps(meta), encoding="utf-8")
    print(f"[far] grade {nx}x{nz} -> dem_far.bin ({nx*nz*4/1e6:.1f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
