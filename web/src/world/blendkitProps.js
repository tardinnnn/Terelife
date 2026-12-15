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

const INT_MAX = { Int8Array: 127, Uint8Array: 255, Int16Array: 32767, Uint16Array: 65535 };
const simplifiedMats = new WeakMap();
function simplifyMaterial(mat) {
  if (!mat || !mat.isMeshPhysicalMaterial) return mat;
  if (simplifiedMats.has(mat)) return simplifiedMats.get(mat);
  const std = new THREE.MeshStandardMaterial({
    color: mat.color, map: mat.map, normalMap: mat.normalMap, roughnessMap: mat.roughnessMap,
    metalnessMap: mat.metalnessMap, aoMap: mat.aoMap, emissive: mat.emissive, emissiveMap: mat.emissiveMap,
    roughness: mat.roughness, metalness: mat.metalness, transparent: mat.transparent, opacity: mat.opacity,
    alphaTest: mat.alphaTest, side: mat.side, flatShading: !!mat.flatShading, envMapIntensity: mat.envMapIntensity,
  });
  for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
    if (mat[k]) std[k].channel = mat[k].channel; // bake em TEXCOORD_1 continua no uv1
  }
  std.name = mat.name;
  simplifiedMats.set(mat, std);
  return std;
}

// Prepara um GLB recém-carregado pro pipeline do jogo:
// 1) desquantiza TODOS os atributos pra Float32 — os GLBs do BlenderKit vêm com
//    KHR_mesh_quantization (POSITION u16, NORMAL i8, TEXCOORD u16 normalizados);
//    atributo inteiro trunca em applyMatrix4/merge (o carro assado saía degenerado)
//    e briga com programas de shader compilados pra float ("Vertex shader input
//    type does not match the type of the bound vertex attribute" a cada quadro).
//    Normalizado vira /max; não-normalizado mantém os inteiros crus (a escala de
//    desquantização é a do nó, aplicada via matrixWorld no bake).
// 2) materiais físicos (transmission/clearcoat/ior/specular) viram Standard —
//    um objeto com transmission obriga o three a renderizar a cena 2x por quadro.
export function prepareGlbScene(scene) {
  scene.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const geo = o.geometry;
    for (const name of Object.keys(geo.attributes)) {
      const attr = geo.attributes[name];
      const arr = attr.array;
      if (!attr.isInterleavedBufferAttribute && arr instanceof Float32Array) {
        for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) arr[i] = 0;
        continue;
      }
      // getters já aplicam a normalização do glTF (u16/i8 normalizados viram
      // -1..1; POSITION u16 não-normalizado mantém os inteiros crus)
      const out = new Float32Array(attr.count * attr.itemSize);
      const getters = ['getX', 'getY', 'getZ', 'getW'];
      for (let i = 0; i < attr.count; i++) {
        for (let c = 0; c < attr.itemSize; c++) {
          const v = attr[getters[c]](i);
          out[i * attr.itemSize + c] = Number.isFinite(v) ? v : 0;
        }
      }
      geo.setAttribute(name, new THREE.BufferAttribute(out, attr.itemSize));
    }
    o.material = Array.isArray(o.material) ? o.material.map(simplifyMaterial) : simplifyMaterial(o.material);
    // guarda do canal de UV: textura em channel N exige o atributo uvN na
    // geometria — sem ele o three gera shader referenciando uvN não declarado
    // ("'uv2': undeclared identifier") e o objeto sai preto/não desenha.
    // O bake preserva uv1/uv2, mas asset futuro com canal faltando perde só
    // aquela textura, não o objeto.
    for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
      if (!m) continue;
      for (const slot of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
        const tex = m[slot];
        if (tex && tex.channel > 0 && !geo.attributes[`uv${tex.channel}`]) {
          console.warn(`[glb] textura ${slot} (canal ${tex.channel}) sem atributo uv${tex.channel} no modelo — descartando o slot`);
          m[slot] = null;
          m.needsUpdate = true;
        }
      }
    }
  });
  return scene;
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
  const srcIdx = geo.index ? geo.index.array : null; // idem decimateGeoUV: respeitar geometria indexada
  if (srcIdx) {
    for (let i = 0; i + 2 < srcIdx.length; i += 3) {
      const a = remap[srcIdx[i]], b = remap[srcIdx[i + 1]], c = remap[srcIdx[i + 2]];
      if (a !== b && b !== c && a !== c) indices.push(a, b, c);
    }
  } else {
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const a = remap[i], b = remap[i + 1], c = remap[i + 2];
      if (a !== b && b !== c && a !== c) indices.push(a, b, c);
    }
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
  const uv1 = geo.attributes.uv1;
  const uv2 = geo.attributes.uv2; // material mapeado no canal 2 (ex.: suporte de bike) quebra o shader sem este atributo
  const clusters = new Map();
  const reps = [];
  const remap = new Uint32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = (Math.floor(x / cell) + 1000) + (Math.floor(y / cell) + 1000) * 4096 + (Math.floor(z / cell) + 1000) * 16777216;
    let idx = clusters.get(key);
    if (idx === undefined) { idx = reps.length; clusters.set(key, idx); reps.push({ x: 0, y: 0, z: 0, u: 0, v: 0, u1: 0, v1: 0, u2: 0, v2: 0, n: 0 }); }
    const rep = reps[idx];
    rep.x += x; rep.y += y; rep.z += z;
    if (uv) { rep.u += uv.getX(i); rep.v += uv.getY(i); }
    if (uv1) { rep.u1 += uv1.getX(i); rep.v1 += uv1.getY(i); }
    if (uv2) { rep.u2 += uv2.getX(i); rep.v2 += uv2.getY(i); }
    rep.n++;
    remap[i] = idx;
  }
  const positions = new Float32Array(reps.length * 3);
  const uvs = new Float32Array(reps.length * 2);
  const uvs1 = uv1 ? new Float32Array(reps.length * 2) : null;
  const uvs2 = uv2 ? new Float32Array(reps.length * 2) : null;
  reps.forEach((rep, i) => {
    positions[i * 3] = rep.x / rep.n;
    positions[i * 3 + 1] = rep.y / rep.n;
    positions[i * 3 + 2] = rep.z / rep.n;
    uvs[i * 2] = rep.u / rep.n;
    uvs[i * 2 + 1] = rep.v / rep.n;
    if (uvs1) { uvs1[i * 2] = rep.u1 / rep.n; uvs1[i * 2 + 1] = rep.v1 / rep.n; }
    if (uvs2) { uvs2[i * 2] = rep.u2 / rep.n; uvs2[i * 2 + 1] = rep.v2 / rep.n; }
  });
  const indices = [];
  // geometria INDEXADA (ex.: saída de uma decimação anterior, o LOD0 que vira
  // LOD1): os triângulos vêm do índice, não de triplas sequenciais de vértices —
  // tratar como não-indexada criava triângulos longos atravessando a cena
  // (fragmentos pretos/pirâmides no horizonte).
  const srcIdx = geo.index ? geo.index.array : null;
  if (srcIdx) {
    for (let i = 0; i + 2 < srcIdx.length; i += 3) {
      const a = remap[srcIdx[i]], b = remap[srcIdx[i + 1]], c = remap[srcIdx[i + 2]];
      if (a !== b && b !== c && a !== c) indices.push(a, b, c);
    }
  } else {
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const a = remap[i], b = remap[i + 1], c = remap[i + 2];
      if (a !== b && b !== c && a !== c) indices.push(a, b, c);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (uvs1) out.setAttribute('uv1', new THREE.BufferAttribute(uvs1, 2));
  if (uvs2) out.setAttribute('uv2', new THREE.BufferAttribute(uvs2, 2));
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
  // usa a cena ORIGINAL (matrixWorld do GLTFLoader): clone(true) perdia a escala
  // dos nós nos modelos quantizados e o bake saía com unidades do autor (milhares)
  scene.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const dim = byLength ? Math.max(size.x, size.z) : size.y;
  const k = target / Math.max(dim, 0.001);
  const rotY = byLength && size.x > size.z ? Math.PI / 2 : 0;
  const parts = [];
  scene.traverse((o) => {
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
  // Renormaliza pela caixa REAL das peças já transformadas: nos modelos
  // quantizados o matrixWorld do nó pode não vir no clone (unidades do autor
  // em milhares — a árvore assada media ~2.600 "metros"). Se a escala veio
  // certa, as extensões já estão no alvo e isto é no-op; se não veio, recoloca.
  {
    // união manual ignorando não-finitos (Box3.union com um NaN envenena tudo)
    const unionOf = () => {
      const mi = [Infinity, Infinity, Infinity], ma = [-Infinity, -Infinity, -Infinity];
      for (const p of parts) {
        const pos = p.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
          if (x < mi[0]) mi[0] = x; if (x > ma[0]) ma[0] = x;
          if (y < mi[1]) mi[1] = y; if (y > ma[1]) ma[1] = y;
          if (z < mi[2]) mi[2] = z; if (z > ma[2]) ma[2] = z;
        }
      }
      return { min: mi, max: ma, size: [ma[0] - mi[0], ma[1] - mi[1], ma[2] - mi[2]] };
    };
    let union = unionOf();
    if (union.size.every((v) => Number.isFinite(v) && v > 0)) {
      if (byLength && union.size[0] > union.size[2]) {
        for (const p of parts) p.geometry.rotateY(Math.PI / 2);
        union = unionOf();
      }
      const ext = byLength ? Math.max(union.size[0], union.size[2]) : union.size[1];
      if (Number.isFinite(ext) && ext > 0.001) {
        const fixK = target / ext;
        // Fora do modo carro, centro pela peça de MAIOR volume: a árvore BK tem
        // um quad "Ground" de 46 m no autoral que puxava o centro da união e
        // deixava a copa deslocada ~7 m da origem (fragmentos ao redor do
        // spawn, árvore fora do ponto nas instâncias). Peças montadas nunca
        // têm o maior volume longe do centro do conjunto.
        let cen = [(union.min[0] + union.max[0]) / 2, (union.min[2] + union.max[2]) / 2];
        if (!byLength && parts.length > 1) {
          let bestVol = -1;
          for (const p of parts) {
            p.geometry.computeBoundingBox();
            const bb = p.geometry.boundingBox;
            const v = (bb.max.x - bb.min.x) * (bb.max.y - bb.min.y) * (bb.max.z - bb.min.z);
            if (v > bestVol) {
              bestVol = v;
              cen = [(bb.min.x + bb.max.x) / 2, (bb.min.z + bb.max.z) / 2];
            }
          }
        }
        for (const p of parts) {
          p.geometry.translate(-cen[0], -union.min[1], -cen[1]);
          p.geometry.scale(fixK, fixK, fixK);
          p.geometry.computeBoundingBox();
          p.geometry.computeBoundingSphere();
        }
      }
    }
  }
  // Carro (byLength): 51 materiais distintos (um por peça) — fundir por material
  // não reduz nada. Fundimos tudo numa malha só com cor de vértice = cor média
  // da textura de cada peça: 1 draw call por instância, forma preservada.
  if (byLength) {
    const geos = [];
    const needUv1 = parts.some((p) => p.geometry.attributes.uv1);
    for (const part of parts) {
      let geo = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
      for (const attr of Object.keys(geo.attributes)) {
        if (!['position', 'normal', 'uv', 'uv1'].includes(attr)) delete geo.attributes[attr];
      }
      if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      if (needUv1 && !geo.attributes.uv1) geo.setAttribute('uv1', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      if (!geo.attributes.normal) geo.computeVertexNormals();
      const col = averageMaterialColor(part.material);
      const carr = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < geo.attributes.position.count; i++) {
        carr[i * 3] = col.r; carr[i * 3 + 1] = col.g; carr[i * 3 + 2] = col.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(carr, 3));
      geos.push({ geo, material: part.material });
    }
    // Vidro separado: triângulo com texel escuro do atlas acima da linha de
    // cintura (e não-horizontal) vira malha translúcida. Sem isso a cabine é
    // caixa opaca e ocupante nenhum aparece sentado (o Caramelo saía pelo teto).
    let hMin = Infinity, hMax = -Infinity;
    for (const { geo } of geos) {
      geo.computeBoundingBox();
      hMin = Math.min(hMin, geo.boundingBox.min.y); hMax = Math.max(hMax, geo.boundingBox.max.y);
    }
    const beltY = hMin + (hMax - hMin) * 0.52;
    const samplers = new WeakMap();
    const samplerFor = (mat) => {
      if (samplers.has(mat)) return samplers.get(mat);
      let out = null;
      try {
        const img = mat?.map?.image;
        if (img && img.width > 0) {
          const c = document.createElement('canvas');
          c.width = c.height = 256;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, 256, 256);
          out = ctx.getImageData(0, 0, 256, 256).data;
        }
      } catch { out = null; }
      samplers.set(mat, out);
      return out;
    };
    const splitGlass = ({ geo, material }) => {
      const isWheel = (material?.name || '').toLowerCase().includes('wheel');
      const samp = isWheel ? null : samplerFor(material);
      if (!samp) return [geo, null];
      const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv, colA = geo.attributes.color, uv1 = geo.attributes.uv1;
      const mk = () => ({ position: [], normal: [], uv: [], color: [], uv1: [] });
      const body = mk(), glass = mk();
      const pushV = (dst, i) => {
        dst.position.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        dst.normal.push(nor.getX(i), nor.getY(i), nor.getZ(i));
        dst.uv.push(uv.getX(i), uv.getY(i));
        dst.color.push(colA.getX(i), colA.getY(i), colA.getZ(i));
        if (uv1) dst.uv1.push(uv1.getX(i), uv1.getY(i));
      };
      const toGeo = (a) => {
        if (!a.position.length) return null;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(a.position, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(a.normal, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
        g.setAttribute('color', new THREE.Float32BufferAttribute(a.color, 3));
        if (uv1) g.setAttribute('uv1', new THREE.Float32BufferAttribute(a.uv1, 2));
        g.computeBoundingBox(); g.computeBoundingSphere();
        return g;
      };
      for (let i = 0; i + 2 < pos.count; i += 3) {
        const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
        let isGlass = false;
        if (cy > beltY) {
          let fu = ((uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3) % 1;
          let fv = ((uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3) % 1;
          if (fu < 0) fu += 1;
          if (fv < 0) fv += 1;
          const px = Math.min(255, Math.round(fu * 255));
          const py = Math.min(255, Math.round(fv * 255));
          const o = (py * 256 + px) * 4;
          const lum = (0.299 * samp[o] + 0.587 * samp[o + 1] + 0.114 * samp[o + 2]) / 255;
          const nyAbs = Math.abs((nor.getY(i) + nor.getY(i + 1) + nor.getY(i + 2)) / 3);
          isGlass = lum < 0.30 && nyAbs < 0.85; // vidro: escuro e (quase) vertical/inclinado — não teto nem tampo horizontal
        }
        const dst = isGlass ? glass : body;
        pushV(dst, i); pushV(dst, i + 1); pushV(dst, i + 2);
      }
      return [toGeo(body), toGeo(glass)];
    };
    const bodyGeos = [], glassGeos = [];
    for (const entry of geos) {
      const [b, g] = splitGlass(entry);
      if (b) bodyGeos.push(b);
      if (g) glassGeos.push(g);
    }
    const outParts = [];
    if (bodyGeos.length) {
      let mergedGeo = bodyGeos.length > 1 ? mergeGeometries(bodyGeos, false) : bodyGeos[0];
      if (mergedGeo && mergedGeo.attributes.position.count > 90000) mergedGeo = decimateGeo(mergedGeo, 0.07);
      if (mergedGeo) outParts.push({ geometry: mergedGeo, material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 }) });
    }
    if (glassGeos.length) {
      let glassGeo = glassGeos.length > 1 ? mergeGeometries(glassGeos, false) : glassGeos[0];
      if (glassGeo && glassGeo.attributes.position.count > 90000) glassGeo = decimateGeo(glassGeo, 0.07);
      if (glassGeo) outParts.push({ geometry: glassGeo, material: new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.45, roughness: 0.15, metalness: 0.25, depthWrite: false, side: THREE.DoubleSide }) });
    }
    if (outParts.length) {
      return { parts: outParts, rawScene: scene, heightM: size.y * k, lengthM: target };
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
    const needUv1 = geos.some((g) => g.attributes.uv1);
    const needUv2 = geos.some((g) => g.attributes.uv2);
    const norm = geos.map((g) => {
      let geo = g.index ? g.toNonIndexed() : g;
      for (const attr of Object.keys(geo.attributes)) {
        if (!['position', 'normal', 'uv', 'uv1', 'uv2'].includes(attr)) delete geo.attributes[attr];
      }
      if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      if (needUv1 && !geo.attributes.uv1) geo.setAttribute('uv1', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      if (needUv2 && !geo.attributes.uv2) geo.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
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
            prepareGlbScene(gltf.scene);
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
  // Sem LOD1 decimado: voxel de 0,6 m sobre a copa colapsava quase todos os
  // triângulos (fragmentos pretos no horizonte). LOD0 até o impostor (>130 m)
  // custa pouco — o culling por instância já corta o que não aparece.
  const lod1 = tree.parts.map((p) => ({ geometry: p.geometry, material: p.material }));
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
  root.updateWorldMatrix(true, true);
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
    const hasUv1 = geos.some((g) => g.attributes.uv1);
    const hasUv2 = geos.some((g) => g.attributes.uv2);
    for (const g of geos) {
      for (const a of Object.keys(g.attributes)) {
        if (!['position', 'normal'].includes(a) && !(hasUv && a === 'uv') && !(hasUv1 && a === 'uv1') && !(hasUv2 && a === 'uv2')) delete g.attributes[a];
      }
      if (hasUv && !g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (hasUv1 && !g.attributes.uv1) g.setAttribute('uv1', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (hasUv2 && !g.attributes.uv2) g.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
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
  // tint clareando (era escurecendo): a textura da copa já é escura e o lado
  // sombreado virava fragmentos pretos ao redor do spawn
  { key: 'tree', dx: -8.5, dz: 11.0, ry: 0.7, targetH: 5.2, tint: [1.35, 1.5, 1.2] }, // longe o bastante pra copa inteira caber no enquadramento do spawn (antes só fragmentos no canto)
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
          copy.envMapIntensity = 1.5; // lado sombreado não vira preto fechado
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
          if (!cache.has(entry.file)) {
            const gltf = await loader.loadAsync(`./assets/blendkit/${entry.file}`);
            prepareGlbScene(gltf.scene);
            cache.set(entry.file, gltf);
          }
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
