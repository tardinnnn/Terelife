import { events } from './events.js';

// Máquina de estados do jogo (GDD 2/3): explorando | missao | prisao | dialogo | menu | onibus
const TRANSITIONS = {
  explorando: ['missao', 'prisao', 'dialogo', 'menu', 'onibus'],
  missao: ['explorando', 'dialogo', 'prisao'],
  prisao: ['explorando'],
  dialogo: ['explorando', 'missao'],
  menu: ['explorando'],
  onibus: ['explorando', 'dialogo', 'missao'],
};

class GameStateMachine {
  constructor() {
    this.current = 'explorando';
  }
  set(next) {
    if (next === this.current) return true;
    const allowed = TRANSITIONS[this.current] || [];
    if (!allowed.includes(next)) {
      console.warn('[state] transicao nao permitida', this.current, '->', next);
      return false;
    }
    const prev = this.current;
    this.current = next;
    events.emit('state:change', { from: prev, to: next });
    return true;
  }
  is(state) {
    return this.current === state;
  }
}

export const gameState = new GameStateMachine();
