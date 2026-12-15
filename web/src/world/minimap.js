// Minimapa (HUD): base desenhada das vias carregadas + recorte do JPG do
// município centrado no jogador, com marcador do jogador e alvo da missão.
// Extraído do main.js (fatia 2) — segmentos são alimentados por fora
// (rebuildNamedAndMinimap empurra os segs dos blocos carregados).
export class Minimap {
  constructor(canvas, deps) {
    this.ctx = canvas.getContext('2d');
    this.origin = deps.origin;
    this.metersPerDegLon = deps.metersPerDegLon;
    this.metersPerDegLat = deps.metersPerDegLat;
    this.worldHalf = deps.worldHalf;
    this.missionTargetPos = deps.missionTargetPos;
    this.segments = []; // [ax, az, bx, bz] em coordenadas de mundo
    this.img = null;
    this.base = null;
  }

  // baixa o JPG do município em segundo plano (3 tentativas, timeout de 20 s cada)
  async load() {
    for (let attempt = 0; attempt < 3 && !this.img; attempt++) {
      try {
        this.img = await Promise.race([
          new Promise((res, rej) => {
            const im = new Image();
            im.onload = () => res(im);
            im.onerror = rej;
            im.src = './data/minimap.jpg';
          }),
          new Promise((_, rej) => setTimeout(rej, 20000)),
        ]);
      } catch {
        this.img = null; /* tenta de novo */
      }
    }
  }

  // base redesenhada das vias (chamado no rebuild debounced dos blocos)
  renderBase() {
    this.base = document.createElement('canvas');
    this.base.width = this.base.height = 440;
    const c = this.base.getContext('2d');
    const WORLD_HALF = this.worldHalf;
    c.fillStyle = '#14201a';
    c.fillRect(0, 0, 440, 440);
    const scale = 440 / (WORLD_HALF * 2);
    c.strokeStyle = 'rgba(200,215,200,0.55)';
    c.lineWidth = 1.4;
    c.beginPath();
    for (const [ax, az, bx, bz] of this.segments) {
      c.moveTo((ax + WORLD_HALF) * scale, (az + WORLD_HALF) * scale);
      c.lineTo((bx + WORLD_HALF) * scale, (bz + WORLD_HALF) * scale);
    }
    c.stroke();
  }

  draw(st) {
    const WORLD_HALF = this.worldHalf;
    const mmCtx = this.ctx;
    const scale = 220 / (WORLD_HALF * 2);
    mmCtx.clearRect(0, 0, 220, 220);
    if (this.img) {
      // recorte do JPG do município centrado no jogador (±WORLD_HALF metros)
      const BB = { w: -43.4, e: -42.6, n: -22.3, s: -22.9 };
      const lonW = this.origin.lon + (st.x - WORLD_HALF) / this.metersPerDegLon;
      const lonE = this.origin.lon + (st.x + WORLD_HALF) / this.metersPerDegLon;
      const latN = this.origin.lat + WORLD_HALF / this.metersPerDegLat;
      const latS = this.origin.lat - WORLD_HALF / this.metersPerDegLat;
      const iw = this.img.width,
        ih = this.img.height;
      const sx = ((lonW - BB.w) / (BB.e - BB.w)) * iw;
      const sw = ((lonE - lonW) / (BB.e - BB.w)) * iw;
      const sy = ((BB.n - latN) / (BB.n - BB.s)) * ih;
      const sh = ((latN - latS) / (BB.n - BB.s)) * ih;
      const cx0 = Math.max(0, sx),
        cy0 = Math.max(0, sy);
      const cx1 = Math.min(iw, sx + sw),
        cy1 = Math.min(ih, sy + sh);
      if (cx1 - cx0 > 4 && cy1 - cy0 > 4) {
        mmCtx.drawImage(this.img, cx0, cy0, cx1 - cx0, cy1 - cy0, 0, 0, 220, 220);
      } else if (this.base) {
        mmCtx.drawImage(this.base, 0, 0, 220, 220);
      }
    } else if (this.base) {
      mmCtx.drawImage(this.base, 0, 0, 220, 220);
    } else {
      return;
    }
    const px = (st.x + WORLD_HALF) * scale,
      pz = (st.z + WORLD_HALF) * scale;
    const fx = Math.sin(st.heading),
      fz = -Math.cos(st.heading);
    mmCtx.strokeStyle = '#ffd23f';
    mmCtx.lineWidth = 2.5;
    mmCtx.beginPath();
    mmCtx.moveTo(px, pz);
    mmCtx.lineTo(px + fx * 12, pz + fz * 12);
    mmCtx.stroke();
    const mTarget = this.missionTargetPos();
    if (mTarget) {
      const mx = (mTarget.x + WORLD_HALF) * scale,
        mz = (mTarget.z + WORLD_HALF) * scale;
      if (mx >= -10 && mx <= 230 && mz >= -10 && mz <= 230) {
        mmCtx.strokeStyle = '#ffd23f';
        mmCtx.lineWidth = 2.5;
        mmCtx.beginPath();
        mmCtx.arc(mx, mz, 7, 0, Math.PI * 2);
        mmCtx.stroke();
        mmCtx.fillStyle = '#ffd23f';
        mmCtx.beginPath();
        mmCtx.arc(mx, mz, 2.5, 0, Math.PI * 2);
        mmCtx.fill();
      }
    }
    mmCtx.fillStyle = '#ffd23f';
    mmCtx.beginPath();
    mmCtx.arc(px, pz, 4, 0, Math.PI * 2);
    mmCtx.fill();
    mmCtx.fillStyle = 'rgba(255,255,255,0.85)';
    mmCtx.font = 'bold 13px sans-serif';
    mmCtx.fillText('N', 8, 18);
  }
}
