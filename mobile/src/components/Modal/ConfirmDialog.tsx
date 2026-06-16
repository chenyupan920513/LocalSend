import { View, Text, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  confirmColor?: string;
  cancelColor?: string;
  icon?: string;
  isDestructive?: boolean;
  theme: {
    primary: string;
    danger?: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    backgroundDefault: string;
    backgroundRoot: string;
    border: string;
  };
}

export function ConfirmDialog({
  visible,
  onClose,
  onConfirm,
  title = '确认',
  message,
  confirmText = '确认',
  cancelText = '取消',
  confirmColor,
  isDestructive = false,
  icon,
  theme,
}: ConfirmDialogProps) {
  const handleConfirm = () => {
    onConfirm();
    onClose();
  };

  const primaryColor = confirmColor || (isDestructive ? (theme.danger || '#ef4444') : theme.primary);

  return (
    <Modal
      visible={visible}
      onClose={onClose}
      title={title}
      showCloseButton={false}
      closeOnOverlayPress={false}
      theme={theme}
    >
      <View className="items-center">
        {icon && (
          <View className="mb-3">
            <MaterialCommunityIcons
              name={icon as any}
              size={32}
              color={isDestructive ? (theme.danger || '#ef4444') : theme.primary}
            />
          </View>
        )}
        <Text
          className="text-body text-center leading-[22px] mb-5"
          style={{ color: theme.textSecondary }}
        >
          {message}
        </Text>
        <View className="flex-row gap-3 w-full">
          <TouchableOpacity
            className="flex-1 py-3 rounded-sm items-center border"
            style={{ borderColor: theme.border }}
            onPress={onClose}
          >
            <Text
              className="text-body-md"
              style={{ color: theme.textSecondary }}
            >
              {cancelText}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            className="flex-1 py-3 rounded-sm items-center"
            style={{ backgroundColor: primaryColor }}
            onPress={handleConfirm}
          >
            <Text className="text-body-md text-white">{confirmText}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}
