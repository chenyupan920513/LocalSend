/**
 * WebSocketServerAdapter Tests
 *
 * Covers WebSocketServerAdapter lifecycle, session management,
 * and simulated request handling.
 */

import type { IncomingTransferRequest, TransferSession } from '@/types/transfer';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------
jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
}));

jest.mock('expo-device', () => ({
  deviceName: 'Test iPhone',
}));

// ---------------------------------------------------------------------------
// Imports (after mocks)
// ---------------------------------------------------------------------------
import { WebSocketServerAdapter } from '../WebSocketServerAdapter';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const makeRequest = (overrides?: Partial<IncomingTransferRequest>): IncomingTransferRequest => ({
  sessionId: 'session-1',
  peerId: 'peer-1',
  peerName: 'Test Peer',
  files: [
    {
      id: 'file-1',
      name: 'test.txt',
      size: 1024,
      mimeType: 'text/plain',
      uri: 'file:///tmp/test.txt',
    },
  ],
  timestamp: Date.now(),
  ...overrides,
});

// ---------------------------------------------------------------------------
// WebSocketServerAdapter - Lifecycle
// ---------------------------------------------------------------------------
describe('WebSocketServerAdapter - Lifecycle', () => {
  let adapter: WebSocketServerAdapter;

  beforeEach(() => {
    adapter = new WebSocketServerAdapter();
  });

  afterEach(async () => {
    await adapter.stop();
  });

  it('should initialize with default state', () => {
    expect(adapter.isRunning()).toBe(false);
    expect(adapter.getPort()).toBe(53317);
  });

  it('should start server successfully', async () => {
    await adapter.start(53317);
    expect(adapter.isRunning()).toBe(true);
    expect(adapter.getPort()).toBe(53317);
  });

  it('should not start twice', async () => {
    await adapter.start(53317);
    await adapter.start(53317);
    expect(adapter.isRunning()).toBe(true);
  });

  it('should stop server successfully', async () => {
    await adapter.start(53317);
    await adapter.stop();
    expect(adapter.isRunning()).toBe(false);
  });

  it('should not fail when stopping non-running server', async () => {
    await expect(adapter.stop()).resolves.toBeUndefined();
  });

  it('should accept custom port', async () => {
    await adapter.start(8080);
    expect(adapter.getPort()).toBe(8080);
  });
});

// ---------------------------------------------------------------------------
// WebSocketServerAdapter - Request Handling
// ---------------------------------------------------------------------------
describe('WebSocketServerAdapter - Request Handling', () => {
  let adapter: WebSocketServerAdapter;

  beforeEach(async () => {
    adapter = new WebSocketServerAdapter();
    await adapter.start(53317);
  });

  afterEach(async () => {
    await adapter.stop();
  });

  it('should register incoming request callback', () => {
    const callback = jest.fn();
    adapter.onIncomingRequest(callback);
    // Should not throw
    expect(true).toBe(true);
  });

  it('should trigger callback on simulated request', () => {
    const callback = jest.fn();
    adapter.onIncomingRequest(callback);

    const request = makeRequest();
    adapter.simulateIncomingRequest(request);

    expect(callback).toHaveBeenCalledWith(request);
  });

  it('should trigger multiple callbacks', () => {
    const callback1 = jest.fn();
    const callback2 = jest.fn();

    adapter.onIncomingRequest(callback1);
    adapter.onIncomingRequest(callback2);

    const request = makeRequest();
    adapter.simulateIncomingRequest(request);

    expect(callback1).toHaveBeenCalledWith(request);
    expect(callback2).toHaveBeenCalledWith(request);
  });

  it('should store request in pending', () => {
    const request = makeRequest({ sessionId: 'pending-session' });
    adapter.simulateIncomingRequest(request);

    const pending = adapter.getPendingRequests();
    expect(pending).toHaveLength(1);
    expect(pending[0].sessionId).toBe('pending-session');
  });

  it('should return empty array when no pending requests', () => {
    const pending = adapter.getPendingRequests();
    expect(pending).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// WebSocketServerAdapter - Accept/Reject
// ---------------------------------------------------------------------------
describe('WebSocketServerAdapter - Accept/Reject', () => {
  let adapter: WebSocketServerAdapter;

  beforeEach(async () => {
    adapter = new WebSocketServerAdapter();
    await adapter.start(53317);
  });

  afterEach(async () => {
    await adapter.stop();
  });

  it('should accept request and create session', () => {
    const request = makeRequest({ sessionId: 'accept-session' });
    adapter.simulateIncomingRequest(request);

    adapter.acceptRequest('accept-session');

    const pending = adapter.getPendingRequests();
    const active = adapter.getActiveSessions();

    expect(pending).toHaveLength(0);
    expect(active).toHaveLength(1);
    expect(active[0].id).toBe('accept-session');
    expect(active[0].status).toBe('transferring');
  });

  it('should reject request and remove from pending', () => {
    const request = makeRequest({ sessionId: 'reject-session' });
    adapter.simulateIncomingRequest(request);

    adapter.rejectRequest('reject-session');

    const pending = adapter.getPendingRequests();
    expect(pending).toHaveLength(0);
  });

  it('should not fail when accepting non-existent request', () => {
    expect(() => adapter.acceptRequest('non-existent')).not.toThrow();
  });

  it('should not fail when rejecting non-existent request', () => {
    expect(() => adapter.rejectRequest('non-existent')).not.toThrow();
  });

  it('should return empty array when no active sessions', () => {
    const active = adapter.getActiveSessions();
    expect(active).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// WebSocketServerAdapter - Session Progress
// ---------------------------------------------------------------------------
describe('WebSocketServerAdapter - Session Progress', () => {
  let adapter: WebSocketServerAdapter;

  beforeEach(async () => {
    adapter = new WebSocketServerAdapter();
    await adapter.start(53317);

    const request = makeRequest({ sessionId: 'progress-session' });
    adapter.simulateIncomingRequest(request);
    adapter.acceptRequest('progress-session');
  });

  afterEach(async () => {
    await adapter.stop();
  });

  it('should update session progress', () => {
    adapter.updateSessionProgress('progress-session', 50);

    const sessions = adapter.getActiveSessions();
    expect(sessions[0].progress).toBe(50);
  });

  it('should complete session', () => {
    adapter.completeSession('progress-session');

    const sessions = adapter.getActiveSessions();
    expect(sessions[0].status).toBe('completed');
    expect(sessions[0].progress).toBe(100);
  });

  it('should fail session', () => {
    adapter.failSession('progress-session');

    const sessions = adapter.getActiveSessions();
    expect(sessions[0].status).toBe('failed');
  });

  it('should not fail when updating non-existent session', () => {
    expect(() => adapter.updateSessionProgress('non-existent', 50)).not.toThrow();
  });

  it('should not fail when completing non-existent session', () => {
    expect(() => adapter.completeSession('non-existent')).not.toThrow();
  });

  it('should not fail when failing non-existent session', () => {
    expect(() => adapter.failSession('non-existent')).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// WebSocketServerAdapter - Ping Response
// ---------------------------------------------------------------------------
describe('WebSocketServerAdapter - Ping Response', () => {
  let adapter: WebSocketServerAdapter;

  beforeEach(() => {
    adapter = new WebSocketServerAdapter();
  });

  it('should return device info on ping', () => {
    const info = adapter.handlePing();

    expect(info.id).toMatch(/^device-/);
    expect(info.name).toBe('Test iPhone');
    expect(info.platform).toBe('ios');
    expect(info.version).toBe('1.0.0');
  });
});

// ---------------------------------------------------------------------------
// WebSocketServerAdapter - Cleanup
// ---------------------------------------------------------------------------
describe('WebSocketServerAdapter - Cleanup', () => {
  it('should clear all state on stop', async () => {
    const adapter = new WebSocketServerAdapter();
    await adapter.start(53317);

    // Add pending request
    const request = makeRequest();
    adapter.simulateIncomingRequest(request);

    // Add active session
    adapter.acceptRequest(request.sessionId);

    // Stop server
    await adapter.stop();

    expect(adapter.getPendingRequests()).toEqual([]);
    expect(adapter.getActiveSessions()).toEqual([]);
    expect(adapter.isRunning()).toBe(false);
  });
});
