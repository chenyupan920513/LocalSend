import { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Modal,
} from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import { FileList } from '../FileList';
import type { AppPeerDevice, AppTransferFile } from '@/features/platform/type-adapter';

export interface IncomingRequest {
  sessionId: string;
  peer: AppPeerDevice;
  files: AppTransferFile[];
  totalSize: number;
}

export interface IncomingRequestModalProps {
  visible: boolean;
  request: IncomingRequest | null;
  onAccept: (requestId: string) => void;
  onReject: (requestId: string, reason?: string) => void;
  onClose: () => void;
  theme: {
    primary: string;
    error: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    backgroundDefault: string;
    backgroundRoot: string;
    backgroundTertiary: string;
    border: string;
    buttonPrimaryText: string;
  };
}

export function IncomingRequestModal({
  visible,
  request,
  onAccept,
  onReject,
  onClose,
  theme,
}: IncomingRequestModalProps) {
  const [showRejectInput, setShowRejectInput] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  if (!request) return null;

  const handleReject = () => {
    if (showRejectInput) {
      onReject(request.sessionId, rejectReason.trim() || undefined);
      resetRejectState();
    } else {
      setShowRejectInput(true);
    }
  };

  const handleCancelReject = () => {
    resetRejectState();
  };

  const resetRejectState = () => {
    setShowRejectInput(false);
    setRejectReason('');
  };

  const handleClose = () => {
    resetRejectState();
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <View className="flex-1 bg-black/50 justify-center items-center p-6">
        <View className="w-full max-w-sm rounded-xl p-5 bg-light-background-default dark:bg-dark-background-default">
          {/* Header */}
          <View className="flex-row items-center mb-4">
            <MaterialCommunityIcons
              name="file-download-outline"
              size={28}
              color={theme.primary}
            />
            <View className="ml-3 flex-1">
              <Text className="font-h4 text-light-text-primary dark:text-dark-text-primary">
                收到文件传输请求
              </Text>
              <Text className="text-caption text-light-text-secondary dark:text-dark-text-secondary mt-0.5">
                来自: {request.peer.name}
              </Text>
            </View>
          </View>

          {/* File List */}
          <View className="p-3 rounded-lg mb-4 bg-light-background-root dark:bg-dark-background-root">
            <FileList
              files={request.files as any}
              showTotalSize
              theme={theme}
            />
          </View>

          {/* Reject Reason Input */}
          {showRejectInput && (
            <View className="mb-4">
              <Text className="text-small text-light-text-secondary dark:text-dark-text-secondary mb-2">
                可选：输入拒绝原因
              </Text>
              <TextInput
                value={rejectReason}
                onChangeText={setRejectReason}
                placeholder="例如：暂时不需要、文件过大..."
                placeholderTextColor={theme.textMuted}
                className="border border-light-border dark:border-dark-border rounded-lg p-3 text-small text-light-text-primary dark:text-dark-text-primary bg-light-background-root dark:bg-dark-background-root"
                style={{ minHeight: 80, textAlignVertical: 'top' }}
                multiline
                numberOfLines={3}
              />
            </View>
          )}

          {/* Actions */}
          <View className="flex-row gap-3">
            {showRejectInput ? (
              <>
                <TouchableOpacity
                  onPress={handleCancelReject}
                  className="flex-1 py-3 rounded-lg items-center bg-light-background-tertiary dark:bg-dark-background-tertiary active:opacity-80"
                >
                  <Text className="font-small-md text-light-text-secondary dark:text-dark-text-secondary">
                    取消
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleReject}
                  className="flex-1 py-3 rounded-lg items-center bg-error active:opacity-80"
                >
                  <Text className="font-small-md text-white">
                    确认拒绝
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity
                  onPress={handleReject}
                  className="flex-1 py-3 rounded-lg items-center bg-light-background-tertiary dark:bg-dark-background-tertiary active:opacity-80"
                >
                  <Text className="font-small-md text-light-text-secondary dark:text-dark-text-secondary">
                    拒绝
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => onAccept(request.sessionId)}
                  className="flex-1 py-3 rounded-lg items-center active:opacity-80"
                  style={{ backgroundColor: theme.primary }}
                >
                  <Text
                    className="font-small-md"
                    style={{ color: theme.buttonPrimaryText }}
                  >
                    接受
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}
