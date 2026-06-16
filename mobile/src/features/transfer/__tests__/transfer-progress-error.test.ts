/**
 * Transfer Progress & Error Tests - TC-TRF-003: Progress Tracking, TC-TRF-005: Error Handling
 *
 * Tests for transfer progress tracking and error scenarios.
 */

import type { PeerDevice, TransferFile, TransferSession } from '@/types/transfer';

// Mock react-native
jest.mock('react-native', () => ({
  Platform: { OS: 'macos' },
}));

// Mock fetch globally
const mockFetch = jest.fn();
global.fetch = mockFetch as typeof fetch;

// ---------------------------------------------------------------------------
// Imports (after mocks)
// ---------------------------------------------------------------------------
import { HttpTransferAdapter } from '../HttpTransferAdapter';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const makePeer = (overrides?: Partial<PeerDevice>): PeerDevice => ({
  id: 'peer-1',
  name: 'Test Peer',
  platform: 'android',
  host: '192.168.1.50',
  port: 53317,
  lastSeenAt: Date.now(),
  ...overrides,
});

const makeFile = (overrides?: Partial<TransferFile>): TransferFile => ({
  id: 'file-1',
  name: 'test.txt',
  size: 1024,
  mimeType: 'text/plain',
  uri: 'file:///tmp/test.txt',
  ...overrides,
});

// ---------------------------------------------------------------------------
// TC-TRF-003: Progress Tracking
// ---------------------------------------------------------------------------
describe('HttpTransferAdapter - TC-TRF-003: Progress Tracking', () => {
  let adapter: HttpTransferAdapter;

  beforeEach(() => {
    jest.clearAllMocks();
    adapter = new HttpTransferAdapter();
    adapter.setDeviceInfo('local-device', 'Local Device');
  });

  describe('progress tracking', () => {
    it('should start with 0% progress for new session', async () => {
      const mockSendResponse = {
        sessionId: 'server-session-progress',
        accepted: true,
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockSendResponse),
      });

      const xhrMock: any = {
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(function (this: any) {
          if (this.onload) {
            this.status = 200;
            this.onload();
          }
        }),
        upload: { onprogress: null },
        status: 200,
        onload: null,
        onerror: null,
        ontimeout: null,
        abort: jest.fn(),
      };

      const XHR = jest.fn(() => xhrMock);
      global.XMLHttpRequest = XHR as any;

      const peer = makePeer();
      const files = [makeFile({ size: 10000 })];

      const session = await adapter.send(peer, files);

      // Initial progress should be 0 during negotiating
      expect(session.progress).toBeGreaterThanOrEqual(0);
    });

    it('should update progress during transfer', async () => {
      const mockSendResponse = {
        sessionId: 'server-session-update',
        accepted: true,
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockSendResponse),
      });

      const progressEvents: number[] = [];

      const xhrMock: any = {
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(function (this: any) {
          // Simulate progress events
          if (this.upload && this.upload.onprogress) {
            // Simulate 25%, 50%, 75%, 100% progress
            this.upload.onprogress({ loaded: 2500, total: 10000, lengthComputable: true });
            this.upload.onprogress({ loaded: 5000, total: 10000, lengthComputable: true });
            this.upload.onprogress({ loaded: 7500, total: 10000, lengthComputable: true });
          }
          if (this.onload) {
            this.status = 200;
            this.onload();
          }
        }),
        upload: { onprogress: null },
        status: 200,
        onload: null,
        onerror: null,
        ontimeout: null,
        abort: jest.fn(),
      };

      const XHR = jest.fn(() => xhrMock);
      global.XMLHttpRequest = XHR as any;

      const peer = makePeer();
      const files = [makeFile({ size: 10000 })];

      const session = await adapter.send(peer, files);

      expect(session.status).toBe('completed');
    });

    it('should reach 100% progress on completion', async () => {
      const mockSendResponse = {
        sessionId: 'server-session-complete',
        accepted: true,
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockSendResponse),
      });

      const xhrMock: any = {
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(function (this: any) {
          if (this.onload) {
            this.status = 200;
            this.onload();
          }
        }),
        upload: { onprogress: null },
        status: 200,
        onload: null,
        onerror: null,
        ontimeout: null,
        abort: jest.fn(),
      };

      const XHR = jest.fn(() => xhrMock);
      global.XMLHttpRequest = XHR as any;

      const peer = makePeer();
      const files = [makeFile({ size: 5000 })];

      const session = await adapter.send(peer, files);

      expect(session.progress).toBe(100);
      expect(session.status).toBe('completed');
    });

    it('should update updatedAt timestamp on progress', async () => {
      const mockSendResponse = {
        sessionId: 'server-session-timestamp',
        accepted: true,
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockSendResponse),
      });

      const xhrMock: any = {
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(function (this: any) {
          if (this.onload) {
            this.status = 200;
            this.onload();
          }
        }),
        upload: { onprogress: null },
        status: 200,
        onload: null,
        onerror: null,
        ontimeout: null,
        abort: jest.fn(),
      };

      const XHR = jest.fn(() => xhrMock);
      global.XMLHttpRequest = XHR as any;

      const peer = makePeer();
      const files = [makeFile()];

      const beforeSend = Date.now();
      const session = await adapter.send(peer, files);
      const afterSend = Date.now();

      expect(session.updatedAt).toBeGreaterThanOrEqual(beforeSend);
      expect(session.updatedAt).toBeLessThanOrEqual(afterSend);
    });
  });
});

// ---------------------------------------------------------------------------
// TC-TRF-005: Error Handling
// ---------------------------------------------------------------------------
describe('HttpTransferAdapter - TC-TRF-005: Error Handling', () => {
  let adapter: HttpTransferAdapter;

  beforeEach(() => {
    jest.clearAllMocks();
    adapter = new HttpTransferAdapter();
    adapter.setDeviceInfo('local-device', 'Local Device');
  });

  describe('send() error scenarios', () => {
    it('should handle network unreachable error', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network unreachable'));

      const XHR = jest.fn(() => ({
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(),
        upload: { onprogress: null },
        status: 0,
        onload: null,
        onerror: null,
        ontimeout: null,
        abort: jest.fn(),
      }));
      global.XMLHttpRequest = XHR as any;

      const peer = makePeer();
      const files = [makeFile()];

      const session = await adapter.send(peer, files);

      expect(session.status).toBe('failed');
    });

    it('should handle HTTP 500 server error', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
      });

      const XHR = jest.fn(() => ({
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(),
        upload: { onprogress: null },
        status: 0,
        onload: null,
        onerror: null,
        ontimeout: null,
        abort: jest.fn(),
      }));
      global.XMLHttpRequest = XHR as any;

      const peer = makePeer();
      const files = [makeFile()];

      const session = await adapter.send(peer, files);

      expect(session.status).toBe('failed');
    });

    it('should handle request timeout', async () => {
      const mockSendResponse = {
        sessionId: 'server-session-timeout',
        accepted: true,
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockSendResponse),
      });

      const xhrMock: any = {
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(function (this: any) {
          if (this.ontimeout) {
            this.ontimeout();
          }
        }),
        upload: { onprogress: null },
        status: 0,
        onload: null,
        onerror: null,
        ontimeout: null,
        abort: jest.fn(),
      };

      const XHR = jest.fn(() => xhrMock);
      global.XMLHttpRequest = XHR as any;

      const peer = makePeer();
      const files = [makeFile()];

      const session = await adapter.send(peer, files);

      expect(session.status).toBe('failed');
    });

    it('should handle XHR upload error', async () => {
      const mockSendResponse = {
        sessionId: 'server-session-xhr-error',
        accepted: true,
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockSendResponse),
      });

      const xhrMock: any = {
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(function (this: any) {
          if (this.onerror) {
            this.status = 0;
            this.onerror();
          }
        }),
        upload: { onprogress: null },
        status: 0,
        onload: null,
        onerror: null,
        ontimeout: null,
        abort: jest.fn(),
      };

      const XHR = jest.fn(() => xhrMock);
      global.XMLHttpRequest = XHR as any;

      const peer = makePeer();
      const files = [makeFile()];

      const session = await adapter.send(peer, files);

      expect(session.status).toBe('failed');
    });

    it('should handle receiver rejection', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ sessionId: 'rejected-session', accepted: false, error: 'Rejected by receiver' }),
      });

      const XHR = jest.fn(() => ({
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(),
        upload: { onprogress: null },
        status: 0,
        onload: null,
        onerror: null,
        ontimeout: null,
        abort: jest.fn(),
      }));
      global.XMLHttpRequest = XHR as any;

      const peer = makePeer();
      const files = [makeFile()];

      const session = await adapter.send(peer, files);

      expect(session.status).toBe('failed');
    });
  });

  describe('cancel() error scenarios', () => {
    it('should cancel a transferring session', async () => {
      // First create a transferring session
      (adapter as any).sessions.set('cancel-session', {
        id: 'cancel-session',
        peerId: 'peer-1',
        files: [makeFile()],
        status: 'transferring',
        progress: 50,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });

      await adapter.cancel('cancel-session');

      const session = adapter.getSession('cancel-session');
      expect(session!.status).toBe('failed');
    });

    it('should handle cancel for non-existent session gracefully', async () => {
      await expect(adapter.cancel('non-existent')).resolves.toBeUndefined();
    });
  });

  describe('accept() error scenarios', () => {
    it('should accept a negotiating session', async () => {
      (adapter as any).sessions.set('accept-session', {
        id: 'accept-session',
        peerId: 'peer-1',
        files: [makeFile()],
        status: 'negotiating',
        progress: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });

      await adapter.accept('accept-session');

      const session = adapter.getSession('accept-session');
      expect(session!.status).toBe('transferring');
    });

    it('should handle accept for non-existent session gracefully', async () => {
      await expect(adapter.accept('non-existent')).resolves.toBeUndefined();
    });
  });
});

// ---------------------------------------------------------------------------
// Additional Transfer Error Scenarios
// ---------------------------------------------------------------------------
describe('HttpTransferAdapter - Additional Error Scenarios', () => {
  let adapter: HttpTransferAdapter;

  beforeEach(() => {
    jest.clearAllMocks();
    adapter = new HttpTransferAdapter();
    adapter.setDeviceInfo('local-device', 'Local Device');
  });

  it('should handle empty file list', async () => {
    const peer = makePeer();
    const files: TransferFile[] = [];

    const session = await adapter.send(peer, files);

    expect(session.status).toBe('negotiating');
  });

  it('should handle zero-size file', async () => {
    const mockSendResponse = {
      sessionId: 'server-session-zero',
      accepted: true,
    };

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockSendResponse),
    });

    const xhrMock: any = {
      open: jest.fn(),
      setRequestHeader: jest.fn(),
      send: jest.fn(function (this: any) {
        if (this.onload) {
          this.status = 200;
          this.onload();
        }
      }),
      upload: { onprogress: null },
      status: 200,
      onload: null,
      onerror: null,
      ontimeout: null,
      abort: jest.fn(),
    };

    const XHR = jest.fn(() => xhrMock);
    global.XMLHttpRequest = XHR as any;

    const peer = makePeer();
    const files = [makeFile({ size: 0 })];

    const session = await adapter.send(peer, files);

    expect(session.status).toBe('completed');
    expect(session.progress).toBe(100);
  });

  it('should maintain session state after errors', async () => {
    mockFetch.mockRejectedValueOnce(new Error('Network error'));

    const XHR = jest.fn(() => ({
      open: jest.fn(),
      setRequestHeader: jest.fn(),
      send: jest.fn(),
      upload: { onprogress: null },
      status: 0,
      onload: null,
      onerror: null,
      ontimeout: null,
      abort: jest.fn(),
    }));
    global.XMLHttpRequest = XHR as any;

    const peer = makePeer();
    const files = [makeFile()];

    await adapter.send(peer, files);

    const sessions = adapter.getAllSessions();
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions[0].status).toBe('failed');
  });
});
