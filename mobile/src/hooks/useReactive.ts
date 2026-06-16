import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { useMobileCore } from '@/contexts/MobileCoreContext';
import type {
  AppPeerDevice,
  AppTransferSession,
  AppIncomingTransferRequest,
} from '@/features/platform/type-adapter';

function useSnapshot<T>(
  subscribe: (cb: () => void) => () => void,
  get: () => T
): T {
  // useSyncExternalStore requires subscribe and get to be referentially stable.
  // Wrap them in useMemo keyed on the underlying store so identity is preserved
  // across renders. Without this, React re-subscribes on every render and the
  // extra notifications can keep the scheduler busy.
  const memoed = useMemo(() => ({ subscribe, get }), [subscribe, get]);
  return useSyncExternalStore(
    memoed.subscribe,
    memoed.get,
    memoed.get
  );
}

export function usePeers(): AppPeerDevice[] {
  const core = useMobileCore();
  return useSnapshot(
    (cb) => core.subscribePeers(cb),
    () => core.peers()
  );
}

export function useSessions(): AppTransferSession[] {
  const core = useMobileCore();
  return useSnapshot(
    (cb) => core.subscribeSessions(cb),
    () => core.sessions()
  );
}

export function useIncomingRequests(): AppIncomingTransferRequest[] {
  const core = useMobileCore();
  return useSnapshot(
    (cb) => core.subscribeIncomingRequests(cb),
    () => core.incomingRequests()
  );
}

export interface AppLocalDeviceFull {
  id: string;
  name: string;
  platform: string;
  host: string;
  port: number;
}

export function useLocalDevice(): AppLocalDeviceFull | null {
  const core = useMobileCore();
  const [device, setDevice] = useState<AppLocalDeviceFull | null>(() =>
    core.getLocalDevice() as AppLocalDeviceFull | null
  );
  useEffect(() => {
    const unsub = core.subscribeLocalDevice(() => {
      setDevice(core.getLocalDevice() as AppLocalDeviceFull | null);
    });
    setDevice(core.getLocalDevice() as AppLocalDeviceFull | null);
    return unsub;
  }, [core]);
  return device;
}

export interface AppError {
  code: string;
  message: string;
  sessionId?: string;
  peerId?: string;
  at: number;
}

export function useLastError(): AppError | null {
  const core = useMobileCore();
  const memoed = useMemo(
    () => ({
      subscribe: (cb: () => void) => core.subscribeErrors(cb),
      get: () => core.getLastError(),
    }),
    [core]
  );
  return useSyncExternalStore(memoed.subscribe, memoed.get, memoed.get);
}
