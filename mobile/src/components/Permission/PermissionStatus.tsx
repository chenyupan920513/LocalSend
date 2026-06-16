/**
 * 权限状态指示器组件
 * 用于显示当前权限状态
 */

import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { usePermissions } from '@/hooks/usePermissions';
import { openAppSettings } from '@/lib/permissions';

interface PermissionStatusProps {
  compact?: boolean;
  onPress?: () => void;
}

export const PermissionStatus: React.FC<PermissionStatusProps> = ({
  compact = false,
  onPress,
}) => {
  const { permissions, loading } = usePermissions();

  const allGranted = permissions.allGranted;
  const essentialGranted = permissions.essentialGranted;

  const handlePress = () => {
    if (onPress) {
      onPress();
    } else if (!allGranted) {
      openAppSettings();
    }
  };

  if (loading) {
    return (
      <View className={`flex-row items-center rounded-md mx-4 my-2 ${compact ? 'p-2 m-0' : 'p-4'}`}>
        <View className="w-2 h-2 rounded-full bg-gray-400 mr-2" />
        <Text className="text-small text-gray-400">检查权限...</Text>
      </View>
    );
  }

  if (compact) {
    return (
      <TouchableOpacity
        className={`flex-row items-center rounded-2xl gap-1.5 ${
          allGranted ? 'bg-green-50' : essentialGranted ? 'bg-orange-50' : 'bg-red-50'
        }`}
        style={{ paddingHorizontal: 12, paddingVertical: 6 }}
        onPress={handlePress}
      >
        <View
          className={`w-2 h-2 rounded-full ${
            allGranted ? 'bg-green-500' : essentialGranted ? 'bg-orange-500' : 'bg-red-500'
          }`}
        />
        <Text className="text-caption text-gray-800 font-medium">
          {allGranted ? '权限正常' : essentialGranted ? '部分权限缺失' : '权限不足'}
        </Text>
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity
      className={`flex-row items-center rounded-md mx-4 my-2 ${
        allGranted ? 'bg-green-50' : essentialGranted ? 'bg-orange-50' : 'bg-red-50'
      }`}
      style={{ padding: 16 }}
      onPress={handlePress}
    >
      <View className="mr-3">
        <View
          className={`w-3 h-3 rounded-full ${
            allGranted ? 'bg-green-500' : essentialGranted ? 'bg-orange-500' : 'bg-red-500'
          }`}
        />
      </View>
      <View className="flex-1">
        <Text className="text-body font-semibold text-gray-800 mb-0.5">
          {allGranted
            ? '所有权限已授权'
            : essentialGranted
              ? '部分权限缺失'
              : '必需权限未授权'}
        </Text>
        <Text className="text-caption text-gray-500">
          {allGranted
            ? '应用可以正常使用所有功能'
            : essentialGranted
              ? '部分功能可能受限，点击查看详情'
              : '应用功能受限，点击前往设置'}
        </Text>
      </View>
      {!allGranted && (
        <View className="ml-2">
          <Text className="text-h4 text-gray-500">→</Text>
        </View>
      )}
    </TouchableOpacity>
  );
};

export default PermissionStatus;
