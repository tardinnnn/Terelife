"""Localidades/bairros de Teresópolis a partir do GeoNames (CC BY 4.0).

Baixa o dump BR do GeoNames, filtra os lugares habitados (feature class P)
no recorte do município e marca os que casam com a lista oficial de bairros
(tools/audit_bairros.py). Saídas: data/processed/localities.geojson e
web/data/localities_core.geojson. Uso: py tools\\build_localities.py
"""
import sys
import unicodedata
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from audit_bairros import BAIRROS, norm  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "raw"
ZIP_PATH = RAW_DIR / "geonames_BR.zip"
INNER = RAW_DIR / "BR.txt"
URL = "https://download.geonames.org/export/dump/BR.zip"
S, W, ND, E = -22.75, -43.25, -22.25, -42.70


def main():
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    if not ZIP_PATH.exists() or ZIP_PATH.stat().st_size < 1_000_000:
        import urllib.request
        req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0 terelife/0.1"})
        with urllib.request.urlopen(req, timeout=600) as r:
            ZIP_PATH.write_bytes(r.read())
        print(f"[geonames] baixado {ZIP_PATH.stat().st_size/1e6:.0f} MB")
    if not INNER.exists():
        with zipfile.ZipFile(ZIP_PATH) as z:
            z.extract("BR.txt", RAW_DIR)

    wanted = {norm(b): b for b in BAIRROS}
    features = []
    matched = set()
    with INNER.open(encoding="utf-8", errors="replace") as fh:
        for line in fh:
            cols = line.rstrip("\n").split("\t")
            if len(cols) < 15 or cols[6] not in ("P", "L"):
                continue
            lat, lon = float(cols[4]), float(cols[5])
            if not (S <= lat <= ND and W <= lon <= E):
                continue
            name = cols[1]
            hit_norm = norm(name) if norm(name) in wanted else None
            if not hit_norm:
                for alt in cols[3].split(","):
                    if norm(alt) in wanted:
                        hit_norm = norm(alt)
                        break
            on_list = hit_norm is not None
            if on_list:
                matched.add(wanted[hit_norm])
            features.append({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [lon, lat]},
                "properties": {
                    "name": name, "asciiname": cols[2], "feature_code": cols[7],
                    "geoname_id": cols[0], "on_list": on_list,
                    "list_name": wanted.get(hit_norm) if hit_norm else None,
                },
            })
    import json
    for dest in [ROOT / "data" / "processed" / "localities.geojson", ROOT / "web" / "data" / "localities_core.geojson"]:
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False), encoding="utf-8")
    print(f"[geonames] {len(features)} lugares P no recorte; da lista oficial: {len(matched)}/{len(BAIRROS)}")
    print("[geonames] casados:", ", ".join(sorted(matched)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
