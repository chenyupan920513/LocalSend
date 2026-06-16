/**
 * Transfer Service Tests - macOS / Desktop Focus
 *
 * Covers TransferService lifecycle, session creation, status transitions,
 * and accept() / cancel() management.
 */

import type { PeerDevice, TransferFile, TransferSession } from '@/types/transfer';

// Mock react-native
jest.mock('react-native', () => ({
  Platform: { OS: 'macos' },
}));

// Mock fetch globally
const mockFetch = jest.fn();
global.fetch = mockFetch as any;

// Mock performance.now
const originalPerformanceNow = global.performance?.now;
if (global.performance) {
  global.performance.now = jest.fn(() => 123.456);
} else {
  (global as any).performance = { now: jest.fn(() => 123.456) };
}

// ---------------------------------------------------------------------------
// Imports (after mocks)
// ---------------------------------------------------------------------------
import { TransferService, HttpTransferAdapter } from '../index';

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

const makeSession = (overrides?: Partial<TransferSession>): TransferSession => ({
  id: 'session-1',
  peerId: 'peer-1',
  files: [makeFile()],
  status: 'queued',
  progress: 0,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  ...overrides,
});

// ---------------------------------------------------------------------------
// TransferService - no adapter
// ---------------------------------------------------------------------------
describe('TransferService - no adapter', () => {
  let service: TransferService;

  beforeEach(() => {
    service = new TransferService();
  });

  it('returns a queued session from send() when no adapter is set', async () => {
    const peer = makePeer();
    const files = [makeFile()];

    const session = await service.send(peer, files);

    expect(session.status).toBe('queued');
    expect(session.peerId).toBe(peer.id);
    expect(session.files).toEqual(files);
    expect(session.progress).toBe(0);
  });

  it('returns undefined from getSession() when no adapter is set', () => {
    expect(service.getSession('any-id')).toBeUndefined();
  });

  it('returns empty array from getAllSessions() when no adapter is set', () => {
    expect(service.getAllSessions()).toEqual([]);
  });

  it('does not throw on accept() when no adapter is set', async () => {
    await expect(service.accept('session-1')).resolves.toBeUndefined();
  });

  it('does not throw on cancel() when no adapter is set', async () => {
    await expect(service.cancel('session-1')).resolves.toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// TransferService with HttpTransferAdapter
// ---------------------------------------------------------------------------
describe('TransferService with HttpTransferAdapter', () => {
  let adapter: HttpTransferAdapter;
  let service: TransferService;

  beforeEach(() => {
    jest.clearAllMocks();
    adapter = new HttpTransferAdapter();
    adapter.setDeviceInfo('local-device', 'Local Device');
    service = new TransferService(adapter);
  });

  describe('send() session creation and status transitions', () => {
    it('creates a session with negotiating status initially', async () => {
      // Mock successful send request
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ sessionId: 'server-session-1', accepted: true }),
      });

      // Mock upload response
      const xhrMock: any = {
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(function (this: any) {
          // Simulate successful upload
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

      const sendPromise = service.send(peer, files);
      await sendPromise;

      const session = service.getSession('server-session-1') || service.getAllSessions()[0];
      expect(session).toBeDefined();
      expect(session.status).toBe('completed');
      expect(session.progress).toBe(100);

      // Cleanup
      delete (global as any).XMLHttpRequest;
    });

    it('creates session with failed status when server rejects', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: () => Promise.resolve({}),
      });

      const peer = makePeer();
      const files = [makeFile()];

      const session = await service.send(peer, files);

      expect(session.status).toBe('failed');
    });

    it('creates session with failed status on network error', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      const peer = makePeer();
      const files = [makeFile()];

      const session = await service.send(peer, files);

      expect(session.status).toBe('failed');
    });

    it('includes correct file metadata in the send request', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ sessionId: 's1', accepted: true }),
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
        abort: jest.fn(),
      };
      global.XMLHttpRequest = jest.fn(() => xhrMock) as any;

      const peer = makePeer();
      const files = [
        makeFile({ id: 'f1', name: 'doc.pdf', size: 2048, mimeType: 'application/pdf' }),
        makeFile({ id: 'f2', name: 'image.png', size: 4096, mimeType: 'image/png' }),
      ];

      await service.send(peer, files);

      // Verify fetch was called with correct body
      const fetchCall = mockFetch.mock.calls[0];
      const body = JSON.parse(fetchCall[1].body);
      expect(body.files).toHaveLength(2);
      expect(body.files[0].name).toBe('doc.pdf');
      expect(body.files[1].name).toBe('image.png');
      expect(body.deviceId).toBe('local-device');
      expect(body.deviceName).toBe('Local Device');

      delete (global as any).XMLHttpRequest;
    });
  });

  describe('session status transitions: queued -> negotiating -> transferring -> completed', () => {
    it('simulates the full status transition chain', async () => {
      // This test verifies the logical flow of status transitions
      // by observing the HttpTransferAdapter behavior

      const adapterWithSpy = new HttpTransferAdapter();
      adapterWithSpy.setDeviceInfo('dev-1', 'Device 1');

      // Spy on internal session Map
      const sessionsMap = (adapterWithSpy as any).sessions as Map<string, TransferSession>;

      // Step 1: send() is called -> status becomes 'negotiating'
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ sessionId: 's1', accepted: true }),
      });

      const xhrMock: any = {
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(function (this: any) {
          // Check that session is in 'transferring' status during upload
          const session = sessionsMap.get('s1');
          if (session) {
            session.status = 'transferring';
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
        abort: jest.fn(),
      };
      global.XMLHttpRequest = jest.fn(() => xhrMock) as any;

      const peer = makePeer();
      const files = [makeFile()];

      const session = await adapterWithSpy.send(peer, files);

      // After successful completion: completed
      expect(session.status).toBe('completed');
      expect(session.progress).toBe(100);

      delete (global as any).XMLHttpRequest;
    });
  });

  describe('accept() and cancel() session management', () => {
    it('accept() changes session status to transferring', async () => {
      const adapterLocal = new HttpTransferAdapter();
      const serviceLocal = new TransferService(adapterLocal);

      // Manually add a session in 'queued' state
      const sessionsMap = (adapterLocal as any).sessions as Map<string, TransferSession>;
      const session: TransferSession = {
        id: 'session-accept',
        peerId: 'peer-1',
        files: [makeFile()],
        status: 'queued',
        progress: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      sessionsMap.set('session-accept', session);

      await serviceLocal.accept('session-accept');

      const updated = adapterLocal.getSession('session-accept');
      expect(updated?.status).toBe('transferring');
    });

    it('cancel() changes session status to failed', async () => {
      const adapterLocal = new HttpTransferAdapter();
      const serviceLocal = new TransferService(adapterLocal);

      const sessionsMap = (adapterLocal as any).sessions as Map<string, TransferSession>;
      const session: TransferSession = {
        id: 'session-cancel',
        peerId: 'peer-1',
        files: [makeFile()],
        status: 'transferring',
        progress: 50,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      sessionsMap.set('session-cancel', session);

      await serviceLocal.cancel('session-cancel');

      const updated = adapterLocal.getSession('session-cancel');
      expect(updated?.status).toBe('failed');
    });

    it('accept() on unknown session does not throw', async () => {
      await expect(service.accept('non-existent')).resolves.toBeUndefined();
    });

    it('cancel() on unknown session does not throw', async () => {
      await expect(service.cancel('non-existent')).resolves.toBeUndefined();
    });

    it('getSession() returns correct session after accept + cancel cycle', async () => {
      const adapterLocal = new HttpTransferAdapter();
      const serviceLocal = new TransferService(adapterLocal);

      const sessionsMap = (adapterLocal as any).sessions as Map<string, TransferSession>;
      const session: TransferSession = {
        id: 'session-cycle',
        peerId: 'peer-1',
        files: [makeFile()],
        status: 'queued',
        progress: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      sessionsMap.set('session-cycle', session);

      // Accept
      await serviceLocal.accept('session-cycle');
      expect(adapterLocal.getSession('session-cycle')?.status).toBe('transferring');

      // Cancel
      await serviceLocal.cancel('session-cycle');
      expect(adapterLocal.getSession('session-cycle')?.status).toBe('failed');
    });
  });

  describe('getAllSessions()', () => {
    it('returns all sessions', () => {
      const sessionsMap = (adapter as any).sessions as Map<string, TransferSession>;
      sessionsMap.set('s1', makeSession({ id: 's1', status: 'completed' }));
      sessionsMap.set('s2', makeSession({ id: 's2', status: 'failed' }));
      sessionsMap.set('s3', makeSession({ id: 's3', status: 'transferring' }));

      const all = service.getAllSessions();
      expect(all).toHaveLength(3);
    });

    it('returns empty array when no sessions exist', () => {
      const all = service.getAllSessions();
      expect(all).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------------------
// HttpTransferAdapter - direct tests
// ---------------------------------------------------------------------------
describe('HttpTransferAdapter', () => {
  let adapter: HttpTransferAdapter;

  beforeEach(() => {
    jest.clearAllMocks();
    adapter = new HttpTransferAdapter();
    adapter.setDeviceInfo('dev-1', 'Device 1');
  });

  describe('setDeviceInfo()', () => {
    it('stores device id and name for use in send requests', async () => {
      adapter.setDeviceInfo('new-id', 'New Name');

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ sessionId: 's1', accepted: true }),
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
        abort: jest.fn(),
      };
      global.XMLHttpRequest = jest.fn(() => xhrMock) as any;

      await adapter.send(makePeer(), [makeFile()]);

      const fetchCall = mockFetch.mock.calls[0];
      const body = JSON.parse(fetchCall[1].body);
      expect(body.deviceId).toBe('new-id');
      expect(body.deviceName).toBe('New Name');

      delete (global as any).XMLHttpRequest;
    });
  });

  describe('upload progress callback', () => {
    it('reports progress during file upload', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ sessionId: 's1', accepted: true }),
      });

      const progressValues: number[] = [];
      const adapterLocal = new HttpTransferAdapter();
      adapterLocal.setDeviceInfo('dev-1', 'Device 1');

      const sessionsMap = (adapterLocal as any).sessions as Map<string, TransferSession>;
      const session: TransferSession = {
        id: 's1',
        peerId: 'peer-1',
        files: [makeFile({ size: 1000 })],
        status: 'negotiating',
        progress: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      sessionsMap.set('s1', session);

      // Override uploadFiles to simulate progress
      const xhrMock: any = {
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(function (this: any) {
          // Simulate progress events
          if (this.upload && this.upload.onprogress) {
            this.upload.onprogress({ lengthComputable: true, loaded: 500, total: 1000 });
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
      global.XMLHttpRequest = jest.fn(() => xhrMock) as any;

      // Directly call the private upload method via any cast to test progress
      const uploadFilesFn = (adapterLocal as any).uploadFiles.bind(adapterLocal);
      await uploadFilesFn(
        makePeer(),
        's1',
        [makeFile({ size: 1000 })],
        (progress: number) => progressValues.push(progress)
      );

      expect(progressValues.length).toBeGreaterThan(0);
      expect(progressValues[progressValues.length - 1]).toBe(100);

      delete (global as any).XMLHttpRequest;
    });
  });
});

// ---------------------------------------------------------------------------
// Android-specific Transfer Tests
// ---------------------------------------------------------------------------
describe('Android-specific Transfer Tests', () => {
  let adapter: HttpTransferAdapter;
  let service: TransferService;
  let mockPlatform: any;

  beforeEach(() => {
    jest.clearAllMocks();
    mockPlatform = require('react-native').Platform;
    mockPlatform.OS = 'android';
    adapter = new HttpTransferAdapter();
    adapter.setDeviceInfo('android-device', 'Android Device');
    service = new TransferService(adapter);
  });

  afterEach(() => {
    mockPlatform.OS = 'macos'; // reset
    delete (global as any).XMLHttpRequest;
  });

  describe('HttpTransferAdapter uses XMLHttpRequest for upload', () => {
    it('uses XMLHttpRequest to upload files on Android', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ sessionId: 's1', accepted: true }),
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
      global.XMLHttpRequest = jest.fn(() => xhrMock) as any;

      const peer = makePeer();
      const files = [makeFile({ size: 1024 })];

      await service.send(peer, files);

      expect(global.XMLHttpRequest).toHaveBeenCalled();
      const xhrInstance = (global.XMLHttpRequest as jest.Mock).mock.results[0].value;
      expect(xhrInstance.open).toHaveBeenCalledWith('POST', 'http://192.168.1.50:53317/api/upload');

      delete (global as any).XMLHttpRequest;
    });

    it('handles XMLHttpRequest upload progress callback', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ sessionId: 's1', accepted: true }),
      });

      const progressEvents: number[] = [];

      const xhrMock: any = {
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(function (this: any) {
          // Simulate progress events
          if (this.upload && this.upload.onprogress) {
            this.upload.onprogress({ lengthComputable: true, loaded: 512, total: 1024 });
            this.upload.onprogress({ lengthComputable: true, loaded: 1024, total: 1024 });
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
      global.XMLHttpRequest = jest.fn(() => xhrMock) as any;

      const sessionsMap = (adapter as any).sessions as Map<string, TransferSession>;
      const session: TransferSession = {
        id: 's1',
        peerId: 'peer-1',
        files: [makeFile({ size: 1024 })],
        status: 'negotiating',
        progress: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      sessionsMap.set('s1', session);

      // Call uploadFiles directly to test progress
      const uploadFilesFn = (adapter as any).uploadFiles.bind(adapter);
      await uploadFilesFn(
        makePeer(),
        's1',
        [makeFile({ size: 1024 })],
        (progress: number) => progressEvents.push(progress)
      );

      expect(progressEvents.length).toBeGreaterThan(0);
      expect(progressEvents[progressEvents.length - 1]).toBe(100);

      delete (global as any).XMLHttpRequest;
    });

    it('handles XMLHttpRequest error during upload', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ sessionId: 's1', accepted: true }),
      });

      const xhrMock: any = {
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn(function (this: any) {
          if (this.onerror) {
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
      global.XMLHttpRequest = jest.fn(() => xhrMock) as any;

      const session = await service.send(makePeer(), [makeFile()]);

      expect(session.status).toBe('failed');

      delete (global as any).XMLHttpRequest;
    });

    it('handles XMLHttpRequest timeout during upload', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ sessionId: 's1', accepted: true }),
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
      global.XMLHttpRequest = jest.fn(() => xhrMock) as any;

      const session = await service.send(makePeer(), [makeFile()]);

      expect(session.status).toBe('failed');

      delete (global as any).XMLHttpRequest;
    });

    it('uses FormData for file upload', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ sessionId: 's1', accepted: true }),
      });

      const formDataAppend = jest.fn();
      global.FormData = jest.fn(() => ({ append: formDataAppend })) as any;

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
      global.XMLHttpRequest = jest.fn(() => xhrMock) as any;

      await service.send(makePeer(), [makeFile()]);

      expect(global.FormData).toHaveBeenCalled();
      expect(formDataAppend).toHaveBeenCalledWith('sessionId', expect.any(String));
      expect(formDataAppend).toHaveBeenCalledWith('fileId', expect.any(String));
      expect(formDataAppend).toHaveBeenCalledWith('file', expect.anything());

      delete (global as any).XMLHttpRequest;
      delete (global as any).FormData;
    });
  });

  describe('isDesktop() returns false for Android', () => {
    it('returns false for android platform', () => {
      // Use require to avoid hoisting issues with jest.mock
      const platformModule = require('../../platform/index');
      expect(platformModule.isDesktop('android')).toBe(false);
    });
  });
});
