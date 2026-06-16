/**
 * Tauri Commands API
 *
 * TypeScript wrappers for Tauri IPC commands.
 * Provides type-safe access to the backend Mock Core.
 */

import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import type {
  PeerDevice,
  Platform,
  TransferFile,
  TransferSession,
  ReceivedFile,
  IncomingTransferRequest,
  LocalDevice,
} from '../types/transfer';

// =============================================================================
// Discovery API
// =============================================================================

/** Start device discovery service */
export async function startDiscovery(): Promise<void> {
  return invoke<void>('start_discovery');
}

/** Stop device discovery service */
export async function stopDiscovery(): Promise<void> {
  return invoke<void>('stop_discovery');
}

/** Get all discovered peer devices */
export async function getPeers(): Promise<PeerDevice[]> {
  return invoke<PeerDevice[]>('get_peers');
}

/** Check if discovery is running */
export async function isDiscoveryRunning(): Promise<boolean> {
  return invoke<boolean>('is_discovery_running');
}

/** Add a mock peer for testing */
export async function addMockPeer(
  name: string,
  platform: Platform,
  host: string
): Promise<PeerDevice> {
  return invoke<PeerDevice>('add_mock_peer', { name, platform, host });
}

/** Remove a mock peer */
export async function removeMockPeer(peerId: string): Promise<void> {
  return invoke<void>('remove_mock_peer', { peerId });
}

// =============================================================================
// Transfer API
// =============================================================================

/** Send files to a peer */
export async function sendFiles(
  peer: PeerDevice,
  files: TransferFile[]
): Promise<string> {
  return invoke<string>('send_files', { peer, files });
}

/** Cancel an ongoing transfer */
export async function cancelTransfer(sessionId: string): Promise<void> {
  return invoke<void>('cancel_transfer', { sessionId });
}

/** Get all transfer sessions */
export async function getSessions(): Promise<TransferSession[]> {
  return invoke<TransferSession[]>('get_sessions');
}

/** Get a specific transfer session */
export async function getSession(sessionId: string): Promise<TransferSession | null> {
  return invoke<TransferSession | null>('get_session', { sessionId });
}

/** Accept an incoming transfer request */
export async function acceptRequest(requestId: string): Promise<void> {
  return invoke<void>('accept_request', { requestId });
}

/** Reject an incoming transfer request */
export async function rejectRequest(
  requestId: string,
  reason?: string
): Promise<void> {
  return invoke<void>('reject_request', { requestId, reason });
}

/** Simulate an incoming request (for testing) */
export async function simulateIncomingRequest(
  peer: PeerDevice,
  files: TransferFile[]
): Promise<void> {
  return invoke<void>('simulate_incoming_request', { peer, files });
}

// =============================================================================
// Server API
// =============================================================================

/** Start the HTTP server for receiving files */
export async function startServer(): Promise<void> {
  return invoke<void>('start_server');
}

/** Stop the HTTP server */
export async function stopServer(): Promise<void> {
  return invoke<void>('stop_server');
}

/** Check if server is running */
export async function isServerRunning(): Promise<boolean> {
  return invoke<boolean>('is_server_running');
}

// =============================================================================
// Storage API
// =============================================================================

/** Get all received files */
export async function getReceivedFiles(): Promise<ReceivedFile[]> {
  return invoke<ReceivedFile[]>('get_received_files');
}

/** Clear received files history */
export async function clearReceivedFiles(): Promise<void> {
  return invoke<void>('clear_received_files');
}

/** Open file picker dialog */
export async function pickFiles(
  multiple: boolean = false,
  filters?: Array<{ name: string; extensions: string[] }>
): Promise<TransferFile[]> {
  const filterTuples = filters?.map((f) => [f.name, f.extensions] as [string, string[]]);
  return invoke<TransferFile[]>('pick_files', { multiple, filters: filterTuples });
}

/** Save a file to a specific location */
export async function saveFile(
  file: TransferFile,
  defaultPath?: string
): Promise<string> {
  return invoke<string>('save_file', { file, defaultPath });
}

// =============================================================================
// Network API
// =============================================================================

/** Get local device information */
export async function getDeviceInfo(): Promise<LocalDevice> {
  return invoke<LocalDevice>('get_device_info');
}

/** Get local IP address */
export async function getLocalIp(): Promise<string> {
  return invoke<string>('get_local_ip');
}

/** Get device name */
export async function getDeviceName(): Promise<string> {
  return invoke<string>('get_device_name');
}

/** Get platform type */
export async function getPlatform(): Promise<Platform> {
  return invoke<Platform>('get_platform');
}

// =============================================================================
// Event Listeners
// =============================================================================

export interface EventHandlers {
  onPeerDiscovered?: (peer: PeerDevice) => void;
  onPeerLost?: (peerId: string) => void;
  onIncomingRequest?: (request: IncomingTransferRequest) => void;
  onTransferProgress?: (event: { sessionId: string; transferred: bigint; total: bigint }) => void;
  onTransferComplete?: (sessionId: string) => void;
  onTransferFailed?: (event: { sessionId: string; error: string }) => void;
}

/**
 * Subscribe to core events
 *
 * Returns an unsubscribe function to clean up listeners.
 *
 * @example
 * ```typescript
 * const unsubscribe = subscribeToEvents({
 *   onPeerDiscovered: (peer) => console.log('Found:', peer.name),
 *   onTransferProgress: (e) => console.log('Progress:', e.transferred / e.total),
 * });
 *
 * // Later...
 * unsubscribe();
 * ```
 */
export async function subscribeToEvents(handlers: EventHandlers): Promise<UnlistenFn> {
  const unlisteners: UnlistenFn[] = [];

  if (handlers.onPeerDiscovered) {
    const unlisten = await listen<{ peer: PeerDevice }>('peer-discovered', (event) => {
      handlers.onPeerDiscovered!(event.payload.peer);
    });
    unlisteners.push(unlisten);
  }

  if (handlers.onPeerLost) {
    const unlisten = await listen<{ peer_id: string }>('peer-lost', (event) => {
      handlers.onPeerLost!(event.payload.peer_id);
    });
    unlisteners.push(unlisten);
  }

  if (handlers.onIncomingRequest) {
    const unlisten = await listen<{ request: IncomingTransferRequest }>(
      'incoming-request',
      (event) => {
        handlers.onIncomingRequest!(event.payload.request);
      }
    );
    unlisteners.push(unlisten);
  }

  if (handlers.onTransferProgress) {
    const unlisten = await listen<{ session_id: string; transferred: bigint; total: bigint }>('transfer-progress', (event) => {
      handlers.onTransferProgress!({ sessionId: event.payload.session_id, transferred: event.payload.transferred, total: event.payload.total });
    });
    unlisteners.push(unlisten);
  }

  if (handlers.onTransferComplete) {
    const unlisten = await listen<{ session_id: string }>('transfer-completed', (event) => {
      handlers.onTransferComplete!(event.payload.session_id);
    });
    unlisteners.push(unlisten);
  }

  if (handlers.onTransferFailed) {
    const unlisten = await listen<{ session_id: string; error: string }>('transfer-failed', (event) => {
      handlers.onTransferFailed!({ sessionId: event.payload.session_id, error: event.payload.error });
    });
    unlisteners.push(unlisten);
  }

  // Return combined unlisten function
  return () => {
    unlisteners.forEach((unlisten) => unlisten());
  };
}

// =============================================================================
// High-level API Class
// =============================================================================

/**
 * LocalSend Core API
 *
 * High-level API for interacting with the LocalSend core.
 *
 * @example
 * ```typescript
 * const api = new LocalSendApi();
 *
 * // Subscribe to events
 * api.subscribe({
 *   onPeerDiscovered: (peer) => console.log('Found peer:', peer.name),
 * });
 *
 * // Start discovery
 * await api.startDiscovery();
 *
 * // Send files when peer is found
 * const files = await api.pickFiles(true);
 * const peer = (await api.getPeers())[0];
 * if (peer) {
 *   const sessionId = await api.sendFiles(peer, files);
 * }
 * ```
 */
export class LocalSendApi {
  private unsubscribe?: UnlistenFn;

  /** Subscribe to core events */
  async subscribe(handlers: EventHandlers): Promise<void> {
    this.unsubscribe = await subscribeToEvents(handlers);
  }

  /** Unsubscribe from all events */
  async unsubscribeAll(): Promise<void> {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = undefined;
    }
  }

  // Discovery
  startDiscovery = startDiscovery;
  stopDiscovery = stopDiscovery;
  getPeers = getPeers;
  isDiscoveryRunning = isDiscoveryRunning;

  // Transfer
  sendFiles = sendFiles;
  cancelTransfer = cancelTransfer;
  getSessions = getSessions;
  getSession = getSession;
  acceptRequest = acceptRequest;
  rejectRequest = rejectRequest;

  // Server
  startServer = startServer;
  stopServer = stopServer;
  isServerRunning = isServerRunning;

  // Storage
  getReceivedFiles = getReceivedFiles;
  clearReceivedFiles = clearReceivedFiles;
  pickFiles = pickFiles;
  saveFile = saveFile;

  // Network
  getDeviceInfo = getDeviceInfo;
  getLocalIp = getLocalIp;
  getDeviceName = getDeviceName;
  getPlatform = getPlatform;

  // Testing
  addMockPeer = addMockPeer;
  removeMockPeer = removeMockPeer;
  simulateIncomingRequest = simulateIncomingRequest;
}
