import { MongoRepo } from './mongoRepo.js';
import { MemoryRepo } from './memoryRepo.js';

export function createRepo(config, logger) {
  if (config.storage === 'memory') {
    logger?.warn('Stockage EN MÉMOIRE : les données sont perdues à l\'arrêt (mode démo / tests).');
    return new MemoryRepo();
  }
  return new MongoRepo(config.mongoUrl, config.mongoDb, logger);
}
