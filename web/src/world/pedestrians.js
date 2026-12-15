import * as THREE from 'three';
import { buildPlayerMesh, randomAppearance } from '../player/player.js';
import { nodeKeyOf } from './roadGraph.js';

// Pedestres da Fase 3 (GDD 4.11): andam pelas calçadas dos blocos carregados,
// trocam de via nos cruzamentos e às vezes atravessam fora da faixa.
const SHIRT_COLORS = [0xe63946, 0x457b9d, 0x2a9d8f, 0xe9c46a, 0xf4a261, 0x9b2226, 0x606c38];

export class PedestrianManager {
  constructor(scene, deps) {
    this.scene = scene;
    this.deps = deps; // {terrainHeight, getGraph, pointOnRoadNear, makeRocketboxWalker?() -> {group, mixer}|null}
    this.walkers = [];
    this.maxWalkers = 8;
    this.spawnTimer = 0;
  }

  spawnOne(focus) {
    const pt = this.deps.pointOnRoadNear(focus.x, focus.z, 45, 280);
    if (!pt || !pt.seg) return;
    let mesh = buildPlayerMesh(randomAppearance());
    let rigMixer = null;
    const rb = this.deps.makeRocketboxWalker?.();
    if (rb) {
      // Rocketbox: malha skinned animada pelo mixer (sem pivôs procedurais)
      const dummy = () => new THREE.Group();
      mesh = { group: rb.group, legL: dummy(), legR: dummy(), armL: dummy(), armR: dummy() };
      rigMixer = rb.mixer;
    }
    this.scene.add(mesh.group);
    this.walkers.push({
      mesh, rigMixer, seg: pt.seg, t: pt.t, side: pt.side,
      dir: Math.random() > 0.5 ? 1 : -1,
      speed: 1.2 + Math.random() * 0.6,
      x: pt.x, z: pt.z, y: 0, heading: 0, walkPhase: Math.random() * 6,
    });
  }

  posOnSeg(w) {
    const s = w.seg;
    const L = Math.max(0.001, s.len);
    const dx = (s.bx - s.ax) / L, dz = (s.bz - s.az) / L;
    const px = -dz, pz = dx;
    const off = (s.width / 2 + 1.6) * w.side;
    return {
      x: s.ax + (s.bx - s.ax) * w.t + px * off,
      z: s.az + (s.bz - s.az) * w.t + pz * off,
      dirX: dx * w.dir, dirZ: dz * w.dir,
    };
  }

  nextSeg(w) {
    const graph = this.deps.getGraph();
    if (!graph) return false;
    const endX = w.dir > 0 ? w.seg.bx : w.seg.ax;
    const endZ = w.dir > 0 ? w.seg.bz : w.seg.az;
    const key = nodeKeyOf(endX, endZ);
    const node = graph.nodes.get(key);
    if (!node || !node.segs.length) return false;
    const options = node.segs.filter((e) => e.seg !== w.seg);
    if (Math.random() < 0.15) w.side = -w.side; // atravessa fora da faixa de vez em quando
    if (!options.length) return false;
    const e = options[Math.floor(Math.random() * options.length)];
    w.seg = e.seg;
    const atA = Math.hypot(endX - w.seg.ax, endZ - w.seg.az) < Math.hypot(endX - w.seg.bx, endZ - w.seg.bz);
    w.t = atA ? 0 : 1;
    w.dir = atA ? 1 : -1;
    return true;
  }

  update(dt, focus) {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 1.0;
      if (this.walkers.length < (this.maxWalkers ?? 8)) this.spawnOne(focus); // teto por preset (Baixo 5 / Médio 8 / Alto 12)
    }
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i];
      if (Math.hypot(w.x - focus.x, w.z - focus.z) > 380) {
        this.scene.remove(w.mesh.group);
        this.walkers.splice(i, 1);
        continue;
      }
      w.t += (w.dir * w.speed * dt) / Math.max(0.001, w.seg.len);
      if (w.t > 1 || w.t < 0) {
        w.t = THREE.MathUtils.clamp(w.t, 0, 1);
        if (!this.nextSeg(w)) w.dir = -w.dir;
      }
      const p = this.posOnSeg(w);
      w.x = p.x; w.z = p.z;
      w.y = this.deps.terrainHeight(w.x, w.z);
      const target = Math.atan2(-p.dirX, -p.dirZ);
      let diff = target - w.heading;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      w.heading += diff * Math.min(1, dt * 8);
      w.walkPhase += w.speed * dt * 1.9;
      const swing = Math.sin(w.walkPhase) * 0.55;
      w.mesh.group.position.set(w.x, w.y, w.z);
      w.mesh.group.rotation.set(0, w.heading, 0);
      if (w.rigMixer) {
        if (Math.hypot(w.x - focus.x, w.z - focus.z) < 70) w.rigMixer.update(dt); // longe: congela animação do rig
      } else {
        w.mesh.legL.rotation.x = swing;
        w.mesh.legR.rotation.x = -swing;
        w.mesh.armL.rotation.x = -swing * 0.8;
        w.mesh.armR.rotation.x = swing * 0.8;
      }
    }
  }
}
