import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  TextInput,
  ScrollView,
  Switch,
  Modal,
  KeyboardAvoidingView,
  Platform,
  TouchableWithoutFeedback,
} from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';

import { useMobileCore } from '@/contexts/MobileCoreContext';
import { usePeers, useLocalDevice } from '@/hooks/useReactive';
import { useTheme } from '@/hooks/useTheme';
import type { AppPeerDevice, AppTransferFile, AppPlatform } from '@/features/platform/type-adapter';

// =============================================================================
// Constants
// =============================================================================

const PEER_TIMEOUT_MS = 15_000;

const PLATFORM_ICONS: Record<AppPlatform, string> = {
  macos: 'apple-finder',
  windows: 'microsoft-windows',
  ios: 'apple-ios',
  android: 'android',
  linux: 'linux',
  web: 'web',
};

const PLATFORM_LABEL: Record<AppPlatform, string> = {
  macos: 'macOS',
  windows: 'Windows',
  ios: 'iOS',
  android: 'Android',
  linux: 'Linux',
  web: 'Web',
};

// =============================================================================
// PeerScreen — TC-DIS, TC-DIS-001/002/003/004/005/006, TC-PFM-002
// =============================================================================

export function PeersScreen() {
  const core = useMobileCore();
  const peers = usePeers();
  const localDevice = useLocalDevice();
  const { theme, isDark } = useTheme();

  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [discoveryOn, setDiscoveryOn] = useState(true);
  const [pingingId, setPingingId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [manualHost, setManualHost] = useState('');
  const [manualPort, setManualPort] = useState('53317');
  const [manualPinging, setManualPinging] = useState(false);

  const selectedPeer = peers.find((p) => p.id === selectedPeerId) ?? null;

  // -------- Discovery control (TC-DIS-001) --------
  const handleDiscoveryToggle = useCallback(
    async (value: boolean) => {
      setDiscoveryOn(value);
      try {
        if (value) {
          await core.discovery.start();
        } else {
          await core.discovery.stop();
        }
      } catch (err) {
        // Revert UI state on failure
        setDiscoveryOn(!value);
        Alert.alert('操作失败', err instanceof Error ? err.message : String(err));
      }
    },
    [core],
  );

  // -------- Per-peer HTTP ping (TC-DIS-002) --------
  const handlePingPeer = useCallback(
    async (peer: AppPeerDevice) => {
      setPingingId(peer.id);
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        const res = await fetch(`http://${peer.host}:${peer.port}/api/ping`, {
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        Alert.alert(
          'Ping 成功',
          `${data.name ?? peer.name} · ${data.platform ?? peer.platform}\n${data.id ?? peer.id}`,
        );
      } catch (err) {
        Alert.alert('Ping 失败', err instanceof Error ? err.message : String(err));
      } finally {
        setPingingId(null);
      }
    },
    [],
  );

  // -------- Manual IP add --------
  const handleManualPing = useCallback(async () => {
    const host = manualHost.trim();
    const port = Number(manualPort);
    if (!host || !port || Number.isNaN(port)) {
      Alert.alert('输入无效', '请输入正确的 IP 与端口');
      return;
    }
    setManualPinging(true);
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`http://${host}:${port}/api/ping`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      Alert.alert('已添加', `${host}:${port}`);
      setShowAddModal(false);
      setManualHost('');
      setManualPort('53317');
    } catch (err) {
      Alert.alert('Ping 失败', err instanceof Error ? err.message : String(err));
    } finally {
      setManualPinging(false);
    }
  }, [manualHost, manualPort]);

  // -------- Send files FAB (TC-PFM-002) --------
  const handleSendFab = useCallback(async () => {
    if (peers.length === 0) {
      Alert.alert('暂无可用设备', '请先发现附近的设备');
      return;
    }
    let files: AppTransferFile[] = [];
    try {
      files = await core.pickFiles(true);
    } catch (err) {
      Alert.alert('文件选择失败', err instanceof Error ? err.message : String(err));
      return;
    }
    if (files.length === 0) return;

    // Pick target device via simple Alert (no ActionSheet lib required)
    const targetIndex = await new Promise<number | null>((resolve) => {
      const options = peers.map((p, i) => ({
        text: `${p.name} (${PLATFORM_LABEL[p.platform] ?? p.platform})`,
        onPress: () => resolve(i),
      }));
      options.push({ text: '取消', onPress: () => resolve(null) });
      // Alert.alert only supports 3 buttons natively; for >3, fall back to first prompt
      Alert.alert(
        '选择接收方',
        `已选 ${files.length} 个文件，共 ${formatBytes(files.reduce((s, f) => s + f.size, 0))}`,
        options.slice(0, 3),
      );
    });

    if (targetIndex === null) return;
    // If more than 3 peers, fall back to a sequential prompt
    let target: AppPeerDevice | undefined = peers[targetIndex];
    if (!target) {
      // Walk remaining peers
      for (let i = 3; i < peers.length; i++) {
        const choice = await new Promise<number | null>((resolve) => {
          Alert.alert(
            `选择接收方 (${i + 1}/${peers.length})`,
            `${peers[i].name} (${PLATFORM_LABEL[peers[i].platform] ?? peers[i].platform})?`,
            [
              { text: '是', onPress: () => resolve(i) },
              { text: '下一个', onPress: () => resolve(-1) },
              { text: '取消', onPress: () => resolve(null) },
            ],
          );
        });
        if (choice === null) return;
        if (choice !== -1) {
          target = peers[choice];
          break;
        }
      }
    }
    if (!target) return;

    try {
      await core.sendFiles(target, files);
      Alert.alert('已发送', `已向 ${target.name} 发起 ${files.length} 个文件的传输`);
    } catch (err) {
      Alert.alert('发送失败', err instanceof Error ? err.message : String(err));
    }
  }, [peers, core]);

  // -------- Render helpers --------
  const renderPeer = ({ item }: { item: AppPeerDevice }) => {
    const isSelected = selectedPeerId === item.id;
    const isOnline = Date.now() - item.lastSeenAt < PEER_TIMEOUT_MS;
    const platformIcon = PLATFORM_ICONS[item.platform] ?? 'cellphone';
    return (
      <TouchableOpacity
        onPress={() => setSelectedPeerId(isSelected ? null : item.id)}
        activeOpacity={0.7}
        className={`
          flex-row items-center p-3 rounded-xl border mb-2
          ${isSelected
            ? 'bg-brand-50 dark:bg-brand-900/30 border-brand-500'
            : 'bg-light-background-default dark:bg-dark-background-default border-light-border dark:border-dark-border'}
        `}
      >
        <View className="relative">
          <MaterialCommunityIcons
            name={platformIcon as any}
            size={28}
            color={theme.primary}
          />
          <View
            style={{
              position: 'absolute',
              bottom: -2,
              right: -2,
              width: 10,
              height: 10,
              borderRadius: 5,
              borderWidth: 2,
              borderColor: isDark ? theme.backgroundDefault : '#fff',
              backgroundColor: isOnline ? '#22c55e' : theme.textMuted,
            }}
          />
        </View>
        <View className="flex-1 ml-3">
          <Text
            className="font-small-md text-light-text-primary dark:text-dark-text-primary"
            numberOfLines={1}
          >
            {item.name}
          </Text>
          <Text
            className="text-caption text-light-text-secondary dark:text-dark-text-secondary mt-0.5"
            numberOfLines={1}
          >
            {item.host}:{item.port} · {PLATFORM_LABEL[item.platform] ?? item.platform}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => handlePingPeer(item)}
          disabled={pingingId === item.id}
          className="px-3 py-2 rounded-lg border border-light-border dark:border-dark-border"
        >
          {pingingId === item.id ? (
            <ActivityIndicator size="small" color={theme.primary} />
          ) : (
            <Text className="text-caption-md text-light-text-primary dark:text-dark-text-primary">
              Ping
            </Text>
          )}
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  return (
    <View className="flex-1 bg-light-background-root dark:bg-dark-background-root">
      {/* Header */}
      <View className="px-5 pb-3 pt-4">
        <View className="flex-row items-center justify-between">
          <Text className="font-h1 text-light-text-primary dark:text-dark-text-primary">
            附近的设备
          </Text>
          <View
            className="px-3 py-1 rounded-full"
            style={{ backgroundColor: theme.primary + '20' }}
          >
            <Text
              className="text-caption-md"
              style={{ color: theme.primary }}
            >
              {peers.length} 在线
            </Text>
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Local device card */}
        <View
          className="p-4 rounded-xl border border-light-border dark:border-dark-border bg-light-background-default dark:bg-dark-background-default mb-3"
        >
          <View className="flex-row items-center mb-2">
            <MaterialCommunityIcons
              name="cellphone"
              size={20}
              color={theme.primary}
            />
            <Text className="ml-2 font-small-md text-light-text-primary dark:text-dark-text-primary">
              本机
            </Text>
            <View className="flex-1" />
            <View
              className="px-2 py-0.5 rounded-full"
              style={{
                backgroundColor: (discoveryOn ? '#22c55e' : theme.textMuted) + '20',
              }}
            >
              <Text
                className="text-tiny"
                style={{ color: discoveryOn ? '#22c55e' : theme.textMuted }}
              >
                {discoveryOn ? '● 发现中' : '● 已停止'}
              </Text>
            </View>
          </View>
          <Text className="text-body text-light-text-primary dark:text-dark-text-primary font-body-md">
            {localDevice?.name ?? '加载中…'}
          </Text>
          <Text className="text-caption text-light-text-secondary dark:text-dark-text-secondary mt-1">
            {localDevice?.id ?? '—'}
          </Text>
          <Text className="text-caption text-light-text-secondary dark:text-dark-text-secondary mt-1">
            {localDevice?.host ?? '—'}:{localDevice?.port ?? '—'}
          </Text>
        </View>

        {/* Discovery toggle */}
        <View className="flex-row items-center justify-between p-3 mb-3 rounded-xl border border-light-border dark:border-dark-border bg-light-background-default dark:bg-dark-background-default">
          <View className="flex-1 pr-3">
            <Text className="font-small-md text-light-text-primary dark:text-dark-text-primary">
              设备发现
            </Text>
            <Text className="text-caption text-light-text-secondary dark:text-dark-text-secondary mt-0.5">
              {discoveryOn ? '正在 UDP 广播 (端口 53318)' : '已暂停，发现的设备将不再刷新'}
            </Text>
          </View>
          <Switch
            value={discoveryOn}
            onValueChange={handleDiscoveryToggle}
            trackColor={{ false: theme.border, true: theme.primary + '80' }}
            thumbColor={discoveryOn ? theme.primary : theme.backgroundDefault}
          />
        </View>

        {/* Section header with manual add */}
        <View className="flex-row items-center justify-between mb-2 mt-2">
          <Text className="text-label-sm text-light-text-secondary dark:text-dark-text-secondary">
            发现的设备
          </Text>
          <TouchableOpacity
            onPress={() => setShowAddModal(true)}
            className="px-3 py-1.5 rounded-lg border border-light-border dark:border-dark-border"
          >
            <Text className="text-caption-md text-light-text-primary dark:text-dark-text-primary">
              + 手动添加
            </Text>
          </TouchableOpacity>
        </View>

        {/* Peer list */}
        {peers.length === 0 ? (
          <View className="items-center justify-center py-12 px-6 rounded-xl border border-dashed border-light-border dark:border-dark-border">
            <MaterialCommunityIcons
              name="radar"
              size={32}
              color={theme.textMuted}
            />
            <Text className="mt-3 text-small text-light-text-secondary dark:text-dark-text-secondary text-center">
              暂未发现设备
            </Text>
            <Text className="mt-1 text-caption text-light-text-muted dark:text-dark-text-muted text-center">
              请确保其他设备在同一网络并已开启 LocalSend
            </Text>
          </View>
        ) : (
          <FlatList
            data={peers}
            keyExtractor={(p) => p.id}
            renderItem={renderPeer}
            scrollEnabled={false}
          />
        )}
      </ScrollView>

      {/* FAB */}
      <TouchableOpacity
        onPress={handleSendFab}
        activeOpacity={0.8}
        style={{
          position: 'absolute',
          right: 20,
          bottom: 24,
          backgroundColor: theme.primary,
        }}
        className="flex-row items-center px-5 py-3 rounded-full shadow-lg"
      >
        <MaterialCommunityIcons name="send" size={20} color="#fff" />
        <Text className="ml-2 text-small-md text-white">发送文件</Text>
      </TouchableOpacity>

      {/* Manual add modal */}
      <Modal
        visible={showAddModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAddModal(false)}
      >
        {Platform.OS === 'ios' ? (
          <KeyboardAvoidingView
            behavior="padding"
            className="flex-1"
          >
            <ModalContent
              theme={theme}
              manualHost={manualHost}
              setManualHost={setManualHost}
              manualPort={manualPort}
              setManualPort={setManualPort}
              manualPinging={manualPinging}
              handleManualPing={handleManualPing}
              onClose={() => setShowAddModal(false)}
            />
          </KeyboardAvoidingView>
        ) : (
          <ModalContent
            theme={theme}
            manualHost={manualHost}
            setManualHost={setManualHost}
            manualPort={manualPort}
            setManualPort={setManualPort}
            manualPinging={manualPinging}
            handleManualPing={handleManualPing}
            onClose={() => setShowAddModal(false)}
          />
        )}
      </Modal>

      {/* Selected peer hint at bottom */}
      {selectedPeer && (
        <View
          className="absolute left-3 right-3 p-3 rounded-xl border flex-row items-center"
          style={{
            bottom: 88,
            backgroundColor: theme.backgroundDefault,
            borderColor: theme.primary,
          }}
        >
          <MaterialCommunityIcons
            name={(PLATFORM_ICONS[selectedPeer.platform] ?? 'cellphone') as any}
            size={20}
            color={theme.primary}
          />
          <Text className="ml-2 flex-1 text-small text-light-text-primary dark:text-dark-text-primary">
            已选 {selectedPeer.name}
          </Text>
          <TouchableOpacity
            onPress={() => setSelectedPeerId(null)}
            className="px-2"
          >
            <MaterialCommunityIcons name="close" size={18} color={theme.textMuted} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

// =============================================================================
// Helpers
// =============================================================================

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

interface ModalContentProps {
  theme: ReturnType<typeof useTheme>['theme'];
  manualHost: string;
  setManualHost: (s: string) => void;
  manualPort: string;
  setManualPort: (s: string) => void;
  manualPinging: boolean;
  handleManualPing: () => void;
  onClose: () => void;
}

function ModalContent({
  theme,
  manualHost,
  setManualHost,
  manualPort,
  setManualPort,
  manualPinging,
  handleManualPing,
  onClose,
}: ModalContentProps) {
  return (
    <View
      className="flex-1 justify-center items-center"
      style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      </TouchableWithoutFeedback>
      <View
        className="w-full mx-5 p-5 rounded-2xl border bg-light-background-default dark:bg-dark-background-default border-light-border dark:border-dark-border"
        style={{ maxWidth: 400 }}
      >
        <View className="flex-row items-center justify-between mb-4">
          <Text className="font-title text-light-text-primary dark:text-dark-text-primary">
            手动添加设备
          </Text>
          <TouchableOpacity onPress={onClose}>
            <MaterialCommunityIcons name="close" size={20} color={theme.textMuted} />
          </TouchableOpacity>
        </View>
        <Text className="text-caption text-light-text-secondary dark:text-dark-text-secondary mb-1">
          IP 地址
        </Text>
        <TextInput
          value={manualHost}
          onChangeText={setManualHost}
          placeholder="192.168.1.10"
          placeholderTextColor={theme.textMuted}
          keyboardType="numbers-and-punctuation"
          autoCapitalize="none"
          autoCorrect={false}
          className="px-3 py-2.5 rounded-lg border border-light-border dark:border-dark-border text-light-text-primary dark:text-dark-text-primary mb-3"
        />
        <Text className="text-caption text-light-text-secondary dark:text-dark-text-secondary mb-1">
          端口
        </Text>
        <TextInput
          value={manualPort}
          onChangeText={setManualPort}
          placeholder="53317"
          placeholderTextColor={theme.textMuted}
          keyboardType="number-pad"
          className="px-3 py-2.5 rounded-lg border border-light-border dark:border-dark-border text-light-text-primary dark:text-dark-text-primary mb-4"
        />
        <View className="flex-row gap-2">
          <TouchableOpacity
            onPress={onClose}
            className="flex-1 py-3 rounded-lg border border-light-border dark:border-dark-border items-center"
          >
            <Text className="text-small-md text-light-text-primary dark:text-dark-text-primary">
              取消
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleManualPing}
            disabled={manualPinging}
            style={{ backgroundColor: theme.primary }}
            className="flex-1 py-3 rounded-lg items-center"
          >
            {manualPinging ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text className="text-small-md text-white">Ping & 添加</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}
