/**
 * Platform-specific permission implementations
 *
 * This module isolates platform-specific code at the lowest level.
 * Upper layers should use the abstracted APIs from this module.
 */

// Re-export permission types
export type { PermissionType, PermissionStatus, PermissionConfig } from '../permissions';

import { Platform } from 'react-native';

// ============================================
// Platform Detection
// ============================================

export const isAndroid = Platform.OS === 'android';
export const isIOS = Platform.OS === 'ios';
export const isMobile = isAndroid || isIOS;
export const isDesktop = !isMobile;

// ============================================
// Android Permissions (stub for non-Android)
// ============================================

/**
 * Check if permission is granted (Android)
 * On non-Android platforms, always returns true
 */
export async function checkPermission(_permission: string): Promise<boolean> {
  // PermissionsAndroid only exists on Android
  // On other platforms, always return granted
  return true;
}

/**
 * Request permission (Android)
 * On non-Android platforms, always returns granted
 */
export async function requestPermission(
  _permission: string,
  _options?: { title?: string; message?: string; buttonPositive?: string; buttonNegative?: string }
): Promise<boolean> {
  // PermissionsAndroid only exists on Android
  // On other platforms, always return granted
  return true;
}

/**
 * Request multiple permissions (Android)
 */
export async function requestMultiplePermissions(
  permissions: string[]
): Promise<Record<string, boolean>> {
  // On non-Android platforms, all permissions are granted
  return permissions.reduce((acc, p) => ({ ...acc, [p]: true }), {});
}

/**
 * Check if should show rationale (Android)
 */
export async function shouldShowRationale(_permission: string): Promise<boolean> {
  // Not applicable on non-Android platforms
  return false;
}

// ============================================
// Common Permission Constants
// ============================================

export const LOCATION_PERMISSIONS: string[] = isAndroid
  ? [
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_COARSE_LOCATION',
    ]
  : [];

export const STORAGE_PERMISSIONS: string[] = isAndroid
  ? [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ]
  : [];

export const MEDIA_PERMISSIONS: string[] = isAndroid
  ? [
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.READ_MEDIA_AUDIO',
    ]
  : [];

export const LOCAL_NETWORK_PERMISSION: string = isAndroid
  ? 'android.permission.NEARBY_WIFI_DEVICES'
  : '';

export const NOTIFICATION_PERMISSION: string = isAndroid
  ? 'android.permission.POST_NOTIFICATIONS'
  : '';