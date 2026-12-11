import * as THREE from 'three';
import { buildCarMesh } from '../vehicles/vehicleMesh.js';
import { nearestNode, shortestPath } from './roadGraph.js';

// Tráfego da Fase 3 (GDD 4.11): carros de IA seguindo rotas no grafo dos blocos carregados,
// mantendo ~10 vivos perto do jogador. Semáforos ficam pra depois (GDD §7).
const CAR_COLORS = [0x8a8d90, 0x3d4c63, 0x6e1f1a, 0xd8d8d2, 0x22242a, 0x51624e, 0x7a5c2e, 0x36455a, 0xb8b4ac, 0x53191f];

export class TrafficManager {
  constructor(scene, deps) {
    this.scene = scene;
    this.deps = deps; // {getGraph, roadHeightAt, pointOnRoadNear(x,z,minR,maxR)}
    this.cars = [];
    this.spawnTimer = 0;
  }

  spawnOne(focus) {
    const graph = this.deps.getGraph();
    if (!graph || !graph.nodes.size) return;
    const pt = this.deps.pointOnRoadNear(focus.x, focus.z, 160, 420);
    if (!pt) return;
    const start = nearestNode(graph, pt.x, pt.z);
    if (!start) return;
    let goal = null;
    const nodes = [...graph.nodes.values()];
    for (let i = 0; i < 20; i++) {
      const cand = nodes[Math.floor(Math.random() * nodes.length)];
      const d = Math.hypot(cand.x - start.x, cand.z - start.z);
      if (d > 700 && d < 2500) { goal = cand; break; }
    }
    if (!goal) return;
    const path = shortestPath(graph, start.key, goal.key);
    if (!path || !path.length) return;
    const mesh = this.deps.makeCarMesh?.() || buildCarMesh(CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)]);
    const sx = pt.laneX ?? pt.x, sz = pt.laneZ ?? pt.z;
    mesh.group.position.set(sx, this.deps.roadHeightAt(sx, sz), sz);
    this.scene.add(mesh.group);
    this.cars.push({
      mesh, x: sx, z: sz, heading: pt.heading, speed: 0,
      cruise: 8 + Math.random() * 5, path, segI: 0, nodeKey: start.key, lane: pt.lane,
    });
  }

  targetPoint(car) {
    const edge = car.path[car.segI];
    const graph = this.deps.getGraph();
    const otherKey = edge.a === car.nodeKey ? edge.b : edge.a;
    const node = graph.nodes.get(otherKey);
    if (!node) return null;
    const seg = edge.seg;
    const L = Math.max(0.001, seg.len);
    const dirX = (seg.bx - seg.ax) / L, dirZ = (seg.bz - seg.az) / L;
    const travelDirX = edge.a === car.nodeKey ? dirX : -dirX;
    const travelDirZ = edge.a === car.nodeKey ? dirZ : -dirZ;
    return {
      x: node.x + (-travelDirZ) * car.lane,
      z: node.z + travelDirX * car.lane,
      otherKey,
    };
  }

  update(dt, focus) {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 1.2;
      if (this.cars.length < 6) this.spawnOne(focus); // teto menor: carro BK é pesado (200k tris antes de decimar)
    }
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (Math.hypot(c.x - focus.x, c.z - focus.z) > 650 || c.segI >= c.path.length) {
        this.scene.remove(c.mesh.group);
        this.cars.splice(i, 1);
        continue;
      }
      // longe do jogador: atualiza em fatias de 0,3 s (ninguém vê a diferença)
      let cdt = dt;
      if (Math.hypot(c.x - focus.x, c.z - focus.z) > 180) {
        c._acc = (c._acc || 0) + dt;
        if (c._acc < 0.3) continue;
        cdt = c._acc;
        c._acc = 0;
      }
      const tp = this.targetPoint(c);
      if (!tp) continue;
      const dx = tp.x - c.x, dz = tp.z - c.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 5) {
        c.nodeKey = tp.otherKey;
        c.segI++;
        continue;
      }
      const desired = Math.atan2(dx, -dz);
      let diff = desired - c.heading;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      const maxTurn = 1.1 * cdt;
      c.heading += THREE.MathUtils.clamp(diff, -maxTurn, maxTurn);
      const targetSpeed = Math.abs(diff) > 0.5 ? 4 : c.cruise;
      c.speed += (targetSpeed - c.speed) * Math.min(1, cdt * 2);
      const fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
      c.x += fx * c.speed * cdt;
      c.z += fz * c.speed * cdt;
      const y = this.deps.roadHeightAt(c.x, c.z);
      const yF = this.deps.roadHeightAt(c.x + fx * 1.45, c.z + fz * 1.45);
      const yB = this.deps.roadHeightAt(c.x - fx * 1.45, c.z - fz * 1.45);
      c.mesh.group.position.set(c.x, y, c.z);
      c.mesh.group.rotation.y = -c.heading;
      c.mesh.group.rotation.x = Math.atan2(yF - yB, 2.9);
      for (const w of c.mesh.wheels) {
        if (w.front) w.pivot.rotation.y = THREE.MathUtils.clamp(diff * 0.6, -0.5, 0.5);
        w.spinner.rotation.x += (c.speed / 0.34) * cdt;
      }
    }
  }
}
