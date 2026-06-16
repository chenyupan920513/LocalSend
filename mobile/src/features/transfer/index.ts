import type { PeerDevice, TransferFile, TransferSession } from '@/types/transfer';

export interface TransferAdapter {
  sendFiles(peer: PeerDevice, files: TransferFile[]): Promise<TransferSession>;
  accept(sessionId: string): Promise<void>;
  cancel(sessionId: string): Promise<void>;
  getSession(sessionId: string): TransferSession | undefined;
  getAllSessions(): TransferSession[];
}

export class TransferService {
  constructor(private readonly adapter?: TransferAdapter) {}

  async sendFiles(peer: PeerDevice, files: TransferFile[]) {
    if (!this.adapter) {
      const now = Date.now();
      return {
        id: `pending-${now}`,
        peerId: peer.id,
        files,
        status: 'queued' as const,
        progress: 0,
        createdAt: now,
        updatedAt: now,
      };
    }

    return this.adapter.sendFiles(peer, files);
  }

  async accept(sessionId: string) {
    await this.adapter?.accept(sessionId);
  }

  async cancel(sessionId: string) {
    await this.adapter?.cancel(sessionId);
  }

  getSession(sessionId: string): TransferSession | undefined {
    return this.adapter?.getSession(sessionId);
  }

  getAllSessions(): TransferSession[] {
    return this.adapter?.getAllSessions() ?? [];
  }
}
