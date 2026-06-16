/**
 * 权限请求组件
 * 用于在应用启动时请求必要的权限
 */

import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  Alert,
} from 'react-native';
import { usePermissions } from '@/hooks/usePermissions';
import {
  PermissionType,
  PERMISSION_CONFIGS,
  REQUIRED_PERMISSIONS,
  openAppSettings,
} from '@/lib/permissions';

interface PermissionRequestProps {
  visible: boolean;
  onComplete: (granted: boolean) => void;
  onSkip?: () => void;
}

interface PermissionItemProps {
  type: PermissionType;
  granted: boolean;
  loading: boolean;
  onRequest: () => void;
}

/**
 * 单个权限项组件
 */
const PermissionItem: React.FC<PermissionItemProps> = ({
  type,
  granted,
  loading,
  onRequest,
}) => {
  const config = PERMISSION_CONFIGS[type];

  return (
    <View className="flex-row items-center py-4 border-b border-gray-100">
      <View className="flex-1 mr-3">
        <Text className="text-body font-semibold mb-1">
          {config.title}
          {config.required && <Text className="text-red-500"> *</Text>}
        </Text>
        <Text className="text-caption text-gray-500 leading-[18px]">{config.message}</Text>
      </View>
      <TouchableOpacity
        className={`px-4 py-2 rounded-sm min-w-[80px] items-center ${
          loading
            ? 'bg-gray-300'
            : granted
              ? 'bg-green-500'
              : 'bg-blue-500'
        }`}
        onPress={onRequest}
        disabled={granted || loading}
      >
        <Text className="text-small-md text-white">{loading ? '请求中...' : granted ? '已授权' : '授权'}</Text>
      </TouchableOpacity>
    </View>
  );
};

/**
 * 权限请求模态框组件
 */
export const PermissionRequest: React.FC<PermissionRequestProps> = ({
  visible,
  onComplete,
  onSkip,
}) => {
  const {
    permissions,
    loading,
    requestLocation,
    requestStorage,
    requestMedia,
    requestLocalNetwork,
    requestNotifications,
    checkAll,
  } = usePermissions();

  const [requestingPermission, setRequestingPermission] = useState<PermissionType | null>(null);

  // 刷新权限状态
  useEffect(() => {
    if (visible) {
      checkAll();
    }
  }, [visible, checkAll]);

  // 处理单个权限请求
  const handleRequestPermission = useCallback(
    async (type: PermissionType) => {
      setRequestingPermission(type);
      try {
        let granted = false;
        switch (type) {
          case 'location':
            granted = await requestLocation();
            break;
          case 'storage':
            granted = await requestStorage();
            break;
          case 'media':
            granted = await requestMedia();
            break;
          case 'localNetwork':
            granted = await requestLocalNetwork();
            break;
          case 'notifications':
            granted = await requestNotifications();
            break;
          default:
            break;
        }

        if (!granted) {
          const config = PERMISSION_CONFIGS[type];
          Alert.alert(
            '权限被拒绝',
            `${config.title}被拒绝。${config.required ? '应用功能可能受限。' : ''}您可以稍后在设置中开启。`,
            [
              { text: '知道了', style: 'default' },
              { text: '前往设置', onPress: openAppSettings },
            ]
          );
        }
      } finally {
        setRequestingPermission(null);
      }
    },
    [requestLocation, requestStorage, requestMedia, requestLocalNetwork, requestNotifications]
  );

  // 请求所有必需权限
  const handleRequestAll = useCallback(async () => {
    for (const permission of REQUIRED_PERMISSIONS) {
      await handleRequestPermission(permission);
    }

    // 检查是否所有必需权限都已获得
    const allRequiredGranted = REQUIRED_PERMISSIONS.every((p) => {
      switch (p) {
        case 'location':
          return permissions.location;
        case 'storage':
          return permissions.storageRead;
        case 'localNetwork':
          return permissions.localNetwork;
        default:
          return true;
      }
    });

    if (allRequiredGranted) {
      onComplete(true);
    } else {
      Alert.alert(
        '必需权限未授权',
        '部分必需权限未获得授权，应用功能可能受限。您确定要继续吗？',
        [
          { text: '继续', onPress: () => onComplete(false), style: 'default' },
          { text: '请求权限', style: 'cancel' },
        ]
      );
    }
  }, [permissions, handleRequestPermission, onComplete]);

  // 检查特定权限的状态
  const isPermissionGranted = useCallback(
    (type: PermissionType): boolean => {
      switch (type) {
        case 'location':
          return permissions.location;
        case 'storage':
          return permissions.storageRead;
        case 'media':
          return permissions.mediaImages || permissions.mediaVideo || permissions.mediaAudio;
        case 'localNetwork':
          return permissions.localNetwork;
        case 'notifications':
          return permissions.notifications;
        case 'camera':
          return true; // 相机权限单独处理
        case 'microphone':
          return true; // 麦克风权限单独处理
        default:
          return false;
      }
    },
    [permissions]
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => onComplete(false)}
    >
      <View className="flex-1 bg-black/50 justify-end">
        <View className="bg-white rounded-t-[20px] max-h-[80%]">
          <View className="p-5 border-b border-gray-100">
            <Text className="text-title font-bold text-center mb-2">权限请求</Text>
            <Text className="text-small text-gray-500 text-center leading-5">
              LocalSend 需要以下权限才能正常工作。带 * 号的为必需权限。
            </Text>
          </View>

          <ScrollView className="px-5 max-h-[400px]" showsVerticalScrollIndicator={false}>
            <PermissionItem
              type="location"
              granted={isPermissionGranted('location')}
              loading={requestingPermission === 'location'}
              onRequest={() => handleRequestPermission('location')}
            />
            <PermissionItem
              type="storage"
              granted={isPermissionGranted('storage')}
              loading={requestingPermission === 'storage'}
              onRequest={() => handleRequestPermission('storage')}
            />
            <PermissionItem
              type="localNetwork"
              granted={isPermissionGranted('localNetwork')}
              loading={requestingPermission === 'localNetwork'}
              onRequest={() => handleRequestPermission('localNetwork')}
            />
            <PermissionItem
              type="media"
              granted={isPermissionGranted('media')}
              loading={requestingPermission === 'media'}
              onRequest={() => handleRequestPermission('media')}
            />
            <PermissionItem
              type="notifications"
              granted={isPermissionGranted('notifications')}
              loading={requestingPermission === 'notifications'}
              onRequest={() => handleRequestPermission('notifications')}
            />
          </ScrollView>

          <View className="p-5 border-t border-gray-100 gap-3">
            <TouchableOpacity
              className="py-3.5 rounded-[10px] items-center bg-blue-500"
              onPress={handleRequestAll}
              disabled={loading}
            >
              <Text className="text-body-md text-white">
                {loading ? '处理中...' : '授权必需权限'}
              </Text>
            </TouchableOpacity>

            {onSkip && (
              <TouchableOpacity className="py-3 items-center" onPress={onSkip} disabled={loading}>
                <Text className="text-small text-gray-500">跳过</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
};

export default PermissionRequest;
