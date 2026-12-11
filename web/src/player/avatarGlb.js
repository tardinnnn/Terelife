import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Base de avatar definitiva (GDD 4.13): corpo humano do MakeHuman/MPFB2 exportado
// do Blender como .glb, com morph targets de rosto/corpo. Animações do Mixamo
// (convertidas p/ .glb no Blender) entram pelo mesmo manifest.
// Convenção — web/assets/avatar/manifest.json:
//   { "baseGlb": "base.glb", "rotationY": 0,
//     "anims": { "idle": "anims/idle.glb", "walk": "anims/walk.glb", ... } }
// Sem manifest/asset (hoje), retorna null e o jogo segue com o avatar procedural.
// Só tenta buscar com ?glb=1 na URL — assim o fetch do manifest não polui o console
// com 404 enquanto o asset não existe.
export async function tryLoadGlbAvatar(manifestUrl = './assets/avatar/manifest.json') {
  if (!location.search.includes('glb')) return null;
  try {
    const res = await fetch(manifestUrl);
    if (!res.ok) return null;
    const manifest = await res.json();
    if (!manifest.baseGlb) return null;
    const loader = new GLTFLoader();
    const baseUrl = new URL(manifest.baseGlb, new URL(manifestUrl, location.href)).href;
    const gltf = await loader.loadAsync(baseUrl);

    const clips = [...(gltf.animations || [])];
    if (manifest.anims) {
      for (const file of Object.values(manifest.anims)) {
        try {
          const url = new URL(file, new URL(manifestUrl, location.href)).href;
          const extra = await loader.loadAsync(url);
          for (const clip of extra.animations || []) clips.push(clip);
        } catch {
          // clipe faltando não derruba o avatar
        }
      }
    }

    gltf.scene.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        if (o.material) {
          o.material.side = THREE.DoubleSide;
        }
      }
    });
    if (manifest.rotationY) gltf.scene.rotation.y = manifest.rotationY;
    return { root: gltf.scene, clips, manifest };
  } catch {
    return null;
  }
}

// Mapeia altura/compleição/rosto do SAVE pros morph targets pelo nome
// (MakeHuman/MPFB usa nomes como height, weight, nose..., aceita variação).
export function applyAppearanceMorphs(root, appearance) {
  const app = appearance || {};
  const targets = {
    altura: THREE.MathUtils.clamp(((app.altura || 1.75) - 1.75) / 0.35, -1, 1),
    build: THREE.MathUtils.clamp(((app.build || 1.0) - 1.0) / 0.35, -1, 1),
    nariz: 0, olhos: 0, boca: 0,
  };
  const byKeyword = [
    [/height|altura|estatura/i, targets.altura],
    [/weight|build|corpo|massa|muscle|gordo|magro/i, targets.build],
    [/nose|nariz/i, targets.nariz],
    [/eye|olho/i, targets.olhos],
    [/mouth|boca|labio/i, targets.boca],
  ];
  root.traverse((o) => {
    if (!o.isMesh || !o.morphTargetDictionary) return;
    for (const [name, index] of Object.entries(o.morphTargetDictionary)) {
      for (const [re, val] of byKeyword) {
        if (re.test(name)) {
          o.morphTargetInfluences[index] = THREE.MathUtils.clamp(val, 0, 1) * (val < 0 ? 1 : 1);
          if (val < 0) o.morphTargetInfluences[index] = 0;
          break;
        }
      }
    }
  });
  return targets;
}
