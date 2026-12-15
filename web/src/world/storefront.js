import * as THREE from 'three';

// Fachadas de loja (GDD 4.13): textura gerada por estabelecimento — letreiro com o
// nome real do lugar + "interior falso" pintado (prateleiras, balcão, luz quente),
// sem modelar o interior. É o substituto procedural da foto retificada de fachada
// até as fotos entrarem no pipeline. Pool de 10 planos perto do jogador, virados
// pra rua mais próxima.
const POOL_SIZE = 10;

// Marcas reais viram nomes fictícios (GDD 1.1): vale pra fachada e pros popups.
const BRAND_MAP = [
  [/shell/i, 'Posto Serrano'],
  [/ipiranga/i, 'Posto Colina'],
  [/petrobr[aá]s/i, 'Posto Serra Azul'],
  [/\bale\b/i, 'Posto Vale'],
  [/subway/i, 'Sanduíche Express'],
  [/mc\s?donald/i, 'Lanche Feliz'],
  [/burger king/i, 'Rei do Lanche'],
  [/starbucks/i, 'Café Serra'],
  [/drogasil/i, 'Farmácia Serra'],
  [/raia\b/i, 'Farmácia Raio'],
];
export function fictionalBrandName(name) {
  if (!name) return name;
  for (const [re, repl] of BRAND_MAP) if (re.test(name)) return repl;
  return name;
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRand(seed) {
  let a = seed || 1;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

const texCache = new Map();

function storefrontKey(name, category) {
  return `${fictionalBrandName(name)}|${category}`;
}

// textura já gerada (sem gerar): o refresh da fachada limita quantas texturas
// novas nascem por ciclo — gerar até 10 canvas de uma vez era spike de quadro
export function cachedStorefrontTexture(name, category) {
  return texCache.get(storefrontKey(name, category)) || null;
}

export function storefrontTexture(name, category) {
  name = fictionalBrandName(name);
  const key = `${name}|${category}`;
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const x = c.getContext('2d');
  const rnd = seededRand(hashStr(key));
  const warm = 0.45 + rnd() * 0.3;

  // interior: fundo quente + parede ao fundo
  const wallGrad = x.createLinearGradient(0, 0, 0, 256);
  wallGrad.addColorStop(0, '#cbb59a');
  wallGrad.addColorStop(0.75, '#8a6f52');
  wallGrad.addColorStop(1, '#5e4a35');
  x.fillStyle = wallGrad;
  x.fillRect(0, 0, 512, 256);

  // prateleiras com produtos ao fundo
  for (let shelf = 0; shelf < 3; shelf++) {
    const y = 96 + shelf * 38;
    x.fillStyle = 'rgba(46,32,20,0.9)';
    x.fillRect(28, y + 22, 456, 6);
    for (let i = 0; i < 14; i++) {
      const hues = ['#a63a2e', '#2e6da6', '#c9a227', '#3d7a4a', '#7a4a8a', '#d8d0c0', '#b56b2e'];
      x.fillStyle = hues[Math.floor(rnd() * hues.length)];
      const bw = 14 + rnd() * 20;
      x.fillRect(36 + i * 32 + rnd() * 6, y + 22 - (12 + rnd() * 8), bw, 12 + rnd() * 8);
    }
  }
  // luminárias quentes
  for (let i = 0; i < 3; i++) {
    const lx = 90 + i * 170;
    const g = x.createRadialGradient(lx, 78, 2, lx, 78, 62);
    g.addColorStop(0, `rgba(255,214,140,${0.75 * warm + 0.25})`);
    g.addColorStop(1, 'rgba(255,214,140,0)');
    x.fillStyle = g;
    x.beginPath(); x.arc(lx, 78, 62, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#3a2c1c';
    x.fillRect(lx - 1, 44, 2, 20);
  }
  // balcão em primeiro plano + piso com perspectiva
  x.fillStyle = '#4a3826';
  x.beginPath();
  x.moveTo(0, 256); x.lineTo(512, 256); x.lineTo(452, 196); x.lineTo(60, 196);
  x.closePath(); x.fill();
  x.fillStyle = '#6d543a';
  x.fillRect(46, 188, 420, 10);

  // letreiro (faixa superior) com o nome do estabelecimento
  x.fillStyle = '#20242a';
  x.fillRect(0, 0, 512, 58);
  x.fillStyle = '#ffd23f';
  x.font = '700 30px "Segoe UI", sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  let label = name || 'LOJA';
  while (x.measureText(label).width > 420 && label.length > 4) label = label.slice(0, -2);
  x.fillText(label, 256, 24);
  x.font = '600 13px "Segoe UI", sans-serif';
  x.fillStyle = 'rgba(255,255,255,0.75)';
  x.fillText((category || '').toUpperCase(), 256, 47);

  // esquadria da vitrine por cima do interior (montantes + peitoril)
  x.fillStyle = 'rgba(24,26,30,0.92)';
  x.fillRect(0, 56, 512, 7);
  x.fillRect(0, 248, 512, 8);
  for (const mx of [8, 128, 256, 384, 498]) x.fillRect(mx, 56, 7, 192);
  x.fillRect(0, 0, 6, 256); x.fillRect(506, 0, 6, 256);
  // parede de alvenaria ao redor da vitrine: a fachada vira frente de prédio,
  // não pôster flutuante (bordas de tijolo + rodapé escuro)
  x.fillStyle = '#8d8175';
  x.fillRect(0, 0, 512, 20); x.fillRect(0, 236, 512, 20);
  x.fillRect(0, 0, 34, 256); x.fillRect(478, 0, 34, 256);
  x.strokeStyle = 'rgba(60,48,38,0.5)';
  x.lineWidth = 2;
  for (let by = 10; by < 256; by += 12) {
    x.beginPath(); x.moveTo(0, by); x.lineTo(34, by); x.moveTo(478, by); x.lineTo(512, by); x.stroke();
  }
  for (let bx = 12; bx < 512; bx += 34) {
    x.beginPath(); x.moveTo(bx, 0); x.lineTo(bx, 20); x.moveTo(bx, 236); x.lineTo(bx, 256); x.stroke();
  }
  x.fillStyle = '#6d6055';
  x.fillRect(0, 244, 512, 12);

  // reflexo de vidro suave
  const glare = x.createLinearGradient(0, 0, 512, 256);
  glare.addColorStop(0, 'rgba(255,255,255,0.10)');
  glare.addColorStop(0.35, 'rgba(255,255,255,0.02)');
  glare.addColorStop(0.6, 'rgba(255,255,255,0.07)');
  glare.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = glare;
  x.fillRect(0, 0, 512, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  texCache.set(key, tex);
  return tex;
}

function closestPointOnSeg(seg, px, pz) {
  const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
  const L2 = dx * dx + dz * dz || 1;
  const t = THREE.MathUtils.clamp(((px - seg.ax) * dx + (pz - seg.az) * dz) / L2, 0, 1);
  return { x: seg.ax + dx * t, z: seg.az + dz * t };
}

export class StorefrontManager {
  constructor(scene, deps) {
    this.scene = scene;
    this.deps = deps; // {terrainHeight, segsNear(x,z), featuresNear(x,z,r) -> [{name,category,x,z}]}
    this.refreshTimer = 0;
    this.key = '';
    const geo = new THREE.PlaneGeometry(9, 4);
    this.planes = [];
    for (let i = 0; i < POOL_SIZE; i++) {
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.planes.push(mesh);
    }
  }

  refresh(focus) {
    // só comércio ganha fachada de loja (Turismo/Serviço/Lazer ficam sem — não são vitrine)
    const SHOP_CATS = new Set(['Loja', 'Restaurante', 'Padaria', 'Farmácia', 'Mercado', 'Banco', 'Posto', 'Oficina']);
    const feats = this.deps.featuresNear(focus.x, focus.z, 90)
      .filter((f) => SHOP_CATS.has(f.category))
      .slice(0, POOL_SIZE);
    const focusCell = `${Math.round(focus.x / 5)},${Math.round(focus.z / 5)}`;
    const wanted = `${focusCell}#${feats.map((f) => f.name).join('|')}`;
    if (wanted === this.key) return; // mesmo conjunto e mesma célula: nada a reposicionar
    const segs = this.deps.segsNear(focus.x, focus.z);
    let used = 0, generated = 0;
    const placed = [];
    for (const f of feats) {
      let best = null, bestD = 40, bestSeg = null;
      for (const seg of segs) {
        const p = closestPointOnSeg(seg, f.x, f.z);
        const d = Math.hypot(p.x - f.x, p.z - f.z);
        if (d < bestD) { bestD = d; best = p; bestSeg = seg; }
      }
      if (!best || !bestSeg) continue;
      // fachada na linha da calçada (borda do asfalto, lado do prédio), nunca no
      // leito da rua; longe demais do lugar (>14 m) não desenha — nada flutuando
      const vx = f.x - best.x, vz = f.z - best.z;
      const vl = Math.hypot(vx, vz) || 1;
      const edgeOff = (bestSeg.width || 6) / 2 + 0.8;
      const px = best.x + (vx / vl) * edgeOff;
      const pz = best.z + (vz / vl) * edgeOff;
      if (Math.hypot(f.x - px, f.z - pz) > 14) continue;
      // no máximo 2 texturas novas por refresh (canvas 512×256 dói no quadro);
      // o resto entra nos ciclos seguintes
      let tex = cachedStorefrontTexture(f.name, f.category);
      if (!tex) {
        if (generated >= 2) continue;
        tex = storefrontTexture(f.name, f.category);
        generated++;
      }
      // base na altura DA VIA no ponto mais próximo (não no terreno do lado do
      // prédio, que na encosta deixava o plano enterrado ou boiando no ar)
      const roadY = this.deps.roadHeightAt ? this.deps.roadHeightAt(best.x, best.z) : this.deps.terrainHeight(best.x, best.z);
      const y = roadY + 2.0;
      const mesh = this.planes[used++];
      mesh.position.set(px, y, pz);
      mesh.lookAt(best.x, y, best.z);
      if (mesh.material.map !== tex) { mesh.material.map = tex; mesh.material.needsUpdate = true; }
      mesh.visible = true;
      placed.push(f.name);
      if (used >= POOL_SIZE) break;
    }
    for (let i = used; i < this.planes.length; i++) this.planes[i].visible = false;
    this.used = used;
    // só marca como resolvido se todas as lojas candidatas foram colocadas;
    // faltando alguma (textura pendente), o próximo ciclo tenta de novo
    this.key = placed.length === feats.length ? wanted : '';
  }

  update(dt, focus) {
    this.refreshTimer -= dt;
    if (this.refreshTimer <= 0) {
      this.refreshTimer = 1.2;
      this.refresh(focus);
    }
  }
}
