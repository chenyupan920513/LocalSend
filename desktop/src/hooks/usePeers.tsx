import { useState, useEffect, useCallback } from 'react';
import { discoveryApi } from '../api/discovery.js';
import type { Peer } from '../api/types';

/**
 * usePeers - Manages peer discovery state
 */
export function usePeers() {
  const [peers, setPeers] = useState<Peer[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = useCallback(async () => {
    try {
      setError(null);
      await discoveryApi.start();
      setIsRunning(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start discovery');
    }
  }, []);

  const stop = useCallback(async () => {
    try {
      await discoveryApi.stop();
      setIsRunning(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stop discovery');
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const peerList = await discoveryApi.getPeers();
      setPeers(peerList || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to get peers');
    }
  }, []);

  useEffect(() => {
    start();
    const interval = setInterval(refresh, 5000);
    return () => clearInterval(interval);
  }, []);

  return {
    peers,
    isRunning,
    error,
    start,
    stop,
    refresh,
    setPeers,
  };
}