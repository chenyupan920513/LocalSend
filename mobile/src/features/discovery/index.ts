import type { LocalDevice, PeerDevice } from '@/types/transfer';

export interface DiscoveryAdapter {
  start(localDevice: LocalDevice): Promise<void>;
  stop(): Promise<void>;
  getPeers(): Promise<PeerDevice[]>;
}

export class DiscoveryService {
  private adapter?: DiscoveryAdapter;
  private peersCache: PeerDevice[] = [];

  constructor(adapter?: DiscoveryAdapter) {
    this.adapter = adapter;
  }

  setAdapter(adapter: DiscoveryAdapter) {
    this.adapter = adapter;
  }

  async start(localDevice: LocalDevice) {
    await this.adapter?.start(localDevice);
  }

  async stop() {
    await this.adapter?.stop();
  }

  getPeers(): PeerDevice[] {
    return this.peersCache;
  }

  async syncPeers(): Promise<PeerDevice[]> {
    this.peersCache = await this.adapter?.getPeers() ?? [];
    return this.peersCache;
  }

  addPeer(peer: PeerDevice) {
    const index = this.peersCache.findIndex(p => p.id === peer.id);
    const now = BigInt(Date.now());
    if (index >=0) {
      this.peersCache[index] = { ...peer, last_seen: now };
    } else {
      this.peersCache.push({ ...peer, last_seen: now });
    }
  }

  removePeer(peerId: string) {
    this.peersCache = this.peersCache.filter(p => p.id !== peerId);
  }

  async pingPeer(host: string, port: number): Promise<{ success: boolean; error?: string }> {
    if (this.adapter && 'pingPeer' in this.adapter) {
      const result = await (this.adapter as any).pingPeer(host, port);
      return { success: result.success, error: result.error };
    }
    return { success: false, error: 'Adapter does not support ping' };
  }
}
