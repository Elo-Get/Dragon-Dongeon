// Client bot : passe par l'API REST et Socket.IO exactement comme le navigateur.
import { io } from 'socket.io-client';
import { botInput, roomGrid } from '../../src/game/bot.js';

export class BotClient {
  constructor(baseUrl, pseudo, password = 'motdepasse123', { latencyMs = 0 } = {}) {
    this.latencyMs = latencyMs; // latence aller-retour simulée (moitié à l'envoi, moitié à la réception)
    this.baseUrl = baseUrl;
    this.pseudo = pseudo;
    this.password = password;
    this.rtts = [];
    this.snap = null;
    this.events = [];
    this.ended = null;
  }

  async api(method, path, body) {
    const res = await fetch(this.baseUrl + path, {
      method,
      headers: { 'content-type': 'application/json', ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(json.error ?? res.statusText);
      e.status = res.status;
      e.code = json.code;
      throw e;
    }
    return json;
  }

  async registerOrLogin() {
    try {
      const r = await this.api('POST', '/api/auth/register', { pseudo: this.pseudo, password: this.password });
      this.token = r.token;
      this.player = r.player;
    } catch (err) {
      if (err.code !== 'PSEUDO_TAKEN') throw err;
      const r = await this.api('POST', '/api/auth/login', { pseudo: this.pseudo, password: this.password });
      this.token = r.token;
      this.player = r.player;
    }
    return this;
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.socket = io(this.baseUrl, { auth: { token: this.token }, transports: ['websocket'], reconnection: false });
      this.socket.once('hello', (h) => { this.instance = h.instance; resolve(this); });
      this.socket.once('connect_error', reject);
      this.socket.on('game:state', (s) => {
        if (this.latencyMs) setTimeout(() => { this.snap = s; }, this.latencyMs / 2);
        else this.snap = s;
      });
      this.socket.on('game:event', (e) => this.events.push(e));
      this.socket.on('game:start', (g) => { this.game = g; this.ended = null; });
      this.socket.on('game:resume', (g) => { this.game = g; this.resumed = g; this.room = roomGrid(g.room); });
      this.socket.on('game:room', (r) => { this.room = roomGrid(r.room); });
      this.socket.on('game:end', (r) => { this.ended = r; });
      this.socket.on('party:update', (p) => { this.party = p; });
      this.socket.on('chat:message', (m) => { (this.chat ??= []).push(m); });
    });
  }

  emit(event, payload) {
    return new Promise((resolve) => this.socket.emit(event, payload, resolve));
  }

  #delayed(fn) {
    if (this.latencyMs) setTimeout(fn, this.latencyMs / 2);
    else fn();
  }

  async ping() {
    const t0 = performance.now();
    await new Promise((resolve) => this.#delayed(() => this.socket.emit('net:ping', Date.now(), () => this.#delayed(resolve))));
    const rtt = performance.now() - t0;
    this.rtts.push(rtt);
    return rtt;
  }

  /** Joue en bot jusqu'à la fin de la partie. */
  playLoop(hz = 20) {
    this.stopLoop();
    this.loop = setInterval(() => {
      if (!this.snap || this.ended) return;
      const input = botInput(this.snap, this.player.id, Math.random, this.room);
      this.#delayed(() => this.socket.emit('game:input', input));
    }, 1000 / hz);
  }

  stopLoop() {
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
  }

  waitEnd(timeoutMs = 600_000) {
    return new Promise((resolve, reject) => {
      const t0 = Date.now();
      const check = setInterval(() => {
        if (this.ended) { clearInterval(check); resolve(this.ended); }
        else if (Date.now() - t0 > timeoutMs) { clearInterval(check); reject(new Error('timeout')); }
      }, 100);
    });
  }

  close() {
    this.stopLoop();
    this.socket?.close();
  }
}
