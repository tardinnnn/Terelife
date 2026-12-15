import * as THREE from 'three';
import { buildPlayerMesh, randomAppearance } from '../player/player.js';

// NPCs genéricos (Fases 2-3, GDD 4.2/4.11): placeholders low-poly com IA básica
// (vagar pelas ruas, perseguir/fugir) e nocaute cômico com estrelinhas. Sem Rapier por ora.

let starTex = null;
function getStarTexture() {
  if (starTex) return starTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.translate(64, 64);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 52 : 23;
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = '#ffd23f';
  ctx.fill();
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = 6;
  ctx.stroke();
  starTex = new THREE.CanvasTexture(c);
  starTex.colorSpace = THREE.SRGBColorSpace;
  return starTex;
}

const TRIBE_COLORS = [0xe63946, 0x2a9d8f, 0x3a86ff, 0xffbe0b, 0x8338ec, 0xfb5607, 0x606c38];

export class NpcManager {
  constructor(scene, deps) {
    this.scene = scene;
    this.deps = deps; // {terrainHeight, events, pointNear(x,z,r,minR), onPlayerHit(dmg), dogPos()}
    this.npcs = [];
    this.spawnTimer = 0;
  }

  spawnOne(focus) {
    const pt = this.deps.pointNear(focus.x, focus.z, 260, 30);
    if (!pt) return;
    let mesh = buildPlayerMesh(randomAppearance());
    let rigMixer = null;
    const rb = this.deps.makeRocketboxWalker?.();
    if (rb) {
      // clone Rocketbox de 1 draw call no lugar das ~20 peças procedurais
      const dummy = () => new THREE.Group();
      mesh = { group: rb.group, legL: dummy(), legR: dummy(), armL: dummy(), armR: dummy() };
      rigMixer = rb.mixer;
    }
    const y = this.deps.terrainHeight(pt.x, pt.z);
    mesh.group.position.set(pt.x, y, pt.z);
    this.scene.add(mesh.group);
    const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarTexture(), transparent: true, depthTest: false }));
    star.scale.set(1.3, 1.3, 1);
    star.position.set(pt.x, y + 2.3, pt.z);
    star.visible = false;
    star.renderOrder = 25;
    this.scene.add(star);
    this.npcs.push({
      mesh, star, rigMixer, x: pt.x, z: pt.z, y, heading: Math.random() * 6.28,
      hp: 100, state: 'wander', target: null, aggroT: 0, attackCd: 0,
      dizzyT: 0, fleeT: 0, distT: 0, grabbedT: 0, armT: 0,
      walkPhase: Math.random() * 6, speedNow: 0,
    });
  }

  removeNpc(i) {
    const n = this.npcs[i];
    this.scene.remove(n.mesh.group);
    this.scene.remove(n.star);
    n.star.material.dispose();
    this.npcs.splice(i, 1);
  }

  nearestTo(from, range) {
    let best = null, bestD = range;
    for (const n of this.npcs) {
      if (n.state === 'dizzy' || n.state === 'grabbed') continue;
      const d = Math.hypot(n.x - from.x, n.z - from.z);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  makeDizzy(n, emitKnockout) {
    n.state = 'dizzy';
    n.dizzyT = 5;
    n.star.visible = true;
    n.mesh.group.rotation.x = -1.35;
    if (emitKnockout) this.deps.events.emit('player:knockout', {});
  }

  damageNpc(n, dmg, dirX, dirZ, knock) {
    n.hp -= dmg;
    n.x += dirX * knock;
    n.z += dirZ * knock;
    if (n.hp <= 0) {
      this.makeDizzy(n, true);
    } else {
      n.state = 'chase';
      n.aggroT = 10;
    }
    return true;
  }

  // Acerto em arco à frente de `from` (heading = rotação Y do mesh do jogador).
  tryHit(from, dmg, range, knock) {
    const fx = -Math.sin(from.heading), fz = -Math.cos(from.heading);
    let best = null, bestD = range;
    for (const n of this.npcs) {
      if (n.state === 'dizzy') continue;
      const dx = n.x - from.x, dz = n.z - from.z;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 0.05) continue;
      if ((dx * fx + dz * fz) / d < 0.35) continue;
      if (d < bestD) { bestD = d; best = n; }
    }
    if (!best) return false;
    return this.damageNpc(best, dmg, fx, fz, knock);
  }

  hitArea(x, z, radius, dmg) {
    let hits = 0;
    for (const n of [...this.npcs]) {
      if (n.state === 'dizzy') continue;
      const dx = n.x - x, dz = n.z - z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const ux = d > 0.01 ? dx / d : 1, uz = d > 0.01 ? dz / d : 0;
      if (this.damageNpc(n, dmg, ux, uz, 1.5)) hits++;
    }
    return hits;
  }

  pastelHit(x, z) {
    let best = null, bestD = 0.8;
    for (const n of this.npcs) {
      if (n.state === 'dizzy') continue;
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bestD) { bestD = d; best = n; }
    }
    if (!best) return false;
    this.makeDizzy(best, false);
    this.deps.events.emit('combat:pastelHit', {});
    return true;
  }

  grabNearest(from) {
    let best = null, bestD = 1.7;
    for (const n of this.npcs) {
      if (n.state === 'dizzy') continue;
      const d = Math.hypot(n.x - from.x, n.z - from.z);
      if (d < bestD) { bestD = d; best = n; }
    }
    if (!best) return null;
    best.state = 'grabbed';
    best.grabbedT = 1.5;
    return best;
  }

  distractNearest(x, z) {
    let best = null, bestD = 15;
    for (const n of this.npcs) {
      if (n.state === 'dizzy' || n.state === 'grabbed') continue;
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bestD) { bestD = d; best = n; }
    }
    if (!best) return false;
    best.state = 'distracted';
    best.distT = 6;
    return true;
  }

  barkAt(x, z) {
    let best = null, bestD = 20;
    for (const n of this.npcs) {
      if (n.state === 'dizzy' || n.state === 'grabbed') continue;
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bestD) { bestD = d; best = n; }
    }
    if (!best) return false;
    best.state = 'flee';
    best.fleeT = 3;
    return true;
  }

  update(dt, focus, onFoot) {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 1.5;
      if (this.npcs.length < 14) this.spawnOne(focus);
    }
    const ffx = Math.sin(focus.heading || 0), ffz = -Math.cos(focus.heading || 0);
    for (let i = this.npcs.length - 1; i >= 0; i--) {
      const n = this.npcs[i];
      const dPlayer = Math.hypot(n.x - focus.x, n.z - focus.z);
      if (dPlayer > 380) {
        this.removeNpc(i);
        continue;
      }
      n.attackCd = Math.max(0, n.attackCd - dt);
      n.armT = Math.max(0, n.armT - dt);

      if (n.state === 'dizzy') {
        n.dizzyT -= dt;
        n.star.position.set(n.x, n.y + 1.1, n.z);
        n.mesh.group.position.set(n.x, n.y + 0.15, n.z);
        n.speedNow = 0;
        if (n.dizzyT <= 0) {
          n.state = 'flee';
          n.fleeT = 8;
          n.mesh.group.rotation.x = 0;
          n.star.visible = false;
          n.hp = 60;
        }
        continue;
      }

      if (n.state === 'grabbed') {
        n.grabbedT -= dt;
        n.x = focus.x + ffx * 0.9;
        n.z = focus.z + ffz * 0.9;
        n.y = this.deps.terrainHeight(n.x, n.z);
        n.heading = Math.atan2(-(focus.x - n.x), -(focus.z - n.z));
        n.mesh.group.position.set(n.x, n.y, n.z);
        n.mesh.group.rotation.set(0, n.heading, 0);
        n.mesh.armL.rotation.x = Math.sin(n.walkPhase * 3) * 1.2;
        n.mesh.armR.rotation.x = -Math.sin(n.walkPhase * 3) * 1.2;
        n.walkPhase += dt * 6;
        n.speedNow = 0;
        if (n.grabbedT <= 0) this.damageNpc(n, 15, ffx, ffz, 1.6);
        continue;
      }

      if (n.state === 'distracted') {
        n.distT -= dt;
        const dog = this.deps.dogPos?.();
        if (dog) {
          const target = Math.atan2(-(dog.x - n.x), -(dog.z - n.z));
          let diff = target - n.heading;
          while (diff > Math.PI) diff -= 2 * Math.PI;
          while (diff < -Math.PI) diff += 2 * Math.PI;
          n.heading += diff * Math.min(1, dt * 6);
        }
        n.y = this.deps.terrainHeight(n.x, n.z);
        n.mesh.group.position.set(n.x, n.y, n.z);
        n.mesh.group.rotation.set(0, n.heading, 0);
        n.speedNow = 0;
        if (n.distT <= 0) n.state = 'wander';
        continue;
      }

      // eslint-disable-next-line no-useless-assignment -- defaults dos ramos abaixo
      let tx = null, tz = null, speed = 1.6;
      if (n.state === 'chase' && onFoot) {
        tx = focus.x; tz = focus.z; speed = 3.3;
        n.aggroT -= dt;
        if (n.aggroT <= 0) n.state = 'wander';
        if (dPlayer < 1.6 && n.attackCd <= 0) {
          n.attackCd = 1.3;
          n.armT = 0.3;
          this.deps.onPlayerHit(8);
        }
      } else if (n.state === 'flee') {
        n.fleeT -= dt;
        speed = 4.2;
        const ax = n.x - focus.x, az = n.z - focus.z;
        const al = Math.hypot(ax, az) || 1;
        tx = n.x + (ax / al) * 30;
        tz = n.z + (az / al) * 30;
        if (n.fleeT <= 0) n.state = 'wander';
      } else {
        n.state = 'wander';
        if (!n.target || Math.hypot(n.target.x - n.x, n.target.z - n.z) < 2.5) {
          n.target = this.deps.pointNear(n.x, n.z, 70, 5) || { x: n.x, z: n.z };
        }
        tx = n.target.x; tz = n.target.z; speed = 1.6;
      }

      const dx = tx - n.x, dz = tz - n.z;
      const dist = Math.hypot(dx, dz);
      let speedNow = 0;
      if (dist > 0.4) {
        const step = Math.min(dist, speed * dt);
        n.x += (dx / dist) * step;
        n.z += (dz / dist) * step;
        speedNow = step / Math.max(dt, 0.001);
        const target = Math.atan2(-dx, -dz);
        let diff = target - n.heading;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        n.heading += diff * Math.min(1, dt * 8);
      }
      n.y = this.deps.terrainHeight(n.x, n.z);
      n.walkPhase += speedNow * dt * 1.9;
      const swing = (speedNow > 0 ? Math.sin(n.walkPhase) * 0.55 * Math.min(1, speedNow / 4) : 0) * (dPlayer > 140 ? 0 : 1);
      n.mesh.group.position.set(n.x, n.y, n.z);
      n.mesh.group.rotation.set(0, n.heading, 0);
      n.mesh.legL.rotation.x = swing;
      n.mesh.legR.rotation.x = -swing;
      n.mesh.armL.rotation.x = -swing * 0.8;
      n.mesh.armR.rotation.x = n.armT > 0 ? -2.2 : swing * 0.8;
      if (n.rigMixer) {
        n.rigMixer.timeScale = Math.min(2, Math.max(0.5, speedNow / 1.6));
        if (dPlayer < 100) n.rigMixer.update(dt);
      }
      n.speedNow = speedNow;
    }
  }
}
