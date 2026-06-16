import { invoke } from '@tauri-apps/api/core';

/**
 * Device API - Device information
 */
export const deviceApi = {
  getInfo: (): Promise<{ id: string; name: string; host: string; port: number; platform: string }> =>
    invoke('get_device_info'),

  getLocalIp: (): Promise<string> =>
    invoke('get_local_ip'),

  getDeviceName: (): Promise<string> =>
    invoke('get_device_name'),

  getPlatform: (): Promise<string> =>
    invoke('get_platform'),
};