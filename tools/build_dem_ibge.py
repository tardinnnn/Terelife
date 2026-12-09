"""DEM de Teresópolis a partir do MDE RJ25 do IBGE (1:25.000, grade 20 m, EPSG:32723).

Baixa as folhas que sobrepõem o recorte do jogo do FTP do IBGE
(geoftp.ibge.gov.br/.../modelo_digital_de_elevacao_mde/rj25/tif/), monta o
mosaico com rasterio, reamostra pra grade regular de 15 m em metros locais
(mesma origem/conversão do jogo) e exporta dem.bin/dem.json (data/processed
e web/data). Onde o IBGE não cobre, cai pro DEM Copernicus já gerado
(tools/build_dem.py). Uso:  py tools\\build_dem_ibge.py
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
LISTING = "https://geoftp.ibge.gov.br/modelos_digitais_de_superficie/modelo_digital_de_elevacao_mde/rj25/tif/"

S, W, ND, E = -22.50, -43.09, -22.34, -42.90
ORIGIN_LAT, ORIGIN_LON = -22.4374, -42.9777
MLAT = 111320.0
MLON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))
CELL = 15.0
MIRANTE = (-22.46266, -42.98700)
PREFIXES = ("27163", "27164", "27154", "27153", "27161", "27162", "27171", "27172", "27173", "27174")


def get_index():
    req = urllib.request.Request(LISTING, headers={"User-Agent": "Mozilla/5.0 terelife-dem/0.1"})
    with urllib.request.urlopen(req, timeout=180) as r:
        html = r.read().decode("utf-8", "replace")
    hrefs = sorted(set(re.findall(r'href="(mde_[^"]+\.zip)"', html)))
    return [h for h in hrefs if any(h.startswith(f"mde_{p}") for p in PREFIXES)]


def fetch_zip(name):
    IBGE_DIR.mkdir(parents=True, exist_ok=True)
    dest = IBGE_DIR / name
    if not dest.exists() or dest.stat().st_size < 10000:
        req = urllib.request.Request(BASE + name, headers={"User-Agent": "Mozilla/5.0 terelife-dem/0.1"})
        with urllib.request.urlopen(req, timeout=300) as r:
            dest.write_bytes(r.read())
        print(f"[ibge] baixado {name}")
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


def load_copernicus():
    meta_p = ROOT / "web" / "data" / "dem.json"
    bin_p = ROOT / "web" / "data" / "dem.bin"
    if not meta_p.exists() or not bin_p.exists():
        return None
    meta = json.loads(meta_p.read_text(encoding="utf-8"))
    arr = np.fromfile(bin_p, dtype="<f4").reshape(meta["nz"], meta["nx"]).astype(np.float64)
    return meta, arr


def main():
    tr = Transformer.from_crs("EPSG:4326", "EPSG:32723", always_xy=True)
    corners = [tr.transform(lon, lat) for lon, lat in [(W, S), (E, S), (W, ND), (E, ND)]]
    minx = min(c[0] for c in corners); maxx = max(c[0] for c in corners)
    miny = min(c[1] for c in corners); maxy = max(c[1] for c in corners)
    print(f"[ibge] recorte UTM: E {minx:.0f}..{maxx:.0f}  N {miny:.0f}..{maxy:.0f}")

    paths = []
    for name in get_index():
        for tif in tifs_of(fetch_zip(name)):
            with rasterio.open(tif) as ds:
                b = ds.bounds
                if b.right < minx or b.left > maxx or b.top < miny or b.bottom > maxy:
                    continue
                paths.append(tif)
                print(f"[ibge] folha sobreposta: {tif.name} L{b.left:.0f} B{b.bottom:.0f} R{b.right:.0f} T{b.top:.0f}")
    if not paths:
        raise RuntimeError("nenhuma folha IBGE sobrepõe o recorte")

    datasets = [rasterio.open(p) for p in paths]
    try:
        mosaic, transform = merge(datasets)
    finally:
        for ds in datasets:
            ds.close()
    mosaic = mosaic[0].astype(np.float64)
    mh, mw = mosaic.shape
    print(f"[ibge] mosaico {mw}x{mh} transform={transform}")
    valid = mosaic > 0
    print(f"[ibge] pixels validos: {valid.mean():.1%}")

    cop = load_copernicus()

    def sample_cop(lon, lat):
        if not cop:
            return None
        meta, arr = cop
        mlon = 111320.0 * math.cos(math.radians(meta["originLat"]))
        x = (lon - meta["originLon"]) * mlon
        z = (meta["originLat"] - lat) * 111320.0
        gx = (x - meta["minX"]) / meta["cell"]
        gz = (z - meta["minZ"]) / meta["cell"]
        if gx < 0 or gz < 0 or gx > meta["nx"] - 1 or gz > meta["nz"] - 1:
            return None
        ix, iz = int(gx), int(gz)
        fx, fz = gx - ix, gz - iz
        ix1, iz1 = min(ix + 1, meta["nx"] - 1), min(iz + 1, meta["nz"] - 1)
        v = (arr[iz, ix] * (1 - fx) + arr[iz, ix1] * fx) * (1 - fz) + (arr[iz1, ix] * (1 - fx) + arr[iz1, ix1] * fx) * fz
        return v + meta["datumElev"]

    # grade destino em metros locais (igual ao jogo)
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
    # índice fracionário no mosaico (transform: x = a*col + c, y = e*row + f)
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
    print(f"[ibge] cobertura do recorte: {inside.mean():.1%}")

    grid = array("f", bytes(4 * nx * nz))
    flat = grid
    sampled_f = sampled.ravel()
    inside_f = inside.ravel()
    fallback = 0
    for idx in range(nx * nz):
        if inside_f[idx]:
            flat[idx] = float(sampled_f[idx])
        else:
            iz, ix = divmod(idx, nx)
            v = sample_cop(float(lons[ix]), float(lats[iz]))
            flat[idx] = float(v) if v is not None else 900.0
            fallback += 1
    print(f"[ibge] pontos via fallback Copernicus: {fallback} ({fallback/(nx*nz):.1%})")

    src = list(flat)
    for iz in range(1, nz - 1):
        for ix in range(1, nx - 1):
            s = 0.0
            for dz in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    s += src[(iz + dz) * nx + ix + dx]
            flat[iz * nx + ix] = s / 9

    def sample_grid(lon, lat):
        x = (lon - ORIGIN_LON) * MLON
        z = (ORIGIN_LAT - lat) * MLAT
        gx = (x - x_min) / CELL
        gz = (z - z_min) / CELL
        ix, iz = int(gx), int(gz)
        fx, fz = gx - ix, gz - iz
        ix1, iz1 = min(ix + 1, nx - 1), min(iz + 1, nz - 1)
        return (flat[iz * nx + ix] * (1 - fx) + flat[iz * nx + ix1] * fx) * (1 - fz) + \
               (flat[iz1 * nx + ix] * (1 - fx) + flat[iz1 * nx + ix1] * fx) * fz

    datum = sample_grid(MIRANTE[1], MIRANTE[0])
    meta = {
        "cell": CELL, "nx": nx, "nz": nz,
        "minX": x_min, "minZ": z_min,
        "originLat": ORIGIN_LAT, "originLon": ORIGIN_LON,
        "datumElev": datum,
        "west": W, "east": E, "north": ND, "south": S,
        "source": "IBGE MDE RJ25 (EPSG:32723, 20 m) reamostrado para 15 m; fallback Copernicus onde faltar folha",
    }
    vals = list(flat)
    print(f"[ibge] grade {nx}x{nz} min={min(vals):.0f} max={max(vals):.0f} media={sum(vals)/len(vals):.0f}")
    print(f"[ibge] datum (Mirante): {datum:.1f} m")
    for nome, (lat, lon) in {
        "Centro (Duque de Caxias)": (-22.41215, -42.96830),
        "Dedo de Deus (cume)": (-22.39700, -42.95500),
        "Feirinha do Alto": (-22.43450, -42.97880),
    }.items():
        e = sample_grid(lon, lat)
        print(f"[ibge]   {nome}: {e:.0f} m ({e - datum:+.0f} m rel. mirante)")

    for dest_dir in [ROOT / "data" / "processed", ROOT / "web" / "data"]:
        dest_dir.mkdir(parents=True, exist_ok=True)
        (dest_dir / "dem.bin").write_bytes(flat.tobytes())
        (dest_dir / "dem.json").write_text(json.dumps(meta), encoding="utf-8")
    print(f"[ibge] -> dem.bin ({nx*nz*4/1e6:.1f} MB) em data/processed e web/data")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
