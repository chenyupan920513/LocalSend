import { invoke } from '@tauri-apps/api/core';
import type { Peer } from './types';

/**
 * Discovery API - Device discovery operations
 */
export const discoveryApi = {
  start: (): Promise<void> =>
    invoke('start_discovery'),

  stop: (): Promise<void> =>
    invoke('stop_discovery'),

  getPeers: (): Promise<Peer[]> =>
    invoke('get_peers'),

  isRunning: (): Promise<boolean> =>
    invoke('is_discovery_running'),
};