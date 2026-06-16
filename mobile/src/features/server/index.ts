import type { IncomingTransferRequest } from '@/types';

export type { IncomingTransferRequest } from '@/types';

export interface ServerAdapter {
  start(port: number): Promise<void>;
  stop(): Promise<void>;
  isRunning(): boolean;
  getPort(): number;
  onIncomingRequest(callback: (request: IncomingTransferRequest) => void): void;
  acceptRequest(sessionId: string): void;
  rejectRequest(sessionId: string, reason?: string): void;
}

export class TransferServer {
  private adapter: ServerAdapter;
  private requestCallbacks: ((request: IncomingTransferRequest) => void)[] = [];

  constructor(adapter: ServerAdapter) {
    this.adapter = adapter;
    this.adapter.onIncomingRequest((request) => {
      console.log(`TransferServer received request, callbacks: ${this.requestCallbacks.length}`);
      this.requestCallbacks.forEach((cb) => {
        console.log('TransferServer calling callback');
        cb(request);
      });
    });
  }

  async start(port: number): Promise<void> {
    await this.adapter.start(port);
  }

  async stop(): Promise<void> {
    await this.adapter.stop();
  }

  isRunning(): boolean {
    return this.adapter.isRunning();
  }

  getPort(): number {
    return this.adapter.getPort();
  }

  onIncomingRequest(callback: (request: IncomingTransferRequest) => void): void {
    console.log(`TransferServer: registering callback, total: ${this.requestCallbacks.length + 1}`);
    this.requestCallbacks.push(callback);
  }

  acceptRequest(sessionId: string): void {
    this.adapter.acceptRequest(sessionId);
  }

  rejectRequest(sessionId: string, reason?: string): void {
    this.adapter.rejectRequest(sessionId, reason);
  }
}
