/**
 * Native module bridge for LocalSendMobile.
 *
 * Wraps `NativeModules.LocalSendMobile` and `DeviceEventEmitter` with typed
 * signatures matching the actual JSON shape returned by the Kotlin module.
 * All internal steps (initialize, startHttpServer, startDiscovery, subscribe)
 * live here — the UI never imports this directly, only MobileCore does.
 */

import { NativeModules, DeviceEventEmitter, Platform } from 'react-native';
import type { EmitterSubscription } from 'react-native';

const EVENT_NAME = 'LocalSendCoreEvent';

export interface NativeCoreConfig {
  deviceId?: string;
  deviceName?: string;
  httpPort?: number;
  discoveryPort?: number;
  chunkSize?: number;
  transferTimeoutMs?: number;
  receivedDirName?: string;
  maxHistoryCount?: number;
  broadcastIntervalMs?: number;
  peerTimeoutMs?: number;
  requirePairing?: boolean;
  verifyChecksum?: boolean;
  maxConcurrentTransfers?: number;
}

export interface NativePeerDevice {
  id: string;
  name: string;
  platform: string;
  host: string;
  port: number;
  lastSeen: number;
}

export interface NativeLocalDevice {
  id: string;
  name: string;
  platform: string;
  host: string;
  port: number;
}

export interface NativeTransferFile {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  path?: string | null;
  data?: string | null;
  checksum?: string | null;
}

export interface NativeTransferSession {
  id: string;
  status: string;
  state: string;
  direction: string;
  error?: string | null;
  totalSize: number;
  transferredSize: number;
  createdAt: number;
  updatedAt: number;
  peer: NativePeerDevice;
  files: NativeTransferFile[];
}

export interface NativeIncomingRequest {
  request_id?: string;
  session_id?: string;
  peer: NativePeerDevice;
  files: NativeTransferFile[];
  total_size?: number;
  totalSize?: number;
  created_at?: number;
  createdAt?: number;
}

export interface NativeCoreEvent {
  type?: string;
  // peer-discovered / peer-updated
  peer?: NativePeerDevice;
  // peer-lost
  peer_id?: string;
  // incoming-request
  request_id?: string;
  files?: NativeTransferFile[];
  total_size?: number;
  // transfer-progress / transfer-completed / transfer-failed / transfer-cancelled
  session_id?: string;
  transferred?: number;
  total?: number;
  file_index?: number;
  speed_bps?: number;
  eta_seconds?: number;
  // transfer-failed / error
  error?: string;
  message?: string;
  code?: string;
  // request-rejected
  reason?: string;
  // server-started
  port?: number;
  // core-started
  device_id?: string;

  // Legacy nested shape (kept for back-compat with older Tauri sender)
  PeerDiscovered?: { peer: NativePeerDevice };
  PeerLost?: { peer_id: string };
  IncomingRequest?: NativeIncomingRequest;
  TransferProgress?: { session_id: string; transferred: number; total: number };
  TransferCompleted?: { session_id: string };
  TransferFailed?: { session_id: string; error: string };
  ErrorEvent?: { code: string; message: string; sessionId?: string; peerId?: string };
  TransferError?: { session_id: string; code: string; message: string };
}

export interface NativeSaveFolder {
  uri: string;
  displayName: string;
}

interface LocalSendMobileNative {
  initialize(config: NativeCoreConfig): Promise<void>;
  shutdown(): Promise<void>;
  startDiscovery(): Promise<void>;
  stopDiscovery(): Promise<void>;
  getPeers(): Promise<NativePeerDevice[]>;
  getLocalDevice(): Promise<NativeLocalDevice | null>;
  startHttpServer(): Promise<void>;
  stopHttpServer(): Promise<void>;
  sendFiles(peer: NativePeerDevice, files: NativeTransferFile[]): Promise<string>;
  cancelTransfer(sessionId: string): Promise<void>;
  acceptRequest(requestId: string): Promise<void>;
  rejectRequest(requestId: string, reason?: string): Promise<void>;
  getSessions(): Promise<NativeTransferSession[]>;
  getReceivedFiles?(): Promise<unknown[]>;
  pickFiles?(multiple: boolean): Promise<NativeTransferFile[]>;
  getEventName?(): Promise<string>;
  setAlias?(name: string): Promise<void>;
  setHttpPort?(port: number): Promise<void>;
  setRequirePairing?(on: boolean): Promise<void>;
  setVerifyChecksum?(on: boolean): Promise<void>;
  setDownloadDir?(path: string): Promise<void>;
  // SAF folder selection — replaces the old MANAGE_EXTERNAL_STORAGE flow.
  pickSaveFolder?(): Promise<NativeSaveFolder | null>;
  getSaveFolder?(): Promise<NativeSaveFolder | null>;
  clearSaveFolder?(): Promise<void>;
  openSaveFolder?(): Promise<boolean>;
}

function getNative(): LocalSendMobileNative {
  const mod = (NativeModules as Record<string, unknown>).LocalSendMobile as
    | LocalSendMobileNative
    | undefined;
  if (!mod) {
    throw new Error(
      `LocalSendMobile native module is not available on ${Platform.OS}. ` +
        'Did you rebuild the Android app after adding the module?',
    );
  }
  return mod;
}

export const LocalSendNative = {
  initialize: (config: NativeCoreConfig) => getNative().initialize(config),
  shutdown: () => getNative().shutdown(),
  startDiscovery: () => getNative().startDiscovery(),
  stopDiscovery: () => getNative().stopDiscovery(),
  getPeers: () => getNative().getPeers(),
  getLocalDevice: () => getNative().getLocalDevice(),
  startHttpServer: () => getNative().startHttpServer(),
  stopHttpServer: () => getNative().stopHttpServer(),
  sendFiles: (peer: NativePeerDevice, files: NativeTransferFile[]) =>
    getNative().sendFiles(peer, files),
  cancelTransfer: (sessionId: string) => getNative().cancelTransfer(sessionId),
  acceptRequest: (requestId: string) => getNative().acceptRequest(requestId),
  rejectRequest: (requestId: string, reason?: string) =>
    getNative().rejectRequest(requestId, reason),
  getSessions: () => getNative().getSessions(),
  getReceivedFiles: async (): Promise<unknown[]> => {
    const fn = getNative().getReceivedFiles;
    if (!fn) return [];
    return fn();
  },
  pickFiles: async (multiple: boolean): Promise<NativeTransferFile[]> => {
    const fn = getNative().pickFiles;
    if (!fn) return [];
    return fn(multiple);
  },
  getEventName: async (): Promise<string> => {
    const fn = getNative().getEventName;
    if (fn) {
      try {
        return await fn();
      } catch {
        return EVENT_NAME;
      }
    }
    return EVENT_NAME;
  },
  setAlias: async (name: string): Promise<void> => {
    const fn = getNative().setAlias;
    if (!fn) throw new Error('setAlias not implemented in native module yet');
    return fn(name);
  },
  setHttpPort: async (port: number): Promise<void> => {
    const fn = getNative().setHttpPort;
    if (!fn) throw new Error('setHttpPort not implemented in native module yet');
    return fn(port);
  },
  setRequirePairing: async (on: boolean): Promise<void> => {
    const fn = getNative().setRequirePairing;
    if (!fn) throw new Error('setRequirePairing not implemented in native module yet');
    return fn(on);
  },
  setVerifyChecksum: async (on: boolean): Promise<void> => {
    const fn = getNative().setVerifyChecksum;
    if (!fn) throw new Error('setVerifyChecksum not implemented in native module yet');
    return fn(on);
  },
  setDownloadDir: async (path: string): Promise<void> => {
    const fn = getNative().setDownloadDir;
    if (!fn) throw new Error('setDownloadDir not implemented in native module yet');
    return fn(path);
  },
  pickSaveFolder: async (): Promise<NativeSaveFolder | null> => {
    const fn = getNative().pickSaveFolder;
    if (!fn) return null;
    return fn();
  },
  getSaveFolder: async (): Promise<NativeSaveFolder | null> => {
    const fn = getNative().getSaveFolder;
    if (!fn) return null;
    return fn();
  },
  clearSaveFolder: async (): Promise<void> => {
    const fn = getNative().clearSaveFolder;
    if (!fn) return;
    return fn();
  },
  openSaveFolder: async (): Promise<boolean> => {
    const fn = getNative().openSaveFolder;
    if (!fn) return false;
    return fn();
  },
};

export type CoreEventListener = (event: NativeCoreEvent) => void;

export async function subscribeCoreEvents(
  listener: CoreEventListener,
): Promise<EmitterSubscription> {
  const eventName = await LocalSendNative.getEventName();
  return DeviceEventEmitter.addListener(eventName, (raw: string) => {
    try {
      const parsed = JSON.parse(raw) as NativeCoreEvent;
      listener(parsed);
    } catch (err) {
      console.warn('[LocalSendNative] failed to parse core event', err);
    }
  });
}

export { EVENT_NAME };
