#!/usr/bin/env python
"""Converte avatares/animações Microsoft Rocketbox (FBX) -> GLB pro three.js.

Pipeline do ROCKETBOX_NPCS.md §3 (roda dentro do Blender, modo background):

    blender -b --python tools/rocketbox_to_glb.py -- <RocketboxRoot> <OutRoot> [AvatarId ...]
    ex.: blender -b --python tools/rocketbox_to_glb.py -- C:\\Rocketbox web\\assets\\rocketbox-glb

Pré-requisito: tools/rocketbox_fetch.py já baixou/converteu as texturas
(.tga -> .jpg/.png) pra web/assets/rocketbox/<AvatarId>/ — o script religa
os mapas por basename e empacota (pack_all) antes de exportar, então o
GLB sai autocontido. Sem as texturas convertidas, exporta com o que o FBX trouxer.

Regras: mantém só malhas lowpoly/midpoly (fallback: todas, se nenhum nome
casar), remove armas/equipamento letal (GDD 1.1), T-pose/A-pose do FBX,
Y-up, escala metros (FBX em cm), Draco quando o exporter suportar.
Meta < 3 MB por NPC. KTX2 depende da build do exporter; sem ele, o JPG
convertido já atende o web.
"""
import os
import re
import sys

try:
    import bpy
except ImportError:  # fora do Blender: só valida sintaxe com py_compile
    bpy = None

WEAPON_RE = re.compile(r"pistol|rifle|shotgun|weapon|gun|baton", re.I)
KEEP_RE = re.compile(r"lowpoly|midpoly", re.I)


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for block in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.images):
        for item in list(block):
            if item.users == 0:
                block.remove(item)


def import_fbx(path):
    bpy.ops.import_scene.fbx(filepath=path, use_anim=True)


def prune_objects():
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    keep_lod = [o for o in meshes if KEEP_RE.search(o.name)]
    removed = 0
    for obj in meshes:
        if WEAPON_RE.search(obj.name):
            bpy.data.objects.remove(obj, do_unlink=True)
            removed += 1
        elif keep_lod and obj not in keep_lod:
            bpy.data.objects.remove(obj, do_unlink=True)
            removed += 1
    # objetos vazios órfãos de LOD removido
    for obj in list(bpy.context.scene.objects):
        if obj.type == "EMPTY" and not obj.children:
            bpy.data.objects.remove(obj, do_unlink=True)
    print(f"  removidos {removed} objetos (LOD/armas)")


def relink_and_pack(textures_dir):
    """Aponta mapas .tga faltantes pros JPG/PNG convertidos e empacota tudo."""
    available = {}
    if os.path.isdir(textures_dir):
        for name in os.listdir(textures_dir):
            available[name.lower()] = os.path.join(textures_dir, name)
    for img in bpy.data.images:
        base = os.path.basename(img.filepath).lower()
        if not base:
            continue
        candidates = [base.replace(".tga", ".jpg"), base.replace(".tga", ".png"), "neutral_normal.jpg"]
        for cand in candidates:
            if base.endswith(".tga") and cand in available:
                img.filepath = available[cand]
                img.reload()
                break
    bpy.ops.file.pack_all()


def export_glb(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    attempts = [
        dict(export_format="GLB", export_yup=True, export_apply=True,
             export_draco_mesh_compression_enable=True),
        dict(export_format="GLB", export_yup=True, export_apply=True),
        dict(export_format="GLB"),
    ]
    last_err = None
    for kwargs in attempts:
        try:
            bpy.ops.export_scene.gltf(filepath=path, **kwargs)
            print(f"  GLB -> {path} ({os.path.getsize(path) / 1024:.0f} KB)")
            return
        except TypeError as e:  # kwarg não suportado nesta build do exporter
            last_err = e
    raise last_err


def convert_avatar(src_fbx, textures_dir, out_path):
    clear_scene()
    import_fbx(src_fbx)
    prune_objects()
    relink_and_pack(textures_dir)
    export_glb(out_path)


def convert_anim(src_fbx, out_path):
    clear_scene()
    import_fbx(src_fbx)
    prune_objects()
    export_glb(out_path)


def main():
    if bpy is None:
        raise SystemExit("rode com: blender -b --python tools/rocketbox_to_glb.py -- <src> <out> [ids...]")
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if len(argv) < 2:
        raise SystemExit("uso: -- <RocketboxRoot> <OutRoot> [AvatarId ...]")
    src_root, out_root = argv[0], argv[1]
    ids = argv[2:]
    if not ids:
        avatars_dir = os.path.join(src_root, "Assets", "Avatars")
        ids = []
        for cat in ("Adults", "Professions"):
            cat_dir = os.path.join(avatars_dir, cat)
            if os.path.isdir(cat_dir):
                ids += sorted(os.listdir(cat_dir))
    web_tex_root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web", "assets", "rocketbox")
    for aid in ids:
        fbx = None
        for cat in ("Adults", "Professions", "Children"):
            cand = os.path.join(src_root, "Assets", "Avatars", cat, aid, "Export", f"{aid}.fbx")
            if os.path.exists(cand):
                fbx = cand
                break
        if not fbx:
            print(f"pulado (FBX não achado): {aid}")
            continue
        print(f"== {aid}")
        convert_avatar(fbx, os.path.join(web_tex_root, aid), os.path.join(out_root, f"{aid}.glb"))
    # clipes listados no ROCKETBOX_NPCS.md §5 (pasta _xy + idle/wave de _static)
    anim_src = os.path.join(src_root, "Assets", "Animations")
    for folder, files in (
        ("all_animations_max_motextr_xy", ["m_walk_neutral_01.max.fbx", "f_walk_neutral_01.max.fbx",
                                           "m_run_neutral_01.max.fbx", "f_run_neutral_01.max.fbx"]),
        ("all_animations_max_motextr_static", ["m_idle_neutral_01.max.fbx", "f_idle_neutral_01.max.fbx",
                                                "m_wave_01.max.fbx"]),
    ):
        for name in files:
            src = os.path.join(anim_src, folder, name)
            if os.path.exists(src):
                print(f"== anim {name}")
                convert_anim(src, os.path.join(out_root, "anims", name.replace(".max.fbx", ".glb")))


if __name__ == "__main__":
    main()
