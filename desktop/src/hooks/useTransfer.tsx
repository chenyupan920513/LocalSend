import { useState, useCallback } from 'react';
import { transferApi } from '../api/transfer.js';
import type { Peer, FileItem, TransferSession } from '../api/types';

/**
 * useTransfer - Manages file transfer state
 */
export function useTransfer() {
  const [sessions, setSessions] = useState<TransferSession[]>([]);
  const [error, setError] = useState<string | null>(null);

  const send = useCallback(async (peer: Peer, files: FileItem[]) => {
    try {
      setError(null);
      await transferApi.send(peer, files);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send files');
    }
  }, []);

  const cancel = useCallback(async (sessionId: string) => {
    try {
      await transferApi.cancel(sessionId);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel transfer');
    }
  }, []);

  const accept = useCallback(async (requestId: string) => {
    try {
      await transferApi.accept(requestId);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept request');
    }
  }, []);

  const reject = useCallback(async (requestId: string, reason?: string) => {
    try {
      await transferApi.reject(requestId, reason);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reject request');
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const sessionList = await transferApi.getSessions();
      setSessions(sessionList || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to get sessions');
    }
  }, []);

  return {
    sessions,
    error,
    send,
    cancel,
    accept,
    reject,
    refresh,
  };
}