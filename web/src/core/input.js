// Input centralizado (fatia 1 do fatiamento do main.js): estado de teclas,
// bindings ação→códigos remapeáveis e registro de handlers de keydown.
// O main registra a lógica do jogo via onKeyDown; leituras contínuas usam
// actionDown('forward') etc. Emulação de gamepad/toque entra aqui depois
// alimentando o mesmo conjunto de ações.
export const DEFAULT_BINDINGS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  jump: ['Space'],
  handbrake: ['Space'],
  respawn: ['KeyR'],
  camera: ['KeyC'],
  toggleVehicle: ['KeyF'],
  interact: ['KeyE'],
  kick: ['KeyK'],
  dodge: ['KeyL'],
  lock: ['Tab'],
  special1: ['Digit1'],
  special2: ['Digit2'],
  special3: ['Digit3'],
  special4: ['Digit4'],
  cycleWeapon: ['KeyV'],
  sniff: ['KeyJ'],
  distract: ['KeyU'],
  bark: ['KeyB'],
  followDog: ['KeyH'],
  avatarPanel: ['KeyO'],
  photo: ['KeyP'],
  selfie: ['KeyT'],
  charSelect: ['KeyN'],
  diag: ['F3'],
  closeUi: ['Escape'],
};

const PREVENT_DEFAULT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

export class Input {
  constructor(bindings = DEFAULT_BINDINGS) {
    this.keys = new Set();
    this.bindings = {};
    for (const [action, codes] of Object.entries(bindings)) this.bindings[action] = [...codes];
    this.handlers = [];
    this.attached = false;
  }

  // remapeia uma ação (ex.: input.bind('forward', ['KeyI']) — persiste quem chamar)
  bind(action, codes) {
    this.bindings[action] = [...codes];
  }

  isDown(code) {
    return this.keys.has(code);
  }

  actionDown(action) {
    const codes = this.bindings[action];
    if (!codes) return false;
    return codes.some((c) => this.keys.has(c));
  }

  // o keydown desta vez foi a ação? (comparação por código, p/ handlers discretos)
  actionFor(code, action) {
    const codes = this.bindings[action];
    return !!codes && codes.includes(code);
  }

  onKeyDown(fn) {
    this.handlers.push(fn);
  }

  attach(target = window) {
    if (this.attached) return;
    this.attached = true;
    target.addEventListener('keydown', (e) => {
      if (PREVENT_DEFAULT.has(e.code)) e.preventDefault();
      this.keys.add(e.code);
      for (const fn of this.handlers) fn(e);
    });
    target.addEventListener('keyup', (e) => this.keys.delete(e.code));
    target.addEventListener('blur', () => this.keys.clear());
  }
}

export const input = new Input();
