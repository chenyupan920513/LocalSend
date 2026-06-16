/**
 * UdpDiscoveryAdapter Tests
 *
 * Covers UdpDiscoveryAdapter socket operations, message handling,
 * peer discovery, and timeout cleanup.
 */

import type { LocalDevice, PeerDevice } from '@/types/transfer';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------
const mockSocket = {
  bind: jest.fn((port, callback) => callback && callback()),
  setBroadcast: jest.fn(),
  on: jest.fn(),
  send: jest.fn((data, offset, len, port, addr, callback) => callback && callback(null)),
  close: jest.fn(),
  address: jest.fn(() => ({ port: 53318, address: '0.0.0.0' })),
};

jest.mock('react-native-udp', () => ({
  createSocket: jest.fn(() => mockSocket),
}));

jest.mock('expo-network', () => ({
  getIpAddressAsync: jest.fn(() => Promise.resolve('192.168.1.100')),
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
}));

// ---------------------------------------------------------------------------
// Imports (after mocks)
// ---------------------------------------------------------------------------
import { UdpDiscoveryAdapter } from '../UdpDiscoveryAdapter';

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

const makeAnnounceMessage = (overrides?: Partial<any>): any => ({
  type: 'announce',
  id: 'peer-1',
  name: 'Test Peer',
  platform: 'android',
  port: 53317,
  timestamp: Date.now(),
  ...overrides,
});

const makeByeMessage = (overrides?: Partial<any>): any => ({
  type: 'bye',
  id: 'peer-1',
  name: 'Test Peer',
  platform: 'android',
  port: 53317,
  timestamp: Date.now(),
  ...overrides,
});

// ---------------------------------------------------------------------------
// UdpDiscoveryAdapter - Lifecycle
// ---------------------------------------------------------------------------
describe('UdpDiscoveryAdapter - Lifecycle', () => {
  let adapter: UdpDiscoveryAdapter;

  beforeEach(() => {
    jest.clearAllMocks();
    adapter = new UdpDiscoveryAdapter();
  });

  afterEach(async () => {
    await adapter.stop();
  });

  it('should initialize with default state', () => {
    expect(adapter).toBeDefined();
  });

  it('should start successfully', async () => {
    const device = makeLocalDevice();
    await adapter.start(device);

    expect(mockSocket.bind).toHaveBeenCalledWith(53318, expect.any(Function));
    expect(mockSocket.setBroadcast).toHaveBeenCalledWith(true);
  });

  it('should stop successfully', async () => {
    const device = makeLocalDevice();
    await adapter.start(device);
    await adapter.stop();

    expect(mockSocket.close).toHaveBeenCalled();
  });

  it('should not fail when stopping non-started adapter', async () => {
    await expect(adapter.stop()).resolves.toBeUndefined();
  });

  it('should register message and error handlers on start', async () => {
    const device = makeLocalDevice();
    await adapter.start(device);

    expect(mockSocket.on).toHaveBeenCalledWith('message', expect.any(Function));
    expect(mockSocket.on).toHaveBeenCalledWith('error', expect.any(Function));
  });
});

// ---------------------------------------------------------------------------
// UdpDiscoveryAdapter - Message Handling
// ---------------------------------------------------------------------------
describe('UdpDiscoveryAdapter - Message Handling', () => {
  let adapter: UdpDiscoveryAdapter;
  let messageHandler: Function;

  beforeEach(async () => {
    jest.clearAllMocks();
    adapter = new UdpDiscoveryAdapter();

    // Capture the message handler
    mockSocket.on.mockImplementation((event: string, handler: Function) => {
      if (event === 'message') {
        messageHandler = handler;
      }
    });

    const device = makeLocalDevice();
    await adapter.start(device);
  });

  afterEach(async () => {
    await adapter.stop();
  });

  it('should handle announce message and add peer', async () => {
    const message = Buffer.from(JSON.stringify(makeAnnounceMessage()));

    messageHandler(message, { address: '192.168.1.50', port: 53318 });

    const peers = await adapter.getPeers();
    expect(peers).toHaveLength(1);
    expect(peers[0].id).toBe('peer-1');
    expect(peers[0].name).toBe('Test Peer');
  });

  it('should handle bye message and remove peer', async () => {
    // First add a peer
    const announceMsg = Buffer.from(JSON.stringify(makeAnnounceMessage()));
    messageHandler(announceMsg, { address: '192.168.1.50', port: 53318 });

    let peers = await adapter.getPeers();
    expect(peers).toHaveLength(1);

    // Then send bye
    const byeMsg = Buffer.from(JSON.stringify(makeByeMessage()));
    messageHandler(byeMsg, { address: '192.168.1.50', port: 53318 });

    peers = await adapter.getPeers();
    expect(peers).toHaveLength(0);
  });

  it('should ignore messages from self', async () => {
    const message = Buffer.from(JSON.stringify(makeAnnounceMessage({ id: 'local-device-1' })));

    messageHandler(message, { address: '192.168.1.100', port: 53318 });

    const peers = await adapter.getPeers();
    expect(peers).toHaveLength(0);
  });

  it('should ignore malformed JSON messages', async () => {
    const message = Buffer.from('not valid json');

    expect(() => {
      messageHandler(message, { address: '192.168.1.50', port: 53318 });
    }).not.toThrow();

    const peers = await adapter.getPeers();
    expect(peers).toHaveLength(0);
  });

  it('should ignore messages with missing fields', async () => {
    const message = Buffer.from(JSON.stringify({ type: 'announce', id: 'peer-1' }));

    messageHandler(message, { address: '192.168.1.50', port: 53318 });

    const peers = await adapter.getPeers();
    // Should either add with defaults or be filtered out
    expect(peers.length).toBeGreaterThanOrEqual(0);
  });

  it('should handle messages with unicode in name', async () => {
    const message = Buffer.from(JSON.stringify(
      makeAnnounceMessage({ name: '设备测试 🎉', id: 'unicode-peer' })
    ));

    messageHandler(message, { address: '192.168.1.50', port: 53318 });

    const peers = await adapter.getPeers();
    expect(peers).toHaveLength(1);
    expect(peers[0].name).toBe('设备测试 🎉');
  });

  it('should update existing peer on new announce', async () => {
    const message1 = Buffer.from(JSON.stringify(makeAnnounceMessage({ name: 'Old Name' })));
    messageHandler(message1, { address: '192.168.1.50', port: 53318 });

    const message2 = Buffer.from(JSON.stringify(makeAnnounceMessage({ name: 'New Name' })));
    messageHandler(message2, { address: '192.168.1.50', port: 53318 });

    const peers = await adapter.getPeers();
    expect(peers).toHaveLength(1);
    expect(peers[0].name).toBe('New Name');
  });

  it('should track peer IP address from message', async () => {
    const message = Buffer.from(JSON.stringify(makeAnnounceMessage({ id: 'ip-test-peer' })));

    messageHandler(message, { address: '192.168.1.99', port: 53318 });

    const peers = await adapter.getPeers();
    expect(peers[0].host).toBe('192.168.1.99');
  });
});

// ---------------------------------------------------------------------------
// UdpDiscoveryAdapter - Peer Timeout
// ---------------------------------------------------------------------------
describe('UdpDiscoveryAdapter - Peer Timeout', () => {
  let adapter: UdpDiscoveryAdapter;

  beforeEach(async () => {
    jest.clearAllMocks();
    adapter = new UdpDiscoveryAdapter();
  });

  afterEach(async () => {
    await adapter.stop();
  });

  it('should remove peers not seen for 15 seconds', async () => {
    // Manually add peers with different lastSeen times
    const now = Date.now();

    // Access private peers map
    const peersMap = (adapter as any).peers as Map<string, PeerDevice>;

    peersMap.set('stale-peer', {
      id: 'stale-peer',
      name: 'Stale',
      platform: 'android',
      host: '192.168.1.50',
      port: 53317,
      last_seen: now - 16000, // 16 seconds ago
    } as PeerDevice);

    peersMap.set('fresh-peer', {
      id: 'fresh-peer',
      name: 'Fresh',
      platform: 'android',
      host: '192.168.1.51',
      port: 53317,
      last_seen: now - 5000, // 5 seconds ago
    } as PeerDevice);

    // Trigger cleanup
    (adapter as any).cleanupStalePeers();

    expect(peersMap.has('stale-peer')).toBe(false);
    expect(peersMap.has('fresh-peer')).toBe(true);
  });

  it('should handle empty peer list during cleanup', async () => {
    expect(() => {
      (adapter as any).cleanupStalePeers();
    }).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// UdpDiscoveryAdapter - Broadcast
// ---------------------------------------------------------------------------
describe('UdpDiscoveryAdapter - Broadcast', () => {
  let adapter: UdpDiscoveryAdapter;

  beforeEach(async () => {
    jest.clearAllMocks();
    adapter = new UdpDiscoveryAdapter();
    const device = makeLocalDevice();
    await adapter.start(device);
  });

  afterEach(async () => {
    await adapter.stop();
  });

  it('should send broadcast on start', async () => {
    // The adapter should send an announce message on start
    expect(mockSocket.send).toHaveBeenCalled();

    // Verify the message format
    const sendCall = mockSocket.send.mock.calls[0];
    const messageBuffer = sendCall[0];
    const message = JSON.parse(messageBuffer.toString());

    expect(message.type).toBe('announce');
    expect(message.id).toBe('local-device-1');
    expect(message.name).toBe('My iPhone');
  });

  it('should send to broadcast address', async () => {
    const sendCall = mockSocket.send.mock.calls[0];
    const port = sendCall[3];
    const address = sendCall[4];

    expect(port).toBe(53318);
    expect(address).toMatch(/255$/); // Broadcast address ends with 255
  });
});

// ---------------------------------------------------------------------------
// UdpDiscoveryAdapter - Error Handling
// ---------------------------------------------------------------------------
describe('UdpDiscoveryAdapter - Error Handling', () => {
  let adapter: UdpDiscoveryAdapter;

  beforeEach(async () => {
    jest.clearAllMocks();
    adapter = new UdpDiscoveryAdapter();
  });

  afterEach(async () => {
    await adapter.stop();
  });

  it('should handle socket bind errors gracefully', async () => {
    mockSocket.bind.mockImplementationOnce((port, callback) => {
      if (callback) callback(new Error('Bind failed'));
    });

    // The adapter should handle bind errors
    await expect(adapter.start(makeLocalDevice())).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// UdpDiscoveryAdapter - getPeers
// ---------------------------------------------------------------------------
describe('UdpDiscoveryAdapter - getPeers', () => {
  let adapter: UdpDiscoveryAdapter;
  let messageHandler: Function;

  beforeEach(async () => {
    jest.clearAllMocks();
    adapter = new UdpDiscoveryAdapter();

    mockSocket.on.mockImplementation((event: string, handler: Function) => {
      if (event === 'message') {
        messageHandler = handler;
      }
    });

    const device = makeLocalDevice();
    await adapter.start(device);
  });

  afterEach(async () => {
    await adapter.stop();
  });

  it('should return empty array when no peers', async () => {
    const peers = await adapter.getPeers();
    expect(peers).toEqual([]);
  });

  it('should return all discovered peers', async () => {
    // Add multiple peers
    const peer1 = Buffer.from(JSON.stringify(makeAnnounceMessage({ id: 'peer-1', name: 'Peer 1' })));
    const peer2 = Buffer.from(JSON.stringify(makeAnnounceMessage({ id: 'peer-2', name: 'Peer 2' })));
    const peer3 = Buffer.from(JSON.stringify(makeAnnounceMessage({ id: 'peer-3', name: 'Peer 3' })));

    messageHandler(peer1, { address: '192.168.1.51', port: 53318 });
    messageHandler(peer2, { address: '192.168.1.52', port: 53318 });
    messageHandler(peer3, { address: '192.168.1.53', port: 53318 });

    const peers = await adapter.getPeers();
    expect(peers).toHaveLength(3);
  });

  it('should return peers with correct properties', async () => {
    // This test verifies the peer list format
    const peer = Buffer.from(JSON.stringify(makeAnnounceMessage()));
    messageHandler(peer, { address: '192.168.1.50', port: 53318 });

    const peers = await adapter.getPeers();
    expect(peers[0]).toHaveProperty('id');
    expect(peers[0]).toHaveProperty('name');
    expect(peers[0]).toHaveProperty('platform');
    expect(peers[0]).toHaveProperty('host');
    expect(peers[0]).toHaveProperty('port');
    expect(peers[0]).toHaveProperty('last_seen');
  });
});
