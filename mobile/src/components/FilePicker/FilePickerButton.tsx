import { View, Text, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import type { TransferFile } from '@/types';
import { formatFileSize } from '@/lib/format';

export interface FilePickerButtonProps {
  files: TransferFile[];
  onPickFiles: () => void;
  onClearFiles?: () => void;
  onRemoveFile?: (fileId: string) => void;
  maxVisible?: number;
  theme: {
    primary: string;
    success: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    backgroundDefault: string;
    backgroundRoot: string;
    border: string;
  };
}

export function FilePickerButton({
  files,
  onPickFiles,
  onClearFiles,
  onRemoveFile,
  maxVisible = 3,
  theme,
}: FilePickerButtonProps) {
  const totalSize = files.reduce((sum, f) => sum + f.size, BigInt(0));
  const visibleFiles = files.slice(0, maxVisible);
  const remainingCount = files.length - maxVisible;

  return (
    <View>
      <TouchableOpacity
        className="flex-row items-center justify-center py-3 px-4 rounded-lg gap-2 active:opacity-80"
        style={{ backgroundColor: theme.primary }}
        onPress={onPickFiles}
      >
        <MaterialCommunityIcons name="file-upload-outline" size={24} color="#fff" />
        <Text className="font-small-md text-white">
          {files.length > 0 ? '添加更多文件' : '选择要发送的文件'}
        </Text>
      </TouchableOpacity>

      {files.length > 0 && (
        <View className="mt-3 p-3 rounded-lg border border-light-border dark:border-dark-border bg-light-background-default dark:bg-dark-background-default">
          <View className="flex-row items-center justify-between mb-2">
            <Text className="font-small-md text-light-text-primary dark:text-dark-text-primary">
              已选择 {files.length} 个文件，共 {formatFileSize(totalSize)}
            </Text>
            {onClearFiles && (
              <TouchableOpacity onPress={onClearFiles}>
                <MaterialCommunityIcons name="close-circle-outline" size={20} color={theme.textSecondary} />
              </TouchableOpacity>
            )}
          </View>

          {visibleFiles.map((file) => (
            <View key={file.id} className="flex-row items-center py-1.5">
              <MaterialCommunityIcons
                name="file-outline"
                size={16}
                color={theme.primary}
                className="mr-2"
              />
              <View className="flex-1">
                <Text
                  className="text-small text-light-text-primary dark:text-dark-text-primary"
                  numberOfLines={1}
                  ellipsizeMode="middle"
                >
                  {file.name}
                </Text>
                <Text className="text-caption text-light-text-muted dark:text-dark-text-muted mt-0.5">
                  {formatFileSize(file.size)}
                </Text>
              </View>
              {onRemoveFile && (
                <TouchableOpacity onPress={() => onRemoveFile(file.id)}>
                  <MaterialCommunityIcons name="close" size={16} color={theme.textMuted} />
                </TouchableOpacity>
              )}
            </View>
          ))}

          {remainingCount > 0 && (
            <Text className="text-caption text-light-text-muted dark:text-dark-text-muted mt-1">
              还有 {remainingCount} 个文件...
            </Text>
          )}
        </View>
      )}
    </View>
  );
}
