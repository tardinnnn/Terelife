"""Divide o município em blocos de 1x1 km pra streaming no navegador.

Lê os GeoJSON processados (data/processed) e escreve web/chunks/c{cx}_{cz}.json
com formato compacto próprio:
  roads:    {names:[[nome,ref,highway]...], segs:[[ni,lon1,lat1,lon2,lat2]...]}
  buildings:[{id,h,ring:[[lon,lat]...]}]
  places:   [[lon,lat,nome,categoria,fontes,osm_id,overture_id,building_id]...]
  water:    [[lon1,lat1,lon2,lat2]...]
+ web/chunks/manifest.json. O navegador só carrega os blocos perto do jogador.
Uso:  py tools\\build_chunks.py
"""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PROCESSED = ROOT / "data" / "processed"
OUT = ROOT / "web" / "chunks"

ORIGIN_LAT, ORIGIN_LON = -22.4374, -42.9777
MLAT = 111320.0
MLON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))
CELL = 1000


def to_xy(lon, lat):
    return ((lon - ORIGIN_LON) * MLON, (ORIGIN_LAT - lat) * MLAT)


def cell_of(lon, lat):
    x, z = to_xy(lon, lat)
    return (int(math.floor(x / CELL)), int(math.floor(z / CELL)))


def r6(v):
    return round(v, 6)


def main():
    roads = json.loads((PROCESSED / "roads.geojson").read_text(encoding="utf-8"))["features"]
    buildings = json.loads((PROCESSED / "buildings.geojson").read_text(encoding="utf-8"))["features"]
    places = json.loads((PROCESSED / "places_merged.geojson").read_text(encoding="utf-8"))["features"]
    water = json.loads((PROCESSED / "water.geojson").read_text(encoding="utf-8"))["features"]

    chunks = {}

    def chunk(cx, cz):
        return chunks.setdefault((cx, cz), {"names": [], "name_idx": {}, "segs": [], "buildings": [], "places": [], "water": []})

    def name_index(ch, props):
        key = (props.get("name") or "", props.get("ref") or "", props.get("highway") or "")
        if key not in ch["name_idx"]:
            ch["name_idx"][key] = len(ch["names"])
            ch["names"].append(list(key))
        return ch["name_idx"][key]

    # ruas e água: fatiar por segmento (ponto médio no bloco)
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
                        ch["water"].append([r6(lon1), r6(lat1), r6(lon2), r6(lat2)])
                    else:
                        ch["segs"].append([name_index(ch, f["properties"]), r6(lon1), r6(lat1), r6(lon2), r6(lat2)])

    for b in buildings:
        ring = b["geometry"]["coordinates"][0]
        cx, cz = cell_of(sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))
        chunk(cx, cz)["buildings"].append({
            "id": b["properties"].get("osm_id"),
            "h": b["properties"].get("height_m", 4),
            "ring": [[r6(p[0]), r6(p[1])] for p in ring],
        })

    for p in places:
        lon, lat = p["geometry"]["coordinates"]
        cx, cz = cell_of(lon, lat)
        pr = p["properties"]
        chunk(cx, cz)["places"].append([
            r6(lon), r6(lat), pr.get("name", ""), pr.get("category", "Serviço"),
            "+".join(pr.get("sources", [])), pr.get("osm_id") or 0,
            pr.get("overture_id") or "", pr.get("building_osm_id") or 0,
        ])

    OUT.mkdir(parents=True, exist_ok=True)
    manifest = []
    total_bytes = 0
    for (cx, cz) in sorted(chunks):
        ch = chunks[(cx, cz)]
        payload = {
            "cx": cx, "cz": cz,
            "roadNames": ch["names"], "roadSegs": ch["segs"],
            "buildings": ch["buildings"], "places": ch["places"], "waterSegs": ch["water"],
        }
        path = OUT / f"c{cx}_{cz}.json"
        path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        total_bytes += path.stat().st_size
        manifest.append({"cx": cx, "cz": cz, "roads": len(ch["segs"]), "buildings": len(ch["buildings"]), "places": len(ch["places"]), "water": len(ch["water"])})
    (OUT / "manifest.json").write_text(json.dumps({"cell": CELL, "chunks": manifest}), encoding="utf-8")
    print(f"[chunks] {len(manifest)} blocos, {total_bytes/1e6:.1f} MB total em web/chunks/")
    nonempty = [m for m in manifest if m["buildings"] > 50]
    print(f"[chunks] blocos urbanos (>50 predios): {len(nonempty)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
