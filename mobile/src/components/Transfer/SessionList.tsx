import { TouchableOpacity, View, Text } from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import { ProgressBar } from './ProgressBar';
import type { TransferSession, TransferStatus } from '@/types';
import type { SessionItemProps, SessionListProps } from './types';

const statusConfig: Record<
  TransferStatus,
  { label: string; icon: string; color: string }
> = {
  pending: { label: '等待中', icon: 'clock-outline', color: '#999' },
  inprogress: { label: '传输中', icon: 'progress-upload', color: '#3498db' },
  completed: { label: '已完成', icon: 'check-circle', color: '#27ae60' },
  failed: { label: '失败', icon: 'close-circle', color: '#e74c3c' },
  cancelled: { label: '已取消', icon: 'cancel', color: '#f39c12' },
};

function calculateProgress(session: TransferSession): number {
  if (session.total_size === BigInt(0)) return 0;
  return Math.round(Number(session.transferred_size * BigInt(100) / session.total_size));
}

export function SessionItem({ session, onCancel, theme }: SessionItemProps) {
  const config = statusConfig[session.status];
  const canCancel = ['pending', 'inprogress'].includes(session.status);
  const showProgress = ['inprogress', 'completed'].includes(session.status);
  const progress = calculateProgress(session);

  return (
    <View className="p-3 rounded-xl border border-light-border dark:border-dark-border bg-light-background-default dark:bg-dark-background-default">
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center flex-1">
          <MaterialCommunityIcons
            name={config.icon as any}
            size={24}
            color={config.color}
          />
          <View className="ml-3 flex-1">
            <Text className="font-small-md text-light-text-primary dark:text-dark-text-primary">
              {session.files.length} 个文件
            </Text>
            <Text className="text-caption text-light-text-secondary dark:text-dark-text-secondary mt-0.5">
              {config.label}
            </Text>
          </View>
        </View>
        <View className="items-end">
          {session.status === 'inprogress' && (
            <Text className="font-small-md text-brand-600 dark:text-brand-400">
              {progress}%
            </Text>
          )}
          {canCancel && onCancel && (
            <TouchableOpacity
              onPress={() => onCancel(session.id)}
              className="mt-1 p-1"
            >
              <MaterialCommunityIcons
                name="close-circle"
                size={20}
                color={theme.textMuted}
              />
            </TouchableOpacity>
          )}
        </View>
      </View>
      {showProgress && (
        <View className="mt-2">
          <ProgressBar
            progress={progress}
            color={session.status === 'completed' ? theme.success : theme.primary}
            theme={theme}
          />
        </View>
      )}
    </View>
  );
}

export function SessionList({
  sessions,
  onCancelSession,
  theme,
}: SessionListProps) {
  if (sessions.length === 0) {
    return (
      <View className="p-6 items-center rounded-xl border border-light-border dark:border-dark-border bg-light-background-default dark:bg-dark-background-default">
        <MaterialCommunityIcons
          name="file-send-outline"
          size={32}
          color={theme.textMuted}
        />
        <Text className="mt-2 text-small text-light-text-secondary dark:text-dark-text-secondary">
          暂无传输任务
        </Text>
      </View>
    );
  }

  return (
    <View className="gap-2">
      {sessions.map((session) => (
        <SessionItem
          key={session.id}
          session={session}
          onCancel={onCancelSession}
          theme={theme}
        />
      ))}
    </View>
  );
}
