/**
 * Platform Tests - macOS / Desktop Focus
 *
 * Covers getCurrentPlatform(), getDeviceId() caching, isDesktop(),
 * and platformCapabilities.
 */

import { Platform } from 'react-native';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------
jest.mock('react-native', () => ({
  Platform: { OS: 'macos' },
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
}));

jest.mock('expo-device', () => ({
  deviceName: 'My MacBook Pro',
}));

jest.mock('expo-application', () => ({
  getAndroidId: jest.fn(),
  getIosIdForVendorAsync: jest.fn(),
}));

// ---------------------------------------------------------------------------
// Imports (after mocks)
// ---------------------------------------------------------------------------
import { getCurrentPlatform, isDesktop, platformCapabilities } from '../index';
import { getDeviceId, getDeviceName } from '../DeviceId';
import * as SecureStore from 'expo-secure-store';

// Since we can't easily clear the module-level cachedDeviceId between tests
// (jest.resetModules has issues with hoisted mocks), we'll test the
// observable behavior instead.

// ---------------------------------------------------------------------------
// getCurrentPlatform()
// ---------------------------------------------------------------------------
describe('getCurrentPlatform()', () => {
  const originalPlatformOS = Platform.OS;

  afterEach(() => {
    (Platform as any).OS = originalPlatformOS;
  });

  it('returns "macos" when Platform.OS is "macos"', () => {
    (Platform as any).OS = 'macos';
    expect(getCurrentPlatform()).toBe('macos');
  });

  it('returns "ios" when Platform.OS is "ios"', () => {
    (Platform as any).OS = 'ios';
    expect(getCurrentPlatform()).toBe('ios');
  });

  it('returns "android" when Platform.OS is "android"', () => {
    (Platform as any).OS = 'android';
    expect(getCurrentPlatform()).toBe('android');
  });

  it('returns "android" for web (default fallback)', () => {
    (Platform as any).OS = 'web';
    expect(getCurrentPlatform()).toBe('android');
  });

  it('returns "windows" for unknown platforms', () => {
    (Platform as any).OS = 'windows';
    expect(getCurrentPlatform()).toBe('windows');
  });
});

// ---------------------------------------------------------------------------
// getDeviceId() - basic behavior
// ---------------------------------------------------------------------------
describe('getDeviceId()', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('returns a string ID', async () => {
    const id = await getDeviceId();
    expect(typeof id).toBe('string');
    expect(id.length).toBeGreaterThan(0);
  });

  it('returns a string starting with "device-"', async () => {
    const id = await getDeviceId();
    expect(id).toMatch(/^device-/);
  });

  it('returns the same value on subsequent calls (caching)', async () => {
    const id1 = await getDeviceId();
    const id2 = await getDeviceId();
    expect(id1).toBe(id2);
  });

  it('stores generated ID in SecureStore when on non-web platform', async () => {
    (Platform as any).OS = 'macos';

    // Reset module to clear cachedDeviceId
    jest.resetModules();
    const { getDeviceId: freshGetDeviceId } = require('../DeviceId');

    // The mock is already set up by jest.mock('expo-secure-store')
    // We need to get a reference to the mock AFTER require
    const mockSetItem = require('expo-secure-store').setItemAsync as jest.Mock;
    mockSetItem.mockResolvedValue(undefined);

    const id = await freshGetDeviceId();

    expect(mockSetItem).toHaveBeenCalled();
    const callArgs = mockSetItem.mock.calls[0];
    expect(callArgs[0]).toBe('local_send_device_id');
    expect(callArgs[1]).toBe(id);
  });

  it('retrieves existing ID from SecureStore if available', async () => {
    (Platform as any).OS = 'macos';

    // Reset module to clear cachedDeviceId
    jest.resetModules();
    const { getDeviceId: freshGetDeviceId } = require('../DeviceId');

    const mockGetItem = require('expo-secure-store').getItemAsync as jest.Mock;
    mockGetItem.mockResolvedValue('device-stored-id-123');

    const id = await freshGetDeviceId();

    expect(id).toBe('device-stored-id-123');
    expect(mockGetItem).toHaveBeenCalledWith('local_send_device_id');
  });

  it('generates new ID when SecureStore throws', async () => {
    (Platform as any).OS = 'macos';

    jest.resetModules();
    const { getDeviceId: freshGetDeviceId } = require('../DeviceId');

    const mockGetItem = require('expo-secure-store').getItemAsync as jest.Mock;
    mockGetItem.mockRejectedValue(new Error('SecureStore not available'));

    const id = await freshGetDeviceId();

    expect(id).toMatch(/^device-/);
  });

  it('generates ID with sufficient length', async () => {
    jest.resetModules();
    const { getDeviceId: freshGetDeviceId } = require('../DeviceId');

    const mockGetItem = require('expo-secure-store').getItemAsync as jest.Mock;
    mockGetItem.mockResolvedValue(null);

    const id = await freshGetDeviceId();

    expect(id.length).toBeGreaterThan(10);
  });
});

// ---------------------------------------------------------------------------
// getDeviceName()
// ---------------------------------------------------------------------------
describe('getDeviceName()', () => {
  it('returns the device name from expo-device', () => {
    expect(getDeviceName()).toBe('My MacBook Pro');
  });

  it('returns "Unknown Device" when deviceName is null', () => {
    jest.resetModules();
    jest.mock('expo-device', () => ({ deviceName: null }), { virtual: true });

    // Re-import after mock change
    const { getDeviceName: freshGetDeviceName } = require('../DeviceId');
    expect(freshGetDeviceName()).toBe('Unknown Device');
  });
});

// ---------------------------------------------------------------------------
// isDesktop()
// ---------------------------------------------------------------------------
describe('isDesktop()', () => {
  it('returns true for macos', () => {
    expect(isDesktop('macos')).toBe(true);
  });

  it('returns true for windows', () => {
    expect(isDesktop('windows')).toBe(true);
  });

  it('returns false for android', () => {
    expect(isDesktop('android')).toBe(false);
  });

  it('returns false for ios', () => {
    expect(isDesktop('ios')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// platformCapabilities
// ---------------------------------------------------------------------------
describe('platformCapabilities', () => {
  it('macos can host LAN service and uses desktop-file-picker', () => {
    expect(platformCapabilities.macos.canHostLanService).toBe(true);
    expect(platformCapabilities.macos.filePickerMode).toBe('desktop-file-picker');
  });

  it('windows can host LAN service and uses desktop-file-picker', () => {
    expect(platformCapabilities.windows.canHostLanService).toBe(true);
    expect(platformCapabilities.windows.filePickerMode).toBe('desktop-file-picker');
  });

  it('android can host LAN service and uses document-picker', () => {
    expect(platformCapabilities.android.canHostLanService).toBe(true);
    expect(platformCapabilities.android.filePickerMode).toBe('document-picker');
  });

  it('ios cannot host LAN service and uses document-picker', () => {
    expect(platformCapabilities.ios.canHostLanService).toBe(false);
    expect(platformCapabilities.ios.filePickerMode).toBe('document-picker');
  });

  it('has all four platform entries', () => {
    const platforms = Object.keys(platformCapabilities);
    expect(platforms).toHaveLength(4);
    expect(platforms).toContain('ios');
    expect(platforms).toContain('android');
    expect(platforms).toContain('windows');
    expect(platforms).toContain('macos');
  });
});
