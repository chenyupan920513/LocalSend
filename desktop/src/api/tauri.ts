/**
 * Tauri IPC API Layer
 * Wraps all Tauri commands for the web frontend
 */
import { invoke } from '@tauri-apps/api/core';
import type { Peer, FileItem, TransferSession } from './types';
import { discoveryApi } from './discovery';
import { transferApi } from './transfer';
import { storageApi } from './storage';
import { deviceApi } from './device';

export const api = {
  discovery: {
    start: (): Promise<void> => invoke('start_discovery'),
    stop: (): Promise<void> => invoke('stop_discovery'),
    getPeers: (): Promise<Peer[]> => invoke('get_peers'),
    isRunning: (): Promise<boolean> => invoke('is_discovery_running'),
  },
  transfer: {
    send: (peer: Peer, files: FileItem[]): Promise<string> =>
      invoke('send_files', { peer, files }),
    cancel: (sessionId: string): Promise<void> =>
      invoke('cancel_transfer', { sessionId }),
    getSessions: (): Promise<TransferSession[]> =>
      invoke('get_sessions'),
    getSession: (id: string): Promise<TransferSession> =>
      invoke('get_session', { sessionId: id }),
    accept: (id: string): Promise<void> =>
      invoke('accept_request', { requestId: id }),
    reject: (id: string, reason?: string): Promise<void> =>
      invoke('reject_request', { requestId: id, reason }),
  },
  storage: {
    pickFiles: () => invoke('pick_files', { multiple: true }),
    getReceived: () => invoke('get_received_files'),
    clear: () => invoke('clear_received_files'),
  },
  device: {
    getInfo: () => invoke('get_device_info'),
    getLocalIp: () => invoke('get_local_ip'),
    getDeviceName: () => invoke('get_device_name'),
    getPlatform: () => invoke('get_platform'),
  },
};

// Re-export sub-modules for direct imports
export { discoveryApi, transferApi, storageApi, deviceApi };

// Re-export types
export type { DeviceInfo, Peer, FileItem, TransferSession, IncomingRequest, ReceivedFile } from './types';