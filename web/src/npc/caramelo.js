import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { prepareGlbScene } from '../world/blendkitProps.js';

// Caramelo (GDD 4.3): companheiro canino placeholder. Segue o jogador a pé,
// senta no banco do carona quando o jogador dirige, nunca sofre dano.
export function buildCarameloMesh() {
  const group = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: 0xc68a4b, roughness: 0.95 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x8a5f33, roughness: 0.95 });
  const black = new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.7 });
  const add = (geo, mat, x, y, z, parent = group) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  add(new THREE.BoxGeometry(0.34, 0.36, 0.66), fur, 0, 0.48, 0);
  const head = new THREE.Group();
  head.position.set(0, 0.66, -0.45);
  group.add(head);
  add(new THREE.BoxGeometry(0.28, 0.28, 0.3), fur, 0, 0, 0, head);
  add(new THREE.BoxGeometry(0.16, 0.14, 0.2), fur, 0, -0.04, -0.22, head);
  add(new THREE.BoxGeometry(0.09, 0.08, 0.06), black, 0, -0.02, -0.34, head);
  for (const sx of [-1, 1]) {
    const ear = add(new THREE.BoxGeometry(0.08, 0.24, 0.13), dark, sx * 0.16, 0.02, 0.02, head);
    ear.rotation.z = -sx * 0.35;
  }
  // bandana vermelha no pescoço
  const bandana = add(new THREE.ConeGeometry(0.17, 0.16, 10), new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.9 }), 0, -0.14, -0.05, head);
  bandana.rotation.x = Math.PI;
  const legs = [];
  for (const [x, z] of [[-0.11, -0.22], [0.11, -0.22], [-0.11, 0.22], [0.11, 0.22]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.34, z);
    group.add(pivot);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.34, 6), fur);
    leg.position.y = -0.17;
    leg.castShadow = true;
    pivot.add(leg);
    legs.push(pivot);
  }
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.58, 0.36);
  group.add(tailPivot);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.42, 6), fur);
  tail.position.set(0, 0.18, 0.08);
  tail.rotation.x = 0.9;
  tail.castShadow = true;
  tailPivot.add(tail);
  return { group, tailPivot, legs, head };
}

// Rumos do rig do cachorro: procura cabeça/cauda nos ossos pra virar o modelo
// pro -Z local do jogo (forward = (-sin, -cos) com rotation.y = heading).
function dogForwardYaw(root) {
  root.updateMatrixWorld(true);
  let head = null, tail = null, spineMax = null, spineMaxN = -1;
  const wp = (o) => { const v = new THREE.Vector3(); o.getWorldPosition(v); return v; };
  root.traverse((o) => {
    const n = o.name || '';
    if (!head && /head|teeth|tongue/i.test(n)) head = o;
    if (!tail && /tail/i.test(n)) tail = o;
    const m = n.match(/spine\.(\d+)/i);
    if (m && +m[1] > spineMaxN) { spineMaxN = +m[1]; spineMax = o; }
  });
  if (head && (tail || spineMax)) {
    const f = wp(head).sub(wp(tail || spineMax));
    f.y = 0;
    if (f.lengthSq() > 0.0001) { f.normalize(); return Math.atan2(f.x, -f.z); }
  }
  return Math.PI / 2; // modelo comprido no X: assume frente em +X
}

function collectDogBones(root) {
  const all = [];
  root.traverse((o) => { if (o.isBone) all.push(o); });
  const find = (re) => all.find((o) => re.test(o.name || '')) || null;
  const side = (name, s) => new RegExp(`\\.${s}$`, 'i').test(name);
  const seg = (name, kind) => {
    const parts = kind === 'thigh' ? /thigh|upper/i : /shin|lower|calf/i;
    return parts.test(name);
  };
  const legs = [], shins = [];
  for (const s of ['L', 'R']) {
    legs.push(all.find((o) => side(o.name, s) && seg(o.name, 'thigh') && /front|fore/i.test(o.name)) || null);
    shins.push(all.find((o) => side(o.name, s) && seg(o.name, 'shin') && /front|fore/i.test(o.name)) || null);
  }
  for (const s of ['L', 'R']) {
    // traseiras do rig: ORG-thigh.L / ORG-shin.L (sem "back" no nome)
    legs.push(all.find((o) => side(o.name, s) && seg(o.name, 'thigh') && !/front|fore/i.test(o.name)) || null);
    shins.push(all.find((o) => side(o.name, s) && seg(o.name, 'shin') && !/front|fore/i.test(o.name)) || null);
  }
  const tail = find(/tail/i);
  const head = find(/head|teeth|tongue/i);
  return { legs, shins, tail, head };
}

// Recolore o pelo pra coat caramelo de vira-lata: lê a textura de cada material
// e remapeia a luminância pra rampa marrom-quente (sombra→caramelo→creme),
// preservando o sombreado do pelo original.
function recolorToCaramel(model) {
  const stops = [[0, [86, 52, 26]], [0.5, [176, 118, 60]], [1, [228, 176, 122]]];
  const ramp = (lum) => {
    const [a, b] = lum < 0.5 ? [stops[0], stops[1]] : [stops[1], stops[2]];
    const t = lum < 0.5 ? lum * 2 : (lum - 0.5) * 2;
    return [a[1][0] + (b[1][0] - a[1][0]) * t, a[1][1] + (b[1][1] - a[1][1]) * t, a[1][2] + (b[1][2] - a[1][2]) * t];
  };
  const done = new Set();
  model.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m?.map?.image || done.has(m.map)) continue;
      done.add(m.map);
      try {
        const img = m.map.image;
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, c.width, c.height);
        const d = data.data;
        for (let i = 0; i < d.length; i += 4) {
          const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
          const [r, g, b] = ramp(lum);
          d[i] = r; d[i + 1] = g; d[i + 2] = b;
        }
        ctx.putImageData(data, 0, 0);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = m.map.wrapS; tex.wrapT = m.map.wrapT;
        tex.repeat.copy(m.map.repeat);
        m.map = tex;
        m.needsUpdate = true;
      } catch {
        // sem textura legível: segue com a cor do material
      }
    }
  });
}

export class Caramelo {
  constructor(scene, deps) {
    this.scene = scene;
    this.deps = deps; // {terrainHeight, roadHeightAt, events}
    this.mesh = buildCarameloMesh(); // procedural até o GLB chegar (fallback)
    this.mesh.group.visible = false; // nunca os dois modelos: procedural só aparece se o GLB falhar
    scene.add(this.mesh.group);
    this.state = { x: 0, z: 0, y: 0, heading: 0, mode: 'follow', walkPhase: 0, wagPhase: 0, speedNow: 0 };
    this.loadGlbDog()
      .then((ok) => { if (!ok && !this.mesh.isGlb) this.mesh.group.visible = true; })
      .catch(() => { if (!this.mesh.isGlb) this.mesh.group.visible = true; });
  }

  // Cachorro do BlenderKit (German Shepherd riggado) no lugar do procedural:
  // normaliza pra 0,62 m, vira pro rumo do jogo e anima pernas/cauda pelos ossos.
  async loadGlbDog() {
    const draco = new DRACOLoader();
    draco.setDecoderPath('./vendor/examples/jsm/libs/draco/gltf/');
    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
    const gltf = await loader.loadAsync('./assets/blendkit/caramelo-dog/caramelo-dog.glb');
    prepareGlbScene(gltf.scene); // fora transmission/ior/specular: MeshPhysicalMaterial de cachorro custa a cena 2x/quadro
    const model = gltf.scene;
    recolorToCaramel(model);
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      // toque caramelo: aquece levemente o pelo (branco vira creme, tan vira caramelo)
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) m?.color?.multiply(new THREE.Color(1.14, 0.9, 0.62));
    });
    const yaw = dogForwardYaw(model);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const k = 0.62 / Math.max(size.y, 0.001);
    model.position.set(-center.x, -box.min.y, -center.z);
    model.rotation.y = yaw;
    const holder = new THREE.Group();
    holder.add(model);
    holder.scale.setScalar(k);
    const bones = collectDogBones(model);
    const dummy = () => new THREE.Group();
    const old = this.mesh;
    this.scene.remove(old.group);
    this.mesh = {
      group: holder,
      tailPivot: bones.tail || dummy(),
      legs: bones.legs.map((b) => b || dummy()),
      head: bones.head || dummy(),
      bones,
      isGlb: true,
      baseScale: k,
    };
    const s = this.state;
    holder.position.set(s.x, s.y, s.z);
    holder.rotation.set(0, s.heading, 0);
    this.scene.add(holder);
    this.deps.events.emit('caramelo:glbLoaded', {});
  }

  setPose(x, z, heading) {
    const s = this.state;
    s.x = x; s.z = z; s.heading = heading;
    s.y = this.deps.terrainHeight(x, z);
    this.mesh.group.position.set(x, s.y, z);
    this.mesh.group.rotation.set(0, heading, 0);
  }

  toggleFollow() {
    this.state.mode = this.state.mode === 'follow' ? 'stay' : 'follow';
    this.deps.events.emit('caramelo:mode', { mode: this.state.mode });
    return this.state.mode;
  }

  // ctx: {playerPos:{x,z}, playerHeading (physics), inCar, carPos:{x,z}, carHeading (physics)}
  update(dt, ctx) {
    const s = this.state;
    const g = this.mesh.group;

    if (ctx.inCar) {
      // sentado no banco do carona (direita, fileira da frente): pés na altura
      // do assento (~0,5 m) e corpo comprimido em pose de sentado. Antes ia
      // +0,82 m em pé — o corpo atravessava o teto e sobrava no capô/teto.
      const fx = Math.sin(ctx.carHeading), fz = -Math.cos(ctx.carHeading);
      const rx = -fz, rz = fx;
      const px = ctx.carPos.x + fx * 0.15 + rx * 0.42;
      const pz = ctx.carPos.z + fz * 0.15 + rz * 0.42;
      s.x = px; s.z = pz;
      s.y = this.deps.roadHeightAt(px, pz) + 0.5;
      s.heading = Math.atan2(-fx, -fz);
      g.position.set(px, s.y, pz);
      g.rotation.set(0, s.heading, 0);
      const bs = this.mesh.baseScale ?? 1;
      g.scale.set(bs, bs * 0.78, bs); // sentado: achata a altura (cabe sob o teto)
      for (const leg of this.mesh.legs) leg.rotation.x = this.mesh.isGlb ? 0 : -1.1;
      s.wagPhase += dt * 6;
      this.mesh.tailPivot.rotation.y = Math.sin(s.wagPhase) * (this.mesh.isGlb ? 0.3 : 0.5);
      s.speedNow = 0;
      return;
    }
    { // a pé: altura normal de novo
      const bs = this.mesh.baseScale ?? 1;
      g.scale.set(bs, bs, bs);
    }

    for (const leg of this.mesh.legs) leg.rotation.x = 0;
    const pf = { x: Math.sin(ctx.playerHeading), z: -Math.cos(ctx.playerHeading) };
    const pr = { x: -pf.z, z: pf.x };
    let target;
    if (s.mode === 'flee') {
      // missão 01: foge do jogador mantendo distância (alvo 9 m adiante na fuga)
      const dx = s.x - ctx.playerPos.x, dz = s.z - ctx.playerPos.z;
      const dl = Math.hypot(dx, dz) || 1;
      target = { x: s.x + (dx / dl) * 9, z: s.z + (dz / dl) * 9 };
    } else {
      target = {
        x: ctx.playerPos.x - pf.x * 1.8 + pr.x * 0.8,
        z: ctx.playerPos.z - pf.z * 1.8 + pr.z * 0.8,
      };
    }
    const dist = Math.hypot(target.x - s.x, target.z - s.z);

    if (s.mode === 'stay') {
      s.heading = Math.atan2(-(ctx.playerPos.x - s.x), -(ctx.playerPos.z - s.z));
      s.wagPhase += dt * 4;
      s.speedNow = 0;
    } else {
      if (dist > 25) {
        s.x = target.x; s.z = target.z;
      } else if (dist > 0.6) {
        const speed = s.mode === 'flee' ? 5.6 : (dist > 8 ? 7.5 : 3.4);
        const dx = (target.x - s.x) / dist, dz = (target.z - s.z) / dist;
        s.x += dx * speed * dt;
        s.z += dz * speed * dt;
        s.speedNow = speed;
        s.walkPhase += speed * dt * 2.6;
        const want = Math.atan2(-dx, -dz);
        let diff = want - s.heading;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        s.heading += diff * Math.min(1, dt * 8);
        const swing = Math.sin(s.walkPhase) * 0.6;
        this.mesh.legs[0].rotation.x = swing;
        this.mesh.legs[3].rotation.x = swing;
        this.mesh.legs[1].rotation.x = -swing;
        this.mesh.legs[2].rotation.x = -swing;
        if (this.mesh.bones?.shins?.some(Boolean)) {
          // dobra a canela na fase de avanço de cada perna (diagonal FL/BR)
          const phases = [0, Math.PI, Math.PI, 0];
          this.mesh.bones.shins.forEach((shin, i) => {
            if (shin) shin.rotation.x = Math.max(0, Math.sin(s.walkPhase + phases[i] + 0.8)) * 0.45;
          });
        }
      } else {
        s.speedNow = 0;
      }
      s.wagPhase += dt * (s.speedNow > 0 ? 10 : 5);
    }

    s.y = this.deps.terrainHeight(s.x, s.z);
    g.position.set(s.x, s.y, s.z);
    if (this.mesh.isGlb && s.speedNow > 0) g.position.y += Math.abs(Math.sin(s.walkPhase)) * 0.03;
    g.rotation.set(0, s.heading, 0);
    this.mesh.tailPivot.rotation.y = Math.sin(s.wagPhase) * (this.mesh.isGlb ? 0.3 : 0.5);
  }
}
