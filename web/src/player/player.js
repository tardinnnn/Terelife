import * as THREE from 'three';

// Avatar semi-realista estilo Second Life (GDD 4.13): corpo com proporção humana real
// (~1.75 m), slots de aparência em camadas — pele, cabelo (estilo+cor), camisa, calça,
// sapato, altura e compleição — vindos do SAVE (player.appearance) ou aleatórios (NPCs).
// A base definitiva é o .glb do MakeHuman/MPFB2 com morph targets (src/player/avatarGlb.js);
// este procedural é o fallback e mantém a API {group, legL, legR, armL, armR, head}.
const SKIN_TONES = ['#f1c9a5', '#e0ac69', '#c68850', '#9c6644', '#6b4423', '#4a2f1d'];
const HAIR_STYLES = ['curto', 'longo', 'coque', 'cacheado', 'careca', 'bone'];
const HAIR_COLORS = ['#17120e', '#2b211c', '#5a3d24', '#8a6a3b', '#b5533c', '#c8c8c8', '#3f6db5', '#7a1f2b'];
const CLOTH_COLORS = [0xe63946, 0x457b9d, 0x2a9d8f, 0xe9c46a, 0xf4a261, 0x8338ec, 0x606c38, 0xd8d8d2, 0x22242a, 0xfb5607];

export function randomAppearance() {
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
  return {
    altura: 1.6 + Math.random() * 0.28,
    build: 0.88 + Math.random() * 0.3,
    pele: pick(SKIN_TONES),
    cabeloEstilo: pick(HAIR_STYLES),
    cabeloCor: pick(HAIR_COLORS),
    camisa: hex(pick(CLOTH_COLORS)),
    calca: hex(pick(CLOTH_COLORS)),
    sapato: '#222222',
    tronco: null, pernas: null, pes: null, cabeca: null, acessorio: null,
  };
}

let _fabricTex = null;
function fabricTexture() {
  if (_fabricTex) return _fabricTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#dedede';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 5200; i++) {
    const g = 165 + Math.floor(Math.random() * 85);
    ctx.fillStyle = `rgba(${g},${g},${g},0.5)`;
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 1.4, 1);
  }
  _fabricTex = new THREE.CanvasTexture(c);
  _fabricTex.wrapS = _fabricTex.wrapT = THREE.RepeatWrapping;
  _fabricTex.repeat.set(3, 3);
  _fabricTex.colorSpace = THREE.SRGBColorSpace;
  return _fabricTex;
}

function clothMat(color, fallback, roughness = 0.92) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color ?? fallback),
    map: fabricTexture(), roughness,
  });
}

function buildHair(style, mat, u, group) {
  const add = (geo, x, y, z, parent = group) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x * u, y * u, z * u);
    parent.add(m);
    return m;
  };
  if (style === 'careca') return;
  if (style === 'cacheado') {
    const puff = add(new THREE.IcosahedronGeometry(0.145, 1), 0, 1.70, 0.015);
    puff.scale.set(1, 0.92, 1);
    return;
  }
  const capGeo = new THREE.SphereGeometry(0.125, 14, 10, 0, Math.PI * 2, 0, 1.85);
  const cap = add(capGeo, 0, 1.655, 0.012);
  cap.scale.set(0.96, 1.08, 1.02);
  if (style === 'longo') {
    const back = add(new THREE.CylinderGeometry(0.095, 0.115, 0.36, 10), 0, 1.46, 0.095);
    back.scale.z = 0.55;
    for (const sx of [-1, 1]) {
      const side = add(new THREE.CylinderGeometry(0.024, 0.032, 0.20, 8), sx * 0.108, 1.54, 0.02);
      side.scale.z = 0.7;
    }
  } else if (style === 'coque') {
    add(new THREE.SphereGeometry(0.058, 10, 8), 0, 1.815, 0.085);
  } else if (style === 'bone') {
    const top = add(new THREE.CylinderGeometry(0.125, 0.133, 0.075, 14), 0, 1.765, 0);
    top.scale.z = 1.05;
    add(new THREE.BoxGeometry(0.17, 0.018, 0.13), 0, 1.745, -0.17);
  }
}

export function buildPlayerMesh(appearance = {}) {
  const altura = THREE.MathUtils.clamp(appearance.altura || 1.75, 1.45, 2.05);
  const u = altura / 1.75; // unidade derivada da altura: anatomia escala junto
  const build = THREE.MathUtils.clamp(appearance.build || 1.0, 0.75, 1.4);
  const skin = new THREE.MeshStandardMaterial({
    color: new THREE.Color(appearance.pele ?? appearance.skin ?? 0xc68850), roughness: 0.62,
  });
  const shirt = clothMat(appearance.camisa ?? appearance.tronco, 0x2a9d8f);
  const pants = clothMat(appearance.calca ?? appearance.pernas, 0x2b3a55);
  const shoeM = clothMat(appearance.sapato ?? appearance.pes, 0x222222, 0.8);
  const hairM = new THREE.MeshStandardMaterial({
    color: new THREE.Color(appearance.cabeloCor ?? 0x2b211c), roughness: 0.72,
  });
  const darkM = new THREE.MeshStandardMaterial({ color: 0x1c1713, roughness: 0.5 });
  const mouthM = new THREE.MeshStandardMaterial({ color: 0x8a4a3d, roughness: 0.7 });
  const group = new THREE.Group();

  const mkLeg = (sx) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.095 * build * u, 0.90 * u, 0);
    group.add(pivot);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.078 * build, 0.06 * build, 0.45, 10), pants);
    thigh.position.y = -0.225 * u;
    thigh.scale.setScalar(u);
    pivot.add(thigh);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.056 * build, 0.046 * build, 0.40, 10), pants);
    shin.position.y = -0.655 * u;
    shin.scale.setScalar(u);
    pivot.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.095 * build * u, 0.07 * u, 0.24 * u), shoeM);
    foot.position.set(0, -0.875 * u, -0.045 * u);
    pivot.add(foot);
    return pivot;
  };
  const legL = mkLeg(-1), legR = mkLeg(1);

  // quadril + tronco com seção elíptica (ombros mais largos que o tronco redondo)
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.145 * build, 0.15 * build, 0.2, 12), pants);
  pelvis.scale.set(u, u, 0.68 * u);
  pelvis.position.y = 0.94 * u;
  group.add(pelvis);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.162 * build, 0.138 * build, 0.56, 14), shirt);
  torso.scale.set(u, u, 0.64 * u);
  torso.position.y = 1.20 * u;
  group.add(torso);

  const mkArm = (sx) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx * (0.20 * build + 0.035) * u, 1.43 * u, 0);
    group.add(pivot);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.053 * build, 0.047 * build, 0.30, 10), shirt);
    upper.position.y = -0.15 * u;
    upper.scale.setScalar(u);
    pivot.add(upper);
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.043 * build, 0.036 * build, 0.27, 10), skin);
    fore.position.y = -0.435 * u;
    fore.scale.setScalar(u);
    pivot.add(fore);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.052 * build * u, 0.115 * u, 0.035 * u), skin);
    hand.position.set(0, -0.62 * u, -0.008 * u);
    pivot.add(hand);
    return pivot;
  };
  const armL = mkArm(-1), armR = mkArm(1);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.09, 10), skin);
  neck.scale.setScalar(u);
  neck.position.y = 1.52 * u;
  group.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.118, 16, 12), skin);
  head.scale.set(0.92 * u, 1.12 * u, 0.98 * u);
  head.position.y = 1.655 * u;
  group.add(head);
  // rosto mínimo (olhos/nariz/boca) — os morphs do .glb substituem isto na fase de arte
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0135 * u, 8, 6), darkM);
    eye.position.set(sx * 0.044 * u, 1.675 * u, -0.105 * u);
    group.add(eye);
  }
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.022 * u, 0.04 * u, 0.022 * u), skin);
  nose.position.set(0, 1.635 * u, -0.115 * u);
  group.add(nose);
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.052 * u, 0.009 * u, 0.006 * u), mouthM);
  mouth.position.set(0, 1.585 * u, -0.107 * u);
  group.add(mouth);

  buildHair((appearance.cabeloEstilo || 'curto').toLowerCase(), hairM, u, group);

  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group, legL, legR, armL, armR, head, torso };
}

export function createPlayerState(x, z, y, heading) {
  return { x, z, y, heading, vy: 0, grounded: true, crouch: false, walkPhase: 0, speedNow: 0, vel: 0, steer: 0 };
}

// Movimento do jogador. Com integrate=true, move o estado direto (fallback sem Rapier).
// Com integrate=false, só calcula o deslocamento desejado (move) — quem integra é o
// KinematicCharacterController do Rapier no main.js. attributes = SAVE.player.attributes.
export function updatePlayer(st, dt, input, camYaw, groundAt, attributes, integrate = true) {
  const moving = input.f || input.b || input.l || input.r;
  const dodging = !!(input.dodge && attributes.stamina >= 20);
  const sprinting = input.sprint && moving && attributes.stamina > 1 && !input.crouch;
  if (dodging) attributes.stamina = Math.max(0, attributes.stamina - 20);
  else if (sprinting) attributes.stamina = Math.max(0, attributes.stamina - 22 * dt);
  else attributes.stamina = Math.min(100, attributes.stamina + 14 * dt);
  let speed = input.crouch ? 2.2 : (sprinting ? 7.5 : 4.2);
  if (input.block) speed *= 0.5;
  if (dodging) speed *= 2.4;

  const mf = (input.f ? 1 : 0) - (input.b ? 1 : 0);
  const mr = (input.r ? 1 : 0) - (input.l ? 1 : 0);
  const fwd = { x: -Math.sin(camYaw), z: -Math.cos(camYaw) };
  const right = { x: -fwd.z, z: fwd.x };
  let dx = fwd.x * mf + right.x * mr;
  let dz = fwd.z * mf + right.z * mr;
  let len = Math.hypot(dx, dz);
  if (dodging && len <= 0.001) {
    dx = -Math.sin(st.heading);
    dz = -Math.cos(st.heading);
    len = Math.hypot(dx, dz) || 1;
  }
  let speedNow = 0;
  const move = { x: 0, z: 0 };
  if (len > 0.001) {
    dx /= len; dz /= len;
    move.x = dx * speed * dt;
    move.z = dz * speed * dt;
    speedNow = speed;
    if (integrate) {
      st.x = THREE.MathUtils.clamp(st.x + move.x, -16000, 16000);
      st.z = THREE.MathUtils.clamp(st.z + move.z, -16000, 16000);
    }
    const target = Math.atan2(-dx, -dz);
    let diff = target - st.heading;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    st.heading += diff * Math.min(1, dt * 10);
  }

  if (integrate) {
    const gy = groundAt(st.x, st.z);
    if (input.jump && st.grounded) {
      st.vy = 4.6;
      st.grounded = false;
    }
    if (!st.grounded || st.vy > 0) {
      st.vy -= 12 * dt;
      st.y += st.vy * dt;
      if (st.y <= gy) {
        st.y = gy;
        st.vy = 0;
        st.grounded = true;
      }
    } else {
      st.y = gy;
    }
  } else if (input.jump && st.grounded) {
    st.vy = 4.6;
    st.grounded = false;
  }

  st.walkPhase += speedNow * dt * 1.9;
  st.speedNow = speedNow;
  const swing = speedNow > 0 ? Math.sin(st.walkPhase) * 0.55 * Math.min(1, speedNow / 4) : 0;
  return { swing, sprinting, dodging, move };
}

// Movimento a pé espelhando o carro (stepCar): W acelera com taper até o teto,
// S freia forte e depois engata ré, arrasto rola até parar, A/D esterçam com
// suavização e o ângulo máximo cai com a velocidade; o heading gira por
// v/L·tan(esterço). Heading do personagem: forward = (-sin, -cos), então
// esterço pra esquerda (A=+1) AUMENTA o heading (sinal oposto ao do carro,
// cuja convenção de heading é refletida). Usado sem alvo travado.
export function updatePlayerDrive(st, dt, input, groundAt, attributes, integrate = true) {
  st.vel ??= 0;
  st.steer ??= 0;
  const throttle = (input.f ? 1 : 0) - (input.b ? 1 : 0);
  const steerIn = (input.l ? 1 : 0) - (input.r ? 1 : 0); // A=+1 (esquerda), D=-1
  const sprinting = input.sprint && throttle > 0 && attributes.stamina > 1 && !input.crouch;
  const dodging = !!(input.dodge && attributes.stamina >= 20);
  if (dodging) attributes.stamina = Math.max(0, attributes.stamina - 20);
  else if (sprinting && st.vel > 1) attributes.stamina = Math.max(0, attributes.stamina - 20 * dt);
  else attributes.stamina = Math.min(100, attributes.stamina + 14 * dt);

  const maxF = input.crouch ? 2.3 : (sprinting ? 8.0 : 4.6);
  if (throttle > 0) st.vel += 9 * dt * (1 - Math.max(0, st.vel) / maxF); // taper igual ao do carro
  else if (throttle < 0) st.vel += (st.vel > 0.5 ? -14 : -5) * dt; // freio, depois ré
  st.vel -= st.vel * (input.block ? 2.4 : 0.9) * dt; // arrasto (bloqueio = freio de mão)
  if (dodging) st.vel += st.vel < -0.5 ? -3.2 : 5.2; // impulso do rolar
  st.vel = THREE.MathUtils.clamp(st.vel, -2.6, 9.5);
  if (Math.abs(st.vel) < 0.08 && throttle === 0 && !dodging) st.vel = 0;

  const maxSteer = 0.45 / (1 + Math.abs(st.vel) * 0.05);
  st.steer += (steerIn * maxSteer - st.steer) * Math.min(1, dt * 9);
  if (Math.abs(st.vel) > 0.05) {
    st.heading += (st.vel / 1.3) * Math.tan(st.steer) * dt;
    while (st.heading > Math.PI) st.heading -= 2 * Math.PI;
    while (st.heading < -Math.PI) st.heading += 2 * Math.PI;
  }

  const fx = -Math.sin(st.heading), fz = -Math.cos(st.heading);
  const move = { x: fx * st.vel * dt, z: fz * st.vel * dt };
  if (integrate) {
    st.x = THREE.MathUtils.clamp(st.x + move.x, -16000, 16000);
    st.z = THREE.MathUtils.clamp(st.z + move.z, -16000, 16000);
    const gy = groundAt(st.x, st.z);
    if (input.jump && st.grounded) {
      st.vy = 4.6;
      st.grounded = false;
    }
    if (!st.grounded || st.vy > 0) {
      st.vy -= 12 * dt;
      st.y += st.vy * dt;
      if (st.y <= gy) {
        st.y = gy;
        st.vy = 0;
        st.grounded = true;
      }
    } else {
      st.y = gy;
    }
  } else if (input.jump && st.grounded) {
    st.vy = 4.6;
    st.grounded = false;
  }

  const speedNow = Math.abs(st.vel);
  st.walkPhase += speedNow * dt * 1.9;
  st.speedNow = speedNow;
  const swing = speedNow > 0 ? Math.sin(st.walkPhase) * 0.55 * Math.min(1, speedNow / 4) : 0;
  return { swing, sprinting, dodging, move };
}
