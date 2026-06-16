/**
 * LocalSend Shared UI Components
 * 跨平台共享 UI 组件库
 */

// Peer 组件
export { PeerItem } from './PeerList/PeerItem';
export { PeerList } from './PeerList/PeerListComponent';
export {
  DeviceDiscoveryList,
  DeviceDiscoveryEmpty,
} from './PeerList/DeviceDiscoveryList';
export type {
  PeerListProps,
  PeerItemProps,
} from './PeerList/types';

// Transfer 组件
export {
  ProgressBar,
  SessionList,
  SessionItem,
} from './Transfer';
export type {
  SessionListProps,
  SessionItemProps,
  ProgressBarProps,
} from './Transfer/types';

// File 组件
export {
  FileItem,
  FileList,
  FilePreview,
  FilePreviewGrid,
  FilePreviewList,
} from './FileList';
export type {
  FileListProps,
} from './FileList/FileList';
export type {
  FileItemProps,
} from './FileList/FileItem';

// Modal 组件
export {
  IncomingRequestModal,
  Modal,
  ConfirmDialog,
  ProgressDialog,
  ErrorDialog,
  ErrorToast,
  ErrorBanner,
  ErrorRetryCard,
} from './Modal';
export type {
  IncomingRequestModalProps,
  IncomingRequest,
  ModalProps,
  ConfirmDialogProps,
  ProgressDialogProps,
  ErrorDialogProps,
  ErrorToastProps,
  ErrorBannerProps,
  ErrorRetryCardProps,
} from './Modal';

// Shared 组件
export {
  ResponsiveContainer,
  ResponsiveColumn,
  ResponsiveGrid,
  ResponsiveCard,
  useResponsiveLayout,
} from './shared';

// Screen 组件
export { Screen } from './Screen';

// Other 组件
export { GlobalFloatingBall } from './GlobalFloatingBall';
export { SmartDateInput } from './SmartDateInput';
export { ThemedText } from './ThemedText';
export { ThemedView } from './ThemedView';
export { IncomingRequestList } from './IncomingRequestList';
