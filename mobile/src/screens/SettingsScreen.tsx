import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Switch,
  TextInput,
  Alert,
  DeviceEventEmitter,
  Platform,
} from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';

import { useMobileCore } from '@/contexts/MobileCoreContext';
import { useLocalDevice } from '@/hooks/useReactive';
import { useTheme } from '@/hooks/useTheme';
import { LocalSendNative, type NativeSaveFolder } from '@/features/core/native';

// =============================================================================
// SettingsScreen — TC-UI (device name, port, app state) + TC-SEC-001/002
//                  + TC-PFM-001 (download dir)
// =============================================================================

const APP_VERSION = '0.1.0';

export function SettingsScreen() {
  const core = useMobileCore();
  const device = useLocalDevice();
  const { theme } = useTheme();

  // -------- Local form state --------
  const [name, setName] = useState(device?.name ?? '');
  const [portStr, setPortStr] = useState(String(device?.port ?? 53317));
  const [discoveryOn, setDiscoveryOn] = useState(true);
  const [httpOn, setHttpOn] = useState(true);
  const [requirePairing, setRequirePairing] = useState(false);
  const [verifyChecksum, setVerifyChecksum] = useState(true);
  const [saveFolder, setSaveFolder] = useState<NativeSaveFolder | null>(null);

  // Sync editable fields when device finishes loading
  useEffect(() => {
    if (device) {
      setName(device.name);
      setPortStr(String(device.port));
    }
  }, [device?.id, device?.port]);

  // -------- Setters (wrappers with try/catch) --------
  const safeCall = useCallback(
    async (fn: (() => Promise<void>) | undefined, errTitle: string) => {
      if (!fn) return;
      try {
        await fn();
      } catch (err) {
        Alert.alert(errTitle, err instanceof Error ? err.message : String(err));
      }
    },
    [],
  );

  const handleNameBlur = useCallback(() => {
    if (!device || name === device.name) return;
    void safeCall(() => core.setAlias?.(name), '修改名称失败');
  }, [name, device, core, safeCall]);

  const handlePortBlur = useCallback(() => {
    const port = Number(portStr);
    if (!port || Number.isNaN(port) || port < 1 || port > 65535) {
      Alert.alert('端口无效', '请输入 1-65535 之间的端口号');
      setPortStr(String(device?.port ?? 53317));
      return;
    }
    if (device && port === device.port) return;
    void safeCall(() => core.setHttpPort?.(port), '修改端口失败');
  }, [portStr, device, core, safeCall]);

  const handleDiscoveryToggle = useCallback(
    async (value: boolean) => {
      setDiscoveryOn(value);
      try {
        if (value) await core.discovery.start();
        else await core.discovery.stop();
      } catch (err) {
        setDiscoveryOn(!value);
        Alert.alert('操作失败', err instanceof Error ? err.message : String(err));
      }
    },
    [core],
  );

  const handleHttpToggle = useCallback(
    async (value: boolean) => {
      setHttpOn(value);
      try {
        // MobileCore.server facade is the namespacing facade for HTTP server.
        if (value) {
          // startHttpServer is private; access via core.server if exposed
          // Fall back to a direct no-op if method not present
          await (core.server as any).start?.();
        } else {
          await (core.server as any).stop?.();
        }
      } catch (err) {
        setHttpOn(!value);
        Alert.alert('操作失败', err instanceof Error ? err.message : String(err));
      }
    },
    [core],
  );

  const handlePairingToggle = useCallback(
    async (value: boolean) => {
      setRequirePairing(value);
      try {
        await core.setRequirePairing?.(value);
      } catch (err) {
        setRequirePairing(!value);
        Alert.alert('操作失败', err instanceof Error ? err.message : String(err));
      }
    },
    [core],
  );

  const handleChecksumToggle = useCallback(
    async (value: boolean) => {
      setVerifyChecksum(value);
      try {
        await core.setVerifyChecksum?.(value);
      } catch (err) {
        setVerifyChecksum(!value);
        Alert.alert('操作失败', err instanceof Error ? err.message : String(err));
      }
    },
    [core],
  );

  const handleChangeDownloadDir = useCallback(() => {
    if (Platform.OS !== 'android') {
      // iOS still uses the legacy text-prompt path; SAF only exists on Android.
      if (typeof Alert.prompt === 'function') {
        Alert.prompt(
          '下载目录',
          '设置文件保存路径（相对应用沙盒）',
          [
            { text: '取消', style: 'cancel' },
            {
              text: '保存',
              onPress: async (text?: string) => {
                const path = text?.trim() || 'LocalSend/';
                await safeCall(() => core.setDownloadDir?.(path), '修改下载目录失败');
              },
            },
          ],
          'plain-text',
          'LocalSend/',
        );
      }
      return;
    }
    // Android: open the system Files app at the saved SAF tree, or surface a
    // helpful Alert if no folder is set or no file manager is available.
    void (async () => {
      const opened = await LocalSendNative.openSaveFolder();
      if (opened) return;
      Alert.alert(
        '无法打开',
        saveFolder
          ? '系统文件管理器无法直接定位到此目录。请使用支持显示 Android/data 的文件管理器,或点击下方"更改保存位置"重新选择。'
          : '尚未选择保存位置,文件正保存到应用私有目录:\n/storage/emulated/0/Android/data/com.localsend.app/files/Download/LocalSend/\n\n点击"更改保存位置"选择一个公开可见的目录。',
        saveFolder
          ? [{ text: '取消', style: 'cancel' }]
          : [
              { text: '取消', style: 'cancel' },
              {
                text: '设置保存位置',
                onPress: () => void LocalSendNative.pickSaveFolder(),
              },
            ],
      );
    })();
  }, [core, safeCall, saveFolder]);

  const handlePickSaveFolder = useCallback(async () => {
    try {
      const folder = await LocalSendNative.pickSaveFolder();
      if (folder) setSaveFolder(folder);
    } catch (err) {
      Alert.alert('选择失败', err instanceof Error ? err.message : String(err));
    }
  }, []);

  // Refresh the saved folder when the user picks one from the gate, or when
  // we enter this screen. Also re-fetch on the OS-level folder-picked event.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let cancelled = false;
    void (async () => {
      try {
        const folder = await LocalSendNative.getSaveFolder();
        if (!cancelled) setSaveFolder(folder);
      } catch {
        // Native module not available — leave saveFolder as null.
      }
    })();
    const sub = DeviceEventEmitter.addListener('LocalSendSafFolderPicked', (e: { uri?: string; displayName?: string }) => {
      if (e?.uri) setSaveFolder({ uri: e.uri, displayName: e.displayName ?? '' });
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);

  const handleRestart = useCallback(() => {
    Alert.alert('重启核心服务？', '会重新初始化并重新启动发现', [
      { text: '取消', style: 'cancel' },
      { text: '重启', onPress: () => void core.start() },
    ]);
  }, [core]);

  const handleStop = useCallback(() => {
    Alert.alert(
      '停止核心服务？',
      '会关闭 HTTP 服务器、停止设备发现并断开所有会话',
      [
        { text: '取消', style: 'cancel' },
        { text: '停止', style: 'destructive', onPress: () => void core.stop() },
      ],
    );
  }, [core]);

  // -------- Render --------
  return (
    <View className="flex-1 bg-light-background-root dark:bg-dark-background-root">
      {/* Header */}
      <View className="px-5 pb-3 pt-4">
        <Text className="font-h1 text-light-text-primary dark:text-dark-text-primary">
          设置
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {/* === 本机 === */}
        <SectionLabel text="本机" />
        <View
          className="rounded-xl border border-light-border dark:border-dark-border bg-light-background-default dark:bg-dark-background-default"
          style={{ padding: 0, overflow: 'hidden' }}
        >
          <EditableRow
            label="名称"
            value={name}
            onChangeText={setName}
            onBlur={handleNameBlur}
            theme={theme}
          />
          <Divider theme={theme} />
          <ReadonlyRow label="平台" value={device?.platform ?? '—'} />
          <Divider theme={theme} />
          <ReadonlyRow label="IP 地址" value={device?.host ?? '—'} />
          <Divider theme={theme} />
          <EditableRow
            label="端口"
            value={portStr}
            onChangeText={setPortStr}
            onBlur={handlePortBlur}
            keyboardType="numeric"
            theme={theme}
          />
        </View>

        {/* === 发现 === */}
        <SectionLabel text="发现" />
        <View
          className="rounded-xl border border-light-border dark:border-dark-border bg-light-background-default dark:bg-dark-background-default"
          style={{ padding: 0, overflow: 'hidden' }}
        >
          <ToggleRow
            label="设备发现"
            description="通过 UDP 广播发现局域网设备"
            value={discoveryOn}
            onValueChange={handleDiscoveryToggle}
            theme={theme}
          />
          <Divider theme={theme} />
          <ToggleRow
            label="HTTP 服务"
            description="接收方需要开启 HTTP 服务才能接受传输"
            value={httpOn}
            onValueChange={handleHttpToggle}
            theme={theme}
          />
        </View>

        {/* === 安全 (TC-SEC-001 / TC-SEC-002) === */}
        <SectionLabel text="安全" />
        <View
          className="rounded-xl border border-light-border dark:border-dark-border bg-light-background-default dark:bg-dark-background-default"
          style={{ padding: 0, overflow: 'hidden' }}
        >
          <ToggleRow
            label="需要配对"
            description="仅已配对的设备可以向你发送文件 (TC-SEC-001)"
            value={requirePairing}
            onValueChange={handlePairingToggle}
            theme={theme}
          />
          <Divider theme={theme} />
          <ToggleRow
            label="校验文件完整性"
            description="传输完成后校验文件 checksum (TC-SEC-002)"
            value={verifyChecksum}
            onValueChange={handleChecksumToggle}
            theme={theme}
          />
        </View>

        {/* === 存储 === */}
        <SectionLabel text="存储" />
        <View
          className="rounded-xl border border-light-border dark:border-dark-border bg-light-background-default dark:bg-dark-background-default"
          style={{ padding: 0, overflow: 'hidden' }}
        >
          {Platform.OS === 'android' ? (
            <>
              <ActionRow
                label="下载目录"
                value={saveFolder?.displayName || '应用私有目录'}
                onPress={handleChangeDownloadDir}
                theme={theme}
                rightIcon="folder-open-outline"
              />
              <Divider theme={theme} />
              <ActionRow
                label="更改保存位置"
                onPress={handlePickSaveFolder}
                theme={theme}
                rightIcon="folder-edit-outline"
              />
            </>
          ) : (
            <ActionRow
              label="下载目录"
              value="LocalSend/"
              onPress={handleChangeDownloadDir}
              theme={theme}
              rightIcon="folder-edit-outline"
            />
          )}
        </View>

        {/* === 关于 / 危险操作 === */}
        <SectionLabel text="关于" />
        <View
          className="rounded-xl border border-light-border dark:border-dark-border bg-light-background-default dark:bg-dark-background-default"
          style={{ padding: 0, overflow: 'hidden' }}
        >
          <ReadonlyRow
            label="版本"
            value={`LocalSend · v${APP_VERSION}`}
            theme={theme}
          />
          <Divider theme={theme} />
          <ActionRow
            label="重启核心服务"
            onPress={handleRestart}
            theme={theme}
            rightIcon="restart"
          />
          <Divider theme={theme} />
          <ActionRow
            label="停止核心服务"
            onPress={handleStop}
            theme={theme}
            valueColor={theme.error}
            rightIcon="stop-circle-outline"
          />
        </View>

        <Text className="text-caption text-center text-light-text-muted dark:text-dark-text-muted mt-6">
          LocalSend · 让局域网传输更简单
        </Text>
      </ScrollView>
    </View>
  );
}

// =============================================================================
// Sub-components
// =============================================================================

function SectionLabel({
  text,
}: {
  text: string;
}) {
  return (
    <Text
      className="text-label-sm text-light-text-secondary dark:text-dark-text-secondary mt-4 mb-2 px-1"
    >
      {text}
    </Text>
  );
}

function Divider({ theme }: { theme: ReturnType<typeof useTheme>['theme'] }) {
  return (
    <View
      style={{ height: 1, opacity: 0.5, backgroundColor: theme.border }}
    />
  );
}

function ReadonlyRow({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <View className="flex-row items-center justify-between px-4 py-3">
      <Text className="text-small text-light-text-secondary dark:text-dark-text-secondary">
        {label}
      </Text>
      <Text
        className="text-small-md text-light-text-primary dark:text-dark-text-primary max-w-[60%] text-right"
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

function EditableRow({
  label,
  value,
  onChangeText,
  onBlur,
  keyboardType,
  theme,
}: {
  label: string;
  value: string;
  onChangeText: (s: string) => void;
  onBlur?: () => void;
  keyboardType?: 'default' | 'numeric';
  theme: ReturnType<typeof useTheme>['theme'];
}) {
  return (
    <View className="flex-row items-center px-4 py-2.5">
      <Text className="text-small text-light-text-secondary dark:text-dark-text-secondary w-16">
        {label}
      </Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onBlur={onBlur}
        keyboardType={keyboardType ?? 'default'}
        placeholderTextColor={theme.textMuted}
        className="flex-1 px-2 py-1.5 text-small-md text-light-text-primary dark:text-dark-text-primary text-right"
      />
    </View>
  );
}

function ToggleRow({
  label,
  description,
  value,
  onValueChange,
  theme,
}: {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  theme: ReturnType<typeof useTheme>['theme'];
}) {
  return (
    <View className="flex-row items-center justify-between px-4 py-3">
      <View className="flex-1 pr-3">
        <Text className="text-small-md text-light-text-primary dark:text-dark-text-primary">
          {label}
        </Text>
        {description && (
          <Text className="text-caption text-light-text-secondary dark:text-dark-text-secondary mt-0.5">
            {description}
          </Text>
        )}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: theme.border, true: theme.primary + '80' }}
        thumbColor={value ? theme.primary : theme.backgroundDefault}
      />
    </View>
  );
}

function ActionRow({
  label,
  value,
  onPress,
  theme,
  valueColor,
  rightIcon,
}: {
  label: string;
  value?: string;
  onPress: () => void;
  theme: ReturnType<typeof useTheme>['theme'];
  valueColor?: string;
  rightIcon?: string;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.6}
      className="flex-row items-center justify-between px-4 py-3.5"
    >
      <Text
        className="text-small-md"
        style={{ color: valueColor ?? theme.textPrimary }}
      >
        {label}
      </Text>
      <View className="flex-row items-center">
        {value && (
          <Text
            className="text-caption text-light-text-secondary dark:text-dark-text-secondary mr-2"
            numberOfLines={1}
          >
            {value}
          </Text>
        )}
        {rightIcon && (
          <MaterialCommunityIcons
            name={rightIcon as any}
            size={18}
            color={valueColor ?? theme.textMuted}
          />
        )}
      </View>
    </TouchableOpacity>
  );
}
