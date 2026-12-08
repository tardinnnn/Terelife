import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Teresópolis Open World — Protótipo Parte 1
// Malha real (OSM) do núcleo Centro/Alto/Várzea, dirigível no navegador.
// Terreno plano por enquanto: elevação da serra entra na Parte 2 (DEM).
// ---------------------------------------------------------------------------

const ORIGIN = { lat: -22.4115, lon: -42.9670 };
const METERS_PER_DEG_LAT = 111320;
const METERS_PER_DEG_LON = 111320 * Math.cos(THREE.MathUtils.degToRad(ORIGIN.lat));
const WORLD_HALF = 3400; // meio-lado do mundo jogável (metros)

// Spawn: Praça Olímpica, Centro
const SPAWN = { lat: -22.4128, lon: -42.9668 };

const ROAD_WIDTH = {
  motorway: 13, trunk: 12, primary: 10.5, secondary: 8.5, tertiary: 7,
  unclassified: 6, residential: 5.6, living_street: 5, service: 3.8,
  track: 3, pedestrian: 4, path: 1.8, footway: 1.6, steps: 2,
  cycleway: 2.4, crossing: 2, construction: 5,
};
const ROAD_COLORS = {
  motorway: [0.32, 0.32, 0.34], trunk: [0.34, 0.34, 0.36], primary: [0.30, 0.30, 0.32],
  secondary: [0.33, 0.33, 0.35], tertiary: [0.36, 0.36, 0.37], unclassified: [0.38, 0.38, 0.38],
  residential: [0.39, 0.39, 0.40], living_street: [0.42, 0.42, 0.42], service: [0.44, 0.44, 0.44],
  track: [0.52, 0.46, 0.36], pedestrian: [0.55, 0.55, 0.55], path: [0.58, 0.52, 0.42],
  footway: [0.58, 0.54, 0.44], steps: [0.6, 0.6, 0.6], cycleway: [0.45, 0.48, 0.42],
};
const DEFAULT_ROAD_COLOR = [0.38, 0.38, 0.39];

function toWorld(lon, lat) {
  return {
    x: (lon - ORIGIN.lon) * METERS_PER_DEG_LON,
    z: (ORIGIN.lat - lat) * METERS_PER_DEG_LAT, // +z = sul
  };
}

function hashShade(seed, base) {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  const frac = v - Math.floor(v);
  return base.map((c) => Math.min(1, c * (0.82 + frac * 0.36)));
}

// --- Cena base -------------------------------------------------------------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc3d8);
scene.fog = new THREE.Fog(0xa8c6d8, 600, 4200);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 9000);

const sun = new THREE.DirectionalLight(0xfff2d8, 2.6);
sun.position.set(800, 1200, -500);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -260;
sun.shadow.camera.right = 260;
sun.shadow.camera.top = 260;
sun.shadow.camera.bottom = -260;
sun.shadow.camera.far = 3500;
scene.add(sun);
scene.add(sun.target);
scene.add(new THREE.HemisphereLight(0xbdd8ee, 0x5c6b4d, 0.9));

// Chão (terreno real via DEM na Parte 2; por enquanto plano verde-cinza)
{
  const far = new THREE.Mesh(
    new THREE.CircleGeometry(14000, 48),
    new THREE.MeshStandardMaterial({ color: 0x5d7350, roughness: 1 })
  );
  far.rotation.x = -Math.PI / 2;
  far.position.y = -0.08;
  scene.add(far);

  const core = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD_HALF * 2 + 600, WORLD_HALF * 2 + 600),
    new THREE.MeshStandardMaterial({ color: 0x6d8062, roughness: 1 })
  );
  core.rotation.x = -Math.PI / 2;
  core.receiveShadow = true;
  scene.add(core);
}

// --- Construção da cidade a partir do GeoJSON ------------------------------
const namedSegments = []; // {ax, az, bx, bz, label} pro HUD de rua atual
const minimapSegments = []; // [ax, az, bx, bz]
let roadFeatures = [];

function buildRibbons(features, widthOf, colorOf, y) {
  const positions = [];
  const colors = [];
  for (const f of features) {
    const coords = f.geometry.coordinates;
    const lines = f.geometry.type === 'MultiLineString' ? coords : [coords];
    const baseColor = colorOf(f.properties);
    for (const line of lines) {
      const pts = line.map(([lon, lat]) => toWorld(lon, lat));
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len < 0.01) continue;
        const hw = widthOf(f.properties) / 2;
        const px = (-dz / len) * hw, pz = (dx / len) * hw;
        const v = [
          [a.x + px, y, a.z + pz], [a.x - px, y, a.z - pz], [b.x - px, y, b.z - pz],
          [a.x + px, y, a.z + pz], [b.x - px, y, b.z - pz], [b.x + px, y, b.z + pz],
        ];
        for (const p of v) { positions.push(p[0], p[1], p[2]); colors.push(...baseColor); }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildBuildings(features) {
  const positions = [];
  const colors = [];
  const pushTri = (p1, p2, p3, color) => {
    positions.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, p3.x, p3.y, p3.z);
    for (let i = 0; i < 3; i++) colors.push(color[0], color[1], color[2]);
  };
  features.forEach((f, idx) => {
    const ring = f.geometry.coordinates[0];
    const pts2d = ring.slice(0, -1).map(([lon, lat]) => {
      const w = toWorld(lon, lat);
      return new THREE.Vector2(w.x, w.z);
    });
    if (pts2d.length < 3) return;
    const h = Math.max(2.6, f.properties.height_m || 4);
    const wall = hashShade(idx + 1, [0.82, 0.74, 0.64]);
    const roof = hashShade(idx + 7, [0.48, 0.32, 0.26]);
    const faces = THREE.ShapeUtils.triangulateShape(pts2d, []);
    for (const face of faces) {
      const a = pts2d[face[0]], b = pts2d[face[1]], c = pts2d[face[2]];
      pushTri({ x: a.x, y: h, z: a.y }, { x: b.x, y: h, z: b.y }, { x: c.x, y: h, z: c.y }, roof);
    }
    for (let i = 0; i < pts2d.length; i++) {
      const a = pts2d[i], b = pts2d[(i + 1) % pts2d.length];
      pushTri({ x: a.x, y: 0, z: a.y }, { x: b.x, y: 0, z: b.y }, { x: b.x, y: h, z: b.y }, wall);
      pushTri({ x: a.x, y: 0, z: a.y }, { x: b.x, y: h, z: b.y }, { x: a.x, y: h, z: a.y }, wall);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function registerRoads(features) {
  for (const f of features) {
    const pts = f.geometry.coordinates.map(([lon, lat]) => toWorld(lon, lat));
    const label = f.properties.name || f.properties.ref;
    for (let i = 0; i < pts.length - 1; i++) {
      minimapSegments.push([pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z]);
      if (label) {
        namedSegments.push({ ax: pts[i].x, az: pts[i].z, bx: pts[i + 1].x, bz: pts[i + 1].z, label });
      }
    }
  }
}

function buildCar() {
  const car = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0xc22418, metalness: 0.55, roughness: 0.35 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x14202c, metalness: 0.4, roughness: 0.15 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.55, 4.3), paint);
  body.position.y = 0.55;
  body.castShadow = true;
  car.add(body);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.52, 2.1), glass);
  cabin.position.set(0, 1.05, 0.25);
  cabin.castShadow = true;
  car.add(cabin);

  const lightMat = new THREE.MeshStandardMaterial({ color: 0xfff6c9, emissive: 0xffedb0, emissiveIntensity: 1.6 });
  for (const sx of [-0.6, 0.6]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.06), lightMat);
    hl.position.set(sx, 0.62, -2.16);
    car.add(hl);
  }

  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  const wheelPos = [[-0.85, -1.45], [0.85, -1.45], [-0.85, 1.45], [0.85, 1.45]];
  for (const [x, z] of wheelPos) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.34, z);
    const wheel = new THREE.Mesh(wheelGeo, dark);
    wheel.castShadow = true;
    pivot.add(wheel);
    car.add(pivot);
    wheels.push({ pivot, wheel, front: z < 0 });
  }
  return { group: car, wheels };
}

// --- Helpers de geometria ---------------------------------------------------
function closestOnSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (pz - az) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + dx * t, cz = az + dz * t;
  return { dist: Math.hypot(px - cx, pz - cz), x: cx, z: cz, t };
}

function findSpawn() {
  const target = toWorld(SPAWN.lon, SPAWN.lat);
  let best = null;
  for (const f of roadFeatures) {
    if (['footway', 'path', 'steps', 'cycleway'].includes(f.properties.highway)) continue;
    const pts = f.geometry.coordinates.map(([lon, lat]) => toWorld(lon, lat));
    for (let i = 0; i < pts.length - 1; i++) {
      const r = closestOnSegment(target.x, target.z, pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z);
      if (!best || r.dist < best.dist) {
        best = { ...r, ax: pts[i].x, az: pts[i].z, bx: pts[i + 1].x, bz: pts[i + 1].z };
      }
    }
  }
  const dx = best.bx - best.ax, dz = best.bz - best.az;
  const heading = Math.atan2(dx, -dz);
  return { x: best.x, z: best.z, heading };
}

function nearestStreetLabel(x, z) {
  let bestDist = Infinity, bestLabel = null;
  for (const s of namedSegments) {
    const r = closestOnSegment(x, z, s.ax, s.az, s.bx, s.bz);
    if (r.dist < bestDist) { bestDist = r.dist; bestLabel = s.label; }
  }
  return bestDist < 40 ? bestLabel : null;
}

// --- Minimapa ---------------------------------------------------------------
const minimapCanvas = document.getElementById('minimap');
const mmCtx = minimapCanvas.getContext('2d');
let minimapBase = null;

function renderMinimapBase() {
  minimapBase = document.createElement('canvas');
  minimapBase.width = minimapBase.height = 440;
  const c = minimapBase.getContext('2d');
  c.fillStyle = '#14201a';
  c.fillRect(0, 0, 440, 440);
  const scale = 440 / (WORLD_HALF * 2);
  c.strokeStyle = 'rgba(200,215,200,0.55)';
  c.lineWidth = 1.4;
  c.beginPath();
  for (const [ax, az, bx, bz] of minimapSegments) {
    c.moveTo((ax + WORLD_HALF) * scale, (az + WORLD_HALF) * scale);
    c.lineTo((bx + WORLD_HALF) * scale, (bz + WORLD_HALF) * scale);
  }
  c.stroke();
}

function drawMinimap(carState) {
  if (!minimapBase) return;
  const scale = 220 / (WORLD_HALF * 2);
  mmCtx.clearRect(0, 0, 220, 220);
  mmCtx.drawImage(minimapBase, 0, 0, 220, 220);
  const px = (carState.x + WORLD_HALF) * scale;
  const pz = (carState.z + WORLD_HALF) * scale;
  const fx = Math.sin(carState.heading), fz = -Math.cos(carState.heading);
  mmCtx.strokeStyle = '#ffd23f';
  mmCtx.lineWidth = 2.5;
  mmCtx.beginPath();
  mmCtx.moveTo(px, pz);
  mmCtx.lineTo(px + fx * 12, pz + fz * 12);
  mmCtx.stroke();
  mmCtx.fillStyle = '#ffd23f';
  mmCtx.beginPath();
  mmCtx.arc(px, pz, 4, 0, Math.PI * 2);
  mmCtx.fill();
  mmCtx.fillStyle = 'rgba(255,255,255,0.85)';
  mmCtx.font = 'bold 13px sans-serif';
  mmCtx.fillText('N', 8, 18);
}

// --- Carregamento -----------------------------------------------------------
const loadingEl = document.getElementById('loading');
let carState = null;
let car = null;
let cameraMode = 0;

async function init() {
  const [roadsJson, buildingsJson, waterJson] = await Promise.all([
    fetch('./data/roads_core.geojson').then((r) => r.json()),
    fetch('./data/buildings_core.geojson').then((r) => r.json()),
    fetch('./data/water_core.geojson').then((r) => r.json()),
  ]);
  roadFeatures = roadsJson.features;

  const roadMesh = new THREE.Mesh(
    buildRibbons(roadFeatures, (p) => ROAD_WIDTH[p.highway] || 5, (p) => ROAD_COLORS[p.highway] || DEFAULT_ROAD_COLOR, 0.05),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })
  );
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  const waterMesh = new THREE.Mesh(
    buildRibbons(waterJson.features, () => 7, () => [0.25, 0.45, 0.68], 0.03),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 })
  );
  scene.add(waterMesh);

  const buildingMesh = new THREE.Mesh(
    buildBuildings(buildingsJson.features),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide })
  );
  buildingMesh.castShadow = true;
  buildingMesh.receiveShadow = true;
  scene.add(buildingMesh);

  registerRoads(roadFeatures);
  renderMinimapBase();

  car = buildCar();
  scene.add(car.group);
  const spawn = findSpawn();
  carState = { x: spawn.x, z: spawn.z, heading: spawn.heading, speed: 0, steer: 0 };
  car.group.position.set(carState.x, 0, carState.z);

  loadingEl.style.display = 'none';
  console.log(`[protótipo] ${roadFeatures.length} vias, ${buildingsJson.features.length} prédios carregados`);
}

init().catch((err) => {
  loadingEl.textContent = 'Erro ao carregar os dados. Sirva a pasta web com um servidor local (ver README) e recarregue.';
  console.error(err);
});

// --- Input ------------------------------------------------------------------
const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'KeyR' && carState && car) {
    const spawn = findSpawn();
    carState = { x: spawn.x, z: spawn.z, heading: spawn.heading, speed: 0, steer: 0 };
  }
  if (e.code === 'KeyC') cameraMode = (cameraMode + 1) % 3;
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Loop principal ---------------------------------------------------------
const streetEl = document.getElementById('street-name');
const speedEl = document.getElementById('speed-value');
const clock = new THREE.Clock();
let streetTimer = 0;
let minimapTimer = 0;
const camPos = new THREE.Vector3(0, 6, 12);

function step(dt) {
  const throttle = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const steerIn = (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);
  const handbrake = keys.has('Space');

  // Aceleração / freio / ré
  if (throttle > 0) carState.speed += 11 * dt * (1 - Math.max(0, carState.speed) / 46);
  else if (throttle < 0) {
    if (carState.speed > 0.5) carState.speed -= 16 * dt;
    else carState.speed -= 6 * dt;
  }
  carState.speed -= carState.speed * (handbrake ? 1.6 : 0.35) * dt;
  carState.speed = THREE.MathUtils.clamp(carState.speed, -11, 44);
  if (Math.abs(carState.speed) < 0.05 && throttle === 0) carState.speed = 0;

  // Direção tipo bicicleta, com menos ângulo em alta velocidade
  const maxSteer = 0.5 / (1 + Math.abs(carState.speed) * 0.028);
  carState.steer += (steerIn * maxSteer - carState.steer) * Math.min(1, dt * 9);
  if (Math.abs(carState.speed) > 0.05) {
    // steer > 0 = volante pra esquerda; heading cresce no sentido horário (norte->leste)
    carState.heading -= (carState.speed / 2.8) * Math.tan(carState.steer) * dt;
  }

  const fx = Math.sin(carState.heading), fz = -Math.cos(carState.heading);
  carState.x += fx * carState.speed * dt;
  carState.z += fz * carState.speed * dt;
  carState.x = THREE.MathUtils.clamp(carState.x, -WORLD_HALF, WORLD_HALF);
  carState.z = THREE.MathUtils.clamp(carState.z, -WORLD_HALF, WORLD_HALF);

  car.group.position.set(carState.x, 0, carState.z);
  car.group.rotation.y = -carState.heading; // mesh: -z local vira o forward da física
  for (const w of car.wheels) {
    if (w.front) w.pivot.rotation.y = carState.steer;
    w.wheel.rotation.x += (carState.speed / 0.34) * dt;
  }

  // Câmera de perseguição (C alterna distância / topo)
  const dist = cameraMode === 0 ? 9.5 : cameraMode === 1 ? 17 : 7;
  const hgt = cameraMode === 2 ? 26 : 4.2;
  const desired = new THREE.Vector3(
    carState.x - fx * dist,
    hgt,
    carState.z - fz * dist
  );
  const k = 1 - Math.exp(-dt * (cameraMode === 2 ? 3 : 6));
  camPos.lerp(desired, k);
  camera.position.copy(camPos);
  camera.lookAt(carState.x + fx * 5, 1.1, carState.z + fz * 5);

  // Sol acompanha o carro pra sombra ficar nítida
  sun.position.set(carState.x + 700, 1100, carState.z - 450);
  sun.target.position.set(carState.x, 0, carState.z);

  speedEl.textContent = String(Math.round(Math.abs(carState.speed) * 3.6));

  streetTimer -= dt;
  if (streetTimer <= 0) {
    streetTimer = 0.18;
    const label = nearestStreetLabel(carState.x, carState.z);
    streetEl.textContent = label ? label : 'Teresópolis';
  }
  minimapTimer -= dt;
  if (minimapTimer <= 0) {
    minimapTimer = 0.25;
    drawMinimap(carState);
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (carState && car) step(dt);
  renderer.render(scene, camera);
}
animate();
