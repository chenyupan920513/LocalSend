/**
 * MobileStorageAdapter Tests
 *
 * Covers MobileStorageAdapter file picking and saving operations
 * for iOS and Android platforms.
 */

import type { TransferFile, TransferSession } from '@/types/transfer';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------
const mockGetDocumentAsync = jest.fn();

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: (...args: any[]) => mockGetDocumentAsync(...args),
}));

// ---------------------------------------------------------------------------
// Imports (after mocks)
// ---------------------------------------------------------------------------
import { MobileStorageAdapter } from '../MobileStorageAdapter';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const makeAsset = (overrides?: Partial<any>): any => ({
  name: 'test.txt',
  size: 1024,
  mimeType: 'text/plain',
  uri: 'file:///tmp/test.txt',
  ...overrides,
});

const makeSession = (overrides?: Partial<TransferSession>): TransferSession => ({
  id: 'session-1',
  peerId: 'peer-1',
  files: [],
  status: 'completed',
  progress: 100,
  createdAt: Date.now(),
  updatedAt: Date.now(),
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
// MobileStorageAdapter - pickFiles
// ---------------------------------------------------------------------------
describe('MobileStorageAdapter - pickFiles', () => {
  let adapter: MobileStorageAdapter;

  beforeEach(() => {
    adapter = new MobileStorageAdapter();
    mockGetDocumentAsync.mockClear();
  });

  it('should pick single file successfully', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [makeAsset()],
    });

    const files = await adapter.pickFiles();

    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('test.txt');
    expect(files[0].size).toBe(1024);
    expect(files[0].mimeType).toBe('text/plain');
    expect(files[0].id).toBeDefined();
  });

  it('should pick multiple files', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        makeAsset({ name: 'file1.txt', size: 100 }),
        makeAsset({ name: 'file2.pdf', size: 200, mimeType: 'application/pdf' }),
        makeAsset({ name: 'file3.jpg', size: 300, mimeType: 'image/jpeg' }),
      ],
    });

    const files = await adapter.pickFiles();

    expect(files).toHaveLength(3);
    expect(files[0].name).toBe('file1.txt');
    expect(files[1].name).toBe('file2.pdf');
    expect(files[2].name).toBe('file3.jpg');
  });

  it('should return empty array when user cancels', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: true,
    });

    const files = await adapter.pickFiles();

    expect(files).toEqual([]);
  });

  it('should generate unique IDs for each file', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        makeAsset({ name: 'a.txt' }),
        makeAsset({ name: 'b.txt' }),
      ],
    });

    const files = await adapter.pickFiles();

    expect(files[0].id).not.toBe(files[1].id);
  });

  it('should use default mimeType when not provided', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { name: 'unknown', size: 100, uri: 'file:///tmp/unknown' },
      ],
    });

    const files = await adapter.pickFiles();

    expect(files[0].mimeType).toBe('application/octet-stream');
  });

  it('should use default size 0 when not provided', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { name: 'nosize.txt', mimeType: 'text/plain', uri: 'file:///tmp/nosize.txt' },
      ],
    });

    const files = await adapter.pickFiles();

    expect(files[0].size).toBe(0);
  });

  it('should use provided URI', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        makeAsset({ uri: 'content://media/documents/123' }),
      ],
    });

    const files = await adapter.pickFiles();

    expect(files[0].uri).toBe('content://media/documents/123');
  });

  it('should call getDocumentAsync with correct options', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [makeAsset()],
    });

    await adapter.pickFiles();

    expect(mockGetDocumentAsync).toHaveBeenCalledWith({
      type: '*/*',
      multiple: true,
      copyToCacheDirectory: true,
    });
  });

  it('should propagate DocumentPicker errors', async () => {
    mockGetDocumentAsync.mockRejectedValue(new Error('Picker error'));

    await expect(adapter.pickFiles()).rejects.toThrow('Picker error');
  });

  it('should handle files with special characters in name', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        makeAsset({ name: 'file (1) [test].txt' }),
      ],
    });

    const files = await adapter.pickFiles();

    expect(files[0].name).toBe('file (1) [test].txt');
  });

  it('should handle empty assets array', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [],
    });

    const files = await adapter.pickFiles();

    expect(files).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// MobileStorageAdapter - saveIncomingFile
// ---------------------------------------------------------------------------
describe('MobileStorageAdapter - saveIncomingFile', () => {
  let adapter: MobileStorageAdapter;

  beforeEach(() => {
    adapter = new MobileStorageAdapter();
  });

  it('should return original URI (TODO: implement actual saving)', async () => {
    const file = makeFile({ uri: 'file:///tmp/received/file.txt' });
    const session = makeSession();

    const result = await adapter.saveIncomingFile(file, session);

    expect(result).toBe('file:///tmp/received/file.txt');
  });

  it('should handle empty URI', async () => {
    const file = makeFile({ uri: '' });
    const session = makeSession();

    const result = await adapter.saveIncomingFile(file, session);

    expect(result).toBe('');
  });

  it('should preserve file metadata', async () => {
    const file = makeFile({
      name: 'document.pdf',
      size: 9999,
      mimeType: 'application/pdf',
      uri: 'file:///tmp/doc.pdf',
    });
    const session = makeSession();

    const result = await adapter.saveIncomingFile(file, session);

    expect(result).toBe('file:///tmp/doc.pdf');
  });
});

// ---------------------------------------------------------------------------
// MobileStorageAdapter - listHistory
// ---------------------------------------------------------------------------
describe('MobileStorageAdapter - listHistory', () => {
  let adapter: MobileStorageAdapter;

  beforeEach(() => {
    adapter = new MobileStorageAdapter();
  });

  it('should return empty array (TODO: implement persistent storage)', async () => {
    const history = await adapter.listHistory();

    expect(history).toEqual([]);
  });

  it('should always return array type', async () => {
    const history = await adapter.listHistory();

    expect(Array.isArray(history)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// MobileStorageAdapter - Integration scenarios
// ---------------------------------------------------------------------------
describe('MobileStorageAdapter - Integration scenarios', () => {
  let adapter: MobileStorageAdapter;

  beforeEach(() => {
    adapter = new MobileStorageAdapter();
    mockGetDocumentAsync.mockClear();
  });

  it('should handle complete file selection flow', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        makeAsset({ name: 'photo.jpg', size: 2048000, mimeType: 'image/jpeg', uri: 'file:///photos/1.jpg' }),
        makeAsset({ name: 'document.pdf', size: 512000, mimeType: 'application/pdf', uri: 'file:///docs/doc.pdf' }),
      ],
    });

    const files = await adapter.pickFiles();

    expect(files).toHaveLength(2);
    expect(files[0]).toMatchObject({
      name: 'photo.jpg',
      size: 2048000,
      mimeType: 'image/jpeg',
      uri: 'file:///photos/1.jpg',
    });
    expect(files[1]).toMatchObject({
      name: 'document.pdf',
      size: 512000,
      mimeType: 'application/pdf',
      uri: 'file:///docs/doc.pdf',
    });
  });

  it('should handle very large files', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        makeAsset({ name: 'large-video.mp4', size: 2147483648, mimeType: 'video/mp4' }),
      ],
    });

    const files = await adapter.pickFiles();

    expect(files[0].size).toBe(2147483648); // 2GB
  });

  it('should handle files with unicode names', async () => {
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        makeAsset({ name: '文件.txt', size: 100 }),
        makeAsset({ name: '🎉 celebration.pdf', size: 200 }),
      ],
    });

    const files = await adapter.pickFiles();

    expect(files[0].name).toBe('文件.txt');
    expect(files[1].name).toBe('🎉 celebration.pdf');
  });
});
