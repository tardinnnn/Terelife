"""Comando único de build do Terelife — roda o pipeline inteiro na ordem certa.

Uso:
  py tools\\build.py                  pipeline completo (OSM -> processado -> DEM -> chunks -> minimapa)
  py tools\\build.py --dry-run        só mostra o plano, não executa nada
  py tools\\build.py --only chunks500,dem_far   roda só essas etapas (na ordem do pipeline)
  py tools\\build.py --skip fetch,localities    pula etapas
  py tools\\build.py --force-fetch    fetch_osm com --force (ignora checkpoints, baixa tudo)
  py tools\\build.py --only blenderkit -- <args do script>   extras via --only (não entram no default)

Etapas fora do pipeline padrão (assets já versionados no repo) só via --only:
blenderkit (BlenderKit), rocketbox-fetch, rocketbox-glbs, optimize-tree,
audit (relatório de bairros), chunks-legacy (1 km, substituído pelo chunks500).

Pré-requisito do merge_places: data/raw/overture_places.geojson, baixado com
  py -m overturemaps download --bbox=-43.25,-22.75,-42.70,-22.25 -f geojson -o data/raw/overture_places.geojson
Se ele faltar mas places_merged.geojson já existir, a etapa é pulada (reusa o anterior).
O DEM tenta IBGE (build_dem_ibge) e cai pro Copernicus (build_dem) se falhar.
Servir o jogo continua separado: py tools\\serve.py
"""
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOOLS = ROOT / "tools"

# Ordem do pipeline (default=True entra no build completo).
STEPS = [
    {"name": "fetch",        "script": "fetch_osm.py",       "desc": "recorte OSM (data/raw)"},
    {"name": "process",      "script": "process_osm.py",     "desc": "GeoJSON limpo (data/processed + web/data/*_core)"},
    {"name": "merge_places", "script": "merge_places.py",    "desc": "OSM + Overture -> places_merged.geojson"},
    {"name": "dem",          "script": "build_dem_ibge.py",  "desc": "DEM IBGE -> web/data/dem.bin (fallback: Copernicus)", "fallback": "build_dem.py"},
    {"name": "dem_far",      "script": "build_dem_far.py",   "desc": "anel externo 90 m -> web/data/dem_far.bin"},
    {"name": "localities",   "script": "build_localities.py", "desc": "GeoNames -> web/data/localities_core.geojson"},
    {"name": "chunks500",    "script": "build_chunks500.py", "desc": "blocos binários 500 m -> web/chunks500/"},
    {"name": "minimap",      "script": "build_minimap.py",   "desc": "mapa do município -> web/data/minimap.jpg"},
    # fora do pipeline padrão (assets versionados; rodam só via --only):
    {"name": "blenderkit",      "script": "blenderkit_fetch.py",  "desc": "props BlenderKit -> web/assets/blendkit/", "default": False},
    {"name": "rocketbox-fetch", "script": "rocketbox_fetch.py",   "desc": "subconjunto Rocketbox -> web/assets/rocketbox/", "default": False},
    {"name": "rocketbox-glbs",  "script": "rocketbox_to_glb.py",  "desc": "FBX Rocketbox -> GLB", "default": False},
    {"name": "optimize-tree",   "script": "optimize_tree_glb.py", "desc": "enxuga texturas do GLB da árvore", "default": False},
    {"name": "audit",           "script": "audit_bairros.py",     "desc": "relatório de bairros (reports/bairros.md)", "default": False},
    {"name": "chunks-legacy",   "script": "build_chunks.py",      "desc": "blocos 1 km antigos (web/chunks/)", "default": False},
]

OVERTURE = ROOT / "data" / "raw" / "overture_places.geojson"
PLACES_MERGED = ROOT / "data" / "processed" / "places_merged.geojson"
OVERTURE_CMD = ("py -m overturemaps download --bbox=-43.25,-22.75,-42.70,-22.25 "
                "-f geojson -o data/raw/overture_places.geojson")


def run_script(script, extra_args=()):
    cmd = [sys.executable, str(TOOLS / script), *extra_args]
    print("  $", " ".join(cmd[1:]), flush=True)
    return subprocess.run(cmd, cwd=ROOT).returncode


def merge_places_precheck():
    """Retorna 'run', 'skip' ou levanta SystemExit com a instrução de download."""
    if OVERTURE.exists():
        return "run"
    if PLACES_MERGED.exists():
        print(f"  ! sem {OVERTURE.relative_to(ROOT)} — reusando places_merged.geojson anterior")
        return "skip"
    print("ERRO: falta o arquivo do Overture (pré-requisito do merge_places). Baixe com:")
    print(f"  {OVERTURE_CMD}")
    print("ou rode só as outras etapas com --skip merge_places (chunks500 precisa do places_merged).")
    sys.exit(2)


def main(argv):
    passthrough = []
    if "--" in argv:
        i = argv.index("--")
        passthrough, argv = argv[i + 1:], argv[:i]
    only, skip, force_fetch, dry = None, set(), False, False
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--only" and i + 1 < len(argv):
            only = {s.strip() for s in argv[i + 1].split(",") if s.strip()}
            i += 2
        elif a == "--skip" and i + 1 < len(argv):
            skip = {s.strip() for s in argv[i + 1].split(",") if s.strip()}
            i += 2
        elif a == "--force-fetch":
            force_fetch = True
            i += 1
        elif a == "--dry-run":
            dry = True
            i += 1
        elif a in ("-h", "--help"):
            print(__doc__)
            return 0
        else:
            print(f"argumento desconhecido: {a} (use --help)")
            return 2

    names = {s["name"] for s in STEPS}
    for bad in (only or set()) | skip:
        if bad not in names:
            print(f"etapa desconhecida: {bad}. Válidas: {', '.join(sorted(names))}")
            return 2

    if only is not None:
        plan = [s for s in STEPS if s["name"] in only]
    else:
        plan = [s for s in STEPS if s.get("default", True) and s["name"] not in skip]

    print(f"Terelife build — {len(plan)} etapa(s):")
    for s in plan:
        print(f"  {s['name']:<16} {s['desc']}")
    if dry:
        print("(dry-run: nada executado)")
        return 0

    results = []
    for idx, step in enumerate(plan, 1):
        name, script = step["name"], step["script"]
        print(f"\n[{idx}/{len(plan)}] {name} — {step['desc']}")
        if name == "merge_places":
            pre = merge_places_precheck()
            if pre == "skip":
                results.append((name, "skip", 0.0))
                continue
        args = []
        if name == "fetch" and force_fetch:
            args.append("--force")
        if len(plan) == 1 and passthrough:
            args += passthrough
        t0 = time.time()
        rc = run_script(script, args)
        if rc != 0 and step.get("fallback"):
            print(f"  ! {script} falhou (exit {rc}) — tentando fallback {step['fallback']}")
            rc = run_script(step["fallback"], args)
        dt = time.time() - t0
        results.append((name, "ok" if rc == 0 else f"FALHOU ({rc})", dt))
        if rc != 0:
            print(f"\nBuild parou em '{name}'. Resumo até aqui:")
            for n, st, d in results:
                print(f"  {n:<16} {st:<12} {d:.1f}s")
            return rc
    print("\nBuild completo:")
    for n, st, d in results:
        print(f"  {n:<16} {st:<12} {d:.1f}s")
    print("\nPra servir: py tools\\serve.py  ->  http://127.0.0.1:8765/")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
