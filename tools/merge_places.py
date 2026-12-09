"""Funde estabelecimentos OSM + Overture Places num cadastro único pro jogo.

- OSM: data/processed/pois.geojson (shop/amenity/office/healthcare/tourism/leisure)
- Overture: data/raw/overture_places.geojson (py -m overturemaps download ...)
  filtre confidence < 0.30 (provável fechado/inexistente)
- Dedupe: mesmo lugar em ≤30 m com nome parecido (normalizado, razão ≥0,82 ou subconjunto de tokens)
- Encaixe no prédio: ponto dentro do polígono ou prédio mais próximo a ≤40 m
- Categoria unificada (padaria, farmácia, banco, mercado, restaurante, ...) pra fachada/letreiro

Saídas: data/processed/places_merged.geojson, web/data/places_core.geojson,
        reports/estabelecimentos.md
Uso: py tools\\merge_places.py
"""
import difflib
import json
import math
import re
import unicodedata
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OSM_POIS = ROOT / "data" / "processed" / "pois.geojson"
OVERTURE = ROOT / "data" / "raw" / "overture_places.geojson"
BUILDINGS = ROOT / "data" / "processed" / "buildings.geojson"
PROCESSED = ROOT / "data" / "processed"
WEBDATA = ROOT / "web" / "data"
REPORTS = ROOT / "reports"

ORIGIN_LAT, ORIGIN_LON = -22.4374, -42.9777
MLAT = 111320.0
MLON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))
CORE_BBOX = (-22.485, -43.03, -22.385, -42.935)
CONF_MIN = 0.30


def unaccent(s):
    return "".join(c for c in unicodedata.normalize("NFKD", s or "") if not unicodedata.combining(c))


LEGAL = {"ltda", "me", "epp", "eireli", "sa", "s", "a"}


def norm_name(s):
    s = unaccent(s).lower()
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    toks = [t for t in s.split() if t not in LEGAL]
    return " ".join(toks)


def to_xy(lon, lat):
    return ((lon - ORIGIN_LON) * MLON, (ORIGIN_LAT - lat) * MLAT)


RULES_RAW = [
    (("bakery",), "Padaria"),
    (("pharmacy",), "Farmácia"),
    (("bank", "atm", "financial"), "Banco"),
    (("supermarket", "grocery", "convenience", "market"), "Mercado"),
    (("restaurant", "cafe", "eatery", "fast_food", "pizza", "delicatessen", "biergarten", "bar", "pub"), "Restaurante"),
    (("hospital", "clinic", "doctor", "dentist", "health", "medical", "veterinary"), "Saúde"),
    (("school", "college", "university", "kindergarten", "place_of_learning"), "Educação"),
    (("place_of_worship", "church", "chapel", "temple", "synagogue", "mosque"), "Igreja"),
    (("hotel", "hostel", "lodging", "accommodation"), "Hotel"),
    (("fuel", "gas_station"), "Posto"),
    (("tourist_attraction", "tourism", "museum", "viewpoint", "historic_site", "attraction"), "Turismo"),
    (("fitness", "gym", "sports", "leisure", "playground", "park"), "Lazer"),
    (("car_repair", "automotive", "auto_parts"), "Oficina"),
    (("office", "company"), "Escritório"),
    (("shop", "store", "shopping", "mall", "retail", "fashion", "clothes"), "Loja"),
]
RULES_NAME = [
    (("padaria", "confeitaria", "doceria"), "Padaria"),
    (("farmacia", "drogaria"), "Farmácia"),
    (("banco",), "Banco"),
    (("mercado", "minimercado", "supermercado"), "Mercado"),
    (("restaurante", "lanchonete", "cantina", "bistro", "pizzaria"), "Restaurante"),
    (("hospital", "clinica", "consultorio"), "Saúde"),
    (("escola", "colegio", "universidade"), "Educação"),
    (("igreja", "capela", "parquia", "paroquia"), "Igreja"),
    (("hotel", "pousada"), "Hotel"),
    (("posto de combustivel", "posto shell", "posto ipiranga"), "Posto"),
]


def categorize(raw, name):
    raw_l = unaccent(raw or "").lower()
    for keys, cat in RULES_RAW:
        if any(k in raw_l for k in keys):
            return cat
    name_l = unaccent(name or "").lower()
    for keys, cat in RULES_NAME:
        if any(k in name_l for k in keys):
            return cat
    shop_raw = raw_l
    if shop_raw:
        return "Loja" if shop_raw.startswith("shop") or "_store" in shop_raw else "Serviço"
    return "Serviço"


def name_similar(a_norm, b_norm):
    if not a_norm or not b_norm:
        return False
    if a_norm == b_norm:
        return True
    ta, tb = set(a_norm.split()), set(b_norm.split())
    if ta and tb and (ta <= tb or tb <= ta):
        return True
    return difflib.SequenceMatcher(None, a_norm, b_norm).ratio() >= 0.82


def point_in_ring(lon, lat, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


def main():
    osm = json.loads(OSM_POIS.read_text(encoding="utf-8"))["features"]
    ov = json.loads(OVERTURE.read_text(encoding="utf-8"))["features"]
    buildings = json.loads(BUILDINGS.read_text(encoding="utf-8"))["features"]

    # índice de prédios por célula de 60 m (pelo centroide)
    bld_xy = []
    bld_grid = {}
    for b in buildings:
        ring = b["geometry"]["coordinates"][0]
        cx = sum(p[0] for p in ring) / len(ring)
        cy = sum(p[1] for p in ring) / len(ring)
        bld_xy.append((cx, cy, ring, b["properties"].get("osm_id")))
        key = (int(to_xy(cx, cy)[0] // 60), int(to_xy(cx, cy)[1] // 60))
        bld_grid.setdefault(key, []).append(len(bld_xy) - 1)

    def snap_building(lon, lat):
        x, z = to_xy(lon, lat)
        cx, cz = int(x // 60), int(z // 60)
        best = None
        for ix in (cx - 1, cx, cx + 1):
            for iz in (cz - 1, cz, cz + 1):
                for bi in bld_grid.get((ix, iz), []):
                    blon, blat, ring, oid = bld_xy[bi]
                    if point_in_ring(lon, lat, ring):
                        return oid, 0.0
                    bx, bz = to_xy(blon, blat)
                    d = math.hypot(bx - x, bz - z)
                    if best is None or d < best[1]:
                        best = (oid, d)
        if best and best[1] <= 40:
            return best
        return None, None

    records = []
    grid = {}

    def grid_add(rec):
        x, z = to_xy(rec["lon"], rec["lat"])
        rec["_x"], rec["_z"] = x, z
        rec["_norm"] = norm_name(rec["name"])
        key = (int(x // 30), int(z // 30))
        rec["_key"] = key
        grid.setdefault(key, []).append(rec)
        records.append(rec)

    for f in osm:
        lon, lat = f["geometry"]["coordinates"]
        grid_add({
            "name": f["properties"]["name"], "lon": lon, "lat": lat,
            "category": categorize(f["properties"].get("kind", ""), f["properties"]["name"]),
            "raw": f["properties"].get("kind", ""),
            "sources": ["osm"], "osm_id": f["properties"].get("osm_id"),
            "overture_id": None, "confidence": None,
        })

    dropped_low = 0
    merged_into_osm = 0
    added_new = 0
    for f in ov:
        pr = f["properties"]
        name = (pr.get("names") or {}).get("primary")
        if not name:
            continue
        conf = pr.get("confidence") or 0
        if conf < CONF_MIN:
            dropped_low += 1
            continue
        lon, lat = f["geometry"]["coordinates"]
        tax = pr.get("taxonomy") or {}
        raw = tax.get("primary") or pr.get("basic_category") or ""
        x, z = to_xy(lon, lat)
        norm = norm_name(name)
        found = None
        cx, cz = int(x // 30), int(z // 30)
        for ix in (cx - 1, cx, cx + 1):
            for iz in (cz - 1, cz, cz + 1):
                for rec in grid.get((ix, iz), []):
                    if math.hypot(rec["_x"] - x, rec["_z"] - z) <= 30 and name_similar(norm, rec["_norm"]):
                        found = rec
                        break
                if found:
                    break
            if found:
                break
        if found:
            if "overture" not in found["sources"]:
                found["sources"].append("overture")
                found["overture_id"] = f.get("id")
                found["confidence"] = round(conf, 2)
                merged_into_osm += 1
        else:
            grid_add({
                "name": name, "lon": lon, "lat": lat,
                "category": categorize(raw, name), "raw": raw,
                "sources": ["overture"], "osm_id": None,
                "overture_id": f.get("id"), "confidence": round(conf, 2),
            })
            added_new += 1

    snapped = 0
    out_features = []
    for rec in records:
        boid, dist = snap_building(rec["lon"], rec["lat"])
        if boid is not None:
            snapped += 1
        out_features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [rec["lon"], rec["lat"]]},
            "properties": {
                "name": rec["name"], "category": rec["category"], "raw_category": rec["raw"],
                "sources": rec["sources"], "osm_id": rec["osm_id"], "overture_id": rec["overture_id"],
                "confidence": rec["confidence"], "building_osm_id": boid,
                "snap_m": round(dist, 1) if dist is not None else None,
            },
        })

    def dump(features, path):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False), encoding="utf-8")
        print(f"[merge] {len(features)} -> {path.relative_to(ROOT)}")

    dump(out_features, PROCESSED / "places_merged.geojson")
    s, w, n, e = CORE_BBOX
    core = [f for f in out_features if s <= f["geometry"]["coordinates"][1] <= n and w <= f["geometry"]["coordinates"][0] <= e]
    dump(core, WEBDATA / "places_core.geojson")

    cat_counts = Counter(f["properties"]["category"] for f in out_features)
    src_counts = Counter(tuple(f["properties"]["sources"]) for f in out_features)
    centro_only = [f for f in core if f["properties"]["sources"] == ["overture"]]
    centro_only.sort(key=lambda f: f["properties"]["name"])
    lines = [
        "# Estabelecimentos — fontes e merge",
        "",
        f"- OSM (nomeados): {len(osm)}",
        f"- Overture Places no recorte: {len(ov)} (descartados por confidence < {CONF_MIN}: {dropped_low})",
        f"- Mesclados no mesmo lugar (ate 30 m + nome parecido): {merged_into_osm}",
        f"- Novos só do Overture: {added_new}",
        f"- **Total unificado: {len(out_features)}** (núcleo web: {len(core)})",
        f"- Encaixados num prédio (dentro ou ate 40 m): {snapped} ({snapped / max(1, len(out_features)):.0%})",
        "",
        "## Por fonte",
        "",
    ]
    for src, c in src_counts.most_common():
        lines.append(f"- {' + '.join(src)}: {c}")
    lines += ["", "## Por categoria", ""]
    for cat, c in cat_counts.most_common():
        lines.append(f"- {cat}: {c}")
    lines += ["", "## Só no Overture, no núcleo (amostra alfabética)", ""]
    for f in centro_only[:20]:
        lines.append(f"- {f['properties']['name']} ({f['properties']['category']})")
    lines += [
        "",
        "## Pendências",
        "",
        "- Receita Federal/CNPJ: cadastro completo, mas endereço sem coordenada — geocodificar por match no endereço OSM/Overture é a próxima etapa.",
        "- Foursquare: exige cadastro no Hugging Face; parte já está no Overture.",
        "- Letreiros com o nome no jogo: ver renderer de texto sobre a fachada (próxima etapa visual).",
        "",
    ]
    REPORTS.mkdir(parents=True, exist_ok=True)
    (REPORTS / "estabelecimentos.md").write_text("\n".join(lines), encoding="utf-8")
    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
