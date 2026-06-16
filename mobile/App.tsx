import 'global.css';

import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { MobileCoreProvider } from '@/contexts/MobileCoreContext';
import { TabBar, type TabKey } from '@/components/TabBar';
import { useTheme } from '@/hooks/useTheme';
import { PeersScreen } from '@/screens/PeersScreen';
import { TransfersScreen } from '@/screens/TransfersScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { LocalSendNative } from '@/features/core/native';

type GateState = 'loading' | 'needs-choice' | 'ready';

function StorageFolderGate({ children }: { children: React.ReactNode }) {
  const { theme, isDark } = useTheme();
  const [state, setState] = useState<GateState>('loading');
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'android') {
      setState('ready');
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const folder = await LocalSendNative.getSaveFolder();
        if (cancelled) return;
        setState(folder ? 'ready' : 'needs-choice');
      } catch {
        // Native module not present — treat as ready and let the rest of the
        // app surface any real error. The picker UI is Android-only.
        if (!cancelled) setState('ready');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handlePick = async () => {
    setPicking(true);
    try {
      const folder = await LocalSendNative.pickSaveFolder();
      // Null means the user cancelled — leave the gate open so they can
      // either pick a folder or fall back to private storage.
      if (folder) setState('ready');
    } finally {
      setPicking(false);
    }
  };

  const handleSkip = () => {
    // Use the app-private fallback dir. User can change it later from Settings.
    setState('ready');
  };

  if (state === 'ready') return <>{children}</>;

  return (
    <View
      className="flex-1 items-center justify-center px-8"
      style={{ backgroundColor: theme.backgroundRoot }}
    >
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <Text
        className="text-h2 font-semibold text-center mb-3"
        style={{ color: theme.text }}
      >
        选择保存接收文件的位置
      </Text>
      <Text
        className="text-body text-center mb-8"
        style={{ color: theme.textSecondary }}
      >
        选一个文件夹后,收到的文件会自动保存到那里。
        {'\n'}
        现在不选也可以,文件会保存到应用私有目录。
      </Text>

      <TouchableOpacity
        disabled={picking}
        onPress={handlePick}
        className="w-full py-3.5 rounded-xl items-center mb-3"
        style={{ backgroundColor: theme.primary }}
      >
        {picking ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text className="text-body font-semibold" style={{ color: '#fff' }}>
            选择文件夹
          </Text>
        )}
      </TouchableOpacity>

      <TouchableOpacity
        disabled={picking}
        onPress={handleSkip}
        className="w-full py-3.5 rounded-xl items-center"
        style={{ backgroundColor: theme.surface }}
      >
        <Text className="text-body" style={{ color: theme.textSecondary }}>
          暂不选择（使用应用私有目录）
        </Text>
      </TouchableOpacity>
    </View>
  );
}

function RootShell() {
  const [tab, setTab] = useState<TabKey>('peers');
  const { theme, isDark } = useTheme();

  return (
    <View
      className="flex-1"
      style={{ backgroundColor: theme.backgroundRoot }}
    >
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <View className="flex-1">
        <View
          style={{
            flex: tab === 'peers' ? 1 : 0,
            display: tab === 'peers' ? 'flex' : 'none',
          }}
        >
          <PeersScreen />
        </View>
        <View
          style={{
            flex: tab === 'transfers' ? 1 : 0,
            display: tab === 'transfers' ? 'flex' : 'none',
          }}
        >
          <TransfersScreen />
        </View>
        {tab === 'settings' && <SettingsScreen />}
      </View>
      <TabBar active={tab} onChange={setTab} theme={theme} />
    </View>
  );
}

export default function App() {
  return (
    <MobileCoreProvider>
      <StorageFolderGate>
        <RootShell />
      </StorageFolderGate>
    </MobileCoreProvider>
  );
}
