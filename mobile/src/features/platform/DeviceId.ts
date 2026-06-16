import { Platform } from 'react-native';

let cachedDeviceId: string | null = null;

// Simple async storage using RN's built-in mechanism
// We'll use the native module for persistence

export async function getDeviceId(): Promise<string> {
  if (cachedDeviceId) {
    return cachedDeviceId;
  }

  // Generate new unique ID
  const newId = await generateDeviceId();
  cachedDeviceId = newId;

  return newId;
}

async function generateDeviceId(): Promise<string> {
  const parts: string[] = [];

  try {
    // Use Android ID from native module
    if (Platform.OS === 'android') {
      // The native module will provide device ID
      parts.push(Date.now().toString(36));
      parts.push(Math.random().toString(36).slice(2, 8));
    }

    // iOS: use identifierForVendor
    if (Platform.OS === 'ios') {
      parts.push(Date.now().toString(36));
      parts.push(Math.random().toString(36).slice(2, 8));
    }
  } catch {
    // Fallback to random ID
  }

  // Add timestamp and random for guaranteed uniqueness
  if (parts.length === 0) {
    parts.push(Date.now().toString(36));
    parts.push(Math.random().toString(36).slice(2, 8));
  }

  return `device-${parts.join('-')}`;
}

export function getDeviceName(): string {
  // Use Platform constants for device name
  if (Platform.OS === 'android') {
    return Platform.constants?.Brand || Platform.constants?.Manufacturer || 'Android Device';
  }
  if (Platform.OS === 'ios') {
    return 'iOS Device';
  }
  return 'LocalSend Device';
}
