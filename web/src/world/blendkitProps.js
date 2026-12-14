import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'; // GLBs do BlenderKit vêm com Draco
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Props do BlenderKit (glTF) baixados por tools/blenderkit_fetch.py / sessão logada.
// Duas frentes:
//  1) loadBlendkitProps: props estáticos do Mirante (manifesto manifest.json + slots da citykit)
//  2) loadCityKit/getCityKit: geometrias do kit urbano (carro, árvore, poste) "assadas"
//     pra virar fonte de InstancedMesh nos blocos e mesh do tráfego — mesma cara em todo o mapa.

// Cor média da textura do material ( pros carros fundidos por vértice );
// sem textura carregada, usa a cor difusa do material.
function averageMaterialColor(material) {
  const fallback = material?.color ? material.color.clone() : new THREE.Color(0xffffff);
  try {
    const img = material?.map?.image;
    if (!img || !(img.width > 0)) return fallback;
    const c = document.createElement('canvas');
    c.width = c.height = 8;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, 8, 8);
    const data = ctx.getImageData(0, 0, 8, 8).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < data.length; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; }
    return new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);
  } catch {
    return fallback;
  }
}

let sharedLoader = null;
function makeLoader() {
  if (sharedLoader) return sharedLoader;
  const draco = new DRACOLoader();
  draco.setDecoderPath('./vendor/examples/jsm/libs/draco/gltf/');
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  sharedLoader = loader;
  return loader;
}

// Decimação por agrupamento espacial (voxel): junta vértices próximos na média
// e descarta triângulos degenerados. O carro BK tem 200k tris; com célula de
// 7 cm cai pra dezenas de milhares mantendo a silhueta (rodas incluídas).
function decimateGeo(geo, cell) {
  const pos = geo.attributes.position;
  const col = geo.attributes.color;
  const clusters = new Map();
  const reps = [];
  const remap = new Uint32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = (Math.floor(x / cell) + 1000) + (Math.floor(y / cell) + 1000) * 4096 + (Math.floor(z / cell) + 1000) * 16777216;
    let idx = clusters.get(key);
    if (idx === undefined) {
      idx = reps.length;
      clusters.set(key, idx);
      reps.push({ x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, n: 0 });
    }
    const rep = reps[idx];
    rep.x += x; rep.y += y; rep.z += z;
    if (col) { rep.r += col.getX(i); rep.g += col.getY(i); rep.b += col.getZ(i); }
    rep.n++;
    remap[i] = idx;
  }
  const positions = new Float32Array(reps.length * 3);
  const colors = new Float32Array(reps.length * 3);
  reps.forEach((rep, i) => {
    positions[i * 3] = rep.x / rep.n;
    positions[i * 3 + 1] = rep.y / rep.n;
    positions[i * 3 + 2] = rep.z / rep.n;
    colors[i * 3] = rep.r / rep.n;
    colors[i * 3 + 1] = rep.g / rep.n;
    colors[i * 3 + 2] = rep.b / rep.n;
  });
  const indices = [];
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const a = remap[i], b = remap[i + 1], c = remap[i + 2];
    if (a !== b && b !== c && a !== c) indices.push(a, b, c);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.setIndex(indices);
  out.computeVertexNormals();
  out.computeBoundingBox();
  return out;
}

// Decimação preservando UV (materiais com textura, ex.: árvore BK 16k tris).
function decimateGeoUV(geo, cell) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const clusters = new Map();
  const reps = [];
  const remap = new Uint32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = (Math.floor(x / cell) + 1000) + (Math.floor(y / cell) + 1000) * 4096 + (Math.floor(z / cell) + 1000) * 16777216;
    let idx = clusters.get(key);
    if (idx === undefined) { idx = reps.length; clusters.set(key, idx); reps.push({ x: 0, y: 0, z: 0, u: 0, v: 0, n: 0 }); }
    const rep = reps[idx];
    rep.x += x; rep.y += y; rep.z += z;
    if (uv) { rep.u += uv.getX(i); rep.v += uv.getY(i); }
    rep.n++;
    remap[i] = idx;
  }
  const positions = new Float32Array(reps.length * 3);
  const uvs = new Float32Array(reps.length * 2);
  reps.forEach((rep, i) => {
    positions[i * 3] = rep.x / rep.n;
    positions[i * 3 + 1] = rep.y / rep.n;
    positions[i * 3 + 2] = rep.z / rep.n;
    uvs[i * 2] = rep.u / rep.n;
    uvs[i * 2 + 1] = rep.v / rep.n;
  });
  const indices = [];
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const a = remap[i], b = remap[i + 1], c = remap[i + 2];
    if (a !== b && b !== c && a !== c) indices.push(a, b, c);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setIndex(indices);
  out.computeVertexNormals();
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

// Assa as malhas de um GLB num conjunto de partes {geometry, material} com origem
// na base/centro, escala uniforme pro alvo (altura ou comprimento) e — no modo
// comprimento — comprimento alinhado no eixo Z (convenção dos carros do jogo).
function bakeParts(scene, target, byLength = false, decimateCell = 0) {
  const root = scene.clone(true);
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const dim = byLength ? Math.max(size.x, size.z) : size.y;
  const k = target / Math.max(dim, 0.001);
  const rotY = byLength && size.x > size.z ? Math.PI / 2 : 0;
  const parts = [];
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const geo = o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    geo.translate(-center.x, -box.min.y, -center.z);
    if (rotY) geo.rotateY(rotY);
    geo.scale(k, k, k);
    geo.computeBoundingBox();
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    parts.push({ geometry: geo, material: mat });
  });
  // Carro (byLength): 51 materiais distintos (um por peça) — fundir por material
  // não reduz nada. Fundimos tudo numa malha só com cor de vértice = cor média
  // da textura de cada peça: 1 draw call por instância, forma preservada.
  if (byLength) {
    const geos = [];
    for (const part of parts) {
      let geo = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
      for (const attr of Object.keys(geo.attributes)) {
        if (!['position', 'normal', 'uv'].includes(attr)) delete geo.attributes[attr];
      }
      if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      if (!geo.attributes.normal) geo.computeVertexNormals();
      const col = averageMaterialColor(part.material);
      const carr = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < geo.attributes.position.count; i++) {
        carr[i * 3] = col.r; carr[i * 3 + 1] = col.g; carr[i * 3 + 2] = col.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(carr, 3));
      geos.push(geo);
    }
    let mergedGeo = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
    if (mergedGeo && mergedGeo.attributes.position.count > 90000) {
      mergedGeo = decimateGeo(mergedGeo, 0.07);
    }
    if (mergedGeo) {
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 });
      return { parts: [{ geometry: mergedGeo, material: mat }], rawScene: scene, heightM: size.y * k, lengthM: target };
    }
  }
  // Demais peças: funde por material (árvore do kit tem 72 meshes de 2 malhas).
  const byMat = new Map();
  for (const part of parts) {
    if (!byMat.has(part.material)) byMat.set(part.material, []);
    byMat.get(part.material).push(part.geometry);
  }
  const merged = [];
  for (const [material, geos] of byMat) {
    const norm = geos.map((g) => {
      let geo = g.index ? g.toNonIndexed() : g;
      for (const attr of Object.keys(geo.attributes)) {
        if (!['position', 'normal', 'uv'].includes(attr)) delete geo.attributes[attr];
      }
      if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      if (!geo.attributes.normal) geo.computeVertexNormals();
      return geo;
    });
    const mergedGeo = norm.length > 1 ? mergeGeometries(norm, false) : norm[0];
    if (mergedGeo) merged.push({ geometry: mergedGeo, material });
  }
  let finalParts = merged.length ? merged : parts;
  if (decimateCell > 0) {
    finalParts = finalParts.map((p) => {
      const tris = (p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count) / 3;
      return tris > 1800 ? { geometry: decimateGeoUV(p.geometry, decimateCell), material: p.material } : p;
    });
  }
  return { parts: finalParts, rawScene: scene, heightM: byLength ? size.y * k : target, lengthM: byLength ? target : Math.max(size.x, size.z) * k };
}

let cityKit = null;
let cityKitPromise = null;

export function getCityKit() {
  return cityKit;
}

export async function loadCityKit() {
  if (cityKit) return cityKit;
  if (!cityKitPromise) {
    cityKitPromise = (async () => {
      try {
        const res = await fetch('./assets/blendkit/citykit.json');
        if (!res.ok) return null;
        const manifest = await res.json();
        const loader = makeLoader();
        const kit = {};
        // sequencial: pico de memória do boot cai (nada de 9 GLBs decodificando juntos)
        for (const [key, entry] of Object.entries(manifest)) {
          try {
            const gltf = await loader.loadAsync(`./assets/blendkit/${entry.file}`);
            const byLength = key === 'car';
            const target = entry.targetLen || entry.targetH || 1;
            kit[key] = bakeParts(gltf.scene, target, byLength, entry.decimate || 0);
          } catch {
            // peça faltando: o jogo cai pro procedural dela
          }
        }
        cityKit = kit;
        return kit;
      } catch {
        return null;
      }
    })();
  }
  return cityKitPromise;
}

// LOD da árvore: lod0 = partes assadas (decimadas .18 no bake), lod1 = mesma
// malha decimada mais agressivo em runtime (o simplify offline trava nos
// atributos dessas malhas — medido: ratio .04 manteve ~13k tris no arquivo).
export function getTreeLODParts() {
  const tree = cityKit?.tree;
  if (!tree?.parts?.length) return null;
  const lod1 = tree.parts.map((p) => ({ geometry: decimateGeoUV(p.geometry, 0.6), material: p.material }));
  return { lod0: tree.parts, lod1 };
}

// Impostor de árvore pra >200 m: dois planos cruzados com silhueta desenhada.
export function makeTreeImpostor() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 512;
  const x = c.getContext('2d');
  const greens = ['#3d5c33', '#48683c', '#2e4d26', '#55794a'];
  x.fillStyle = '#5a4632';
  x.beginPath();
  x.moveTo(118, 512); x.lineTo(138, 512); x.lineTo(132, 300); x.lineTo(124, 300);
  x.closePath(); x.fill();
  const blobs = [[128, 150, 95], [80, 205, 62], [176, 205, 62], [128, 235, 78], [95, 120, 55], [165, 120, 55], [128, 85, 45]];
  for (const [bx, by, br] of blobs) {
    x.fillStyle = greens[Math.floor(Math.random() * greens.length)];
    x.beginPath(); x.arc(bx, by, br, 0, 7); x.fill();
  }
  for (let i = 0; i < 260; i++) {
    x.fillStyle = greens[Math.floor(Math.random() * greens.length)];
    x.beginPath();
    x.arc(40 + Math.random() * 176, 40 + Math.random() * 230, 5 + Math.random() * 10, 0, 7);
    x.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const p1 = new THREE.PlaneGeometry(3.4, 5.2);
  p1.translate(0, 2.6, 0);
  const p2 = p1.clone();
  p2.rotateY(Math.PI / 2);
  const geometry = mergeGeometries([p1, p2]);
  const material = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1 });
  const hiddenMat = new THREE.MeshBasicMaterial({ visible: false });
  return { geometry, material, hiddenMat };
}

// Carro do tráfego a partir das partes assadas do GLB (sem rodas giratórias:
// as rodas vêm na malha). wheels=[] — o TrafficManager tolera lista vazia.
export function makeCityKitCarMesh() {
  const car = cityKit?.car;
  if (!car || !car.parts.length) return null;
  const group = new THREE.Group();
  for (const part of car.parts) {
    const m = new THREE.Mesh(part.geometry, part.material);
    m.castShadow = true;
    group.add(m);
  }
  return { group, wheels: [] };
}

// Funde as malhas do prop por material (carrinho BK tem ~30 meshes → ~4):
// menos draw calls nos props estáticos do Mirante.
function mergeStaticScene(src) {
  const root = src.clone(true);
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  root.updateMatrixWorld(true);
  const byMat = new Map();
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    let geo = o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    geo = geo.index ? geo.toNonIndexed() : geo;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat).push(geo);
  });
  const group = new THREE.Group();
  for (const [mat, geos] of byMat) {
    const hasUv = geos.every((g) => g.attributes.uv);
    for (const g of geos) {
      for (const a of Object.keys(g.attributes)) {
        if (!['position', 'normal'].includes(a) && !(hasUv && a === 'uv')) delete g.attributes[a];
      }
      if (hasUv && !g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (!g.attributes.normal) g.computeVertexNormals();
    }
    const mergedGeo = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
    if (mergedGeo) {
      const m = new THREE.Mesh(mergedGeo, mat);
      m.castShadow = true;
      group.add(m);
    }
  }
  return group;
}

function normalizedClone(src, targetH, decimateCell = 0) {
  const obj = mergeStaticScene(src);
  obj.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  if (size.y > 0.001) obj.scale.setScalar(targetH / size.y);
  if (decimateCell > 0) {
    obj.updateMatrixWorld(true);
    obj.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.uv) return;
      const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
      const tris = geo.attributes.position.count / 3;
      if (tris > 1200) o.geometry = decimateGeoUV(geo, decimateCell);
    });
  }
  return { obj, box };
}

// Props estáticos do Mirante (cadeiras/mesa/postes da 1ª leva, manifest.json)
const SLOTS = [
  { slot: 'streetLamp', dx: -5.5, dz: 2.5, ry: 0, targetH: 3.4, decimate: 0.02 },
  { slot: 'streetLamp', dx: 5.5, dz: 7.5, ry: 0, targetH: 3.4, decimate: 0.02 },
  { slot: 'cafeTable', dx: 3.4, dz: 1.2, ry: 0.4, targetH: 0.75, decimate: 0.02 },
  { slot: 'cafeChair', dx: 2.4, dz: 0.6, ry: 2.6, targetH: 0.82, decimate: 0.015 },
  { slot: 'cafeChair', dx: 4.4, dz: 1.9, ry: -0.8, targetH: 0.82, decimate: 0.015 },
];

// Detalhes de cidade da citykit no entorno do Mirante (banco, lixeira, semáforo,
// carrinho e UMA árvore: o terraço do spawn é o ponto mais pesado do mapa, então
// o excesso de props/árvores de alto poli foi cortado daqui).
const CITY_SLOTS = [
  { key: 'bench', dx: -2.8, dz: 4.2, ry: 0.5, targetH: 0.85 },
  { key: 'bin', dx: -2.2, dz: 3.4, ry: 0, targetH: 0.7 },
  { key: 'trafficLight', dx: 6.4, dz: 8.5, ry: 0, targetH: 3.6 },
  { key: 'foodCart', dx: 6.2, dz: 3.6, ry: -0.5, targetH: 2.3 },
  { key: 'tree', dx: -7.5, dz: 5.0, ry: 0.7, targetH: 5.2, tint: [0.72, 1.06, 0.66] },
];

// anchor: {x, z, heading (carro: fx=sin, fz=-cos), heightAt(x,z)}
export async function loadBlendkitProps(scene, anchor) {
  const fx = Math.sin(anchor.heading), fz = -Math.cos(anchor.heading);
  const rx = -fz, rz = fx;
  let placed = 0;

  const placeClone = (srcScene, s) => {
    const { obj, box } = normalizedClone(srcScene, s.targetH, s.decimate || 0);
    if (s.tint) {
      const clonedMats = new Map();
      const tinted = (m) => {
        if (!m?.color) return m;
        if (!clonedMats.has(m.uuid)) {
          const copy = m.clone();
          copy.color.multiply(new THREE.Color(s.tint[0], s.tint[1], s.tint[2]));
          clonedMats.set(m.uuid, copy);
        }
        return clonedMats.get(m.uuid);
      };
      obj.traverse((o) => {
        if (!o.isMesh) return;
        o.material = Array.isArray(o.material) ? o.material.map(tinted) : tinted(o.material);
      });
    }
    const size = box.getSize(new THREE.Vector3());
    const k = size.y > 0.001 ? s.targetH / size.y : 1;
    const px = anchor.x + rx * s.dx + fx * s.dz;
    const pz = anchor.z + rz * s.dx + fz * s.dz;
    obj.position.set(px, anchor.heightAt(px, pz) - box.min.y * k, pz);
    obj.rotation.y = Math.atan2(fx, fz) + Math.PI + s.ry;
    scene.add(obj);
    placed++;
  };

  // 1ª leva (manifest.json: cadeiras/mesa/postes)
  try {
    const res = await fetch('./assets/blendkit/manifest.json');
    if (res.ok) {
      const manifest = await res.json();
      const entries = Array.isArray(manifest) ? manifest : manifest.props || [];
      const bySlot = new Map();
      for (const e of entries) if (e && e.slot && e.file) bySlot.set(e.slot, e);
      const loader = makeLoader();
      const cache = new Map();
      for (const s of SLOTS) {
        const entry = bySlot.get(s.slot);
        if (!entry) continue;
        try {
          if (!cache.has(entry.file)) cache.set(entry.file, await loader.loadAsync(`./assets/blendkit/${entry.file}`));
          placeClone(cache.get(entry.file).scene, s);
        } catch {
          // prop falhou: segue sem ela
        }
      }
    }
  } catch {
    // sem manifesto: segue pros slots da citykit
  }

  // citykit (banco, lixeira, semáforo, carrinho, árvore): usa as partes já
  // assadas/decimadas do bake em vez da cena crua do GLB.
  const kit = await loadCityKit();
  if (kit) {
    for (const s of CITY_SLOTS) {
      const part = kit[s.key];
      if (!part?.rawScene && !part?.parts?.length) continue;
      try {
        if (part.parts?.length) {
          const group = new THREE.Group();
          for (const p of part.parts) {
            const mesh = new THREE.Mesh(p.geometry, p.material);
            mesh.castShadow = true;
            group.add(mesh);
          }
          placeClone(group, s);
        } else {
          placeClone(part.rawScene, s);
        }
      } catch {
        // segue sem ela
      }
    }
  }
  return placed;
}
