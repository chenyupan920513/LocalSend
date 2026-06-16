import { useState, useEffect, useCallback } from 'react';
import { isAndroid, checkPermission } from '@/lib/platform';

/**
 * 权限类型定义
 */
export interface PermissionState {
  internet: boolean;
  networkState: boolean;
  wifiState: boolean;
  location: boolean;
  storageRead: boolean;
  storageWrite: boolean;
  mediaImages: boolean;
  mediaVideo: boolean;
  mediaAudio: boolean;
  localNetwork: boolean;
  notifications: boolean;
  allGranted: boolean;
  essentialGranted: boolean;
}

export interface UsePermissionsReturn {
  permissions: PermissionState;
  loading: boolean;
  requestAll: () => Promise<boolean>;
  requestEssential: () => Promise<boolean>;
  requestLocation: () => Promise<boolean>;
  requestStorage: () => Promise<boolean>;
  requestMedia: () => Promise<boolean>;
  requestLocalNetwork: () => Promise<boolean>;
  requestNotifications: () => Promise<boolean>;
  checkAll: () => Promise<void>;
  deniedPermissions: string[];
  shouldShowRationale: Record<string, boolean>;
}

/**
 * 创建默认的已授权权限状态（非 Android 平台）
 */
function createDefaultPermissionsState(): PermissionState {
  return {
    internet: true,
    networkState: true,
    wifiState: true,
    location: true,
    storageRead: true,
    storageWrite: true,
    mediaImages: true,
    mediaVideo: true,
    mediaAudio: true,
    localNetwork: true,
    notifications: true,
    allGranted: true,
    essentialGranted: true,
  };
}

/**
 * 非 Android 平台的空实现 Hook
 */
function usePermissionsDesktop(): UsePermissionsReturn {
  const [permissions] = useState<PermissionState>(createDefaultPermissionsState());

  const requestAll = useCallback(async () => true, []);
  const requestEssential = useCallback(async () => true, []);
  const requestLocation = useCallback(async () => true, []);
  const requestStorage = useCallback(async () => true, []);
  const requestMedia = useCallback(async () => true, []);
  const requestLocalNetwork = useCallback(async () => true, []);
  const requestNotifications = useCallback(async () => true, []);
  const checkAll = useCallback(async () => {}, []);

  return {
    permissions,
    loading: false,
    requestAll,
    requestEssential,
    requestLocation,
    requestStorage,
    requestMedia,
    requestLocalNetwork,
    requestNotifications,
    checkAll,
    deniedPermissions: [],
    shouldShowRationale: {},
  };
}

/**
 * Android 平台权限 Hook
 */
function usePermissionsAndroid(): UsePermissionsReturn {
  const [permissions, setPermissions] = useState<PermissionState>({
    internet: true,
    networkState: true,
    wifiState: true,
    location: false,
    storageRead: false,
    storageWrite: false,
    mediaImages: false,
    mediaVideo: false,
    mediaAudio: false,
    localNetwork: false,
    notifications: false,
    allGranted: false,
    essentialGranted: false,
  });

  const [loading, setLoading] = useState(false);
  const [deniedPermissions, setDeniedPermissions] = useState<string[]>([]);
  const [shouldShowRationale, setShouldShowRationale] = useState<Record<string, boolean>>({});

  // Android 权限常量 - 使用平台抽象模块
  const getLocationPermissions = (): string[] => [
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.ACCESS_COARSE_LOCATION',
  ];

  const getStoragePermissions = (): string[] => {
    const version = Platform.Version as number;
    if (version <= 29) {
      return [
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
      ];
    }
    return ['android.permission.READ_EXTERNAL_STORAGE'];
  };

  const getMediaPermissions = (): string[] => {
    const version = Platform.Version as number;
    if (version >= 33) {
      return [
        'android.permission.READ_MEDIA_IMAGES',
        'android.permission.READ_MEDIA_VIDEO',
        'android.permission.READ_MEDIA_AUDIO',
      ];
    }
    return [];
  };

  const checkSinglePermission = useCallback(async (permission: string): Promise<boolean> => {
    return checkPermission(permission);
  }, []);

  const checkMultiplePermissions = useCallback(async (permissions: string[]): Promise<Record<string, boolean>> => {
    const results: Record<string, boolean> = {};
    for (const perm of permissions) {
      results[perm] = await checkPermission(perm);
    }
    return results;
  }, []);

  const checkRationale = useCallback(async (permission: string): Promise<boolean> => {
    return shouldShowRationale(permission);
  }, []);

  const checkAll = useCallback(async () => {
    const locationGranted = await checkSinglePermission('android.permission.ACCESS_FINE_LOCATION');
    const storageReadGranted = await checkSinglePermission('android.permission.READ_EXTERNAL_STORAGE');

    const platformVersion = Platform.Version as number;
    const storageWriteGranted = platformVersion <= 29
      ? await checkSinglePermission('android.permission.WRITE_EXTERNAL_STORAGE')
      : true;

    const mediaImagesGranted = platformVersion >= 33
      ? await checkSinglePermission('android.permission.READ_MEDIA_IMAGES')
      : storageReadGranted;

    const mediaVideoGranted = platformVersion >= 33
      ? await checkSinglePermission('android.permission.READ_MEDIA_VIDEO')
      : storageReadGranted;

    const mediaAudioGranted = platformVersion >= 33
      ? await checkSinglePermission('android.permission.READ_MEDIA_AUDIO')
      : storageReadGranted;

    const localNetworkGranted = platformVersion >= 31
      ? await checkSinglePermission('android.permission.NEARBY_WIFI_DEVICES')
      : true;

    const notificationsGranted = platformVersion >= 33
      ? await checkSinglePermission('android.permission.POST_NOTIFICATIONS')
      : true;

    const rationales: Record<string, boolean> = {};
    if (!locationGranted) {
      rationales.location = await checkRationale('android.permission.ACCESS_FINE_LOCATION');
    }
    if (!storageReadGranted) {
      rationales.storage = await checkRationale('android.permission.READ_EXTERNAL_STORAGE');
    }
    setShouldShowRationale(rationales);

    const denied: string[] = [];
    if (!locationGranted) denied.push('location');
    if (!storageReadGranted) denied.push('storage');
    if (!localNetworkGranted) denied.push('localNetwork');
    if (!notificationsGranted) denied.push('notifications');
    setDeniedPermissions(denied);

    const essentialGranted = locationGranted && storageReadGranted;
    const allGranted =
      locationGranted &&
      storageReadGranted &&
      storageWriteGranted &&
      localNetworkGranted &&
      notificationsGranted;

    setPermissions({
      internet: true,
      networkState: true,
      wifiState: true,
      location: locationGranted,
      storageRead: storageReadGranted,
      storageWrite: storageWriteGranted,
      mediaImages: mediaImagesGranted,
      mediaVideo: mediaVideoGranted,
      mediaAudio: mediaAudioGranted,
      localNetwork: localNetworkGranted,
      notifications: notificationsGranted,
      allGranted,
      essentialGranted,
    });
  }, [checkSinglePermission, checkRationale]);

  useEffect(() => {
    checkAll();
  }, [checkAll]);

  const requestLocation = useCallback(async (): Promise<boolean> => {
    try {
      const results = await checkMultiplePermissions(getLocationPermissions());
      const granted =
        results['android.permission.ACCESS_FINE_LOCATION'] ||
        results['android.permission.ACCESS_COARSE_LOCATION'];

      setPermissions((prev) => ({
        ...prev,
        location: granted,
        essentialGranted: granted && prev.storageRead,
        allGranted: granted && prev.storageRead && prev.localNetwork && prev.notifications,
      }));

      if (!granted) {
        setDeniedPermissions((prev) =>
          prev.includes('location') ? prev : [...prev, 'location']
        );
      }

      return granted;
    } catch (error) {
      console.error('Failed to request location permission:', error);
      return false;
    }
  }, [checkMultiplePermissions]);

  const requestStorage = useCallback(async (): Promise<boolean> => {
    const platformVersion = Platform.Version as number;
    try {
      if (platformVersion <= 29) {
        const results = await checkMultiplePermissions(getStoragePermissions());
        const readGranted = results['android.permission.READ_EXTERNAL_STORAGE'];
        const writeGranted = results['android.permission.WRITE_EXTERNAL_STORAGE'];

        setPermissions((prev) => ({
          ...prev,
          storageRead: readGranted,
          storageWrite: writeGranted,
          essentialGranted: prev.location && readGranted,
          allGranted:
            prev.location && readGranted && writeGranted && prev.localNetwork && prev.notifications,
        }));

        return readGranted && writeGranted;
      }

      const granted = await checkPermission('android.permission.READ_EXTERNAL_STORAGE');

      setPermissions((prev) => ({
        ...prev,
        storageRead: granted,
        storageWrite: true,
        essentialGranted: prev.location && granted,
        allGranted: prev.location && granted && prev.localNetwork && prev.notifications,
      }));

      return granted;
    } catch (error) {
      console.error('Failed to request storage permission:', error);
      return false;
    }
  }, [checkMultiplePermissions]);

  const requestMedia = useCallback(async (): Promise<boolean> => {
    const platformVersion = Platform.Version as number;
    if (platformVersion < 33) {
      return requestStorage();
    }

    try {
      const results = await checkMultiplePermissions(getMediaPermissions());
      const imagesGranted = results['android.permission.READ_MEDIA_IMAGES'];
      const videoGranted = results['android.permission.READ_MEDIA_VIDEO'];
      const audioGranted = results['android.permission.READ_MEDIA_AUDIO'];

      setPermissions((prev) => ({
        ...prev,
        mediaImages: imagesGranted,
        mediaVideo: videoGranted,
        mediaAudio: audioGranted,
        storageRead: imagesGranted || videoGranted || audioGranted,
      }));

      return imagesGranted || videoGranted || audioGranted;
    } catch (error) {
      console.error('Failed to request media permissions:', error);
      return false;
    }
  }, [requestStorage, checkMultiplePermissions]);

  const requestLocalNetwork = useCallback(async (): Promise<boolean> => {
    const platformVersion = Platform.Version as number;
    if (platformVersion < 31) {
      setPermissions((prev) => ({ ...prev, localNetwork: true }));
      return true;
    }

    try {
      const granted = await checkPermission('android.permission.NEARBY_WIFI_DEVICES');

      setPermissions((prev) => ({
        ...prev,
        localNetwork: granted,
        allGranted:
          prev.location && prev.storageRead && granted && prev.notifications,
      }));

      return granted;
    } catch (error) {
      console.error('Failed to request local network permission:', error);
      return false;
    }
  }, []);

  const requestNotifications = useCallback(async (): Promise<boolean> => {
    const platformVersion = Platform.Version as number;
    if (platformVersion < 33) {
      setPermissions((prev) => ({ ...prev, notifications: true }));
      return true;
    }

    try {
      const granted = await checkPermission('android.permission.POST_NOTIFICATIONS');

      setPermissions((prev) => ({
        ...prev,
        notifications: granted,
        allGranted:
          prev.location && prev.storageRead && prev.localNetwork && granted,
      }));

      return granted;
    } catch (error) {
      console.error('Failed to request notification permission:', error);
      return false;
    }
  }, []);

  const requestEssential = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    try {
      const locationGranted = await requestLocation();
      const storageGranted = await requestStorage();

      if (!locationGranted || !storageGranted) {
        console.warn('Essential permissions denied:', { locationGranted, storageGranted });
      }

      return locationGranted && storageGranted;
    } finally {
      setLoading(false);
    }
  }, [requestLocation, requestStorage]);

  const requestAll = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    try {
      const results = await Promise.all([
        requestLocation(),
        requestStorage(),
        requestLocalNetwork(),
        requestNotifications(),
        requestMedia(),
      ]);

      const allGranted = results.every((r) => r);
      return allGranted;
    } finally {
      setLoading(false);
    }
  }, [requestLocation, requestStorage, requestLocalNetwork, requestNotifications, requestMedia]);

  return {
    permissions,
    loading,
    requestAll,
    requestEssential,
    requestLocation,
    requestStorage,
    requestMedia,
    requestLocalNetwork,
    requestNotifications,
    checkAll,
    deniedPermissions,
    shouldShowRationale,
  };
}

/**
 * 权限管理 Hook
 *
 * - Android: 实现完整的运行时权限检查和请求
 * - 其他平台 (iOS/macOS/Windows): 返回已授权状态，无需运行时权限
 */
export function usePermissions(): UsePermissionsReturn {
  if (!isAndroid) {
    return usePermissionsDesktop();
  }
  return usePermissionsAndroid();
}

export default usePermissions;