import { TouchableOpacity, View, Text } from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import type { TransferFile } from '@/types';
import { formatFileSize } from '@/lib/format';

function getFileIcon(mimeType?: string): string {
  if (!mimeType) return 'file-outline';

  if (mimeType.startsWith('image/')) return 'image-outline';
  if (mimeType.startsWith('video/')) return 'video-outline';
  if (mimeType.startsWith('audio/')) return 'music-note-outline';
  if (mimeType.includes('pdf')) return 'file-pdf-box';
  if (mimeType.includes('zip') || mimeType.includes('rar') || mimeType.includes('7z')) return 'folder-zip-outline';
  if (mimeType.includes('text') || mimeType.includes('document')) return 'file-document-outline';

  return 'file-outline';
}

export interface FileItemProps {
  file: TransferFile;
  showSize?: boolean;
  showIcon?: boolean;
  isSelected?: boolean;
  onSelect?: (file: TransferFile) => void;
  onRemove?: (fileId: string) => void;
  theme: {
    primary: string;
    success?: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    backgroundDefault: string;
    backgroundRoot: string;
    border: string;
  };
}

export function FileItem({
  file,
  showSize = true,
  showIcon = true,
  isSelected = false,
  onSelect,
  onRemove,
  theme,
}: FileItemProps) {
  const handlePress = () => {
    onSelect?.(file);
  };

  const handleRemove = (e: any) => {
    e.stopPropagation();
    onRemove?.(file.id);
  };

  const content = (
    <View className="flex-row items-center p-2.5 rounded-lg bg-light-background-root dark:bg-dark-background-root">
      {onSelect && (
        <TouchableOpacity onPress={handlePress} className="mr-2">
          <MaterialCommunityIcons
            name={isSelected ? 'checkbox-marked' : 'checkbox-blank-outline'}
            size={20}
            color={isSelected ? (theme.success || theme.primary) : theme.textMuted}
          />
        </TouchableOpacity>
      )}
      {showIcon && (
        <MaterialCommunityIcons
          name={getFileIcon(file.mime_type) as any}
          size={20}
          color={theme.primary}
          className="mr-2.5"
        />
      )}
      <View className="flex-1">
        <Text
          className="text-small text-light-text-primary dark:text-dark-text-primary"
          numberOfLines={1}
          ellipsizeMode="middle"
        >
          {file.name}
        </Text>
        {showSize && (
          <Text className="text-caption text-light-text-muted dark:text-dark-text-muted mt-0.5">
            {formatFileSize(file.size)}
          </Text>
        )}
      </View>
      {onRemove && (
        <TouchableOpacity onPress={handleRemove} className="p-1">
          <MaterialCommunityIcons
            name="close"
            size={16}
            color={theme.textMuted}
          />
        </TouchableOpacity>
      )}
    </View>
  );

  if (onSelect) {
    return content;
  }

  return content;
}
