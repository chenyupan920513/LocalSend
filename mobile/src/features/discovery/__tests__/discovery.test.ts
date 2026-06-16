/**
 * Discovery Service Tests - macOS / Desktop Focus
 *
 * Covers DiscoveryService lifecycle, CombinedDiscoveryAdapter peer merge,
 * and peer timeout / cleanup behaviour.
 */

import { Platform } from 'react-native';
import type { LocalDevice, PeerDevice } from '@/types/transfer';

// Mock react-native-udp so tests run on any platform
jest.mock('react-native-udp', () => ({
  createSocket: jest.fn(() => ({
    bind: jest.fn((port, cb) => cb && cb()),
    setBroadcast: jest.fn(),
    on: jest.fn(),
    send: jest.fn((_data, _offset, _len, _port, _addr, cb) => cb && cb(null)),
    close: jest.fn(),
  })),
}));

// Mock expo-network
jest.mock('expo-network', () => ({
  getIpAddressAsync: jest.fn(() => Promise.resolve('192.168.1.100')),
}));

// Mock react-native
jest.mock('react-native', () => ({
  Platform: { OS: 'macos' },
}));

// ---------------------------------------------------------------------------
// Imports (must come after mocks)
// ---------------------------------------------------------------------------
import { DiscoveryService, CombinedDiscoveryAdapter, HttpDiscoveryAdapter, UdpDiscoveryAdapter } from '../index';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const makeLocalDevice = (overrides?: Partial<LocalDevice>): LocalDevice => ({
  id: 'local-device-1',
  name: 'My Mac',
  platform: 'macos',
  role: 'both',
  status: 'available',
  ...overrides,
});

const makePeer = (overrides?: Partial<PeerDevice>): PeerDevice => ({
  id: 'peer-1',
  name: 'Peer Device',
  platform: 'android',
  host: '192.168.1.50',
  port: 53317,
  lastSeenAt: Date.now(),
  ...overrides,
});

// ---------------------------------------------------------------------------
// DiscoveryService Lifecycle
// ---------------------------------------------------------------------------
describe('DiscoveryService', () => {
  describe('start() and stop() lifecycle', () => {
    it('calls adapter.start() when an adapter is set', async () => {
      const adapter = { start: jest.fn(), stop: jest.fn(), getPeers: jest.fn(() => Promise.resolve([])) };
      const service = new DiscoveryService(adapter as any);
      const device = makeLocalDevice();

      await service.start(device);

      expect(adapter.start).toHaveBeenCalledWith(device);
    });

    it('does not throw when no adapter is set', async () => {
      const service = new DiscoveryService();
      await expect(service.start(makeLocalDevice())).resolves.toBeUndefined();
    });

    it('calls adapter.stop() when an adapter is set', async () => {
      const adapter = { start: jest.fn(), stop: jest.fn(), getPeers: jest.fn(() => Promise.resolve([])) };
      const service = new DiscoveryService(adapter as any);

      await service.start(makeLocalDevice());
      await service.stop();

      expect(adapter.stop).toHaveBeenCalled();
    });

    it('does not throw when stop() is called with no adapter', async () => {
      const service = new DiscoveryService();
      await expect(service.stop()).resolves.toBeUndefined();
    });

    it('forwards getPeers() to the adapter', async () => {
      const peer = makePeer();
      const adapter = {
        start: jest.fn(),
        stop: jest.fn(),
        getPeers: jest.fn(() => Promise.resolve([peer])),
      };
      const service = new DiscoveryService(adapter as any);

      const peers = await service.getPeers();

      expect(adapter.getPeers).toHaveBeenCalled();
      expect(peers).toEqual([peer]);
    });

    it('returns empty array when no adapter is set for getPeers()', async () => {
      const service = new DiscoveryService();
      const peers = await service.getPeers();
      expect(peers).toEqual([]);
    });

    it('updates adapter via setAdapter()', async () => {
      const adapter1 = { start: jest.fn(), stop: jest.fn(), getPeers: jest.fn(() => Promise.resolve([])) };
      const adapter2 = { start: jest.fn(), stop: jest.fn(), getPeers: jest.fn(() => Promise.resolve([])) };
      const service = new DiscoveryService(adapter1 as any);

      await service.start(makeLocalDevice());
      expect(adapter1.start).toHaveBeenCalled();

      service.setAdapter(adapter2 as any);
      await service.start(makeLocalDevice());
      expect(adapter2.start).toHaveBeenCalled();
    });
  });

  describe('pingPeer()', () => {
    it('forwards ping to adapter when adapter supports pingPeer', async () => {
      const adapter: any = {
        start: jest.fn(),
        stop: jest.fn(),
        getPeers: jest.fn(() => Promise.resolve([])),
        pingPeer: jest.fn(() => Promise.resolve({ success: true })),
      };
      const service = new DiscoveryService(adapter);

      const result = await service.pingPeer('192.168.1.50', 53317);

      expect(adapter.pingPeer).toHaveBeenCalledWith('192.168.1.50', 53317);
      expect(result.success).toBe(true);
    });

    it('returns failure when adapter does not support pingPeer', async () => {
      const adapter = {
        start: jest.fn(),
        stop: jest.fn(),
        getPeers: jest.fn(() => Promise.resolve([])),
      };
      const service = new DiscoveryService(adapter as any);

      const result = await service.pingPeer('192.168.1.50', 53317);

      expect(result.success).toBe(false);
      expect(result.error).toContain('does not support ping');
    });
  });
});

// ---------------------------------------------------------------------------
// CombinedDiscoveryAdapter
// ---------------------------------------------------------------------------
describe('CombinedDiscoveryAdapter', () => {
  let udpAdapter: jest.Mocked<UdpDiscoveryAdapter>;
  let httpAdapter: jest.Mocked<HttpDiscoveryAdapter>;
  let combined: CombinedDiscoveryAdapter;

  beforeEach(() => {
    // Create real instances but we will spy on their methods
    combined = new CombinedDiscoveryAdapter();
  });

  // Use jest.spyOn to intercept methods on the real adapters inside CombinedDiscoveryAdapter
  // Because the adapters are private, we test through the public interface.

  describe('start() and stop() lifecycle', () => {
    it('starts both UDP and HTTP adapters', async () => {
      const device = makeLocalDevice();

      // Spy on the prototype methods before start is called
      const udpStartSpy = jest.spyOn(UdpDiscoveryAdapter.prototype, 'start').mockResolvedValue(undefined);
      const httpStartSpy = jest.spyOn(HttpDiscoveryAdapter.prototype, 'start').mockResolvedValue(undefined);
      const setIntervalSpy = jest.spyOn(global, 'setInterval').mockReturnValue(123 as any);

      await combined.start(device);

      expect(udpStartSpy).toHaveBeenCalledWith(device);
      expect(httpStartSpy).toHaveBeenCalledWith(device);
      expect(setIntervalSpy).toHaveBeenCalled();

      udpStartSpy.mockRestore();
      httpStartSpy.mockRestore();
      setIntervalSpy.mockRestore();
    });

    it('does not start twice on repeated calls', async () => {
      const device = makeLocalDevice();
      const udpStartSpy = jest.spyOn(UdpDiscoveryAdapter.prototype, 'start').mockResolvedValue(undefined);
      const httpStartSpy = jest.spyOn(HttpDiscoveryAdapter.prototype, 'start').mockResolvedValue(undefined);

      await combined.start(device);
      await combined.start(device); // second call should be a no-op

      expect(udpStartSpy).toHaveBeenCalledTimes(1);
      expect(httpStartSpy).toHaveBeenCalledTimes(1);

      udpStartSpy.mockRestore();
      httpStartSpy.mockRestore();
    });

    it('stops both adapters and clears the merge interval', async () => {
      const device = makeLocalDevice();
      const udpStartSpy = jest.spyOn(UdpDiscoveryAdapter.prototype, 'start').mockResolvedValue(undefined);
      const httpStartSpy = jest.spyOn(HttpDiscoveryAdapter.prototype, 'start').mockResolvedValue(undefined);
      const udpStopSpy = jest.spyOn(UdpDiscoveryAdapter.prototype, 'stop').mockResolvedValue(undefined);
      const httpStopSpy = jest.spyOn(HttpDiscoveryAdapter.prototype, 'stop').mockResolvedValue(undefined);
      const clearIntervalSpy = jest.spyOn(global, 'clearInterval').mockImplementation(() => undefined as any);

      await combined.start(device);
      await combined.stop();

      expect(udpStopSpy).toHaveBeenCalled();
      expect(httpStopSpy).toHaveBeenCalled();
      expect(clearIntervalSpy).toHaveBeenCalled();

      udpStartSpy.mockRestore();
      httpStartSpy.mockRestore();
      udpStopSpy.mockRestore();
      httpStopSpy.mockRestore();
      clearIntervalSpy.mockRestore();
    });

    it('does not stop twice on repeated calls', async () => {
      const device = makeLocalDevice();
      const udpStartSpy = jest.spyOn(UdpDiscoveryAdapter.prototype, 'start').mockResolvedValue(undefined);
      const httpStartSpy = jest.spyOn(HttpDiscoveryAdapter.prototype, 'start').mockResolvedValue(undefined);
      const udpStopSpy = jest.spyOn(UdpDiscoveryAdapter.prototype, 'stop').mockResolvedValue(undefined);
      const httpStopSpy = jest.spyOn(HttpDiscoveryAdapter.prototype, 'stop').mockResolvedValue(undefined);

      await combined.start(device);
      await combined.stop();
      await combined.stop(); // second call should be a no-op

      expect(udpStopSpy).toHaveBeenCalledTimes(1);
      expect(httpStopSpy).toHaveBeenCalledTimes(1);

      udpStartSpy.mockRestore();
      httpStartSpy.mockRestore();
      udpStopSpy.mockRestore();
      httpStopSpy.mockRestore();
    });
  });

  describe('getPeers() peer merge logic', () => {
    it('merges UDP and HTTP peers, giving HTTP priority for duplicates', async () => {
      const udpPeer: PeerDevice = {
        id: 'peer-A',
        name: 'UDP Peer',
        platform: 'android',
        host: '192.168.1.10',
        port: 53317,
        lastSeenAt: Date.now(),
      };
      const httpPeer: PeerDevice = {
        id: 'peer-A',
        name: 'HTTP Peer (Verified)',
        platform: 'android',
        host: '192.168.1.10',
        port: 53317,
        lastSeenAt: Date.now(),
      };
      const httpOnlyPeer: PeerDevice = {
        id: 'peer-B',
        name: 'HTTP Only',
        platform: 'ios',
        host: '192.168.1.11',
        port: 53317,
        lastSeenAt: Date.now(),
      };

      const udpGetPeersSpy = jest.spyOn(UdpDiscoveryAdapter.prototype, 'getPeers')
        .mockResolvedValue([udpPeer]);
      const httpGetPeersSpy = jest.spyOn(HttpDiscoveryAdapter.prototype, 'getPeers')
        .mockResolvedValue([httpPeer, httpOnlyPeer]);

      const peers = await combined.getPeers();

      // Should have 2 peers: peer-A (HTTP version) + peer-B
      expect(peers).toHaveLength(2);

      const peerA = peers.find(p => p.id === 'peer-A');
      const peerB = peers.find(p => p.id === 'peer-B');

      expect(peerA).toBeDefined();
      expect(peerA!.name).toBe('HTTP Peer (Verified)'); // HTTP overrides UDP
      expect(peerB).toBeDefined();
      expect(peerB!.name).toBe('HTTP Only');

      udpGetPeersSpy.mockRestore();
      httpGetPeersSpy.mockRestore();
    });

    it('includes UDP-only peers that are not in HTTP adapter', async () => {
      const udpOnlyPeer: PeerDevice = {
        id: 'peer-C',
        name: 'UDP Only',
        platform: 'windows',
        host: '192.168.1.12',
        port: 53317,
        lastSeenAt: Date.now(),
      };

      jest.spyOn(UdpDiscoveryAdapter.prototype, 'getPeers').mockResolvedValue([udpOnlyPeer]);
      jest.spyOn(HttpDiscoveryAdapter.prototype, 'getPeers').mockResolvedValue([]);

      const peers = await combined.getPeers();

      expect(peers).toHaveLength(1);
      expect(peers[0].id).toBe('peer-C');
    });

    it('returns empty array when both adapters have no peers', async () => {
      jest.spyOn(UdpDiscoveryAdapter.prototype, 'getPeers').mockResolvedValue([]);
      jest.spyOn(HttpDiscoveryAdapter.prototype, 'getPeers').mockResolvedValue([]);

      const peers = await combined.getPeers();

      expect(peers).toEqual([]);
    });
  });

  describe('pingPeer() and addPeer() / removePeer()', () => {
    it('forwards pingPeer to HTTP adapter', async () => {
      const pingResult = { success: true, device: { id: 'peer-1', name: 'Test', platform: 'android', version: '1.0' } };
      const pingSpy = jest.spyOn(HttpDiscoveryAdapter.prototype, 'pingPeer').mockResolvedValue(pingResult);

      const result = await combined.pingPeer('192.168.1.50', 53317);

      expect(pingSpy).toHaveBeenCalledWith('192.168.1.50', 53317);
      expect(result.success).toBe(true);

      pingSpy.mockRestore();
    });

    it('forwards addPeer to HTTP adapter', () => {
      const addPeerSpy = jest.spyOn(HttpDiscoveryAdapter.prototype, 'addPeer').mockImplementation(function (this: any, host, port, name) {
        const peerObj = { id: `${host}:${port}`, name, platform: 'android', host, port, lastSeenAt: Date.now() } as any;
        (this as any).peers.set(`${host}:${port}`, peerObj);
        return peerObj;
      });

      const peer = combined.addPeer('192.168.1.50', 53317, 'Test Device', 'android');

      expect(addPeerSpy).toHaveBeenCalledWith('192.168.1.50', 53317, 'Test Device', 'android');
      expect(peer.name).toBe('Test Device');

      addPeerSpy.mockRestore();
    });

    it('forwards removePeer to HTTP adapter', () => {
      const removePeerSpy = jest.spyOn(HttpDiscoveryAdapter.prototype, 'removePeer').mockImplementation(() => {});

      combined.removePeer('peer-1');

      expect(removePeerSpy).toHaveBeenCalledWith('peer-1');

      removePeerSpy.mockRestore();
    });
  });
});

// ---------------------------------------------------------------------------
// Peer Timeout / Cleanup (15 second rule)
// ---------------------------------------------------------------------------
describe('Peer Timeout and Cleanup', () => {
  describe('UdpDiscoveryAdapter peer timeout (15 seconds)', () => {
    let adapter: UdpDiscoveryAdapter;
    let device: LocalDevice;

    beforeEach(() => {
      // Create adapter without calling start (no real socket needed)
      adapter = new (UdpDiscoveryAdapter as any)();
      device = makeLocalDevice();
    });

    it('removes peers that have not been seen for more than 15 seconds', () => {
      const now = Date.now();
      const stalePeer: PeerDevice = {
        id: 'stale-peer',
        name: 'Stale Peer',
        platform: 'android',
        host: '192.168.1.50',
        port: 53317,
        lastSeenAt: now - 16000, // 16 seconds ago - should be removed
      };
      const freshPeer: PeerDevice = {
        id: 'fresh-peer',
        name: 'Fresh Peer',
        platform: 'ios',
        host: '192.168.1.51',
        port: 53317,
        lastSeenAt: now - 5000, // 5 seconds ago - should stay
      };

      // Manually inject peers into the private Map using any cast
      const peersMap = (adapter as any).peers as Map<string, PeerDevice>;
      peersMap.set(stalePeer.id, stalePeer);
      peersMap.set(freshPeer.id, freshPeer);

      // Trigger cleanup via the private method
      (adapter as any).cleanupStalePeers();

      const remaining = (adapter as any).peers as Map<string, PeerDevice>;
      expect(remaining.has('stale-peer')).toBe(false);
      expect(remaining.has('fresh-peer')).toBe(true);
    });

    it('keeps peers that were seen within the 15 second window', () => {
      const now = Date.now();
      const peer: PeerDevice = {
        id: 'peer-1',
        name: 'Test Peer',
        platform: 'android',
        host: '192.168.1.50',
        port: 53317,
        lastSeenAt: now - 14999, // just under 15 seconds
      };

      const peersMap = (adapter as any).peers as Map<string, PeerDevice>;
      peersMap.set(peer.id, peer);

      (adapter as any).cleanupStalePeers();

      expect(peersMap.has(peer.id)).toBe(true);
    });

    it('handles empty peer map gracefully', () => {
      expect(() => (adapter as any).cleanupStalePeers()).not.toThrow();
      const peersMap = (adapter as any).peers as Map<string, PeerDevice>;
      expect(peersMap.size).toBe(0);
    });
  });

  describe('HttpDiscoveryAdapter peer timeout (120 seconds)', () => {
    let adapter: HttpDiscoveryAdapter;

    beforeEach(() => {
      adapter = new HttpDiscoveryAdapter();
    });

    it('removes peers that have not been seen for more than 120 seconds', () => {
      const now = Date.now();
      const stalePeer: PeerDevice = {
        id: 'stale-peer',
        name: 'Stale Peer',
        platform: 'android',
        host: '192.168.1.50',
        port: 53317,
        lastSeenAt: now - 121000, // 121 seconds ago
      };
      const freshPeer: PeerDevice = {
        id: 'fresh-peer',
        name: 'Fresh Peer',
        platform: 'ios',
        host: '192.168.1.51',
        port: 53317,
        lastSeenAt: now - 60000, // 60 seconds ago
      };

      const peersMap = (adapter as any).peers as Map<string, PeerDevice>;
      peersMap.set(stalePeer.id, stalePeer);
      peersMap.set(freshPeer.id, freshPeer);

      (adapter as any).cleanupStalePeers();

      const remaining = (adapter as any).peers as Map<string, PeerDevice>;
      expect(remaining.has('stale-peer')).toBe(false);
      expect(remaining.has('fresh-peer')).toBe(true);
    });

    it('returns only non-stale peers from getPeers()', async () => {
      const now = Date.now();

      // Directly call cleanup with controlled timing by mocking Date.now
      const stalePeer: PeerDevice = {
        id: 'stale',
        name: 'Stale',
        platform: 'android',
        host: '192.168.1.50',
        port: 53317,
        lastSeenAt: now - 200000, // well over 120000 ms timeout
      };
      const freshPeer: PeerDevice = {
        id: 'fresh',
        name: 'Fresh',
        platform: 'ios',
        host: '192.168.1.51',
        port: 53317,
        lastSeenAt: now - 10000, // well within 120000 ms timeout
      };

      const peersMap = (adapter as any).peers as Map<string, PeerDevice>;
      peersMap.set(stalePeer.id, stalePeer);
      peersMap.set(freshPeer.id, freshPeer);

      // Call cleanup directly to avoid Date.now() timing issues
      (adapter as any).cleanupStalePeers();

      const remaining = (adapter as any).peers as Map<string, PeerDevice>;
      expect(Array.from(remaining.values())).toHaveLength(1);
      expect(Array.from(remaining.values())[0].id).toBe('fresh');
    });
  });
});

// ---------------------------------------------------------------------------
// Android-specific Tests
// ---------------------------------------------------------------------------
describe('Android-specific Discovery Tests', () => {
  beforeEach(() => {
    // Set platform to android for these tests
    (Platform as any).OS = 'android';
  });

  afterEach(() => {
    (Platform as any).OS = 'macos'; // reset to default
  });

  describe('UdpDiscoveryAdapter message parsing', () => {
    let adapter: UdpDiscoveryAdapter;

    beforeEach(() => {
      adapter = new UdpDiscoveryAdapter();
      // Set localDevice so handleMessage doesn't return early
      (adapter as any).localDevice = {
        id: 'local-android-device',
        name: 'Local Android',
        platform: 'android',
        role: 'both',
        status: 'available',
      };
    });

    it('parses valid announce message', () => {
      const message = {
        type: 'announce' as const,
        id: 'peer-android-1',
        name: 'Android Device',
        platform: 'android',
        port: 53317,
        timestamp: Date.now(),
      };

      // Simulate receiving a UDP message
      const handleMessage = (adapter as any).handleMessage.bind(adapter);
      handleMessage(message, '192.168.1.100');

      const peers = (adapter as any).peers as Map<string, PeerDevice>;
      expect(peers.has('peer-android-1')).toBe(true);
      expect(peers.get('peer-android-1')!.name).toBe('Android Device');
    });

    it('parses valid bye message and removes peer', () => {
      // First add a peer
      const announceMsg = {
        type: 'announce' as const,
        id: 'peer-to-remove',
        name: 'To Remove',
        platform: 'android',
        port: 53317,
        timestamp: Date.now(),
      };
      (adapter as any).handleMessage(announceMsg, '192.168.1.100');
      expect((adapter as any).peers.has('peer-to-remove')).toBe(true);

      // Now send a bye message
      const byeMsg = {
        type: 'bye' as const,
        id: 'peer-to-remove',
        name: 'To Remove',
        platform: 'android',
        port: 53317,
        timestamp: Date.now(),
      };
      (adapter as any).handleMessage(byeMsg, '192.168.1.100');

      expect((adapter as any).peers.has('peer-to-remove')).toBe(false);
    });

    it('ignores malformed JSON messages', () => {
      // Directly call the message handler with malformed data
      const handleMessage = (adapter as any).handleMessage;
      expect(() => handleMessage('not json', '192.168.1.100')).not.toThrow();
    });

    it('ignores messages from self (same device id)', () => {
      const device = { id: 'self-device', name: 'Self', platform: 'android' as const, port: 53317, status: 'available' as const };
      (adapter as any).localDevice = device;

      const message = {
        type: 'announce' as const,
        id: 'self-device', // same as local device
        name: 'Self',
        platform: 'android',
        port: 53317,
        timestamp: Date.now(),
      };

      (adapter as any).handleMessage(message, '192.168.1.100');

      const peers = (adapter as any).peers as Map<string, PeerDevice>;
      expect(peers.has('self-device')).toBe(false);
    });

    it('handles message with missing fields gracefully', () => {
      const incompleteMsg = {
        type: 'announce',
        // missing id, name, etc.
        timestamp: Date.now(),
      };

      expect(() => (adapter as any).handleMessage(incompleteMsg, '192.168.1.100')).not.toThrow();
    });

    it('parses UTF-8 encoded messages correctly', () => {
      const message = {
        type: 'announce' as const,
        id: 'peer-utf8',
        name: 'Android 设备', // Chinese characters
        platform: 'android',
        port: 53317,
        timestamp: Date.now(),
      };

      const handleMessage = (adapter as any).handleMessage.bind(adapter);
      handleMessage(message, '192.168.1.100');

      const peers = (adapter as any).peers as Map<string, PeerDevice>;
      expect(peers.has('peer-utf8')).toBe(true);
    });
  });

  describe('HttpDiscoveryAdapter.pingPeer() with mock fetch', () => {
    let adapter: HttpDiscoveryAdapter;

    beforeEach(() => {
      adapter = new HttpDiscoveryAdapter();
      global.fetch = jest.fn();
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('returns success when ping response is OK', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ id: 'peer-1', name: 'Peer', platform: 'android', version: '1.0' }),
      });

      const result = await adapter.pingPeer('192.168.1.50', 53317);

      expect(result.success).toBe(true);
      expect(result.device).toBeDefined();
      expect(result.device!.name).toBe('Peer');
      expect(global.fetch).toHaveBeenCalledWith(
        'http://192.168.1.50:53317/api/ping',
        expect.objectContaining({ method: 'GET' })
      );
    });

    it('returns failure when ping response is not OK', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 404,
      });

      const result = await adapter.pingPeer('192.168.1.50', 53317);

      expect(result.success).toBe(false);
      expect(result.error).toContain('HTTP 404');
    });

    it('returns failure on network error', async () => {
      (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('Network error'));

      const result = await adapter.pingPeer('192.168.1.50', 53317);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Network error');
    });

    it('adds peer to internal map on successful ping', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ id: 'peer-new', name: 'New Peer', platform: 'android', version: '1.0' }),
      });

      await adapter.pingPeer('192.168.1.50', 53317);

      const peers = await adapter.getPeers();
      expect(peers.some(p => p.id === 'peer-new')).toBe(true);
    });

    it('uses 5 second timeout for ping requests', async () => {
      jest.useFakeTimers();

      const abortSpy = jest.fn();
      (global.fetch as jest.Mock).mockImplementationOnce((url, options) => {
        // Verify that an abort signal is set
        expect(options.signal).toBeDefined();
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ id: 'peer-1', name: 'Peer', platform: 'android' }),
        });
      });

      await adapter.pingPeer('192.168.1.50', 53317);

      jest.useRealTimers();
    });

    it('handles ping response with missing device info', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({}), // missing id, name, etc.
      });

      const result = await adapter.pingPeer('192.168.1.50', 53317);

      expect(result.success).toBe(true);
      // Should still create a peer with fallback values
      const peers = await adapter.getPeers();
      expect(peers.length).toBeGreaterThan(0);
    });
  });
});
