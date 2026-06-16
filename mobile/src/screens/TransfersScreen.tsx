import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  Alert,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { MaterialCommunityIcons } from '@/components/Icon';

import { useMobileCore } from '@/contexts/MobileCoreContext';
import { useSessions, useIncomingRequests } from '@/hooks/useReactive';
import { useTheme } from '@/hooks/useTheme';
import { ProgressBar } from '@/components/Transfer/ProgressBar';
import type {
  AppTransferSession,
  AppTransferStatus,
  AppIncomingTransferRequest,
} from '@/features/platform/type-adapter';

// =============================================================================
// Constants
// =============================================================================

type Tab = 'incoming' | 'active' | 'history';

const STATUS_LABEL: Record<AppTransferStatus, string> = {
  pending: '等待中',
  inprogress: '传输中',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
};

const STATUS_COLOR: Record<AppTransferStatus, string> = {
  pending: '#9CA3AF',
  inprogress: '#3B82F6',
  completed: '#10B981',
  failed: '#EF4444',
  cancelled: '#F59E0B',
};

const STATUS_ICON: Record<AppTransferStatus, string> = {
  pending: 'clock-outline',
  inprogress: 'swap-vertical',
  completed: 'check-circle',
  failed: 'alert-circle',
  cancelled: 'close-circle',
};

// =============================================================================
// TransfersScreen — TC-TRF-001..006, TC-SES-001..005, TC-ERR-001/003
// =============================================================================

export function TransfersScreen() {
  const core = useMobileCore();
  const sessions = useSessions();
  const incoming = useIncomingRequests();
  const { theme } = useTheme();

  const [tab, setTab] = useState<Tab>('incoming');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [promptingId, setPromptingId] = useState<string | null>(null);
  const knownRequestIds = useRef<Set<string>>(new Set());

  // -------- Actions --------
  const handleAccept = useCallback(
    async (sessionId: string) => {
      setBusyId(sessionId);
      try {
        await core.acceptRequest(sessionId);
      } catch (err) {
        Alert.alert('接收失败', err instanceof Error ? err.message : String(err));
      } finally {
        setBusyId(null);
      }
    },
    [core],
  );

  const handleReject = useCallback(
    (req: AppIncomingTransferRequest) => {
      Alert.alert(
        '拒绝接收？',
        `${req.peer.name} 想发送 ${req.files.length} 个文件 (${formatBytes(req.totalSize)})`,
        [
          { text: '取消', style: 'cancel' },
          {
            text: '拒绝',
            style: 'destructive',
            onPress: async () => {
              try {
                await core.rejectRequest(req.sessionId);
              } catch (err) {
                Alert.alert('操作失败', err instanceof Error ? err.message : String(err));
              }
            },
          },
        ],
      );
    },
    [core],
  );

  // Auto-prompt the user with a modal when a new IncomingRequest arrives, so
  // they don't have to manually switch to the Transfers tab to accept.
  useEffect(() => {
    for (const req of incoming) {
      if (knownRequestIds.current.has(req.sessionId)) continue;
      knownRequestIds.current.add(req.sessionId);
      if (promptingId) continue;
      setPromptingId(req.sessionId);
      setTab('incoming');
      Alert.alert(
        '收到文件',
        `${req.peer.name} 想发送 ${req.files.length} 个文件 (${formatBytes(req.totalSize)})\n\n接受后会保存到本地存储。`,
        [
          { text: '拒绝', style: 'destructive', onPress: () => handleReject(req) },
          { text: '接受', onPress: () => { void handleAccept(req.sessionId); } },
        ],
        { cancelable: false, onDismiss: () => setPromptingId(null) },
      );
    }
    for (const id of Array.from(knownRequestIds.current)) {
      if (!incoming.some((r) => r.sessionId === id)) {
        knownRequestIds.current.delete(id);
        if (promptingId === id) setPromptingId(null);
      }
    }
  }, [incoming, handleAccept, handleReject, promptingId]);

  // -------- Derived data --------
  const active = sessions.filter(
    (s) => s.status === 'pending' || s.status === 'inprogress',
  );
  const history = sessions.filter(
    (s) => s.status === 'completed' || s.status === 'failed' || s.status === 'cancelled',
  );


  const handleCancel = useCallback(
    async (sessionId: string) => {
      Alert.alert('取消传输？', '已传输的进度将丢失', [
        { text: '继续传输', style: 'cancel' },
        {
          text: '取消传输',
          style: 'destructive',
          onPress: async () => {
            setBusyId(sessionId);
            try {
              await core.cancelTransfer(sessionId);
            } catch (err) {
              Alert.alert('取消失败', err instanceof Error ? err.message : String(err));
            } finally {
              setBusyId(null);
            }
          },
        },
      ]);
    },
    [core],
  );

  const handleRetry = useCallback(
    async (session: AppTransferSession) => {
      setBusyId(session.id);
      try {
        await core.sendFiles(session.peer, session.files);
        Alert.alert('已重新发送', `正在向 ${session.peer.name} 重新传输`);
      } catch (err) {
        Alert.alert('重试失败', err instanceof Error ? err.message : String(err));
      } finally {
        setBusyId(null);
      }
    },
    [core],
  );

  // -------- Render --------
  return (
    <View className="flex-1 bg-light-background-root dark:bg-dark-background-root">
      {/* Header */}
      <View className="px-5 pb-3 pt-4">
        <Text className="font-h1 text-light-text-primary dark:text-dark-text-primary">
          传输
        </Text>
      </View>

      {/* Segmented control */}
      <View className="flex-row px-4 mb-3">
        <TabButton
          label="接收中"
          count={incoming.length}
          active={tab === 'incoming'}
          onPress={() => setTab('incoming')}
          theme={theme}
        />
        <TabButton
          label="活动"
          count={active.length}
          active={tab === 'active'}
          onPress={() => setTab('active')}
          theme={theme}
        />
        <TabButton
          label="历史"
          count={history.length}
          active={tab === 'history'}
          onPress={() => setTab('history')}
          theme={theme}
        />
      </View>

      {/* Tab content */}
      {tab === 'incoming' && (
        <IncomingTab
          requests={incoming}
          sessions={sessions}
          busyId={busyId}
          onAccept={handleAccept}
          onReject={handleReject}
          theme={theme}
        />
      )}
      {tab === 'active' && (
        <ActiveTab
          sessions={active}
          busyId={busyId}
          onCancel={handleCancel}
          onRetry={handleRetry}
          theme={theme}
        />
      )}
      {tab === 'history' && (
        <HistoryTab
          sessions={history}
          busyId={busyId}
          onRetry={handleRetry}
          theme={theme}
        />
      )}
    </View>
  );
}

// =============================================================================
// TabButton — segmented control button
// =============================================================================

function TabButton({
  label,
  count,
  active,
  onPress,
  theme,
}: {
  label: string;
  count: number;
  active: boolean;
  onPress: () => void;
  theme: ReturnType<typeof useTheme>['theme'];
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      className={`
        flex-1 py-2.5 mx-1 rounded-xl border items-center
        ${active
          ? 'bg-brand-500 border-brand-500'
          : 'bg-light-background-default dark:bg-dark-background-default border-light-border dark:border-dark-border'}
      `}
    >
      <View className="flex-row items-center">
        <Text
          className={`text-small-md ${active ? 'text-white' : 'text-light-text-primary dark:text-dark-text-primary'}`}
        >
          {label}
        </Text>
        <View
          className="ml-2 px-1.5 py-0.5 rounded-full"
          style={{
            backgroundColor: active ? 'rgba(255,255,255,0.25)' : theme.border,
          }}
        >
          <Text
            className="text-tiny"
            style={{ color: active ? '#fff' : theme.textSecondary }}
          >
            {count}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

// =============================================================================
// IncomingTab — TC-TRF-004 reject, TC-SES-001/002 state pending
// =============================================================================

function IncomingTab({
  requests,
  sessions,
  busyId,
  onAccept,
  onReject,
  theme,
}: {
  requests: AppIncomingTransferRequest[];
  sessions: AppTransferSession[];
  busyId: string | null;
  onAccept: (id: string) => void;
  onReject: (req: AppIncomingTransferRequest) => void;
  theme: ReturnType<typeof useTheme>['theme'];
}) {
  // In-progress receive sessions that aren't backed by a pending request
  // (because acceptRequest moves them out of `incoming`). These need their
  // own card so the user can see the progress bar update in place.
  const inProgressReceives = sessions.filter(
    (s) =>
      s.direction === 'receive' &&
      (s.status === 'pending' || s.status === 'inprogress'),
  );
  const pendingRequestIds = new Set(requests.map((r) => r.sessionId));
  const orphanedReceives = inProgressReceives.filter(
    (s) => !pendingRequestIds.has(s.id),
  );

  if (requests.length === 0 && orphanedReceives.length === 0) {
    return (
      <EmptyState
        icon="inbox-arrow-down-outline"
        title="没有待接收的请求"
        hint="其他设备发起传输时会显示在这里"
        theme={theme}
      />
    );
  }
  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      showsVerticalScrollIndicator={false}
    >
      {requests.map((req) => {
        const isBusy = busyId === req.sessionId;
        return (
          <View
            key={req.sessionId}
            className="p-4 rounded-xl border-2 mb-3 bg-light-background-default dark:bg-dark-background-default"
            style={{ borderColor: theme.primary }}
          >
            <View className="flex-row items-center mb-2">
              <MaterialCommunityIcons
                name="account-arrow-right"
                size={20}
                color={theme.primary}
              />
              <Text
                className="ml-2 font-small-md text-light-text-primary dark:text-dark-text-primary flex-1"
                numberOfLines={1}
              >
                {req.peer.name}
              </Text>
              <View
                className="px-2 py-0.5 rounded-full"
                style={{ backgroundColor: theme.primary + '20' }}
              >
                <Text
                  className="text-tiny"
                  style={{ color: theme.primary }}
                >
                  等待响应
                </Text>
              </View>
            </View>
            <Text className="text-small text-light-text-secondary dark:text-dark-text-secondary">
              想发送 {req.files.length} 个文件 · {formatBytes(req.totalSize)}
            </Text>
            {req.files.length > 0 && (
              <View className="mt-2">
                {req.files.slice(0, 3).map((f) => (
                  <Text
                    key={f.id}
                    className="text-caption text-light-text-muted dark:text-dark-text-muted"
                    numberOfLines={1}
                  >
                    · {f.name} ({formatBytes(f.size)})
                  </Text>
                ))}
                {req.files.length > 3 && (
                  <Text className="text-caption text-light-text-muted dark:text-dark-text-muted">
                    · 其余 {req.files.length - 3} 个…
                  </Text>
                )}
              </View>
            )}
            <View className="flex-row mt-3 gap-2">
              <TouchableOpacity
                onPress={() => onReject(req)}
                disabled={isBusy}
                className="flex-1 py-2.5 rounded-lg border border-light-border dark:border-dark-border items-center"
              >
                <Text className="text-small-md text-light-text-primary dark:text-dark-text-primary">
                  拒绝
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => onAccept(req.sessionId)}
                disabled={isBusy}
                style={{ backgroundColor: theme.success }}
                className="flex-1 py-2.5 rounded-lg items-center flex-row justify-center"
              >
                {isBusy ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <>
                    <MaterialCommunityIcons name="download" size={16} color="#fff" />
                    <Text className="ml-1.5 text-small-md text-white">接收</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        );
      })}
      {orphanedReceives.map((s) => (
        <IncomingProgressCard key={s.id} session={s} theme={theme} />
      ))}
    </ScrollView>
  );
}

function IncomingProgressCard({
  session,
  theme,
}: {
  session: AppTransferSession;
  theme: ReturnType<typeof useTheme>['theme'];
}) {
  return (
    <View
      className="p-4 rounded-xl border-2 mb-3 bg-light-background-default dark:bg-dark-background-default"
      style={{ borderColor: STATUS_COLOR.inprogress }}
    >
      <View className="flex-row items-center mb-2">
        <MaterialCommunityIcons
          name="download"
          size={20}
          color={STATUS_COLOR.inprogress}
        />
        <Text
          className="ml-2 font-small-md text-light-text-primary dark:text-dark-text-primary flex-1"
          numberOfLines={1}
        >
          {session.peer.name}
        </Text>
        <View
          className="px-2 py-0.5 rounded-full"
          style={{ backgroundColor: STATUS_COLOR.inprogress + '20' }}
        >
          <Text className="text-tiny" style={{ color: STATUS_COLOR.inprogress }}>
            传输中
          </Text>
        </View>
      </View>
      <Text className="text-small text-light-text-secondary dark:text-dark-text-secondary">
        接收 {session.files.length} 个文件 · {formatBytes(session.progress.total)}
      </Text>
      {session.files.length > 0 && (
        <View className="mt-2">
          {session.files.slice(0, 3).map((f) => (
            <Text
              key={f.id}
              className="text-caption text-light-text-muted dark:text-dark-text-muted"
              numberOfLines={1}
            >
              · {f.name} ({formatBytes(f.size)})
            </Text>
          ))}
          {session.files.length > 3 && (
            <Text className="text-caption text-light-text-muted dark:text-dark-text-muted">
              · 其余 {session.files.length - 3} 个…
            </Text>
          )}
        </View>
      )}
      <View className="mt-3">
        <ProgressBar
          progress={session.progress.percentage}
          height={6}
          color={STATUS_COLOR.inprogress}
          showLabel
          theme={theme}
        />
        <View className="flex-row justify-between mt-1">
          <Text className="text-tiny text-light-text-muted dark:text-dark-text-muted">
            {formatBytes(session.progress.transferred)} / {formatBytes(session.progress.total)}
          </Text>
          <Text className="text-tiny text-light-text-muted dark:text-dark-text-muted">
            {formatSpeed(session.progress.speedBps)} · 剩余 {formatEta(session.progress.etaSeconds)}
          </Text>
        </View>
      </View>
    </View>
  );
}

// =============================================================================
// ActiveTab — TC-TRF-001/002/003/005/006, TC-SES-001/002
// =============================================================================

function ActiveTab({
  sessions,
  busyId,
  onCancel,
  onRetry,
  theme,
}: {
  sessions: AppTransferSession[];
  busyId: string | null;
  onCancel: (id: string) => void;
  onRetry: (s: AppTransferSession) => void;
  theme: ReturnType<typeof useTheme>['theme'];
}) {
  if (sessions.length === 0) {
    return (
      <EmptyState
        icon="swap-vertical"
        title="当前没有进行中的传输"
        hint="在「设备」页选择目标并发送文件"
        theme={theme}
      />
    );
  }
  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      showsVerticalScrollIndicator={false}
    >
      {sessions.map((s) => (
        <SessionCard
          key={s.id}
          session={s}
          busy={busyId === s.id}
          onCancel={onCancel}
          onRetry={onRetry}
          theme={theme}
        />
      ))}
    </ScrollView>
  );
}

// =============================================================================
// HistoryTab — TC-SES-003/004
// =============================================================================

function HistoryTab({
  sessions,
  busyId,
  onRetry,
  theme,
}: {
  sessions: AppTransferSession[];
  busyId: string | null;
  onRetry: (s: AppTransferSession) => void;
  theme: ReturnType<typeof useTheme>['theme'];
}) {
  if (sessions.length === 0) {
    return (
      <EmptyState
        icon="history"
        title="暂无历史记录"
        hint="已完成的传输会显示在这里"
        theme={theme}
      />
    );
  }
  return (
    <FlatList
      data={sessions}
      keyExtractor={(s) => s.id}
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      renderItem={({ item }) => (
        <SessionCard
          session={item}
          busy={busyId === item.id}
          onCancel={() => {}}
          onRetry={onRetry}
          theme={theme}
        />
      )}
    />
  );
}

// =============================================================================
// SessionCard — used by Active & History
// =============================================================================

function SessionCard({
  session,
  busy,
  onCancel,
  onRetry,
  theme,
}: {
  session: AppTransferSession;
  busy: boolean;
  onCancel: (id: string) => void;
  onRetry: (s: AppTransferSession) => void;
  theme: ReturnType<typeof useTheme>['theme'];
}) {
  const isActive = session.status === 'pending' || session.status === 'inprogress';
  const isFailed = session.status === 'failed';
  const pct =
    session.progress.total > 0
      ? Math.min(100, (session.progress.transferred / session.progress.total) * 100)
      : 0;
  const color = STATUS_COLOR[session.status];

  return (
    <View
      className="p-4 rounded-xl border border-light-border dark:border-dark-border bg-light-background-default dark:bg-dark-background-default mb-3"
    >
      {/* Header row */}
      <View className="flex-row items-center mb-1.5">
        <MaterialCommunityIcons
          name={session.direction === 'send' ? 'upload' : 'download'}
          size={18}
          color={theme.textSecondary}
        />
        <Text
          className="ml-2 flex-1 font-small-md text-light-text-primary dark:text-dark-text-primary"
          numberOfLines={1}
        >
          {session.peer.name}
        </Text>
        <View
          className="px-2 py-0.5 rounded-full flex-row items-center"
          style={{ backgroundColor: color + '20' }}
        >
          <MaterialCommunityIcons
            name={(STATUS_ICON[session.status] ?? 'circle') as any}
            size={10}
            color={color}
          />
          <Text className="ml-1 text-tiny" style={{ color }}>
            {STATUS_LABEL[session.status]}
          </Text>
        </View>
      </View>

      {/* Meta row */}
      <View className="flex-row items-center justify-between">
        <Text
          className="text-caption text-light-text-secondary dark:text-dark-text-secondary flex-1 mr-2"
          numberOfLines={1}
          ellipsizeMode="middle"
        >
          {session.files.length === 1
            ? session.files[0].name
            : `${session.files[0].name} 等 ${session.files.length} 个文件`}
        </Text>
        <Text className="text-caption text-light-text-muted dark:text-dark-text-muted">
          {formatBytes(session.progress.total)}
        </Text>
      </View>
      <Text className="text-caption text-light-text-muted dark:text-dark-text-muted mt-0.5">
        {formatRelativeTime(session.createdAt)}
      </Text>

      {/* Progress bar (active sessions) */}
      {isActive && session.progress.total > 0 && (
        <View className="mt-3">
          <View
            className="w-full overflow-hidden rounded-full"
            style={{ height: 6, backgroundColor: theme.border }}
          >
            <View
              style={{
                width: `${pct}%`,
                height: '100%',
                backgroundColor: color,
                borderRadius: 3,
              }}
            />
          </View>
          <View className="flex-row justify-between mt-1">
            <Text className="text-tiny text-light-text-muted dark:text-dark-text-muted">
              {formatBytes(session.progress.transferred)} / {formatBytes(session.progress.total)}
            </Text>
            <Text className="text-tiny text-light-text-muted dark:text-dark-text-muted">
              {formatSpeed(session.progress.speedBps)} · 剩余 {formatEta(session.progress.etaSeconds)}
            </Text>
          </View>
        </View>
      )}

      {/* Error message (failed sessions) */}
      {session.error && (
        <Text
          className="text-caption mt-2"
          style={{ color: theme.error }}
          numberOfLines={2}
        >
          {session.error}
        </Text>
      )}

      {/* Actions */}
      <View className="flex-row mt-3 gap-2">
        {isActive && (
          <TouchableOpacity
            onPress={() => onCancel(session.id)}
            disabled={busy}
            className="flex-1 py-2 rounded-lg border border-light-border dark:border-dark-border items-center"
          >
            {busy ? (
              <ActivityIndicator color={theme.textPrimary} size="small" />
            ) : (
              <Text className="text-small-md text-light-text-primary dark:text-dark-text-primary">
                ✕ 取消
              </Text>
            )}
          </TouchableOpacity>
        )}
        {isFailed && (
          <TouchableOpacity
            onPress={() => onRetry(session)}
            disabled={busy}
            style={{ backgroundColor: theme.primary }}
            className="flex-1 py-2 rounded-lg items-center flex-row justify-center"
          >
            {busy ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <>
                <MaterialCommunityIcons name="refresh" size={14} color="#fff" />
                <Text className="ml-1.5 text-small-md text-white">重新发送</Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

// =============================================================================
// EmptyState
// =============================================================================

function EmptyState({
  icon,
  title,
  hint,
  theme,
}: {
  icon: string;
  title: string;
  hint: string;
  theme: ReturnType<typeof useTheme>['theme'];
}) {
  return (
    <View className="flex-1 items-center justify-center px-8 py-12">
      <MaterialCommunityIcons name={icon as any} size={40} color={theme.textMuted} />
      <Text className="mt-3 text-small text-light-text-secondary dark:text-dark-text-secondary text-center">
        {title}
      </Text>
      <Text className="mt-1 text-caption text-light-text-muted dark:text-dark-text-muted text-center">
        {hint}
      </Text>
    </View>
  );
}

// =============================================================================
// Helpers
// =============================================================================

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatSpeed(bps: number): string {
  if (!bps || bps <= 0) return '— MB/s';
  if (bps < 1024) return `${bps} B/s`;
  if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(1)} KB/s`;
  return `${(bps / 1024 / 1024).toFixed(1)} MB/s`;
}

function formatEta(seconds: number): string {
  if (!seconds || !isFinite(seconds) || seconds === Number.MAX_SAFE_INTEGER) return '—';
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))} 秒`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} 分钟`;
  return `${Math.round(seconds / 3600)} 小时`;
}

function formatRelativeTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${Math.floor(diff / 86_400_000)} 天前`;
}
