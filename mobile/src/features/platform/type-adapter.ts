/**
 * UniFFI ↔ App Type Adapter
 *
 * Converts between Rust-generated types (snake_case, bigint) and
 * App-facing types (camelCase, number).
 *
 * Rust core → App: use fromCore* functions
 * App → Rust core: use toCore* functions
 */

import type {
  PeerDevice as CorePeerDevice,
  TransferFile as CoreTransferFile,
  TransferSession as CoreTransferSession,
  IncomingTransferRequest as CoreIncomingTransferRequest,
  ReceivedFile as CoreReceivedFile,
  LocalDevice as CoreLocalDevice,
  Platform as CorePlatform,
} from '@/types';

// =============================================================================
// App-facing types (camelCase, number)
// =============================================================================

export interface AppPeerDevice {
  id: string;
  name: string;
  platform: AppPlatform;
  host: string;
  port: number;
  lastSeenAt: number;
}

export interface AppTransferFile {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  path?: string;
}

export interface AppTransferSession {
  id: string;
  peerId: string;
  peer: AppPeerDevice;
  files: AppTransferFile[];
  status: AppTransferStatus;
  direction: AppTransferDirection;
  progress: {
    total: number;
    transferred: number;
    percentage: number;
    fileIndex: number;
    speedBps: number;
    etaSeconds: number;
  };
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
  error?: string;
}

export interface AppIncomingTransferRequest {
  sessionId: string;
  peer: AppPeerDevice;
  files: AppTransferFile[];
  totalSize: number;
  createdAt: number;
}

export interface AppReceivedFile {
  id: string;
  name: string;
  size: number;
  path: string;
  receivedAt: number;
  fromPeer: string;
}

export interface AppLocalDevice {
  id: string;
  name: string;
  platform: AppPlatform;
  host: string;
  port: number;
}

export type AppPlatform = 'ios' | 'android' | 'macos' | 'windows' | 'linux' | 'web';

export type AppTransferStatus = 'pending' | 'inprogress' | 'completed' | 'failed' | 'cancelled';

export type AppTransferDirection = 'send' | 'receive';

export interface AppTransferProgress {
  sessionId: string;
  transferred: number;
  total: number;
}

// =============================================================================
// Conversion helpers
// =============================================================================

function bigintToNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    return Number(value); // may lose precision but won't throw
  }
  return Number(value);
}

function numberToBigint(value: number): bigint {
  return BigInt(Math.round(value));
}

// =============================================================================
// Core → App conversions (snake_case/bigint → camelCase/number)
// =============================================================================

export function fromCorePeerDevice(core: CorePeerDevice): AppPeerDevice {
  return {
    id: core.id,
    name: core.name,
    platform: core.platform as AppPlatform,
    host: core.host,
    port: core.port,
    lastSeenAt: bigintToNumber(core.last_seen),
  };
}

export function fromCoreTransferFile(core: CoreTransferFile): AppTransferFile {
  return {
    id: core.id,
    name: core.name,
    size: bigintToNumber(core.size),
    mimeType: core.mime_type,
    path: core.path,
  };
}

export function fromCoreTransferFiles(core: CoreTransferFile[]): AppTransferFile[] {
  return core.map(fromCoreTransferFile);
}

export function fromCoreTransferSession(core: CoreTransferSession): AppTransferSession {
  const total = bigintToNumber(core.total_size);
  const transferred = bigintToNumber(core.transferred_size);
  return {
    id: core.id,
    peerId: core.peer.id,
    peer: fromCorePeerDevice(core.peer),
    files: fromCoreTransferFiles(core.files),
    status: core.status as AppTransferStatus,
    direction: core.direction as AppTransferDirection,
    progress: {
      total,
      transferred,
      percentage: total > 0 ? (transferred / total) * 100 : 0,
    },
    createdAt: bigintToNumber(core.created_at),
    updatedAt: bigintToNumber(core.updated_at),
    completedAt:
      core.status === 'completed' ? bigintToNumber(core.updated_at) : undefined,
    error: core.error,
  };
}

export function fromCoreTransferSessions(
  core: CoreTransferSession[]
): AppTransferSession[] {
  return core.map(fromCoreTransferSession);
}

export function fromCoreIncomingRequest(
  core: CoreIncomingTransferRequest
): AppIncomingTransferRequest {
  return {
    sessionId: core.session_id,
    peer: fromCorePeerDevice(core.peer),
    files: fromCoreTransferFiles(core.files),
    totalSize: bigintToNumber(core.total_size),
    createdAt: bigintToNumber(core.created_at),
  };
}

export function fromCoreReceivedFile(core: CoreReceivedFile): AppReceivedFile {
  return {
    id: core.id,
    name: core.name,
    size: bigintToNumber(core.size),
    path: core.path,
    receivedAt: bigintToNumber(core.received_at),
    fromPeer: core.from_peer,
  };
}

export function fromCoreReceivedFiles(core: CoreReceivedFile[]): AppReceivedFile[] {
  return core.map(fromCoreReceivedFile);
}

export function fromCoreLocalDevice(core: CoreLocalDevice): AppLocalDevice {
  return {
    id: core.id,
    name: core.name,
    platform: core.platform as AppPlatform,
    host: core.host,
    port: core.port,
  };
}

export function fromCoreTransferProgress(core: {
  session_id: string;
  transferred: bigint;
  total: bigint;
}): AppTransferProgress {
  return {
    sessionId: core.session_id,
    transferred: bigintToNumber(core.transferred),
    total: bigintToNumber(core.total),
  };
}

// =============================================================================
// App → Core conversions (camelCase/number → snake_case/bigint)
// =============================================================================

export function toCorePeerDevice(app: AppPeerDevice): CorePeerDevice {
  return {
    id: app.id,
    name: app.name,
    platform: app.platform as CorePlatform,
    host: app.host,
    port: app.port,
    last_seen: numberToBigint(app.lastSeenAt),
  };
}

export function toCoreTransferFile(app: AppTransferFile): CoreTransferFile {
  return {
    id: app.id,
    name: app.name,
    size: numberToBigint(app.size),
    mime_type: app.mimeType,
    path: app.path,
  };
}

export function toCoreTransferFiles(app: AppTransferFile[]): CoreTransferFile[] {
  return app.map(toCoreTransferFile);
}

export function toCoreIncomingRequest(
  app: AppIncomingTransferRequest
): CoreIncomingTransferRequest {
  return {
    session_id: app.sessionId,
    peer: toCorePeerDevice(app.peer),
    files: toCoreTransferFiles(app.files),
    total_size: numberToBigint(app.totalSize),
    created_at: numberToBigint(app.createdAt),
  };
}

export function toCoreLocalDevice(app: AppLocalDevice): CoreLocalDevice {
  return {
    id: app.id,
    name: app.name,
    platform: app.platform as CorePlatform,
    host: app.host,
    port: app.port,
  };
}
