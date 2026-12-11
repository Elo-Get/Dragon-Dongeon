// Paramètres d'équilibrage (section 12, EF-18) : stockés en base, rechargés toutes les 60 s
// sans redéploiement (et immédiatement après une modification par l'administrateur, via pub/sub).
import { K } from '../redis/keys.js';

export class BalanceService {
  constructor({ repo, redis, subscriber, data, logger, reloadSeconds = 60 }) {
    Object.assign(this, { repo, redis, subscriber, data, logger });
    this.current = { ...data.balanceDefaults };
    this.reloadSeconds = reloadSeconds;
  }

  async start() {
    await this.reload();
    this.timer = setInterval(() => this.reload().catch(() => {}), this.reloadSeconds * 1000);
    this.timer.unref?.();
    if (this.subscriber) {
      await this.subscriber.subscribe(K.balanceChannel());
      this.subscriber.on('message', (channel) => {
        if (channel === K.balanceChannel()) this.reload().catch(() => {});
      });
    }
  }

  stop() {
    clearInterval(this.timer);
  }

  async reload() {
    try {
      const doc = await this.repo.getBalance();
      this.current = { ...this.data.balanceDefaults, ...(doc?.params ?? {}) };
      this.updatedAt = doc?.updatedAt ?? null;
    } catch (err) {
      this.logger.warn({ err: err.message }, 'Rechargement de l\'équilibrage impossible : valeurs précédentes conservées');
    }
    return this.current;
  }

  get() {
    return { ...this.current };
  }

  async update(patch, adminId) {
    const params = { ...this.current, ...patch };
    await this.repo.setBalance(params, adminId);
    this.current = params;
    await this.redis.publish(K.balanceChannel(), '1').catch(() => {});
    return params;
  }
}
