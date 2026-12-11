import * as THREE from 'three';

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

export class Caramelo {
  constructor(scene, deps) {
    this.scene = scene;
    this.deps = deps; // {terrainHeight, roadHeightAt, events}
    this.mesh = buildCarameloMesh();
    scene.add(this.mesh.group);
    this.state = { x: 0, z: 0, y: 0, heading: 0, mode: 'follow', walkPhase: 0, wagPhase: 0, speedNow: 0 };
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
      const fx = Math.sin(ctx.carHeading), fz = -Math.cos(ctx.carHeading);
      const rx = -fz, rz = fx;
      const px = ctx.carPos.x + fx * 0.3 + rx * 0.45;
      const pz = ctx.carPos.z + fz * 0.3 + rz * 0.45;
      s.x = px; s.z = pz;
      s.y = this.deps.roadHeightAt(px, pz) + 0.82;
      s.heading = Math.atan2(-fx, -fz);
      g.position.set(px, s.y, pz);
      g.rotation.set(0, s.heading, 0);
      for (const leg of this.mesh.legs) leg.rotation.x = -1.1;
      s.wagPhase += dt * 6;
      this.mesh.tailPivot.rotation.y = Math.sin(s.wagPhase) * 0.5;
      s.speedNow = 0;
      return;
    }

    for (const leg of this.mesh.legs) leg.rotation.x = 0;
    const pf = { x: Math.sin(ctx.playerHeading), z: -Math.cos(ctx.playerHeading) };
    const pr = { x: -pf.z, z: pf.x };
    const target = {
      x: ctx.playerPos.x - pf.x * 1.8 + pr.x * 0.8,
      z: ctx.playerPos.z - pf.z * 1.8 + pr.z * 0.8,
    };
    const dist = Math.hypot(target.x - s.x, target.z - s.z);

    if (s.mode === 'stay') {
      s.heading = Math.atan2(-(ctx.playerPos.x - s.x), -(ctx.playerPos.z - s.z));
      s.wagPhase += dt * 4;
      s.speedNow = 0;
    } else {
      if (dist > 25) {
        s.x = target.x; s.z = target.z;
      } else if (dist > 0.6) {
        const speed = dist > 8 ? 7.5 : 3.4;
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
      } else {
        s.speedNow = 0;
      }
      s.wagPhase += dt * (s.speedNow > 0 ? 10 : 5);
    }

    s.y = this.deps.terrainHeight(s.x, s.z);
    g.position.set(s.x, s.y, s.z);
    g.rotation.set(0, s.heading, 0);
    this.mesh.tailPivot.rotation.y = Math.sin(s.wagPhase) * 0.5;
  }
}
