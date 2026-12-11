// Barramento de eventos do jogo (GDD 7.2): sistemas se falam por eventos,
// sem dependência direta. Ex.: events.emit('player:knockout', {...})
class EventBus {
  constructor() {
    this.handlers = new Map();
  }
  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event).add(fn);
    return () => this.off(event, fn);
  }
  off(event, fn) {
    this.handlers.get(event)?.delete(fn);
  }
  emit(event, payload) {
    const set = this.handlers.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(payload); } catch (e) { console.error('[events]', event, e); }
    }
  }
}

export const events = new EventBus();
