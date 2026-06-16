import { invoke } from '@tauri-apps/api/core';
import type { Peer, FileItem, TransferSession } from './types';

/**
 * Transfer API - File transfer operations
 */
export const transferApi = {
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
};