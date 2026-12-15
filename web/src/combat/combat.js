import * as THREE from 'three';

// Combate arcade estilo Bully (GDD 4.2): soco fraco (clique), forte (segurar),
// chute (K), bloqueio (botão direito), esquiva (L, via dodgeQueued no main),
// lock-on suave (Tab), especiais (1-4) e armas improvisadas não letais (V cicla).
// Sem sangue: nocaute = tonto com estrelinhas (ver npc.js).
export const WEAPON_INFO = {
  baguete: { name: 'Baguete', bonus: 6, durability: 12 },
  pa: { name: 'Pá de pedreiro', bonus: 14, durability: 10 },
  bengala: { name: 'Bengala', bonus: 10, durability: 14 },
  'guarda-chuva': { name: 'Guarda-chuva', bonus: 8, durability: 16 },
};

function ensureCombat(save) {
  save.combat ??= {
    specials: { pastelada: true, chinelada: false, bolsada: false, abraco: false },
    weapons: [{ type: 'baguete', durability: WEAPON_INFO.baguete.durability }],
    equipped: 0,
    stats: { kos: 0, blocked: 0 },
  };
  return save.combat;
}

export class CombatSystem {
  constructor(deps) {
    this.deps = deps; // {playerState, events, save, npcs, scene, terrainHeight, onWeaponChange}
    ensureCombat(deps.save);
    this.blocking = false;
    this.charging = false;
    this.charge = 0;
    this.armT = 0;
    this.armDur = 0.22;
    this.punchCd = 0;
    this.lockTarget = null;
    this.grabbed = null;
    this.specialCds = { pastelada: 0, chinelada: 0, bolsada: 0, abraco: 0 };
    this.projectiles = [];
  }

  equipped() {
    const c = ensureCombat(this.deps.save);
    return c.weapons[c.equipped] || null;
  }

  cycleWeapon() {
    const c = ensureCombat(this.deps.save);
    if (c.weapons.length < 2) return;
    c.equipped = (c.equipped + 1) % c.weapons.length;
    this.deps.events.emit('combat:weaponCycle', { type: c.weapons[c.equipped].type });
    this.deps.onWeaponChange?.();
  }

  addWeapon(type) {
    const c = ensureCombat(this.deps.save);
    if (c.weapons.length >= 4 || !WEAPON_INFO[type]) return false;
    c.weapons.push({ type, durability: WEAPON_INFO[type].durability });
    if (c.weapons.length === 1) c.equipped = 0;
    this.deps.events.emit('combat:weaponPickup', { type });
    this.deps.onWeaponChange?.();
    return true;
  }

  damageWeapon() {
    const c = ensureCombat(this.deps.save);
    const w = c.weapons[c.equipped];
    if (!w) return;
    w.durability--;
    if (w.durability <= 0) {
      const t = w.type;
      c.weapons.splice(c.equipped, 1);
      c.equipped = Math.max(0, Math.min(c.equipped, c.weapons.length - 1));
      this.deps.events.emit('combat:weaponBreak', { type: t });
      this.deps.onWeaponChange?.();
    }
  }

  validLock() {
    const n = this.lockTarget;
    if (!n || n.state === 'dizzy') { this.lockTarget = null; return null; }
    const p = this.deps.playerState;
    if (!p || Math.hypot(n.x - p.x, n.z - p.z) > 15) { this.lockTarget = null; return null; }
    return n;
  }

  toggleLock() {
    if (this.validLock()) {
      this.lockTarget = null;
      this.deps.events.emit('combat:lockOff', {});
      return;
    }
    this.lockTarget = this.deps.playerState ? this.deps.npcs.nearestTo(this.deps.playerState, 12) : null;
    this.deps.events.emit(this.lockTarget ? 'combat:lockOn' : 'combat:lockMiss', {});
  }

  faceLock() {
    const n = this.validLock();
    if (!n) return;
    const p = this.deps.playerState;
    p.heading = Math.atan2(-(n.x - p.x), -(n.z - p.z));
  }

  mouseDown(button) {
    if (button === 2) {
      this.blocking = true;
      return;
    }
    if (button !== 0) return;
    this.charging = true;
    this.charge = 0;
  }

  cancelCharge() {
    this.charging = false;
    this.charge = 0;
  }

  mouseUp(button) {
    if (button === 2) {
      this.blocking = false;
      return;
    }
    if (button !== 0 || !this.charging) return;
    this.charging = false;
    const strong = this.charge >= 0.45;
    this.charge = 0;
    this.punch(strong);
  }

  punch(strong) {
    if (this.punchCd > 0 || !this.deps.playerState) return;
    const attrs = this.deps.save.player.attributes;
    const cost = strong ? 25 : 8;
    if (attrs.stamina < cost) return;
    attrs.stamina = Math.max(0, attrs.stamina - cost);
    this.punchCd = strong ? 0.55 : 0.32;
    this.armT = strong ? 0.35 : 0.22;
    this.armDur = this.armT;
    this.faceLock();
    this.deps.events.emit(strong ? 'combat:strongPunch' : 'combat:punch', {});
    const w = this.equipped();
    const bonus = w ? WEAPON_INFO[w.type].bonus : 0;
    const hit = this.deps.npcs.tryHit(this.deps.playerState, (strong ? 34 : 18) + bonus, strong ? 2.2 : 1.7, strong ? 2.0 : 1.1);
    if (hit) this.damageWeapon();
  }

  kick() {
    if (this.punchCd > 0 || !this.deps.playerState) return;
    const attrs = this.deps.save.player.attributes;
    if (attrs.stamina < 18) return;
    attrs.stamina = Math.max(0, attrs.stamina - 18);
    this.punchCd = 0.6;
    this.armT = 0.3;
    this.armDur = 0.3;
    this.faceLock();
    this.deps.events.emit('combat:kick', {});
    this.deps.npcs.tryHit(this.deps.playerState, 26, 2.0, 1.8);
  }

  spendStamina(cost) {
    const attrs = this.deps.save.player.attributes;
    if (attrs.stamina < cost) return false;
    attrs.stamina = Math.max(0, attrs.stamina - cost);
    return true;
  }

  specialPastelada() {
    const c = ensureCombat(this.deps.save);
    if (!c.specials.pastelada || this.specialCds.pastelada > 0 || !this.deps.playerState) return;
    if (!this.spendStamina(30)) return;
    this.specialCds.pastelada = 6;
    this.faceLock();
    const p = this.deps.playerState;
    const fx = -Math.sin(p.heading), fz = -Math.cos(p.heading);
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xd9a066, roughness: 0.8 })
    );
    mesh.scale.set(1.4, 0.55, 1);
    mesh.castShadow = true;
    const x = p.x + fx * 0.6, z = p.z + fz * 0.6;
    mesh.position.set(x, p.y + 1.4, z);
    this.deps.scene.add(mesh);
    this.projectiles.push({ mesh, x, z, vx: fx * 14, vz: fz * 14, life: 2.5 });
    this.armT = 0.3;
    this.armDur = 0.3;
    this.deps.events.emit('combat:pastelada', {});
  }

  specialChinelada() {
    const c = ensureCombat(this.deps.save);
    if (!c.specials.chinelada || this.specialCds.chinelada > 0 || !this.deps.playerState) return;
    if (!this.spendStamina(30)) return;
    this.specialCds.chinelada = 5;
    this.faceLock();
    const p = this.deps.playerState;
    const fx = -Math.sin(p.heading), fz = -Math.cos(p.heading);
    p.x = THREE.MathUtils.clamp(p.x + fx * 2.2, -16000, 16000);
    p.z = THREE.MathUtils.clamp(p.z + fz * 2.2, -16000, 16000);
    p.y = this.deps.terrainHeight(p.x, p.z);
    this.armT = 0.35;
    this.armDur = 0.35;
    this.deps.events.emit('combat:chinelada', {});
    if (this.deps.npcs.tryHit(p, 34, 2.0, 2.2)) this.damageWeapon();
  }

  specialBolsada() {
    const c = ensureCombat(this.deps.save);
    if (!c.specials.bolsada || this.specialCds.bolsada > 0 || !this.deps.playerState) return;
    if (!this.spendStamina(40)) return;
    this.specialCds.bolsada = 8;
    this.faceLock();
    const p = this.deps.playerState;
    this.deps.npcs.hitArea(p.x, p.z, 2.5, 20);
    this.armT = 0.35;
    this.armDur = 0.35;
    this.deps.events.emit('combat:bolsada', {});
  }

  specialAbraco() {
    const c = ensureCombat(this.deps.save);
    if (!c.specials.abraco || !this.deps.playerState) return;
    if (this.grabbed) {
      this.grabbed = null; // o manager solta sozinho quando o timer acaba; aqui só marca o gesto
      return;
    }
    if (this.specialCds.abraco > 0) return;
    this.faceLock();
    const n = this.deps.npcs.grabNearest(this.deps.playerState, this.deps.playerState.heading);
    if (!n) return;
    if (!this.spendStamina(25)) return;
    this.specialCds.abraco = 6;
    this.grabbed = n;
    this.deps.events.emit('combat:grab', {});
  }

  update(dt) {
    this.punchCd = Math.max(0, this.punchCd - dt);
    if (this.charging) this.charge += dt;
    if (this.armT > 0) this.armT -= dt;
    for (const k in this.specialCds) this.specialCds[k] = Math.max(0, this.specialCds[k] - dt);
    if (this.grabbed && this.grabbed.state !== 'grabbed') this.grabbed = null;
    if (this.lockTarget && !this.validLock()) this.lockTarget = null;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;
      pr.mesh.position.set(pr.x, this.deps.terrainHeight(pr.x, pr.z) + 1.4, pr.z);
      pr.mesh.rotation.x += dt * 10;
      pr.mesh.rotation.z += dt * 6;
      const hit = this.deps.npcs.pastelHit(pr.x, pr.z);
      if (hit || pr.life <= 0) {
        this.deps.scene.remove(pr.mesh);
        pr.mesh.geometry.dispose();
        pr.mesh.material.dispose();
        this.projectiles.splice(i, 1);
      }
    }
  }
}
