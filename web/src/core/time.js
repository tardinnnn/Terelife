import { events } from './events.js';

// Relógio do mundo (GDD 4.12): 1 dia de jogo = 48 min reais. Nasce às 08:00 do dia 1.
export class GameClock {
  constructor() {
    this.minuteOfDay = 8 * 60;
    this.day = 1;
    this.rate = 1440 / (48 * 60); // minutos de jogo por segundo real (0,5)
  }
  update(dtRealSec) {
    this.minuteOfDay += dtRealSec * this.rate;
    if (this.minuteOfDay >= 1440) {
      this.minuteOfDay -= 1440;
      this.day++;
      events.emit('time:newday', { day: this.day });
    }
  }
  timeString() {
    const h = Math.floor(this.minuteOfDay / 60);
    const m = Math.floor(this.minuteOfDay % 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}

export const gameClock = new GameClock();
