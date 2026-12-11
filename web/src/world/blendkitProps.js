import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'; // GLBs do BlenderKit vêm com Draco

// Props do BlenderKit (glTF) baixados por tools/blenderkit_fetch.py (requer
// API key gratuita da conta BlenderKit). Manifesto em
// web/assets/blendkit/manifest.json: [{id, slot, file, name, license, sourceUrl}]
// Sem manifest, não faz nada. Posições são slots relativos à âncora do spawn
// do Mirante (forward do carro), com altura-alvo por tipo de prop.
const SLOTS = [
  { slot: 'streetLamp', dx: -5.5, dz: 2.5, ry: 0, targetH: 3.4 },
  { slot: 'streetLamp', dx: 5.5, dz: 7.5, ry: 0, targetH: 3.4 },
  { slot: 'cafeTable', dx: 3.4, dz: 1.2, ry: 0.4, targetH: 0.75 },
  { slot: 'cafeChair', dx: 2.4, dz: 0.6, ry: 2.6, targetH: 0.82 },
  { slot: 'cafeChair', dx: 4.4, dz: 1.9, ry: -0.8, targetH: 0.82 },
];

function normalizedClone(src, targetH) {
  const obj = src.clone(true);
  obj.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  if (size.y > 0.001) obj.scale.setScalar(targetH / size.y);
  return { obj, box };
}

// anchor: {x, z, heading (carro: fx=sin, fz=-cos), heightAt(x,z)}
export async function loadBlendkitProps(scene, anchor) {
  let manifest = null;
  try {
    const res = await fetch('./assets/blendkit/manifest.json');
    if (!res.ok) return 0;
    manifest = await res.json();
  } catch {
    return 0;
  }
  const entries = Array.isArray(manifest) ? manifest : manifest.props || [];
  const bySlot = new Map();
  for (const e of entries) if (e && e.slot && e.file) bySlot.set(e.slot, e);
  if (!bySlot.size) return 0;

  const draco = new DRACOLoader();
  draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/gltf/');
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  const fx = Math.sin(anchor.heading), fz = -Math.cos(anchor.heading);
  const rx = -fz, rz = fx;
  const cache = new Map();
  let placed = 0;
  for (const s of SLOTS) {
    const entry = bySlot.get(s.slot);
    if (!entry) continue;
    try {
      if (!cache.has(entry.file)) {
        cache.set(entry.file, await loader.loadAsync(`./assets/blendkit/${entry.file}`));
      }
      const gltf = cache.get(entry.file);
      const { obj, box } = normalizedClone(gltf.scene, s.targetH);
      const px = anchor.x + rx * s.dx + fx * s.dz;
      const pz = anchor.z + rz * s.dx + fz * s.dz;
      const size = box.getSize(new THREE.Vector3());
      const k = size.y > 0.001 ? s.targetH / size.y : 1;
      obj.position.set(px, anchor.heightAt(px, pz) - box.min.y * k, pz);
      obj.rotation.y = Math.atan2(fx, fz) + Math.PI + s.ry;
      scene.add(obj);
      placed++;
    } catch {
      // prop falhou: segue sem ela
    }
  }
  return placed;
}
