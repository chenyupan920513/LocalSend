/**
 * Shared TypeScript types for the LocalSend API layer
 */

export interface DeviceInfo {
  id: string;
  name: string;
  host: string;
  port: number;
  platform: string;
}

export interface Peer {
  id: string;
  name: string;
  host: string;
  port: number;
  platform?: string;
}

export interface FileItem {
  id: string;
  name: string;
  path: string;
  size: number;
  mimeType?: string;
}

export interface TransferSession {
  id: string;
  peer: Peer;
  files: FileItem[];
  status: 'pending' | 'active' | 'completed' | 'cancelled' | 'rejected';
  progress?: {
    sent: number;
    total: number;
  };
}

export interface IncomingRequest {
  id: string;
  peer: Peer;
  files: FileItem[];
  message?: string;
}

export interface ReceivedFile {
  id: string;
  name: string;
  path: string;
  size: number;
  received_at: number;
  from_peer: string;
}