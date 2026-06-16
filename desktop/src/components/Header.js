import { useDevice } from '../hooks/useDevice.js';

/**
 * Header component - displays app title and device status
 */
export function Header({ peerCount = 0, sessionCount = 0 }) {
  const { deviceInfo } = useDevice();

  return `
    <header class="header">
      <div class="header-left">
        <div class="logo">LS</div>
        <div class="header-title">
          <h1>内网文件传输</h1>
          <span class="header-subtitle">LocalSend</span>
        </div>
      </div>
      <div class="header-right">
        <span class="platform-badge">${deviceInfo?.platform || 'loading...'}</span>
        <div class="status-indicator">
          <span class="status-dot ${peerCount > 0 ? '' : 'inactive'}"></span>
          <span>${peerCount} 个设备</span>
        </div>
        ${sessionCount > 0 ? `
          <div class="status-indicator">
            <span class="status-dot ${sessionCount > 0 ? '' : 'inactive'}"></span>
            <span>${sessionCount} 个会话</span>
          </div>
        ` : ''}
      </div>
    </header>
  `;
}