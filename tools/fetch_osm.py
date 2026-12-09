"""Baixa o recorte do OpenStreetMap de Teresópolis.

Fonte primária: API oficial do OSM (/api/0.6/map por bbox), em grade 2x2 com
overlap e checkpoint por bloco. Fallback: Overpass do maps.mail.ru.
Resposta vazia/sem elementos é tratada como erro (nunca vira checkpoint).

Saída: data/raw/overpass_slice.json (nodes com lat/lon, ways com refs de nós)
Uso:  py tools\\fetch_osm.py [--force]
"""
import argparse
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "raw" / "overpass_slice.json"
TILE_DIR = ROOT / "data" / "raw" / "tiles"

# Recorte do município inteiro de Teresópolis + margem (S, W, N, E)
BBOX = (-22.75, -43.25, -22.25, -42.70)

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) teresopolis-openworld/0.1",
    "Accept": "application/json",
}

OVERPASS_FALLBACK = "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
QUERY_TEMPLATE = """
[out:json][timeout:180];
(
  way["highway"]({s},{w},{n},{e});
  way["building"]({s},{w},{n},{e});
  node["amenity"]({s},{w},{n},{e});
  way["amenity"]({s},{w},{n},{e});
  node["shop"]({s},{w},{n},{e});
  way["shop"]({s},{w},{n},{e});
  node["tourism"]({s},{w},{n},{e});
  node["leisure"]({s},{w},{n},{e});
  way["waterway"]({s},{w},{n},{e});
  way["natural"="water"]({s},{w},{n},{e});
  node["place"]({s},{w},{n},{e});
  relation["boundary"="administrative"]["admin_level"~"^(8|9|10)$"]({s},{w},{n},{e});
);
out geom;
"""


def get_json(url: str, timeout=240) -> dict:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    elements = data.get("elements")
    if not elements:
        raise RuntimeError(f"resposta sem elementos de {url[:80]}")
    return data


def fetch_tile(s, w, n, e) -> dict:
    last_err = None
    bbox = f"{w},{s},{e},{n}"
    osm_url = f"https://api.openstreetmap.org/api/0.6/map?bbox={bbox}"
    for attempt in range(5):
        try:
            print(f"[fetch] OSM API tile S{s} W{w} N{n} E{e} (tentativa {attempt + 1})", flush=True)
            return get_json(osm_url)
        except urllib.error.HTTPError as exc:
            last_err = exc
            try:
                body = exc.read().decode("utf-8", "replace")[:160]
            except Exception:
                body = ""
            print(f"[fetch] falhou HTTP {exc.code}: {body}", file=sys.stderr, flush=True)
            if exc.code == 400:
                break  # limite de 50k nós: retry não resolve, vai pro fallback
            time.sleep(6 * (attempt + 1))
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            print(f"[fetch] falhou: {exc}", file=sys.stderr, flush=True)
            time.sleep(6 * (attempt + 1))

    query = QUERY_TEMPLATE.format(s=s, w=w, n=n, e=e)
    fallback_url = OVERPASS_FALLBACK + "?" + urllib.parse.urlencode({"data": query})
    for attempt in range(6):
        try:
            print(f"[fetch] fallback Overpass mail.ru (tentativa {attempt + 1})", flush=True)
            return get_json(fallback_url, timeout=300)
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            print(f"[fetch] falhou: {exc}", file=sys.stderr, flush=True)
            time.sleep(10 * (attempt + 1))
    raise RuntimeError(f"Tile ({s},{w},{n},{e}) falhou em todas as fontes: {last_err}")


def tiles():
    s, w, n, e = BBOX
    ov = 0.004  # overlap em graus pra não perder elemento na emenda
    lat_edges = [s + (n - s) * i / 3 for i in range(4)]
    lon_edges = [w + (e - w) * j / 3 for j in range(4)]
    boxes = []
    for r in range(3):
        for c in range(3):
            ts = lat_edges[r] - (ov if r > 0 else 0)
            tn = lat_edges[r + 1] + (ov if r < 2 else 0)
            tw = lon_edges[c] - (ov if c > 0 else 0)
            te = lon_edges[c + 1] + (ov if c < 2 else 0)
            boxes.append((ts, tw, tn, te))
    yield from enumerate(boxes)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="baixa tudo de novo, ignorando checkpoints")
    args = ap.parse_args()

    if OUT.exists() and not args.force:
        print(f"[fetch] já existe, pulando: {OUT} (use --force para baixar de novo)")
        return 0

    TILE_DIR.mkdir(parents=True, exist_ok=True)
    merged = {}
    for idx, (ts, tw, tn, te) in tiles():
        tile_path = TILE_DIR / f"osmapi_tile_{idx}.json"
        if tile_path.exists() and not args.force:
            data = json.loads(tile_path.read_text(encoding="utf-8"))
            if not data.get("elements"):
                raise RuntimeError(f"checkpoint vazio/corrompido: {tile_path} — rode com --force")
            print(f"[fetch] bloco {idx}: checkpoint {tile_path.name}", flush=True)
        else:
            data = fetch_tile(ts, tw, tn, te)
            tile_path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            print(f"[fetch] bloco {idx}: {len(data.get('elements', []))} elementos", flush=True)
        for el in data.get("elements", []):
            merged[(el["type"], el["id"])] = el

    OUT.parent.mkdir(parents=True, exist_ok=True)
    payload = {"elements": list(merged.values())}
    OUT.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    print(f"[fetch] {len(merged)} elementos únicos -> {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
