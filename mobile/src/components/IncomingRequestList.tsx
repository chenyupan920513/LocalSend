import { TouchableOpacity, View, Text, TextInput, Modal } from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import { useTheme } from '@/hooks/useTheme';
import type { IncomingTransferRequest } from '@/types';
import { formatFileSize } from '@/lib/format';
import { useState } from 'react';

interface IncomingRequestListProps {
  requests: IncomingTransferRequest[];
  onAccept: (sessionId: string) => void;
  onReject: (sessionId: string, reason?: string) => void;
}

export function IncomingRequestList({
  requests,
  onAccept,
  onReject,
}: IncomingRequestListProps) {
  const { theme } = useTheme();
  const [rejectModalVisible, setRejectModalVisible] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [pendingRejectSessionId, setPendingRejectSessionId] = useState<string | null>(null);

  const handleReject = (sessionId: string) => {
    setPendingRejectSessionId(sessionId);
    setRejectReason('');
    setRejectModalVisible(true);
  };

  const confirmReject = () => {
    if (pendingRejectSessionId) {
      onReject(pendingRejectSessionId, rejectReason.trim() || undefined);
      setRejectModalVisible(false);
      setPendingRejectSessionId(null);
      setRejectReason('');
    }
  };

  const cancelReject = () => {
    setRejectModalVisible(false);
    setPendingRejectSessionId(null);
    setRejectReason('');
  };

  if (requests.length === 0) {
    return null;
  }

  return (
    <View className="gap-3">
      {requests.map((request) => {
        const totalSize = request.files.reduce((sum, f) => sum + f.size, BigInt(0));

        return (
          <View
            key={request.session_id}
            className="p-4 rounded-md border-2"
            style={{
              backgroundColor: theme.backgroundDefault,
              borderColor: theme.primary,
            }}
          >
            <View className="flex-row items-center mb-3">
              <MaterialCommunityIcons
                name="file-download-outline"
                size={28}
                color={theme.primary}
              />
              <View className="ml-3 flex-1">
                <Text
                  className="text-body-md font-semibold"
                  style={{ color: theme.textPrimary }}
                >
                  收到文件传输请求
                </Text>
                <Text
                  className="text-small text-light-text-secondary dark:text-dark-text-secondary mt-0.5"
                >
                  来自: {request.peer.name}
                </Text>
              </View>
            </View>

            <View
              className="p-3 rounded-sm mb-3"
              style={{ backgroundColor: theme.backgroundRoot }}
            >
              <Text
                className="text-small text-light-text-secondary dark:text-dark-text-secondary mb-1"
              >
                {request.files.length} 个文件，共 {formatFileSize(totalSize)}
              </Text>
              {request.files.slice(0, 3).map((file) => (
                <Text
                  key={file.id}
                  className="text-caption text-light-text-muted dark:text-dark-text-muted mt-0.5"
                  numberOfLines={1}
                >
                  • {file.name}
                </Text>
              ))}
              {request.files.length > 3 && (
                <Text
                  className="text-caption text-light-text-muted dark:text-dark-text-muted mt-0.5"
                >
                  还有 {request.files.length - 3} 个文件...
                </Text>
              )}
            </View>

            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => handleReject(request.session_id)}
                className="flex-1 py-3 rounded-sm items-center bg-light-background-tertiary dark:bg-dark-background-tertiary active:opacity-80"
              >
                <Text
                  className="text-body-md font-semibold"
                  style={{ color: theme.textSecondary }}
                >
                  拒绝
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => onAccept(request.session_id)}
                className="flex-1 py-3 rounded-sm items-center active:opacity-80"
                style={{ backgroundColor: theme.primary }}
              >
                <Text
                  className="text-body-md font-semibold"
                  style={{ color: theme.buttonPrimaryText }}
                >
                  接受
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}
      <Modal
        visible={rejectModalVisible}
        transparent
        animationType="fade"
        onRequestClose={cancelReject}
      >
        <View
          className="flex-1 bg-black/50 justify-center items-center p-6"
        >
          <View
            className="rounded-md p-5 w-full"
            style={{
              backgroundColor: theme.backgroundDefault,
              maxWidth: 400,
            }}
          >
            <Text
              className="font-title mb-3"
              style={{ color: theme.textPrimary }}
            >
              拒绝传输
            </Text>
            <Text
              className="text-small text-light-text-secondary dark:text-dark-text-secondary mb-4"
            >
              可选：输入拒绝原因
            </Text>
            <TextInput
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder="例如：暂时不需要、文件过大..."
              placeholderTextColor={theme.textMuted}
              className="border border-light-border dark:border-dark-border rounded-sm p-3 text-small bg-light-background-root dark:bg-dark-background-root mb-5"
              style={{ color: theme.textPrimary }}
              multiline
              numberOfLines={3}
            />
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={cancelReject}
                className="flex-1 py-3 rounded-sm items-center bg-light-background-tertiary dark:bg-dark-background-tertiary active:opacity-80"
              >
                <Text
                  className="text-body-md font-semibold"
                  style={{ color: theme.textSecondary }}
                >
                  取消
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={confirmReject}
                className="flex-1 py-3 rounded-sm items-center active:opacity-80"
                style={{ backgroundColor: theme.error }}
              >
                <Text
                  className="text-body-md font-semibold"
                  style={{ color: '#fff' }}
                >
                  确认拒绝
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
