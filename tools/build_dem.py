"""Gera o modelo de elevação real de Teresópolis (Terrarium tiles AWS, base SRTM/Copernicus).

Baixa os tiles zoom 13 que cobrem o recorte do jogo, decodifica o PNG terrarium
(elev = R*256 + G + B/256 - 32768) só com stdlib, reamostra pra grade regular
de 30 m em metros locais (mesma origem/conversão do jogo) e exporta:
  data/processed/dem.bin + dem.json   (e cópia em web/data/)
Uso:  py tools\\build_dem.py
"""
import json
import math
import struct
import urllib.request
import zlib
from array import array
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TILE_DIR = ROOT / "data" / "dem" / "tiles"
Z = 13
N = 2 ** Z
TS = 256

# Recorte (S, W, N, E) — mesmo do fetch OSM
S, W, ND, E = -22.50, -43.09, -22.34, -42.90

ORIGIN_LAT, ORIGIN_LON = -22.4374, -42.9777
MLAT = 111320.0
MLON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))
CELL = 30.0

MIRANTE = (-22.46266, -42.98700)


def decode_png(data: bytes):
    pos = 8
    idat = b""
    w = h = bitdepth = colortype = None
    while pos < len(data):
        ln = struct.unpack(">I", data[pos:pos + 4])[0]
        typ = data[pos + 4:pos + 8]
        chunk = data[pos + 8:pos + 8 + ln]
        if typ == b"IHDR":
            w, h, bitdepth, colortype = struct.unpack(">IIBB", chunk[:10])
        elif typ == b"IDAT":
            idat += chunk
        pos += 12 + ln
    raw = zlib.decompress(idat)
    bpp = {2: 3, 6: 4, 0: 1}.get(colortype, 3)
    stride = w * bpp
    out = bytearray(w * h * bpp)
    prev = bytearray(stride)
    p = 0
    for y in range(h):
        f = raw[p]
        p += 1
        line = bytearray(raw[p:p + stride])
        p += stride
        if f == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 255
        elif f == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 255
        elif f == 3:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + ((a + prev[i]) // 2)) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                pp = a + b - c
                pa, pb, pc = abs(pp - a), abs(pp - b), abs(pp - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[i] = (line[i] + pr) & 255
        out[y * stride:(y + 1) * stride] = line
        prev = line
    elev = []
    if bpp >= 3:
        for i in range(0, len(out), bpp):
            elev.append(out[i] * 256 + out[i + 1] + out[i + 2] / 256 - 32768)
    else:
        for v in out:
            elev.append(v - 32768)
    return w, h, elev


def lon_to_gx(lon):
    return (lon + 180) / 360 * N * TS


def lat_to_gy(lat):
    r = math.radians(lat)
    return (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * N * TS


def fetch_tile(tx, ty):
    TILE_DIR.mkdir(parents=True, exist_ok=True)
    path = TILE_DIR / f"tile_{tx}_{ty}.png"
    if path.exists() and path.stat().st_size > 1000:
        return path
    url = f"https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{Z}/{tx}/{ty}.png"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 terelife-dem/0.1"})
    with urllib.request.urlopen(req, timeout=120) as r:
        path.write_bytes(r.read())
    print(f"[dem] tile {tx}/{ty} baixado")
    return path


def main():
    x0 = int(lon_to_gx(W) // TS)
    x1 = int(lon_to_gx(E) // TS)
    y0 = int(lat_to_gy(ND) // TS)
    y1 = int(lat_to_gy(S) // TS)
    MW = (x1 - x0 + 1) * TS
    MH = (y1 - y0 + 1) * TS
    print(f"[dem] mosaico {MW}x{MH}px (tiles x {x0}..{x1}, y {y0}..{y1})")
    mosaic = [0.0] * (MW * MH)
    for ty in range(y0, y1 + 1):
        for tx in range(x0, x1 + 1):
            _, _, elev = decode_png(fetch_tile(tx, ty).read_bytes())
            ox = (tx - x0) * TS
            oy = (ty - y0) * TS
            for row in range(TS):
                base_m = (oy + row) * MW + ox
                base_e = row * TS
                mosaic[base_m:base_m + TS] = elev[base_e:base_e + TS]

    def sample(lon, lat):
        gx = lon_to_gx(lon) - x0 * TS
        gy = lat_to_gy(lat) - y0 * TS
        gx = max(0.0, min(MW - 1.001, gx))
        gy = max(0.0, min(MH - 1.001, gy))
        ix, iy = int(gx), int(gy)
        fx, fy = gx - ix, gy - iy
        a = mosaic[iy * MW + ix]
        b = mosaic[iy * MW + ix + 1]
        c = mosaic[(iy + 1) * MW + ix]
        d = mosaic[(iy + 1) * MW + ix + 1]
        return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

    x_min = (W - ORIGIN_LON) * MLON
    x_max = (E - ORIGIN_LON) * MLON
    z_min = (ORIGIN_LAT - ND) * MLAT
    z_max = (ORIGIN_LAT - S) * MLAT
    nx = int(round((x_max - x_min) / CELL)) + 1
    nz = int(round((z_max - z_min) / CELL)) + 1
    grid = array("f", bytes(4 * nx * nz))
    for iz in range(nz):
        lat = ORIGIN_LAT - (z_min + iz * CELL) / MLAT
        for ix in range(nx):
            lon = ORIGIN_LON + (x_min + ix * CELL) / MLON
            grid[iz * nx + ix] = sample(lon, lat)

    # 1 passada de suavização 3x3 (o DEM 30 m já é suave; só tira degrau de pixel)
    src = list(grid)
    for iz in range(1, nz - 1):
        for ix in range(1, nx - 1):
            s = 0.0
            for dz in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    s += src[(iz + dz) * nx + ix + dx]
            grid[iz * nx + ix] = s / 9

    datum = sample(MIRANTE[1], MIRANTE[0])
    meta = {
        "cell": CELL, "nx": nx, "nz": nz,
        "minX": x_min, "minZ": z_min,
        "originLat": ORIGIN_LAT, "originLon": ORIGIN_LON,
        "datumElev": datum,
        "west": W, "east": E, "north": ND, "south": S,
    }
    vals = list(grid)
    print(f"[dem] grade {nx}x{nz} min={min(vals):.0f} max={max(vals):.0f} media={sum(vals)/len(vals):.0f}")
    print(f"[dem] datum (Mirante do Soberbo): {datum:.1f} m")
    for nome, (lat, lon) in {
        "Centro (Duque de Caxias)": (-22.41215, -42.96830),
        "Dedo de Deus (cume)": (-22.39700, -42.95500),
        "Feirinha do Alto": (-22.43450, -42.97880),
    }.items():
        print(f"[dem]   {nome}: {sample(lon, lat):.0f} m ({sample(lon, lat) - datum:+.0f} m rel. mirante)")

    # perfil do mirante pro vale (direção SSE v=(0.133, 0.991) em metros locais)
    print("[dem] perfil saindo do mirante pro vale (SSE):")
    mlat, mlon = MIRANTE
    for across in [0, 100, 300, 600, 900, 1200, 1500, 1800, 2200]:
        dlat = -(0.991 * across) / MLAT
        dlon = (0.133 * across) / MLON
        e = sample(mlon + dlon, mlat + dlat)
        print(f"[dem]   +{across:4d} m: {e:.0f} m ({e - datum:+.0f} m)")

    for dest_dir in [ROOT / "data" / "processed", ROOT / "web" / "data"]:
        dest_dir.mkdir(parents=True, exist_ok=True)
        (dest_dir / "dem.bin").write_bytes(grid.tobytes())
        (dest_dir / "dem.json").write_text(json.dumps(meta), encoding="utf-8")
    print(f"[dem] -> data/processed/dem.bin ({nx*nz*4/1e6:.1f} MB) + web/data/")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
