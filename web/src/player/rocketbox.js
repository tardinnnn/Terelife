import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

// Avatares Microsoft Rocketbox (MIT — ver CREDITS.md): malhas FBX com esqueleto
// Bip01 compartilhado, baixadas e convertidas por tools/rocketbox_fetch.py para
// web/assets/rocketbox/<id>/ (FBX + texturas JPG/PNG leves + miniatura).
// O FBX vem em centímetros: normalizamos pra altura do jogador na troca.
// Forward local do modelo FBX: +Z (o jogo espera -Z como no procedural) —
// confirmado por screenshot de selfie (mostrava as costas com yaw 0).
export const ROCKETBOX_FORWARD_YAW = Math.PI;

export const ROCKETBOX_AVATARS = [
  { id: 'Female_Adult_01', label: 'Mulher · Adulto 01', gender: 'f' },
  { id: 'Female_Adult_02', label: 'Mulher · Adulto 02', gender: 'f' },
  { id: 'Female_Adult_03', label: 'Mulher · Adulto 03', gender: 'f' },
  { id: 'Female_Adult_04', label: 'Mulher · Adulto 04', gender: 'f' },
  { id: 'Male_Adult_01', label: 'Homem · Adulto 01', gender: 'm' },
  { id: 'Male_Adult_02', label: 'Homem · Adulto 02', gender: 'm' },
  { id: 'Male_Adult_03', label: 'Homem · Adulto 03', gender: 'm' },
  { id: 'Male_Adult_04', label: 'Homem · Adulto 04', gender: 'm' },
  { id: 'Female_Party_01', label: 'Mulher · Festa 01', gender: 'f' },
  { id: 'Business_Female_01', label: 'Executiva · 01', gender: 'f' },
  { id: 'Business_Male_01', label: 'Terno · 01', gender: 'm' },
  { id: 'Police_Male_01', label: 'Guarda · 01', gender: 'm' },
];

export const ROCKETBOX_DOG = 'Dog_Beagle_01'; // Caramelo (uso futuro, Procedural segue por ora)

// O FBX referencia texturas .tga; o FBXLoader pede um handler pra .tga no
// LoadingManager. O nosso mapeia cada TGA pro arquivo convertido (JPG/PNG)
// ou pro normal neutro (specular/normal/wrinkle originais foram descartados).
function makeTgaHandler(avatarId) {
  const cache = new Map();
  const texLoader = new THREE.TextureLoader();
  return {
    setPath() {},
    load(url, onLoad) {
      const base = decodeURIComponent(url.split(/[\\/]/).pop()).toLowerCase();
      let target = 'neutral_normal.jpg';
      if (base.endsWith('_opacity_color.tga')) target = base.replace('.tga', '.png');
      else if (base.endsWith('_color.tga')) target = base.replace('.tga', '.jpg');
      if (!cache.has(target)) {
        const tex = texLoader.load(`./assets/rocketbox/${avatarId}/${target}`, (t) => onLoad?.(t));
        cache.set(target, tex);
      }
      return cache.get(target);
    },
  };
}

const WEAPON_RE = /pistol|rifle|shotgun|weapon|gun|baton|cassetete|arma/i;

function fixMaterials(model) {
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    if (WEAPON_RE.test(o.name || '')) o.visible = false; // GDD 1.1: sem arma de fogo
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      m.color?.set(0xffffff); // material 3dsMax tem cor flat preta multiplicando o mapa
      if (m.specular?.set) m.specular.set(0x222222);
      m.needsUpdate = true;
    }
  });
}

const modelCache = new Map();

async function loadAvatarRaw(id) {
  const manager = new THREE.LoadingManager();
  manager.addHandler(/\.tga$/i, makeTgaHandler(id));
  const loader = new FBXLoader(manager);
  return loader.loadAsync(`./assets/rocketbox/${id}/${id}.fbx`);
}

// Carrega (cache) e clona o modelo já com materiais corrigidos e sem armas.
export async function loadRocketboxModel(id) {
  if (!modelCache.has(id)) modelCache.set(id, loadAvatarRaw(id));
  const src = await modelCache.get(id);
  const model = cloneSkinned(src);
  fixMaterials(model);
  return model;
}

// FBX em cm, bind pose A-pose: mede a altura pelas caixas das geometrias (cm),
// põe o modelo num holder em metros na altura alvo. Retorna o holder + escala base.
export function normalizeAvatar(model, targetHeight = 1.75) {
  // Mede com escala 1 respeitando a rotação interna do FBX (Z-up -> Y-up):
  // o bbox cru da geometria tem a altura no eixo Z, não no Y.
  model.scale.setScalar(1);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3();
  let first = true;
  model.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    o.geometry.computeBoundingBox();
    const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
    if (first) { box.copy(b); first = false; } else box.union(b);
  });
  const sizeCm = box.getSize(new THREE.Vector3());
  const heightM = Math.max(0.01, sizeCm.y * 0.01);
  model.scale.setScalar(0.01);
  model.position.y = -box.min.y * 0.01;
  model.rotation.y = ROCKETBOX_FORWARD_YAW;
  const holder = new THREE.Group();
  holder.add(model);
  const baseScale = targetHeight / heightM;
  holder.scale.setScalar(baseScale);
  return { holder, baseScale, heightM };
}

const CLIP_FILES = {
  idle_m: 'm_idle_neutral_01.max.fbx',
  idle_f: 'f_idle_neutral_01.max.fbx',
  walk_m: 'm_walk_neutral_01.max.fbx',
  walk_f: 'f_walk_neutral_01.max.fbx',
  run_m: 'm_run_neutral_01.max.fbx',
  run_f: 'f_run_neutral_01.max.fbx',
  // wave fora do preload: clipe de 1,4 MB sem uso no jogo ainda (emotes depois)
};

// Remove a movimentação da raiz (a pasta _xy traz deslocamento no chão; quem
// move o avatar é o gameplay) e tracks de helpers sem nó no avatar.
function stripClip(clip) {
  clip.tracks = clip.tracks.filter((t) => {
    const n = t.name;
    if (/^Bip01\.position$/.test(n)) return false;
    if (n.startsWith('Bip01_Footsteps')) return false;
    if (n.startsWith('MotionExtractionHelper')) return false;
    return true;
  });
  return clip;
}

let clipsPromise = null;
export function loadRocketboxClips() {
  if (!clipsPromise) {
    clipsPromise = (async () => {
      const loader = new FBXLoader();
      const out = {};
      await Promise.all(Object.entries(CLIP_FILES).map(async ([key, file]) => {
        if (key === 'wave_f') return; // só temos o wave masculino baixado
        try {
          const fbx = await loader.loadAsync(`./assets/rocketbox/anims/${file}`);
          const clip = fbx.animations?.[0];
          if (clip) out[key] = stripClip(clip.clone());
        } catch {
          // clipe faltando não derruba o avatar (fica na pose bind)
        }
      }));
      return out;
    })();
  }
  return clipsPromise;
}

// Clone de pedestre a partir de um template já carregado (src + clips),
// normalizado numa altura e já andando (o gerente só move o grupo).
export function cloneRocketboxWalker(template, height = 1.72) {
  const model = cloneSkinned(template.src);
  fixMaterials(model);
  const { holder } = normalizeAvatar(model, height);
  const rig = new RocketboxRig(model, template.gender, template.clips);
  rig.setState('walk', true);
  return { group: holder, mixer: rig.mixer };
}

export class RocketboxRig {
  constructor(root, gender, clips) {
    this.root = root;
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = {};
    this.current = null;
    this.state = null;
    for (const stateName of ['idle', 'walk', 'run']) {
      const clip = clips[`${stateName}_${gender}`] || clips[`${stateName}_m`];
      if (clip) this.actions[stateName] = this.mixer.clipAction(clip.clone());
    }
    const wave = clips[`wave_${gender}`] || clips.wave_m;
    if (wave) this.actions.wave = this.mixer.clipAction(wave.clone());
    this.setState('idle', true);
  }

  setState(stateName, immediate = false) {
    const next = this.actions[stateName] || this.actions.idle;
    if (!next || this.current === next) return;
    const prev = this.current;
    next.reset().setEffectiveWeight(1).fadeIn(immediate ? 0 : 0.18).play();
    if (prev && prev !== next) prev.fadeOut(0.18);
    this.current = next;
    this.state = stateName;
  }

  playWave() {
    const w = this.actions.wave;
    if (w) w.reset().setEffectiveWeight(1).fadeIn(0.15).play();
  }

  update(dt) {
    this.mixer.update(dt);
  }
}
