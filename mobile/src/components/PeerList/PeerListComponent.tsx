import { View, Text } from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import { PeerItem } from './PeerItem';
import type { PeerListProps } from './types';

export function PeerList({
  peers,
  onRemovePeer,
  onSelectPeer,
  selectedPeerId,
  theme,
}: PeerListProps) {
  if (peers.length === 0) {
    return (
      <View
        className="p-6 items-center rounded-md border"
        style={{
          backgroundColor: theme.backgroundDefault,
          borderColor: theme.border,
        }}
      >
        <MaterialCommunityIcons
          name="lan-disconnect"
          size={32}
          color={theme.textMuted}
        />
        <Text
          className="mt-2 text-small-md"
          style={{ color: theme.textSecondary }}
        >
          未发现设备
        </Text>
        <Text
          className="mt-1 text-caption"
          style={{ color: theme.textMuted }}
        >
          手动输入 IP 或等待自动发现
        </Text>
      </View>
    );
  }

  return (
    <View className="gap-2">
      {peers.map((peer) => (
        <PeerItem
          key={peer.id}
          peer={peer}
          isSelected={selectedPeerId === peer.id}
          onSelect={onSelectPeer}
          onRemove={onRemovePeer}
          theme={theme}
        />
      ))}
    </View>
  );
}
