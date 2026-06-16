/**
 * MobileCore — single facade for the entire LocalSend mobile app.
 *
 * Owns the lifecycle (config → init → start HTTP server → start discovery →
 * subscribe events → stop) and exposes only end-user actions to the UI.
 *
 * UI code MUST NOT import `LocalSendNative` directly, MUST NOT call
 * `initialize` / `startHttpServer` / `startDiscovery` / `stopDiscovery` /
 * `shutdown` directly, and MUST NOT poll `getPeers` or `getSessions` itself.
 * Use the public methods and reactive subscriptions on this class.
 *
 * The sub-service accessors (`core.discovery`, `core.transfer`, etc.) are
 * namespacing facades that delegate back to the methods here.
 */

import type { EmitterSubscription } from 'react-native';

import { LocalSendNative, subscribeCoreEvents } from './native';
import type {
  NativeCoreConfig,
  NativeCoreEvent,
  NativeLocalDevice,
  NativePeerDevice,
  NativeTransferFile,
  NativeTransferSession,
} from './native';

import type { AppPlatform, AppTransferStatus, AppTransferDirection } from '@/features/platform/type-adapter';
import type {
  AppPeerDevice,
  AppTransferFile,
  AppTransferSession,
  AppIncomingTransferRequest,
} from '@/features/platform/type-adapter';

export type {
  AppPeerDevice,
  AppTransferFile,
  AppTransferSession,
  AppIncomingTransferRequest,
  AppLocalDevice,
} from '@/features/platform/type-adapter';

export interface MobileCoreConfig {
  deviceId?: string;
  deviceName?: string;
  httpPort: number;
  discoveryPort: number;
  chunkSize: number;
  transferTimeoutMs: number;
  receivedDirName: string;
  maxHistoryCount: number;
  broadcastIntervalMs: number;
  peerTimeoutMs: number;
  requirePairing: boolean;
  verifyChecksum: boolean;
  maxConcurrentTransfers: number;
}

export const defaultMobileCoreConfig: MobileCoreConfig = {
  httpPort: 53317,
  discoveryPort: 53318,
  chunkSize: 8192 * 1024,
  transferTimeoutMs: 300_000,
  receivedDirName: 'LocalSend',
  maxHistoryCount: 100,
  broadcastIntervalMs: 5_000,
  peerTimeoutMs: 15_000,
  requirePairing: false,
  verifyChecksum: true,
  maxConcurrentTransfers: 4,
};

// Tuning constants for internal polling
const PEER_POLL_MS = 2_000;
const SESSION_POLL_MS = 1_000;
const PEER_PRUNE_MS = 15_000;

// =============================================================================
// App-facing types (camelCase, number)
// =============================================================================

export interface AppTransferProgress {
  total: number;
  transferred: number;
  fileIndex: number;
  speedBps: number;
  etaSeconds: number;
}

// =============================================================================
// Native → App conversion
// =============================================================================

function normalizePlatform(p: string): AppPlatform {
  const lower = (p || '').toLowerCase();
  if (lower === 'ios') return 'ios';
  if (lower === 'android') return 'android';
  if (lower === 'macos' || lower === 'mac') return 'macos';
  if (lower === 'windows' || lower === 'win') return 'windows';
  if (lower === 'linux') return 'linux';
  if (lower === 'web') return 'web';
  return 'android';
}

function normalizeStatus(s: string): AppTransferStatus {
  const lower = (s || '').toLowerCase();
  if (lower === 'pending' || lower === 'queued' || lower === 'waiting') return 'pending';
  if (lower === 'inprogress' || lower === 'in_progress' || lower === 'active' || lower === 'running') {
    return 'inprogress';
  }
  if (lower === 'completed' || lower === 'complete' || lower === 'success' || lower === 'finished') {
    return 'completed';
  }
  if (lower === 'failed' || lower === 'error') return 'failed';
  if (lower === 'cancelled' || lower === 'canceled' || lower === 'rejected') return 'cancelled';
  return 'pending';
}

function normalizeDirection(d: string): AppTransferDirection {
  const lower = (d || '').toLowerCase();
  return lower === 'receive' || lower === 'incoming' ? 'receive' : 'send';
}

function peerFromNative(p: NativePeerDevice): AppPeerDevice {
  return {
    id: p.id,
    name: p.name,
    platform: normalizePlatform(p.platform),
    host: p.host,
    port: p.port,
    lastSeenAt: p.lastSeen,
  };
}

function fileFromNative(f: NativeTransferFile): AppTransferFile {
  return {
    id: f.id,
    name: f.name,
    size: f.size,
    mimeType: f.mimeType || 'application/octet-stream',
    path: f.path ?? undefined,
  };
}

function progressFromNative(
  total: number,
  transferred: number,
  fileIndex = 0,
  speedBps = 0,
  etaSeconds = 0,
) {
  const percentage = total > 0 ? Math.min(100, (transferred / total) * 100) : 0;
  return { total, transferred, percentage, fileIndex, speedBps, etaSeconds };
}

function sessionFromNative(s: NativeTransferSession): AppTransferSession {
  return {
    id: s.id,
    peerId: s.peer?.id ?? '',
    peer: peerFromNative(s.peer),
    files: (s.files || []).map(fileFromNative),
    status: normalizeStatus(s.status),
    direction: normalizeDirection(s.direction),
    progress: progressFromNative(s.totalSize, s.transferredSize),
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    error: s.error ?? undefined,
  };
}

function localDeviceFromNative(d: NativeLocalDevice): {
  id: string;
  name: string;
  platform: AppPlatform;
  host: string;
  port: number;
} {
  return {
    id: d.id,
    name: d.name,
    platform: normalizePlatform(d.platform),
    host: d.host,
    port: d.port,
  };
}

// =============================================================================
// MobileCore
// =============================================================================

type Listener = () => void;

export class MobileCore {
  readonly discovery: DiscoveryFacade;
  readonly transfer: TransferFacade;
  readonly server: ServerFacade;
  readonly storage: StorageFacade;
  readonly device: DeviceFacade;

  private readonly config: MobileCoreConfig;

  private running = false;

  // Reactive state (replaced immutably; subscribers are notified on change)
  private peersMap = new Map<string, AppPeerDevice>();
  private sessionsMap = new Map<string, AppTransferSession>();
  private incomingMap = new Map<string, AppIncomingTransferRequest>();
  private localDevice: { id: string; name: string; platform: AppPlatform; host: string; port: number } | null = null;

  // Stable snapshot arrays — useSyncExternalStore requires getSnapshot to
  // return the same reference until data actually changes. The arrays below
  // are only replaced when the underlying Map is replaced.
  private peersSnapshot: AppPeerDevice[] = [];
  private sessionsSnapshot: AppTransferSession[] = [];
  private incomingSnapshot: AppIncomingTransferRequest[] = [];

  // Subscribers
  private peerListeners = new Set<Listener>();
  private sessionListeners = new Set<Listener>();
  private incomingListeners = new Set<Listener>();
  private localDeviceListeners = new Set<Listener>();
  private errorListeners = new Set<Listener>();

  // Last error surfaced from the core (populated by handleCoreEvent)
  private lastError: { code: string; message: string; sessionId?: string; peerId?: string; at: number } | null = null;

  // Internal timers + subscription
  private eventSub: EmitterSubscription | null = null;
  private peerPollTimer: ReturnType<typeof setInterval> | null = null;
  private sessionPollTimer: ReturnType<typeof setInterval> | null = null;
  private peerPruneTimer: ReturnType<typeof setInterval> | null = null;

  constructor(config: Partial<MobileCoreConfig> = {}) {
    this.config = { ...defaultMobileCoreConfig, ...config };

    this.discovery = new DiscoveryFacade(this);
    this.transfer = new TransferFacade(this);
    this.server = new ServerFacade(this);
    this.storage = new StorageFacade(this);
    this.device = new DeviceFacade(this);
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  async start(overrides: Partial<MobileCoreConfig> = {}): Promise<void> {
    if (this.running) return;
    const finalConfig: MobileCoreConfig = { ...this.config, ...overrides };
    const nativeConfig: NativeCoreConfig = {
      deviceId: finalConfig.deviceId,
      deviceName: finalConfig.deviceName,
      httpPort: finalConfig.httpPort,
      discoveryPort: finalConfig.discoveryPort,
      chunkSize: finalConfig.chunkSize,
      transferTimeoutMs: finalConfig.transferTimeoutMs,
      receivedDirName: finalConfig.receivedDirName,
      maxHistoryCount: finalConfig.maxHistoryCount,
      broadcastIntervalMs: finalConfig.broadcastIntervalMs,
      peerTimeoutMs: finalConfig.peerTimeoutMs,
      requirePairing: finalConfig.requirePairing,
      verifyChecksum: finalConfig.verifyChecksum,
      maxConcurrentTransfers: finalConfig.maxConcurrentTransfers,
    };

    // Internal steps — UI never calls these directly.
    await LocalSendNative.initialize(nativeConfig);
    await LocalSendNative.startHttpServer();
    await LocalSendNative.startDiscovery();

    this.eventSub = await subscribeCoreEvents((e) => this.handleCoreEvent(e));

    this.peerPollTimer = setInterval(() => {
      void this.refreshPeers();
    }, PEER_POLL_MS);
    this.sessionPollTimer = setInterval(() => {
      void this.refreshSessions();
    }, SESSION_POLL_MS);
    this.peerPruneTimer = setInterval(() => this.prunePeers(), PEER_PRUNE_MS);

    // Seed local device + initial state
    void this.refreshLocalDevice();
    void this.refreshPeers();
    void this.refreshSessions();

    this.running = true;
  }

  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;

    if (this.peerPollTimer) clearInterval(this.peerPollTimer);
    if (this.sessionPollTimer) clearInterval(this.sessionPollTimer);
    if (this.peerPruneTimer) clearInterval(this.peerPruneTimer);
    this.peerPollTimer = null;
    this.sessionPollTimer = null;
    this.peerPruneTimer = null;

    if (this.eventSub) {
      this.eventSub.remove();
      this.eventSub = null;
    }

    try {
      await LocalSendNative.stopDiscovery();
    } catch (err) {
      console.warn('[MobileCore] stopDiscovery failed', err);
    }
    try {
      await LocalSendNative.stopHttpServer();
    } catch (err) {
      console.warn('[MobileCore] stopHttpServer failed', err);
    }
    try {
      await LocalSendNative.shutdown();
    } catch (err) {
      console.warn('[MobileCore] shutdown failed', err);
    }
  }

  isRunning(): boolean {
    return this.running;
  }

  // -------------------------------------------------------------------------
  // Public state accessors (reactive)
  // -------------------------------------------------------------------------

  peers(): AppPeerDevice[] {
    return this.peersSnapshot;
  }

  sessions(): AppTransferSession[] {
    return this.sessionsSnapshot;
  }

  incomingRequests(): AppIncomingTransferRequest[] {
    return this.incomingSnapshot;
  }

  getLocalDevice() {
    return this.localDevice;
  }

  getLastError() {
    return this.lastError;
  }

  clearLastError() {
    this.lastError = null;
  }

  subscribePeers(listener: Listener): () => void {
    this.peerListeners.add(listener);
    return () => this.peerListeners.delete(listener);
  }
  subscribeSessions(listener: Listener): () => void {
    this.sessionListeners.add(listener);
    return () => this.sessionListeners.delete(listener);
  }
  subscribeIncomingRequests(listener: Listener): () => void {
    this.incomingListeners.add(listener);
    return () => this.incomingListeners.delete(listener);
  }
  subscribeLocalDevice(listener: Listener): () => void {
    this.localDeviceListeners.add(listener);
    return () => this.localDeviceListeners.delete(listener);
  }
  subscribeErrors(listener: Listener): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  // -------------------------------------------------------------------------
  // End-user actions (the ONLY surface UI should call)
  // -------------------------------------------------------------------------

  async sendFiles(peer: AppPeerDevice, files: AppTransferFile[]): Promise<string> {
    const nativePeer: NativePeerDevice = {
      id: peer.id,
      name: peer.name,
      platform: peer.platform,
      host: peer.host,
      port: peer.port,
      lastSeen: peer.lastSeenAt,
    };
    const nativeFiles: NativeTransferFile[] = files.map((f) => ({
      id: f.id,
      name: f.name,
      size: f.size,
      mimeType: f.mimeType,
      path: f.path,
    }));
    return LocalSendNative.sendFiles(nativePeer, nativeFiles);
  }

  async cancelTransfer(sessionId: string): Promise<void> {
    await LocalSendNative.cancelTransfer(sessionId);
  }

  async acceptRequest(sessionId: string): Promise<void> {
    const incoming = this.incomingMap.get(sessionId);
    await LocalSendNative.acceptRequest(sessionId);
    this.incomingMap.delete(sessionId);
    this.rebuildIncomingSnapshot();
    this.notifyIncoming();

    // Pre-create a session so the in-flight `transfer-progress` events have
    // something to update. Without this the receiver would only see the
    // session appear on `transfer-completed` (via refreshSessions).
    if (incoming) {
      const now = Date.now();
      this.sessionsMap.set(sessionId, {
        id: sessionId,
        peerId: incoming.peer.id,
        peer: incoming.peer,
        files: incoming.files,
        status: 'inprogress',
        direction: 'receive',
        progress: progressFromNative(incoming.totalSize, 0),
        createdAt: incoming.createdAt,
        updatedAt: now,
      });
      this.rebuildSessionSnapshot();
      this.notifySessions();
    }
  }

  async rejectRequest(sessionId: string, reason?: string): Promise<void> {
    await LocalSendNative.rejectRequest(sessionId, reason);
    this.incomingMap.delete(sessionId);
    this.rebuildIncomingSnapshot();
    this.notifyIncoming();
  }

  async pickFiles(multiple = true): Promise<AppTransferFile[]> {
    const native = await LocalSendNative.pickFiles(multiple);
    return native.map(fileFromNative);
  }

  async getReceivedFiles(): Promise<unknown[]> {
    return LocalSendNative.getReceivedFiles();
  }

  async setAlias(name: string): Promise<void> {
    await LocalSendNative.setAlias(name);
    // The native side should re-emit the local device change via the event stream,
    // but force-refresh in case the event was missed.
    void this.refreshLocalDevice();
  }

  async setHttpPort(port: number): Promise<void> {
    await LocalSendNative.setHttpPort(port);
    void this.refreshLocalDevice();
  }

  async setRequirePairing(on: boolean): Promise<void> {
    await LocalSendNative.setRequirePairing(on);
  }

  async setVerifyChecksum(on: boolean): Promise<void> {
    await LocalSendNative.setVerifyChecksum(on);
  }

  async setDownloadDir(path: string): Promise<void> {
    await LocalSendNative.setDownloadDir(path);
  }

  // -------------------------------------------------------------------------
  // Internal helpers
  // -------------------------------------------------------------------------

  // Rebuild the public-facing array from the underlying map. Always allocates
  // a new array — the snapshot is what consumers hold a reference to via
  // useSyncExternalStore, so any mutation must produce a new reference to
  // notify them.
  private rebuildPeerSnapshot(): void {
    this.peersSnapshot = Array.from(this.peersMap.values());
  }
  private rebuildSessionSnapshot(): void {
    this.sessionsSnapshot = Array.from(this.sessionsMap.values()).sort(
      (a, b) => b.createdAt - a.createdAt
    );
  }
  private rebuildIncomingSnapshot(): void {
    this.incomingSnapshot = Array.from(this.incomingMap.values());
  }

  private async refreshLocalDevice(): Promise<void> {
    const d = await LocalSendNative.getLocalDevice();
    if (d) {
      this.localDevice = localDeviceFromNative(d);
      this.notifyLocalDevice();
    }
  }

  private async refreshPeers(): Promise<void> {
    if (!this.running) return;
    try {
      const peers = await LocalSendNative.getPeers();
      const next = new Map<string, AppPeerDevice>();
      for (const p of peers) {
        const app = peerFromNative(p);
        next.set(app.id, app);
      }
      this.peersMap = next;
      this.rebuildPeerSnapshot();
      this.notifyPeers();
    } catch (err) {
      console.warn('[MobileCore] refreshPeers failed', err);
    }
  }

  private async refreshSessions(): Promise<void> {
    if (!this.running) return;
    try {
      const sessions = await LocalSendNative.getSessions();
      const next = new Map<string, AppTransferSession>();
      for (const s of sessions) {
        const app = sessionFromNative(s);
        next.set(app.id, app);
      }
      // The receive path on the native side doesn't register a session in
      // TransferCore (the HTTP server handles it directly), so a session
      // pre-created by acceptRequest would be wiped out on the next poll.
      // Preserve any in-flight sessions the native side doesn't know about
      // until the native side reports a matching entry.
      for (const [id, existing] of this.sessionsMap) {
        if (!next.has(id)) next.set(id, existing);
      }
      this.sessionsMap = next;
      this.rebuildSessionSnapshot();
      this.notifySessions();
    } catch (err) {
      console.warn('[MobileCore] refreshSessions failed', err);
    }
  }

  private prunePeers(): void {
    const now = Date.now();
    let changed = false;
    for (const [id, peer] of this.peersMap) {
      if (now - peer.lastSeenAt > this.config.peerTimeoutMs) {
        this.peersMap.delete(id);
        changed = true;
      }
    }
    if (changed) {
      this.rebuildPeerSnapshot();
      this.notifyPeers();
    }
  }

  private handleCoreEvent(event: NativeCoreEvent): void {
    // The Rust core serializes CoreEvent with `#[serde(tag = "type")]`, producing
    // a flat object like `{ type: "incoming-request", request_id, peer, ... }`.
    // Older Tauri-side senders emit a nested shape `{ IncomingRequest: {...} }`,
    // so we still check both. The flat shape is preferred when `event.type` is
    // present.
    //
    // IMPORTANT: dispatch must be a `switch` on event.type, NOT a chain of
    // `if (type === 'x') { ...; return; }`. Metro/Hermes turns that pattern
    // into an `if/else if` chain whose `return;`s get optimized away, which
    // silently elides some branch bodies (e.g. `incoming-request`). A `switch`
    // keeps every case live.

    const type = event.type;

    // ---- Flat (tagged) dispatch ----
    switch (type) {
      case 'peer-discovered':
      case 'peer-updated': {
        if (event.peer) {
          const peer = peerFromNative(event.peer);
          this.peersMap.set(peer.id, peer);
          this.rebuildPeerSnapshot();
          this.notifyPeers();
        }
        return;
      }
      case 'peer-lost': {
        if (event.peer_id && this.peersMap.delete(event.peer_id)) {
          this.rebuildPeerSnapshot();
          this.notifyPeers();
        }
        return;
      }
      case 'incoming-request': {
        const sessionId = event.request_id ?? '';
        console.log(`[MobileCore] Incoming request event: sessionId=${sessionId}, peer=${event.peer?.id}, files=${event.files?.length ?? 0}`);
        if (sessionId && event.peer) {
          this.incomingMap.set(sessionId, {
            sessionId,
            peer: peerFromNative(event.peer),
            files: (event.files || []).map(fileFromNative),
            totalSize: event.total_size ?? 0,
            createdAt: Date.now(),
          });
          this.rebuildIncomingSnapshot();
          this.notifyIncoming();
        }
        return;
      }
      case 'transfer-progress':
      case 'transfer-session-progress': {
        if (event.session_id) {
          const existing = this.sessionsMap.get(event.session_id);
          if (existing) {
            this.sessionsMap.set(event.session_id, {
              ...existing,
              status: 'inprogress',
              progress: progressFromNative(
                event.total ?? 0,
                event.transferred ?? 0,
                event.file_index ?? existing.progress.fileIndex,
                event.speed_bps ?? existing.progress.speedBps,
                event.eta_seconds ?? existing.progress.etaSeconds,
              ),
            });
            this.rebuildSessionSnapshot();
            this.notifySessions();
          }
        }
        return;
      }
      case 'transfer-completed': {
        if (event.session_id) {
          const existing = this.sessionsMap.get(event.session_id);
          if (existing) {
            this.sessionsMap.set(event.session_id, { ...existing, status: 'completed' });
            this.rebuildSessionSnapshot();
            this.notifySessions();
          } else {
            void this.refreshSessions();
          }
          if (this.incomingMap.delete(event.session_id)) {
            this.rebuildIncomingSnapshot();
            this.notifyIncoming();
          }
        }
        return;
      }
      case 'transfer-failed': {
        if (event.session_id) {
          const existing = this.sessionsMap.get(event.session_id);
          if (existing) {
            this.sessionsMap.set(event.session_id, {
              ...existing,
              status: 'failed',
              error: event.error ?? 'Transfer failed',
            });
            this.rebuildSessionSnapshot();
            this.notifySessions();
          }
        }
        return;
      }
      case 'transfer-cancelled': {
        if (event.session_id) {
          const existing = this.sessionsMap.get(event.session_id);
          if (existing) {
            this.sessionsMap.set(event.session_id, { ...existing, status: 'cancelled' });
            this.rebuildSessionSnapshot();
            this.notifySessions();
          }
        }
        return;
      }
      case 'request-accepted':
      case 'request-rejected': {
        if (event.request_id && this.incomingMap.delete(event.request_id)) {
          this.rebuildIncomingSnapshot();
          this.notifyIncoming();
        }
        return;
      }
      case 'error': {
        this.lastError = {
          code: event.code || 'Unknown',
          message: event.message || 'Unknown error',
          at: Date.now(),
        };
        this.notifyErrors();
        return;
      }
      case 'server-started':
      case 'server-stopped':
      case 'discovery-started':
      case 'discovery-stopped':
      case 'core-started':
      case 'core-stopped':
        return;
      default:
        break;
    }

    // ---- Legacy (nested) dispatch for backwards compatibility ----
    if (event.PeerDiscovered?.peer) {
      const peer = peerFromNative(event.PeerDiscovered.peer);
      this.peersMap.set(peer.id, peer);
      this.rebuildPeerSnapshot();
      this.notifyPeers();
    }
    if (event.PeerLost?.peer_id) {
      if (this.peersMap.delete(event.PeerLost.peer_id)) {
        this.rebuildPeerSnapshot();
        this.notifyPeers();
      }
    }
    if (event.IncomingRequest) {
      const req = event.IncomingRequest;
      const sessionId = req.request_id ?? req.session_id ?? '';
      const peer = peerFromNative(req.peer);
      const total = req.total_size ?? req.totalSize ?? 0;
      const created = req.created_at ?? req.createdAt ?? Date.now();
      if (sessionId) {
        this.incomingMap.set(sessionId, {
          sessionId,
          peer,
          files: (req.files || []).map(fileFromNative),
          totalSize: total,
          createdAt: created,
        });
        this.rebuildIncomingSnapshot();
        this.notifyIncoming();
      }
    }
    if (event.TransferProgress) {
      const { session_id, transferred, total } = event.TransferProgress;
      const existing = this.sessionsMap.get(session_id);
      if (existing) {
        this.sessionsMap.set(session_id, {
          ...existing,
          status: 'inprogress',
          progress: progressFromNative(
            total,
            transferred,
            existing.progress.fileIndex,
            existing.progress.speedBps,
            existing.progress.etaSeconds,
          ),
        });
        this.rebuildSessionSnapshot();
        this.notifySessions();
      }
    }
    if (event.TransferCompleted) {
      const id = event.TransferCompleted.session_id;
      const existing = this.sessionsMap.get(id);
      if (existing) {
        this.sessionsMap.set(id, { ...existing, status: 'completed' });
        this.rebuildSessionSnapshot();
        this.notifySessions();
      } else {
        // We don't have the full session yet — poll will reconcile.
        void this.refreshSessions();
      }
    }
    if (event.TransferFailed) {
      const { session_id, error } = event.TransferFailed;
      const existing = this.sessionsMap.get(session_id);
      if (existing) {
        this.sessionsMap.set(session_id, { ...existing, status: 'failed', error });
        this.rebuildSessionSnapshot();
        this.notifySessions();
      }
    }
    if (event.TransferError) {
      const { session_id, code, message } = event.TransferError;
      this.lastError = {
        code: code || 'TransferFailed',
        message,
        sessionId: session_id,
        at: Date.now(),
      };
      const existing = this.sessionsMap.get(session_id);
      if (existing) {
        this.sessionsMap.set(session_id, { ...existing, status: 'failed', error: code || message });
        this.rebuildSessionSnapshot();
        this.notifySessions();
      }
      this.notifyErrors();
    }
    if (event.ErrorEvent) {
      const { code, message, sessionId, peerId } = event.ErrorEvent;
      this.lastError = {
        code: code || 'Unknown',
        message,
        sessionId,
        peerId,
        at: Date.now(),
      };
      this.notifyErrors();
    }
  }

  private notifyPeers(): void {
    for (const l of this.peerListeners) l();
  }
  private notifySessions(): void {
    for (const l of this.sessionListeners) l();
  }
  private notifyIncoming(): void {
    for (const l of this.incomingListeners) l();
  }
  private notifyLocalDevice(): void {
    for (const l of this.localDeviceListeners) l();
  }
  private notifyErrors(): void {
    for (const l of this.errorListeners) l();
  }
}

// =============================================================================
// Sub-service facades (namespacing only — all delegate to MobileCore)
// =============================================================================

class DiscoveryFacade {
  private running = false;
  constructor(private readonly core: MobileCore) {}
  async start(): Promise<void> {
    await LocalSendNative.startDiscovery();
    this.running = true;
  }
  async stop(): Promise<void> {
    await LocalSendNative.stopDiscovery();
    this.running = false;
  }
  isRunning(): boolean { return this.running; }
  list(): AppPeerDevice[] { return this.core.peers(); }
  subscribe(listener: Listener): () => void { return this.core.subscribePeers(listener); }
}

class TransferFacade {
  constructor(private readonly core: MobileCore) {}
  list(): AppTransferSession[] { return this.core.sessions(); }
  incoming(): AppIncomingTransferRequest[] { return this.core.incomingRequests(); }
  send(peer: AppPeerDevice, files: AppTransferFile[]): Promise<string> {
    return this.core.sendFiles(peer, files);
  }
  cancel(sessionId: string): Promise<void> { return this.core.cancelTransfer(sessionId); }
  accept(sessionId: string): Promise<void> { return this.core.acceptRequest(sessionId); }
  reject(sessionId: string, reason?: string): Promise<void> {
    return this.core.rejectRequest(sessionId, reason);
  }
  subscribe(listener: Listener): () => void { return this.core.subscribeSessions(listener); }
  subscribeIncoming(listener: Listener): () => void {
    return this.core.subscribeIncomingRequests(listener);
  }
}

class ServerFacade {
  constructor(private readonly core: MobileCore) {}
  isRunning(): boolean { return this.core.isRunning(); }
}

class StorageFacade {
  constructor(private readonly core: MobileCore) {}
  pickFiles(multiple = true): Promise<AppTransferFile[]> { return this.core.pickFiles(multiple); }
  getReceivedFiles(): Promise<unknown[]> { return this.core.getReceivedFiles(); }
}

class DeviceFacade {
  constructor(private readonly core: MobileCore) {}
  getLocal() { return this.core.getLocalDevice(); }
  subscribe(listener: Listener): () => void { return this.core.subscribeLocalDevice(listener); }
}
