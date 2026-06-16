import { View, Text } from 'react-native';
import type { ProgressBarProps } from './types';

export function ProgressBar({
  progress,
  height = 4,
  color,
  backgroundColor,
  showLabel = false,
  labelStyle,
  theme,
}: ProgressBarProps) {
  const clampedProgress = Math.min(100, Math.max(0, progress));
  const barColor = color || theme.primary;

  return (
    <View className="w-full">
      {showLabel && (
        <Text
          className="text-small-md text-right mb-1"
          style={[{ color: theme.textPrimary }, labelStyle]}
        >
          {clampedProgress.toFixed(0)}%
        </Text>
      )}
      <View
        className="w-full overflow-hidden"
        style={{
          height,
          backgroundColor: backgroundColor || theme.border,
          borderRadius: height / 2,
        }}
      >
        <View
          className="h-full"
          style={{
            width: `${clampedProgress}%`,
            backgroundColor: barColor,
            borderRadius: height / 2,
          }}
        />
      </View>
    </View>
  );
}
