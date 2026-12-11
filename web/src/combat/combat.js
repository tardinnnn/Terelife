// Combate arcade estilo Bully (GDD 4.2): soco fraco (clique), forte (segurar),
// chute (K), bloqueio (botão direito) e esquiva/rolar (L, via dodgeQueued no main).
// Sem sangue: nocaute = tonto com estrelinhas por ~5 s (ver npc.js).
export class CombatSystem {
  constructor(deps) {
    this.deps = deps; // {playerState, events, save, npcs}
    this.blocking = false;
    this.charging = false;
    this.charge = 0;
    this.armT = 0;
    this.armDur = 0.22;
    this.punchCd = 0;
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
    this.deps.events.emit(strong ? 'combat:strongPunch' : 'combat:punch', {});
    this.deps.npcs.tryHit(this.deps.playerState, strong ? 34 : 18, strong ? 2.2 : 1.7, strong ? 2.0 : 1.1);
  }

  kick() {
    if (this.punchCd > 0 || !this.deps.playerState) return;
    const attrs = this.deps.save.player.attributes;
    if (attrs.stamina < 18) return;
    attrs.stamina = Math.max(0, attrs.stamina - 18);
    this.punchCd = 0.6;
    this.armT = 0.3;
    this.armDur = 0.3;
    this.deps.events.emit('combat:kick', {});
    this.deps.npcs.tryHit(this.deps.playerState, 26, 2.0, 1.8);
  }

  update(dt) {
    this.punchCd = Math.max(0, this.punchCd - dt);
    if (this.charging) this.charge += dt;
    if (this.armT > 0) this.armT -= dt;
  }
}
