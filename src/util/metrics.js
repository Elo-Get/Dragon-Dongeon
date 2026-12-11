// Supervision (ENF-14) : joueurs connectés, durée des ticks, entrées rejetées, sauvegardes en attente.

class Window {
  constructor(size = 2000) {
    this.size = size;
    this.values = [];
  }
  push(v) {
    this.values.push(v);
    if (this.values.length > this.size) this.values.shift();
  }
  stats() {
    if (!this.values.length) return { count: 0, avg: 0, p95: 0, max: 0 };
    const s = [...this.values].sort((a, b) => a - b);
    const avg = s.reduce((a, b) => a + b, 0) / s.length;
    return {
      count: s.length,
      avg: Math.round(avg * 1000) / 1000,
      p95: Math.round(s[Math.min(s.length - 1, Math.max(0, Math.ceil(s.length * 0.95) - 1))] * 1000) / 1000,
      max: Math.round(s[s.length - 1] * 1000) / 1000,
    };
  }
}

export const metrics = {
  tickMs: new Window(),
  counters: {
    inputsAccepted: 0,
    inputsRejected: 0,
    inputsRateLimited: 0,
    chatRateLimited: 0,
    savesOk: 0,
    saveConflictsRetried: 0,
    saveFailuresQueued: 0,
    gamesStarted: 0,
    gamesEnded: 0,
  },
  gauges: {
    localSockets: 0,
    localGames: 0,
  },
  inc(name, n = 1) {
    this.counters[name] = (this.counters[name] ?? 0) + n;
  },
};

let lastCpu = process.cpuUsage();
let lastTime = process.hrtime.bigint();
export function cpuPercent() {
  const now = process.hrtime.bigint();
  const cpu = process.cpuUsage(lastCpu);
  const elapsedUs = Number(now - lastTime) / 1000;
  lastCpu = process.cpuUsage();
  lastTime = now;
  return elapsedUs > 0 ? Math.round(((cpu.user + cpu.system) / elapsedUs) * 1000) / 10 : 0;
}
