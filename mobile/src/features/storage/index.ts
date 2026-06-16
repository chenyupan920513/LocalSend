import type { SupportedPlatform, TransferFile, TransferSession } from '@/types/transfer';

export interface StorageAdapter {
  pickFiles(): Promise<TransferFile[]>;
  saveIncomingFile(file: TransferFile, session: TransferSession): Promise<string>;
  listHistory(): Promise<TransferSession[]>;
}

export function createStorageAdapter(_platform: SupportedPlatform): StorageAdapter {
  // Stub: actual implementation should be in platform-specific code
  return {} as StorageAdapter;
}

export class StorageService {
  constructor(private readonly adapter?: StorageAdapter) {}

  async pickFiles() {
    return this.adapter?.pickFiles() ?? [];
  }

  async saveIncomingFile(file: TransferFile, session: TransferSession) {
    return this.adapter?.saveIncomingFile(file, session) ?? (file.path || '');
  }

  async listHistory() {
    return this.adapter?.listHistory() ?? [];
  }
}
