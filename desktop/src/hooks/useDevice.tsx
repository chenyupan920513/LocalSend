import { useState, useEffect } from 'react';
import { deviceApi } from '../api/device.js';
import type { DeviceInfo } from '../api/types';

/**
 * useDevice - Manages device info state
 */
export function useDevice() {
  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadDeviceInfo() {
      try {
        const info = await deviceApi.getInfo();
        setDeviceInfo(info);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to get device info');
      }
    }
    loadDeviceInfo();
  }, []);

  return {
    deviceInfo,
    error,
    setDeviceInfo,
  };
}