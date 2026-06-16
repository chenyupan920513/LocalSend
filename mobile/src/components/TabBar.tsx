import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';

export type TabKey = 'peers' | 'transfers' | 'settings';

const TABS: { key: TabKey; label: string; icon: string }[] = [
  { key: 'peers', label: '设备', icon: '📡' },
  { key: 'transfers', label: '传输', icon: '📤' },
  { key: 'settings', label: '设置', icon: '⚙️' },
];

export interface TabBarProps {
  active: TabKey;
  onChange: (key: TabKey) => void;
  theme: {
    backgroundDefault: string;
    border: string;
    textPrimary: string;
    textMuted: string;
    primary: string;
  };
}

export function TabBar({ active, onChange, theme }: TabBarProps) {
  return (
    <View
      className="flex-row border-t"
      style={{
        backgroundColor: theme.backgroundDefault,
        borderTopColor: theme.border,
      }}
    >
      {TABS.map((tab) => {
        const isActive = tab.key === active;
        return (
          <TouchableOpacity
            key={tab.key}
            className="flex-1 items-center py-2.5"
            onPress={() => onChange(tab.key)}
            activeOpacity={0.7}
          >
            <Text
              className="text-[22px] mb-0.5"
              style={{ opacity: isActive ? 1 : 0.6 }}
            >
              {tab.icon}
            </Text>
            <Text
              className="text-caption"
              style={{
                color: isActive ? theme.primary : theme.textMuted,
                fontWeight: isActive ? '600' : '400',
              }}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
