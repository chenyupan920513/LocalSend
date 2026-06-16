import { useCallback, useState } from 'react';
import { View, Text, Platform } from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import type { TransferFile } from '@/types/transfer';

export interface FileDropZoneProps {
  onFilesDropped: (files: TransferFile[]) => void;
  accept?: string[];
  disabled?: boolean;
  theme: {
    primary: string;
    success?: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    backgroundDefault: string;
    backgroundRoot: string;
    border: string;
    error?: string;
  };
}

export function FileDropZone({
  onFilesDropped,
  accept: _accept,
  disabled = false,
  theme,
}: FileDropZoneProps) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = useCallback((e: any) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled) {
      setIsDragging(true);
    }
  }, [disabled]);

  const handleDrop = useCallback((e: any) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (disabled) return;

    const files = e.dataTransfer?.files || e.nativeEvent?.dataTransfer?.files;
    if (!files || files.length === 0) return;

    const transferFiles: TransferFile[] = Array.from(files).map((file: any, index: number) => ({
      id: `${Date.now()}-${index}`,
      name: file.name,
      size: file.size || 0,
      mime_type: file.type || 'application/octet-stream',
      path: Platform.OS !== 'web' ? file.path : undefined,
    }));

    onFilesDropped(transferFiles);
  }, [disabled, onFilesDropped]);

  const borderColor = isDragging ? (theme.success || theme.primary) : theme.border;
  const backgroundColor = isDragging
    ? `${theme.success || theme.primary}10`
    : theme.backgroundDefault;

  return (
    <View
      onTouchStart={handleDragOver}
      onTouchEnd={handleDrop}
      onResponderGrant={handleDragOver}
      onResponderRelease={handleDrop}
      className="p-6 items-center justify-center border-2 border-dashed rounded-md min-h-[120px]"
      style={{
        borderColor,
        backgroundColor,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <MaterialCommunityIcons
        name={isDragging ? 'file-upload' : 'file-upload-outline'}
        size={40}
        color={isDragging ? (theme.success || theme.primary) : theme.textMuted}
      />
      <Text
        className="mt-3 text-body font-medium"
        style={{ color: theme.textPrimary }}
      >
        {isDragging ? '释放以添加文件' : '拖拽文件到此处'}
      </Text>
      <Text
        className="mt-1 text-small"
        style={{ color: theme.textMuted }}
      >
        或点击选择文件
      </Text>
    </View>
  );
}
