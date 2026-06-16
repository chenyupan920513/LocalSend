import { Modal as RNModal, View, Text, TouchableOpacity, Pressable } from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import type { ReactNode } from 'react';

export interface ModalProps {
  visible: boolean;
  onClose?: () => void;
  title?: string;
  children: ReactNode;
  showCloseButton?: boolean;
  closeOnOverlayPress?: boolean;
  theme: {
    primary: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    backgroundDefault: string;
    backgroundRoot: string;
    border: string;
  };
}

export function Modal({
  visible,
  onClose,
  title,
  children,
  showCloseButton = true,
  closeOnOverlayPress = true,
  theme,
}: ModalProps) {
  const handleOverlayPress = () => {
    if (closeOnOverlayPress && onClose) {
      onClose();
    }
  };

  return (
    <RNModal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable className="flex-1 bg-black/50 justify-center items-center p-5" onPress={handleOverlayPress}>
        <Pressable
          className="w-full max-w-[400px] rounded-2xl border overflow-hidden"
          style={{
            backgroundColor: theme.backgroundDefault,
            borderColor: theme.border,
          }}
          onPress={(e) => e.stopPropagation()}
        >
          {(title || showCloseButton) && (
            <View
              className="flex-row items-center justify-between px-4 py-3 border-b"
              style={{ borderBottomColor: theme.border }}
            >
              {title && (
                <Text
                  className="font-title flex-1"
                  style={{ color: theme.textPrimary }}
                >
                  {title}
                </Text>
              )}
              {showCloseButton && onClose && (
                <TouchableOpacity onPress={onClose} className="p-1">
                  <MaterialCommunityIcons
                    name="close"
                    size={20}
                    color={theme.textMuted}
                  />
                </TouchableOpacity>
              )}
            </View>
          )}
          <View className="p-4">{children}</View>
        </Pressable>
      </Pressable>
    </RNModal>
  );
}
