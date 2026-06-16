/**
 * macOS Integration Test Helpers
 *
 * Shared mock factories, test utilities, and macOS-specific helpers
 * for integration tests targeting the macOS platform.
 */

import type {
  PeerDevice,
  TransferFile,
  TransferSession,
  LocalDevice,
  IncomingTransferRequest,
  Platform,
} from '@/types/transfer';

// ---------------------------------------------------------------------------
// Factory helpers — consistent test data across all test files
// ---------------------------------------------------------------------------

export function makePeer(overrides?: Partial<PeerDevice>): PeerDevice {
  return {
    id: 'peer-1',
    name: 'Test MacBook',
    host: '192.168.1.100',
    port: 53317,
    platform: 'macos' as Platform,
    last_seen: BigInt(Date.now()),
    ...overrides,
  };
}

export function makeLocalDevice(overrides?: Partial<LocalDevice>): LocalDevice {
  return {
    id: 'local-device-1',
    name: 'My MacBook Pro',
    platform: 'macos' as Platform,
    host: '192.168.1.1',
    port: 53317,
    ...overrides,
  };
}

export function makeTransferFile(overrides?: Partial<TransferFile>): TransferFile {
  return {
    id: 'file-1',
    name: 'test.txt',
    size: BigInt(1024),
    mime_type: 'text/plain',
    path: 'file:///tmp/test.txt',
    ...overrides,
  };
}

export function makeTransferSession(overrides?: Partial<TransferSession>): TransferSession {
  return {
    id: 'session-1',
    peer: { id: 'peer-1', name: 'Test', platform: 'macos' as Platform, host: '192.168.1.1', port: 53317, last_seen: BigInt(Date.now()) },
    files: [makeTransferFile()],
    total_size: BigInt(1024),
    transferred_size: BigInt(1024),
    status: 'completed',
    state: 'completed',
    direction: 'send',
    created_at: BigInt(Date.now()),
    updated_at: BigInt(Date.now()),
    ...overrides,
  };
}

export function makeIncomingRequest(
  overrides?: Partial<IncomingTransferRequest>
): IncomingTransferRequest {
  return {
    session_id: 'incoming-1',
    peer: { id: 'peer-1', name: 'Sender MacBook', platform: 'macos' as Platform, host: '192.168.1.1', port: 53317, last_seen: BigInt(Date.now()) },
    files: [makeTransferFile()],
    total_size: BigInt(1024),
    created_at: BigInt(Date.now()),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// macOS Platform Mock Setup
// ---------------------------------------------------------------------------

/**
 * Standard mock for react-native on macOS platform.
 * Use in jest.mock('react-native', ...) at the top of test files.
 */
export const macosReactNativeMock = {
  Platform: { OS: 'macos' },
  StyleSheet: { create: (s: any) => s },
  Dimensions: { get: () => ({ width: 1200, height: 800 }) },
  NativeModules: {},
  NativeEventEmitter: jest.fn(() => ({
    addListener: jest.fn(),
    removeListeners: jest.fn(),
  })),
};

/**
 * Standard mock for expo-file-system on macOS.
 */
export const macosFileSystemMock = {
  documentDirectory: 'file:///Users/test/Documents/Expo/',
  cacheDirectory: 'file:///Users/test/Library/Caches/Expo/',
  downloadDirectory: 'file:///Users/test/Downloads/',
  makeDirectoryAsync: jest.fn(() => Promise.resolve()),
  copyAsync: jest.fn(() => Promise.resolve()),
  readDirectoryAsync: jest.fn(() => Promise.resolve([])),
  readAsStringAsync: jest.fn(() => Promise.resolve('')),
  writeAsStringAsync: jest.fn(() => Promise.resolve()),
  deleteAsync: jest.fn(() => Promise.resolve()),
  getInfoAsync: jest.fn(() => Promise.resolve({ exists: true, isDirectory: false })),
  EncodingType: { UTF8: 'utf8', Base64: 'base64' },
};

/**
 * Standard mock for expo-document-picker on macOS.
 */
export const macosDocumentPickerMock = {
  getDocumentAsync: jest.fn(),
};

/**
 * Standard mock for expo-device on macOS.
 */
export const macosDeviceMock = {
  deviceName: 'My MacBook Pro',
  modelName: 'MacBook Pro',
  platform: 'macos',
  isDevice: true,
};

/**
 * Standard mock for expo-secure-store on macOS.
 */
export const macosSecureStoreMock = {
  setItemAsync: jest.fn(() => Promise.resolve()),
  getItemAsync: jest.fn(() => Promise.resolve(null)),
  deleteItemAsync: jest.fn(() => Promise.resolve()),
};

/**
 * Mock TcpSocket that simulates a working TCP server on macOS.
 * Provides createServer/listen/write/destroy methods with event emitter pattern.
 */
export function createMockTcpServer() {
  const connections: any[] = [];
  const serverListeners: Record<string, Function[]> = {};

  const mockServer = {
    listen: jest.fn((port: number, callback?: () => void) => {
      if (callback) callback();
    }),
    close: jest.fn(),
    on: jest.fn((event: string, handler: Function) => {
      if (!serverListeners[event]) serverListeners[event] = [];
      serverListeners[event].push(handler);
    }),
  };

  const mockTcpSocket = {
    createServer: jest.fn((connectionHandler: (socket: any) => void) => {
      return mockServer;
    }),
    connect: jest.fn(),
  };

  return {
    mockTcpSocket,
    mockServer,
    connections,
    serverListeners,
    /**
     * Simulate a client connection with data arriving on the socket.
     */
    simulateRequest: (requestData: string | Buffer) => {
      const socketListeners: Record<string, Function[]> = {};
      const mockSocket = {
        write: jest.fn((data: string | Buffer, encoding?: string, callback?: () => void) => {
          if (callback) callback();
        }),
        destroy: jest.fn(),
        destroyed: false,
        on: jest.fn((event: string, handler: Function) => {
          if (!socketListeners[event]) socketListeners[event] = [];
          socketListeners[event].push(handler);
        }),
      };

      connections.push(mockSocket);

      // Trigger the connection handler
      const connectionHandler = mockTcpSocket.createServer.mock.calls[0]?.[0];
      if (connectionHandler) {
        connectionHandler(mockSocket);
        // Trigger data event
        const dataHandlers = socketListeners['data'] || [];
        const buf = typeof requestData === 'string' ? Buffer.from(requestData) : requestData;
        dataHandlers.forEach((h) => h(buf));
      }

      return mockSocket;
    },
  };
}

// ---------------------------------------------------------------------------
// HTTP Request Builder — for constructing raw HTTP requests to test server
// ---------------------------------------------------------------------------

/**
 * Build a raw HTTP/1.1 GET request buffer.
 */
export function buildHttpGet(path: string): Buffer {
  return Buffer.from(
    `GET ${path} HTTP/1.1\r\n` +
    `Host: localhost:53317\r\n` +
    `Connection: close\r\n` +
    `\r\n`
  );
}

/**
 * Build a raw HTTP/1.1 POST request buffer with JSON body.
 */
export function buildHttpPost(path: string, body: object): Buffer {
  const bodyStr = JSON.stringify(body);
  return Buffer.from(
    `POST ${path} HTTP/1.1\r\n` +
    `Host: localhost:53317\r\n` +
    `Content-Type: application/json\r\n` +
    `Content-Length: ${bodyStr.length}\r\n` +
    `Connection: close\r\n` +
    `\r\n` +
    bodyStr
  );
}

/**
 * Build a raw HTTP/1.1 POST request buffer with multipart/form-data body.
 */
export function buildHttpUpload(
  sessionId: string,
  fileName: string,
  fileContent: string | Buffer,
  boundary = '----TestBoundary12345'
): Buffer {
  const parts: Buffer[] = [];

  // Session ID part
  parts.push(Buffer.from(
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="sessionId"\r\n` +
    `\r\n` +
    `${sessionId}\r\n`
  ));

  // File part
  parts.push(Buffer.from(
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${fileName}"\r\n` +
    `Content-Type: application/octet-stream\r\n` +
    `\r\n`
  ));
  parts.push(typeof fileContent === 'string' ? Buffer.from(fileContent) : fileContent);
  parts.push(Buffer.from(`\r\n`));

  // Closing boundary
  parts.push(Buffer.from(`--${boundary}--\r\n`));

  const bodyBuffer = Buffer.concat(parts);

  const header = Buffer.from(
    `POST /api/upload HTTP/1.1\r\n` +
    `Host: localhost:53317\r\n` +
    `Content-Type: multipart/form-data; boundary=${boundary}\r\n` +
    `Content-Length: ${bodyBuffer.length}\r\n` +
    `Connection: close\r\n` +
    `\r\n`
  );

  return Buffer.concat([header, bodyBuffer]);
}

/**
 * Build a raw HTTP OPTIONS request (CORS preflight).
 */
export function buildHttpOptions(path: string): Buffer {
  return Buffer.from(
    `OPTIONS ${path} HTTP/1.1\r\n` +
    `Host: localhost:53317\r\n` +
    `Origin: http://localhost:8081\r\n` +
    `Access-Control-Request-Method: POST\r\n` +
    `Connection: close\r\n` +
    `\r\n`
  );
}

/**
 * Parse an HTTP response string into status code, headers, and body.
 */
export function parseHttpResponse(raw: string): {
  statusCode: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
} {
  const headerEnd = raw.indexOf('\r\n\r\n');
  if (headerEnd === -1) {
    return { statusCode: 0, statusText: '', headers: {}, body: raw };
  }

  const headerSection = raw.slice(0, headerEnd);
  const body = raw.slice(headerEnd + 4);

  const lines = headerSection.split('\r\n');
  const statusMatch = lines[0].match(/^HTTP\/[\d.]+\s+(\d+)\s+(.*)/);

  const headers: Record<string, string> = {};
  for (let i = 1; i < lines.length; i++) {
    const colonIdx = lines[i].indexOf(':');
    if (colonIdx > 0) {
      headers[lines[i].slice(0, colonIdx).toLowerCase()] = lines[i].slice(colonIdx + 1).trim();
    }
  }

  return {
    statusCode: statusMatch ? parseInt(statusMatch[1], 10) : 0,
    statusText: statusMatch?.[2] || '',
    headers,
    body,
  };
}

// ---------------------------------------------------------------------------
// Async helpers
// ---------------------------------------------------------------------------

/**
 * Wait for a condition to become true, polling at intervals.
 */
export async function waitFor(
  condition: () => boolean,
  options: { timeout?: number; interval?: number } = {}
): Promise<void> {
  const { timeout = 5000, interval = 50 } = options;
  const start = Date.now();

  while (!condition()) {
    if (Date.now() - start > timeout) {
      throw new Error(`waitFor timed out after ${timeout}ms`);
    }
    await new Promise((r) => setTimeout(r, interval));
  }
}
