/**
 * 权限工具模块
 * 提供权限相关的工具函数和常量
 * 注意：Android 特定权限逻辑已移至 lib/platform/permissions.ts
 */

import { Platform, Alert, Linking } from 'react-native';
import { isAndroid, checkPermission, shouldShowRationale } from '@/lib/platform';
import Constants from 'expo-constants';

/**
 * 权限类型
 */
export type PermissionType =
  | 'location'
  | 'storage'
  | 'media'
  | 'localNetwork'
  | 'notifications'
  | 'camera'
  | 'microphone';

/**
 * 权限状态
 */
export interface PermissionStatus {
  granted: boolean;
  denied: boolean;
  neverAskAgain: boolean;
  shouldShowRationale: boolean;
}

/**
 * 权限配置
 */
export interface PermissionConfig {
  title: string;
  message: string;
  required: boolean;
  iosUsageDescription?: string;
}

/**
 * 权限配置映射
 */
export const PERMISSION_CONFIGS: Record<PermissionType, PermissionConfig> = {
  location: {
    title: '位置权限',
    message: 'LocalSend 需要位置权限来发现局域网内的其他设备。我们不会收集或上传您的位置信息。',
    required: true,
    iosUsageDescription: 'NSLocationWhenInUseUsageDescription',
  },
  storage: {
    title: '存储权限',
    message: 'LocalSend 需要存储权限来读取和保存文件。',
    required: true,
    iosUsageDescription: 'NSPhotoLibraryUsageDescription',
  },
  media: {
    title: '媒体权限',
    message: 'LocalSend 需要访问您的照片、视频和音频文件来进行传输。',
    required: false,
    iosUsageDescription: 'NSPhotoLibraryUsageDescription',
  },
  localNetwork: {
    title: '本地网络权限',
    message: 'LocalSend 需要访问本地网络来发现和连接其他设备。',
    required: true,
    iosUsageDescription: 'NSLocalNetworkUsageDescription',
  },
  notifications: {
    title: '通知权限',
    message: 'LocalSend 需要通知权限来显示传输进度和完成状态。',
    required: false,
    iosUsageDescription: 'NSUserNotificationUsageDescription',
  },
  camera: {
    title: '相机权限',
    message: 'LocalSend 需要访问相机来扫描二维码以快速连接设备。',
    required: false,
    iosUsageDescription: 'NSCameraUsageDescription',
  },
  microphone: {
    title: '麦克风权限',
    message: 'LocalSend 需要访问麦克风来录制和发送音频文件。',
    required: false,
    iosUsageDescription: 'NSMicrophoneUsageDescription',
  },
};

/**
 * 必需的权限列表
 */
export const REQUIRED_PERMISSIONS: PermissionType[] = Object.entries(PERMISSION_CONFIGS)
  .filter(([, config]) => config.required)
  .map(([type]) => type as PermissionType);

/**
 * 可选的权限列表
 */
export const OPTIONAL_PERMISSIONS: PermissionType[] = Object.entries(PERMISSION_CONFIGS)
  .filter(([, config]) => !config.required)
  .map(([type]) => type as PermissionType);

/**
 * 检查权限是否被永久拒绝（选择不再询问）
 */
export async function isPermissionPermanentlyDenied(permission: string): Promise<boolean> {
  if (!isAndroid) return false;

  try {
    const result = await checkPermission(permission);
    if (result) return false;

    const shouldShow = await shouldShowRationale(permission);
    return !shouldShow;
  } catch (error) {
    console.error('Failed to check permission status:', error);
    return false;
  }
}

/**
 * 打开应用设置页面
 */
export async function openAppSettings(): Promise<void> {
  try {
    if (Platform.OS === 'ios') {
      await Linking.openURL('app-settings:');
    } else {
      await Linking.openSettings();
    }
  } catch (error) {
    console.error('Failed to open app settings:', error);
    Alert.alert('错误', '无法打开设置页面，请手动前往系统设置');
  }
}

/**
 * 显示权限被拒绝的提示
 */
export function showPermissionDeniedAlert(
  permissionType: PermissionType,
  onRetry?: () => void
): void {
  const config = PERMISSION_CONFIGS[permissionType];

  Alert.alert(
    `${config.title}被拒绝`,
    `${config.message}\n\n${config.required ? '此权限是必需的，应用功能可能受限。' : '此权限是可选的，但建议授予以获得最佳体验。'}`,
    [
      {
        text: '取消',
        style: 'cancel',
      },
      {
        text: '前往设置',
        onPress: openAppSettings,
      },
      ...(onRetry
        ? [
            {
              text: '重试',
              onPress: onRetry,
            },
          ]
        : []),
    ],
    { cancelable: true }
  );
}

/**
 * 显示权限引导提示（首次请求前）
 */
export function showPermissionRationale(
  permissionType: PermissionType,
  onConfirm: () => void,
  onCancel?: () => void
): void {
  const config = PERMISSION_CONFIGS[permissionType];

  Alert.alert(
    `需要${config.title}`,
    config.message,
    [
      {
        text: '稍后再说',
        onPress: onCancel,
        style: 'cancel',
      },
      {
        text: '允许',
        onPress: onConfirm,
      },
    ],
    { cancelable: false }
  );
}

/**
 * 批量检查权限状态
 */
export async function checkMultiplePermissions(
  permissions: PermissionType[]
): Promise<Record<PermissionType, boolean>> {
  // 这个函数需要与 usePermissions hook 配合使用
  // 这里提供一个简化版本
  const results: Partial<Record<PermissionType, boolean>> = {};

  for (const permission of permissions) {
    // 默认为 true，实际实现需要从 usePermissions 获取
    results[permission] = true;
  }

  return results as Record<PermissionType, boolean>;
}

/**
 * 获取权限被拒绝的友好提示
 */
export function getPermissionDeniedMessage(permissionType: PermissionType): string {
  const config = PERMISSION_CONFIGS[permissionType];
  return `${config.title}被拒绝。${config.required ? '应用功能可能受限。' : '部分功能可能无法正常使用。'}`;
}

/**
 * 验证应用是否有权限访问本地网络
 * iOS 14+ 需要 NSLocalNetworkUsageDescription
 */
export function validateLocalNetworkPermission(): boolean {
  if (Platform.OS !== 'ios') return true;

  const infoPlist = Constants.expoConfig?.ios?.infoPlist;
  if (!infoPlist) {
    console.warn('Info.plist 配置未找到');
    return false;
  }

  const hasDescription = 'NSLocalNetworkUsageDescription' in infoPlist;
  const hasBonjourServices =
    'NSBonjourServices' in infoPlist &&
    Array.isArray(infoPlist.NSBonjourServices) &&
    infoPlist.NSBonjourServices.length > 0;

  if (!hasDescription) {
    console.warn('警告: NSLocalNetworkUsageDescription 未在 Info.plist 中配置');
  }
  if (!hasBonjourServices) {
    console.warn('警告: NSBonjourServices 未在 Info.plist 中配置');
  }

  return hasDescription && hasBonjourServices;
}

/**
 * 验证 iOS 权限配置
 */
export function validateiOSPermissions(): { valid: boolean; missing: string[] } {
  if (Platform.OS !== 'ios') return { valid: true, missing: [] };

  const infoPlist = Constants.expoConfig?.ios?.infoPlist;
  const missing: string[] = [];

  if (!infoPlist) {
    return { valid: false, missing: ['Info.plist not found'] };
  }

  // 检查必需的权限描述
  const requiredDescriptions = [
    'NSLocalNetworkUsageDescription',
    'NSPhotoLibraryUsageDescription',
    'NSLocationWhenInUseUsageDescription',
  ];

  for (const description of requiredDescriptions) {
    if (!(description in infoPlist)) {
      missing.push(description);
    }
  }

  // 检查 Bonjour 服务
  if (!infoPlist.NSBonjourServices || !Array.isArray(infoPlist.NSBonjourServices)) {
    missing.push('NSBonjourServices');
  }

  return { valid: missing.length === 0, missing };
}

/**
 * 验证 Android 权限配置
 */
export function validateAndroidPermissions(): { valid: boolean; missing: string[] } {
  if (Platform.OS !== 'android') return { valid: true, missing: [] };

  // Android 权限在 AndroidManifest.xml 中声明
  // 实际验证需要在原生代码中完成
  return { valid: true, missing: [] };
}

/**
 * 权限工具类
 */
export class PermissionManager {
  private deniedPermissions: Set<PermissionType> = new Set();

  /**
   * 记录被拒绝的权限
   */
  markDenied(permission: PermissionType): void {
    this.deniedPermissions.add(permission);
  }

  /**
   * 检查权限是否被拒绝过
   */
  wasDenied(permission: PermissionType): boolean {
    return this.deniedPermissions.has(permission);
  }

  /**
   * 清除被拒绝的记录
   */
  clearDenied(): void {
    this.deniedPermissions.clear();
  }

  /**
   * 获取所有被拒绝的权限
   */
  getDeniedPermissions(): PermissionType[] {
    return Array.from(this.deniedPermissions);
  }

  /**
   * 检查是否有必需的权限被拒绝
   */
  hasRequiredDenied(): boolean {
    return REQUIRED_PERMISSIONS.some((p) => this.deniedPermissions.has(p));
  }
}

// 导出单例实例
export const permissionManager = new PermissionManager();

export default {
  PERMISSION_CONFIGS,
  REQUIRED_PERMISSIONS,
  OPTIONAL_PERMISSIONS,
  isPermissionPermanentlyDenied,
  openAppSettings,
  showPermissionDeniedAlert,
  showPermissionRationale,
  getPermissionDeniedMessage,
  validateLocalNetworkPermission,
  validateiOSPermissions,
  validateAndroidPermissions,
  permissionManager,
};
