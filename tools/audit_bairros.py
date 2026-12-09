"""Audita a presença dos bairros de Teresópolis no recorte OSM atual.

Compara a lista oficial de bairros com os elementos do raw do jogo:
place=* (nó/centroide), relações de limite administrativo e nomes em
qualquer elemento. Saída: reports/bairros.md
Uso: py tools\\audit_bairros.py
"""
import json
import re
import unicodedata
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "overpass_slice.json"
REPORTS = ROOT / "reports"

BAIRROS = [
    "40 Casas", "Agriões", "Água Quente", "Albuquerque", "Alto", "Álvaro Paná",
    "Andradas", "Arrieiro", "Bairro dos Artistas", "Bairro dos Funcionários",
    "Barra do Imbuí", "Beira Linha", "Bonsucesso", "Brejal", "Caleme",
    "Campo Grande", "Canoas", "Castelinho", "Caxambu", "Comary", "Coreia",
    "Corta Vento", "Cruzeiro", "Ermitage", "Fazendinha", "Feo", "Fischer",
    "Fonte Santa", "Golf", "Granja Florestal", "Granja Guarani", "Imbiú",
    "Jardim Meudon", "Jardim Pimenteiras", "Jardim Pinheiros", "Jardim Serrano",
    "Meudon", "Morro do Tiro", "Morro dos Pinheiros", "Mottas", "Paradiso",
    "Parque do Imbuí", "Parque Ermitage", "Parque Ingá", "Pedreira", "Perpétuo",
    "Pimentel", "Prata", "Prates", "Providência", "Quebra Frascos",
    "Quinta Lebrão", "Salaco", "Salaquinho", "Santa Rita", "São Pedro",
    "Sebastiana", "Serrinha", "Soberbo", "Suspiro", "Tijuca", "Três Córregos",
    "Vale Alpino", "Vale da Revolta", "Vale do Paraíso", "Vargem Grande",
    "Várzea", "Vieira", "Vila Muqui", "Vila Pião",
]
PLACE_KINDS = {"neighbourhood", "suburb", "quarter", "locality", "village", "hamlet", "isolated_dwelling", "borough", "allotments"}


def norm(s):
    s = "".join(c for c in unicodedata.normalize("NFKD", s or "") if not unicodedata.combining(c))
    s = re.sub(r"[^a-z0-9 ]", " ", s.lower())
    return " ".join(s.split())


def tokens(s):
    return set(norm(s).split())


def main():
    data = json.loads(RAW.read_text(encoding="utf-8"))
    elements = data.get("elements", [])
    nodes = {el["id"]: (el["lon"], el["lat"]) for el in elements if el["type"] == "node"}

    places = []      # (nome, lat, lon, kind)
    relations = []   # (nome, lat|None, lon|None)
    named_any = defaultdict(int)
    for el in elements:
        tags = el.get("tags", {})
        name = tags.get("name")
        if name:
            named_any[norm(name)] += 1
        if el["type"] == "node" and tags.get("place") in PLACE_KINDS and name:
            places.append((name, el["lat"], el["lon"], tags["place"]))
        elif el["type"] == "relation" and tags.get("boundary") == "administrative" and name:
            pts = []
            for m in el.get("members", []):
                if m.get("type") == "node" and m.get("ref") in nodes:
                    pts.append(nodes[m["ref"]])
                if len(pts) > 300:
                    break
            if pts:
                relations.append((name, sum(p[1] for p in pts) / len(pts), sum(p[0] for p in pts) / len(pts)))
            else:
                relations.append((name, None, None))

    geo_by_norm = {}
    loc_path = ROOT / "data" / "processed" / "localities.geojson"
    if loc_path.exists():
        for f in json.loads(loc_path.read_text(encoding="utf-8"))["features"]:
            p = f["properties"]
            lon, lat = f["geometry"]["coordinates"]
            if p.get("list_name"):
                geo_by_norm[norm(p["list_name"])] = (lat, lon)
            geo_by_norm.setdefault(norm(p["name"]), (lat, lon))

    rows = []
    counts = {"place": 0, "place_aprox": 0, "relation": 0, "outro_nome": 0, "ausente": 0}
    for bairro in BAIRROS:
        nb = norm(bairro)
        tb = tokens(bairro)
        hit = None
        status = None
        for nome, lat, lon, kind in places:
            if norm(nome) == nb:
                hit = (nome, lat, lon, kind)
                status = "place"
                break
        if not hit:
            for nome, lat, lon, kind in places:
                tt = tokens(nome)
                if tt and (tt <= tb or tb <= tt):
                    hit = (nome, lat, lon, kind)
                    status = "place (aprox.)"
                    break
        if not hit:
            for nome, lat, lon in relations:
                if norm(nome) == nb:
                    hit = (nome, lat, lon, "limite")
                    status = "limite adm."
                    break
        if not hit and nb in geo_by_norm:
            glat, glon = geo_by_norm[nb]
            hit = (bairro, glat, glon, "geonames")
            status = "geonames"
        if not hit and named_any.get(nb):
            hit = (bairro, None, None, f"{named_any[nb]} elem(s)")
            status = "outros"
        if not hit:
            status = "AUSENTE"
        counts[status.split(" ")[0]] = counts.get(status.split(" ")[0], 0) + 1
        rows.append((bairro, status, hit))

    lines = [
        "# Bairros de Teresópolis — cobertura no OSM do jogo",
        "",
        f"- Total da lista: {len(BAIRROS)}",
        f"- Como `place` ( nó de bairro/localidade): {counts.get('place', 0)}",
        f"- Via GeoNames (localidades): {counts.get('geonames', 0)}",
        f"- Só em limite administrativo: {counts.get('limite', 0)}",
        f"- Só aparece em nome de outro elemento: {counts.get('outros', 0)}",
        f"- **Ausentes do recorte: {counts.get('AUSENTE', 0)}**",
        "",
        "| Bairro | Status | Coordenada encontrada |",
        "|---|---|---|",
    ]
    for bairro, status, hit in rows:
        coord = ""
        if hit and hit[1] is not None:
            coord = f"{hit[1]:.5f}, {hit[2]:.5f}"
        elif hit:
            coord = hit[3]
        lines.append(f"| {bairro} | {status} | {coord} |")
    lines.append("")
    REPORTS.mkdir(parents=True, exist_ok=True)
    out = REPORTS / "bairros.md"
    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"[bairros] total={len(BAIRROS)} place={counts.get('place',0)} limite={counts.get('limite',0)} outros={counts.get('outros',0)} ausentes={counts.get('AUSENTE',0)}")
    print(f"[bairros] -> {out.relative_to(ROOT)}")
    ausentes = [b for b, s, _ in rows if s == "AUSENTE"]
    print("[bairros] ausentes:", ", ".join(ausentes))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
