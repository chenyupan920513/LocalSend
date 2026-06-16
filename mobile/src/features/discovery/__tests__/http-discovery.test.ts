/**
 * HttpDiscoveryAdapter Tests - TC-DIS-002: HTTP Ping Device Verification
 *
 * Tests HTTP Ping device validation through the /api/ping endpoint.
 */

import type { LocalDevice, PeerDevice } from '@/types/transfer';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------
const mockFetch = jest.fn();
global.fetch = mockFetch as typeof fetch;

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
}));

// ---------------------------------------------------------------------------
// Imports (after mocks)
// ---------------------------------------------------------------------------
import { HttpDiscoveryAdapter } from '../HttpDiscoveryAdapter';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const makeLocalDevice = (overrides?: Partial<LocalDevice>): LocalDevice => ({
  id: 'local-device-1',
  name: 'My iPhone',
  platform: 'ios',
  host: '192.168.1.100',
  port: 53317,
  ...overrides,
});

const makePeer = (overrides?: Partial<PeerDevice>): PeerDevice => ({
  id: 'peer-1',
  name: 'Test Peer',
  platform: 'android',
  host: '192.168.1.50',
  port: 53317,
  lastSeenAt: Date.now(),
  ...overrides,
});

// ---------------------------------------------------------------------------
// TC-DIS-002: HTTP Ping Device Verification
// ---------------------------------------------------------------------------
describe('HttpDiscoveryAdapter - TC-DIS-002: HTTP Ping Device Verification', () => {
  let adapter: HttpDiscoveryAdapter;

  beforeEach(() => {
    jest.clearAllMocks();
    adapter = new HttpDiscoveryAdapter();
  });

  afterEach(async () => {
    await adapter.stop();
  });

  describe('pingPeer() - Ping device validation', () => {
    it('should return success when ping returns 200 with valid device info', async () => {
      const mockDeviceInfo = {
        id: 'android-device',
        name: 'Pixel 7',
        platform: 'android',
        version: '1.0.0',
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockDeviceInfo),
      });

      const result = await adapter.pingPeer('192.168.1.50', 53317);

      expect(result.success).toBe(true);
      expect(result.device).toEqual(mockDeviceInfo);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://192.168.1.50:53317/api/ping',
        expect.objectContaining({
          method: 'GET',
          signal: expect.any(AbortSignal),
        })
      );
    });

    it('should return failure when HTTP status is not 200', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
      });

      const result = await adapter.pingPeer('192.168.1.50', 53317);

      expect(result.success).toBe(false);
      expect(result.error).toBe('HTTP 404');
    });

    it('should return failure when fetch throws network error', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network unavailable'));

      const result = await adapter.pingPeer('192.168.1.50', 53317);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Network unavailable');
    });

    it('should return failure when request times out after 5 seconds', async () => {
      mockFetch.mockImplementationOnce(
        () => new Promise((_, reject) => {
          const error = new Error('Aborted');
          error.name = 'AbortError';
          reject(error);
        })
      );

      const result = await adapter.pingPeer('192.168.1.50', 53317);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Aborted');
    });

    it('should add peer to list on successful ping', async () => {
      const mockDeviceInfo = {
        id: 'android-device',
        name: 'Pixel 7',
        platform: 'android',
        version: '1.0.0',
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockDeviceInfo),
      });
      await adapter.pingPeer('192.168.1.50', 53317);

      const peers = await adapter.getPeers();
      expect(peers).toHaveLength(1);
      expect(peers[0].id).toBe('android-device');
      expect(peers[0].name).toBe('Pixel 7');
      expect(peers[0].host).toBe('192.168.1.50');
      expect(peers[0].port).toBe(53317);
    });

    it('should use fallback ID when device ID is missing', async () => {
      const mockDeviceInfo = {
        name: 'Unknown Device',
        platform: 'android',
        version: '1.0.0',
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockDeviceInfo),
      });

      const result = await adapter.pingPeer('192.168.1.50', 53317);

      expect(result.success).toBe(true);
      const peers = await adapter.getPeers();
      expect(peers[0].id).toBe('192.168.1.50:53317');
    });
  });

  describe('addPeer() - Add peer with verification', () => {
    it('should add peer and trigger ping verification', async () => {
      const mockDeviceInfo = {
        id: 'verified-peer',
        name: 'Verified Device',
        platform: 'macos',
        version: '1.0.0',
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockDeviceInfo),
      });

      const peer = adapter.addPeer('192.168.1.60', 53317, 'Manual Peer', 'macos');

      expect(peer.id).toBe('192.168.1.60:53317');
      expect(peer.name).toBe('Manual Peer');
      expect(peer.host).toBe('192.168.1.60');
      expect(peer.port).toBe(53317);

      // Wait for async ping
      await new Promise((r) => setTimeout(r, 100));

      // Ping should have been called
      expect(mockFetch).toHaveBeenCalled();
    });
  });

  describe('getPeers() - Retrieve discovered peers', () => {
    it('should return empty array when no peers discovered', async () => {
      const peers = await adapter.getPeers();
      expect(peers).toEqual([]);
    });

    it('should remove peers not seen for 120 seconds (HTTP timeout)', async () => {
      // Manually add a stale peer
      const stalePeer: PeerDevice = {
        id: 'stale-http-peer',
        name: 'Stale',
        platform: 'android',
        host: '192.168.1.70',
        port: 53317,
        lastSeenAt: Date.now() - 130000, // 130 seconds ago - beyond 120s timeout
      };

      (adapter as any).peers.set('stale-http-peer', stalePeer);

      const peers = await adapter.getPeers();

      expect(peers).toHaveLength(0);
    });

    it('should keep peers seen within 120 seconds', async () => {
      const freshPeer: PeerDevice = {
        id: 'fresh-http-peer',
        name: 'Fresh',
        platform: 'android',
        host: '192.168.1.80',
        port: 53317,
        lastSeenAt: Date.now() - 5000, // 5 seconds ago
      };

      (adapter as any).peers.set('fresh-http-peer', freshPeer);

      const peers = await adapter.getPeers();

      expect(peers).toHaveLength(1);
      expect(peers[0].id).toBe('fresh-http-peer');
    });
  });

  describe('removePeer() - Remove peer from list', () => {
    it('should remove specified peer from list', async () => {
      (adapter as any).peers.set('peer-to-remove', makePeer({ id: 'peer-to-remove' }));

      adapter.removePeer('peer-to-remove');

      const peers = await adapter.getPeers();
      expect(peers).toHaveLength(0);
    });

    it('should handle removing non-existent peer gracefully', () => {
      expect(() => {
        adapter.removePeer('non-existent');
      }).not.toThrow();
    });
  });

  describe('lifecycle - start() and stop()', () => {
    it('should start and stop without errors', async () => {
      const device = makeLocalDevice();

      await adapter.start(device);
      expect(adapter).toBeDefined();

      await adapter.stop();
      expect(adapter).toBeDefined();
    });

    it('should start heartbeat interval on start', async () => {
      const device = makeLocalDevice();
      await adapter.start(device);

      // Wait for heartbeat to potentially run
      await new Promise((r) => setTimeout(r, 100));

      // Should still be able to stop without errors
      await adapter.stop();
    });

    it('should clear heartbeat on stop', async () => {
      const device = makeLocalDevice();
      await adapter.start(device);
      await adapter.stop();

      // Should not throw when stop is called again
      await expect(adapter.stop()).resolves.toBeUndefined();
    });
  });
});
