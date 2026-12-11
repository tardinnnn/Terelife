// Salvamento local versionado (GDD 7.2) — solo 100% offline via localStorage.
// A posição NÃO é salva: o jogo sempre nasce no Mirante do Soberbo (decisão do projeto).
const SAVE_KEY = 'terelife-save-v1';

export function defaultSave() {
  return {
    version: 1,
    money: 0,
    reputation: {}, // por tribo: EMOs, idosos, motoboys, feirantes...
    inventory: [],
    caramelo: { name: null, affinity: 0, inventory: [] },
    player: {
      appearance: {
        rocketbox: null, // id do avatar Microsoft Rocketbox escolhido (ver player/rocketbox.js)
        altura: 1.75, build: 1.0, pele: '#c68850',
        cabeloEstilo: 'curto', cabeloCor: '#2b211c',
        camisa: '#2a9d8f', calca: '#2b3a55', sapato: '#222222',
        cabeca: null, tronco: null, pernas: null, pes: null, acessorio: null,
      },
      attributes: { vida: 100, stamina: 100 },
    },
    combat: {
      specials: { pastelada: true, chinelada: false, bolsada: false, abraco: false },
      weapons: [{ type: 'baguete', durability: 12 }],
      equipped: 0,
      stats: { kos: 0, blocked: 0 },
    },
    missionProgress: {},
    settings: {},
  };
}

export function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultSave();
    const parsed = JSON.parse(raw);
    const base = defaultSave();
    return {
      ...base, ...parsed,
      player: {
        ...base.player, ...(parsed.player || {}),
        appearance: { ...base.player.appearance, ...((parsed.player || {}).appearance || {}) },
      },
      combat: { ...base.combat, ...(parsed.combat || {}) },
    };
  } catch {
    return defaultSave();
  }
}

export const SAVE = loadSave();

export function persistSave() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(SAVE));
  } catch {
    // armazenamento indisponível (modo privado etc.) — jogo segue sem salvar
  }
}
