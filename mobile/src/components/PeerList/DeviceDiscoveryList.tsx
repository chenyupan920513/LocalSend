// ============================================================
// 设备发现列表组件
// 显示在线设备列表，支持设备选择、刷新和搜索
// ============================================================

import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ViewStyle,
  ActivityIndicator,
  RefreshControl,
  ScrollView,
} from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import type { AppPeerDevice } from '@/features/platform/type-adapter';
import type { AppPlatform as DevicePlatform } from '@/features/platform/type-adapter';
import { useResponsive } from '@/hooks/useResponsive';

// =============================================================================
// Types
// =============================================================================

interface DeviceDiscoveryListProps {
  peers: AppPeerDevice[];
  /** 选中设备的ID */
  selectedPeerId?: string;
  /** 选择设备回调 */
  onSelectPeer?: (peer: AppPeerDevice) => void;
  /** 移除设备回调 */
  onRemovePeer?: (peerId: string) => void;
  /** 刷新回调 */
  onRefresh?: () => Promise<void>;
  /** 正在发现中 */
  isDiscovering?: boolean;
  /** 发现错误 */
  error?: string | null;
  /** 是否可搜索 */
  searchable?: boolean;
  /** 是否显示平台筛选 */
  platformFilter?: boolean;
  /** 自定义样式 */
  style?: ViewStyle;
  /** 紧凑模式 */
  compact?: boolean;
}

// =============================================================================
// 平台图标映射
// =============================================================================

const PLATFORM_ICONS: Record<DevicePlatform, { icon: string; color: string; label: string }> = {
  ios: { icon: 'apple', color: '#555', label: 'iOS' },
  android: { icon: 'android', color: '#3ddc84', label: 'Android' },
  windows: { icon: 'microsoft-windows', color: '#00a4ef', label: 'Windows' },
  macos: { icon: 'apple', color: '#555', label: 'macOS' },
  linux: { icon: 'linux', color: '#fcc624', label: 'Linux' },
  web: { icon: 'web', color: '#ff7139', label: 'Web' },
};

// =============================================================================
// 工具函数
// =============================================================================

function formatLastSeen(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const seconds = Math.floor(diff / 1000);

  if (seconds < 10) return '刚刚';
  if (seconds < 60) return `${seconds}秒前`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}分钟前`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}小时前`;
  return `${Math.floor(seconds / 86400)}天前`;
}

// =============================================================================
// DeviceDiscoveryList 组件
// =============================================================================

export function DeviceDiscoveryList({
  peers,
  selectedPeerId,
  onSelectPeer,
  onRemovePeer,
  onRefresh,
  isDiscovering = false,
  error = null,
  searchable = true,
  platformFilter = true,
  style,
  compact,
}: DeviceDiscoveryListProps) {
  const { isMobile } = useResponsive();
  const isCompact = compact ?? isMobile;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPlatform, setSelectedPlatform] = useState<DevicePlatform | 'all'>('all');
  const [refreshing, setRefreshing] = useState(false);

  // 过滤设备
  const filteredPeers = useMemo(() => {
    let result = peers;

    // 搜索过滤
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter((peer) =>
        peer.name.toLowerCase().includes(query) ||
        peer.host.toLowerCase().includes(query)
      );
    }

    // 平台过滤
    if (selectedPlatform !== 'all') {
      result = result.filter((peer) => peer.platform === selectedPlatform);
    }

    // 按最后发现时间排序
    return result.sort((a, b) => (b.lastSeenAt as number) - (a.lastSeenAt as number));
  }, [peers, searchQuery, selectedPlatform]);

  // 平台统计
  const platformCounts = useMemo(() => {
    const counts: Record<string, number> = { all: peers.length };
    peers.forEach((peer) => {
      counts[peer.platform] = (counts[peer.platform] || 0) + 1;
    });
    return counts;
  }, [peers]);

  // 刷新处理
  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh?.();
    } finally {
      setRefreshing(false);
    }
  };

  // 图标大小
  const iconSize = isCompact ? 20 : 24;
  const avatarSize = isCompact ? 36 : 44;

  return (
    <View
      className="flex-1 bg-white rounded-md overflow-hidden border border-gray-200"
      style={style}
    >
      {/* 搜索栏 */}
      {searchable && (
        <View
          className="flex-row items-center bg-gray-100 rounded-sm m-2"
          style={{ padding: isCompact ? 8 : 12 }}
        >
          <MaterialCommunityIcons
            name="magnify"
            size={iconSize}
            color="#999"
          />
          <TextInput
            className="flex-1 ml-2 text-gray-800"
            style={{ fontSize: isCompact ? 14 : 16 }}
            placeholder="搜索设备..."
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholderTextColor="#999"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <MaterialCommunityIcons
                name="close-circle"
                size={iconSize}
                color="#999"
              />
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* 平台筛选 */}
      {platformFilter && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="max-h-12"
          contentContainerClassName="px-2 gap-2"
        >
          {(['all', 'ios', 'android', 'windows', 'macos', 'linux'] as const).map((platform) => (
            <TouchableOpacity
              key={platform}
              className={`rounded-2xl border ${
                selectedPlatform === platform
                  ? 'bg-blue-50 border-blue-500'
                  : 'bg-gray-100 border-gray-200'
              }`}
              style={{
                paddingHorizontal: isCompact ? 10 : 14,
                paddingVertical: isCompact ? 4 : 6,
              }}
              onPress={() => setSelectedPlatform(platform as DevicePlatform | 'all')}
            >
              <Text
                className={`font-medium ${
                  selectedPlatform === platform ? 'text-blue-500' : 'text-gray-500'
                }`}
                style={{ fontSize: isCompact ? 12 : 13 }}
              >
                {platform === 'all' ? '全部' : PLATFORM_ICONS[platform]?.label || platform}
                {platformCounts[platform] ? ` (${platformCounts[platform]})` : ''}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {/* 状态栏 */}
      <View
        className="flex-row justify-between items-center border-b border-gray-100"
        style={{ padding: isCompact ? 8 : 12 }}
      >
        <View className="flex-row items-center gap-1.5">
          <MaterialCommunityIcons
            name="devices"
            size={iconSize}
            color="#666"
          />
          <Text
            className="text-gray-500"
            style={{ fontSize: isCompact ? 12 : 13 }}
          >
            {filteredPeers.length} 个设备
          </Text>
          {isDiscovering && (
            <ActivityIndicator size="small" color="#3498db" className="ml-2" />
          )}
        </View>
        <TouchableOpacity onPress={handleRefresh} disabled={refreshing}>
          <MaterialCommunityIcons
            name="refresh"
            size={iconSize}
            color={refreshing ? '#999' : '#3498db'}
          />
        </TouchableOpacity>
      </View>

      {/* 错误提示 */}
      {error && (
        <View
          className="flex-row items-center gap-2 bg-red-50 m-2 rounded-sm"
          style={{ padding: isCompact ? 8 : 12 }}
        >
          <MaterialCommunityIcons
            name="alert-circle"
            size={iconSize}
            color="#e74c3c"
          />
          <Text
            className="text-red-700 flex-1"
            style={{ fontSize: isCompact ? 12 : 13 }}
          >
            {error}
          </Text>
        </View>
      )}

      {/* 设备列表 */}
      <ScrollView
        className="flex-1"
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
          ) : undefined
        }
      >
        {filteredPeers.length === 0 ? (
          <View
            className="items-center justify-center"
            style={{ padding: isCompact ? 24 : 32 }}
          >
            <MaterialCommunityIcons
              name="lan-disconnect"
              size={isCompact ? 40 : 48}
              color="#ccc"
            />
            <Text
              className="text-gray-500 font-medium"
              style={{ fontSize: isCompact ? 14 : 16 }}
            >
              未发现设备
            </Text>
            <Text
              className="text-gray-400 text-center mt-1"
              style={{ fontSize: isCompact ? 12 : 13 }}
            >
              {searchQuery ? '尝试其他搜索条件' : '确保设备在同一网络并开启发现'}
            </Text>
          </View>
        ) : (
          <View className="p-2 gap-1.5">
            {filteredPeers.map((peer) => {
              const platformInfo = PLATFORM_ICONS[peer.platform] || PLATFORM_ICONS.web;
              const isSelected = selectedPeerId === peer.id;

              return (
                <TouchableOpacity
                  key={peer.id}
                  className={`flex-row items-center rounded-[10px] border ${
                    isSelected
                      ? 'bg-blue-50 border-blue-500'
                      : 'bg-gray-50 border-gray-200'
                  }`}
                  style={{ padding: isCompact ? 10 : 14 }}
                  onPress={() => onSelectPeer?.(peer)}
                  activeOpacity={0.7}
                >
                  {/* 头像 */}
                  <View
                    className="justify-center items-center"
                    style={{
                      width: avatarSize,
                      height: avatarSize,
                      borderRadius: avatarSize / 2,
                      backgroundColor: platformInfo.color + '20',
                    }}
                  >
                    <MaterialCommunityIcons
                      name={platformInfo.icon as any}
                      size={avatarSize * 0.5}
                      color={platformInfo.color}
                    />
                  </View>

                  {/* 信息 */}
                  <View className="flex-1 ml-3">
                    <Text
                      className="text-gray-800 font-semibold"
                      style={{ fontSize: isCompact ? 14 : 15 }}
                      numberOfLines={1}
                    >
                      {peer.name}
                    </Text>
                    <Text
                      className="text-gray-400 mt-0.5"
                      style={{ fontSize: isCompact ? 11 : 12 }}
                    >
                      {peer.host}:{peer.port}
                    </Text>
                    <Text
                      className="text-gray-300 mt-0.5"
                      style={{ fontSize: isCompact ? 10 : 11 }}
                    >
                      {formatLastSeen((peer.lastSeenAt as number) * 1000)}
                    </Text>
                  </View>

                  {/* 状态指示 */}
                  <View className="flex-row items-center gap-2">
                    {isSelected && (
                      <MaterialCommunityIcons
                        name="check-circle"
                        size={iconSize}
                        color="#3498db"
                      />
                    )}
                    {onRemovePeer && (
                      <TouchableOpacity
                        onPress={() => onRemovePeer(peer.id)}
                        hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
                      >
                        <MaterialCommunityIcons
                          name="close"
                          size={iconSize}
                          color="#999"
                        />
                      </TouchableOpacity>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

// =============================================================================
// DeviceDiscoveryEmpty 组件
// =============================================================================

interface DeviceDiscoveryEmptyProps {
  /** 空状态类型 */
  type?: 'empty' | 'search' | 'error';
  /** 错误信息 */
  errorMessage?: string;
  /** 刷新回调 */
  onRefresh?: () => void;
  /** 紧凑模式 */
  compact?: boolean;
}

export function DeviceDiscoveryEmpty({
  type = 'empty',
  errorMessage,
  onRefresh,
  compact,
}: DeviceDiscoveryEmptyProps) {
  const { isMobile } = useResponsive();
  const isCompact = compact ?? isMobile;

  const configs = {
    empty: {
      icon: 'lan-disconnect',
      title: '未发现设备',
      subtitle: '确保设备在同一网络并开启发现',
      color: '#ccc',
    },
    search: {
      icon: 'magnify-close',
      title: '未找到匹配设备',
      subtitle: '尝试其他搜索条件',
      color: '#ccc',
    },
    error: {
      icon: 'alert-circle',
      title: '发现失败',
      subtitle: errorMessage || '请检查网络连接',
      color: '#e74c3c',
    },
  };

  const config = configs[type];

  return (
    <View
      className="items-center justify-center"
      style={{ padding: isCompact ? 32 : 48 }}
    >
      <MaterialCommunityIcons
        name={config.icon as any}
        size={isCompact ? 48 : 64}
        color={config.color}
      />
      <Text
        className="text-gray-500 font-medium mt-4"
        style={{ fontSize: isCompact ? 16 : 18 }}
      >
        {config.title}
      </Text>
      <Text
        className="text-gray-400 text-center mt-2"
        style={{ fontSize: isCompact ? 13 : 14 }}
      >
        {config.subtitle}
      </Text>
      {onRefresh && (
        <TouchableOpacity
          className="flex-row items-center gap-2 bg-blue-500 rounded-sm mt-6"
          style={{
            marginTop: 24,
            paddingHorizontal: isCompact ? 20 : 24,
            paddingVertical: isCompact ? 10 : 12,
          }}
          onPress={onRefresh}
        >
          <MaterialCommunityIcons name="refresh" size={18} color="#fff" />
          <Text className="text-small-md text-white">重新加载</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}
