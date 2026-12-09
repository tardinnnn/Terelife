"""Converte o raw do Overpass em GeoJSON limpo pro jogo + relatório + minimapa.

Entradas:  data/raw/overpass_slice.json
Saídas:
  data/processed/roads.geojson      vias (nome, classe, mão, lanes, ref)
  data/processed/buildings.geojson  prédios (altura estimada por pavimentos)
  data/processed/pois.geojson       pontos de interesse nomeados
  data/processed/water.geojson      rios/córregos e espelhos d'água
  web/data/*_core.geojson           recorte central pro protótipo web
  reports/parte1.md                 estatísticas do recorte
  reports/minimapa-centro.svg       minimapa das ruas do recorte
"""
import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "overpass_slice.json"
PROCESSED = ROOT / "data" / "processed"
WEBDATA = ROOT / "web" / "data"
REPORTS = ROOT / "reports"

# Núcleo do protótipo web (S, W, N, E) — Centro/Alto/Várzea
CORE_BBOX = (-22.485, -43.03, -22.385, -42.935)

DEFAULT_BUILDING_HEIGHT = 3.2  # metros por pavimento quando não há tag


def haversine_m(a, b):
    r = 6371000.0
    lat1, lon1 = math.radians(a[1]), math.radians(a[0])
    lat2, lon2 = math.radians(b[1]), math.radians(b[0])
    dlat, dlon = lat2 - lat1, lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def line_length_m(coords):
    return sum(haversine_m(coords[i], coords[i + 1]) for i in range(len(coords) - 1))


def parse_height_m(tags):
    raw = tags.get("height")
    if raw:
        m = re.match(r"^\s*([\d.,]+)", raw)
        if m:
            try:
                return float(m.group(1).replace(",", "."))
            except ValueError:
                pass
    levels_raw = tags.get("building:levels") or tags.get("levels")
    if levels_raw:
        m = re.match(r"^\s*([\d.,]+)", levels_raw)
        if m:
            try:
                return max(2.5, float(m.group(1).replace(",", ".")) * 3.1)
            except ValueError:
                pass
    if tags.get("building") in {"house", "residential"}:
        return DEFAULT_BUILDING_HEIGHT * 1.0
    return DEFAULT_BUILDING_HEIGHT * 1.5


def centroid(coords):
    xs = [c[0] for c in coords]
    ys = [c[1] for c in coords]
    return [sum(xs) / len(xs), sum(ys) / len(ys)]


def in_bbox(lon, lat, bbox):
    s, w, n, e = bbox
    return s <= lat <= n and w <= lon <= e


def feature(geom_type, coords, props):
    return {
        "type": "Feature",
        "geometry": {"type": geom_type, "coordinates": coords},
        "properties": props,
    }


def dump_geojson(features, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False),
        encoding="utf-8",
    )
    print(f"[process] {len(features):5d} features -> {path.relative_to(ROOT)}")


def filter_core(features):
    kept = []
    for f in features:
        geom = f["geometry"]
        coords = geom["coordinates"]
        flat = []

        def walk(c):
            if isinstance(c[0], (int, float)):
                flat.append(c)
            else:
                for sub in c:
                    walk(sub)

        walk(coords)
        if any(in_bbox(c[0], c[1], CORE_BBOX) for c in flat):
            kept.append(f)
    return kept


def make_minimap_svg(roads, buildings, pois, path):
    lons = [c[0] for f in roads for c in f["geometry"]["coordinates"]]
    lats = [c[1] for f in roads for c in f["geometry"]["coordinates"]]
    if not lons:
        return
    min_lon, max_lon, min_lat, max_lat = min(lons), max(lons), min(lats), max(lats)
    W, H = 1400, 1150

    def xy(lon, lat):
        x = (lon - min_lon) / (max_lon - min_lon) * W
        y = H - (lat - min_lat) / (max_lat - min_lat) * H
        return x, y

    colors = {
        "motorway": "#e74c3c", "trunk": "#e67e22", "primary": "#f39c12",
        "secondary": "#f1c40f", "tertiary": "#bdc3c7", "residential": "#ecf0f1",
    }
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">',
        f'<rect width="{W}" height="{H}" fill="#1e2b1e"/>',
    ]
    for b in buildings:
        ring = b["geometry"]["coordinates"][0]
        pts = " ".join(f"{xy(lon, lat)[0]:.1f},{xy(lon, lat)[1]:.1f}" for lon, lat in ring)
        parts.append(f'<polygon points="{pts}" fill="#8a8f7a" fill-opacity="0.55" stroke="none"/>')
    for r in roads:
        hw = r["properties"].get("highway", "residential")
        stroke = colors.get(hw, "#95a5a6")
        width = 6 if hw in ("motorway", "trunk", "primary") else 2.5
        pts = " ".join(f"{xy(lon, lat)[0]:.1f},{xy(lon, lat)[1]:.1f}" for lon, lat in r["geometry"]["coordinates"])
        parts.append(f'<polyline points="{pts}" fill="none" stroke="{stroke}" stroke-width="{width}" stroke-opacity="0.9"/>')
    for p in pois:
        lon, lat = p["geometry"]["coordinates"]
        x, y = xy(lon, lat)
        parts.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="4" fill="#ff5252"/>')
    clat, clon = CORE_BBOX[0], CORE_BBOX[1]
    x1, y1 = xy(CORE_BBOX[1], CORE_BBOX[3])
    x2, y2 = xy(CORE_BBOX[3], CORE_BBOX[0])
    parts.append(f'<rect x="{x1}" y="{y1}" width="{x2-x1}" height="{y2-y1}" fill="none" stroke="#ffffff" stroke-width="3" stroke-dasharray="14 8"/>')
    parts.append(f'<text x="20" y="34" font-family="monospace" font-size="26" fill="#ffffff">Teresópolis — recorte OSM (retângulo branco = núcleo do protótipo)</text>')
    parts.append("</svg>")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(parts), encoding="utf-8")
    print(f"[process] minimapa -> {path.relative_to(ROOT)}")


def main():
    data = json.loads(RAW.read_text(encoding="utf-8"))
    elements = data.get("elements", [])
    nodes = {el["id"]: (el["lon"], el["lat"]) for el in elements if el["type"] == "node"}

    def coords_of(el):
        geom = el.get("geometry")
        if geom:
            return [[g["lon"], g["lat"]] for g in geom]
        refs = el.get("nodes", [])
        return [[nodes[n][0], nodes[n][1]] for n in refs if n in nodes]

    roads, buildings, pois, water = [], [], [], []
    name_lengths = defaultdict(float)
    highway_counts = Counter()
    total_road_km = 0.0
    named_roads = 0

    for el in elements:
        tags = el.get("tags", {})
        coords = coords_of(el)
        if el["type"] == "way" and coords:
            if "highway" in tags:
                length = line_length_m(coords)
                total_road_km += length / 1000.0
                highway_counts[tags["highway"]] += 1
                name = tags.get("name") or tags.get("ref")
                if name:
                    named_roads += 1
                    name_lengths[name] += length
                roads.append(feature("LineString", coords, {
                    "name": tags.get("name"),
                    "ref": tags.get("ref"),
                    "highway": tags["highway"],
                    "oneway": tags.get("oneway"),
                    "lanes": tags.get("lanes"),
                    "surface": tags.get("surface"),
                    "length_m": round(length, 1),
                    "osm_id": el["id"],
                }))
            if "building" in tags or "building:part" in tags:
                if len(coords) >= 3 and coords[0] == coords[-1]:
                    buildings.append(feature("Polygon", [coords], {
                        "name": tags.get("name"),
                        "building": tags.get("building") or tags.get("building:part"),
                        "height_m": round(parse_height_m(tags), 1),
                        "amenity": tags.get("amenity"),
                        "shop": tags.get("shop"),
                        "osm_id": el["id"],
                    }))
            if "waterway" in tags:
                water.append(feature("LineString", coords, {
                    "name": tags.get("name"),
                    "waterway": tags["waterway"],
                    "osm_id": el["id"],
                }))
            elif tags.get("natural") == "water":
                water.append(feature("Polygon", [coords], {
                    "name": tags.get("name"),
                    "waterway": "lake",
                    "osm_id": el["id"],
                }))
            if ("amenity" in tags or "shop" in tags or "office" in tags or "healthcare" in tags) and tags.get("name"):
                pois.append(feature("Point", centroid(coords), {
                    "name": tags["name"],
                    "kind": tags.get("amenity") or tags.get("shop") or tags.get("office") or tags.get("healthcare"),
                    "osm_id": el["id"],
                }))
        elif el["type"] == "node" and tags.get("name"):
            kind = tags.get("amenity") or tags.get("shop") or tags.get("office") or tags.get("healthcare") or tags.get("tourism") or tags.get("leisure")
            if kind:
                pois.append(feature("Point", [el["lon"], el["lat"]], {
                    "name": tags["name"],
                    "kind": kind,
                    "osm_id": el["id"],
                }))

    dump_geojson(roads, PROCESSED / "roads.geojson")
    dump_geojson(buildings, PROCESSED / "buildings.geojson")
    dump_geojson(pois, PROCESSED / "pois.geojson")
    dump_geojson(water, PROCESSED / "water.geojson")

    dump_geojson(filter_core(roads), WEBDATA / "roads_core.geojson")
    dump_geojson(filter_core(buildings), WEBDATA / "buildings_core.geojson")
    dump_geojson(filter_core(water), WEBDATA / "water_core.geojson")
    dump_geojson(filter_core(pois), WEBDATA / "pois_core.geojson")

    top_names = sorted(name_lengths.items(), key=lambda kv: -kv[1])[:15]
    report = [
        "# Teresópolis Open World — Relatório Parte 1 (dados OSM)",
        "",
        f"- Elementos brutos do Overpass: {len(elements)}",
        f"- Vias: {len(roads)} ({total_road_km:.1f} km no recorte)",
        f"- Vias nomeadas (nome ou ref): {named_roads} ({named_roads / max(1, len(roads)):.0%})",
        f"- Prédios: {len(buildings)}",
        f"- POIs nomeados: {len(pois)}",
        f"- Água (rios/lagos): {len(water)}",
        "",
        "## Classes de via",
        "",
    ]
    for hw, count in highway_counts.most_common():
        report.append(f"- `{hw}`: {count}")
    report += ["", "## Ruas mais longas no recorte (nome/ref × km)", ""]
    for name, length in top_names:
        report.append(f"- {name}: {length / 1000:.1f} km")
    report += [
        "",
        "## Limitações conhecidas desta parte",
        "",
        "- Cobertura de prédios do OSM em Teresópolis é esparsa: só 951 ways `building` no recorte inteiro (conferido no raw; apenas 1 em relação). Complemento com footprints externos (Overture/Microsoft) é uma parte própria.",
        "- Altura sem tag usa estimativa por pavimentos (3,1 m/pavimento).",
        "- Sem elevação ainda: relevo da serra é a Parte 2 (DEM).",
        "- Crédito obrigatório: © OpenStreetMap contributors (ODbL).",
        "",
    ]
    REPORTS.mkdir(parents=True, exist_ok=True)
    (REPORTS / "parte1.md").write_text("\n".join(report), encoding="utf-8")
    print("\n".join(report))

    make_minimap_svg(roads, buildings, pois, REPORTS / "minimapa-centro.svg")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
