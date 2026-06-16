import { invoke } from '@tauri-apps/api/core';
import type { FileItem, ReceivedFile } from './types';

/**
 * Storage API - File storage operations
 */
export const storageApi = {
  pickFiles: (): Promise<FileItem[]> =>
    invoke('pick_files', { multiple: true }),

  getReceived: (): Promise<ReceivedFile[]> =>
    invoke('get_received_files'),

  clear: (): Promise<void> =>
    invoke('clear_received_files'),
};