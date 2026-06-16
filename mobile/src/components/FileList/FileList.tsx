import { View, Text } from 'react-native';
import { FileItem } from './FileItem';
import type { TransferFile } from '@/types';
import { formatFileSize } from '@/lib/format';

export interface FileListProps {
  files: TransferFile[];
  maxVisible?: number;
  showTotalSize?: boolean;
  selectedFiles?: TransferFile[];
  onSelectFile?: (file: TransferFile) => void;
  onRemoveFile?: (fileId: string) => void;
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


export function FileList({
  files,
  maxVisible = 3,
  showTotalSize = true,
  selectedFiles = [],
  onSelectFile,
  onRemoveFile,
  theme,
}: FileListProps) {
  if (files.length === 0) {
    return null;
  }

  const totalSize = files.reduce((sum, f) => sum + f.size, BigInt(0));
  const visibleFiles = files.slice(0, maxVisible);
  const remainingCount = files.length - maxVisible;
  const selectedIds = new Set(selectedFiles.map(f => f.id));

  const isMultiSelectMode = !!onSelectFile;

  return (
    <View className="gap-1">
      {showTotalSize && (
        <Text
          className="text-small mb-2"
          style={{ color: theme.textSecondary }}
        >
          {isMultiSelectMode && selectedFiles.length > 0
            ? `已选择 ${selectedFiles.length} / ${files.length} 个文件，`
            : `${files.length} 个文件，`
          }
          共 {formatFileSize(totalSize)}
        </Text>
      )}
      {visibleFiles.map((file) => (
        <FileItem
          key={file.id}
          file={file}
          isSelected={selectedIds.has(file.id)}
          onSelect={onSelectFile}
          onRemove={onRemoveFile}
          theme={theme}
        />
      ))}
      {remainingCount > 0 && (
        <Text
          className="text-caption mt-1"
          style={{ color: theme.textMuted }}
        >
          还有 {remainingCount} 个文件...
        </Text>
      )}
    </View>
  );
}
