import { Platform } from 'react-native';
import type { Platform as PlatformType } from '@/types';

type AppPlatform = PlatformType;

let _platformLogged = false;

export function getCurrentPlatform(): AppPlatform {
  let result: AppPlatform;
  if (Platform.OS === 'ios') result = 'ios';
  else if (Platform.OS === 'android') result = 'android';
  else if (Platform.OS === 'macos') result = 'macos';
  else if (Platform.OS === 'web') result = 'android'; // web fallback to android for compatibility
  else result = 'windows';

  if (!_platformLogged) {
    console.log('[Business] 平台检测 → 完成 (platform=%s)', result);
    _platformLogged = true;
  }
  return result;
}

export const platformCapabilities: { [K in AppPlatform]?: { canHostLanService: boolean; filePickerMode: string } } = {
  ios: { canHostLanService: false, filePickerMode: 'document-picker' },
  android: { canHostLanService: true, filePickerMode: 'document-picker' },
  windows: { canHostLanService: true, filePickerMode: 'desktop-file-picker' },
  macos: { canHostLanService: true, filePickerMode: 'desktop-file-picker' },
};

export function isDesktop(platform: AppPlatform): boolean {
  return platform === 'windows' || platform === 'macos' || platform === 'linux';
}
