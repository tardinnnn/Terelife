import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import Stats from './stats.module.js';
import { events } from './src/core/events.js';
import { input } from './src/core/input.js';
import { gameState } from './src/core/state.js';
import { SAVE, persistSave } from './src/core/save.js';
import { gameClock } from './src/core/time.js';
import { buildPlayerMesh, createPlayerState, updatePlayer, updatePlayerDrive } from './src/player/player.js';
import { NpcManager } from './src/npc/npc.js';
import { CombatSystem, WEAPON_INFO } from './src/combat/combat.js';
import { TrafficManager } from './src/world/traffic.js';
import { PedestrianManager } from './src/world/pedestrians.js';
import { buildRoadGraph } from './src/world/roadGraph.js';
import { Caramelo } from './src/npc/caramelo.js';
import { tryLoadGlbAvatar, applyAppearanceMorphs } from './src/player/avatarGlb.js';
import {
  ROCKETBOX_AVATARS, loadRocketboxModel, loadRocketboxClips, loadRocketboxWalkClips, decimateSkinnedGeometry,
  normalizeAvatar, RocketboxRig, cloneRocketboxWalker,
} from './src/player/rocketbox.js';
import { StorefrontManager, fictionalBrandName, storefrontTexture } from './src/world/storefront.js';
import { Minimap } from './src/world/minimap.js';
import { loadBlendkitProps, loadCityKit, getCityKit, makeCityKitCarMesh, getTreeLODParts, makeTreeImpostor } from './src/world/blendkitProps.js';
import { InstancedMesh2 } from '@three.ez/instanced-mesh';
import RAPIER from './vendor/rapier.es.js';

// ---------------------------------------------------------------------------
// Teresópolis Open World — Protótipo Parte 1 (visual v2)
// Malha real (OSM) do núcleo Centro/Alto/Várzea, dirigível no navegador.
// Texturas 100% procedurais (canvas): asfalto com sinalização, fachadas com
// janelas, telhados, calçadas, grama. Propagação de: árvores, postes e
// carros estacionados. Serra dos Órgãos ao fundo (cenário; DEM real é a
// Parte 2, com o terreno jogável conformado).
// ---------------------------------------------------------------------------

const ORIGIN = { lat: -22.4374, lon: -42.9777 }; // ponto médio Centro <-> Mirante do Soberbo
const METERS_PER_DEG_LAT = 111320;
const METERS_PER_DEG_LON = 111320 * Math.cos(THREE.MathUtils.degToRad(ORIGIN.lat));
const WORLD_HALF = 4600;
const minimap = new Minimap(document.getElementById('minimap'), {
  origin: ORIGIN,
  metersPerDegLon: METERS_PER_DEG_LON,
  metersPerDegLat: METERS_PER_DEG_LAT,
  worldHalf: WORLD_HALF,
  missionTargetPos: () => missionTargetPos(),
});
// Spawn inicial: Mirante do Soberbo (BR-116, km 92) — terraço de contemplação
const SPAWN = { lat: -22.46266, lon: -42.98700 };

const ROAD_WIDTH = {
  motorway: 13, trunk: 12, primary: 10.5, secondary: 8.5, tertiary: 7,
  unclassified: 6, residential: 5.6, living_street: 5, service: 3.8,
  track: 3, pedestrian: 4, path: 1.8, footway: 1.6, steps: 2,
  cycleway: 2.4, crossing: 2, construction: 5, trunk_link: 10,
  primary_link: 8, secondary_link: 7, tertiary_link: 6, motorway_link: 8,
};
const MAJOR = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'motorway_link'];
const PATHS = ['footway', 'path', 'steps', 'cycleway', 'track', 'bridleway'];

function toWorld(lon, lat) {
  return {
    x: (lon - ORIGIN.lon) * METERS_PER_DEG_LON,
    z: (ORIGIN.lat - lat) * METERS_PER_DEG_LAT, // +z = sul
  };
}
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// --- Sistema local do Mirante do Soberbo -----------------------------------
// Eixos: u = ao longo da BR-116 (para NE/leste, rumo Teresópolis),
//        v = perpendicular para SSE (lado do vale/vista).
// Ponto de referência: ponto mais próximo do POI na pista da BR-116.
const MIRANTE = (() => {
  const p = toWorld(-42.98697, -22.462535);
  const ux = 0.991, uz = -0.133;
  const len = Math.hypot(ux, uz);
  return { x: p.x, z: p.z, ux: ux / len, uz: uz / len, vx: 0.133 / len, vz: 0.991 / len };
})();
function miranteLocal(x, z) {
  const dx = x - MIRANTE.x, dz = z - MIRANTE.z;
  return { along: dx * MIRANTE.ux + dz * MIRANTE.uz, across: dx * MIRANTE.vx + dz * MIRANTE.vz };
}
function mirantePt(along, across, yOff = 0) {
  const x = MIRANTE.x + MIRANTE.ux * along + MIRANTE.vx * across;
  const z = MIRANTE.z + MIRANTE.uz * along + MIRANTE.vz * across;
  return new THREE.Vector3(x, heightAt(x, z) + yOff, z);
}
const MIRANTE_RECT = { a0: -1250, a1: 1650, c0: -650, c1: 2550 };
// Perfil de travessia (across -> altura relativa ao terraço), do vídeo:
// terraço plano, queda íngreme pro vale de mata (-200 m), depois o paredão
// de pedra (Pedra do Elefante) sobe à esquerda da vista até ~+245 m.
const VALLEY_PROFILE = [
  [-650, 58], [-420, 42], [-220, 21], [-120, 9], [-45, 2], [30, 0], [58, -6],
  [95, -44], [180, -100], [320, -148], [520, -184], [760, -208], [950, -198],
  [1120, -140], [1260, -52], [1410, 84], [1560, 196], [1710, 248], [1900, 258],
  [2150, 222], [2550, 150],
];
function interpProfile(across) {
  const P = VALLEY_PROFILE;
  if (across <= P[0][0]) return P[0][1];
  for (let i = 0; i < P.length - 1; i++) {
    if (across <= P[i + 1][0]) {
      const t = (across - P[i][0]) / (P[i + 1][0] - P[i][0]);
      return lerp(P[i][1], P[i + 1][1], t);
    }
  }
  return P[P.length - 1][1];
}
function heightAtLocal(along, across) {
  const R = MIRANTE_RECT;
  const inside = Math.min(along - R.a0, R.a1 - along, across - R.c0, R.c1 - across);
  if (inside <= -300) return 0;
  const fall = sstep(0, 300, inside);
  if (fall <= 0) return 0;
  const shift = across > 800 ? 55 * Math.sin(along * 0.006) + 25 * Math.sin(along * 0.017 + 2) : 0;
  let h = interpProfile(across - shift);
  if (across > 1100) {
    let f = 0.92 + 0.08 * Math.sin(along * 0.004 + 0.7) + 0.04 * Math.sin(along * 0.013);
    if (along < -150) f *= Math.max(0.18, 1 - ((-150 - along) / 600) * 0.82); // crista desce para a bruma (SW)
    h = -50 + (h + 50) * f;
  }
  const roughAmp = sstep(14, 60, Math.abs(across)) * (across > 900 ? 0.35 : 1);
  h += (6 * Math.sin(along * 0.013 + across * 0.009)
      + 4 * Math.sin(along * 0.047 - across * 0.031)
      + 2.5 * Math.sin((along + across) * 0.09)) * roughAmp;
  // corredor da pista: segue o greide da BR-116
  const roadY = THREE.MathUtils.clamp(along * 0.008, -10, 12);
  h = lerp(h, roadY, 1 - sstep(13, 26, Math.abs(across)));
  // terraço do mirante: retângulo plano na borda do abismo
  const dxo = Math.max(-45 - along, along - 40, 0);
  const dzo = Math.max(12 - across, across - 58, 0);
  const tf = 1 - sstep(0, 8, Math.hypot(dxo, dzo));
  h = lerp(h, 0, tf);
  return h * fall;
}
function authoredHeightAt(x, z) {
  const { along, across } = miranteLocal(x, z);
  return heightAtLocal(along, across);
}

// DEM real (tools/build_dem.py): grade de 30 m, datum = elevação no Mirante do Soberbo.
// Perto do terraço, o perfil autoral do vídeo compõe com o DEM (blend por distância);
// longe dele, quem manda é o relevo real (centro no vale, BR-116 subindo a serra).
let DEM = null;
const DEMTILE_CACHE = new Map(); // tiles DEM 500 m dos blocos carregados (tools/build_chunks500.py)
const CHUNK_CELL = 500;
async function loadDEM() {
  try {
    const meta = await (await fetch('./data/dem.json')).json();
    const buf = await (await fetch('./data/dem.bin')).arrayBuffer();
    DEM = { ...meta, data: new Float32Array(buf) };
    console.log(`[dem] grade ${meta.nx}x${meta.nz} datum mirante ${meta.datumElev.toFixed(0)}m`);
  } catch (e) {
    console.warn('[dem] nao carregou, usando relevo autoral', e);
    DEM = null;
  }
}
let DEMFAR = null;
async function loadDemFar() {
  try {
    const meta = await (await fetch('./data/dem_far.json')).json();
    const buf = await (await fetch('./data/dem_far.bin')).arrayBuffer();
    DEMFAR = { ...meta, data: new Float32Array(buf) };
    console.log(`[dem-far] grade ${meta.nx}x${meta.nz} @${meta.cell}m`);
  } catch (e) {
    console.warn('[dem-far] nao carregou', e);
    DEMFAR = null;
  }
}
function demFarHeightAt(x, z) {
  if (!DEMFAR) return null;
  const gx = (x - DEMFAR.minX) / DEMFAR.cell;
  const gz = (z - DEMFAR.minZ) / DEMFAR.cell;
  if (gx < 0 || gz < 0 || gx > DEMFAR.nx - 1 || gz > DEMFAR.nz - 1) return null;
  const x0 = Math.floor(gx), z0 = Math.floor(gz);
  const x1 = Math.min(x0 + 1, DEMFAR.nx - 1), z1 = Math.min(z0 + 1, DEMFAR.nz - 1);
  const fx = gx - x0, fz = gz - z0;
  const d = DEMFAR.data;
  const a = d[z0 * DEMFAR.nx + x0], b = d[z0 * DEMFAR.nx + x1];
  const c = d[z1 * DEMFAR.nx + x0], e = d[z1 * DEMFAR.nx + x1];
  return lerp(lerp(a, b, fx), lerp(c, e, fx), fz) - DEMFAR.datumElev;
}
function demHeightAt(x, z) {
  if (!DEM) return null;
  const gx = (x - DEM.minX) / DEM.cell;
  const gz = (z - DEM.minZ) / DEM.cell;
  if (gx < 0 || gz < 0 || gx > DEM.nx - 1 || gz > DEM.nz - 1) return null;
  const x0 = Math.floor(gx), z0 = Math.floor(gz);
  const x1 = Math.min(x0 + 1, DEM.nx - 1), z1 = Math.min(z0 + 1, DEM.nz - 1);
  const fx = gx - x0, fz = gz - z0;
  const d = DEM.data;
  const a = d[z0 * DEM.nx + x0], b = d[z0 * DEM.nx + x1];
  const c = d[z1 * DEM.nx + x0], e = d[z1 * DEM.nx + x1];
  return lerp(lerp(a, b, fx), lerp(c, e, fx), fz) - DEM.datumElev;
}
function demTileHeightAt(x, z) {
  const cx = Math.floor(x / CHUNK_CELL), cz = Math.floor(z / CHUNK_CELL);
  const tile = DEMTILE_CACHE.get(`${cx},${cz}`);
  if (!tile) return null;
  const TN = 34;
  const gx = ((x - cx * CHUNK_CELL) / CHUNK_CELL) * (TN - 1);
  const gz = ((z - cz * CHUNK_CELL) / CHUNK_CELL) * (TN - 1);
  const ix = Math.min(Math.floor(gx), TN - 2), iz = Math.min(Math.floor(gz), TN - 2);
  const fx = Math.max(0, gx - ix), fz = Math.max(0, gz - iz);
  const a = tile[iz * TN + ix], b = tile[iz * TN + ix + 1];
  const c = tile[(iz + 1) * TN + ix], d = tile[(iz + 1) * TN + ix + 1];
  const datum = DEM ? DEM.datumElev : 969.1;
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz) - datum;
}
function heightAt(x, z) {
  const auth = authoredHeightAt(x, z);
  const dem = demHeightAt(x, z);
  if (dem === null) {
    const tileH = demTileHeightAt(x, z);
    if (tileH !== null) return tileH;
    const far = demFarHeightAt(x, z);
    return far === null ? auth : far;
  }
  const { along, across } = miranteLocal(x, z);
  const R = MIRANTE_RECT;
  const inside = Math.min(along - R.a0, R.a1 - along, across - R.c0, R.c1 - across);
  const distM = Math.hypot(along, across);
  const w = sstep(0, 600, inside) * 0.5 * Math.exp(-((distM / 300) ** 2));
  return lerp(dem, auth, w);
}
// Perfil longitudinal suavizado de uma via: estrada real não acompanha cada ondulação do DEM
function smoothHeights(pts) {
  const raw = pts.map((p) => heightAt(p.x, p.z));
  if (raw.length < 3) return raw;
  const out = raw.slice();
  for (let i = 0; i < raw.length; i++) {
    let sum = 0, wsum = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(raw.length - 1, i + 3); j++) {
      const d = Math.hypot(pts[j].x - pts[i].x, pts[j].z - pts[i].z);
      const w = Math.max(0, 1 - d / 90);
      sum += raw[j] * w;
      wsum += w;
    }
    out[i] = wsum ? sum / wsum : raw[i];
  }
  return out;
}
// Grade espacial dos segmentos viários (corredor estrada × terreno: cut & fill)
const roadGrid = new Map();
function closestRoad(x, z) {
  const cx = Math.floor(x / 60), cz = Math.floor(z / 60);
  let best = null;
  const seen = new Set();
  for (let ix = cx - 1; ix <= cx + 1; ix++) {
    for (let iz = cz - 1; iz <= cz + 1; iz++) {
      const cell = roadGrid.get(`${ix},${iz}`);
      if (!cell) continue;
      for (const seg of cell) {
        if (seen.has(seg)) continue;
        seen.add(seg);
        const r = closestOnSegment(x, z, seg.ax, seg.az, seg.bx, seg.bz);
        if (!best || r.dist < best.dist) best = { ...r, seg };
      }
    }
  }
  return best;
}
function terrainHeight(x, z) {
  const base = heightAt(x, z);
  const near = closestRoad(x, z);
  if (near && near.dist < 30 && near.seg.ha !== undefined) {
    const roadH = lerp(near.seg.ha, near.seg.hb, near.t);
    const inner = near.seg.width / 2 + 2.5; // pista + acostamento achatados na altura da estrada
    return lerp(base, roadH, 1 - sstep(inner, inner + 12, near.dist));
  }
  return base;
}
function roadHeightAt(x, z) {
  const near = closestRoad(x, z);
  if (near && near.seg.ha !== undefined) return lerp(near.seg.ha, near.seg.hb, near.t);
  return terrainHeight(x, z);
}
function slopeAtLocal(along, across) {
  const e = 12;
  const da = (heightAtLocal(along + e, across) - heightAtLocal(along - e, across)) / (2 * e);
  const dc = (heightAtLocal(along, across + e) - heightAtLocal(along, across - e)) / (2 * e);
  return Math.hypot(da, dc);
}

// --- Texturas procedurais (canvas) -----------------------------------------
function makeTexture(size, draw, { repeat = true } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  if (repeat) { tex.wrapS = tex.wrapT = THREE.RepeatWrapping; }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
function speckle(ctx, size, count, colors, alpha = 1, maxSize = 2.2) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = pick(colors);
    ctx.globalAlpha = alpha * rand(0.3, 1);
    ctx.fillRect(rand(0, size), rand(0, size), rand(0.6, maxSize), rand(0.6, maxSize));
  }
  ctx.globalAlpha = 1;
}

const grassTex = makeTexture(512, (ctx, s) => {
  ctx.fillStyle = '#5d7250'; ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 380; i++) {
    ctx.fillStyle = pick(['#677f57', '#546b47', '#71855d', '#4d633f', '#7d8c63']);
    ctx.globalAlpha = rand(0.10, 0.30);
    ctx.beginPath();
    ctx.ellipse(rand(0, s), rand(0, s), rand(5, 26), rand(3, 14), rand(0, 3), 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  speckle(ctx, s, 4200, ['#42563a', '#87a06f', '#6d8a58'], 0.55, 2.6);
});

// Chão urbano: lotes/calcadas/terra batida entre os prédios (não é grama de parque)
const urbanGroundTex = makeTexture(512, (ctx, s) => {
  ctx.fillStyle = '#6e7863'; ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 190; i++) {
    ctx.save();
    ctx.translate(rand(0, s), rand(0, s));
    ctx.rotate(rand(0, Math.PI));
    ctx.fillStyle = pick(['#8b9084', '#7d7466', '#949a8e', '#767f6e', '#847a68']);
    ctx.globalAlpha = rand(0.16, 0.38);
    ctx.fillRect(-rand(14, 70), -rand(8, 34), rand(28, 140), rand(16, 68));
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  speckle(ctx, s, 2400, ['#5c6653', '#9aa092', '#7c8378'], 0.6, 2.4);
});

const concreteTex = makeTexture(256, (ctx, s) => {
  ctx.fillStyle = '#9aa09b'; ctx.fillRect(0, 0, s, s);
  speckle(ctx, s, 1800, ['#878e89', '#adb3ad', '#7c837e'], 0.7, 2);
  ctx.strokeStyle = 'rgba(40,44,42,0.4)'; ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, s, s);
  ctx.beginPath(); ctx.moveTo(s / 2, 0); ctx.lineTo(s / 2, s); ctx.stroke();
});

function asphaltTexture(major) {
  return makeTexture(256, (ctx, s) => {
    ctx.fillStyle = '#34373b'; ctx.fillRect(0, 0, s, s);
    // trilhas de pneu
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(52, 0, 30, s); ctx.fillRect(174, 0, 30, s);
    speckle(ctx, s, 3200, ['#2b2e32', '#43474c', '#555b60', '#23262a'], 0.9, 2);
    for (let i = 0; i < 12; i++) { // remendos / manchas
      ctx.fillStyle = 'rgba(20,22,25,0.25)';
      ctx.beginPath();
      ctx.ellipse(rand(0, s), rand(0, s), rand(10, 38), rand(6, 20), rand(0, 3), 0, 7);
      ctx.fill();
    }
    if (major) {
      ctx.fillStyle = 'rgba(240,240,235,0.75)'; // linhas de borda
      ctx.fillRect(9, 0, 5, s); ctx.fillRect(s - 14, 0, 5, s);
      ctx.fillStyle = 'rgba(250,205,60,0.55)'; // faixa central tracejada
      ctx.fillRect(s / 2 - 3, 6, 6, 78);
    } else {
      ctx.fillStyle = 'rgba(235,235,230,0.25)';
      ctx.fillRect(s / 2 - 2, 10, 4, 60);
    }
  });
}
const asphaltMajorTex = asphaltTexture(true);
const asphaltMinorTex = asphaltTexture(false);

const roofTex = makeTexture(256, (ctx, s) => {
  ctx.fillStyle = '#b5aca2'; ctx.fillRect(0, 0, s, s);
  speckle(ctx, s, 1200, ['#a79e93', '#c2bab0', '#9a9186'], 0.8, 2.4);
  ctx.strokeStyle = 'rgba(30,26,22,0.35)'; ctx.lineWidth = 2;
  for (let y = 0; y <= s; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(s, y); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(30,26,22,0.22)';
  for (let row = 0; row < s / 32; row++) {
    const off = (row % 2) * 21;
    for (let x = off; x < s; x += 42) {
      ctx.beginPath(); ctx.moveTo(x, row * 32); ctx.lineTo(x, row * 32 + 32); ctx.stroke();
    }
  }
});

const waterTex = makeTexture(256, (ctx, s) => {
  ctx.fillStyle = '#5f8fc0'; ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 70; i++) {
    ctx.strokeStyle = pick(['rgba(255,255,255,0.35)', 'rgba(160,205,240,0.4)', 'rgba(40,80,130,0.35)']);
    ctx.lineWidth = rand(1, 3);
    const y = rand(0, s);
    ctx.beginPath(); ctx.moveTo(rand(0, s * 0.6), y);
    ctx.quadraticCurveTo(rand(0, s), y + rand(-6, 6), rand(s * 0.4, s), y + rand(-4, 4));
    ctx.stroke();
  }
});

function facadeTexture({ base, commercial = false, seed = 1 }) {
  return makeTexture(256, (ctx, s) => {
    let rngSeed = seed * 9973;
    const rnd = () => { rngSeed = (rngSeed * 1103515245 + 12345) & 0x7fffffff; return rngSeed / 0x7fffffff; };
    ctx.fillStyle = base; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.07)';
      ctx.fillRect(rnd() * s, rnd() * s, rnd() * 3, rnd() * 3);
    }
    // sujidade no rodapé (canvas: baixo = térreo)
    const grad = ctx.createLinearGradient(0, s - 46, 0, s);
    grad.addColorStop(0, 'rgba(30,28,24,0)'); grad.addColorStop(1, 'rgba(30,28,24,0.35)');
    ctx.fillStyle = grad; ctx.fillRect(0, s - 46, s, 46);
    // janelas dos pavimentos superiores: fileiras a cada ~85px
    for (const wy of [18, 100]) {
      for (const wx of [24, 98, 172]) {
        ctx.fillStyle = rnd() > 0.78 ? '#c9a45c' : '#2e4250';
        ctx.fillRect(wx, wy, 54, 46);
        ctx.strokeStyle = 'rgba(15,18,20,0.55)'; ctx.lineWidth = 3; ctx.strokeRect(wx, wy, 54, 46);
        ctx.fillStyle = 'rgba(255,255,255,0.20)'; ctx.fillRect(wx + 4, wy + 4, 20, 14);
      }
    }
    if (commercial) {
      ctx.fillStyle = '#3a2f28'; ctx.fillRect(0, 176, s, 20); // faixa da loja
      ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillRect(14, 182, 120, 8);
      ctx.fillStyle = '#2b3d49'; ctx.fillRect(10, 198, s - 20, 58); // vitrine
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      for (let x = 10; x < s - 10; x += 34) ctx.fillRect(x, 198, 10, 58);
    } else {
      for (const wx of [20, 176]) { // janelas do térreo
        ctx.fillStyle = rnd() > 0.8 ? '#c9a45c' : '#33454f';
        ctx.fillRect(wx, 202, 52, 40);
        ctx.strokeStyle = 'rgba(15,18,20,0.55)'; ctx.lineWidth = 3; ctx.strokeRect(wx, 202, 52, 40);
      }
      ctx.fillStyle = '#41332a'; ctx.fillRect(108, 196, 40, 60); // porta
      ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fillRect(140, 222, 4, 4);
    }
  });
}
const facadeTexes = [
  facadeTexture({ base: '#cfc3a9', seed: 1 }),
  facadeTexture({ base: '#b08263', seed: 2 }),
  facadeTexture({ base: '#d8d8d2', commercial: true, seed: 3 }),
  facadeTexture({ base: '#a7b0ac', seed: 4 }),
  facadeTexture({ base: '#c8ad8d', commercial: true, seed: 5 }),
  facadeTexture({ base: '#cbd3d6', seed: 6 }),
];

// --- Texturas PBR reais (Poly Haven, CC0, 1k: diffuse+normal+roughness) ----
let PBR = null;
function markingsCanvas(imgTex, major) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  if (imgTex && imgTex.image) {
    ctx.drawImage(imgTex.image, 0, 0, 512, 512);
  } else {
    ctx.fillStyle = '#34373b'; ctx.fillRect(0, 0, 512, 512);
    speckle(ctx, 512, 3200, ['#2b2e32', '#43474c', '#555b60', '#23262a'], 0.9, 3);
  }
  ctx.fillStyle = 'rgba(12,12,20,0.18)';
  ctx.fillRect(104, 0, 60, 512); ctx.fillRect(348, 0, 60, 512); // trilhas de pneu
  if (major) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(16, 0, 14, 512); ctx.fillRect(482, 0, 14, 512);
    ctx.fillStyle = 'rgba(250,205,60,0.92)';
    ctx.fillRect(248, 12, 16, 168);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(250, 20, 12, 132);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
async function loadPBRTextures() {
  const loader = new THREE.TextureLoader();
  const load = async (url, srgb) => {
    try {
      const t = await loader.loadAsync(url);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    } catch (e) {
      console.warn('[pbr] falhou', url);
      return null;
    }
  };
  const jobs = [];
  for (const name of ['asphalt_01', 'brushed_concrete', 'leafy_grass']) {
    jobs.push(load(`textures/${name}_diff.webp`, true));
    jobs.push(load(`textures/${name}_nor.webp`, false));
    jobs.push(load(`textures/${name}_rough.webp`, false));
  }
  const [aD, aN, aR, cD, cN, cR, gD, gN, gR] = await Promise.all(jobs);
  if (!aD && !cD && !gD) return null;
  const pack = (d, n, r) => (d ? { diff: d, nor: n || undefined, rough: r || undefined } : null);
  return {
    asphalt: { diff: markingsCanvas(aD, false), nor: aN || undefined, rough: aR || undefined },
    asphaltMajor: { diff: markingsCanvas(aD, true), nor: aN || undefined, rough: aR || undefined },
    concrete: pack(cD, cN, cR),
    grass: pack(gD, gN, gR),
  };
}
function pbrParams(set, fallbackMap) {
  if (!set) return { map: fallbackMap };
  const o = { map: set.diff };
  if (set.nor) o.normalMap = set.nor;
  if (set.rough) o.roughnessMap = set.rough;
  return o;
}

// --- Cena, céu, luz --------------------------------------------------------
let canvas = document.getElementById('game');
let renderer = null;
{
  // Tenta do mais capaz pro mais leve, sempre num canvas novo (canvas que
  // falhou em criar contexto fica inutilizável pros próximos attempts).
  const attempts = [
    { antialias: true },
    { antialias: false, failIfMajorPerformanceCaveat: false },
    { antialias: false, failIfMajorPerformanceCaveat: false, powerPreference: 'low-power' },
  ];
  let lastErr = null;
  for (const opts of attempts) {
    try {
      const c = document.createElement('canvas');
      c.id = 'game';
      const r = new THREE.WebGLRenderer({ canvas: c, ...opts });
      if (canvas.parentNode) canvas.parentNode.replaceChild(c, canvas);
      canvas = c;
      renderer = r;
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!renderer) {
    const el = document.getElementById('loading');
    if (el) el.textContent = 'WebGL indisponível neste navegador/dispositivo. Feche outras abas, recarregue (F5) e tente no PC com Chrome/Edge atualizado.';
    throw lastErr;
  }
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false; // atualizado em fatias no animate (throttle)
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.82;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xbfd9e8, 0.00005);

// Céu físico (three/addons Sky); direção do sol compartilhada com a luz principal
const SUN_DIR = new THREE.Vector3().setFromSphericalCoords(
  1,
  THREE.MathUtils.degToRad(90 - 52),
  THREE.MathUtils.degToRad(78)
);
{
  const sky = new Sky();
  sky.scale.setScalar(20000);
  const u = sky.material.uniforms;
  u.turbidity.value = 6;
  u.rayleigh.value = 1.8;
  u.mieCoefficient.value = 0.002;
  u.mieDirectionalG.value = 0.85;
  u.sunPosition.value.copy(SUN_DIR);
  scene.add(sky);
}

// HDRI do Poly Haven (CC0) como luz ambiente/image-based; se falhar, seguem as luzes atuais
new RGBELoader().load(
  'textures/env_kloofendal_1k.hdr',
  (hdr) => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose();
    pmrem.dispose();
  },
  undefined,
  (err) => console.warn('[hdri] nao carregou, seguindo sem ele', err)
);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 30000);

const sun = new THREE.DirectionalLight(0xfff1d6, 2.7);
sun.position.set(800, 1200, -500);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -140; sun.shadow.camera.right = 140;
sun.shadow.camera.top = 140; sun.shadow.camera.bottom = -140;
sun.shadow.camera.far = 2200;
sun.shadow.bias = -0.0004;
scene.add(sun); scene.add(sun.target);
scene.add(new THREE.HemisphereLight(0xbdd8ee, 0x5c6b4d, 0.85));

// Nuvens (sprites suaves derivation)
const clouds = [];
{
  const cloudTex = makeTexture(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    for (let i = 0; i < 26; i++) {
      const x = rand(40, s - 40), y = rand(90, 165), r = rand(18, 46);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.30)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    }
  }, { repeat: false });
  for (let i = 0; i < 14; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: rand(0.5, 0.85), depthWrite: false }));
    const a = rand(0, Math.PI * 2), r = rand(2500, 8000);
    sp.position.set(Math.cos(a) * r, rand(850, 1400), Math.sin(a) * r);
    sp.scale.set(rand(1200, 2200), rand(300, 520), 1);
    scene.add(sp); clouds.push(sp);
  }
}

// Serra ao fundo: cordilheira procedural ao redor, alta ao norte/noroeste
{
  const SEG = 180;
  const peakAt = (a) => {
    let d = Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2)); // distancia pro norte
    const north = Math.exp(-(d * d) / 0.55);
    d = Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI)); // oeste
    const west = Math.exp(-(d * d) / 0.4);
    const n = Math.sin(a * 7.3) * 90 + Math.sin(a * 23.7 + 1.7) * 45 + Math.sin(a * 3.1 + 4) * 110;
    return Math.max(140, 300 + north * 1050 + west * 460 + n);
  };
  const rows = [ // [fatorRaio, fatorAltura]
    [10500, 0], [1, 0.55], [1.12, 1], [1.3, 0.4], [16500, 0],
  ];
  const positions = [], colors = [];
  const cLow = new THREE.Color(0x385136), cHigh = new THREE.Color(0x62755d), cRock = new THREE.Color(0x7a7d74);
  const col = new THREE.Color();
  const vert = (a, rowIdx, ridgeR, h) => {
    const [rf, hf] = rows[rowIdx];
    const rr = 11800 + Math.sin(a * 5.1) * 900; // raio da crista por ângulo (sem rachadura entre segmentos)
    const r = rowIdx === 0 ? rf : rowIdx === 4 ? rf : rr * rf;
    const y = h * hf - 2;
    col.copy(cLow).lerp(hf > 0.75 ? cRock : cHigh, hf * rand(0.7, 1));
    positions.push(Math.cos(a) * r, y, Math.sin(a) * r);
    colors.push(col.r, col.g, col.b);
  };
  for (let i = 0; i < SEG; i++) {
    const a0 = (i / SEG) * Math.PI * 2, a1 = ((i + 1) / SEG) * Math.PI * 2;
    const ridgeR = 6400 + Math.sin(a0 * 5.1) * 500;
    const h = peakAt(a0);
    for (let j = 0; j < rows.length - 1; j++) {
      vert(a0, j, ridgeR, h); vert(a1, j, ridgeR, h); vert(a1, j + 1, ridgeR, peakAt(a1));
      vert(a0, j, ridgeR, h); vert(a1, j + 1, ridgeR, peakAt(a1)); vert(a0, j + 1, ridgeR, h);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mountains = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
  // scene.add(mountains); // anel procedural substituido pelo DEM distante (dem_far)
}

let farGroundMat, coreGroundMat, coreGroundMesh;
// Chão com textura de grama
{
  const farTex = grassTex.clone(); farTex.repeat.set(380, 380); farTex.needsUpdate = true;
  const far = new THREE.Mesh(
    new THREE.CircleGeometry(15000, 48),
    (farGroundMat = new THREE.MeshStandardMaterial({ map: farTex, roughness: 1 }))
  );
  far.rotation.x = -Math.PI / 2; far.position.y = -900; // Baixada, ~900 m abaixo do mirante. NÃO subir daqui: acima do DEM fino ele vira uma manta sobre a cidade
  scene.add(far);

  const coreTex = urbanGroundTex.clone(); coreTex.repeat.set(600, 600); coreTex.needsUpdate = true;
  const coreGeo = new THREE.PlaneGeometry(WORLD_HALF * 2 + 600, WORLD_HALF * 2 + 600, 224, 224);
  coreGeo.rotateX(-Math.PI / 2);
  { // terreno base segue o relevo do Mirante (vale/paredão); cidade permanece plana.
    // Sob o patch de alta resolução ele desce 3 m pra não brigar no z-buffer.
    const pa = coreGeo.attributes.position;
    const colors = new Float32Array(pa.count * 3);
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), z = pa.getZ(i);
      const { along, across } = miranteLocal(x, z);
      const R = MIRANTE_RECT;
      const inside = Math.min(along - R.a0, R.a1 - along, across - R.c0, R.c1 - across);
      pa.setY(i, heightAt(x, z) - 3 * sstep(0, 300, inside));
      // variação macro de cor (mata/campo/lote) pra quebrar a repetição da textura
      const n = 0.5 + 0.5 * Math.sin(x * 0.0016 + 1.7) * Math.sin(z * 0.0013 + 0.4);
      const n2 = 0.5 + 0.5 * Math.sin(x * 0.00042 - 2.0) * Math.sin(z * 0.00055 + 3.1);
      const g = 0.72 + n * 0.38 + n2 * 0.12;
      colors[i * 3] = g * 0.92;
      colors[i * 3 + 1] = g * 1.05;
      colors[i * 3 + 2] = g * 0.88;
    }
    coreGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    coreGeo.computeVertexNormals();
  }
  coreGroundMesh = new THREE.Mesh(
    coreGeo,
    (coreGroundMat = new THREE.MeshStandardMaterial({ map: coreTex, roughness: 1, vertexColors: true }))
  );
  coreGroundMesh.receiveShadow = true;
  scene.add(coreGroundMesh);
}

// Detalhe de grama perto da câmera: plano 70 m que segue o jogador (snap 10 m)
// com textura fina — o chão base tem células de ~32 m e estica no primeiro plano.
let detailGround = null;
{
  const alphaCanvas = document.createElement('canvas');
  alphaCanvas.width = alphaCanvas.height = 256;
  const actx = alphaCanvas.getContext('2d');
  const grad = actx.createRadialGradient(128, 128, 40, 128, 128, 128);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.75, '#ffffff');
  grad.addColorStop(1, '#000000');
  actx.fillStyle = grad;
  actx.fillRect(0, 0, 256, 256);
  const alphaTex = new THREE.CanvasTexture(alphaCanvas);
  const detailTex = grassTex.clone();
  detailTex.repeat.set(20, 20);
  detailTex.needsUpdate = true;
  const dg = new THREE.PlaneGeometry(70, 70, 20, 20);
  dg.rotateX(-Math.PI / 2);
  detailGround = new THREE.Mesh(dg, new THREE.MeshStandardMaterial({
    map: detailTex, alphaMap: alphaTex, transparent: true, depthWrite: false,
    roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  detailGround.frustumCulled = false;
  detailGround.renderOrder = 1;
  detailGround.userData.sx = Infinity;
  scene.add(detailGround);
}
function updateDetailGround(sx, sz) {
  detailGround.userData.sx = sx;
  detailGround.userData.sz = sz;
  const pa = detailGround.geometry.attributes.position;
  for (let i = 0; i < pa.count; i++) {
    pa.setY(i, terrainHeight(sx + pa.getX(i), sz + pa.getZ(i)) + 0.07);
  }
  pa.needsUpdate = true;
  detailGround.position.set(sx, 0, sz);
  detailGround.geometry.computeVertexNormals();
}

// --- Construção da cidade ---------------------------------------------------
const namedSegments = []; // segmentos do minimapa vivem em minimap.segments (src/world/minimap.js)
const drivableSegments = []; // {ax,az,bx,bz,width,highway,len}
const roadPoints = [];       // amostragem pra teste de distancia (vegetacao)
let roadFeatures = [];

function buildRibbonsInto(features, widthOf, y, uvPerMeter, roadProfile, positions, uvs) {
  for (const f of features) {
    const coords = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [f.geometry.coordinates];
    for (const line of coords) {
      const pts = line.map(([lon, lat]) => toWorld(lon, lat));
      const hs = roadProfile ? smoothHeights(pts) : null;
      let dist = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len < 0.01) continue;
        const hw = widthOf(f.properties) / 2;
        const px = (-dz / len) * hw, pz = (dx / len) * hw;
        const v0 = dist * uvPerMeter, v1 = (dist + len) * uvPerMeter;
        // ordem dos vértices com normal pra cima (+Y); tEnd marca a ponta do segmento (perfil da pista)
        const quad = [
          [[a.x + px, a.z + pz], [0, v0], 0], [[b.x - px, b.z - pz], [1, v1], 1], [[a.x - px, a.z - pz], [1, v0], 0],
          [[a.x + px, a.z + pz], [0, v0], 0], [[b.x + px, b.z + pz], [0, v1], 1], [[b.x - px, b.z - pz], [1, v1], 1],
        ];
        for (const [[x, z], [u, v], tEnd] of quad) {
          const yy = roadProfile ? lerp(hs[i], hs[i + 1], tEnd) + y : (typeof y === 'function' ? y(x, z) : y);
          positions.push(x, yy, z);
          uvs.push(u, v);
        }
        dist += len;
      }
    }
  }
}

function buildRibbons(features, widthOf, y, uvPerMeter = 1 / 12, roadProfile = false) {
  const positions = [], uvs = [];
  buildRibbonsInto(features, widthOf, y, uvPerMeter, roadProfile, positions, uvs);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

// buildRibbons em fatias: arrays compartilhados (sem mergeGeometries no fim —
// copiar a geometria inteira do bloco de uma vez era parte do spike), com
// normais calculadas por fatia e rendimento a cada ~6 ms de trabalho.
async function buildRibbonsSliced(features, widthOf, y, uvPerMeter = 1 / 12, roadProfile = false, stage = 'asfalto') {
  const positions = [], uvs = [], normals = [];
  let bt = performance.now();
  for (let i = 0; i < features.length; i++) {
    const vStart = positions.length / 3;
    buildRibbonsInto([features[i]], widthOf, y, uvPerMeter, roadProfile, positions, uvs);
    const vEnd = positions.length / 3;
    for (let v = vStart; v < vEnd; v++) normals.push(0, 0, 0);
    for (let v = vStart; v + 2 < vEnd; v += 3) {
      const ax = positions[v * 3], ay = positions[v * 3 + 1], az = positions[v * 3 + 2];
      const bx = positions[(v + 1) * 3], by = positions[(v + 1) * 3 + 1], bz = positions[(v + 1) * 3 + 2];
      const cx = positions[(v + 2) * 3], cy = positions[(v + 2) * 3 + 1], cz = positions[(v + 2) * 3 + 2];
      const cbx = cx - bx, cby = cy - by, cbz = cz - bz;
      const abx = ax - bx, aby = ay - by, abz = az - bz;
      const nx = cby * abz - cbz * aby, ny = cbz * abx - cbx * abz, nz = cbx * aby - cby * abx;
      for (let k = 0; k < 3; k++) {
        normals[(v + k) * 3] += nx; normals[(v + k) * 3 + 1] += ny; normals[(v + k) * 3 + 2] += nz;
      }
    }
    for (let v = vStart; v < vEnd; v++) {
      const nx = normals[v * 3], ny = normals[v * 3 + 1], nz = normals[v * 3 + 2];
      const l = Math.hypot(nx, ny, nz) || 1;
      normals[v * 3] = nx / l; normals[v * 3 + 1] = ny / l; normals[v * 3 + 2] = nz / l;
    }
    if ((i & 3) === 3) bt = await budgetYield(bt, stage);
  }
  if (!positions.length) return buildRibbons([], widthOf, y, uvPerMeter, roadProfile);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

async function buildBuildings(features) {
  const facadeGroups = facadeTexes.map(() => ({ pos: [], uv: [] }));
  const roof = { pos: [], uv: [], col: [] };
  const ROOF_TINTS = [[0.58, 0.38, 0.31], [0.5, 0.5, 0.53], [0.64, 0.5, 0.4], [0.42, 0.42, 0.45], [0.55, 0.44, 0.35]];
  const push = (arr, x, y, z, u, v) => { arr.pos.push(x, y, z); arr.uv.push(u, v); };

  let bt = performance.now();
  for (let idx = 0; idx < features.length; idx++) {
    const f = features[idx];
    const ring = f.geometry.coordinates[0];
    const pts2d = ring.slice(0, -1).map(([lon, lat]) => {
      const w = toWorld(lon, lat);
      return new THREE.Vector2(w.x, w.z);
    });
    if (pts2d.length < 3) continue;
    const h = Math.max(2.6, f.properties.height_m || 4);
    const baseY = terrainHeight(
      pts2d.reduce((s, p) => s + p.x, 0) / pts2d.length,
      pts2d.reduce((s, p) => s + p.y, 0) / pts2d.length
    );
    let area = 0;
    for (let i = 0; i < pts2d.length; i++) {
      const a = pts2d[i], b = pts2d[(i + 1) % pts2d.length];
      area += (a.x * b.y - b.x * a.y) / 2;
    }
    area = Math.abs(area);
    const xs = pts2d.map((p) => p.x), zs = pts2d.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
    const bw = maxX - minX, bd = maxZ - minZ;
    const rectangular = area > 0 && (bw * bd) / area < 1.45;

    const isCommercial = f.properties.shop || f.properties.amenity || ['commercial', 'retail'].includes(f.properties.building);
    let variant;
    if (isCommercial) variant = pick([2, 4]);
    else if (f.properties.building === 'apartments') variant = pick([3, 5]);
    else variant = idx % 6 === 2 ? 1 : [0, 0, 3, 5][idx % 4];
    const G = facadeGroups[variant];
    let cum = 0;
    for (let i = 0; i < pts2d.length; i++) {
      const a = pts2d[i], b = pts2d[(i + 1) % pts2d.length];
      const L = a.distanceTo(b);
      const u0 = cum / 9, u1 = (cum + L) / 9, v1 = h / 9;
      push(G, a.x, baseY, a.y, u0, 0); push(G, b.x, baseY, b.y, u1, 0); push(G, b.x, baseY + h, b.y, u1, v1);
      push(G, a.x, baseY, a.y, u0, 0); push(G, b.x, baseY + h, b.y, u1, v1); push(G, a.x, baseY + h, a.y, u0, v1);
      cum += L;
    }

    const tint = ROOF_TINTS[idx % ROOF_TINTS.length];
    const roofTri = (p1, p2, p3, shade = 1) => {
      for (const p of [p1, p2, p3]) {
        roof.pos.push(p.x, p.y, p.z);
        roof.uv.push(p.x / 3, p.z / 3);
        roof.col.push(tint[0] * shade, tint[1] * shade, tint[2] * shade);
      }
    };
    if (rectangular && h <= 8.5 && bw > 3 && bd > 3) {
      // telhado de duas águas com beiral
      const ov = 0.35;
      const x1 = minX - ov, x2 = maxX + ov, z1 = minZ - ov, z2 = maxZ + ov;
      const roofH = THREE.MathUtils.clamp(Math.min(bw, bd) * 0.3, 0.9, 2.4);
      const A = { x: x1, y: baseY + h, z: z1 }, B = { x: x2, y: baseY + h, z: z1 }, C = { x: x2, y: baseY + h, z: z2 }, D = { x: x1, y: baseY + h, z: z2 };
      if (bw >= bd) {
        const ins = bw * 0.22;
        const R1 = { x: x1 + ins, y: baseY + h + roofH, z: (z1 + z2) / 2 }, R2 = { x: x2 - ins, y: baseY + h + roofH, z: (z1 + z2) / 2 };
        roofTri(A, B, R2); roofTri(A, R2, R1);
        roofTri(C, D, R1); roofTri(C, R1, R2);
        roofTri(A, R1, D, 0.85); roofTri(B, C, R2, 0.85);
      } else {
        const ins = bd * 0.22;
        const R1 = { x: (x1 + x2) / 2, y: baseY + h + roofH, z: z1 + ins }, R2 = { x: (x1 + x2) / 2, y: baseY + h + roofH, z: z2 - ins };
        roofTri(A, D, R2); roofTri(A, R2, R1);
        roofTri(B, C, R1); roofTri(B, R1, R2);
        roofTri(A, B, R1, 0.85); roofTri(D, C, R2, 0.85);
      }
    } else {
      const faces = THREE.ShapeUtils.triangulateShape(pts2d, []);
      for (const face of faces) {
        const [a, b, c] = face.map((i) => pts2d[i]);
        roofTri({ x: a.x, y: baseY + h + 0.06, z: a.y }, { x: b.x, y: baseY + h + 0.06, z: b.y }, { x: c.x, y: baseY + h + 0.06, z: c.y }, 0.8);
      }
    }
    if ((idx & 31) === 31) bt = await budgetYield(bt, 'prédios');
  }

  const meshes = [];
  facadeGroups.forEach((G, i) => {
    if (!G.pos.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: facadeTexes[i], roughness: 0.92, side: THREE.DoubleSide }));
    m.castShadow = true; m.receiveShadow = true;
    meshes.push(m);
  });
  {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(roof.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(roof.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(roof.col, 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: roofTex, vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
    m.castShadow = true; m.receiveShadow = true;
    meshes.push(m);
  }
  return meshes;
}

// Carros estacionados / vegetação / postes ----------------------------------
function pickSegmentWeighted() {
  const total = drivableSegments.reduce((s, seg) => s + seg.len, 0);
  let r = Math.random() * total;
  for (const seg of drivableSegments) { r -= seg.len; if (r <= 0) return seg; }
  return drivableSegments[drivableSegments.length - 1];
}
function segPoint(seg, t, sideOffset) {
  const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
  const len = Math.max(0.001, seg.len);
  const px = (-dz / len) * sideOffset, pz = (dx / len) * sideOffset;
  return {
    x: seg.ax + dx * t + px,
    z: seg.az + dz * t + pz,
    dirX: dx / len, dirZ: dz / len,
    perpX: -dz / len, perpZ: dx / len,
  };
}
const yawOf = (dirX, dirZ) => Math.atan2(-dirX, -dirZ); // -z local -> direção {dirX,dirZ}

function buildParkedCars() {
  const mats = [];
  const colors = [0x8a8d90, 0x3d4c63, 0x6e1f1a, 0xd8d8d2, 0x22242a, 0x51624e, 0x7a5c2e, 0x36455a, 0xb8b4ac, 0x53191f];
  for (let i = 0; i < 170; i++) {
    const seg = pickSegmentWeighted();
    if (!seg || seg.len < 18) continue;
    const side = Math.random() > 0.5 ? 1 : -1;
    const p = segPoint(seg, rand(0.08, 0.92), side * (seg.width / 2 - 1.05));
    const flip = Math.random() > 0.5 ? 1 : -1;
    const yaw = yawOf(p.dirX * flip, p.dirZ * flip);
    mats.push({ m: new THREE.Matrix4().compose(
      new THREE.Vector3(p.x, roadHeightAt(p.x, p.z) + 0.02, p.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)),
      new THREE.Vector3(1, 1, 1)), color: pick(colors) });
  }
  if (!mats.length) return;
  const bodyGeo = new THREE.BoxGeometry(1.78, 0.58, 4.3); bodyGeo.translate(0, 0.58, 0);
  const cabinGeo = new THREE.BoxGeometry(1.6, 0.52, 2.1); cabinGeo.translate(0, 1.08, 0.18);
  const wheelGeos = [];
  for (const [x, z] of [[-0.85, -1.45], [0.85, -1.45], [-0.85, 1.45], [0.85, 1.45]]) {
    const wg = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 12);
    wg.rotateZ(Math.PI / 2); wg.translate(x, 0.33, z);
    wheelGeos.push(wg);
  }
  const body = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.5, roughness: 0.4 }), mats.length);
  const cabin = new THREE.InstancedMesh(cabinGeo, new THREE.MeshStandardMaterial({ color: 0x18222c, metalness: 0.3, roughness: 0.2 }), mats.length);
  const wheels = new THREE.InstancedMesh(mergeGeometries(wheelGeos), new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.95 }), mats.length);
  mats.forEach((it, i) => {
    body.setMatrixAt(i, it.m); cabin.setMatrixAt(i, it.m); wheels.setMatrixAt(i, it.m);
    body.setColorAt(i, new THREE.Color(it.color));
  });
  body.castShadow = cabin.castShadow = true;
  scene.add(body, cabin, wheels);
}

function buildVegetation() {
  const mats = [];
  // árvores de rua ao longo das vias
  for (let i = 0; i < 520; i++) {
    const seg = pickSegmentWeighted();
    if (!seg) continue;
    const side = Math.random() > 0.5 ? 1 : -1;
    const p = segPoint(seg, rand(0.02, 0.98), side * (seg.width / 2 + rand(3, 10)));
    mats.push({ x: p.x, z: p.z, s: rand(0.75, 1.5), yaw: rand(0, 6.28), forest: false });
  }
  // mata nos vazios longe das ruas
  const farApart = (x, z) => {
    for (let i = 0; i < roadPoints.length; i += 2) {
      const dx = roadPoints[i].x - x, dz = roadPoints[i].z - z;
      if (dx * dx + dz * dz < 30 * 30) return false;
    }
    return true;
  };
  for (let i = 0; i < 620; i++) {
    const x = rand(-3300, 3300), z = rand(-3300, 3300);
    if (!farApart(x, z)) continue;
    mats.push({ x, z, s: rand(1.4, 2.8), yaw: rand(0, 6.28), forest: true });
  }
  if (!mats.length) return;
  const trunkGeo = new THREE.CylinderGeometry(0.13, 0.22, 2.2, 5); trunkGeo.translate(0, 1.1, 0);
  const canopyGeo = new THREE.IcosahedronGeometry(1.7, 1); canopyGeo.scale(1, 1.3, 1); canopyGeo.translate(0, 3.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1 }), mats.length);
  const canopies = new THREE.InstancedMesh(canopyGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }), mats.length);
  const greens = [0x4a6b3c, 0x55794a, 0x3f6134, 0x63824c, 0x4d7042];
  mats.forEach((it, i) => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(it.x, terrainHeight(it.x, it.z) - 0.05, it.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, it.yaw, 0)),
      new THREE.Vector3(it.s * 1.6, it.s * 0.62, it.s * 1.6));
    trunks.setMatrixAt(i, m); canopies.setMatrixAt(i, m);
    canopies.setColorAt(i, new THREE.Color(it.forest ? pick(greens) : 0x5d7d45));
  });
  trunks.castShadow = canopies.castShadow = true;
  scene.add(trunks, canopies);
}

function buildLamps() {
  const spots = [];
  const majors = roadFeatures.filter((f) => MAJOR.includes(f.properties.highway));
  for (const f of majors) {
    const pts = f.geometry.coordinates.map(([lon, lat]) => toWorld(lon, lat));
    let acc = 0; let next = rand(5, 25);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      while (acc + len >= next && len > 0.01) {
        const t = (next - acc) / len;
        const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
        const px = -dz, pz = dx;
        const off = (ROAD_WIDTH[f.properties.highway] || 6) / 2 + 1.1;
        spots.push({ x: a.x + (b.x - a.x) * t + px * off, z: a.z + (b.z - a.z) * t + pz * off, px, pz });
        next += rand(34, 44);
      }
      acc += len;
    }
  }
  if (!spots.length) return;
  const poleGeo = new THREE.CylinderGeometry(0.07, 0.1, 5.6, 6); poleGeo.translate(0, 2.8, 0);
  const armGeo = new THREE.BoxGeometry(2.2, 0.09, 0.09); armGeo.translate(1.05, 5.5, 0);
  const headGeo = new THREE.BoxGeometry(0.6, 0.13, 0.26); headGeo.translate(2.05, 5.42, 0);
  const n = Math.min(spots.length, 1400);
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x6d7276, metalness: 0.6, roughness: 0.5 }), n);
  const arms = new THREE.InstancedMesh(armGeo, poles.material, n);
  const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ color: 0x8a8f8a, emissive: 0xffedb5, emissiveIntensity: 0.35 }), n);
  for (let i = 0; i < n; i++) {
    const s = spots[i];
    const yaw = Math.atan2(-s.pz, s.px); // +x local -> perpendicular da rua
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(s.x, terrainHeight(s.x, s.z), s.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)),
      new THREE.Vector3(1, 1, 1));
    poles.setMatrixAt(i, m); arms.setMatrixAt(i, m); heads.setMatrixAt(i, m);
  }
  poles.castShadow = true;
  scene.add(poles, arms, heads);
}

// Prédios distantes: caixas instanciadas (parede + telhado) — o município inteiro tem ~79 mil
async function buildSimpleBuildings(features, parent = scene) {
  if (!features.length) return;
  const wallGeo = new THREE.BoxGeometry(1, 1, 1); wallGeo.translate(0, 0.5, 0);
  const roofGeo = new THREE.BoxGeometry(1, 1, 1); roofGeo.translate(0, 0.5, 0);
  const walls = new THREE.InstancedMesh(wallGeo, new THREE.MeshStandardMaterial({ roughness: 0.95 }), features.length);
  const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ roughness: 0.95 }), features.length);
  const WALL_COLORS = [0xd8cfc0, 0xcbb59d, 0xb5c0c8, 0xe2d7c3, 0xc4b098, 0xd0d8ce];
  const ROOF_COLORS = [0x9a4a38, 0x6e6259, 0x7d7468, 0x8a5a44];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
  let bt = performance.now();
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    const ring = f.geometry.coordinates[0];
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const [lon, lat] of ring) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    const c = toWorld((minLon + maxLon) / 2, (minLat + maxLat) / 2);
    const bw = Math.max(2, (maxLon - minLon) * METERS_PER_DEG_LON);
    const bd = Math.max(2, (maxLat - minLat) * METERS_PER_DEG_LAT);
    const h = Math.max(2.6, f.properties.height_m || 4);
    const y = terrainHeight(c.x, c.z);
    pos.set(c.x, y, c.z); scl.set(bw, h * 0.92, bd);
    walls.setMatrixAt(i, m4.compose(pos, q, scl));
    walls.setColorAt(i, new THREE.Color(WALL_COLORS[i % WALL_COLORS.length]));
    pos.set(c.x, y + h * 0.92, c.z); scl.set(bw * 1.06, Math.max(0.6, h * 0.16), bd * 1.06);
    roofs.setMatrixAt(i, m4.compose(pos, q, scl));
    roofs.setColorAt(i, new THREE.Color(ROOF_COLORS[i % ROOF_COLORS.length]));
    if ((i & 63) === 63) bt = await budgetYield(bt, 'prédios simples');
  }
  walls.instanceMatrix.needsUpdate = true;
  roofs.instanceMatrix.needsUpdate = true;
  if (walls.instanceColor) walls.instanceColor.needsUpdate = true;
  if (roofs.instanceColor) roofs.instanceColor.needsUpdate = true;
  walls.receiveShadow = roofs.receiveShadow = true;
  parent.add(walls, roofs);
}

// Etiquetas dos bairros (GeoNames, só os da lista oficial)
function buildLocalityLabels(features) {
  for (const f of features) {
    if (!f.properties.on_list) continue;
    const [lon, lat] = f.geometry.coordinates;
    const w = toWorld(lon, lat);
    const c = document.createElement('canvas');
    c.width = 512; c.height = 112;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(8,12,16,0.78)';
    ctx.beginPath(); ctx.roundRect(6, 14, 500, 84, 22); ctx.fill();
    ctx.strokeStyle = 'rgba(255,210,63,0.9)'; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 44px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(f.properties.list_name || f.properties.name, 256, 58, 480);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    // placa baixa e com profundidade real: a +22 m, sem depthTest e por cima de
    // tudo, a etiqueta virava painel translúcido flutuando no céu
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true, opacity: 0.92 }));
    sp.scale.set(22, 4.8, 1);
    sp.position.set(w.x, terrainHeight(w.x, w.z) + 6, w.z);
    sp.renderOrder = 5;
    scene.add(sp);
  }
}

// Estabelecimentos (OSM + Overture fundidos): pontos coloridos por categoria, clicáveis
const PLACE_COLORS = {
  'Padaria': 0xf4a261, 'Farmácia': 0x2ec4b6, 'Banco': 0x4cc9f0, 'Mercado': 0xffd23f,
  'Restaurante': 0xff6b6b, 'Saúde': 0xef476f, 'Educação': 0x9b8cf2, 'Igreja': 0xc9a45c,
  'Hotel': 0x06d6a0, 'Posto': 0x118ab2, 'Loja': 0xff8fab, 'Turismo': 0xffd166,
  'Lazer': 0x70d68f, 'Oficina': 0xadb5bd, 'Escritório': 0xa2d2ff, 'Serviço': 0xe0e0e0,
};
function buildPlacesMarkers(features) {
  // Sem sprites no mundo (eram os círculos coloridos flutuando sem explicação):
  // os dados ficam pro clique via prédio, E por proximidade e o farejar do Caramelo.
  if (!features.length) return null;
  return { userData: { features } };
}

function buildCar() {
  const car = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0xb81f14, metalness: 0.6, roughness: 0.32 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x14202c, metalness: 0.4, roughness: 0.12, transparent: true, opacity: 0.38, depthWrite: false }); // vidro de verdade: o Caramelo sentado aparece dentro
  const dark = new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.9 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xc9ced2, metalness: 0.85, roughness: 0.3 });

  const add = (geo, mat, x, y, z, parent = car) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.castShadow = true;
    parent.add(m); return m;
  };
  add(new THREE.BoxGeometry(1.8, 0.34, 4.35), dark, 0, 0.42, 0);              // saia/preto baixo
  add(new THREE.BoxGeometry(1.8, 0.42, 4.3), paint, 0, 0.72, 0);               // carroceria
  const hood = add(new THREE.BoxGeometry(1.68, 0.1, 1.15), paint, 0, 0.94, -1.55);
  hood.rotation.x = 0.07;                                                       // capô levemente inclinado
  add(new THREE.BoxGeometry(1.62, 0.5, 2.05), glass, 0, 1.14, 0.28);            // vidros
  add(new THREE.BoxGeometry(1.66, 0.09, 1.75), paint, 0, 1.43, 0.3);            // teto
  for (const sx of [-0.76, 0.76]) for (const sz of [-0.68, 1.24]) {
    add(new THREE.BoxGeometry(0.15, 0.52, 0.15), paint, sx, 1.14, sz);          // colunas da cabine
  }
  add(new THREE.BoxGeometry(1.62, 0.14, 0.5), paint, 0, 0.96, 1.5);             // tampa do porta-malas
  add(new THREE.BoxGeometry(1.5, 0.22, 0.1), dark, 0, 0.68, -2.16);             // grade
  add(new THREE.BoxGeometry(1.84, 0.2, 0.18), dark, 0, 0.48, -2.18);            // para-choque D
  add(new THREE.BoxGeometry(1.84, 0.2, 0.18), dark, 0, 0.48, 2.18);             // para-choque T
  add(new THREE.BoxGeometry(0.42, 0.13, 0.05), new THREE.MeshStandardMaterial({ color: 0xf5f5f0, roughness: 0.4 }), 0, 0.62, 2.2); // placa
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff6c9, emissive: 0xffedb0, emissiveIntensity: 1.8 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x7a0f0f, emissive: 0xb01010, emissiveIntensity: 0.9 });
  for (const sx of [-0.62, 0.62]) {
    add(new THREE.BoxGeometry(0.36, 0.15, 0.06), headMat, sx, 0.78, -2.16);
    add(new THREE.BoxGeometry(0.38, 0.13, 0.06), tailMat, sx, 0.78, 2.16);
    add(new THREE.BoxGeometry(0.07, 0.13, 0.24), paint, sx * 1.48, 1.18, -0.62); // retrovisores
  }

  const tireGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 18); tireGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.26, 12); hubGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  for (const [x, z] of [[-0.85, -1.45], [0.85, -1.45], [-0.85, 1.45], [0.85, 1.45]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.34, z);
    const spinner = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, dark); tire.castShadow = true;
    const hub = new THREE.Mesh(hubGeo, chrome);
    spinner.add(tire, hub);
    pivot.add(spinner);
    car.add(pivot);
    wheels.push({ pivot, spinner, front: z < 0 });
  }
  car.rotation.order = 'YXZ';
  return { group: car, wheels };
}

// --- Mirante do Soberbo: terreno, floresta, estruturas e Dedo de Deus -----
function buildFarTerrain() {
  if (!DEMFAR) return;
  const center = toWorld(-43.0, -22.60);
  const W = 84000, H = 69000, SX = 200, SZ = 165; // ~66k tris no anel distante
  const geo = new THREE.PlaneGeometry(W, H, SX, SZ);
  geo.rotateX(-Math.PI / 2);
  const pa = geo.attributes.position;
  const colors = new Float32Array(pa.count * 3);
  const cBay = new THREE.Color(0x1a6a8a), cPlain = new THREE.Color(0x6d7f52);
  const cForest = new THREE.Color(0x3d5c33), cRock = new THREE.Color(0x8a7a68);
  const col = new THREE.Color();
  for (let i = 0; i < pa.count; i++) {
    const wx = pa.getX(i) + center.x, wz = pa.getZ(i) + center.z;
    const h = demFarHeightAt(wx, wz);
    let y = (h === null ? -900 : h) - 0.3;
    if (DEM) {
      // o anel distante não pode existir onde o DEM fino já cobre: afunda 200 m
      // dentro da área fina (transição sstep de 400 m a partir da borda)
      const dx = Math.min(wx - DEM.minX, DEM.minX + (DEM.nx - 1) * DEM.cell - wx);
      const dz = Math.min(wz - DEM.minZ, DEM.minZ + (DEM.nz - 1) * DEM.cell - wz);
      const inside = Math.min(dx, dz);
      y -= 200 * sstep(0, 1200, inside);
    }
    pa.setY(i, y);
    const abs = h === null ? 0 : h + DEMFAR.datumElev;
    if (abs < 5) col.copy(cBay);
    else if (abs < 150) col.copy(cPlain);
    else if (abs < 1300) col.copy(cForest);
    else col.copy(cRock);
    colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const ft = grassTex.clone();
  ft.repeat.set(300, 250);
  ft.needsUpdate = true;
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: ft, vertexColors: true, roughness: 1 }));
  mesh.position.set(center.x, 0, center.z);
  scene.add(mesh);
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H),
    new THREE.MeshStandardMaterial({ color: 0x146b8a, roughness: 0.18, metalness: 0.05 })
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(center.x, -DEMFAR.datumElev + 2, center.z);
  scene.add(sea);
}

function buildMiranteApron() {
  // faixa de asfalto do estacionamento/terraço encostada na BR-116 (onde o carro nasce)
  const NA = 12, NC = 7;
  const positions = [], uvs = [], indices = [];
  for (let ia = 0; ia <= NA; ia++) {
    for (let ic = 0; ic <= NC; ic++) {
      const along = lerp(-62, 58, ia / NA);
      const across = lerp(4, 56, ic / NC);
      const p = mirantePt(along, across);
      positions.push(p.x, terrainHeight(p.x, p.z) + 0.14, p.z);
      uvs.push(along / 6, across / 6);
    }
  }
  for (let ia = 0; ia < NA; ia++) {
    for (let ic = 0; ic < NC; ic++) {
      const a = ia * (NC + 1) + ic, b = a + NC + 1, c = a + 1, d = b + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    ...pbrParams(PBR?.concrete, concreteTex),
    roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide,
  }));
  mesh.receiveShadow = true;
  scene.add(mesh);
}

// --- Streaming por blocos de 500 m (tools/build_chunks500.py; CHUNK_CELL na seção DEM)
let FULL_RADIUS = 2, LOAD_RADIUS = 4, UNLOAD_RADIUS = 4; // detalhe ~1 km; presets ajustam em runtime
let chunkManifest = null;
const chunkIndex = new Map();
const loadedChunks = new Map();
const pendingChunks = new Set();
let chunkTimer = 0;

function chunkKey(cx, cz) { return `${cx},${cz}`; }
function playerChunk() {
  if (carState) return { cx: Math.floor(carState.x / CHUNK_CELL), cz: Math.floor(carState.z / CHUNK_CELL) };
  const w = toWorld(SPAWN.lon, SPAWN.lat);
  return { cx: Math.floor(w.x / CHUNK_CELL), cz: Math.floor(w.z / CHUNK_CELL) };
}
function segGridKeys(seg) {
  const keys = new Set();
  const steps = Math.max(1, Math.ceil(seg.len / 25));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    keys.add(`${Math.floor(lerp(seg.ax, seg.bx, t) / 60)},${Math.floor(lerp(seg.az, seg.bz, t) / 60)}`);
  }
  return keys;
}
function addSegsToGrid(segs) {
  for (const seg of segs) {
    for (const key of segGridKeys(seg)) {
      if (!roadGrid.has(key)) roadGrid.set(key, []);
      roadGrid.get(key).push(seg);
    }
  }
}
function removeSegsFromGrid(segs) {
  for (const seg of segs) {
    for (const key of segGridKeys(seg)) {
      const arr = roadGrid.get(key);
      if (!arr) continue;
      const i = arr.indexOf(seg);
      if (i >= 0) arr.splice(i, 1);
    }
  }
}
function redisplaceCoreRect(cx, cz) {
  if (!coreGroundMesh) return;
  const x0 = cx * CHUNK_CELL - 20, x1 = x0 + CHUNK_CELL + 40;
  const z0 = cz * CHUNK_CELL - 20, z1 = z0 + CHUNK_CELL + 40;
  const geo = coreGroundMesh.geometry;
  const pa = geo.attributes.position;
  const changed = new Set();
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i), z = pa.getZ(i);
    if (x < x0 || x > x1 || z < z0 || z > z1) continue;
    const { along, across } = miranteLocal(x, z);
    const R = MIRANTE_RECT;
    const inside = Math.min(along - R.a0, R.a1 - along, across - R.c0, R.c1 - across);
    const ny = terrainHeight(x, z) - 3 * sstep(0, 300, inside);
    if (Math.abs(ny - pa.getY(i)) > 0.001) { pa.setY(i, ny); changed.add(i); }
  }
  if (!changed.size) return;
  pa.needsUpdate = true;
  // normais só das faces tocadas: computeVertexNormals() na malha inteira
  // (224×224) a cada bloco era um spike de dezenas de ms dirigindo
  const na = geo.attributes.normal;
  const idx = geo.index.array;
  const touchedFaces = [];
  for (let f = 0; f < idx.length; f += 3) {
    if (changed.has(idx[f]) || changed.has(idx[f + 1]) || changed.has(idx[f + 2])) touchedFaces.push(f);
  }
  const zeroed = new Set();
  for (const f of touchedFaces) {
    for (let k = 0; k < 3; k++) {
      const v = idx[f + k];
      if (!zeroed.has(v)) { zeroed.add(v); na.setXYZ(v, 0, 0, 0); }
    }
  }
  const ax = new THREE.Vector3(), bx = new THREE.Vector3(), cxv = new THREE.Vector3();
  const cb = new THREE.Vector3(), ab = new THREE.Vector3(), n = new THREE.Vector3();
  const acc = (vi, nx, ny2, nz) => na.setXYZ(vi, na.getX(vi) + nx, na.getY(vi) + ny2, na.getZ(vi) + nz);
  for (const f of touchedFaces) {
    const [ia, ib, ic] = [idx[f], idx[f + 1], idx[f + 2]];
    ax.fromBufferAttribute(pa, ia); bx.fromBufferAttribute(pa, ib); cxv.fromBufferAttribute(pa, ic);
    cb.subVectors(cxv, bx); ab.subVectors(ax, bx); n.crossVectors(cb, ab);
    acc(ia, n.x, n.y, n.z); acc(ib, n.x, n.y, n.z); acc(ic, n.x, n.y, n.z);
  }
  for (const v of zeroed) {
    n.set(na.getX(v), na.getY(v), na.getZ(v));
    if (n.lengthSq() > 0) { n.normalize(); na.setXYZ(v, n.x, n.y, n.z); } else na.setXYZ(v, 0, 1, 0);
  }
  na.needsUpdate = true;
}
let namedRebuildTimer = null;
function rebuildNamedAndMinimap() {
  // Debounce: rebuild varre todos os blocos + redesenha o minimapa; chamado a
  // cada load/unload, virava spike constante dirigindo. 1,2 s de atraso é invisível.
  if (namedRebuildTimer) return;
  namedRebuildTimer = setTimeout(() => {
    namedRebuildTimer = null;
    namedSegments.length = 0;
    minimap.segments.length = 0;
    for (const ch of loadedChunks.values()) {
      for (const s of ch.segs) minimap.segments.push([s.ax, s.az, s.bx, s.bz]);
      for (const ns of ch.named) namedSegments.push(ns);
    }
    minimap.renderBase();
  }, 1200);
}
function rngFor(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
// Registro de copas pra colisão de câmera (grade espacial 12 m)
const treeGrid = new Map();
let treeImeshes = null; // InstancedMesh2 das árvores BK (LOD 0/1/impostor)
const bkTreeSpotsByChunk = new Map();
let treeRebuildTimer = null;
const chunkTreeSpots = new Map();
const TREE_CELL = 12;
function registerTreeSpots(key, spots) {
  chunkTreeSpots.set(key, spots);
  for (const s of spots) {
    const ck = `${Math.floor(s.x / TREE_CELL)},${Math.floor(s.z / TREE_CELL)}`;
    if (!treeGrid.has(ck)) treeGrid.set(ck, []);
    treeGrid.get(ck).push(s);
  }
}
function unregisterTreeSpots(key) {
  const spots = chunkTreeSpots.get(key);
  if (!spots) return;
  chunkTreeSpots.delete(key);
  const drop = new Set(spots);
  for (const s of spots) {
    const ck = `${Math.floor(s.x / TREE_CELL)},${Math.floor(s.z / TREE_CELL)}`;
    const arr = treeGrid.get(ck);
    if (arr) treeGrid.set(ck, arr.filter((o) => !drop.has(o)));
  }
}
// Encurta o segmento olho->câmera quando ele cruza uma copa (0,12 = colado no jogador)
function cameraTreeFraction(fx, fy, fz, tx, ty, tz) {
  const dx = tx - fx, dy = ty - fy, dz = tz - fz;
  const len = Math.hypot(dx, dy, dz);
  const steps = Math.max(1, Math.ceil(len / 1.5));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = fx + dx * t, y = fy + dy * t, z = fz + dz * t;
    const arr = treeGrid.get(`${Math.floor(x / TREE_CELL)},${Math.floor(z / TREE_CELL)}`);
    if (!arr) continue;
    for (const s of arr) {
      if (y < s.y0 || y > s.y1) continue;
      // personagem já está sob esta copa: ignorar (senão a câmera cola nele pra sempre)
      const hdx = fx - s.x, hdz = fz - s.z;
      if (hdx * hdx + hdz * hdz < (s.r * 0.8) ** 2) continue;
      const ddx = x - s.x, ddz = z - s.z;
      const rr = s.r * 0.55;
      if (ddx * ddx + ddz * ddz < rr * rr) return Math.max(0.35, t - 0.15);
    }
  }
  return 1;
}

// Árvores BK globais via InstancedMesh2: LOD por distância (35 m / 130 m) e
// culling por instância. Reconstruído com debounce a cada load/unload de bloco.
function createTreeImeshes() {
  if (treeImeshes) return;
  const lod = getTreeLODParts();
  if (!lod) return;
  const impostor = makeTreeImpostor();
  treeImeshes = lod.lod0.map((part, i) => {
    const im = new InstancedMesh2(part.geometry, part.material, { capacity: 2048, createEntities: true, allowsEuler: true, renderer });
    im.castShadow = false;
    im.frustumCulled = false; // o culling é por instância, interno da lib
    if (lod.lod1[i]) im.addLOD(lod.lod1[i].geometry, lod.lod1[i].material, 35);
    if (i === 0) im.addLOD(impostor.geometry, impostor.material, 130);
    else im.addLOD(impostor.geometry, impostor.hiddenMat, 130);
    scene.add(im);
    return im;
  });
}
let treeRefreshing = false, treeRefreshAgain = false;
async function refreshTreeInstances() {
  if (!treeImeshes) return;
  if (treeRefreshing) { treeRefreshAgain = true; return; }
  treeRefreshing = true;
  try {
    do {
      treeRefreshAgain = false;
      const all = [];
      for (const spots of bkTreeSpotsByChunk.values()) all.push(...spots);
      let bt = performance.now();
      for (const im of treeImeshes) {
        im.clearInstances();
        const BATCH = 128;
        for (let base = 0; base < all.length; base += BATCH) {
          const n = Math.min(BATCH, all.length - base);
          im.addInstances(n, (obj, gi) => { // gi: índice global da instância (lib reutiliza ids livres)
            const s = all[gi];
            if (!s) return;
            obj.position.set(s.x, s.y, s.z);
            obj.rotation.y = s.yaw;
            obj.scale.setScalar(s.s);
          });
          bt = await budgetYield(bt, 'árvores');
        }
      }
    } while (treeRefreshAgain);
  } finally {
    treeRefreshing = false;
  }
}
function scheduleTreeRebuild() {
  if (treeRebuildTimer) return;
  treeRebuildTimer = setTimeout(() => { treeRebuildTimer = null; refreshTreeInstances(); }, 800);
}

async function buildChunkProps(segs, group, cx, cz) {
  let bt = performance.now();
  const drivable = segs.filter((s) => s.len > 3);
  if (!drivable.length) return;
  const rnd = rngFor((cx * 73856093) ^ (cz * 19349663));
  let totalLen = 0;
  for (const s of drivable) totalLen += s.len;
  const pickSeg = () => {
    let r = rnd() * totalLen;
    for (const s of drivable) { r -= s.len; if (r <= 0) return s; }
    return drivable[drivable.length - 1];
  };
  const ptOn = (seg, t, off) => {
    const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
    const L = Math.max(0.001, seg.len);
    return { x: seg.ax + dx * t + (-dz / L) * off, z: seg.az + dz * t + (dx / L) * off, dirX: dx / L, dirZ: dz / L };
  };
  // árvores de rua do bloco
  const treeMats = [];
  for (let i = 0; i < treeAttempts; i++) {
    const seg = pickSeg();
    const side = rnd() > 0.5 ? 1 : -1;
    const p = ptOn(seg, rnd(), side * (seg.width / 2 + 3 + rnd() * 7));
    const y = terrainHeight(p.x, p.z);
    if (Math.abs(terrainHeight(p.x + 3, p.z) - y) > 2.5) continue;
    treeMats.push({ x: p.x, y, z: p.z, s: 0.8 + rnd() * 0.9, yaw: rnd() * 6.28 });
    if ((i & 15) === 15) bt = await budgetYield(bt, 'props');
  }
  const kit = getCityKit();
  if (kit?.tree?.parts?.length && treeImeshes && treeMats.length) {
    // Árvores BK via InstancedMesh2 global (LOD 35/130 m + impostor, culling por instância)
    const bkTrees = treeMats.slice(0, bkTreeCap);
    const spots = bkTrees.map((it) => ({ x: it.x, z: it.z, y: it.y, yaw: it.yaw, s: it.s * 0.95, y0: it.y + 0.8 * it.s, y1: it.y + 5.2 * it.s, r: 2.0 * it.s }));
    bkTreeSpotsByChunk.set(chunkKey(cx, cz), spots);
    registerTreeSpots(chunkKey(cx, cz), spots);
    scheduleTreeRebuild();
  } else if (treeMats.length) {
    registerTreeSpots(chunkKey(cx, cz), treeMats.map((it) => ({ x: it.x, z: it.z, y0: it.y + 1.2 * it.s, y1: it.y + 3.6 * it.s, r: 2.2 * it.s })));
    const trunkGeo = new THREE.CylinderGeometry(0.13, 0.22, 2.2, 5); trunkGeo.translate(0, 1.1, 0);
    const canopyGeo = new THREE.IcosahedronGeometry(1.7, 0); canopyGeo.scale(1, 1.25, 1); canopyGeo.translate(0, 3.5, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1 }), treeMats.length);
    const canopies = new THREE.InstancedMesh(canopyGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }), treeMats.length);
    const greens = [0x4a6b3c, 0x55794a, 0x3f6134, 0x63824c, 0x4d7042];
    treeMats.forEach((it, i) => {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(it.x, it.y - 0.05, it.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, it.yaw, 0)),
        new THREE.Vector3(it.s * 1.6, it.s * 0.62, it.s * 1.6));
      trunks.setMatrixAt(i, m); canopies.setMatrixAt(i, m);
      canopies.setColorAt(i, new THREE.Color(greens[Math.floor(rnd() * greens.length)]));
    });
    trunks.castShadow = canopies.castShadow = false; // idem BK: sombra de árvore de rua não paga o custo no mapa
    group.add(trunks, canopies);
  }
  // postes nas vias principais do bloco
  const lampSpots = [];
  for (let si2 = 0; si2 < drivable.length; si2++) {
    const seg = drivable[si2];
    if ((si2 & 15) === 15) bt = await budgetYield(bt, 'props');
    if (!MAJOR.includes(seg.highway)) continue;
    const dx = (seg.bx - seg.ax) / seg.len, dz = (seg.bz - seg.az) / seg.len;
    const px = -dz, pz = dx;
    for (let d = 12; d < seg.len; d += 38) {
      const t = d / seg.len;
      const off = seg.width / 2 + 1.1;
      lampSpots.push({ x: seg.ax + (seg.bx - seg.ax) * t + px * off, z: seg.az + (seg.bz - seg.az) * t + pz * off, px, pz });
    }
  }
  // eslint-disable-next-line no-constant-binary-expression, no-constant-condition -- BK desligado de propósito (toggle manual)
  if (false && kit?.lamp?.parts?.length && lampSpots.length) { // idem: BK só nos heróis
    for (const part of kit.lamp.parts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, lampSpots.length);
      inst.userData.kitShared = true;
      lampSpots.forEach((s, i) => {
        const yaw = Math.atan2(-s.pz, s.px);
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(s.x, terrainHeight(s.x, s.z), s.z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)),
          new THREE.Vector3(1, 1, 1));
        inst.setMatrixAt(i, m);
      });
      inst.castShadow = true;
      group.add(inst);
    }
  } else if (lampSpots.length) {
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.1, 5.6, 6); poleGeo.translate(0, 2.8, 0);
    const armGeo = new THREE.BoxGeometry(2.2, 0.09, 0.09); armGeo.translate(1.05, 5.5, 0);
    const headGeo = new THREE.BoxGeometry(0.6, 0.13, 0.26); headGeo.translate(2.05, 5.42, 0);
    const steel = new THREE.MeshStandardMaterial({ color: 0x6d7276, metalness: 0.6, roughness: 0.5 });
    const poles = new THREE.InstancedMesh(mergeGeometries([poleGeo, armGeo]), steel, lampSpots.length);
    const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ color: 0x8a8f8a, emissive: 0xffedb5, emissiveIntensity: 0.35 }), lampSpots.length);
    lampSpots.forEach((s, i) => {
      const yaw = Math.atan2(-s.pz, s.px);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(s.x, terrainHeight(s.x, s.z), s.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)),
        new THREE.Vector3(1, 1, 1));
      poles.setMatrixAt(i, m); heads.setMatrixAt(i, m);
    });
    poles.castShadow = true;
    group.add(poles, heads);
  }
  // carros estacionados do bloco
  const parked = [];
  const PARK_COLORS = [0x8a8d90, 0x3d4c63, 0x6e1f1a, 0xd8d8d2, 0x22242a, 0x51624e, 0x7a5c2e, 0x36455a];
  for (let i = 0; i < 10; i++) {
    const seg = pickSeg();
    if (!seg || seg.len < 18 || PATHS.includes(seg.highway) || (seg.width || 0) < 4.6) continue; // estacionado só em via veicular, na faixa
    const side = rnd() > 0.5 ? 1 : -1;
    const p = ptOn(seg, 0.08 + rnd() * 0.84, side * (seg.width / 2 - 1.05));
    const flip = rnd() > 0.5 ? 1 : -1;
    parked.push({ x: p.x, z: p.z, yaw: yawOf(p.dirX * flip, p.dirZ * flip), color: PARK_COLORS[Math.floor(rnd() * PARK_COLORS.length)] });
  }
  // eslint-disable-next-line no-constant-binary-expression, no-constant-condition -- BK desligado de propósito (toggle manual)
  if (false && kit?.car?.parts?.length && parked.length) { // idem: carro BK (200k tris) só no tráfego, decimado
    // estacionados do BlenderKit (instanced por parte da malha, tom variado por instância)
    const tints = parked.map(() => 0.78 + rnd() * 0.34);
    for (const part of kit.car.parts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, parked.length);
      inst.userData.kitShared = true;
      parked.forEach((it, i) => {
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(it.x, roadHeightAt(it.x, it.z) + 0.02, it.z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, it.yaw, 0)),
          new THREE.Vector3(1, 1, 1));
        inst.setMatrixAt(i, m);
        inst.setColorAt(i, new THREE.Color().setScalar(tints[i]));
      });
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.castShadow = true;
      group.add(inst);
    }
  } else if (parked.length) {
    const bodyGeo = new THREE.BoxGeometry(1.78, 0.58, 4.3); bodyGeo.translate(0, 0.58, 0);
    const cabinGeo = new THREE.BoxGeometry(1.6, 0.52, 2.1); cabinGeo.translate(0, 1.08, 0.18);
    const wheelGeos = [];
    for (const [x, z] of [[-0.85, -1.45], [0.85, -1.45], [-0.85, 1.45], [0.85, 1.45]]) {
      const wg = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 12);
      wg.rotateZ(Math.PI / 2); wg.translate(x, 0.33, z);
      wheelGeos.push(wg);
    }
    // 1 draw por bloco: carroceria+cabine+rodas fundidos com cor por vértice
    const paintPart = (geo, hex) => {
      const g = geo.index ? geo.toNonIndexed() : geo;
      const c = new THREE.Color(hex);
      const carr = new Float32Array(g.attributes.position.count * 3);
      for (let vi = 0; vi < g.attributes.position.count; vi++) { carr[vi * 3] = c.r; carr[vi * 3 + 1] = c.g; carr[vi * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(carr, 3));
      return g;
    };
    const carGeo = mergeGeometries([
      paintPart(bodyGeo, 0xffffff),
      paintPart(cabinGeo, 0x18222c),
      paintPart(mergeGeometries(wheelGeos), 0x141416),
    ]);
    const carMesh = new THREE.InstancedMesh(carGeo, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.4 }), parked.length);
    parked.forEach((it, i) => {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(it.x, roadHeightAt(it.x, it.z) + 0.02, it.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, it.yaw, 0)),
        new THREE.Vector3(1, 1, 1));
      carMesh.setMatrixAt(i, m);
      carMesh.setColorAt(i, new THREE.Color(it.color));
    });
    if (carMesh.instanceColor) carMesh.instanceColor.needsUpdate = true;
    carMesh.castShadow = true;
    group.add(carMesh);
  }
}

const chunkWorker = (() => {
  try {
    return new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  } catch (e) {
    console.warn('[chunk] worker indisponivel, fallback na thread principal', e);
    return null;
  }
})();
const workerPending = new Map();
if (chunkWorker) {
  chunkWorker.onmessage = (e) => {
    const { cx, cz, data, error } = e.data;
    const key = chunkKey(cx, cz);
    const p = workerPending.get(key);
    if (!p) return;
    workerPending.delete(key);
    if (error) p.reject(new Error(error));
    else p.resolve(data);
  };
  chunkWorker.onerror = (e) => console.warn('[chunk] erro no worker', e.message || e);
}
function decodeBlockBytes(buf) {
  const bytes = new Uint8Array(buf);
  const headerLen = new DataView(buf, 0, 4).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + headerLen)));
  const base = 4 + headerLen;
  const secBuf = (name) => {
    const s = header.sections[name];
    return buf.slice(base + s.off, base + s.off + s.len);
  };
  const f32 = (name) => new Float32Array(secBuf(name));
  const u16 = (name) => new Uint16Array(secBuf(name));
  const u32 = (name) => new Uint32Array(secBuf(name));
  const roadCoords = f32('roadCoords');
  const roadIdx = u16('roadIdx');
  const roadSegs = [];
  for (let i = 0; i < roadIdx.length; i++) {
    roadSegs.push([roadIdx[i], roadCoords[i * 4], roadCoords[i * 4 + 1], roadCoords[i * 4 + 2], roadCoords[i * 4 + 3]]);
  }
  const wc = f32('waterCoords');
  const waterSegs = [];
  for (let i = 0; i < wc.length; i += 4) waterSegs.push([wc[i], wc[i + 1], wc[i + 2], wc[i + 3]]);
  const ringCoords = f32('bRingCoords');
  const ringStarts = u32('bRingStarts');
  const heights = f32('bHeights');
  const buildings = header.bIds.map((id, i) => {
    const ring = [];
    for (let p = ringStarts[i]; p < ringStarts[i + 1]; p++) ring.push([ringCoords[p * 2], ringCoords[p * 2 + 1]]);
    return { id, h: heights[i], ring };
  });
  const pc = f32('placeCoords');
  const places = header.placeMeta.map((m, i) => [pc[i * 2], pc[i * 2 + 1], m[0], m[1], m[2], m[3], m[4], m[5]]);
  const demTile = f32('dem');
  return { cx: header.cx, cz: header.cz, roadNames: header.roadNames, roadSegs, buildings, places, waterSegs, demTile };
}
async function fetchChunkData(cx, cz) {
  const url = `./chunks500/c${cx}_${cz}.bin`;
  if (chunkWorker) {
    return new Promise((resolve, reject) => {
      workerPending.set(chunkKey(cx, cz), { resolve, reject });
      chunkWorker.postMessage({ cx, cz, url });
    });
  }
  const buf = await fetch(url).then((r) => r.arrayBuffer());
  let payload = buf;
  if (typeof DecompressionStream !== 'undefined') {
    payload = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  return decodeBlockBytes(payload);
}

// rende um quadro pro loop desenhar; o timeout destrava aba em segundo plano (rAF pausado)
const yieldFrame = () => new Promise((r) => {
  let done = false;
  const fin = () => { if (!done) { done = true; r(); } };
  requestAnimationFrame(fin);
  setTimeout(fin, 50);
});

// Orçamento cooperativo de montagem de bloco: etapa pesada rende um quadro
// quando passa de BUILD_BUDGET_MS — sem fatia longa na thread principal
// (os engasgos de 60–100 ms). worstSlice* alimenta o painel de diagnóstico.
const BUILD_BUDGET_MS = 10; // fatia < quadro de 60fps; menos yields = bloco pronto mais rápido no boot
let worstSliceMs = 0, worstSliceStage = '—';
async function budgetYield(t0, stage) {
  const now = performance.now();
  const slice = now - t0;
  if (slice > worstSliceMs && stage) { worstSliceMs = Math.round(slice); worstSliceStage = stage; }
  if (slice >= BUILD_BUDGET_MS) { await yieldFrame(); return performance.now(); }
  return t0;
}

async function loadChunk(cx, cz, mode = 'full', focus = null) {
  const key = chunkKey(cx, cz);
  if (!chunkIndex.has(key) || pendingChunks.has(key)) return;
  // detalhe decidido pelo foco (chunk do jogador — ou o destino, no teleporte,
  // que pré-carrega ANTES de mover o carro: sem foco, os blocos do destino
  // nasciam "simples" e nunca faziam upgrade, daí o Centro de caixas genéricas)
  const fc = focus || playerChunk();
  const fCheb = Math.max(Math.abs(cx - fc.cx), Math.abs(cz - fc.cz));
  const wantDetailed = mode === 'full' && fCheb <= 2;
  const existing = loadedChunks.get(key);
  if (existing) {
    if (existing.detailed || mode === 'simple') return;
    if (existing.mode === 'full' && !wantDetailed) return; // longe: simples-com-props basta por ora
    // simple -> full ou full não-detalhado -> detalhado: reconstrói abaixo
  }
  if (pendingChunks.size >= 2) return; // 2 builds por vez: rajada ao cruzar fronteira vira spike
  if (existing) unloadChunk(key);
  pendingChunks.add(key);
  let bt; // relógio da fatia: nasce no fim do decode (tempo de worker não conta)
  let group = null;
  try {
    const data = await fetchChunkData(cx, cz);
    bt = performance.now(); // decode roda no worker: tempo de espera não é fatia da thread principal
    if (data.demTile) DEMTILE_CACHE.set(key, data.demTile);
    group = new THREE.Group();
    // entra na cena já: cada etapa pronta sobe pro GPU no quadro seguinte, em
    // vez de despejar o bloco inteiro (buffers de todas as etapas) num quadro só
    scene.add(group);
    const nameProps = data.roadNames.map(([n, r, h]) => ({ name: n || null, ref: r || null, highway: h || null }));
    const roadFeatures = [];
    let cur = null, curNi = -1, prevEnd = null;
    const flush = () => {
      if (cur && cur.length > 1) roadFeatures.push({ geometry: { type: 'LineString', coordinates: cur }, properties: nameProps[curNi] });
    };
    let segN = 0;
    for (const s of data.roadSegs) {
      const [ni, lon1, lat1, lon2, lat2] = s;
      if (!cur || ni !== curNi || !prevEnd || prevEnd[0] !== lon1 || prevEnd[1] !== lat1) {
        flush();
        cur = [[lon1, lat1]];
        curNi = ni;
      }
      cur.push([lon2, lat2]);
      prevEnd = [lon2, lat2];
      if ((++segN & 511) === 0) bt = await budgetYield(bt, 'vias');
    }
    flush();

    const segs = [], named = [];
    let featN = 0;
    for (const f of roadFeatures) {
      if ((++featN & 95) === 0) bt = await budgetYield(bt, 'vias');
      const pts = f.geometry.coordinates.map(([lon, lat]) => toWorld(lon, lat));
      const hs = smoothHeights(pts);
      const width = ROAD_WIDTH[f.properties.highway] || 5;
      const label = f.properties.name || f.properties.ref;
      for (let i = 0; i < pts.length - 1; i++) {
        const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
        if (len <= 0.5) continue;
        segs.push({ ax: pts[i].x, az: pts[i].z, bx: pts[i + 1].x, bz: pts[i + 1].z, width, len, ha: hs[i], hb: hs[i + 1], highway: f.properties.highway });
        if (label) named.push({ ax: pts[i].x, az: pts[i].z, bx: pts[i + 1].x, bz: pts[i + 1].z, label });
      }
    }
    addSegsToGrid(segs);
    redisplaceCoreRect(cx, cz);
    await yieldFrame(); // build fatiado: cada etapa pesada rende um frame (sem spike de 280 ms)
    bt = performance.now();

    const byClass = (pred) => roadFeatures.filter((f) => pred(f.properties.highway));
    const widthOf = (p) => ROAD_WIDTH[p.highway] || 5;
    if (mode === 'full') {
    const sidewalks = new THREE.Mesh(
      await buildRibbonsSliced(byClass((h) => !PATHS.includes(h) && h !== 'pedestrian'), (p) => widthOf(p) + 2.4, 0.09, 1 / 6, true, 'calçadas'),
      new THREE.MeshStandardMaterial({ ...pbrParams(PBR?.concrete, concreteTex), roughness: 1, side: THREE.DoubleSide })
    );
    sidewalks.receiveShadow = true;
    group.add(sidewalks);
    }
    bt = performance.now(); // fatias internas de buildRibbonsSliced já reportam em worstSlice*
    const asphalt = async (pred, tex, tint, pbrSet) => {
      const m = new THREE.Mesh(
        await buildRibbonsSliced(byClass(pred), widthOf, 0.12, 1 / 12, true, 'asfalto'),
        new THREE.MeshStandardMaterial({ ...pbrParams(pbrSet, tex), color: tint, roughness: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
      );
      m.receiveShadow = true;
      return m;
    };
    group.add(await asphalt((h) => MAJOR.includes(h), asphaltMajorTex, 0xd8d8d8, PBR?.asphaltMajor));
    {
      // menor+caminhos fundidos num draw só (tint por vértice)
      const minorGeo = await buildRibbonsSliced(byClass((h) => !MAJOR.includes(h) && !PATHS.includes(h)), widthOf, 0.12, 1 / 12, true, 'asfalto');
      const pathGeo = await buildRibbonsSliced(byClass((h) => PATHS.includes(h)), widthOf, 0.12, 1 / 12, true, 'caminhos');
      const tintGeo = (geo, hex) => {
        const c = new THREE.Color(hex);
        const carr = new Float32Array(geo.attributes.position.count * 3);
        for (let i = 0; i < geo.attributes.position.count; i++) { carr[i * 3] = c.r; carr[i * 3 + 1] = c.g; carr[i * 3 + 2] = c.b; }
        geo.setAttribute('color', new THREE.BufferAttribute(carr, 3));
      };
      tintGeo(minorGeo, 0xcccccc);
      tintGeo(pathGeo, 0xc9ab7d);
      const mergedAsphalt = new THREE.Mesh(
        mergeGeometries([minorGeo, pathGeo]),
        new THREE.MeshStandardMaterial({ ...pbrParams(PBR?.asphalt, asphaltMinorTex), vertexColors: true, roughness: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
      );
      mergedAsphalt.receiveShadow = true;
      group.add(mergedAsphalt);
    }
    await yieldFrame();
    bt = performance.now();

    const waterFeats = [];
    let watN = 0;
    for (const s of data.waterSegs) {
      const w1 = toWorld(s[0], s[1]);
      const { along, across } = miranteLocal(w1.x, w1.z);
      if (slopeAtLocal(along, across) < 0.22) {
        waterFeats.push({ geometry: { type: 'LineString', coordinates: [[s[0], s[1]], [s[2], s[3]]] }, properties: {} });
      }
      if ((++watN & 255) === 0) bt = await budgetYield(bt, 'água');
    }
    if (mode === 'full' && waterFeats.length) {
      group.add(new THREE.Mesh(
        await buildRibbonsSliced(waterFeats, () => 8, (x, z) => heightAt(x, z) + 0.08, 1 / 10, false, 'água'),
        new THREE.MeshStandardMaterial({ map: waterTex, roughness: 0.25, metalness: 0.1, side: THREE.DoubleSide })
      ));
    }

    const bFeats = data.buildings.map((b) => ({
      geometry: { type: 'Polygon', coordinates: [b.ring] },
      properties: { osm_id: b.id, height_m: b.h, building: null, shop: null, amenity: null },
    }));
    if (wantDetailed) {
      for (const m of await buildBuildings(bFeats)) group.add(m);
      await yieldFrame();
      bt = performance.now();
      if (physics) {
        const cols = [];
        for (let bi = 0; bi < bFeats.length; bi++) {
          const bf = bFeats[bi];
          if ((bi & 15) === 15) bt = await budgetYield(bt, 'colisores');
          const ring = bf.geometry.coordinates[0];
          let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
          for (const [lon, lat] of ring) {
            if (lon < minLon) minLon = lon;
            if (lon > maxLon) maxLon = lon;
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
          }
          const c1 = toWorld(minLon, minLat), c2 = toWorld(maxLon, maxLat);
          const cxm = (c1.x + c2.x) / 2, czm = (c1.z + c2.z) / 2;
          const bh = Math.max(2.6, bf.properties.height_m || 4);
          cols.push(physics.createCollider(
            RAPIER.ColliderDesc.cuboid(Math.max(0.4, Math.abs(c2.x - c1.x) / 2), bh / 2, Math.max(0.4, Math.abs(c2.z - c1.z) / 2))
              .setTranslation(cxm, terrainHeight(cxm, czm) + bh / 2, czm)
          ));
        }
        buildingColliders.set(key, cols);
      }
    } else {
      await buildSimpleBuildings(bFeats, group);
    }

    const pFeats = data.places.map((a) => ({
      geometry: { type: 'Point', coordinates: [a[0], a[1]] },
      properties: { name: a[2], category: a[3], sources: String(a[4]).split('+'), osm_id: a[5] || null, overture_id: a[6] || null, building_osm_id: a[7] || null },
    }));
    const points = mode === 'full' ? buildPlacesMarkers(pFeats, group) : null;
    await yieldFrame();
    bt = performance.now();
    if (mode === 'full') await buildChunkProps(segs, group, cx, cz);

    loadedChunks.set(key, { group, points, segs, named, roadFeatures, mode, detailed: wantDetailed });
    rebuildNamedAndMinimap();
    console.log(`[chunk] ${key} carregado (total ${loadedChunks.size})`);
    events.emit('chunk:loaded', { cx, cz, key });
    roadGraphDirty = true;
  } catch (e) {
    console.warn('[chunk] falhou', key, e);
    if (group) scene.remove(group); // não deixa bloco pela metade na cena
  }
  pendingChunks.delete(key);
}

function unloadChunk(key) {
  const ch = loadedChunks.get(key);
  if (!ch) return;
  DEMTILE_CACHE.delete(key);
  unregisterTreeSpots(key);
  if (bkTreeSpotsByChunk.delete(key)) scheduleTreeRebuild();
  if (physics) {
    for (const col of buildingColliders.get(key) || []) physics.removeCollider(col);
    buildingColliders.delete(key);
  }
  removeSegsFromGrid(ch.segs);
  ch.group.traverse((o) => {
    if (o.userData.kitShared) { if (o.isInstancedMesh) o.dispose(); return; } // geometria do BlenderKit é compartilhada entre blocos
    if (o.geometry) o.geometry.dispose();
    if (o.isInstancedMesh) o.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
  });
  scene.remove(ch.group);
  loadedChunks.delete(key);
  events.emit('chunk:unloaded', { key });
  roadGraphDirty = true;
  rebuildNamedAndMinimap();
}

function updateChunks() {
  if (!carState || !chunkManifest) return;
  const pc = playerChunk();
  const coords = [];
  for (let dz = -LOAD_RADIUS; dz <= LOAD_RADIUS; dz++) {
    for (let dx = -LOAD_RADIUS; dx <= LOAD_RADIUS; dx++) {
      coords.push([dx, dz, Math.max(Math.abs(dx), Math.abs(dz))]);
    }
  }
  coords.sort((a, b) => (a[2] - b[2]) || ((Math.abs(a[0]) + Math.abs(a[1])) - (Math.abs(b[0]) + Math.abs(b[1]))));
  for (const [dx, dz, dist] of coords) {
    loadChunk(pc.cx + dx, pc.cz + dz, dist <= FULL_RADIUS ? 'full' : 'simple');
  }
  for (const key of [...loadedChunks.keys()]) {
    const [cx, cz] = key.split(',').map(Number);
    if (Math.max(Math.abs(cx - pc.cx), Math.abs(cz - pc.cz)) > UNLOAD_RADIUS) unloadChunk(key);
  }
}

function registerPlaceClick() {
  const raycaster = new THREE.Raycaster();
  // clique mira no prédio (sem sprites de marcador no mundo)
  let downX = 0, downY = 0;
  canvas.addEventListener('pointerdown', (e) => { downX = e.clientX; downY = e.clientY; });
  canvas.addEventListener('pointerup', (e) => {
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(ndc, camera);
    const objs = [];
    for (const [key, ch] of loadedChunks) {
      if (!ch.group) continue;
      const [ccx0, ccz0] = key.split(',').map(Number);
      if (Math.hypot(ccx0 * CHUNK_CELL + 250 - playerState.x, ccz0 * CHUNK_CELL + 250 - playerState.z) < 400) objs.push(ch.group);
    }
    const hits = raycaster.intersectObjects(objs, true);
    const popup = document.getElementById('place-popup');
    let shown = false;
    if (hits.length) {
      const hp = hits[0].point;
      let best = null, bestD = 30;
      for (const ch of loadedChunks.values()) {
        for (const f of (ch.points?.userData.features || [])) {
          const w = toWorld(f.geometry.coordinates[0], f.geometry.coordinates[1]);
          const d = Math.hypot(w.x - hp.x, w.z - hp.z);
          if (d < bestD) { bestD = d; best = f; }
        }
      }
      const f = best;
      if (f) {
        popup.querySelector('.pp-name').textContent = fictionalBrandName(f.properties.name);
        popup.querySelector('.pp-cat').textContent = `${f.properties.category} • ${f.properties.sources.join(' + ')}`;
        popup.style.display = 'block';
        shown = true;
      }
    }
    if (!shown) popup.style.display = 'none';
  });
}

function buildMiranteTerrain() {
  const R = MIRANTE_RECT, NA = 130, NC = 145;
  const noiseTex = makeTexture(256, (ctx, s) => {
    ctx.fillStyle = '#d9d9d9'; ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, 2600, ['#c4c4c4', '#ececec', '#b5b5b5', '#cfd4c8'], 0.7, 2.6);
  });
  const C = {
    gravel: new THREE.Color(0xd8c9a3), forest: new THREE.Color(0x9db38a),
    forestLight: new THREE.Color(0xc4d6a4), rock: new THREE.Color(0xd8b48f),
    rockLight: new THREE.Color(0xecd3ac), scrub: new THREE.Color(0xa8c0a0),
  };
  const positions = [], uvs = [], colors = [], indices = [];
  const col = new THREE.Color();
  for (let ia = 0; ia <= NA; ia++) {
    for (let ic = 0; ic <= NC; ic++) {
      const along = lerp(R.a0, R.a1, ia / NA);
      const across = lerp(R.c0, R.c1, ic / NC);
      const p = mirantePt(along, across, 0.07);
      p.y = terrainHeight(p.x, p.z) + 0.07; // estrada manda no terreno (corredor cut & fill também no patch)
      positions.push(p.x, p.y, p.z);
      uvs.push(along / 25, across / 25);
      const h = heightAtLocal(along, across);
      const slope = slopeAtLocal(along, across);
      const inTerrace = along >= -45 && along <= 40 && across >= 12 && across <= 58;
      const patchNoise = 0.5 + 0.5 * Math.sin(along * 0.021 + across * 0.017) * Math.sin(along * 0.008 - across * 0.013);
      if (inTerrace) col.copy(C.gravel);
      else if (slope > 1.5 || (across > 1240 && h > -30)) col.copy(C.rock).lerp(C.rockLight, 0.35 + 0.3 * Math.sin(along * 0.045 + across * 0.008));
      else if (h > 150) col.copy(C.rockLight).lerp(C.scrub, across > 1240 ? patchNoise * 0.18 : patchNoise * 0.45);
      else col.copy(C.forest).lerp(C.forestLight, patchNoise * 0.35); // encosta íngreme do vale também é mata fechada
      colors.push(col.r, col.g, col.b);
    }
  }
  for (let ia = 0; ia < NA; ia++) {
    for (let ic = 0; ic < NC; ic++) {
      const a = ia * (NC + 1) + ic, b = a + NC + 1, c = a + 1, d = b + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ ...pbrParams(PBR?.grass, noiseTex), vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  scene.add(mesh);
}

function buildMiranteForest() {
  const mats = [];
  let attempts = 0;
  while (mats.length < 1000 && attempts < 8000) {
    attempts++;
    const along = rand(-1150, 1500);
    const across = Math.random() < 0.55 ? rand(62, 520) : rand(-500, 2350); // faixa logo abaixo da borda: mata mais densa
    if (Math.abs(across) < 15) continue;
    if (along >= -55 && along <= 50 && across >= 6 && across <= 66) continue; // terraço
    const h = heightAtLocal(along, across);
    if (h > 165 || slopeAtLocal(along, across) > 0.8) continue;
    const p = mirantePt(along, across);
    mats.push({ x: p.x, y: p.y, z: p.z, s: across > 250 ? rand(1.7, 3.3) : rand(1.2, 2.1), yaw: rand(0, 6.28) });
  }
  if (!mats.length) return;
  const trunkGeo = new THREE.CylinderGeometry(0.15, 0.26, 2.4, 5, 1, true); trunkGeo.translate(0, 1.2, 0);
  const canopyGeo = new THREE.ConeGeometry(1.7, 3.4, 6); canopyGeo.translate(0, 3.2, 0); // pinheiro: cone, não esfera achatada
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x53402c, roughness: 1 }), mats.length);
  // base BRANCA: a cor vem do instanceColor por árvore — com a base verde-escura
  // o produto das duas era preto (pirâmides negras na encosta e no horizonte)
  const canopies = new THREE.InstancedMesh(canopyGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, envMapIntensity: 0.35 }), mats.length);
  const greens = [0x27431f, 0x33512a, 0x213a1e, 0x3d5c33, 0x2e4d26];
  mats.forEach((it, i) => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(it.x, it.y - 0.1, it.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, it.yaw, 0)),
      new THREE.Vector3(it.s * 1.6, it.s * 0.62, it.s * 1.6));
    trunks.setMatrixAt(i, m); canopies.setMatrixAt(i, m);
    canopies.setColorAt(i, new THREE.Color(pick(greens)));
  });
  trunks.castShadow = false;
  canopies.castShadow = false; // floresta do terraço fora do mapa de sombra: custo sem ganho visual
  scene.add(trunks, canopies);
  registerTreeSpots('mirante-forest', mats.map((it) => ({ x: it.x, z: it.z, y0: it.y + 0.8 * it.s, y1: it.y + 5.4 * it.s, r: 1.6 * it.s })));
}

function buildMiranteStructures() {
  const group = new THREE.Group();
  scene.add(group);
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a3, metalness: 0.7, roughness: 0.45 });
  const yawAlong = Math.atan2(-MIRANTE.uz, MIRANTE.ux);
  const yawView = yawOf(MIRANTE.vx, MIRANTE.vz);
  const yawRoad = yawOf(-MIRANTE.vx, -MIRANTE.vz);

  // guarda-corpo do terraço (sobre o abismo)
  {
    const postGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.05, 6); postGeo.translate(0, 0.52, 0);
    const postsAlong = [];
    for (let a = -42; a <= 38.01; a += 3.8) postsAlong.push(a);
    const posts = new THREE.InstancedMesh(postGeo, steel, postsAlong.length);
    postsAlong.forEach((a, i) => {
      posts.setMatrixAt(i, new THREE.Matrix4().compose(mirantePt(a, 54), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)));
    });
    const pairs = postsAlong.length - 1;
    const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), steel, pairs * 2);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yawAlong, 0));
    for (let i = 0; i < pairs; i++) {
      const mid = (postsAlong[i] + postsAlong[i + 1]) / 2;
      for (let j = 0; j < 2; j++) {
        rails.setMatrixAt(i * 2 + j, new THREE.Matrix4().compose(mirantePt(mid, 54, j === 0 ? 0.58 : 0.98), q, new THREE.Vector3(3.9, 0.07, 0.05)));
      }
    }
    posts.castShadow = rails.castShadow = true;
    group.add(posts, rails);
  }

  // estátua da Imperatriz Teresa Cristina, voltada para a vista
  {
    const statue = new THREE.Group();
    statue.position.copy(mirantePt(6, 44));
    statue.rotation.y = yawView;
    const marble = new THREE.MeshStandardMaterial({ color: 0xded7ca, roughness: 0.55 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xc9a45c, metalness: 0.7, roughness: 0.35 });
    const concrete = new THREE.MeshStandardMaterial({ color: 0x8f8c84, roughness: 0.95 });
    const add = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.castShadow = true;
      statue.add(m); return m;
    };
    add(new THREE.BoxGeometry(1.5, 1.7, 1.5), concrete, 0, 0.85, 0);
    add(new THREE.CylinderGeometry(0.34, 0.58, 1.5, 10), marble, 0, 2.45, 0);
    add(new THREE.CylinderGeometry(0.3, 0.37, 0.75, 10), marble, 0, 3.55, 0);
    add(new THREE.SphereGeometry(0.21, 12, 10), marble, 0, 4.12, 0);
    add(new THREE.CylinderGeometry(0.17, 0.19, 0.16, 10), gold, 0, 4.32, 0);
    const armL = add(new THREE.CylinderGeometry(0.07, 0.07, 0.85, 6), marble, -0.42, 3.5, 0); armL.rotation.z = 0.7;
    const armR = add(new THREE.CylinderGeometry(0.07, 0.07, 0.85, 6), marble, 0.42, 3.5, 0); armR.rotation.z = -0.7;
    group.add(statue);
  }

  // placa do mirante, de frente pra pista
  {
    const sign = new THREE.Group();
    sign.position.copy(mirantePt(-34, 16));
    sign.rotation.y = yawRoad;
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.95 });
    const darkWood = new THREE.MeshStandardMaterial({ color: 0x4a3826, roughness: 0.95 });
    for (const sx of [-1.25, 1.25]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.3, 0.14), wood);
      post.position.set(sx, 1.15, 0); post.castShadow = true;
      sign.add(post);
    }
    const board = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.95, 0.08), darkWood);
    board.position.set(0, 1.95, 0); board.castShadow = true;
    sign.add(board);
    const sc = document.createElement('canvas'); sc.width = 1024; sc.height = 256;
    const sctx = sc.getContext('2d');
    sctx.fillStyle = '#4a3826'; sctx.fillRect(0, 0, 1024, 256);
    sctx.strokeStyle = '#e8dcc3'; sctx.lineWidth = 6; sctx.strokeRect(14, 14, 996, 228);
    sctx.fillStyle = '#f3ead2'; sctx.textAlign = 'center';
    sctx.font = 'bold 74px Georgia, serif';
    sctx.fillText('MIRANTE DO SOBERBO', 512, 118);
    sctx.font = '44px Georgia, serif';
    sctx.fillText('BR-116 • Km 92', 512, 192);
    const signTex = new THREE.CanvasTexture(sc);
    signTex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(3.15, 0.8), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.9 }));
    face.rotation.y = Math.PI;
    face.position.set(0, 1.95, -0.05);
    sign.add(face);
    group.add(sign);
  }

  // quiosques de comida ao longo do acesso
  {
    const awnings = [0xb8322a, 0x2e7d46, 0xd9a426];
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe6dcc4, roughness: 0.9 });
    [58, 74, 90].forEach((a, i) => {
      const k = new THREE.Group();
      k.position.copy(mirantePt(a, 15));
      k.rotation.y = yawRoad;
      const add = (geo, mat, x, y, z) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z); m.castShadow = true;
        k.add(m); return m;
      };
      add(new THREE.BoxGeometry(3.4, 2.5, 2.6), wallMat, 0, 1.25, 0);
      const awn = add(new THREE.BoxGeometry(3.9, 0.08, 1.6), new THREE.MeshStandardMaterial({ color: awnings[i], roughness: 0.8 }), 0, 2.72, -1.7);
      awn.rotation.x = -0.35;
      add(new THREE.BoxGeometry(3.4, 0.9, 0.5), new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.95 }), 0, 0.45, -1.5);
      add(new THREE.BoxGeometry(1.7, 0.42, 0.06), new THREE.MeshStandardMaterial({ color: awnings[i], roughness: 0.8 }), 0, 2.25, -1.32);
      group.add(k);
    });
  }
}

function buildDedo() {
  const base = toWorld(-43.00793, -22.47137); // cume real do Dedo de Deus (o MDE suaviza a agulha; o cone completa)
  const g = new THREE.Group();
  g.position.set(base.x, 0, base.z);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x71695f, roughness: 1, flatShading: true });
  const forestMat = new THREE.MeshStandardMaterial({ color: 0x3d5238, roughness: 1, flatShading: true });
  const jitter = (geo, amt) => {
    const pa = geo.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
      const r = Math.hypot(x, z);
      if (r < 2) continue;
      const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
      const f = 1 + ((n - Math.floor(n)) - 0.5) * amt;
      pa.setX(i, x * f); pa.setZ(i, z * f);
      const n2 = Math.sin(x * 3.71 + y * 5.31 + z * 9.17) * 43758.5453;
      pa.setY(i, y + ((n2 - Math.floor(n2)) - 0.5) * amt * 42);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const skirt = new THREE.Mesh(jitter(new THREE.ConeGeometry(980, 430, 14), 0.1), forestMat);
  skirt.position.y = -120 + 215;
  skirt.rotation.y = Math.PI / 4;
  skirt.scale.set(0.8, 1, 1.55);
  g.add(skirt);
  const peaks = [
    [430, 880, 0], [350, 700, 540], [300, 560, -500], [255, 470, 1010],
  ];
  for (const [r, h, d] of peaks) {
    const cone = new THREE.Mesh(jitter(new THREE.ConeGeometry(r, h, 11), 0.34), rockMat);
    cone.position.set(0.7 * d, -120 + h / 2, 0.7 * d);
    cone.rotation.y = Math.PI / 4;
    cone.scale.set(0.82, 1, 1.45);
    g.add(cone);
  }
  scene.add(g);
}

// --- Registro de ruas (HUD/minimapa/spawn/props) ----------------------------
function registerRoads(features) {
  for (const f of features) {
    const pts = f.geometry.coordinates.map(([lon, lat]) => toWorld(lon, lat));
    const label = f.properties.name || f.properties.ref;
    const width = ROAD_WIDTH[f.properties.highway] || 5;
    const isPath = PATHS.includes(f.properties.highway);
    const hs = isPath ? null : smoothHeights(pts);
    for (let i = 0; i < pts.length - 1; i++) {
      minimap.segments.push([pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z]);
      if (label) namedSegments.push({ ax: pts[i].x, az: pts[i].z, bx: pts[i + 1].x, bz: pts[i + 1].z, label });
      const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
      if (!isPath && len > 0.5) {
        drivableSegments.push({ ax: pts[i].x, az: pts[i].z, bx: pts[i + 1].x, bz: pts[i + 1].z, width, len, ha: hs[i], hb: hs[i + 1] });
      }
      roadPoints.push({ x: pts[i].x, z: pts[i].z });
    }
  }
  roadGrid.clear();
  for (const seg of drivableSegments) {
    const steps = Math.max(1, Math.ceil(seg.len / 25));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = lerp(seg.ax, seg.bx, t), z = lerp(seg.az, seg.bz, t);
      const key = `${Math.floor(x / 60)},${Math.floor(z / 60)}`;
      if (!roadGrid.has(key)) roadGrid.set(key, []);
      roadGrid.get(key).push(seg);
    }
  }
}

function closestOnSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (pz - az) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + dx * t, cz = az + dz * t;
  return { dist: Math.hypot(px - cx, pz - cz), x: cx, z: cz, t };
}

// Enquadra o sistema local do mirante a partir do segmento real da BR-116
// mais próximo do POI (direção leste = rumo Teresópolis).
function computeMiranteFrame(features = roadFeatures) {
  const target = toWorld(SPAWN.lon, SPAWN.lat);
  let best = null;
  for (const f of features || roadFeatures) {
    if (!['trunk', 'trunk_link'].includes(f.properties.highway)) continue;
    const pts = f.geometry.coordinates.map(([lon, lat]) => toWorld(lon, lat));
    for (let i = 0; i < pts.length - 1; i++) {
      const r = closestOnSegment(target.x, target.z, pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z);
      if (!best || r.dist < best.dist) best = { ...r, ax: pts[i].x, az: pts[i].z, bx: pts[i + 1].x, bz: pts[i + 1].z };
    }
  }
  if (!best) return;
  let ux = best.bx - best.ax, uz = best.bz - best.az;
  const len = Math.hypot(ux, uz) || 1;
  ux /= len; uz /= len;
  if (ux < 0) { ux = -ux; uz = -uz; }
  Object.assign(MIRANTE, { x: best.x, z: best.z, ux, uz, vx: -uz, vz: ux });
}

function findSpawn() {
  // Ponto fixo de nascimento: terraço do Mirante do Soberbo, de frente pro vale (como no vídeo)
  const x = MIRANTE.x + MIRANTE.vx * 3 - MIRANTE.ux * 6;
  const z = MIRANTE.z + MIRANTE.vz * 3 - MIRANTE.uz * 6;
  return { x, z, heading: Math.atan2(MIRANTE.vx, -MIRANTE.vz) };
}

// Bairro/lugar on_list mais perto (fallback do HUD quando não há rua nomeada a <=40 m)
function nearestLocalityLabel(x, z) {
  let best = null, bestD = 2500;
  for (const p of localityPoints) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best ? best.name : null;
}

function nearestStreetLabel(x, z) {
  let bestDist = Infinity, bestLabel = null;
  for (const s of namedSegments) {
    // rejeição rápida pela caixa do segmento (a maioria está longe)
    if (x < Math.min(s.ax, s.bx) - 40 || x > Math.max(s.ax, s.bx) + 40 ||
        z < Math.min(s.az, s.bz) - 40 || z > Math.max(s.az, s.bz) + 40) continue;
    const r = closestOnSegment(x, z, s.ax, s.az, s.bx, s.bz);
    if (r.dist < bestDist) { bestDist = r.dist; bestLabel = s.label; }
    if (bestDist < 2) break;
  }
  return bestDist < 40 ? bestLabel : null;
}

// --- Minimapa ---------------------------------------------------------------
// Implementação em src/world/minimap.js (instância `minimap`, lá no topo).

// --- Carregamento -----------------------------------------------------------
const loadingEl = document.getElementById('loading');
// Se algo travar no boot, o erro aparece na tela em vez de loading infinito
window.addEventListener('error', () => {
  if (loadingEl.style.display !== 'none') loadingEl.textContent = 'Algo travou ao carregar — abre o console (F12) e me manda o erro em vermelho.';
});
setTimeout(() => {
  if (window.__terelife && loadingEl.style.display !== 'none') loadingEl.style.display = 'none';
  else if (loadingEl.style.display !== 'none') loadingEl.textContent = 'Demorou demais — recarrega a página (F5). Se repetir, abre o console (F12) e me manda o erro.';
}, 20000);
let composer = null;
let bloomPass = null;
// Qualidade adaptativa do pós: 2=full (GTAO+bloom, DPR≤1.5), 1=sem bloom (DPR≤1.25),
// 0=só grade de cor (DPR 1.0), -1=render direto (o modo ?sempos)
let postLevel = 0; // começa só na grade de cor; o adaptativo sobe GTAO/bloom se folgar
let resScale = 1.0; // resolução dinâmica: 1,0 → 0,75 quando o quadro passa de ~33 ms
let qualityPreset = 'medio', presetManual = false;
let treeAttempts = 90;
let bkTreeCap = 10; // árvores BK por bloco (o preset manda; antes era 14 fixo até no Baixo)
const PRESETS = {
  baixo: { postMax: 0, shadowMap: 512, shadowR: 90, full: 1, load: 3, unload: 3, trees: 45, bkTrees: 6, peds: 5 },
  medio: { postMax: 1, shadowMap: 1024, shadowR: 140, full: 2, load: 4, unload: 4, trees: 90, bkTrees: 10, peds: 8 },
  alto: { postMax: 2, shadowMap: 2048, shadowR: 160, full: 3, load: 5, unload: 6, trees: 130, bkTrees: 14, peds: 12 },
};
// Vídeo integrado (Intel UHD/Iris, Radeon Graphics/Vega, software): o automático
// NÃO passa de "médio" — subir pra "alto" ligava GTAO+bloom, recompilava shaders
// no meio do jogo (freeze de ~1,75 s) e o FPS despencava pra ~24, entrando em
// vai-e-vem. Manual no painel F3 continua podendo escolher "alto".
let integratedGPU = false, autoPresetCap = 'alto', gpuRendererStr = '';
let gameReady = false; // adaptativo só roda depois do boot liberado (não briga com o loading)
let qualityCooldownUntil = 0; // depois de mexer na qualidade, segurar ~15-30 s antes de subir de novo
let goodStreak = 0; // avaliações seguidas (1/s) a ≥58 FPS rumo ao próximo passo pra cima
const AUTO_UP_STABLE_EVALS = 15; // ~15 s seguidos a ≥58 FPS antes de UM passo pra cima
function detectIntegratedGPU() {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const raw = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : String(gl.getParameter(gl.RENDERER) || '');
    const s = raw.toLowerCase();
    gpuRendererStr = raw;
    const needles = ['intel', 'uhd graphics', 'hd graphics', 'iris', 'radeon graphics', 'vega', 'llvmpipe', 'swiftshader', 'software rasterizer'];
    integratedGPU = needles.some((n) => s.includes(n));
  } catch { integratedGPU = false; }
  if (integratedGPU) autoPresetCap = 'medio';
  console.log(`[qualidade] GPU "${gpuRendererStr || '?'}" · integrada=${integratedGPU} · teto do automático=${autoPresetCap}`);
}
detectIntegratedGPU();
function applyResScale() {
  const caps = { 2: 1.25, 1: 1.25, 0: 1.0, '-1': 1.5 };
  const cap = Math.min(window.devicePixelRatio || 1, caps[postLevel] * resScale);
  renderer.setPixelRatio(cap);
  if (composer) {
    composer.setPixelRatio(cap);
    composer.setSize(window.innerWidth, window.innerHeight);
  }
}
function applyPreset(name, manual = false) {
  if (!PRESETS[name]) return;
  const orderAll = ['baixo', 'medio', 'alto'];
  if (!manual && orderAll.indexOf(name) > orderAll.indexOf(autoPresetCap)) name = autoPresetCap; // automático não passa do teto (vídeo integrado)
  const P = PRESETS[name];
  const changed = name !== qualityPreset;
  qualityPreset = name;
  presetManual = manual;
  if (changed) { goodStreak = 0; qualityCooldownUntil = performance.now() + 15000; } // segurar antes de subir de novo (anti vai-e-vem)
  FULL_RADIUS = P.full; LOAD_RADIUS = P.load; UNLOAD_RADIUS = P.unload;
  treeAttempts = P.trees;
  bkTreeCap = P.bkTrees;
  if (pedManager) pedManager.maxWalkers = P.peds;
  sun.shadow.mapSize.set(P.shadowMap, P.shadowMap);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  sun.shadow.camera.left = -P.shadowR; sun.shadow.camera.right = P.shadowR;
  sun.shadow.camera.top = P.shadowR; sun.shadow.camera.bottom = -P.shadowR;
  sun.shadow.camera.updateProjectionMatrix();
  if (postLevel > P.postMax) applyPostLevel(P.postMax);
  updateChunks();
  events.emit('pos:preset', { preset: name });
}
function stepPreset(dir) {
  const order = ['baixo', 'medio', 'alto'];
  const capIdx = presetManual ? 2 : order.indexOf(autoPresetCap);
  const i = order.indexOf(qualityPreset);
  const n = order[Math.min(capIdx, Math.max(0, i + dir))];
  if (n !== qualityPreset) applyPreset(n, false);
}
let lastFps = 0, diagOpen = false, diagTimer = null, diagTraffic = true;
let adaptEvals = 0;
function applyPostLevel(level) {
  postLevel = THREE.MathUtils.clamp(level, -1, 2);
  const caps = { 2: 1.25, 1: 1.25, 0: 1.0, '-1': 1.5 };
  const cap = Math.min(window.devicePixelRatio || 1, caps[postLevel] * resScale);
  renderer.setPixelRatio(cap);
  if (composer) {
    composer.setPixelRatio(cap);
    composer.setSize(window.innerWidth, window.innerHeight);
  }
  if (gtaoPass) gtaoPass.enabled = postLevel >= 1;
  if (bloomPass) bloomPass.enabled = postLevel >= 2;
  console.log(`[pos] nivel ${postLevel} (DPR<=${cap})`);
  events.emit('pos:quality', { level: postLevel });
}
function adaptQuality(fps) {
  adaptEvals++;
  if (adaptEvals <= 3 || !gameReady) return; // aquece (loading/streaming inicial não conta)
  const now = performance.now();
  if (fps < 25) {
    goodStreak = 0;
    qualityCooldownUntil = now + 30000; // quem despencou não volta a subir tão cedo (quebra o vai-e-vem)
    if (resScale > 0.75) { resScale = Math.max(0.75, resScale - 0.125); applyResScale(); }
    else if (!presetManual && qualityPreset !== 'baixo') stepPreset(-1);
    else if (!presetManual && composer && postLevel > -1) applyPostLevel(postLevel - 1);
  } else if (fps < 45) {
    goodStreak = 0;
    qualityCooldownUntil = now + 20000;
    if (!presetManual && composer && postLevel === 2) applyPostLevel(1);
  } else if (fps >= 58) {
    goodStreak++;
    // só sobe depois de MUITOS segundos estáveis e fora do cooldown pós-queda —
    // 3 s era o que fazia "baixo → alto" sozinho, travava 1,75 s recompilando
    // shaders do pós e caía pra 24 FPS em loop.
    if (goodStreak >= AUTO_UP_STABLE_EVALS && now >= qualityCooldownUntil) {
      goodStreak = 0;
      let stepped = false;
      if (resScale < 1) { resScale = Math.min(1, resScale + 0.125); applyResScale(); stepped = true; }
      else if (!presetManual && qualityPreset !== autoPresetCap) { stepPreset(1); stepped = true; }
      else if (!presetManual && composer && postLevel < PRESETS[qualityPreset].postMax) { applyPostLevel(postLevel + 1); stepped = true; }
      if (stepped) qualityCooldownUntil = now + 15000;
    }
  } else goodStreak = 0;
}
let gtaoPass = null;
// Pré-compila TODOS os níveis do pós no carregamento (direto + grade + GTAO + bloom):
// ligar GTAO/bloom no meio do jogo recompilava os shaders na hora (freeze de ~1,75 s).
// Roda com a tela de loading por cima; cada nível rende um quadro entre um e outro.
async function precompileShaders() {
  const targetLevel = postLevel;
  try {
    // No carregamento só o nível 0 (grade — o que roda na abertura): GTAO (1),
    // bloom (2) e as variantes diretas (-1) compilam em background logo após
    // liberar — o automático só chega no GTAO depois de ~18 s estáveis, então
    // sobra folga; e são o chunk grosso do tempo de boot.
    const levels = composer ? [0] : [-1];
    for (const lvl of levels) {
      applyPostLevel(lvl);
      // compile(scene) uma vez (variantes do composer); renderizar compila os passes.
      // Render MINÚSCULO: o custo é compilar shader (driver), não rasterizar a tela cheia.
      if (lvl === 0 || lvl === -1) { try { renderer.compile(scene, camera); } catch { /* best-effort: falha aqui não pode travar o boot */ } }
      try { if (composer && lvl >= 0) { composer.setSize(160, 90); composer.render(); } } catch { /* best-effort: falha aqui não pode travar o boot */ }
      await yieldFrame();
    }
    // variante da fachada de loja (material com textura que só nasce dirigindo)
    try {
      const dummy = new THREE.Mesh(
        new THREE.PlaneGeometry(9, 4),
        new THREE.MeshStandardMaterial({ map: storefrontTexture('Loja', 'Loja'), roughness: 0.85, metalness: 0.05 })
      );
      camera.updateMatrixWorld(true);
      const fwd = new THREE.Vector3();
      camera.getWorldDirection(fwd);
      dummy.position.copy(camera.position).addScaledVector(fwd, 6);
      dummy.lookAt(camera.position);
      scene.add(dummy);
      dummy.updateMatrixWorld(true);
      renderer.compile(scene, camera);
      scene.remove(dummy);
      dummy.geometry.dispose();
      dummy.material.dispose();
    } catch { /* best-effort: falha aqui não pode travar o boot */ }
  } finally {
    applyPostLevel(targetLevel);
  }
  await yieldFrame();
}
let stats = null;
let carState = null, car = null, cameraMode = 0;
let controlMode = 'foot';
let player = null, playerState = null;
let camYaw = 0, camPitch = 0.35;
let focusX = 0, focusZ = 0, focusHeading = 0;
let physics = null, playerBody = null, playerCollider = null, playerController = null;
let carBody = null, carCollider = null;
let npcManager = null, combat = null;
let trafficManager = null, pedManager = null, caramelo = null;
let weaponMount = null;
let storefrontManager = null;
let glbAvatar = null, avatarMixer = null;
let footCamDist = 5.2; // câmera social próxima (GDD 4.13); rodinha ajusta 1.1–9 m
let photoMode = false, selfieMode = false;
let rocketboxRig = null; // {rig, holder, baseScale, id} do avatar Rocketbox do jogador
let pedTemplates = []; // modelos Rocketbox prontos pra clonar nos pedestres
let charSelectOpen = false, charPreviewId = null, charLoadToken = 0, previewYaw = 0;
let previewX = 0, previewY = 0, previewZ = 0; // palco da prévia (longe do carro do spawn)
let localityFeatures = [];
let localityPoints = []; // {name, x, z} dos lugares on_list (fallback do HUD)
let roadGraph = null, roadGraphDirty = true, roadGraphBuiltAt = 0;
function getRoadGraph() {
  // throttle: dirigir streama bloco toda hora — rebuild completo a cada vez
  // vira spike; grafo de até 2 s atrás serve pro tráfego/pedestres
  const now = performance.now();
  if (roadGraphDirty && (!roadGraph || now - roadGraphBuiltAt > 5000)) {
    roadGraph = buildRoadGraph(loadedChunks);
    roadGraphDirty = false;
    roadGraphBuiltAt = now;
  }
  return roadGraph;
}
// Teleporte de teste (F3 / ?spawn=centro|alto|mirante): leva carro+jogador
// pro lugar (via mais perto se o bloco já carregou) e o streaming corre atrás.
async function teleportToLocality(query, opts = {}) {
  if (!carState || !playerState) return false;
  const q = (query || '').toLowerCase();
  let wx, wz;
  if (q === 'mirante') {
    const w = toWorld(SPAWN.lon, SPAWN.lat); wx = w.x; wz = w.z;
  } else {
    // alvo certo: nome exato primeiro, depois o mais perto do spawn, sempre dentro do DEM fino
    const spawnW = toWorld(SPAWN.lon, SPAWN.lat);
    const candidates = localityPoints
      .filter((p) => p.name.toLowerCase().includes(q))
      .map((p) => ({ w: p, exact: p.name.toLowerCase() === q ? 0 : 1, d: Math.hypot(p.x - spawnW.x, p.z - spawnW.z) }))
      .filter((c) => !DEM || (c.w.x >= DEM.minX && c.w.x <= DEM.minX + (DEM.nx - 1) * DEM.cell && c.w.z >= DEM.minZ && c.w.z <= DEM.minZ + (DEM.nz - 1) * DEM.cell))
      .sort((a, b) => (a.exact - b.exact) || (a.d - b.d));
    if (!candidates.length) return false;
    wx = candidates[0].w.x; wz = candidates[0].w.z;
  }
  // carrega os blocos do destino antes de soltar carro/jogador (senão o snap
  // caía no fallback de blocos distantes e o teleporte "não ia")
  teleporting = true;
  loadingEl.textContent = 'Carregando o destino…';
  loadingEl.style.display = 'block';
  const pcx = Math.floor(wx / CHUNK_CELL), pcz = Math.floor(wz / CHUNK_CELL);
  // retry até o bloco central do destino estar de pé (o teto de concorrência
  // faz loadChunk retornar cedo pros excedentes — insistir em ciclos de 0,7 s).
  // fastBoot (abertura do jogo): só o bloco central — pré-carregar o anel de 25
  // blocos antes de liberar a tela era o carregamento de ~13 s; o resto streama atrás.
  const deadline = Date.now() + (opts.fastBoot ? 5000 : 10000);
  const focus = { cx: pcx, cz: pcz }; // detalhe medido a partir do DESTINO, não do carro parado na origem
  while (!loadedChunks.has(chunkKey(pcx, pcz)) && Date.now() < deadline) {
    const ring = [];
    const R = opts.fastBoot ? 0 : 2;
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      ring.push([dx, dz, Math.max(Math.abs(dx), Math.abs(dz))]);
    }
    ring.sort((a, b) => (a[2] - b[2]) || ((Math.abs(a[0]) + Math.abs(a[1])) - (Math.abs(b[0]) + Math.abs(b[1]))));
    const loads = [];
    for (const [dx, dz, dist] of ring) {
      loads.push(loadChunk(pcx + dx, pcz + dz, dist <= 2 ? 'full' : 'simple', focus));
    }
    await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, 700))]);
  }
  let px = wx, pz = wz;
  const pool = nearSegPool(wx, wz);
  // carro cai em via VEICULAR (o ponto do Centro é uma praça: o segmento mais
  // perto era um caminho de pedestre e o carro acordava no meio do gramado)
  let bestD = Infinity, bestVehD = Infinity;
  for (const s of pool) {
    const r = closestOnSegment(wx, wz, s.ax, s.az, s.bx, s.bz);
    if (r.dist < bestD) { bestD = r.dist; }
    const veh = !PATHS.includes(s.highway) && s.highway !== 'pedestrian';
    if (veh && r.dist < bestVehD) { bestVehD = r.dist; px = r.x; pz = r.z; carState.heading = Math.atan2(s.bx - s.ax, -(s.bz - s.az)); }
  }
  if (bestVehD > 150) {
    px = wx; pz = wz;
    if (bestD <= 60) { // sem via veicular perto: aceita a via qualquer mais perto
      for (const s of pool) {
        const r = closestOnSegment(wx, wz, s.ax, s.az, s.bx, s.bz);
        if (r.dist === bestD) { px = r.x; pz = r.z; carState.heading = Math.atan2(s.bx - s.ax, -(s.bz - s.az)); break; }
      }
    }
  }
  carState.x = px; carState.z = pz; carState.speed = 0; carState.steer = 0;
  const fx = Math.sin(carState.heading), fz = -Math.cos(carState.heading);
  playerState.x = px - fx * 3.0; playerState.z = pz - fz * 3.0;
  playerState.y = roadHeightAt(playerState.x, playerState.z); // mesma altura da pista (não enterra em encosta)
  playerState.vy = 0; playerState.vel = 0; playerState.steer = 0;
  playerState.heading = Math.atan2(-fx, -fz);
  controlMode = 'foot';
  if (player) player.group.visible = true;
  if (physics && playerBody) playerBody.setTranslation({ x: playerState.x, y: playerState.y + 0.9, z: playerState.z }, true);
  camYaw = playerState.heading;
  camPos.set(
    playerState.x + Math.sin(camYaw) * Math.cos(camPitch) * footCamDist,
    playerState.y + 1.6 + Math.sin(camPitch) * footCamDist,
    playerState.z + Math.cos(camYaw) * footCamDist
  );
  if (caramelo) caramelo.setPose(playerState.x + 1.2, playerState.z + 0.8, playerState.heading);
  if (mission && mission.stage === 2) mission.target = findSnackTarget(); // alvo reancora no jogador teleportado
  updateChunks();
  teleporting = false;
  loadingEl.style.display = 'none';
  events.emit('player:teleport', { local: query });
  return true;
}

let dodgeQueued = false, dodgeT = 0;
const buildingColliders = new Map(); // chunkKey -> colliders[] (Rapier, só blocos detalhados)
let spawnView = true; // o jogo SEMPRE nasce no Mirante do Soberbo (terraço, olhando pro vale)

const bootT0 = performance.now();
function bootMark(label) {
  console.log(`[boot] ${label}: ${Math.round(performance.now() - bootT0)} ms`);
}
async function init() {
  await loadGameData(); // config + missão + diálogos antes de qualquer sistema que os use
  bootMark('config+missão+diálogos');
  chunkManifest = await fetch('./chunks500/manifest.json').then((r) => r.json()).catch(() => null);
  if (chunkManifest) for (const c of chunkManifest.chunks) {
    const cx = Array.isArray(c) ? c[0] : c.cx, cz = Array.isArray(c) ? c[1] : c.cz;
    chunkIndex.set(chunkKey(cx, cz), c);
  }
  const localitiesJson = await fetch('./data/localities_core.geojson').then((r) => r.json()).catch(() => ({ features: [] }));
  localityFeatures = localitiesJson.features || [];
  localityPoints = localityFeatures
    .filter((f) => f.properties.on_list)
    .map((f) => {
      const w = toWorld(f.geometry.coordinates[0], f.geometry.coordinates[1]);
      return { name: f.properties.list_name || f.properties.name, x: w.x, z: w.z };
    });
  localityPoints.push({ name: 'Centro', ...toWorld(-42.96754, -22.41139) }); // centroide comercial mais denso (places_merged)
  await loadDEM();
  bootMark('manifest+localidades+DEM');
  // DEM distante (anel até a baía) carrega depois que o jogo abrir — fundo não segura o boot
  try {
    await RAPIER.init();
    physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    playerController = physics.createCharacterController(0.25);
    playerController.setMaxSlopeClimbAngle?.(0.9);
    playerController.enableAutostep?.(0.6, 0.25, false);
    playerBody = physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -500, 0));
    playerCollider = physics.createCollider(RAPIER.ColliderDesc.capsule(0.55, 0.35), playerBody);
    carBody = physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    carCollider = physics.createCollider(RAPIER.ColliderDesc.cuboid(0.95, 0.75, 2.2), carBody);
    console.log('[rapier] mundo fisico criado (colisores de predios por bloco detalhado)');
  } catch (e) {
    console.warn('[rapier] indisponivel, modo cinematico', e);
    physics = null;
  }
  bootMark('Rapier (WASM+física)');
  // (registro de ruas e relevo por bloco: ver loadChunk/redisplaceCoreRect)
  PBR = await loadPBRTextures();
  bootMark('texturas PBR');
  if (PBR && PBR.grass) {
    const applyGrass = (mat, rep) => {
      if (!mat) return;
      const d = PBR.grass.diff.clone(); d.repeat.set(rep, rep); d.needsUpdate = true; mat.map = d;
      if (PBR.grass.nor) { const n = PBR.grass.nor.clone(); n.repeat.set(rep, rep); n.needsUpdate = true; mat.normalMap = n; }
      if (PBR.grass.rough) { const r = PBR.grass.rough.clone(); r.repeat.set(rep, rep); r.needsUpdate = true; mat.roughnessMap = r; }
      mat.roughness = 1;
      mat.color.set(0xa9c08a); // verde úmido sobre a foto (tira o amarelo seco)
      mat.needsUpdate = true;
    };
    applyGrass(farGroundMat, 380);
    applyGrass(coreGroundMat, 170);
  }

  // kit urbano BlenderKit NÃO começa aqui: os decoders Draco disputavam CPU
  // com a pré-compilação de shaders. Sobe depois do gameReady (startBackgroundLoads);
  // blocos que nascerem antes usam o procedural, como já era o desenho.

  // Save novo: a missão 01 abre no Centro (teleporte logo abaixo) — carregar o
  // bloco do Mirante e os 8 vizinhos só pra descartar em seguida disputava os
  // 2 slots de build com o bloco do Centro e inflava o boot (~13 s).
  const bootFreshMission = !SAVE.missionProgress.m01;
  // streaming: só o bloco central é aguardado (tem o spawn e a BR do enquadramento);
  // vizinhos em paralelo e o resto pelo updateChunks — boot sem esperar 9 builds
  {
    const sw = toWorld(SPAWN.lon, SPAWN.lat);
    const scx = Math.floor(sw.x / CHUNK_CELL), scz = Math.floor(sw.z / CHUNK_CELL);
    if (!bootFreshMission) {
      await Promise.race([
        loadChunk(scx, scz),
        new Promise((r) => setTimeout(r, 6000)), // chunk travado não segura o boot; ele streama depois
      ]);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (dx !== 0 || dz !== 0) loadChunk(scx + dx, scz + dz);
      }
      if (coreGroundMesh) coreGroundMesh.geometry.computeVertexNormals();
      const spawnFeats = [];
      for (const ch of loadedChunks.values()) spawnFeats.push(...ch.roadFeatures);
      computeMiranteFrame(spawnFeats);
    }
  }
  bootMark(`bloco do spawn ${bootFreshMission ? 'pulado (save novo vai pro Centro)' : 'carregado'}`);
  // minimapa: baixa em segundo plano (não segura mais o boot; até lá o draw
  // usa a base desenhada das vias). As 3 tentativas vivem em Minimap.load().
  minimap.load();
  npcManager = new NpcManager(scene, {
    terrainHeight,
    events,
    pointNear: (x, z, r, minR) => randomRoadPointNear(x, z, r, minR),
    onPlayerHit: (dmg) => damagePlayer(dmg),
    dogPos: () => (caramelo ? { x: caramelo.state.x, z: caramelo.state.z } : null),
    makeRocketboxWalker: () => {
      if (!pedTemplates.length) return null;
      const t = pedTemplates[Math.floor(Math.random() * pedTemplates.length)];
      return cloneRocketboxWalker(t, 1.6 + Math.random() * 0.25);
    },
  });
  combat = new CombatSystem({
    playerState: null, events, save: SAVE, npcs: npcManager, scene, terrainHeight,
    onWeaponChange: () => refreshWeaponMesh(),
  });
  trafficManager = new TrafficManager(scene, {
    getGraph: () => getRoadGraph(),
    roadHeightAt,
    pointOnRoadNear: (x, z, minR, maxR) => pointOnRoadNear(x, z, minR, maxR),
    makeCarMesh: () => makeCityKitCarMesh(),
  });
  pedManager = new PedestrianManager(scene, {
    terrainHeight,
    getGraph: () => getRoadGraph(),
    pointOnRoadNear: (x, z, minR, maxR) => pointOnRoadNear(x, z, minR, maxR),
    makeRocketboxWalker: () => {
      if (!pedTemplates.length) return null;
      const t = pedTemplates[Math.floor(Math.random() * pedTemplates.length)];
      return cloneRocketboxWalker(t, 1.6 + Math.random() * 0.25);
    },
  });
  caramelo = new Caramelo(scene, { terrainHeight, roadHeightAt, events });
  storefrontManager = new StorefrontManager(scene, {
    terrainHeight,
    roadHeightAt,
    segsNear: (x, z) => nearSegPool(x, z),
    featuresNear: (x, z, r) => nearbyPlaceFeatures(x, z, r),
  });
  canvas.addEventListener('pointerdown', (e) => { if (controlMode === 'foot' && combat) combat.mouseDown(e.button); });
  canvas.addEventListener('pointerup', (e) => { if (controlMode === 'foot' && combat) combat.mouseUp(e.button); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  registerPlaceClick();

  // etiquetas de bairro e mata do Mirante sobem depois do gameReady (startBackgroundLoads):
  // ~40 canvas + 1000 instâncias não seguram mais a liberação do jogo
  setTimeout(() => { loadDemFar().then(() => buildFarTerrain()).catch(() => {}); }, 1500);
  // (patch manual do mirante removido: o DEM real + blend do terraço no heightAt dão conta, sem emenda visível)
  buildMiranteApron();
  buildMiranteStructures();
  buildDedo();
  // vegetação/postes/estacionados agora nascem por bloco (buildChunkProps)

  minimap.renderBase();
  car = buildCar();
  scene.add(car.group);
  // troca pro visual BK do carro/árvores: registrada em startBackgroundLoads (pós-gameReady)
  const spawn = findSpawn();
  carState = { x: spawn.x, z: spawn.z, heading: spawn.heading, speed: 0, steer: 0 };
  car.group.position.set(carState.x, roadHeightAt(carState.x, carState.z), carState.z);
  car.group.rotation.y = -carState.heading;
  // props BlenderKit do Mirante: disparam em startBackgroundLoads (pós-gameReady)
  // personagem a pé (Fase 1): nasce ao lado do carro, no terraço do Mirante
  player = buildPlayerMesh(SAVE.player.appearance);
  scene.add(player.group);
  {
    const fx0 = Math.sin(carState.heading), fz0 = -Math.cos(carState.heading);
    const px = carState.x - fx0 * 3.0, pz = carState.z - fz0 * 3.0;
    playerState = createPlayerState(px, pz, terrainHeight(px, pz), Math.atan2(-fx0, -fz0));
    if (combat) combat.deps.playerState = playerState;
    player.group.position.set(px, playerState.y, pz);
    player.group.rotation.y = playerState.heading;
  }
  weaponMount = new THREE.Group();
  attachWeaponMount();
  refreshWeaponMesh();
  initAvatarPanel();
  initCharSelect();
  initDiagPanel();
  document.getElementById('mn-confirm')?.addEventListener('click', confirmName);
  document.getElementById('mn-input')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') confirmName(); });
  // clipes/templates de pedestres adiados: parse de FBX pesado fora do boot
  setTimeout(() => {
    loadPedTemplates().catch(() => {}); // walks sob demanda; clipes do jogador vêm no load do avatar
  }, 4000);
  // padrão ao entrar: Mulher 01 automática (sem abrir o seletor; N troca)
  if (!SAVE.player.appearance.rocketbox) {
    SAVE.player.appearance.rocketbox = 'Female_Adult_01';
    persistSave();
  }
  // avatar Rocketbox (parse de FBX na thread principal) também sobe em startBackgroundLoads
  if (caramelo) caramelo.setPose(playerState.x + 1.2, playerState.z + 0.8, playerState.heading);
  const freshMission = bootFreshMission;
  mission = { stage: 0, t: 0, left: M01.stages[1].timeLimit, loseT: 0, target: null };
  if (freshMission) {
    await teleportToLocality('centro', { fastBoot: true }); // M01 abre no Centro, perto do açougue (GDD); só o bloco central espera aqui
    bootMark('teleporte pro Centro (só bloco central)');
    missionSetStage(0);
  } else {
    mission.stage = SAVE.missionProgress.m01?.stage ?? 0;
    if (mission.stage < 4) missionSetStage(mission.stage);
    else if (!SAVE.missionProgress.m01?.done) openNamePanel();
  }
  loadingEl.style.display = 'none'; // mundo pronto — resto do init é opcional e roda atrás
  const spawnParam = new URLSearchParams(location.search).get('spawn');
  if (spawnParam) teleportToLocality(spawnParam);
  gameState.set('explorando');
  events.emit('player:spawn', { x: carState.x, z: carState.z });
  events.on('player:knockout', () => {
    const c = SAVE.combat;
    c.stats.kos++;
    if (c.stats.kos >= 1 && !c.specials.chinelada) { c.specials.chinelada = true; events.emit('combat:unlock', { special: 'chinelada' }); }
    if (c.stats.kos >= 3 && !c.specials.bolsada) { c.specials.bolsada = true; events.emit('combat:unlock', { special: 'bolsada' }); }
    if (Math.random() < 0.35 && combat) combat.addWeapon(['pa', 'bengala', 'guarda-chuva'][Math.floor(Math.random() * 3)]);
  });
  events.on('combat:blocked', () => {
    const c = SAVE.combat;
    c.stats.blocked++;
    if (c.stats.blocked >= 3 && !c.specials.abraco) { c.specials.abraco = true; events.emit('combat:unlock', { special: 'abraco' }); }
  });
  window.addEventListener('beforeunload', persistSave);
  setInterval(persistSave, 30000);
  if (spawnView) {
    const fx = Math.sin(carState.heading), fz = -Math.cos(carState.heading);
    camPos.set(carState.x - fx * 8.0 - MIRANTE.ux * 2.5, heightAt(carState.x, carState.z) + 3.4, carState.z - fz * 8.0 - MIRANTE.uz * 2.5);
  } else {
    const fx = Math.sin(carState.heading), fz = -Math.cos(carState.heading);
    camPos.set(carState.x - fx * 9.5, terrainHeight(carState.x - fx * 9.5, carState.z - fz * 9.5) + 4.2, carState.z - fz * 9.5);
  }

  if (playerState) {
    const fx0 = Math.sin(carState.heading), fz0 = -Math.cos(carState.heading);
    camYaw = Math.atan2(-fx0, -fz0); // câmera atrás do jogador, no eixo do carro (carro fica à esquerda no quadro)
  }
  registerFootOrbit();
  canvas.addEventListener('wheel', (e) => {
    if (controlMode !== 'foot') return;
    const min = photoMode ? 1.1 : 2.2;
    footCamDist = THREE.MathUtils.clamp(footCamDist + Math.sign(e.deltaY) * 0.6, min, 9);
  }, { passive: true });

  stats = new Stats();
  stats.showPanel = 0;
  stats.dom.style.cssText = 'position:fixed;left:16px;top:190px;z-index:12;';
  stats.dom.style.display = 'none'; // HUD limpo: contador de FPS fora da tela

  if (!new URLSearchParams(location.search).has('sempos')) try {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const gtao = new GTAOPass(scene, camera, { width: Math.floor(window.innerWidth / 2), height: Math.floor(window.innerHeight / 2) });
    gtao.blendIntensity = 0.55;
    gtaoPass = gtao;
    composer.addPass(gtao);
    bloomPass = new UnrealBloomPass(new THREE.Vector2(Math.floor(window.innerWidth / 2), Math.floor(window.innerHeight / 2)), 0.10, 0.5, 0.95);
    composer.addPass(bloomPass);
    // correção de cor: saturação leve + sombras úmidas esverdeadas (verde da serra)
    const grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'uniform sampler2D tDiffuse; varying vec2 vUv;',
        'void main(){',
        ' vec4 c = texture2D(tDiffuse, vUv);',
        ' float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));',
        ' c.rgb = mix(vec3(lum), c.rgb, 1.12);',
        ' c.rgb = mix(c.rgb, c.rgb * vec3(0.94, 1.06, 0.99), (1.0 - lum) * 0.35);',
        ' gl_FragColor = c;',
        '}',
      ].join('\n'),
    });
    composer.addPass(grade);
    composer.addPass(new OutputPass());
    console.log('[pos] EffectComposer + GTAO + bloom ativos');
    applyPostLevel(postLevel);
    applyPreset('medio', false);
  } catch (e) {
    console.warn('[pos] pos-processamento indisponivel, render direto', e);
    composer = null;
    postLevel = -1;
  }
  // shaders de TODOS os níveis prontos antes de liberar o jogo (sem freeze ao ligar o pós)
  loadingEl.textContent = 'Compilando shaders…';
  loadingEl.style.display = 'block';
  bootMark('antes da pré-compilação de shaders');
  await precompileShaders();
  bootMark('shaders pré-compilados');
  gameReady = true;
  // Background DEPOIS da liberação: kit BK (Draco), props do Mirante e avatar
  // Rocketbox (parse de FBX) disputavam CPU com o boot; etiquetas e mata idem.
  loadCityKit().catch(() => null);
  loadCityKit().then(() => {
    createTreeImeshes();
    refreshTreeInstances();
    const bk = makeCityKitCarMesh();
    if (!bk) return;
    for (const child of [...car.group.children]) {
      car.group.remove(child);
      child.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      });
    }
    for (const child of [...bk.group.children]) car.group.add(child);
    car.wheels = [];
    if (trafficManager) {
      for (const tc of trafficManager.cars) {
        const bk2 = makeCityKitCarMesh();
        if (!bk2) break;
        const old = tc.mesh.group;
        bk2.group.position.copy(old.position);
        bk2.group.rotation.copy(old.rotation);
        trafficManager.scene.remove(old);
        trafficManager.scene.add(bk2.group);
        tc.mesh = bk2;
      }
    }
  }).catch(() => {});
  loadBlendkitProps(scene, { x: carState.x, z: carState.z, heading: carState.heading, heightAt })
    .then((n) => { if (n) console.log(`[blendkit] ${n} props no Mirante`); })
    .catch(() => {});
  loadRocketboxForPlayer(SAVE.player.appearance.rocketbox)
    .then((ok) => { if (!ok) tryUpgradeAvatar(); })
    .catch(() => tryUpgradeAvatar());
  setTimeout(() => {
    buildLocalityLabels(localitiesJson.features || []);
    buildMiranteForest();
  }, 500);
  // resto da pré-compilação (bloom + variantes diretas) em background, render minúsculo:
  // sai do tempo de tela de loading sem perder o "sem freeze ao ligar o pós" —
  // quem clicar em Alto nos 2 primeiros segundos ainda pode notar um engasgo único.
  setTimeout(async () => {
    try {
      if (composer) {
        composer.renderToScreen = false; // compila GTAO/bloom sem apresentar frame minúsculo
        applyPostLevel(2);
        composer.setSize(160, 90);
        composer.render();
        composer.renderToScreen = true;
      }
      try { renderer.compile(scene, camera); } catch { /* best-effort: falha aqui não pode travar o boot */ }
    } catch { /* best-effort: falha aqui não pode travar o boot */ }
    applyPostLevel(postLevel); // restaura tamanho cheio e enable dos passes
    bootMark('GTAO/bloom/direto pré-compilados (background)');
  }, 300);
  bootMark('backgrounds disparados');

  loadingEl.style.display = 'none';
  console.log(`[protótipo v3] streaming: ${loadedChunks.size} blocos carregados`);
  window.__terelife = {
    events, gameState, SAVE, gameClock, persistSave, scene,
    get controlMode() { return controlMode; },
    get playerState() { return playerState; },
    get physics() { return physics; },
    get npcManager() { return npcManager; },
    get combat() { return combat; },
    get trafficManager() { return trafficManager; },
    get pedManager() { return pedManager; },
    get caramelo() { return caramelo; },
    get storefrontManager() { return storefrontManager; },
    get glbAvatar() { return glbAvatar; },
    get photoMode() { return photoMode; },
    get selfieMode() { return selfieMode; },
    get footCamDist() { return footCamDist; },
    get postLevel() { return postLevel; },
    get input() { return input; },
    get M01() { return M01; },
    get DIALOGS() { return DIALOGS; },
    get minimap() { return minimap; },
    get integratedGPU() { return integratedGPU; },
    get autoPresetCap() { return autoPresetCap; },
    get gpuRendererStr() { return gpuRendererStr; },
    get qualityPreset() { return qualityPreset; },
    get loadedChunks() { return loadedChunks; },
    get treeImeshes() { return treeImeshes; },
    get rocketboxRig() { return rocketboxRig; },
    get pedTemplates() { return pedTemplates; },
    get charSelectOpen() { return charSelectOpen; },
    camera, rebuildAvatar, toggleAvatarPanel, togglePhotoMode, makeCityKitCarMesh, getCityKit,
    openCharSelect, closeCharSelect, loadRocketboxForPlayer, teleportToLocality, findSnackTarget, missionSetStage, mergeGeometries,
  };
}

init().catch((err) => {
  loadingEl.textContent = 'Erro ao carregar os dados. Sirva a pasta web com um servidor local (ver README) e recarregue.';
  console.error(err);
});

// --- Input ------------------------------------------------------------------
// Estado de teclas e bindings vivem em src/core/input.js; aqui fica a lógica.
input.onKeyDown((e) => {
  if (input.actionDown('forward') || input.actionDown('back') || input.actionDown('left') || input.actionDown('right')) {
    spawnView = false;
    const popup = document.getElementById('place-popup');
    if (popup) popup.style.display = 'none';
  }
  if (input.actionFor(e.code, 'respawn') && carState && car) {
    const spawn = findSpawn();
    carState = { x: spawn.x, z: spawn.z, heading: spawn.heading, speed: 0, steer: 0 };
    if (playerState) {
      const fx0 = Math.sin(spawn.heading), fz0 = -Math.cos(spawn.heading);
      playerState.x = spawn.x - fx0 * 3.0;
      playerState.z = spawn.z - fz0 * 3.0;
      playerState.y = terrainHeight(playerState.x, playerState.z);
      playerState.vy = 0; playerState.vel = 0; playerState.steer = 0;
      playerState.heading = Math.atan2(-fx0, -fz0);
    }
    controlMode = 'foot';
    if (player) player.group.visible = true;
    spawnView = true;
  }
  if (input.actionFor(e.code, 'camera') && controlMode === 'car') cameraMode = (cameraMode + 1) % 3;
  if (input.actionFor(e.code, 'camera') && controlMode === 'foot' && playerState) playerState.crouch = !playerState.crouch;
  if (input.actionFor(e.code, 'toggleVehicle')) toggleVehicle();
  if (input.actionFor(e.code, 'interact') && controlMode === 'foot') interactNearest();
  if (input.actionFor(e.code, 'kick') && controlMode === 'foot' && combat) combat.kick();
  if (input.actionFor(e.code, 'dodge') && controlMode === 'foot') dodgeQueued = true;
  if (input.actionFor(e.code, 'lock')) {
    e.preventDefault();
    if (controlMode === 'foot' && combat) combat.toggleLock();
  }
  if (controlMode === 'foot' && combat) {
    if (input.actionFor(e.code, 'special1')) combat.specialPastelada();
    if (input.actionFor(e.code, 'special2')) combat.specialChinelada();
    if (input.actionFor(e.code, 'special3')) combat.specialBolsada();
    if (input.actionFor(e.code, 'special4')) combat.specialAbraco();
    if (input.actionFor(e.code, 'cycleWeapon')) combat.cycleWeapon();
  }
  if (input.actionFor(e.code, 'sniff') && controlMode === 'foot') carameloSniff();
  if (input.actionFor(e.code, 'distract') && controlMode === 'foot') carameloDistract();
  if (input.actionFor(e.code, 'bark') && controlMode === 'foot') carameloBark();
  if (input.actionFor(e.code, 'followDog') && caramelo) caramelo.toggleFollow();
  const tag = e.target?.tagName;
  const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
  if (!typing) {
    if (input.actionFor(e.code, 'avatarPanel')) toggleAvatarPanel();
    if (input.actionFor(e.code, 'photo')) togglePhotoMode();
    if (input.actionFor(e.code, 'selfie') && controlMode === 'foot' && !charSelectOpen) {
      selfieMode = !selfieMode;
      events.emit('camera:selfie', { on: selfieMode });
    }
    if (input.actionFor(e.code, 'charSelect') && controlMode === 'foot' && !charSelectOpen) openCharSelect();
    if (input.actionFor(e.code, 'diag')) { e.preventDefault(); toggleDiag(); }
    if (input.actionFor(e.code, 'closeUi') && charSelectOpen) closeCharSelect(false);
  }
});
input.attach();
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (composer) composer.setSize(window.innerWidth, window.innerHeight);
  if (gtaoPass) gtaoPass.setSize(Math.floor(window.innerWidth / 2), Math.floor(window.innerHeight / 2));
});

// --- Loop principal ---------------------------------------------------------
const streetEl = document.getElementById('street-name');
const speedEl = document.getElementById('speed-value');
const speedPanelEl = document.getElementById('hud-speed');
const interactPromptEl = document.getElementById('interact-prompt');
const objectiveEl = document.getElementById('objective-line');
const vitalBarsEl = document.getElementById('vital-bars');
const vidaBarEl = document.getElementById('vida-bar');
const staminaBarEl = document.getElementById('stamina-bar');
const weaponLineEl = document.getElementById('weapon-line');
// nomes de armas: fonte única em combat.js (WEAPON_INFO)
const clock = new THREE.Clock();
let streetTimer = 0, minimapTimer = 0;
const camPos = new THREE.Vector3(0, 6, 12);

function step(dt) {
  gameClock.update(dt);
  if (controlMode === 'car') stepCar(dt);
  else stepFoot(dt);
  stepCommon(dt);
}

function stepCar(dt) {
  if (gameState.is('menu') || gameState.is('dialogo')) {
    focusX = carState.x; focusZ = carState.z; focusHeading = carState.heading;
    return;
  }
  const throttle = (input.actionDown('forward') ? 1 : 0) - (input.actionDown('back') ? 1 : 0);
  const steerIn = (input.actionDown('left') ? 1 : 0) - (input.actionDown('right') ? 1 : 0);
  const handbrake = input.actionDown('handbrake');

  if (throttle > 0) carState.speed += 11 * dt * (1 - Math.max(0, carState.speed) / 46);
  else if (throttle < 0) carState.speed += (carState.speed > 0.5 ? -16 : -6) * dt;
  carState.speed -= carState.speed * (handbrake ? 1.6 : 0.35) * dt;
  carState.speed = THREE.MathUtils.clamp(carState.speed, -11, 44);
  if (Math.abs(carState.speed) < 0.05 && throttle === 0) carState.speed = 0;

  // ângulo de roda bem menor em velocidade + teto de guinada: antes o yaw/subia
  // com a velocidade (~3,5 rad/s a 44 m/s) e o carro saía da pista pro barranco num toque
  const maxSteer = 0.55 / (1 + Math.abs(carState.speed) * 0.14);
  carState.steer += (steerIn * maxSteer - carState.steer) * Math.min(1, dt * (steerIn ? 9 : 12));
  if (Math.abs(carState.speed) > 0.05) {
    let yaw = (carState.speed / 2.8) * Math.tan(carState.steer); // steer>0 = esquerda
    const maxYaw = 1.9 / (1 + Math.abs(carState.speed) * 0.07);
    yaw = THREE.MathUtils.clamp(yaw, -maxYaw, maxYaw);
    carState.heading -= yaw * dt;
    if (steerIn === 0) {
      // roda solta perto da via: alinhamento suave à direção da rua — o carro
      // acompanha a curva da BR (1,4/s) em vez de ir reto pro barranco
      const near = closestRoad(carState.x, carState.z);
      if (near && near.dist < (near.seg.width || 6) / 2 + 3) {
        const roadH = Math.atan2(near.seg.bx - near.seg.ax, -(near.seg.bz - near.seg.az));
        let err = roadH - carState.heading;
        while (err > Math.PI) err -= 2 * Math.PI;
        while (err < -Math.PI) err += 2 * Math.PI;
        if (Math.abs(err) > Math.PI / 2) err += err > 0 ? -Math.PI : Math.PI; // mão dupla: vale o outro sentido
        carState.heading += err * Math.min(1, dt * 1.4) * Math.min(1, Math.abs(carState.speed) / 6);
      }
    }
  }

  const fx = Math.sin(carState.heading), fz = -Math.cos(carState.heading);
  carState.x += fx * carState.speed * dt;
  carState.z += fz * carState.speed * dt;
  carState.x = THREE.MathUtils.clamp(carState.x, -16000, 16000);
  carState.z = THREE.MathUtils.clamp(carState.z, -16000, 16000);
  focusX = carState.x; focusZ = carState.z; focusHeading = carState.heading;

  const carY = roadHeightAt(carState.x, carState.z);
  const hF = roadHeightAt(carState.x + fx * 1.45, carState.z + fz * 1.45);
  const hB = roadHeightAt(carState.x - fx * 1.45, carState.z - fz * 1.45);
  car.group.position.set(carState.x, carY, carState.z);
  car.group.rotation.y = -carState.heading;
  car.group.rotation.x = Math.atan2(hF - hB, 2.9);
  for (const w of car.wheels) {
    if (w.front) w.pivot.rotation.y = carState.steer;
    w.spinner.rotation.x += (carState.speed / 0.34) * dt;
  }
  syncCarBody();

  let lookX = carState.x + fx * 5, lookY = carY + 1.1, lookZ = carState.z + fz * 5;
  let desired, camRate = cameraMode === 2 ? 3 : 6;
  if (spawnView && cameraMode === 0) {
    // cartão de visita: atrás do carro no terraço, olhando pro vale com ele no quadro.
    // Ao acelerar, ela volta sozinha pra perseguição.
    desired = new THREE.Vector3(carState.x - fx * 8.0 - MIRANTE.ux * 2.5, carY + 3.4, carState.z - fz * 8.0 - MIRANTE.uz * 2.5);
    lookX = carState.x + fx * 55 + MIRANTE.ux * 10;
    lookZ = carState.z + fz * 55 + MIRANTE.uz * 10;
    lookY = carY - 12;
    camRate = 2.2;
  } else {
    const dist = cameraMode === 0 ? 9.5 : cameraMode === 1 ? 17 : 7;
    const hgt = cameraMode === 2 ? 26 : 4.2;
    desired = new THREE.Vector3(carState.x - fx * dist, carY + hgt, carState.z - fz * dist);
    desired.y = Math.max(desired.y, terrainHeight(desired.x, desired.z) + 2.0); // câmera nunca enterra na encosta
    { // encosta convexa entre carro e câmera: encurta até sair do terreno
      const startY = carY + 1.2;
      for (let s = 1; s <= 10; s++) {
        const t = s / 10;
        const px = lerp(carState.x, desired.x, t), pz = lerp(carState.z, desired.z, t);
        const py = lerp(startY, desired.y, t);
        if (py < terrainHeight(px, pz) + 1.5) {
          const tt = Math.max(0.15, t - 0.1);
          desired.x = lerp(carState.x, desired.x, tt);
          desired.z = lerp(carState.z, desired.z, tt);
          desired.y = lerp(startY, desired.y, tt);
          break;
        }
      }
    }
  }
  {
    const fr = cameraTreeFraction(carState.x, carY + 1.2, carState.z, desired.x, desired.y, desired.z);
    if (fr < 1) desired.set(carState.x + (desired.x - carState.x) * fr, (carY + 1.2) + (desired.y - (carY + 1.2)) * fr, carState.z + (desired.z - carState.z) * fr);
    const ddx = desired.x - carState.x, ddy = desired.y - (carY + 1.2), ddz = desired.z - carState.z;
    const dLen = Math.hypot(ddx, ddy, ddz);
    if (dLen < 2.5 && dLen > 1e-4) desired.set(carState.x + ddx * (2.5 / dLen), (carY + 1.2) + ddy * (2.5 / dLen), carState.z + ddz * (2.5 / dLen));
  }
  camPos.lerp(desired, 1 - Math.exp(-dt * camRate));
  camera.position.copy(camPos);
  camera.lookAt(lookX, lookY, lookZ);

  sun.position.set(carState.x + SUN_DIR.x * 1500, SUN_DIR.y * 1500, carState.z + SUN_DIR.z * 1500);
  sun.target.position.set(carState.x, 0, carState.z);
  sun.target.updateMatrixWorld();

  for (const c of clouds) { c.position.x += dt * 3; if (c.position.x > 9000) c.position.x = -9000; }
  waterTex.offset.y -= dt * 0.02;

}

function buildWeaponMesh(type) {
  const g = new THREE.Group();
  const mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 });
  const add = (geo, m, x, y, z) => {
    const mm = new THREE.Mesh(geo, m);
    mm.position.set(x, y, z);
    mm.castShadow = true;
    g.add(mm);
    return mm;
  };
  if (type === 'baguete') {
    const m = add(new THREE.CylinderGeometry(0.045, 0.055, 0.55, 8), mat(0xd9a066), 0, 0, -0.2);
    m.rotation.x = Math.PI / 2;
  } else if (type === 'pa') {
    const h = add(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 8), mat(0x8a6a4a), 0, 0, -0.25);
    h.rotation.x = Math.PI / 2;
    add(new THREE.BoxGeometry(0.22, 0.02, 0.3), mat(0x9aa0a3), 0, 0, -0.68);
  } else if (type === 'bengala') {
    add(new THREE.CylinderGeometry(0.025, 0.025, 0.75, 8), mat(0x6b4a2f), 0, -0.1, -0.15);
    const hook = add(new THREE.TorusGeometry(0.11, 0.025, 8, 12, Math.PI), mat(0x6b4a2f), 0, 0.28, -0.15);
    hook.rotation.z = Math.PI;
  } else if (type === 'guarda-chuva') {
    const s = add(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 8), mat(0x333340), 0, 0, -0.2);
    s.rotation.x = Math.PI / 2;
    add(new THREE.ConeGeometry(0.42, 0.22, 10), mat(0x3a86ff), 0, 0.06, -0.55);
  }
  return g;
}

function refreshWeaponMesh() {
  if (!weaponMount || !combat) return;
  while (weaponMount.children.length) {
    const c = weaponMount.children[0];
    weaponMount.remove(c);
    c.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }
  const w = combat.equipped();
  if (w) weaponMount.add(buildWeaponMesh(w.type));
}

function disposeObject(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    }
  });
}

function attachWeaponMount() {
  if (!weaponMount || !player) return;
  const u = (SAVE.player.appearance.altura || 1.75) / 1.75;
  weaponMount.position.set(0, -0.60 * u, -0.05);
  player.armR.add(weaponMount);
}

// Reconstrói o avatar procedural a partir do SAVE (ou ajusta morphs/escala do .glb).
function rebuildAvatar() {
  if (!playerState) return;
  if (rocketboxRig) {
    const app = SAVE.player.appearance;
    const s = rocketboxRig.baseScale;
    rocketboxRig.holder.scale.set(s * (app.build || 1), s * ((app.altura || 1.75) / 1.75), s * (app.build || 1));
    attachWeaponMount();
    refreshWeaponMesh();
    return;
  }
  if (glbAvatar) {
    applyAppearanceMorphs(glbAvatar.root, SAVE.player.appearance);
    const app = SAVE.player.appearance;
    glbAvatar.root.scale.set(app.build || 1, (app.altura || 1.75) / 1.75, app.build || 1);
    attachWeaponMount();
    refreshWeaponMesh();
    return;
  }
  if (player) {
    scene.remove(player.group);
    if (!player.rocketboxId) disposeObject(player.group); // clone Rocketbox compartilha o cache
  }
  player = buildPlayerMesh(SAVE.player.appearance);
  scene.add(player.group);
  player.group.position.set(playerState.x, playerState.y, playerState.z);
  player.group.rotation.y = playerState.heading;
  attachWeaponMount();
  refreshWeaponMesh();
  events.emit('avatar:changed', { appearance: SAVE.player.appearance });
}

function toCssColor(v, fallback) {
  if (typeof v === 'string' && v.startsWith('#')) return v;
  if (typeof v === 'number') return `#${v.toString(16).padStart(6, '0')}`;
  return fallback;
}

// Painel de personalização do avatar (tecla O) — sliders/seletores dos slots do SAVE.
function initAvatarPanel() {
  const $ = (id) => document.getElementById(id);
  const panel = $('avatar-panel');
  if (!panel) return;
  const app = SAVE.player.appearance;
  const alturaEl = $('av-altura'), buildEl = $('av-build');
  alturaEl.value = app.altura || 1.75;
  buildEl.value = app.build || 1.0;
  $('av-altura-val').textContent = `${Number(alturaEl.value).toFixed(2)} m`;
  $('av-build-val').textContent = `${Number(buildEl.value).toFixed(2)}`;
  $('av-pele').value = toCssColor(app.pele, '#c68850');
  $('av-cabelo').value = app.cabeloEstilo || 'curto';
  $('av-cabelo-cor').value = toCssColor(app.cabeloCor, '#2b211c');
  $('av-camisa').value = toCssColor(app.camisa ?? app.tronco, '#2a9d8f');
  $('av-calca').value = toCssColor(app.calca ?? app.pernas, '#2b3a55');
  $('av-sapato').value = toCssColor(app.sapato ?? app.pes, '#222222');

  let rebuildTimer = null;
  const collect = () => {
    const a = SAVE.player.appearance;
    a.altura = parseFloat(alturaEl.value);
    a.build = parseFloat(buildEl.value);
    a.pele = $('av-pele').value;
    a.cabeloEstilo = $('av-cabelo').value;
    a.cabeloCor = $('av-cabelo-cor').value;
    a.camisa = $('av-camisa').value;
    a.calca = $('av-calca').value;
    a.sapato = $('av-sapato').value;
    a.tronco = a.camisa; a.pernas = a.calca; a.pes = a.sapato; // slots legados
    $('av-altura-val').textContent = `${a.altura.toFixed(2)} m`;
    $('av-build-val').textContent = `${a.build.toFixed(2)}`;
    persistSave();
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(rebuildAvatar, 90);
  };
  for (const id of ['av-altura', 'av-build', 'av-pele', 'av-cabelo', 'av-cabelo-cor', 'av-camisa', 'av-calca', 'av-sapato']) {
    const el = $(id);
    el?.addEventListener('input', collect);
    el?.addEventListener('change', collect);
  }
}

function toggleAvatarPanel() {
  const panel = document.getElementById('avatar-panel');
  if (!panel) return;
  const open = panel.style.display !== 'block';
  panel.style.display = open ? 'block' : 'none';
  if (open && photoMode) togglePhotoMode();
  events.emit('avatar:panel', { open });
}

// Modo foto (tecla P): esconde todo o HUD pra tirar print/Feirinha selfie limpa.
function togglePhotoMode() {
  photoMode = !photoMode;
  document.body.classList.toggle('photo-mode', photoMode);
  if (photoMode) {
    const panel = document.getElementById('avatar-panel');
    if (panel) panel.style.display = 'none';
  }
  events.emit('camera:photo', { on: photoMode });
}

// Troca o avatar procedural pelo .glb do MakeHuman se o manifest existir (GDD 4.13).
async function tryUpgradeAvatar() {
  const loaded = await tryLoadGlbAvatar();
  if (!loaded || !playerState) return;
  if (player) {
    scene.remove(player.group);
    disposeObject(player.group);
  }
  const container = new THREE.Group();
  container.add(loaded.root);
  scene.add(container);
  const app = SAVE.player.appearance;
  const u = (app.altura || 1.75) / 1.75;
  const dummyPivot = (x, y) => {
    const p = new THREE.Group();
    p.position.set(x, y, 0);
    return p;
  };
  const legL = dummyPivot(-0.095 * u, 0.90 * u);
  const legR = dummyPivot(0.095 * u, 0.90 * u);
  const armL = dummyPivot(-0.24 * u, 1.43 * u);
  const armR = dummyPivot(0.24 * u, 1.43 * u);
  player = { group: container, legL, legR, armL, armR, head: dummyPivot(0, 1.55 * u), glb: true };
  container.position.set(playerState.x, playerState.y, playerState.z);
  container.rotation.y = playerState.heading;
  glbAvatar = loaded;
  applyAppearanceMorphs(loaded.root, app);
  attachWeaponMount();
  refreshWeaponMesh();
  if (loaded.clips && loaded.clips.length) {
    avatarMixer = new THREE.AnimationMixer(loaded.root);
    avatarMixer.clipAction(loaded.clips[0]).play();
  }
  events.emit('avatar:glbLoaded', {});
}

// --- Avatar Rocketbox + seletor de personagem (tecla N) ---------------------
async function loadRocketboxForPlayer(id) {
  const entry = ROCKETBOX_AVATARS.find((a) => a.id === id);
  if (!entry || !playerState) return false;
  const token = ++charLoadToken;
  const [model, clips] = await Promise.all([loadRocketboxModel(id), loadRocketboxClips(entry.gender)]);
  if (token !== charLoadToken) return false;
  const app = SAVE.player.appearance;
  if (player) {
    scene.remove(player.group);
    if (!player.rocketboxId) disposeObject(player.group); // clone Rocketbox compartilha geo/textura do cache
  }
  const { holder, baseScale } = normalizeAvatar(model, 1.75);
  const u = (app.altura || 1.75) / 1.75;
  const dummy = (x, y) => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    return g;
  };
  player = {
    group: holder,
    legL: dummy(-0.095 * u, 0.90 * u), legR: dummy(0.095 * u, 0.90 * u),
    armL: dummy(-0.24 * u, 1.43 * u), armR: dummy(0.24 * u, 1.43 * u),
    head: dummy(0, 1.55 * u), rocketboxId: id,
  };
  scene.add(holder);
  holder.position.set(playerState.x, playerState.y, playerState.z);
  holder.rotation.y = playerState.heading;
  glbAvatar = null;
  if (avatarMixer) { avatarMixer.stopAllAction(); avatarMixer = null; }
  rocketboxRig = { rig: new RocketboxRig(model, entry.gender, clips), holder, baseScale, id };
  const alturaF = (app.altura || 1.75) / 1.75;
  holder.scale.set(baseScale * (app.build || 1), baseScale * alturaF, baseScale * (app.build || 1));
  attachWeaponMount();
  refreshWeaponMesh();
  events.emit('avatar:rocketboxLoaded', { id });
  return true;
}

async function loadPedTemplates() {
  const ids = ['Female_Adult_01', 'Female_Adult_02', 'Female_Adult_03', 'Male_Adult_01', 'Male_Adult_02', 'Male_Adult_03'];
  const clips = await loadRocketboxWalkClips();
  for (const pid of ids) {
    try {
      const src = await loadRocketboxModel(pid);
      src.traverse((o) => { if (o.isSkinnedMesh) o.geometry = decimateSkinnedGeometry(o.geometry, 0.045); });
      const entry = ROCKETBOX_AVATARS.find((a) => a.id === pid);
      pedTemplates.push({ src, gender: entry.gender, clips });
    } catch {
      // pedestre segue procedural se o modelo faltar
    }
  }
  events.emit('npc:rocketboxReady', { count: pedTemplates.length });
}

function setCharStatus(t) {
  const el = document.getElementById('cs-status');
  if (el) el.textContent = t;
}

function markSelected(id) {
  document.querySelectorAll('.cs-item').forEach((el) => el.classList.toggle('selected', el.dataset.id === id));
}

async function previewAvatar(id) {
  charPreviewId = id;
  markSelected(id);
  setCharStatus(`Carregando ${id}…`);
  const ok = await loadRocketboxForPlayer(id);
  setCharStatus(ok ? `${id} pronto — ele gira sozinho; confirma abaixo` : `Falha ao carregar ${id}`);
}

function initCharSelect() {
  const grid = document.getElementById('cs-grid');
  if (!grid) return;
  for (const av of ROCKETBOX_AVATARS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cs-item';
    b.dataset.id = av.id;
    const img = document.createElement('img');
    img.alt = av.label;
    img.src = `./assets/rocketbox/${av.id}/${av.id}_thumb.jpg`;
    const span = document.createElement('span');
    span.textContent = av.label;
    b.append(img, span);
    b.addEventListener('click', () => previewAvatar(av.id));
    grid.appendChild(b);
  }
  document.getElementById('cs-confirm')?.addEventListener('click', () => closeCharSelect(true));
  document.getElementById('cs-cancel')?.addEventListener('click', () => closeCharSelect(false));
  document.getElementById('av-trocar')?.addEventListener('click', () => openCharSelect());
}

function openCharSelect() {
  if (!playerState || controlMode !== 'foot' || charSelectOpen) return;
  charSelectOpen = true;
  if (photoMode) togglePhotoMode();
  selfieMode = false;
  const el = document.getElementById('char-select');
  if (el) el.style.display = 'flex';
  gameState.set('menu');
  playerState.vy = 0; playerState.vel = 0; playerState.steer = 0;
  playerState.y = terrainHeight(playerState.x, playerState.z);
  previewYaw = playerState.heading;
  // palco um pouco atrás do jogador, longe do carro (a câmera orbita a 3,1 m)
  let px = 0, pz = 1;
  if (carState) {
    px = playerState.x - carState.x; pz = playerState.z - carState.z;
    const pl = Math.hypot(px, pz) || 1;
    px /= pl; pz /= pl;
  }
  previewX = playerState.x + px * 4;
  previewZ = playerState.z + pz * 4;
  previewY = terrainHeight(previewX, previewZ);
  previewAvatar(SAVE.player.appearance.rocketbox || ROCKETBOX_AVATARS[0].id);
  events.emit('avatar:selectOpen', {});
}

function closeCharSelect(confirm) {
  if (!charSelectOpen) return;
  charSelectOpen = false;
  const el = document.getElementById('char-select');
  if (el) el.style.display = 'none';
  gameState.set('explorando');
  if (confirm && charPreviewId) {
    SAVE.player.appearance.rocketbox = charPreviewId;
    persistSave();
    events.emit('avatar:selected', { id: charPreviewId });
  } else {
    const confirmed = SAVE.player.appearance.rocketbox;
    if (confirmed && confirmed !== charPreviewId) loadRocketboxForPlayer(confirmed).catch(() => {});
    else if (!confirmed) { rocketboxRig = null; rebuildAvatar(); }
  }
}

// --- Painel de diagnóstico (F3) ---------------------------------------------
function toggleDiag() {
  diagOpen = !diagOpen;
  const el = document.getElementById('diag-panel');
  if (!el) return;
  el.style.display = diagOpen ? 'block' : 'none';
  if (diagOpen) {
    updateDiagPanel();
    diagTimer = setInterval(updateDiagPanel, 250);
  } else if (diagTimer) {
    clearInterval(diagTimer);
    diagTimer = null;
  }
}
function updateDiagPanel() {
  const el = document.getElementById('diag-stats');
  if (!el) return;
  const info = renderer.info;
  const heap = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1;
  el.textContent =
    `${Math.round(lastFps)} FPS · ${(1000 / Math.max(1, lastFps)).toFixed(1)} ms/quadro · pós ${postLevel} · ${qualityPreset} (auto≤${autoPresetCap}) · res ${resScale.toFixed(2)} · DPR ${renderer.getPixelRatio().toFixed(2)}\n` +
    `draw calls ${info.render.calls} · tris ${(info.render.triangles / 1000).toFixed(0)}k · geom ${info.memory.geometries} · tex ${info.memory.textures}\n` +
    `heap JS ${heap} MB · blocos ${loadedChunks.size} · NPC ${npcManager?.npcs.length ?? '-'} · ped ${pedManager?.walkers.length ?? '-'} · tráfego ${trafficManager?.cars.length ?? '-'}\n` +
    `montagem de bloco: pior fatia contínua ${worstSliceMs} ms (${worstSliceStage})`;
  document.querySelectorAll('#diag-panel [data-diag]').forEach((b) => {
    const k = b.dataset.diag;
    const on = k === 'post' ? postLevel >= 0 : k === 'gtao' ? !!gtaoPass?.enabled : k === 'bloom' ? !!bloomPass?.enabled : k === 'shadow' ? sun.castShadow : diagTraffic;
    b.classList.toggle('off', !on);
    b.textContent = `${b.dataset.label || b.dataset.diag} ${on ? 'ON' : 'OFF'}`;
  });
}
function initDiagPanel() {
  document.querySelectorAll('#diag-panel [data-diag]').forEach((b) => {
    b.dataset.label = b.textContent;
    b.addEventListener('click', () => {
      const k = b.dataset.diag;
      if (k === 'post') applyPostLevel(postLevel >= 0 ? -1 : 1);
      else if (k === 'gtao' && gtaoPass) gtaoPass.enabled = !gtaoPass.enabled;
      else if (k === 'bloom' && bloomPass) bloomPass.enabled = !bloomPass.enabled;
      else if (k === 'shadow') sun.castShadow = !sun.castShadow;
      else if (k === 'traffic') diagTraffic = !diagTraffic;
      updateDiagPanel();
    });
  });
  document.querySelectorAll('#diag-panel [data-preset]').forEach((b) => {
    b.addEventListener('click', () => {
      const p = b.dataset.preset;
      if (p === 'auto') { presetManual = false; applyPreset(qualityPreset, false); }
      else applyPreset(p, true);
      updateDiagPanel();
    });
  });
  document.querySelectorAll('#diag-panel [data-spawn]').forEach((b) => {
    b.addEventListener('click', () => teleportToLocality(b.dataset.spawn));
  });
  // consumidor real do barramento: o painel reflete troca de nível de pós na hora
  events.on('pos:quality', () => { if (diagOpen) updateDiagPanel(); });
}

// --- Dados externos (data/*.json, GDD 4.6/7.2) ------------------------------
// Fonte de tuning: config.json (presets/larguras/spawn), missions/mission01.json
// (etapas/textos/distâncias) e dialogs/pt-br.json (textos de HUD). Os defaults
// embutidos abaixo são SÓ fallback se o fetch falhar — editar o JSON afina o jogo.
const DEFAULT_MISSION01 = {
  id: 'm01',
  stages: [
    { stage: 0, catchDistance: 1.8, text: 'Missão 01 · Pegue o Caramelo — ele fugiu com a linguiça!', textWithDistance: 'Missão 01 · Pegue o Caramelo — ele fugiu com a linguiça! ({dist} m)' },
    { stage: 1, timeLimit: 20, fiscalSpeed: 5.2, catchDistance: 1.8, resetDistance: 16, winDistance: 35, loseTime: 3, text: 'Missão 01 · Despiste o Fiscal Rogério — {seconds} s' },
    { stage: 2, snackMaxDistance: 300, snackIdealDistance: 200, snackMinDistance: 60, arrivalDistance: 6, targetName: 'a barraca de pastel', text: 'Missão 01 · Vá até {name} ({dist} m)', textNoDistance: 'Missão 01 · Vá até {name}' },
    { stage: 3, duration: 3, text: 'Missão 01 · Dividindo o salgado com o Caramelo…' },
  ],
  complete: { affinity: 30, money: 50, text: 'Missão completa! {name} é seu companheiro · +R$ 50' },
};
let M01 = DEFAULT_MISSION01;
let DIALOGS = {
  namePanel: { title: 'O CACHORRO TE ADOTOU', prompt: 'Ele agora é seu companheiro. Dê um nome a ele:', placeholder: 'Caramelo', defaultName: 'Caramelo', confirmButton: 'Confirmar nome' },
  hud: { weaponHandsEmpty: 'mãos vazias' },
};
const fmt = (tpl, vars) => String(tpl).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
function applyGameConfig(cfg) {
  if (cfg.presets) for (const k of Object.keys(cfg.presets)) if (PRESETS[k]) Object.assign(PRESETS[k], cfg.presets[k]);
  if (cfg.roadWidths) Object.assign(ROAD_WIDTH, cfg.roadWidths);
  if (cfg.spawn) Object.assign(SPAWN, cfg.spawn);
  if (cfg.miranteRect) Object.assign(MIRANTE_RECT, cfg.miranteRect);
  console.log('[config] data/config.json aplicado');
}
function mergeMission01(loaded) {
  return {
    ...DEFAULT_MISSION01, ...loaded,
    stages: DEFAULT_MISSION01.stages.map((s, i) => ({ ...s, ...(loaded.stages?.[i] || {}) })),
    complete: { ...DEFAULT_MISSION01.complete, ...(loaded.complete || {}) },
  };
}
function applyDialogTexts() {
  const t = DIALOGS.namePanel;
  const titleEl = document.querySelector('#mission-name-panel .mn-title');
  if (titleEl) titleEl.textContent = t.title;
  const promptEl = document.querySelector('#mission-name-panel p');
  if (promptEl) promptEl.textContent = t.prompt;
  const inp = document.getElementById('mn-input');
  if (inp) inp.placeholder = t.placeholder;
  const btn = document.getElementById('mn-confirm');
  if (btn) btn.textContent = t.confirmButton;
}
async function loadGameData() {
  const fetchJson = (url) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [cfg, m01, dlg] = await Promise.all([
    fetchJson('./data/config.json'),
    fetchJson('./data/missions/mission01.json'),
    fetchJson('./data/dialogs/pt-br.json'),
  ]);
  if (cfg) applyGameConfig(cfg);
  if (m01) M01 = mergeMission01(m01);
  if (dlg?.namePanel) DIALOGS.namePanel = { ...DIALOGS.namePanel, ...dlg.namePanel };
  if (dlg?.hud) DIALOGS.hud = { ...DIALOGS.hud, ...dlg.hud };
  applyDialogTexts();
}

// --- Missão 01 "O Sócio de Quatro Patas" (tutorial) -------------------------
let mission = null;
let pastelCart = null; // carrinho da barraca de pastel da M01 (posicionado no alvo do estágio 2)
let missionNameOpen = false;
let teleporting = false;
let fiscal = null;
let objectiveTimer = 0;

function missionTargetPos() {
  if (!mission || mission.stage >= 4) return null;
  if (mission.stage === 0) return caramelo ? { x: caramelo.state.x, z: caramelo.state.z } : null;
  if (mission.stage === 1) return fiscal ? { x: fiscal.x, z: fiscal.z } : null;
  if (mission.stage === 2) return mission.target || null;
  return playerState ? { x: playerState.x, z: playerState.z } : null;
}

// Barraca de pastel da M01: carrinho do kit quando disponível, procedural senão.
function makePastelCart() {
  const group = new THREE.Group();
  const kit = getCityKit()?.foodCart;
  if (kit?.parts?.length) {
    for (const p of kit.parts) {
      const m = new THREE.Mesh(p.geometry, p.material);
      m.castShadow = true;
      group.add(m);
    }
    return group;
  }
  const add = (geo, mat, x, y, z, rx = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true;
    group.add(m); return m;
  };
  const steel = new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 0.6, roughness: 0.45 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a6844, roughness: 0.9 });
  const red = new THREE.MeshStandardMaterial({ color: 0xb8322a, roughness: 0.75 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.9 });
  add(new THREE.BoxGeometry(2.0, 1.0, 1.0), steel, 0, 0.75, 0); // corpo do carrinho
  add(new THREE.BoxGeometry(2.1, 0.06, 1.15), wood, 0, 1.28, 0); // bancada
  for (const sx of [-0.95, 0.95]) for (const sz of [-0.55, 0.55]) {
    add(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 6), steel, sx, 1.95, sz);
  }
  add(new THREE.BoxGeometry(2.3, 0.05, 1.5), red, 0, 2.68, 0, -0.18); // toldo
  for (const sx of [-0.8, 0.8]) {
    const w = add(new THREE.CylinderGeometry(0.26, 0.26, 0.09, 10), dark, sx, 0.26, 0.55);
    w.rotation.z = Math.PI / 2;
  }
  const sc = document.createElement('canvas'); sc.width = 512; sc.height = 128;
  const sctx = sc.getContext('2d');
  sctx.fillStyle = '#b8322a'; sctx.fillRect(0, 0, 512, 128);
  sctx.fillStyle = '#fff3d6'; sctx.font = 'bold 84px Arial'; sctx.textAlign = 'center'; sctx.textBaseline = 'middle';
  sctx.fillText('PASTEL', 256, 66);
  const signTex = new THREE.CanvasTexture(sc);
  signTex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.45), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.85 }));
  sign.position.set(0, 1.62, 0.62);
  group.add(sign);
  return group;
}

function ensurePastelCart() {
  if (!pastelCart) {
    pastelCart = makePastelCart();
    pastelCart.visible = false;
    scene.add(pastelCart);
  }
  return pastelCart;
}

// Alvo do estágio 2: a barraca de pastel na faixa de distância do M01 (estágio 2),
// na calçada da via carregada mais perto do ideal. TETO DURO no snackMaxDistance:
// a versão anterior varria todos os blocos carregados sem teto no retorno
// final — do Centro, o "melhor" restaurante carregado era o do Mirante, a 6 km.
function findSnackTarget() {
  const S2 = M01.stages[2];
  const px = playerState.x, pz = playerState.z;
  const pool = nearSegPool(px, pz);
  const stride = Math.max(1, Math.floor(pool.length / 6000));
  let best = null, bestScore = Infinity;
  const consider = (x, z, yaw) => {
    const d = Math.hypot(x - px, z - pz);
    if (d < S2.snackMinDistance || d > S2.snackMaxDistance) return;
    const score = Math.abs(d - S2.snackIdealDistance);
    if (score < bestScore) { bestScore = score; best = { x, z, yaw }; }
  };
  for (let pi = 0; pi < pool.length; pi += stride) {
    const seg = pool[pi];
    if (!seg.width || seg.len < 4) continue;
    const dx = (seg.bx - seg.ax) / seg.len, dz = (seg.bz - seg.az) / seg.len;
    const yaw = Math.atan2(-dx, -dz);
    const off = seg.width / 2 + 2.2;
    const n = Math.max(1, Math.floor(seg.len / 8));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const bx = lerp(seg.ax, seg.bx, t), bz = lerp(seg.az, seg.bz, t);
      consider(bx - dz * off, bz + dx * off, yaw);
      consider(bx + dz * off, bz - dx * off, yaw);
    }
  }
  if (!best) { // sem via no raio: distância ideal à frente do jogador (dentro do teto por construção)
    const fx = Math.sin(playerState.heading), fz = -Math.cos(playerState.heading);
    best = { x: px + fx * S2.snackIdealDistance, z: pz + fz * S2.snackIdealDistance, yaw: playerState.heading };
  }
  const cart = ensurePastelCart();
  cart.position.set(best.x, terrainHeight(best.x, best.z), best.z);
  cart.rotation.y = best.yaw + Math.PI / 2;
  cart.visible = true;
  return { x: best.x, z: best.z, name: S2.targetName };
}

function spawnFiscal() {
  removeFiscal();
  const mesh = buildPlayerMesh({
    pele: '#c68850', cabeloEstilo: 'curto', cabeloCor: '#17120e',
    camisa: '#2b3a55', calca: '#22242a', sapato: '#222222',
  });
  const clipboard = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.32, 0.03),
    new THREE.MeshStandardMaterial({ color: 0xf2ead8, roughness: 0.9 })
  );
  clipboard.position.set(0, -0.55, -0.12);
  mesh.armR.add(clipboard);
  scene.add(mesh.group);
  const fx = -Math.sin(playerState.heading), fz = -Math.cos(playerState.heading);
  const x = playerState.x - fx * 16, z = playerState.z - fz * 16;
  fiscal = { mesh, x, z, y: terrainHeight(x, z), heading: 0, walkPhase: 0 };
}

function removeFiscal() {
  if (fiscal) {
    scene.remove(fiscal.mesh.group);
    fiscal = null;
  }
}

function missionSetStage(stage) {
  if (!mission) return;
  mission.stage = stage;
  mission.t = 0;
  mission.loseT = 0;
  if (stage === 1) mission.left = M01.stages[1].timeLimit;
  SAVE.missionProgress.m01 = { stage, done: stage >= 4 && !!SAVE.caramelo.name };
  persistSave();
  if (caramelo) caramelo.state.mode = stage === 0 ? 'flee' : 'follow';
  if (stage === 1) spawnFiscal();
  if (stage === 2) removeFiscal();
  if (stage === 2) mission.target = findSnackTarget();
  updateObjectiveLine();
  events.emit('mission:stage', { stage });
}

function missionObjectiveText() {
  if (!mission || mission.stage >= 4 || !playerState) return '';
  const p = playerState;
  const S = M01.stages;
  if (mission.stage === 0) {
    const c = caramelo?.state;
    const d = c ? Math.round(Math.hypot(c.x - p.x, c.z - p.z)) : null;
    return d === null ? S[0].text : fmt(S[0].textWithDistance, { dist: d });
  }
  if (mission.stage === 1) return fmt(S[1].text, { seconds: Math.ceil(mission.left ?? S[1].timeLimit) });
  if (mission.stage === 2) {
    const t = mission.target;
    const d = t ? Math.round(Math.hypot(t.x - p.x, t.z - p.z)) : null;
    const vars = { name: t?.name || S[2].targetName, dist: d };
    return d === null ? fmt(S[2].textNoDistance, vars) : fmt(S[2].text, vars);
  }
  return S[3].text;
}

function updateObjectiveLine() {
  const el = document.getElementById('objective-line');
  if (!el) return;
  const txt = missionObjectiveText();
  el.textContent = txt;
  el.style.display = txt ? 'block' : 'none';
}

function openNamePanel() {
  missionNameOpen = true;
  const el = document.getElementById('mission-name-panel');
  if (el) el.style.display = 'flex';
  const inp = document.getElementById('mn-input');
  if (inp) { inp.value = SAVE.caramelo.name || DIALOGS.namePanel.defaultName; inp.focus(); }
  gameState.set('dialogo'); // painel de nome é diálogo; confirmName volta pra explorando
}

function confirmName() {
  const inp = document.getElementById('mn-input');
  const name = (inp?.value || '').trim() || DIALOGS.namePanel.defaultName;
  SAVE.caramelo.name = name;
  SAVE.caramelo.affinity = (SAVE.caramelo.affinity || 0) + M01.complete.affinity;
  SAVE.money = (SAVE.money || 0) + M01.complete.money;
  SAVE.missionProgress.m01 = { stage: 4, done: true };
  persistSave();
  missionNameOpen = false;
  const el = document.getElementById('mission-name-panel');
  if (el) el.style.display = 'none';
  gameState.set('explorando');
  if (caramelo) caramelo.state.mode = 'follow';
  events.emit('mission:m01Complete', { name });
  const oel = document.getElementById('objective-line');
  if (oel) {
    oel.textContent = fmt(M01.complete.text, { name });
    oel.style.display = 'block';
    setTimeout(() => { if (mission?.stage >= 4) oel.style.display = 'none'; }, 6000);
  }
}

function missionUpdate(dt) {
  if (!mission || !playerState || mission.stage >= 4) return;
  const p = playerState;
  const S = M01.stages;
  if (mission.stage === 0 && caramelo) {
    if (Math.hypot(caramelo.state.x - p.x, caramelo.state.z - p.z) < S[0].catchDistance) missionSetStage(1);
  } else if (mission.stage === 1 && fiscal) {
    const S1 = S[1];
    mission.left -= dt;
    const dx = p.x - fiscal.x, dz = p.z - fiscal.z;
    const d = Math.hypot(dx, dz) || 1;
    fiscal.heading = Math.atan2(-dx, -dz);
    fiscal.x += (dx / d) * S1.fiscalSpeed * dt;
    fiscal.z += (dz / d) * S1.fiscalSpeed * dt;
    fiscal.y = terrainHeight(fiscal.x, fiscal.z);
    fiscal.walkPhase += dt * S1.fiscalSpeed * 1.9;
    const sw = Math.sin(fiscal.walkPhase) * 0.55;
    fiscal.mesh.group.position.set(fiscal.x, fiscal.y, fiscal.z);
    fiscal.mesh.group.rotation.set(0, fiscal.heading, 0);
    fiscal.mesh.legL.rotation.x = sw;
    fiscal.mesh.legR.rotation.x = -sw;
    fiscal.mesh.armL.rotation.x = -sw * 0.8;
    fiscal.mesh.armR.rotation.x = -1.2;
    if (d < S1.catchDistance) {
      const fx = -Math.sin(p.heading), fz = -Math.cos(p.heading);
      fiscal.x = p.x - fx * S1.resetDistance;
      fiscal.z = p.z - fz * S1.resetDistance;
      mission.left = S1.timeLimit;
      mission.loseT = 0;
    } else if (d > S1.winDistance) {
      mission.loseT += dt;
    } else {
      mission.loseT = 0;
    }
    if (mission.left <= 0 || mission.loseT > S1.loseTime) missionSetStage(2);
  } else if (mission.stage === 2 && mission.target) {
    if (Math.hypot(mission.target.x - p.x, mission.target.z - p.z) < S[2].arrivalDistance) missionSetStage(3);
  } else if (mission.stage === 3) {
    mission.t += dt;
    if (mission.t > S[3].duration) {
      missionSetStage(4);
      openNamePanel();
    }
  }
  objectiveTimer -= dt;
  if (objectiveTimer <= 0) {
    objectiveTimer = 0.25;
    updateObjectiveLine();
  }
}

function carameloBond() {
  SAVE.caramelo.affinity = (SAVE.caramelo.affinity || 0) + 1;
}

function showPlacePopup(name, cat) {
  const popup = document.getElementById('place-popup');
  popup.querySelector('.pp-name').textContent = fictionalBrandName(name);
  popup.querySelector('.pp-cat').textContent = cat;
  popup.style.display = 'block';
}

function carameloSniff() {
  if (!caramelo) return;
  const { x, z } = caramelo.state;
  let best = null, bestD = 50;
  for (const ch of loadedChunks.values()) {
    for (const f of (ch.points?.userData.features || [])) {
      const w = toWorld(f.geometry.coordinates[0], f.geometry.coordinates[1]);
      const d = Math.hypot(w.x - x, w.z - z);
      if (d < bestD) { bestD = d; best = f; }
    }
  }
  carameloBond();
  if (best) {
    showPlacePopup(best.properties.name, `farejou: ${best.properties.category} a ${Math.round(bestD)} m`);
    events.emit('caramelo:sniff', { place: best.properties, distance: bestD });
  } else {
    showPlacePopup('Caramelo farejou o ar', 'nada num raio de 50 m');
    events.emit('caramelo:sniff', { place: null });
  }
}

function carameloDistract() {
  if (!caramelo || !npcManager) return;
  const ok = npcManager.distractNearest(caramelo.state.x, caramelo.state.z);
  if (ok) {
    carameloBond();
    showPlacePopup('Caramelo distraiu', 'NPC olhando pro cachorro');
  }
  events.emit('caramelo:distract', { ok });
}

function carameloBark() {
  if (!caramelo || !npcManager) return;
  const ok = npcManager.barkAt(caramelo.state.x, caramelo.state.z);
  carameloBond();
  showPlacePopup('Au au!', ok ? 'Caramelo espantou alguém' : 'ninguém por perto');
  events.emit('caramelo:bark', { ok });
}

function syncCarBody() {
  if (!physics || !carBody) return;
  const y = roadHeightAt(carState.x, carState.z);
  carBody.setNextKinematicTranslation({ x: carState.x, y: y + 0.75, z: carState.z });
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(car.group.rotation.x, car.group.rotation.y, 0, 'YXZ'));
  carBody.setNextKinematicRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
}

// Estabelecimentos conhecidos perto de um ponto (fachadas de loja, GDD 4.13).
function nearbyPlaceFeatures(cx, cz, r) {
  const out = [];
  for (const ch of loadedChunks.values()) {
    for (const f of (ch.points?.userData.features || [])) {
      const w = toWorld(f.geometry.coordinates[0], f.geometry.coordinates[1]);
      const d = Math.hypot(w.x - cx, w.z - cz);
      if (d <= r) out.push({ name: f.properties.name, category: f.properties.category, x: w.x, z: w.z, d });
    }
  }
  out.sort((a, b) => a.d - b.d);
  return out;
}

function nearSegPool(cx, cz) {
  const pcx = Math.floor(cx / CHUNK_CELL), pcz = Math.floor(cz / CHUNK_CELL);
  const nearSegs = [];
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const ch = loadedChunks.get(chunkKey(pcx + dx, pcz + dz));
      if (ch) nearSegs.push(...ch.segs);
    }
  }
  return nearSegs.length ? nearSegs : [...loadedChunks.values()].flatMap((ch) => ch.segs);
}

// Ponto numa calçada perto de (cx,cz) — NPCs genéricos.
function randomRoadPointNear(cx, cz, maxR, minR = 0) {
  const pool = nearSegPool(cx, cz);
  if (!pool.length) return null;
  for (let a = 0; a < 24; a++) {
    const seg = pool[Math.floor(Math.random() * pool.length)];
    const t = Math.random();
    const side = Math.random() > 0.5 ? 1 : -1;
    const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
    const L = Math.max(0.001, seg.len);
    const x = seg.ax + dx * t + (-dz / L) * side * (seg.width / 2 + 1.6);
    const z = seg.az + dz * t + (dx / L) * side * (seg.width / 2 + 1.6);
    const d = Math.hypot(x - cx, z - cz);
    if (d >= minR && d <= maxR) return { x, z, seg, t, side };
  }
  return null;
}

// Ponto veicular perto de (cx,cz): devolve ponto na calçada (x,z,seg,t,side),
// ponto na faixa da direita (laneX/laneZ) e heading físico do sentido a->b.
function pointOnRoadNear(cx, cz, minR, maxR) {
  const pool = nearSegPool(cx, cz);
  if (!pool.length) return null;
  for (let a = 0; a < 24; a++) {
    const seg = pool[Math.floor(Math.random() * pool.length)];
    if (seg.len < 5) continue;
    const t = Math.random();
    const side = Math.random() > 0.5 ? 1 : -1;
    const dx = (seg.bx - seg.ax) / seg.len, dz = (seg.bz - seg.az) / seg.len;
    const bx = seg.ax + (seg.bx - seg.ax) * t;
    const bz = seg.az + (seg.bz - seg.az) * t;
    const x = bx + (-dz) * side * (seg.width / 2 + 1.6);
    const z = bz + dx * side * (seg.width / 2 + 1.6);
    const d = Math.hypot(x - cx, z - cz);
    if (d >= minR && d <= maxR) {
      return {
        x, z, seg, t, side,
        laneX: bx + (-dz) * (seg.width / 4),
        laneZ: bz + dx * (seg.width / 4),
        lane: seg.width / 4,
        heading: Math.atan2(dx, -dz),
      };
    }
  }
  return null;
}

function damagePlayer(dmg) {
  if (combat && combat.blocking) {
    events.emit('combat:blocked', {});
    return;
  }
  const attrs = SAVE.player.attributes;
  attrs.vida = Math.max(0, attrs.vida - dmg);
  events.emit('player:hurt', { dmg, vida: attrs.vida });
  if (attrs.vida <= 0) {
    attrs.vida = 50;
    events.emit('player:down', {});
    const fx = Math.sin(carState.heading), fz = -Math.cos(carState.heading);
    playerState.x = carState.x - fx * 3.0;
    playerState.z = carState.z - fz * 3.0;
    playerState.y = terrainHeight(playerState.x, playerState.z);
    playerState.vy = 0; playerState.vel = 0; playerState.steer = 0;
    if (physics && playerBody) playerBody.setTranslation({ x: playerState.x, y: playerState.y + 0.9, z: playerState.z }, true);
  }
}

function stepFoot(dt) {
  if (charSelectOpen && playerState) {
    // prévia do seletor: avatar girando, câmera de frente — sem input de jogo
    previewYaw += dt * 0.55;
    player.group.position.set(previewX, previewY, previewZ);
    player.group.rotation.y = previewYaw;
    if (rocketboxRig) rocketboxRig.rig.setState('idle');
    const fx = -Math.sin(previewYaw), fz = -Math.cos(previewYaw);
    const cx = previewX + fx * 3.1, cz = previewZ + fz * 3.1;
    camera.position.set(cx, Math.max(previewY + 1.5, terrainHeight(cx, cz) + 0.7), cz);
    // alvo deslocado pra direita: o avatar fica à esquerda, livre do painel lateral
    const rx = -fz, rz = fx;
    camera.lookAt(previewX + rx * 1.05, previewY + 1.15, previewZ + rz * 1.05);
    camPos.copy(camera.position);
    focusX = playerState.x; focusZ = playerState.z; focusHeading = playerState.heading;
    return;
  }
  if (teleporting && playerState) {
    focusX = playerState.x; focusZ = playerState.z; focusHeading = playerState.heading;
    return;
  }
  if (missionNameOpen && playerState) {
    focusX = playerState.x; focusZ = playerState.z; focusHeading = playerState.heading;
    return;
  }
  if ((gameState.is('menu') || gameState.is('dialogo')) && playerState) {
    focusX = playerState.x; focusZ = playerState.z; focusHeading = playerState.heading;
    return;
  }
  const pad = {
    f: input.actionDown('forward'),
    b: input.actionDown('back'),
    l: input.actionDown('left'),
    r: input.actionDown('right'),
    sprint: input.actionDown('sprint'),
    jump: input.actionDown('jump'),
    crouch: playerState.crouch,
  };
  pad.block = !!(combat && combat.blocking);
  pad.dodge = dodgeQueued;
  dodgeQueued = false;
  // Sem alvo travado: direção estilo carro (acelera/esterça/visão traseira).
  // Com lock-on: strafe de combate relativo à câmera (updatePlayer).
  const locked = !!(combat && combat.lockTarget && combat.validLock());
  const res = locked
    ? updatePlayer(playerState, dt, pad, camYaw, terrainHeight, SAVE.player.attributes, !physics)
    : updatePlayerDrive(playerState, dt, pad, terrainHeight, SAVE.player.attributes, !physics);
  if (physics && playerBody && playerCollider) {
    playerState.vy = Math.max(playerState.vy - 12 * dt, -14);
    playerBody.setTranslation({ x: playerState.x, y: playerState.y + 0.9, z: playerState.z }, true);
    playerController.computeColliderMovement(playerCollider, { x: res.move.x, y: playerState.vy * dt, z: res.move.z });
    const mv = playerController.computedMovement();
    playerState.x += mv.x;
    playerState.z += mv.z;
    playerState.y += mv.y;
    const gy = terrainHeight(playerState.x, playerState.z);
    if (playerState.y <= gy) {
      playerState.y = gy;
      if (playerState.vy < 0) playerState.vy = 0;
      playerState.grounded = true;
    } else {
      playerState.grounded = false;
    }
    playerBody.setNextKinematicTranslation({ x: playerState.x, y: playerState.y + 0.9, z: playerState.z });
    syncCarBody();
    physics.step();
    const tp = playerBody.translation();
    playerState.x = tp.x;
    playerState.z = tp.z;
    playerState.y = tp.y - 0.9;
  }
  player.group.position.set(playerState.x, playerState.y, playerState.z);
  player.group.rotation.y = playerState.heading;
  player.group.scale.set(1, playerState.crouch ? 0.78 : 1, 1);
  player.legL.rotation.x = res.swing;
  player.legR.rotation.x = -res.swing;
  player.armL.rotation.x = -res.swing * 0.8;
  player.armR.rotation.x = res.swing * 0.8;
  if (rocketboxRig) {
    const sp = playerState.speedNow;
    rocketboxRig.rig.setState(sp < 0.15 ? 'idle' : (res.sprinting || sp > 6.2 ? 'run' : 'walk'));
  }
  if (combat && combat.armT > 0) player.armR.rotation.x = -2.1;
  if (res.dodging) dodgeT = 0.35;
  if (dodgeT > 0) {
    dodgeT -= dt;
    player.group.rotation.x = (1 - Math.max(0, dodgeT) / 0.35) * Math.PI * 2;
    if (dodgeT <= 0) player.group.rotation.x = 0;
  }
  // carro parado desacelera sozinho
  car.group.position.set(carState.x, roadHeightAt(carState.x, carState.z), carState.z);
  car.group.rotation.y = -carState.heading;
  if (Math.abs(carState.speed) > 0.02) {
    carState.speed -= carState.speed * 0.6 * dt;
    const fx = Math.sin(carState.heading), fz = -Math.cos(carState.heading);
    carState.x += fx * carState.speed * dt;
    carState.z += fz * carState.speed * dt;
    const carY = roadHeightAt(carState.x, carState.z);
    car.group.position.set(carState.x, carY, carState.z);
    car.group.rotation.y = -carState.heading;
    for (const w of car.wheels) w.spinner.rotation.x += (carState.speed / 0.34) * dt;
  }
  // câmera social em 3ª pessoa próxima (arrastar gira, rodinha dá zoom)
  if (selfieMode) {
    // selfie (T): câmera à frente do rosto, olhando pro personagem
    const fx = -Math.sin(playerState.heading), fz = -Math.cos(playerState.heading);
    const rx = -fz, rz = fx;
    const headY = playerState.y + (playerState.crouch ? 1.2 : 1.58);
    const cx = playerState.x + fx * 1.15 + rx * 0.3;
    const cz = playerState.z + fz * 1.15 + rz * 0.3;
    camera.position.set(cx, Math.max(headY + 0.05, terrainHeight(cx, cz) + 0.6), cz);
    camera.lookAt(playerState.x, headY, playerState.z);
    camPos.copy(camera.position);
  } else {
    if (!locked) {
      // visão traseira: a câmera persegue o heading (atrás do personagem,
      // como atrás do carro); arrastar desvia por um instante e ela volta.
      let diff = playerState.heading - camYaw;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      const rate = Math.abs(playerState.vel || 0) > 0.4 ? 4.2 : 1.1;
      camYaw += diff * (1 - Math.exp(-dt * rate));
    }
    const dist = footCamDist;
    const desired = new THREE.Vector3(
      playerState.x + Math.sin(camYaw) * Math.cos(camPitch) * dist,
      playerState.y + 1.6 + Math.sin(camPitch) * dist,
      playerState.z + Math.cos(camYaw) * Math.cos(camPitch) * dist
    );
    desired.y = Math.max(desired.y, terrainHeight(desired.x, desired.z) + 0.8);
    { // colisão com copas: encurta até sair da copa mais perto (com piso de distância)
      const hx = playerState.x, hy = playerState.y + 1.6, hz = playerState.z;
      const fr = cameraTreeFraction(hx, hy, hz, desired.x, desired.y, desired.z);
      if (fr < 1) desired.set(hx + (desired.x - hx) * fr, hy + (desired.y - hy) * fr, hz + (desired.z - hz) * fr);
      const ddx = desired.x - hx, ddy = desired.y - hy, ddz = desired.z - hz;
      const dLen = Math.hypot(ddx, ddy, ddz);
      if (dLen < 1.4 && dLen > 1e-4) desired.set(hx + ddx * (1.4 / dLen), hy + ddy * (1.4 / dLen), hz + ddz * (1.4 / dLen));
    }
    camPos.lerp(desired, 1 - Math.exp(-dt * 10));
    camera.position.copy(camPos);
    camera.lookAt(playerState.x, playerState.y + 1.55, playerState.z);
  }
  focusX = playerState.x; focusZ = playerState.z;
  focusHeading = Math.atan2(-Math.sin(playerState.heading), Math.cos(playerState.heading));
}

function registerFootOrbit() {
  let dragging = false, lx = 0, ly = 0;
  canvas.addEventListener('pointerdown', (e) => { dragging = true; lx = e.clientX; ly = e.clientY; });
  window.addEventListener('pointermove', (e) => {
    if (!dragging || controlMode !== 'foot') return;
    camYaw -= (e.clientX - lx) * 0.005;
    camPitch = THREE.MathUtils.clamp(camPitch + (e.clientY - ly) * 0.004, -0.05, 1.15);
    lx = e.clientX; ly = e.clientY;
  });
  window.addEventListener('pointerup', () => { dragging = false; });
}

function toggleVehicle() {
  if (!playerState || !carState) return;
  if (controlMode === 'foot') {
    if (Math.hypot(playerState.x - carState.x, playerState.z - carState.z) > 4.5) return;
    controlMode = 'car';
    player.group.visible = false;
    if (physics && playerBody) playerBody.setTranslation({ x: carState.x, y: -500, z: carState.z }, true);
    spawnView = false;
    events.emit('player:enterVehicle', {});
  } else {
    controlMode = 'foot';
    player.group.visible = true;
    const fx = Math.sin(carState.heading), fz = -Math.cos(carState.heading);
    playerState.x = carState.x - fx * 3.0;
    playerState.z = carState.z - fz * 3.0;
    playerState.y = terrainHeight(playerState.x, playerState.z);
    playerState.vy = 0; playerState.vel = 0; playerState.steer = 0;
    playerState.heading = Math.atan2(-fx, -fz);
    carState.speed *= 0.3;
    if (physics && playerBody) playerBody.setTranslation({ x: playerState.x, y: playerState.y + 0.9, z: playerState.z }, true);
    camYaw = Math.atan2(camPos.x - playerState.x, camPos.z - playerState.z);
    events.emit('player:exitVehicle', {});
  }
}

function interactNearest() {
  if (Math.hypot(playerState.x - carState.x, playerState.z - carState.z) < 4.5) {
    toggleVehicle();
    return;
  }
  let best = null, bestD = 7;
  for (const ch of loadedChunks.values()) {
    for (const f of (ch.points?.userData.features || [])) {
      const w = toWorld(f.geometry.coordinates[0], f.geometry.coordinates[1]);
      const d = Math.hypot(w.x - playerState.x, w.z - playerState.z);
      if (d < bestD) { bestD = d; best = f; }
    }
  }
  const popup = document.getElementById('place-popup');
  if (best) {
    popup.querySelector('.pp-name').textContent = fictionalBrandName(best.properties.name);
    popup.querySelector('.pp-cat').textContent = `${best.properties.category} • ${best.properties.sources.join(' + ')}`;
    popup.style.display = 'block';
    events.emit('player:interact', { type: 'place', place: best.properties, distance: bestD });
  } else {
    events.emit('player:interact', { type: 'none' });
  }
}

function stepCommon(dt) {
  sun.position.set(focusX + SUN_DIR.x * 1500, SUN_DIR.y * 1500, focusZ + SUN_DIR.z * 1500);
  sun.target.position.set(focusX, 0, focusZ);
  sun.target.updateMatrixWorld();
  for (const c of clouds) { c.position.x += dt * 3; if (c.position.x > 9000) c.position.x = -9000; }
  waterTex.offset.y -= dt * 0.02;
  if (speedPanelEl) speedPanelEl.style.display = controlMode === 'car' ? 'block' : 'none';
  if (interactPromptEl) {
    const nearCar = controlMode === 'foot' && playerState && carState && Math.hypot(playerState.x - carState.x, playerState.z - carState.z) < 4.5;
    interactPromptEl.style.display = nearCar || controlMode === 'car' ? 'block' : 'none';
    if (nearCar) interactPromptEl.textContent = 'F · Entrar no carro';
    else if (controlMode === 'car') interactPromptEl.textContent = 'F · Sair do carro';
  }
  speedEl.textContent = String(Math.round(Math.abs(controlMode === 'car' ? carState.speed : playerState.speedNow) * 3.6));
  streetTimer -= dt;
  if (streetTimer <= 0) {
    streetTimer = 0.5;
    streetEl.textContent = nearestStreetLabel(focusX, focusZ) || nearestLocalityLabel(focusX, focusZ) || 'a cidade';
  }
  missionUpdate(dt);
  if (combat) combat.update(dt);
  if (npcManager) npcManager.update(dt, { x: focusX, z: focusZ, heading: focusHeading }, controlMode === 'foot');
  if (trafficManager && diagTraffic) trafficManager.update(dt, { x: focusX, z: focusZ });
  if (pedManager) pedManager.update(dt, { x: focusX, z: focusZ });
  if (caramelo) caramelo.update(dt, {
    playerPos: controlMode === 'car' ? { x: carState.x, z: carState.z } : { x: playerState.x, z: playerState.z },
    playerHeading: focusHeading,
    inCar: controlMode === 'car',
    carPos: { x: carState.x, z: carState.z },
    carHeading: carState.heading,
  });
  if (avatarMixer) avatarMixer.update(dt);
  if (rocketboxRig && controlMode === 'foot') rocketboxRig.rig.update(dt);
  if (storefrontManager) storefrontManager.update(dt, { x: focusX, z: focusZ });
  if (vitalBarsEl) {
    vitalBarsEl.style.display = controlMode === 'foot' ? 'block' : 'none';
    vidaBarEl.style.width = `${SAVE.player.attributes.vida}%`;
    staminaBarEl.style.width = `${SAVE.player.attributes.stamina}%`;
    if (weaponLineEl) {
      const w = combat?.equipped();
      weaponLineEl.textContent = w ? `${WEAPON_INFO[w.type]?.name || w.type} · dur ${w.durability}` : DIALOGS.hud.weaponHandsEmpty;
    }
  }
  chunkTimer -= dt;
  if (chunkTimer <= 0) { chunkTimer = 0.7; updateChunks(); }
  minimapTimer -= dt;
  if (minimapTimer <= 0) { minimapTimer = 0.25; minimap.draw({ x: focusX, z: focusZ, heading: focusHeading }); }
  if (detailGround) {
    const dsx = Math.round(focusX / 10) * 10, dsz = Math.round(focusZ / 10) * 10;
    if (dsx !== detailGround.userData.sx || dsz !== detailGround.userData.sz) updateDetailGround(dsx, dsz);
  }
}

let fpsFrames = 0, fpsTime = performance.now();
let shadowTimer = 0;
const statsEl = document.getElementById('stats-line');

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.08); // teto maior: a FPS baixo o jogo anda em câmera lenta
  if (carState && car) step(dt);
  shadowTimer -= dt;
  if (shadowTimer <= 0) {
    shadowTimer = 0.4;
    renderer.shadowMap.needsUpdate = true;
  }
  if (composer && postLevel >= 0) composer.render();
  else renderer.render(scene, camera);
  if (stats) stats.update();
  fpsFrames++;
  const nowMs = performance.now();
  if (nowMs - fpsTime >= 1000) {
    const fps = (fpsFrames * 1000) / Math.max(1, nowMs - fpsTime);
    lastFps = fps;
    fpsTime = nowMs;
    fpsFrames = 0;
    if (statsEl) {
      const heap = performance.memory ? `${Math.round(performance.memory.usedJSHeapSize / 1048576)} MB` : '—';
      statsEl.textContent = `${Math.round(fps)} FPS · ${loadedChunks.size} blocos · ${heap} · ${gameClock.timeString()}`;
    }
    adaptQuality(fps);
  }
}
animate();
