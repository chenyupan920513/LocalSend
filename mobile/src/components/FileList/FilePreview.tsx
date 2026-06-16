// ============================================================
// 文件预览组件
// 支持图片预览和文件图标显示
// ============================================================

import React, { useState } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ViewStyle,
  ActivityIndicator,
} from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import type { TransferFile } from '@/types';
import { formatFileSize } from '@/lib/format';
import { useResponsive } from '@/hooks/useResponsive';

// =============================================================================
// Types
// =============================================================================

interface FilePreviewProps {
  file: TransferFile;
  /** 是否可删除 */
  removable?: boolean;
  /** 删除回调 */
  onRemove?: () => void;
  /** 点击回调 */
  onPress?: () => void;
  /** 是否选中 */
  selected?: boolean;
  /** 自定义样式 */
  style?: ViewStyle;
  /** 紧凑模式 */
  compact?: boolean;
}

interface FilePreviewGridProps {
  files: TransferFile[];
  onRemoveFile?: (fileId: string) => void;
  onPressFile?: (file: TransferFile) => void;
  selectedFileIds?: string[];
  /** 每行显示的列数 */
  columns?: number;
  /** 紧凑模式 */
  compact?: boolean;
}

// =============================================================================
// 文件类型映射
// =============================================================================

const FILE_TYPE_MAP: Record<string, { icon: string; color: string }> = {
  // 图片
  'image': { icon: 'image', color: '#3498db' },
  // 视频
  'video': { icon: 'video', color: '#e74c3c' },
  // 音频
  'audio': { icon: 'music', color: '#9b59b6' },
  // 文档
  'application/pdf': { icon: 'file-pdf-box', color: '#e74c3c' },
  'application/msword': { icon: 'file-word', color: '#3498db' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { icon: 'file-word', color: '#3498db' },
  'application/vnd.ms-excel': { icon: 'file-excel', color: '#27ae60' },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { icon: 'file-excel', color: '#27ae60' },
  'application/vnd.ms-powerpoint': { icon: 'file-powerpoint', color: '#e67e22' },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': { icon: 'file-powerpoint', color: '#e67e22' },
  'text/plain': { icon: 'file-document', color: '#95a5a6' },
  // 压缩包
  'application/zip': { icon: 'zip-box', color: '#f39c12' },
  'application/x-rar-compressed': { icon: 'zip-box', color: '#f39c12' },
  'application/x-7z-compressed': { icon: 'zip-box', color: '#f39c12' },
  // 代码文件
  'text/javascript': { icon: 'code-json', color: '#f39c12' },
  'application/json': { icon: 'code-json', color: '#f39c12' },
  'text/html': { icon: 'language-html5', color: '#e67e22' },
  'text/css': { icon: 'language-css3', color: '#3498db' },
};

// =============================================================================
// 工具函数
// =============================================================================

function getFileTypeInfo(mimeType: string): { icon: string; color: string } {
  // 直接匹配
  if (FILE_TYPE_MAP[mimeType]) {
    return FILE_TYPE_MAP[mimeType];
  }

  // 按类型前缀匹配
  const typePrefix = mimeType.split('/')[0];
  if (FILE_TYPE_MAP[typePrefix]) {
    return FILE_TYPE_MAP[typePrefix];
  }

  // 默认
  return { icon: 'file', color: '#95a5a6' };
}

function isImageFile(mimeType: string): boolean {
  return mimeType.startsWith('image/');
}

// =============================================================================
// FilePreview 组件
// =============================================================================

export function FilePreview({
  file,
  removable = true,
  onRemove,
  onPress,
  selected = false,
  style,
  compact,
}: FilePreviewProps) {
  const { isMobile } = useResponsive();
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);

  const isCompact = compact ?? isMobile;
  const isImage = isImageFile(file.mime_type);
  const fileTypeInfo = getFileTypeInfo(file.mime_type);

  // 尺寸计算
  const containerSize = isCompact ? 80 : 100;
  const iconSize = isCompact ? 32 : 40;

  const handleRemove = (e: any) => {
    e.stopPropagation();
    onRemove?.();
  };

  return (
    <TouchableOpacity
      className="rounded-sm overflow-hidden border border-gray-200"
      style={[
        {
          width: containerSize,
          backgroundColor: selected ? '#e3f2fd' : '#f5f5f5',
        },
        style,
      ]}
      onPress={onPress}
      activeOpacity={0.8}
    >
      {/* 预览区域 */}
      <View
        className="bg-gray-200 justify-center items-center relative"
        style={{ height: containerSize * 0.6 }}
      >
        {isImage && file.path ? (
          <>
            {!imageLoaded && !imageError && (
              <ActivityIndicator size="small" color="#999" />
            )}
            {imageError ? (
              <MaterialCommunityIcons
                name="image-broken"
                size={iconSize}
                color="#999"
              />
            ) : (
              <Image
                source={{ uri: file.path }}
                className="rounded-t-sm"
                style={{ width: containerSize, height: containerSize * 0.6 }}
                resizeMode="cover"
                onLoad={() => setImageLoaded(true)}
                onError={() => setImageError(true)}
              />
            )}
          </>
        ) : (
          <MaterialCommunityIcons
            name={fileTypeInfo.icon as any}
            size={iconSize}
            color={fileTypeInfo.color}
          />
        )}

        {/* 删除按钮 */}
        {removable && onRemove && (
          <TouchableOpacity
            className="absolute top-1 right-1 bg-white rounded-full"
            onPress={handleRemove}
            hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
          >
            <MaterialCommunityIcons
              name="close-circle"
              size={isCompact ? 18 : 20}
              color="#e74c3c"
            />
          </TouchableOpacity>
        )}
      </View>

      {/* 文件信息 */}
      <View className="p-1.5 bg-gray-50">
        <Text
          className="text-gray-800 font-medium"
          style={{ fontSize: isCompact ? 10 : 11 }}
          numberOfLines={1}
          ellipsizeMode="middle"
        >
          {file.name}
        </Text>
        <Text
          className="text-gray-400 mt-0.5"
          style={{ fontSize: isCompact ? 9 : 10 }}
        >
          {formatFileSize(file.size)}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

// =============================================================================
// FilePreviewGrid 组件
// =============================================================================

export function FilePreviewGrid({
  files,
  onRemoveFile,
  onPressFile,
  selectedFileIds = [],
  columns,
  compact,
}: FilePreviewGridProps) {
  const { isMobile, isTablet, width } = useResponsive();

  // 自动计算列数
  const computedColumns = columns ?? (() => {
    if (isMobile) return 4;
    if (isTablet) return 6;
    return 8;
  })();

  const gap = isMobile ? 8 : 12;
  const itemWidth = (width - 32 - (computedColumns - 1) * gap) / computedColumns;

  return (
    <View className="flex-row flex-wrap" style={{ gap }}>
      {files.map((file) => (
        <View
          key={file.id}
          className="items-center"
          style={{ width: itemWidth }}
        >
          <FilePreview
            file={file}
            removable={!!onRemoveFile}
            onRemove={() => onRemoveFile?.(file.id)}
            onPress={() => onPressFile?.(file)}
            selected={selectedFileIds.includes(file.id)}
            compact={compact}
          />
        </View>
      ))}
    </View>
  );
}

// =============================================================================
// FilePreviewList 组件
// =============================================================================

interface FilePreviewListProps {
  files: TransferFile[];
  onRemoveFile?: (fileId: string) => void;
  onPressFile?: (file: TransferFile) => void;
  selectedFileIds?: string[];
  /** 紧凑模式 */
  compact?: boolean;
}

export function FilePreviewList({
  files,
  onRemoveFile,
  onPressFile,
  selectedFileIds = [],
  compact,
}: FilePreviewListProps) {
  const { isMobile } = useResponsive();
  const isCompact = compact ?? isMobile;

  return (
    <View className="gap-2">
      {files.map((file) => (
        <FilePreviewListItem
          key={file.id}
          file={file}
          onRemove={() => onRemoveFile?.(file.id)}
          onPress={() => onPressFile?.(file)}
          selected={selectedFileIds.includes(file.id)}
          compact={isCompact}
        />
      ))}
    </View>
  );
}

// =============================================================================
// FilePreviewListItem 组件
// =============================================================================

interface FilePreviewListItemProps {
  file: TransferFile;
  onRemove?: () => void;
  onPress?: () => void;
  selected?: boolean;
  compact?: boolean;
}

function FilePreviewListItem({
  file,
  onRemove,
  onPress,
  selected,
  compact,
}: FilePreviewListItemProps) {
  const fileTypeInfo = getFileTypeInfo(file.mime_type);
  const iconSize = compact ? 24 : 32;

  return (
    <TouchableOpacity
      className="flex-row items-center rounded-sm border border-gray-200"
      style={[
        {
          backgroundColor: selected ? '#e3f2fd' : '#f5f5f5',
          padding: compact ? 8 : 12,
        },
      ]}
      onPress={onPress}
      activeOpacity={0.8}
    >
      <MaterialCommunityIcons
        name={fileTypeInfo.icon as any}
        size={iconSize}
        color={fileTypeInfo.color}
      />

      <View className="flex-1 ml-3">
        <Text
          className="text-gray-800 font-medium"
          style={{ fontSize: compact ? 12 : 14 }}
          numberOfLines={1}
          ellipsizeMode="middle"
        >
          {file.name}
        </Text>
        <Text
          className="text-gray-400 mt-0.5"
          style={{ fontSize: compact ? 10 : 11 }}
        >
          {formatFileSize(file.size)}
        </Text>
      </View>

      {onRemove && (
        <TouchableOpacity
          className="ml-2"
          onPress={onRemove}
          hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
        >
          <MaterialCommunityIcons
            name="close-circle"
            size={compact ? 18 : 20}
            color="#e74c3c"
          />
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );
}

// =============================================================================
// 重新导出 FileList 组件
// =============================================================================

export { FileList } from './FileList';
export { FileItem } from './FileItem';
