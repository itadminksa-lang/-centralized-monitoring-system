/**
 * Central Control Plane API — Repository Factory
 */

import { ServerConfig } from '../config/index.js';
import { IAgentRepository } from './types.js';
import { MemoryAgentRepository } from './memoryAgentRepository.js';
import { SupabaseAgentRepository } from './supabaseAgentRepository.js';
import { ResilientAgentRepository } from './resilientAgentRepository.js';

export * from './types.js';
export * from './memoryAgentRepository.js';
export * from './supabaseAgentRepository.js';
export * from './resilientAgentRepository.js';

let activeRepository: IAgentRepository | null = null;

/**
 * Returns the active agent repository based on configuration.
 * Uses high-availability ResilientAgentRepository that automatically falls back
 * to local storage if remote Supabase has network or DNS issues.
 */
export function getAgentRepository(config: ServerConfig, overrideRepo?: IAgentRepository): IAgentRepository {
  if (overrideRepo) {
    activeRepository = overrideRepo;
    return activeRepository;
  }

  if (activeRepository) {
    return activeRepository;
  }

  const persistToDisk = config.nodeEnv !== 'test';
  const memoryRepo = new MemoryAgentRepository({
    seedDefaults: true,
    persistToDisk,
  });

  if (config.supabaseUrl && config.supabaseServiceRoleKey) {
    try {
      const supabaseRepo = new SupabaseAgentRepository(config.supabaseUrl, config.supabaseServiceRoleKey);
      activeRepository = new ResilientAgentRepository(supabaseRepo, memoryRepo, {
        persistQueueToDisk: persistToDisk,
      });
    } catch (err: any) {
      console.info(`[Repository] Supabase client not active (${err.message}). Using disk-backed local storage.`);
      activeRepository = new ResilientAgentRepository(null, memoryRepo, {
        persistQueueToDisk: false,
      });
    }
  } else {
    activeRepository = new ResilientAgentRepository(null, memoryRepo, {
      persistQueueToDisk: false,
    });
  }

  return activeRepository;
}

/**
 * Resets the active repository instance (useful in test teardown).
 */
export function resetAgentRepository(): void {
  activeRepository = null;
}
