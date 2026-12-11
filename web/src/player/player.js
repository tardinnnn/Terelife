import * as THREE from 'three';

// Personagem do jogador (Fase 1, GDD 4.1/4.2) — placeholder low-poly até a fase de arte (.glb).
// Slots de aparência vêm do SAVE (player.appearance): cabeca (boné), tronco, pernas, pes.
export function buildPlayerMesh(appearance = {}) {
  const skin = new THREE.MeshStandardMaterial({ color: appearance.skin || 0xd9a066, roughness: 0.8 });
  const shirt = new THREE.MeshStandardMaterial({ color: appearance.tronco || 0x2a9d8f, roughness: 0.9 });
  const pants = new THREE.MeshStandardMaterial({ color: appearance.pernas || 0x2b3a55, roughness: 0.9 });
  const shoe = new THREE.MeshStandardMaterial({ color: appearance.pes || 0x222222, roughness: 0.9 });
  const group = new THREE.Group();

  const mkLeg = (sx) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.11, 0.95, 0);
    group.add(pivot);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.85, 0.18), pants);
    leg.position.y = -0.42;
    pivot.add(leg);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.09, 0.28), shoe);
    foot.position.set(0, -0.9, -0.04);
    pivot.add(foot);
    return pivot;
  };
  const legL = mkLeg(-1), legR = mkLeg(1);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.26), shirt);
  torso.position.set(0, 1.26, 0);
  group.add(torso);

  const mkArm = (sx) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.31, 1.5, 0);
    group.add(pivot);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.62, 0.15), shirt);
    arm.position.y = -0.28;
    pivot.add(arm);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.13), skin);
    hand.position.y = -0.62;
    pivot.add(hand);
    return pivot;
  };
  const armL = mkArm(-1), armR = mkArm(1);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), skin);
  head.position.set(0, 1.74, 0);
  group.add(head);
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.18, 0.09, 12),
    new THREE.MeshStandardMaterial({ color: appearance.cabeca || 0xe63946, roughness: 0.9 })
  );
  cap.position.set(0, 1.88, 0);
  group.add(cap);

  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group, legL, legR, armL, armR, head };
}

export function createPlayerState(x, z, y, heading) {
  return { x, z, y, heading, vy: 0, grounded: true, crouch: false, walkPhase: 0, speedNow: 0 };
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
