import { TouchableOpacity, View, Text } from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import type { Platform } from '@/types';
import type { PeerItemProps } from './types';

const platformIcons: Record<Platform, string> = {
  ios: 'apple-ios',
  android: 'android',
  windows: 'microsoft-windows',
  macos: 'apple-finder',
  linux: 'linux',
  web: 'web',
};

const PEER_TIMEOUT_MS = 15000;

export interface EnhancedPeerItemProps extends PeerItemProps {
  showStatus?: boolean;
}

export function PeerItem({
  peer,
  isSelected = false,
  onSelect,
  onRemove,
  showStatus = true,
  theme,
}: EnhancedPeerItemProps) {
  const isOnline = Date.now() - Number(peer.lastSeenAt) < PEER_TIMEOUT_MS;
  const statusColor = isOnline ? '#22c55e' : theme.textMuted;
  const statusIcon = isOnline ? 'wifi' : 'wifi-off';

  return (
    <TouchableOpacity
      onPress={() => onSelect?.(peer)}
      className={`
        flex-row items-center p-3 rounded-xl border
        ${isSelected
          ? 'bg-brand-100 dark:bg-brand-900/30 border-brand-500'
          : 'bg-light-background-default dark:bg-dark-background-default border-light-border dark:border-dark-border'}
      `}
      activeOpacity={0.8}
    >
      <View style={{ position: 'relative' }}>
        <MaterialCommunityIcons
          name={(platformIcons[peer.platform] || 'cellphone') as any}
          size={28}
          color={theme.primary}
        />
        {showStatus && (
          <View
            className="absolute bottom-[-2px] right-[-2px] w-2.5 h-2.5 rounded-full border-2 border-white"
            style={{ backgroundColor: statusColor }}
          />
        )}
      </View>
      <View className="flex-1 ml-3">
        <Text className="font-small-md text-light-text-primary dark:text-dark-text-primary">
          {peer.name}
        </Text>
        <View className="flex-row items-center mt-0.5">
          {showStatus && (
            <MaterialCommunityIcons
              name={statusIcon as any}
              size={12}
              color={statusColor}
              className="mr-1"
            />
          )}
          <Text className="text-caption text-light-text-secondary dark:text-dark-text-secondary">
            {peer.host}:{peer.port}
          </Text>
        </View>
      </View>
      {onRemove && (
        <TouchableOpacity
          onPress={() => onRemove(peer.id)}
          className="p-1"
        >
          <MaterialCommunityIcons
            name="close-circle"
            size={20}
            color={theme.textMuted}
          />
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );
}
