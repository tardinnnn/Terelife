"""Divide o município em blocos binários de 500 m (roads/buildings/places/water/DEM).

Formato por bloco (web/chunks500/c{cx}_{cz}.bin, gzip):
  u32 header_len | header JSON (roadNames, placeMeta, bIds, sections, counts)
  | seções little-endian: roadCoords f32, roadNameIdx u16, waterCoords f32,
    bRingCoords f32, bRingStarts u32, bHeights f32, placeCoords f32, demTile f32 (34x34)
Índice: web/chunks500/manifest.json
Uso:  py tools\\build_chunks500.py
"""
import gzip
import json
import math
import struct
from array import array
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROCESSED = ROOT / "data" / "processed"
WEBDEM = ROOT / "web" / "data"
OUT = ROOT / "web" / "chunks500"

ORIGIN_LAT, ORIGIN_LON = -22.4374, -42.9777
MLAT = 111320.0
MLON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))
CELL = 500
DEM_TILE_N = 34


def to_xy(lon, lat):
    return ((lon - ORIGIN_LON) * MLON, (ORIGIN_LAT - lat) * MLAT)


def cell_of(lon, lat):
    x, z = to_xy(lon, lat)
    return (int(math.floor(x / CELL)), int(math.floor(z / CELL)))


def load_dem15():
    meta = json.loads((WEBDEM / "dem.json").read_text(encoding="utf-8"))
    arr = array("f")
    arr.frombytes((WEBDEM / "dem.bin").read_bytes())
    return meta, arr


def dem_sample(meta, arr, lon, lat):
    mlon = 111320.0 * math.cos(math.radians(meta["originLat"]))
    x = (lon - meta["originLon"]) * mlon
    z = (meta["originLat"] - lat) * 111320.0
    gx = (x - meta["minX"]) / meta["cell"]
    gz = (z - meta["minZ"]) / meta["cell"]
    if gx < 0 or gz < 0 or gx > meta["nx"] - 1 or gz > meta["nz"] - 1:
        return 0.0
    ix, iz = int(gx), int(gz)
    fx, fz = gx - ix, gz - iz
    ix1, iz1 = min(ix + 1, meta["nx"] - 1), min(iz + 1, meta["nz"] - 1)
    a = arr[iz * meta["nx"] + ix]
    b = arr[iz * meta["nx"] + ix1]
    c = arr[iz1 * meta["nx"] + ix]
    d = arr[iz1 * meta["nx"] + ix1]
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz


def main():
    roads = json.loads((PROCESSED / "roads.geojson").read_text(encoding="utf-8"))["features"]
    buildings = json.loads((PROCESSED / "buildings.geojson").read_text(encoding="utf-8"))["features"]
    places = json.loads((PROCESSED / "places_merged.geojson").read_text(encoding="utf-8"))["features"]
    water = json.loads((PROCESSED / "water.geojson").read_text(encoding="utf-8"))["features"]
    dem_meta, dem_arr = load_dem15()

    chunks = {}

    def chunk(cx, cz):
        return chunks.setdefault((cx, cz), {
            "roadNames": [], "name_idx": {}, "roadCoords": [], "roadIdx": [],
            "waterCoords": [], "bRingCoords": [], "bRingStarts": [], "bHeights": [], "bIds": [],
            "placeCoords": [], "placeMeta": [],
        })

    def name_index(ch, props):
        key = (props.get("name") or "", props.get("ref") or "", props.get("highway") or "")
        if key not in ch["name_idx"]:
            ch["name_idx"][key] = len(ch["roadNames"])
            ch["roadNames"].append(list(key))
        return ch["name_idx"][key]

    for src, is_water in [(roads, False), (water, True)]:
        for f in src:
            geom = f["geometry"]
            if geom["type"] == "LineString":
                lines = [geom["coordinates"]]
            elif geom["type"] == "MultiLineString":
                lines = geom["coordinates"]
            else:
                continue
            for line in lines:
                if not line or not isinstance(line[0], (list, tuple)):
                    continue
                for i in range(len(line) - 1):
                    (lon1, lat1), (lon2, lat2) = line[i], line[i + 1]
                    cx, cz = cell_of((lon1 + lon2) / 2, (lat1 + lat2) / 2)
                    ch = chunk(cx, cz)
                    if is_water:
                        ch["waterCoords"].extend([lon1, lat1, lon2, lat2])
                    else:
                        ch["roadIdx"].append(name_index(ch, f["properties"]))
                        ch["roadCoords"].extend([lon1, lat1, lon2, lat2])

    for b in buildings:
        ring = b["geometry"]["coordinates"][0]
        cx, cz = cell_of(sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))
        ch = chunk(cx, cz)
        ch["bRingStarts"].append(len(ch["bRingCoords"]) // 2)
        for lon, lat in ring:
            ch["bRingCoords"].extend([lon, lat])
        ch["bHeights"].append(b["properties"].get("height_m", 4))
        ch["bIds"].append(b["properties"].get("osm_id") or 0)
    for ch in chunks.values():
        ch["bRingStarts"].append(len(ch["bRingCoords"]) // 2)

    for p in places:
        lon, lat = p["geometry"]["coordinates"]
        cx, cz = cell_of(lon, lat)
        pr = p["properties"]
        ch = chunk(cx, cz)
        ch["placeCoords"].extend([lon, lat])
        ch["placeMeta"].append([
            pr.get("name", ""), pr.get("category", "Serviço"), "+".join(pr.get("sources", [])),
            pr.get("osm_id") or 0, pr.get("overture_id") or "", pr.get("building_osm_id") or 0,
        ])

    OUT.mkdir(parents=True, exist_ok=True)
    manifest = []
    total = 0
    for (cx, cz) in sorted(chunks):
        ch = chunks[(cx, cz)]
        # tile DEM 34x34 (elevação absoluta amostrada da grade 15 m)
        dem = array("f", bytes(4 * DEM_TILE_N * DEM_TILE_N))
        for iz in range(DEM_TILE_N):
            z = cz * CELL + (iz + 0.5) * (CELL / DEM_TILE_N)
            lat = ORIGIN_LAT - z / MLAT
            for ix in range(DEM_TILE_N):
                x = cx * CELL + (ix + 0.5) * (CELL / DEM_TILE_N)
                lon = ORIGIN_LON + x / MLON
                dem[iz * DEM_TILE_N + ix] = dem_sample(dem_meta, dem_arr, lon, lat)

        sections = {}
        parts = []
        offset = 0

        def add_section(name, data_bytes):
            nonlocal offset
            sections[name] = {"off": offset, "len": len(data_bytes)}
            parts.append(data_bytes)
            offset += len(data_bytes)

        add_section("roadCoords", array("f", ch["roadCoords"]).tobytes())
        add_section("roadIdx", array("H", ch["roadIdx"]).tobytes())
        add_section("waterCoords", array("f", ch["waterCoords"]).tobytes())
        add_section("bRingCoords", array("f", ch["bRingCoords"]).tobytes())
        add_section("bRingStarts", array("I", ch["bRingStarts"]).tobytes())
        add_section("bHeights", array("f", ch["bHeights"]).tobytes())
        add_section("placeCoords", array("f", ch["placeCoords"]).tobytes())
        add_section("dem", dem.tobytes())
        header = {
            "cx": cx, "cz": cz, "cell": CELL,
            "roadNames": ch["roadNames"], "placeMeta": ch["placeMeta"], "bIds": ch["bIds"],
            "counts": {
                "roads": len(ch["roadIdx"]), "buildings": len(ch["bHeights"]),
                "places": len(ch["placeMeta"]), "water": len(ch["waterCoords"]) // 4,
            },
            "demN": DEM_TILE_N,
            "sections": sections,
        }
        hj = json.dumps(header, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        payload = struct.pack("<I", len(hj)) + hj + b"".join(parts)
        path = OUT / f"c{cx}_{cz}.bin"
        path.write_bytes(gzip.compress(payload, compresslevel=6))
        total += path.stat().st_size
        manifest.append({"cx": cx, "cz": cz, **header["counts"]})
    (OUT / "manifest.json").write_text(json.dumps({"cell": CELL, "format": 1, "chunks": manifest}), encoding="utf-8")
    print(f"[chunks500] {len(manifest)} blocos, {total/1e6:.1f} MB gzip total")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
