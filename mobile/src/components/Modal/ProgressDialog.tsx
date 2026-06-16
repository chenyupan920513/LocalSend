import { View, Text, ActivityIndicator } from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import { Modal } from './Modal';
import { ProgressBar } from '../Transfer/ProgressBar';

export interface ProgressDialogProps {
  visible: boolean;
  title?: string;
  message?: string;
  progress?: number;
  showProgress?: boolean;
  status?: 'loading' | 'processing' | 'success' | 'error';
  statusMessage?: string;
  theme: {
    primary: string;
    success?: string;
    danger?: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    backgroundDefault: string;
    backgroundRoot: string;
    border: string;
  };
}

const statusIcons: Record<string, string> = {
  loading: 'loading',
  processing: 'cog',
  success: 'check-circle',
  error: 'alert-circle',
};

const statusColors: Record<string, string> = {
  loading: 'primary',
  processing: 'primary',
  success: 'success',
  error: 'danger',
};

export function ProgressDialog({
  visible,
  title = '处理中',
  message,
  progress,
  showProgress = false,
  status = 'loading',
  statusMessage,
  theme,
}: ProgressDialogProps) {
  const iconName = statusIcons[status] || 'loading';
  const iconColor = theme[statusColors[status] as keyof typeof theme] || theme.primary;

  return (
    <Modal
      visible={visible}
      onClose={() => {}}
      title={title}
      showCloseButton={false}
      closeOnOverlayPress={false}
      theme={theme}
    >
      <View className="items-center py-2">
        {status === 'loading' ? (
          <ActivityIndicator
            size="large"
            color={theme.primary}
            className="my-4"
          />
        ) : status === 'success' || status === 'error' ? (
          <View className="my-4">
            <MaterialCommunityIcons
              name={iconName as any}
              size={48}
              color={iconColor as any}
            />
          </View>
        ) : (
          <View className="my-4">
            <MaterialCommunityIcons
              name={iconName as any}
              size={48}
              color={iconColor}
              className="animate-spin"
            />
          </View>
        )}

        {message && (
          <Text
            className="text-body text-center leading-[22px]"
            style={{ color: theme.textSecondary }}
          >
            {message}
          </Text>
        )}

        {showProgress && progress !== undefined && (
          <View className="w-full mt-4">
            <ProgressBar
              progress={progress}
              showLabel
              theme={theme as any}
            />
          </View>
        )}

        {statusMessage && (
          <Text
            className="text-small text-center mt-3"
            style={{ color: theme.textMuted }}
          >
            {statusMessage}
          </Text>
        )}
      </View>
    </Modal>
  );
}
