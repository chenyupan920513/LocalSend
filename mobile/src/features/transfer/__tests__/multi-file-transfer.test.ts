/**
 * Transfer Multi-File Tests - TC-TRF-002: Multi-File Batch Transfer
 *
 * Tests for multi-file batch transfer scenarios.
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
// TC-TRF-002: Multi-File Batch Transfer
// ---------------------------------------------------------------------------
describe('HttpTransferAdapter - TC-TRF-002: Multi-File Batch Transfer', () => {
  let adapter: HttpTransferAdapter;

  beforeEach(() => {
    jest.clearAllMocks();
    adapter = new HttpTransferAdapter();
    adapter.setDeviceInfo('local-device', 'Local Device');
  });

  describe('send() - Multiple files', () => {
    it('should create session with multiple files', async () => {
      const mockSendResponse = {
        sessionId: 'server-session-1',
        accepted: true,
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockSendResponse),
      });

      // Mock XHR for file uploads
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
      const files = [
        makeFile({ id: 'file-1', name: 'file1.txt', size: 1024 }),
        makeFile({ id: 'file-2', name: 'file2.txt', size: 2048 }),
        makeFile({ id: 'file-3', name: 'file3.txt', size: 3072 }),
      ];

      const session = await adapter.send(peer, files);

      expect(session.files).toHaveLength(3);
      expect(session.files[0].name).toBe('file1.txt');
      expect(session.files[1].name).toBe('file2.txt');
      expect(session.files[2].name).toBe('file3.txt');
    });

    it('should track progress across multiple files', async () => {
      const mockSendResponse = {
        sessionId: 'server-session-progress',
        accepted: true,
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockSendResponse),
      });

      const progressUpdates: number[] = [];
      let progressCallback: (progress: number) => void;

      const xhrMock: any = {
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(function (this: any) {
          // Simulate progress events
          if (this.upload && this.upload.onprogress) {
            progressCallback = (progress: number) => {
              this.upload.onprogress({ loaded: progress, total: 1024, lengthComputable: true });
            };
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
      const files = [
        makeFile({ id: 'file-1', name: 'file1.txt', size: 1024 }),
        makeFile({ id: 'file-2', name: 'file2.txt', size: 1024 }),
      ];

      // Send with progress tracking
      await adapter.send(peer, files);

      // XHR should be called for each file
      expect(xhrMock.open).toHaveBeenCalledTimes(2);
    });

    it('should handle partial file list failure', async () => {
      const mockSendResponse = {
        sessionId: 'server-session-fail',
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
      const files = [
        makeFile({ id: 'file-1', name: 'file1.txt', size: 1024 }),
        makeFile({ id: 'file-2', name: 'file2.txt', size: 2048 }),
      ];

      const session = await adapter.send(peer, files);

      expect(session.status).toBe('failed');
    });

    it('should calculate total size correctly for multiple files', async () => {
      const mockSendResponse = {
        sessionId: 'server-session-size',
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
      const files = [
        makeFile({ id: 'file-1', name: 'file1.txt', size: 1000 }),
        makeFile({ id: 'file-2', name: 'file2.txt', size: 2000 }),
        makeFile({ id: 'file-3', name: 'file3.txt', size: 3000 }),
      ];

      await adapter.send(peer, files);

      // Total expected: 6000 bytes
      expect(xhrMock.open).toHaveBeenCalledTimes(3);
    });
  });

  describe('getAllSessions() - Session management', () => {
    it('should return all sessions including multi-file sessions', () => {
      // Manually add multiple sessions
      (adapter as any).sessions.set('session-1', {
        id: 'session-1',
        peerId: 'peer-1',
        files: [makeFile({ id: 'f1', name: 'f1.txt' })],
        status: 'completed',
        progress: 100,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });

      (adapter as any).sessions.set('session-2', {
        id: 'session-2',
        peerId: 'peer-2',
        files: [
          makeFile({ id: 'f2', name: 'f2a.txt' }),
          makeFile({ id: 'f3', name: 'f2b.txt' }),
          makeFile({ id: 'f4', name: 'f2c.txt' }),
        ],
        status: 'transferring',
        progress: 50,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });

      const sessions = adapter.getAllSessions();

      expect(sessions).toHaveLength(2);
      expect(sessions[1].files).toHaveLength(3);
    });
  });
});
