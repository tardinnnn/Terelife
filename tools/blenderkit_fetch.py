#!/usr/bin/env python
"""Baixa props glTF do BlenderKit pra web/assets/blendkit/ (jogo three.js).

O download exige a API key da conta gratuita do BlenderKit:
  1. crie conta em https://www.blendkit.com/register/
  2. perfil -> API key -> copie
  3. defina BLENDKIT_API_KEY (ou --key CHAVE)

Uso:
  py tools/blenderkit_fetch.py                 # interação (pede a chave)
  py tools/blenderkit_fetch.py --key SUA_CHAVE
  $env:BLENDKIT_API_KEY="..."; py tools/blenderkit_fetch.py

Sem chave: a busca pública roda, os picks gratuitos são documentados no
manifest como pendentes, e nada é baixado (a API responde 403 sem token).
Com chave: baixa o arquivo fileType=gltf (zip) do primeiro asset gratuito
de cada consulta, extrai e atualiza web/assets/blendkit/manifest.json.
Pra ver no jogo: abrir com ?blendkit na URL.

Alternativa já usada neste repo (sessão logada no navegador): o endpoint
/api/v1/downloads/<uuid>/ responde 200 com {filePath: CDN assinado do .glb}
quando recebe ?scene_uuid=<uuid-aleatório> + cookies da sessão — foi assim
que Cafe Chair, Apt Cafe Table - Round e Street lamp entraram (2026-12).
"""
import io
import json
import os
import sys
import urllib.parse
import urllib.request
import zipfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web", "assets", "blendkit")
API = "https://www.blendkit.com/api/v1"

WANTED = [
    {"slot": "cafeChair", "query": "cafe chair"},
    {"slot": "cafeTable", "query": "cafe table round"},
    {"slot": "streetLamp", "query": "street lamp"},
]


def api_get(path, key=None):
    headers = {"User-Agent": "terelife-blendkit-fetch"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    req = urllib.request.Request(f"{API}/{path}", headers=headers)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read(), r.headers.get("Content-Type", "")


def search(query, key):
    data, _ = api_get(f"search/?query={urllib.parse.quote(query)}&asset_type=model", key)
    return json.loads(data).get("results", [])


def pick_free(results):
    for r in results:
        if r.get("isFree") and r.get("canDownload"):
            return r
    return results[0] if results else None


def main():
    key = os.environ.get("BLENDKIT_API_KEY")
    args = sys.argv[1:]
    if "--key" in args:
        key = args[args.index("--key") + 1]
    if not key and "--no-key" not in args:
        print("Sem BLENDKIT_API_KEY: defina a chave (conta gratuita em blendkit.com -> perfil -> API key),")
        print("ex.:  $env:BLENDKIT_API_KEY=\"sua-chave\"; py tools\\blenderkit_fetch.py")
        print("Rodando só a busca pública e registrando os picks como pendentes.\n")

    os.makedirs(ROOT, exist_ok=True)
    manifest_path = os.path.join(ROOT, "manifest.json")
    manifest = {"props": []}
    if os.path.exists(manifest_path):
        try:
            with open(manifest_path, encoding="utf-8") as f:
                manifest = json.load(f)
        except Exception:
            pass
    by_slot = {p.get("slot"): p for p in manifest.get("props", [])}

    for want in WANTED:
        results = search(want["query"], key)
        asset = pick_free(results)
        if not asset:
            print(f"{want['slot']}: nada encontrado pra '{want['query']}'")
            continue
        slug = (asset.get("name") or want["slot"]).lower().replace(" ", "-")
        slug = "".join(c for c in slug if c.isalnum() or c == "-")
        entry = {
            "id": slug,
            "slot": want["slot"],
            "name": asset.get("displayName") or asset.get("name"),
            "license": asset.get("license"),
            "sourceUrl": asset.get("url"),
            "assetBaseId": asset.get("assetBaseId"),
            "downloaded": False,
        }
        gltf_file = next((f for f in asset.get("files", []) if f.get("fileType") == "gltf"), None)
        if key and gltf_file:
            print(f"baixando {entry['name']} (slot {want['slot']})...")
            # endpoint completo (downloadUrl já é a URL final)
            headers = {"User-Agent": "terelife-blendkit-fetch", "Authorization": f"Bearer {key}"}
            req = urllib.request.Request(gltf_file["downloadUrl"], headers=headers)
            with urllib.request.urlopen(req, timeout=180) as r:
                payload = r.read()
            out_dir = os.path.join(ROOT, slug)
            os.makedirs(out_dir, exist_ok=True)
            try:
                with zipfile.ZipFile(io.BytesIO(payload)) as z:
                    z.extractall(out_dir)
            except zipfile.BadZipFile:
                with open(os.path.join(out_dir, "asset.glb"), "wb") as f:
                    f.write(payload)
            main_file = None
            for dirpath, _dirs, files in os.walk(out_dir):
                for fn in files:
                    if fn.lower().endswith(".glb"):
                        main_file = os.path.relpath(os.path.join(dirpath, fn), ROOT)
                        break
                if main_file:
                    break
            if not main_file:
                for dirpath, _dirs, files in os.walk(out_dir):
                    for fn in files:
                        if fn.lower().endswith(".gltf"):
                            main_file = os.path.relpath(os.path.join(dirpath, fn), ROOT)
                            break
                    if main_file:
                        break
            entry["file"] = main_file.replace(os.sep, "/")
            entry["downloaded"] = True
            print(f"  -> {entry['file']}")
        else:
            print(f"{want['slot']}: pick '{entry['name']}' (licença {entry.get('license')}) — aguardando API key pra baixar")
        by_slot[want["slot"]] = entry

    manifest["props"] = [by_slot[s["slot"]] for s in WANTED if s["slot"] in by_slot]
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    print(f"\nmanifest: {manifest_path}")
    print("No jogo: abrir com ?blendkit na URL (props do Mirante).")


if __name__ == "__main__":
    main()
