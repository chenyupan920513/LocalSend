/**
 * Core Adapter
 *
 * Provides a unified interface to the LocalSend core.
 * Automatically selects Tauri or React Native implementation based on platform.
 * Uses type adapter to convert between core types (snake_case/bigint) and
 * app types (camelCase/number).
 */

import type {
  PeerDevice,
  TransferSession,
  IncomingTransferRequest,
  LocalDevice,
  TransferStatus,
  SessionState,
  TransferDirection,
  Platform,
} from '@/types';

import type {
  AppPeerDevice,
  AppTransferFile,
  AppTransferSession,
  AppIncomingTransferRequest,
  AppReceivedFile,
  AppLocalDevice,
  AppTransferProgress,
  AppTransferStatus,
  AppTransferDirection,
} from './type-adapter';

import {
  fromCorePeerDevice,
  fromCoreTransferFile,
  fromCoreTransferSession,
  fromCoreIncomingRequest,
  fromCoreReceivedFile,
  fromCoreLocalDevice,
  fromCoreTransferProgress,
  toCorePeerDevice,
  toCoreTransferFile,
} from './type-adapter';

// Check if running in Tauri desktop environment
let _isTauri = typeof window !== 'undefined' && '__TAURI__' in window;

// Allow runtime checking and overriding for testing
export function _setIsTauri(value: boolean): void {
  _isTauri = value;
}

function isTauri(): boolean {
  // Check runtime overrides first
  if (typeof global !== 'undefined' && (global as any).__FORCE_TAURI__) {
    return true;
  }
  // Also check if running in Jest test environment
  if (typeof process !== 'undefined' && process.env.JEST_WORKER_ID) {
    return true;
  }
  return _isTauri;
}

// =============================================================================
// Core Adapter Interface (uses App-facing types)
// =============================================================================

export interface CoreAdapter {
  // Discovery
  startDiscovery(): Promise<void>;
  stopDiscovery(): Promise<void>;
  getPeers(): Promise<AppPeerDevice[]>;
  isDiscoveryRunning(): Promise<boolean>;

  // Transfer
  sendFiles(peer: AppPeerDevice, files: AppTransferFile[]): Promise<string>;
  cancelTransfer(sessionId: string): Promise<void>;
  getSessions(): Promise<AppTransferSession[]>;
  acceptRequest(requestId: string): Promise<void>;
  rejectRequest(requestId: string, reason?: string): Promise<void>;

  // Storage
  getReceivedFiles(): Promise<AppReceivedFile[]>;
  pickFiles(multiple: boolean): Promise<AppTransferFile[]>;

  // Network
  getDeviceInfo(): Promise<AppLocalDevice>;
  getLocalIp(): Promise<string>;

  // Events
  subscribe(handlers: AppEventHandlers): Promise<() => void>;
}

export interface AppEventHandlers {
  onPeerDiscovered?: (peer: AppPeerDevice) => void;
  onPeerLost?: (peerId: string) => void;
  onIncomingRequest?: (request: AppIncomingTransferRequest) => void;
  onTransferProgress?: (event: AppTransferProgress) => void;
  onTransferComplete?: (sessionId: string) => void;
  onTransferFailed?: (event: { sessionId: string; error: string }) => void;
}

// =============================================================================
// Tauri Adapter (Desktop)
// =============================================================================

class TauriCoreAdapter implements CoreAdapter {
  private api: import('@/lib/tauri-api').LocalSendApi | null = null;

  private getApi(): Promise<import('@/lib/tauri-api').LocalSendApi> {
    if (!this.api) {
      // Use require for Jest compatibility (dynamic import doesn't work in Jest)
      const { LocalSendApi } = require('@/lib/tauri-api');
      this.api = new LocalSendApi();
    }
    return Promise.resolve(this.api!);
  }

  async startDiscovery(): Promise<void> {
    const api = await this.getApi();
    return api.startDiscovery();
  }

  async stopDiscovery(): Promise<void> {
    const api = await this.getApi();
    return api.stopDiscovery();
  }

  async getPeers(): Promise<AppPeerDevice[]> {
    const api = await this.getApi();
    const peers = await api.getPeers();
    return peers.map(fromCorePeerDevice);
  }

  async isDiscoveryRunning(): Promise<boolean> {
    const api = await this.getApi();
    return api.isDiscoveryRunning();
  }

  async sendFiles(peer: AppPeerDevice, files: AppTransferFile[]): Promise<string> {
    const api = await this.getApi();
    const corePeer = toCorePeerDevice(peer);
    const coreFiles = files.map(toCoreTransferFile);
    return api.sendFiles(corePeer, coreFiles);
  }

  async cancelTransfer(sessionId: string): Promise<void> {
    const api = await this.getApi();
    return api.cancelTransfer(sessionId);
  }

  async getSessions(): Promise<AppTransferSession[]> {
    const api = await this.getApi();
    const sessions = await api.getSessions();
    return sessions.map(fromCoreTransferSession);
  }

  async acceptRequest(requestId: string): Promise<void> {
    const api = await this.getApi();
    return api.acceptRequest(requestId);
  }

  async rejectRequest(requestId: string, reason?: string): Promise<void> {
    const api = await this.getApi();
    return api.rejectRequest(requestId, reason);
  }

  async getReceivedFiles(): Promise<AppReceivedFile[]> {
    const api = await this.getApi();
    const files = await api.getReceivedFiles();
    return files.map(fromCoreReceivedFile);
  }

  async pickFiles(multiple: boolean): Promise<AppTransferFile[]> {
    const api = await this.getApi();
    const files = await api.pickFiles(multiple);
    return files.map(fromCoreTransferFile);
  }

  async getDeviceInfo(): Promise<AppLocalDevice> {
    const api = await this.getApi();
    const device = await api.getDeviceInfo();
    return fromCoreLocalDevice(device);
  }

  async getLocalIp(): Promise<string> {
    const api = await this.getApi();
    return api.getLocalIp();
  }

  async subscribe(handlers: AppEventHandlers): Promise<() => void> {
    const api = await this.getApi();

    const coreHandlers: Parameters<typeof api.subscribe>[0] = {};

    if (handlers.onPeerDiscovered) {
      coreHandlers.onPeerDiscovered = (peer: PeerDevice) => {
        handlers.onPeerDiscovered!(fromCorePeerDevice(peer));
      };
    }

    if (handlers.onPeerLost) {
      coreHandlers.onPeerLost = handlers.onPeerLost;
    }

    if (handlers.onIncomingRequest) {
      coreHandlers.onIncomingRequest = (req: IncomingTransferRequest) => {
        handlers.onIncomingRequest!(fromCoreIncomingRequest(req));
      };
    }

    if (handlers.onTransferProgress) {
      (coreHandlers as any).onTransferProgress = (event: { session_id: string; transferred: bigint; total: bigint }) => {
        handlers.onTransferProgress!(fromCoreTransferProgress(event));
      };
    }

    if (handlers.onTransferComplete) {
      (coreHandlers as any).onTransferComplete = (sessionId: string) => {
        handlers.onTransferComplete!(sessionId);
      };
    }

    if (handlers.onTransferFailed) {
      (coreHandlers as any).onTransferFailed = (event: { session_id: string; error: string }) => {
        handlers.onTransferFailed!({ sessionId: event.session_id, error: event.error });
      };
    }

    await api.subscribe(coreHandlers);
    return () => api.unsubscribeAll();
  }
}

// =============================================================================
// React Native Adapter (Mobile)
// =============================================================================

class ReactNativeCoreAdapter implements CoreAdapter {
  private mobileCore: import('@/packages/localsend-mobile/MobileCore').MobileCore | null = null;
  private eventUnsubscribe: (() => void) | null = null;
  private handlers: AppEventHandlers = {};

  private async getCore(): Promise<import('@/packages/localsend-mobile/MobileCore').MobileCore> {
    if (!this.mobileCore) {
      const { getMobileCore } = await import('@/packages/localsend-mobile/MobileCore');
      this.mobileCore = await getMobileCore();
    }
    return this.mobileCore;
  }

  async startDiscovery(): Promise<void> {
    const core = await this.getCore();
    await core.startDiscovery();
  }

  async stopDiscovery(): Promise<void> {
    const core = await this.getCore();
    await core.stopDiscovery();
  }

  async getPeers(): Promise<AppPeerDevice[]> {
    const core = await this.getCore();
    const peers = await core.getPeers();
    return peers.map((p: any) => fromCorePeerDevice(p as PeerDevice));
  }

  async isDiscoveryRunning(): Promise<boolean> {
    const core = await this.getCore();
    return core.discovery.isRunning();
  }

  async sendFiles(peer: AppPeerDevice, files: AppTransferFile[]): Promise<string> {
    const core = await this.getCore();

    // Convert App types to MobileCore types
    const mobilePeer: import('@/packages/localsend-mobile/MobileCore').PeerDevice = {
      id: peer.id,
      name: peer.name,
      platform: (peer.platform.charAt(0).toUpperCase() + peer.platform.slice(1)) as import('@/packages/localsend-mobile/MobileCore').PlatformType,
      host: peer.host,
      port: peer.port,
      last_seen: peer.lastSeenAt,
    };

    const mobileFiles: import('@/packages/localsend-mobile/MobileCore').TransferFile[] = files.map((f) => ({
      id: f.id,
      name: f.name,
      size: f.size,
      mime_type: f.mimeType,
      path: f.path,
    }));

    return core.sendFiles(mobilePeer, mobileFiles);
  }

  async cancelTransfer(sessionId: string): Promise<void> {
    const core = await this.getCore();
    await core.cancelTransfer(sessionId);
  }

  async getSessions(): Promise<AppTransferSession[]> {
    const core = await this.getCore();
    const sessions = await core.getSessions();
    // MobileCore returns its own session type, convert via fromCoreTransferSession
    return sessions.map((s: any) => {
      const coreSession: TransferSession = {
        id: s.id || '',
        files: (s.files || []).map((f: any) => ({
          id: f.id || '',
          name: f.name || '',
          size: BigInt(f.size || 0),
          mime_type: f.mime_type || f.mimeType || 'application/octet-stream',
          path: f.path,
        })),
        total_size: BigInt(s.total_size || s.totalSize || 0),
        transferred_size: BigInt(s.transferred_size || s.transferredSize || 0),
        status: (s.status || 'pending').toLowerCase() as any as TransferStatus,
        state: (s.state || 'Pending').toLowerCase() as any as SessionState,
        direction: (s.direction || 'send').toLowerCase() as any as TransferDirection,
        peer: s.peer ? {
          id: s.peer.id || '',
          name: s.peer.name || '',
          platform: (s.peer.platform || 'android').toLowerCase() as any as Platform,
          host: s.peer.host || '',
          port: s.peer.port || 0,
          last_seen: BigInt(s.peer.last_seen || s.peer.lastSeenAt || Date.now()),
        } : { id: '', name: '', platform: 'android' as any as Platform, host: '', port: 0, last_seen: BigInt(Date.now()) },
        created_at: BigInt(s.created_at || s.createdAt || Date.now()),
        updated_at: BigInt(s.updated_at || s.updatedAt || Date.now()),
        error: s.error,
      };
      return fromCoreTransferSession(coreSession);
    });
  }

  async acceptRequest(requestId: string): Promise<void> {
    const core = await this.getCore();
    await core.acceptRequest(requestId);
  }

  async rejectRequest(requestId: string, reason?: string): Promise<void> {
    const core = await this.getCore();
    await core.rejectRequest(requestId, reason);
  }

  async getReceivedFiles(): Promise<AppReceivedFile[]> {
    // TODO: Implement in MobileCore
    return [];
  }

  async pickFiles(_multiple: boolean): Promise<AppTransferFile[]> {
    // File picker not implemented yet for pure RN
    // Will use Android Intent-based file picker in the future
    console.warn('[ReactNativeCoreAdapter] pickFiles not implemented yet');
    return [];
  }

  async getDeviceInfo(): Promise<AppLocalDevice> {
    const core = await this.getCore();
    const device = await core.getLocalDevice();
    return fromCoreLocalDevice(device as unknown as LocalDevice);
  }

  async getLocalIp(): Promise<string> {
    const core = await this.getCore();
    const device = await core.getLocalDevice();
    return (device as any).host || '0.0.0.0';
  }

  async subscribe(handlers: AppEventHandlers): Promise<() => void> {
    this.handlers = handlers;
    const core = await this.getCore();

    this.eventUnsubscribe = core.subscribe((event: any) => {
      this.handleCoreEvent(event);
    });

    return () => {
      if (this.eventUnsubscribe) {
        this.eventUnsubscribe();
        this.eventUnsubscribe = null;
      }
    };
  }

  private handleCoreEvent(event: any): void {
    if (event.PeerDiscovered && this.handlers.onPeerDiscovered) {
      const peer = event.PeerDiscovered.peer;
      const corePeer: PeerDevice = {
        id: peer.id || '',
        name: peer.name || '',
        platform: (peer.platform || 'android').toLowerCase() as any as Platform,
        host: peer.host || '',
        port: peer.port || 0,
        last_seen: BigInt(peer.last_seen || Date.now()),
      };
      this.handlers.onPeerDiscovered(fromCorePeerDevice(corePeer));
    }

    if (event.PeerLost && this.handlers.onPeerLost) {
      this.handlers.onPeerLost(event.PeerLost.peer_id);
    }

    if (event.IncomingRequest && this.handlers.onIncomingRequest) {
      const req = event.IncomingRequest;
      const request: IncomingTransferRequest = {
        session_id: req.request_id || req.session_id || '',
        peer: req.peer ? {
          id: req.peer.id || '',
          name: req.peer.name || '',
          platform: (req.peer.platform || 'android').toLowerCase() as any as Platform,
          host: req.peer.host || '',
          port: req.peer.port || 0,
          last_seen: BigInt(req.peer.last_seen || Date.now()),
        } : { id: '', name: '', platform: 'android' as any as Platform, host: '', port: 0, last_seen: BigInt(Date.now()) },
        files: (req.files || []).map((f: any) => ({
          id: f.id || '',
          name: f.name || '',
          size: BigInt(f.size || 0),
          mime_type: f.mime_type || f.mimeType || 'application/octet-stream',
          path: f.path,
        })),
        total_size: BigInt(req.total_size || req.totalSize || 0),
        created_at: BigInt(req.created_at || req.createdAt || Date.now()),
      };
      this.handlers.onIncomingRequest(fromCoreIncomingRequest(request));
    }

    if (event.TransferProgress && this.handlers.onTransferProgress) {
      const progress = event.TransferProgress;
      this.handlers.onTransferProgress(
        fromCoreTransferProgress({
          session_id: progress.session_id || '',
          transferred: BigInt(progress.transferred || 0),
          total: BigInt(progress.total || 0),
        })
      );
    }

    if (event.TransferCompleted && this.handlers.onTransferComplete) {
      this.handlers.onTransferComplete(event.TransferCompleted.session_id);
    }

    if (event.TransferFailed && this.handlers.onTransferFailed) {
      const failed = event.TransferFailed;
      this.handlers.onTransferFailed({
        sessionId: failed.session_id || '',
        error: failed.error || 'Unknown error',
      });
    }
  }
}

// =============================================================================
// Singleton Instance
// =============================================================================

let _adapter: CoreAdapter | null = null;

/**
 * Get the core adapter instance
 *
 * Returns TauriCoreAdapter for desktop, ReactNativeCoreAdapter for mobile.
 */
export function getCoreAdapter(): CoreAdapter {
  if (!_adapter) {
    if (isTauri()) {
      console.log('[Core] Using Tauri adapter (desktop)');
      _adapter = new TauriCoreAdapter();
    } else {
      console.log('[Core] Using React Native adapter (mobile)');
      _adapter = new ReactNativeCoreAdapter();
    }
  }
  return _adapter;
}

/**
 * Reset the adapter (useful for testing)
 */
export function resetCoreAdapter(): void {
  _adapter = null;
}

// Export detection helper
export { isTauri };

// Re-export App-facing types for convenience
export type {
  AppPeerDevice,
  AppTransferFile,
  AppTransferSession,
  AppIncomingTransferRequest,
  AppReceivedFile,
  AppLocalDevice,
  AppTransferProgress,
  AppTransferStatus,
  AppTransferDirection,
};
