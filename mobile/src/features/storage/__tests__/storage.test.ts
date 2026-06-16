/**
 * Storage Tests - macOS / Desktop Focus
 *
 * Covers DesktopStorageAdapter.pickFiles() and saveIncomingFile().
 */

import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------
jest.mock('react-native', () => ({
  Platform: { OS: 'macos' },
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

// Mock expo-file-system using a factory that returns fresh mocks each time
jest.mock('expo-file-system', () => {
  const mockMakeDirectoryAsync = jest.fn(() => Promise.resolve());
  const mockCopyAsync = jest.fn(() => Promise.resolve());
  return {
    Paths: {
      cache: { uri: 'file:///cache/' },
    },
    makeDirectoryAsync: mockMakeDirectoryAsync,
    copyAsync: mockCopyAsync,
  };
});

// ---------------------------------------------------------------------------
// Imports (after mocks)
// ---------------------------------------------------------------------------
import { DesktopStorageAdapter, StorageService } from '../index';
import type { TransferFile, TransferSession } from '@/types/transfer';
import * as FileSystem from 'expo-file-system';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const makeTransferFile = (overrides?: Partial<TransferFile>): TransferFile => ({
  id: 'file-1',
  name: 'test.txt',
  size: 1024,
  mimeType: 'text/plain',
  uri: 'file:///tmp/test.txt',
  ...overrides,
});

const makeTransferSession = (overrides?: Partial<TransferSession>): TransferSession => ({
  id: 'session-1',
  peerId: 'peer-1',
  files: [makeTransferFile()],
  status: 'completed',
  progress: 100,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  ...overrides,
});

// ---------------------------------------------------------------------------
// DesktopStorageAdapter.pickFiles()
// ---------------------------------------------------------------------------
describe('DesktopStorageAdapter.pickFiles()', () => {
  let adapter: DesktopStorageAdapter;

  beforeEach(() => {
    jest.clearAllMocks();
    adapter = new DesktopStorageAdapter();
  });

  it('returns an array of TransferFile when user picks files (web platform)', async () => {
    (Platform as any).OS = 'web';

    const mockAssets = [
      { name: 'document.pdf', size: 2048, mimeType: 'application/pdf', uri: 'file:///tmp/document.pdf' },
      { name: 'image.png', size: 4096, mimeType: 'image/png', uri: 'file:///tmp/image.png' },
    ];

    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: mockAssets,
    });

    const files = await adapter.pickFiles();

    expect(DocumentPicker.getDocumentAsync).toHaveBeenCalledWith({
      type: '*/*',
      multiple: true,
      copyToCacheDirectory: true,
    });
    expect(files).toHaveLength(2);
    expect(files[0].name).toBe('document.pdf');
    expect(files[0].size).toBe(2048);
    expect(files[0].mimeType).toBe('application/pdf');
    expect(files[1].name).toBe('image.png');
  });

  it('returns empty array when user cancels file picker', async () => {
    (Platform as any).OS = 'web';

    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: true,
    });

    const files = await adapter.pickFiles();

    expect(files).toEqual([]);
  });

  it('returns files when on macOS desktop platform', async () => {
    (Platform as any).OS = 'macos';

    const mockAssets = [
      { name: 'test.txt', size: 100, mimeType: 'text/plain', uri: 'file:///tmp/test.txt' },
    ];

    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: mockAssets,
    });

    const files = await adapter.pickFiles();

    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('test.txt');
  });

  it('handles single file selection', async () => {
    (Platform as any).OS = 'web';

    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        { name: 'single.txt', size: 100, mimeType: 'text/plain', uri: 'file:///tmp/single.txt' },
      ],
    });

    const files = await adapter.pickFiles();

    expect(files).toHaveLength(1);
    expect(files[0].id).toBeDefined();
    expect(files[0].name).toBe('single.txt');
  });

  it('generates unique IDs for each file', async () => {
    (Platform as any).OS = 'web';

    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        { name: 'a.txt', size: 100, mimeType: 'text/plain', uri: 'file:///tmp/a.txt' },
        { name: 'b.txt', size: 200, mimeType: 'text/plain', uri: 'file:///tmp/b.txt' },
      ],
    });

    const files = await adapter.pickFiles();

    expect(files[0].id).not.toBe(files[1].id);
  });

  it('uses default mimeType when asset.mimeType is undefined', async () => {
    (Platform as any).OS = 'web';

    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        { name: 'unknown', size: 100, uri: 'file:///tmp/unknown' },
      ],
    });

    const files = await adapter.pickFiles();

    expect(files[0].mimeType).toBe('application/octet-stream');
  });

  it('uses default size 0 when asset.size is undefined', async () => {
    (Platform as any).OS = 'web';

    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        { name: 'nosize.txt', mimeType: 'text/plain', uri: 'file:///tmp/nosize.txt' },
      ],
    });

    const files = await adapter.pickFiles();

    expect(files[0].size).toBe(0);
  });

  it('returns empty array when DocumentPicker throws', async () => {
    (Platform as any).OS = 'macos';

    (DocumentPicker.getDocumentAsync as jest.Mock).mockRejectedValue(new Error('Picker error'));

    const files = await adapter.pickFiles();

    expect(files).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// DesktopStorageAdapter.saveIncomingFile()
// ---------------------------------------------------------------------------
describe('DesktopStorageAdapter.saveIncomingFile()', () => {
  let adapter: DesktopStorageAdapter;

  beforeEach(() => {
    jest.clearAllMocks();
    // Reset the mock implementations
    (FileSystem.makeDirectoryAsync as jest.Mock).mockResolvedValue(undefined);
    (FileSystem.copyAsync as jest.Mock).mockResolvedValue(undefined);
    adapter = new DesktopStorageAdapter();
  });

  it('saves file to Downloads directory and returns new URI', async () => {
    const file = makeTransferFile({ uri: 'file:///tmp/test.txt' });
    const session = makeTransferSession();

    const result = await adapter.saveIncomingFile(file, session);

    expect(FileSystem.makeDirectoryAsync).toHaveBeenCalled();
    expect(FileSystem.copyAsync).toHaveBeenCalled();
    expect(result).toContain('Downloads/');
  });

  it('returns the file URI directly when save fails', async () => {
    const file = makeTransferFile({ uri: 'original-uri' });
    const session = makeTransferSession();

    (FileSystem.makeDirectoryAsync as jest.Mock).mockRejectedValue(new Error('FS error'));

    const result = await adapter.saveIncomingFile(file, session);

    expect(result).toBe('original-uri');
  });

  it('handles file with special characters in name', async () => {
    const file = makeTransferFile({ name: 'test file (1).txt', uri: 'file:///tmp/test.txt' });
    const session = makeTransferSession();

    const result = await adapter.saveIncomingFile(file, session);

    expect(FileSystem.copyAsync).toHaveBeenCalled();
    expect(result).toContain('Downloads/');
  });

  it('handles empty URI gracefully', async () => {
    const file = makeTransferFile({ uri: '' });
    const session = makeTransferSession();

    const result = await adapter.saveIncomingFile(file, session);

    // Should still attempt to save or return original
    expect(result).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// StorageService
// ---------------------------------------------------------------------------
describe('StorageService', () => {
  describe('with adapter', () => {
    let adapter: DesktopStorageAdapter;
    let service: StorageService;

    beforeEach(() => {
      jest.clearAllMocks();
      adapter = new DesktopStorageAdapter();
      service = new StorageService(adapter);
    });

    it('forwards pickFiles() to adapter', async () => {
      const pickSpy = jest.spyOn(adapter, 'pickFiles').mockResolvedValue([
        { id: 'f1', name: 'test.txt', size: 100, mimeType: 'text/plain', uri: 'uri' },
      ] as any);

      const files = await service.pickFiles();

      expect(pickSpy).toHaveBeenCalled();
      expect(files).toHaveLength(1);
      expect(files[0].name).toBe('test.txt');

      pickSpy.mockRestore();
    });

    it('forwards saveIncomingFile() to adapter', async () => {
      const saveSpy = jest.spyOn(adapter, 'saveIncomingFile').mockResolvedValue('saved-uri');
      const file = makeTransferFile();
      const session = makeTransferSession();

      const result = await service.saveIncomingFile(file, session);

      expect(saveSpy).toHaveBeenCalledWith(file, session);
      expect(result).toBe('saved-uri');

      saveSpy.mockRestore();
    });

    it('forwards listHistory() to adapter', async () => {
      const historySpy = jest.spyOn(adapter, 'listHistory').mockResolvedValue([
        makeTransferSession(),
      ]);

      const history = await service.listHistory();

      expect(historySpy).toHaveBeenCalled();
      expect(history).toHaveLength(1);

      historySpy.mockRestore();
    });
  });

  describe('without adapter', () => {
    let service: StorageService;

    beforeEach(() => {
      service = new StorageService();
    });

    it('returns empty array from pickFiles()', async () => {
      const files = await service.pickFiles();
      expect(files).toEqual([]);
    });

    it('returns file.uri from saveIncomingFile()', async () => {
      const file = makeTransferFile({ uri: 'original-uri' });
      const session = makeTransferSession();
      const result = await service.saveIncomingFile(file, session);
      expect(result).toBe('original-uri');
    });

    it('returns empty array from listHistory()', async () => {
      const history = await service.listHistory();
      expect(history).toEqual([]);
    });
  });
});
