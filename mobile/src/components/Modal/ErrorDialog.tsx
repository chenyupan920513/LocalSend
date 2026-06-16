// ============================================================
// 错误处理和重试界面组件
// 显示传输错误信息，提供重试按钮和错误详情
// ============================================================

import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
} from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';
import { useResponsive } from '@/hooks/useResponsive';

// =============================================================================
// Types
// =============================================================================

export interface ErrorDialogProps {
  /** 是否可见 */
  visible: boolean;
  /** 错误标题 */
  title?: string;
  /** 错误消息 */
  message: string;
  /** 错误详情（技术信息） */
  details?: string;
  /** 错误代码 */
  errorCode?: string;
  /** 是否可重试 */
  retryable?: boolean;
  /** 重试回调 */
  onRetry?: () => void;
  /** 关闭回调 */
  onClose?: () => void;
  /** 忽略回调 */
  onDismiss?: () => void;
  /** 重试按钮文字 */
  retryText?: string;
  /** 关闭按钮文字 */
  closeText?: string;
  /** 自定义图标 */
  icon?: string;
  /** 自定义图标颜色 */
  iconColor?: string;
}

export interface ErrorToastProps {
  /** 错误消息 */
  message: string;
  /** 显示位置 */
  position?: 'top' | 'bottom';
  /** 自动隐藏时间（毫秒） */
  duration?: number;
  /** 关闭回调 */
  onClose?: () => void;
  /** 是否可见 */
  visible: boolean;
}

export interface ErrorBannerProps {
  /** 错误消息 */
  message: string;
  /** 错误类型 */
  type?: 'error' | 'warning' | 'info';
  /** 是否可关闭 */
  dismissible?: boolean;
  /** 关闭回调 */
  onDismiss?: () => void;
  /** 重试回调 */
  onRetry?: () => void;
  /** 操作按钮文字 */
  actionText?: string;
}

// =============================================================================
// 错误类型配置
// =============================================================================

const ERROR_TYPES: Record<string, { icon: string; color: string; title: string }> = {
  network: {
    icon: 'wifi-off',
    color: '#e74c3c',
    title: '网络错误',
  },
  timeout: {
    icon: 'timer-off',
    color: '#f39c12',
    title: '连接超时',
  },
  permission: {
    icon: 'lock-alert',
    color: '#e74c3c',
    title: '权限不足',
  },
  notfound: {
    icon: 'file-question',
    color: '#e74c3c',
    title: '文件不存在',
  },
  diskfull: {
    icon: 'harddisk-remove',
    color: '#e74c3c',
    title: '存储空间不足',
  },
  cancelled: {
    icon: 'cancel',
    color: '#95a5a6',
    title: '已取消',
  },
  rejected: {
    icon: 'close-circle',
    color: '#e74c3c',
    title: '传输被拒绝',
  },
  ChecksumMismatch: {
    icon: 'shield-alert',
    color: '#e74c3c',
    title: '文件校验失败',
  },
  SessionNotFound: {
    icon: 'clock-alert',
    color: '#999',
    title: '会话已过期',
  },
  DeviceNotPaired: {
    icon: 'lock-outline',
    color: '#e74c3c',
    title: '设备未配对',
  },
  InvalidStateTransition: {
    icon: 'alert-circle',
    color: '#f39c12',
    title: '操作状态异常',
  },
  unknown: {
    icon: 'alert-circle',
    color: '#e74c3c',
    title: '发生错误',
  },
};

// =============================================================================
// ErrorDialog 组件
// =============================================================================

export function ErrorDialog({
  visible,
  title,
  message,
  details,
  errorCode,
  retryable = true,
  onRetry,
  onClose,
  onDismiss,
  retryText = '重试',
  closeText = '关闭',
  icon,
  iconColor,
}: ErrorDialogProps) {
  const { isMobile } = useResponsive();

  // 根据错误代码自动识别错误类型
  const errorType = errorCode && ERROR_TYPES[errorCode] ? errorCode : 'unknown';
  const errorConfig = ERROR_TYPES[errorType];

  const displayIcon = icon || errorConfig.icon;
  const displayColor = iconColor || errorConfig.color;
  const displayTitle = title || errorConfig.title;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View className="flex-1 bg-black/50 justify-center items-center">
        <View
          className="bg-white rounded-2xl items-center max-w-[90%]"
          style={{
            width: isMobile ? '85%' : 400,
            padding: isMobile ? 20 : 24,
          }}
        >
          {/* 图标 */}
          <View
            className="w-[72px] h-[72px] rounded-full justify-center items-center mb-4"
            style={{ backgroundColor: displayColor + '20' }}
          >
            <MaterialCommunityIcons
              name={displayIcon as any}
              size={isMobile ? 40 : 48}
              color={displayColor}
            />
          </View>

          {/* 标题 */}
          <Text
            className="text-[#333] font-semibold mb-2 text-center"
            style={{ fontSize: isMobile ? 18 : 20 }}
          >
            {displayTitle}
          </Text>

          {/* 错误消息 */}
          <Text
            className="text-[#666] text-center leading-5"
            style={{ fontSize: isMobile ? 14 : 15 }}
          >
            {message}
          </Text>

          {/* 错误详情 */}
          {details && (
            <View className="w-full mt-3 p-3 bg-[#f5f5f5] rounded-lg">
              <Text
                className="text-[#999] mb-1"
                style={{ fontSize: isMobile ? 11 : 12 }}
              >
                详细信息:
              </Text>
              <ScrollView className="max-h-[100px]">
                <Text
                  className="text-[#666] font-mono"
                  style={{ fontSize: isMobile ? 11 : 12 }}
                >
                  {details}
                </Text>
              </ScrollView>
            </View>
          )}

          {/* 错误代码 */}
          {errorCode && (
            <Text
              className="text-[#999] mt-2"
              style={{ fontSize: isMobile ? 11 : 12 }}
            >
              错误代码: {errorCode}
            </Text>
          )}

          {/* 按钮组 */}
          <View className="flex-row mt-5 gap-2.5">
            {onDismiss && (
              <TouchableOpacity
                className="py-2.5 px-5 min-w-[80px] items-center justify-center rounded-lg bg-transparent"
                onPress={onDismiss}
              >
                <Text
                  className="text-[#999] font-semibold"
                  style={{ fontSize: isMobile ? 14 : 15 }}
                >
                  忽略
                </Text>
              </TouchableOpacity>
            )}
            {onClose && (
              <TouchableOpacity
                className="py-2.5 px-5 min-w-[80px] items-center justify-center rounded-lg bg-[#f0f0f0]"
                onPress={onClose}
              >
                <Text
                  className="text-[#666] font-semibold"
                  style={{ fontSize: isMobile ? 14 : 15 }}
                >
                  {closeText}
                </Text>
              </TouchableOpacity>
            )}
            {retryable && onRetry && (
              <TouchableOpacity
                className="flex-row py-2.5 px-5 min-w-[80px] items-center justify-center rounded-lg"
                style={{ backgroundColor: displayColor }}
                onPress={onRetry}
              >
                <MaterialCommunityIcons name="refresh" size={18} color="#fff" />
                <Text
                  className="text-white font-semibold ml-1.5"
                  style={{ fontSize: isMobile ? 14 : 15 }}
                >
                  {retryText}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

// =============================================================================
// ErrorToast 组件
// =============================================================================

export function ErrorToast({
  message,
  position = 'bottom',
  visible,
}: ErrorToastProps) {
  const { isMobile } = useResponsive();

  if (!visible) return null;

  return (
    <View
      className={`absolute left-0 right-0 items-center px-5 ${position === 'top' ? 'top-[60px]' : 'bottom-[100px]'}`}
    >
      <View
        className="flex-row items-center bg-[#333] rounded-lg shadow-lg"
        style={{ padding: isMobile ? 12 : 16 }}
      >
        <MaterialCommunityIcons name="alert-circle" size={20} color="#fff" />
        <Text
          className="text-white flex-1 ml-2"
          style={{ fontSize: isMobile ? 13 : 14 }}
        >
          {message}
        </Text>
      </View>
    </View>
  );
}

// =============================================================================
// ErrorBanner 组件
// =============================================================================

export function ErrorBanner({
  message,
  type = 'error',
  dismissible = true,
  onDismiss,
  onRetry,
  actionText = '重试',
}: ErrorBannerProps) {
  const { isMobile } = useResponsive();

  const typeConfig = {
    error: { icon: 'alert-circle', color: '#e74c3c', bgColor: '#ffebee' },
    warning: { icon: 'alert', color: '#f39c12', bgColor: '#fff8e1' },
    info: { icon: 'information', color: '#3498db', bgColor: '#e3f2fd' },
  };

  const config = typeConfig[type];

  return (
    <View
      className="flex-row items-center rounded-lg mx-4 my-2"
      style={{
        backgroundColor: config.bgColor,
        padding: isMobile ? 12 : 16,
      }}
    >
      <MaterialCommunityIcons
        name={config.icon as any}
        size={isMobile ? 20 : 24}
        color={config.color}
      />
      <Text
        className="flex-1 ml-3"
        style={{ fontSize: isMobile ? 13 : 14, color: config.color }}
        numberOfLines={2}
      >
        {message}
      </Text>
      {onRetry && (
        <TouchableOpacity
          className="py-1.5 px-3 rounded-md ml-2.5"
          style={{ backgroundColor: config.color }}
          onPress={onRetry}
        >
          <Text
            className="text-white font-semibold"
            style={{ fontSize: isMobile ? 12 : 13 }}
          >
            {actionText}
          </Text>
        </TouchableOpacity>
      )}
      {dismissible && onDismiss && (
        <TouchableOpacity className="ml-2.5 p-1" onPress={onDismiss}>
          <MaterialCommunityIcons
            name="close"
            size={isMobile ? 18 : 20}
            color={config.color}
          />
        </TouchableOpacity>
      )}
    </View>
  );
}

// =============================================================================
// ErrorRetryCard 组件
// =============================================================================

export interface ErrorRetryCardProps {
  /** 错误标题 */
  title?: string;
  /** 错误消息 */
  message: string;
  /** 重试次数 */
  retryCount?: number;
  /** 最大重试次数 */
  maxRetries?: number;
  /** 重试回调 */
  onRetry: () => void;
  /** 取消回调 */
  onCancel?: () => void;
  /** 是否正在重试中 */
  isRetrying?: boolean;
}

export function ErrorRetryCard({
  title = '传输失败',
  message,
  retryCount = 0,
  maxRetries = 3,
  onRetry,
  onCancel,
  isRetrying = false,
}: ErrorRetryCardProps) {
  const { isMobile } = useResponsive();

  const canRetry = retryCount < maxRetries;

  return (
    <View
      className="bg-[#ffebee] rounded-xl border border-[#ffcdd2]"
      style={{ padding: isMobile ? 16 : 20 }}
    >
      <View className="flex-row items-center">
        <MaterialCommunityIcons
          name="alert-circle"
          size={isMobile ? 24 : 28}
          color="#e74c3c"
        />
        <Text
          className="text-[#c62828] font-semibold ml-2.5"
          style={{ fontSize: isMobile ? 15 : 17 }}
        >
          {title}
        </Text>
      </View>

      <Text
        className="text-[#666] mt-2.5"
        style={{ fontSize: isMobile ? 13 : 14 }}
      >
        {message}
      </Text>

      {retryCount > 0 && (
        <Text
          className="text-[#999] mt-2"
          style={{ fontSize: isMobile ? 12 : 13 }}
        >
          已重试 {retryCount} / {maxRetries} 次
        </Text>
      )}

      <View className="flex-row justify-end mt-4 gap-2.5">
        {onCancel && (
          <TouchableOpacity
            className="py-2 px-4 rounded-md flex-row items-center bg-[#f0f0f0]"
            onPress={onCancel}
            disabled={isRetrying}
          >
            <Text
              className="text-[#666] font-medium"
              style={{ fontSize: isMobile ? 13 : 14 }}
            >
              取消
            </Text>
          </TouchableOpacity>
        )}
        {canRetry ? (
          <TouchableOpacity
            className="py-2 px-4 rounded-md flex-row items-center bg-[#e74c3c]"
            onPress={onRetry}
            disabled={isRetrying}
          >
            {isRetrying ? (
              <MaterialCommunityIcons name="loading" size={18} color="#fff" />
            ) : (
              <MaterialCommunityIcons name="refresh" size={18} color="#fff" />
            )}
            <Text
              className="text-white font-semibold ml-1.5"
              style={{ fontSize: isMobile ? 13 : 14 }}
            >
              {isRetrying ? '重试中...' : '重试'}
            </Text>
          </TouchableOpacity>
        ) : (
          <Text
            className="text-[#999] italic"
            style={{ fontSize: isMobile ? 12 : 13 }}
          >
            已达到最大重试次数
          </Text>
        )}
      </View>
    </View>
  );
}

// =============================================================================
// Core error mapping
// =============================================================================

const CORE_ERROR_MAP: Record<string, string> = {
  Network: 'network',
  ConnectionRefused: 'network',
  Timeout: 'timeout',
  Io: 'unknown',
  FileNotFound: 'notfound',
  PermissionDenied: 'permission',
  TransferFailed: 'unknown',
  TransferCancelled: 'cancelled',
  ChecksumMismatch: 'ChecksumMismatch',
  SessionNotFound: 'SessionNotFound',
  SessionExists: 'unknown',
  InvalidStateTransition: 'InvalidStateTransition',
  Platform: 'permission',
  Unsupported: 'unknown',
  Security: 'permission',
  DeviceNotPaired: 'DeviceNotPaired',
  Serialization: 'unknown',
  Storage: 'diskfull',
  DiscoveryNotRunning: 'unknown',
  DiscoveryAlreadyRunning: 'unknown',
  ServerError: 'unknown',
  ServerNotRunning: 'unknown',
  ServerAlreadyRunning: 'unknown',
};

export function getErrorConfig(code: string) {
  const key = CORE_ERROR_MAP[code] ?? 'unknown';
  return ERROR_TYPES[key] ?? ERROR_TYPES.unknown;
}

export interface ErrorDialogForCoreErrorProps {
  coreErrorCode: string | null;
  message?: string;
  onRetry?: () => void;
  onDismiss?: () => void;
  onClose?: () => void;
  retryable?: boolean;
}

export function ErrorDialogForCoreError({
  coreErrorCode,
  message,
  onRetry,
  onDismiss,
  onClose,
  retryable = true,
}: ErrorDialogForCoreErrorProps) {
  if (!coreErrorCode) return null;
  const config = getErrorConfig(coreErrorCode);
  return (
    <ErrorDialog
      visible={true}
      title={config.title}
      message={message || `操作失败 (${coreErrorCode})`}
      errorCode={coreErrorCode}
      icon={config.icon}
      iconColor={config.color}
      retryable={retryable}
      onRetry={onRetry}
      onDismiss={onDismiss}
      onClose={onClose}
    />
  );
}
