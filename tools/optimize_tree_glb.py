"""Enxuga as texturas embutidas de um GLB (default: a árvore do kit urbano).

As imagens WebP do GLB são redimensionadas (bake da árvore -> 1024 px;
texturas do disco de chão -> 256 px) e regravadas, mantendo malhas,
materiais e acessores intactos — só os bufferViews das imagens mudam
de tamanho/deslocamento no chunk binário.

Uso:  py tools\\optimize_tree_glb.py [caminho/do/modelo.glb]
"""
import io
import json
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DEFAULT = ROOT / "web" / "assets" / "blendkit" / "city-tree" / "city-tree.glb"
QUALITY = 82


def max_dim_for(name: str) -> int:
    n = (name or "").lower()
    if "ground" in n or "forrest" in n:
        return 256
    return 1024


def shrink_image(raw: bytes, name: str) -> bytes:
    img = Image.open(io.BytesIO(raw))
    w, h = img.size
    cap = max_dim_for(name)
    if max(w, h) > cap:
        scale = cap / max(w, h)
        img = img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
    if img.mode not in ("RGB", "RGBA"):
        img = img.convert("RGBA")
    out = io.BytesIO()
    img.save(out, format="WEBP", quality=QUALITY, method=6)
    data = out.getvalue()
    return data if len(data) < len(raw) else raw


def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT
    data = path.read_bytes()
    magic, _ver, _len = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67, "nao e um GLB"
    clen, ctype = struct.unpack_from("<II", data, 12)
    assert ctype == 0x4E4F534A, "chunk JSON esperado"
    gltf = json.loads(data[20:20 + clen])
    bin_off = 20 + clen
    blen, _btype = struct.unpack_from("<II", data, bin_off)
    bin_data = data[bin_off + 8:bin_off + 8 + blen]

    # ORM (metallic/roughness) de folhagem/disco de chão: detalhe invisível a
    # metros de distância — sai, e metalness zera (o fator default do glTF é 1).
    for mat in gltf.get("materials", []):
        pbr = mat.get("pbrMetallicRoughness")
        if pbr and "metallicRoughnessTexture" in pbr:
            del pbr["metallicRoughnessTexture"]
            pbr["metallicFactor"] = 0.0
            pbr["roughnessFactor"] = 1.0
    used_tex = set()
    def collect_tex(obj):
        if isinstance(obj, dict):
            for k, v in obj.items():
                if k == "index" and isinstance(v, int):
                    used_tex.add(v)
                collect_tex(v)
        elif isinstance(obj, list):
            for v in obj:
                collect_tex(v)
    collect_tex(gltf.get("materials", []))
    used_images = set()
    for ti in used_tex:
        tex = gltf["textures"][ti]
        src = tex.get("source")
        if src is None:
            src = tex.get("extensions", {}).get("EXT_texture_webp", {}).get("source")
        if src is not None:
            used_images.add(src)
    print("texturas em uso:", sorted(used_tex), "imagens em uso:", sorted(used_images))

    views = gltf["bufferViews"]
    img_view = {}
    for ii, img in enumerate(gltf.get("images", [])):
        if "bufferView" in img:
            img_view[img["bufferView"]] = img.get("name", "")
            if ii not in used_images:
                img_view[img["bufferView"]] = None  # órfã (ORM removido): zera o view

    new_bin = bytearray()
    total_before = total_after = 0
    for i, bv in enumerate(views):
        start = bv.get("byteOffset", 0)
        raw = bytes(bin_data[start:start + bv["byteLength"]])
        if i in img_view and img_view[i] is None:
            print(f"img view[{i}]: descartada ({len(raw)/1024:.0f} KB)")
            bv["byteOffset"] = len(new_bin)
            bv["byteLength"] = 0
            continue
        if i in img_view:
            name = img_view[i]
            info = Image.open(io.BytesIO(raw))
            total_before += len(raw)
            shrunk = shrink_image(raw, name)
            total_after += len(shrunk)
            print(f"img[{i}] {name}: {info.size[0]}x{info.size[1]} {info.mode} "
                  f"{len(raw)/1024:.0f} KB -> {len(shrunk)/1024:.0f} KB (cap {max_dim_for(name)})")
            raw = shrunk
        while len(new_bin) % 4:
            new_bin.append(0)
        bv["byteOffset"] = len(new_bin)
        bv["byteLength"] = len(raw)
        new_bin.extend(raw)
    gltf["buffers"][0]["byteLength"] = len(new_bin)

    js = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    js += b" " * ((4 - len(js) % 4) % 4)
    bin_chunk = bytes(new_bin) + b"\x00" * ((4 - len(new_bin) % 4) % 4)
    out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_chunk))
    out += struct.pack("<II", len(js), 0x4E4F534A) + js
    out += struct.pack("<II", len(bin_chunk), 0x004E4942) + bin_chunk
    path.write_bytes(out)
    print(f"\nimagens: {total_before/1024:.0f} KB -> {total_after/1024:.0f} KB")
    print(f"{path.name}: {len(data)/1048576:.2f} MB -> {len(out)/1048576:.2f} MB")


if __name__ == "__main__":
    main()
