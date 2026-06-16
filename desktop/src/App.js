import { api } from './api/tauri.js';
import { listen } from '@tauri-apps/api/event';
import { IncomingRequest } from './components/IncomingRequest.js';

/**
 * Main Application Component
 * Manages the UI state and renders components
 */
class App {
  constructor() {
    this.state = {
      deviceInfo: null,
      peers: [],
      selectedFiles: [],
      sessions: [],
      history: [],
      selectedPeer: null,
      error: null,
      discoveryRunning: false,
      incomingRequest: null,
    };
  }

  async mount(container) {
    this.container = container;
    await this.init();
    this.render();
  }

  unmount() {
    if (this.eventUnlisteners) {
      this.eventUnlisteners.forEach(fn => { try { fn(); } catch (e) { /* silent */ } });
      this.eventUnlisteners = [];
    }
  }

  async init() {
    console.log('[App] Starting initialization...');
    try {
      console.log('[App] Getting device info...');
      this.state.deviceInfo = await api.device.getInfo();
      console.log('[App] Device info:', this.state.deviceInfo);

      console.log('[App] Getting peers...');
      this.state.peers = await api.discovery.getPeers();
      console.log('[App] Peers:', this.state.peers);

      console.log('[App] Getting sessions...');
      await this.refreshTransfers();

      console.log('[App] Checking discovery status...');
      try {
        this.state.discoveryRunning = await api.discovery.isRunning();
        if (!this.state.discoveryRunning) {
          console.log('[App] Discovery not running, starting...');
          await api.discovery.start();
          this.state.discoveryRunning = true;
        } else {
          console.log('[App] Discovery already running');
        }
      } catch (e) {
        console.log('[App] Discovery check failed, ignoring:', e.message);
        // Continue anyway - discovery might already be running
        this.state.discoveryRunning = true;
      }

      // Subscribe to CoreEvent::IncomingRequest from the Rust core. The
      // core's HttpServer.send_handler blocks on response_rx until
      // api.transfer.accept/reject is invoked — the modal wired below
      // unblocks that channel.
      try {
        await listen('incoming-request', (event) => {
          const p = event.payload || {};
          this.state.incomingRequest = {
            requestId: p.request_id,
            senderName: p.peer?.name ?? '未知设备',
            files: p.files ?? [],
          };
          this.render();
        });
        console.log('[App] Listening for incoming-request events');
      } catch (e) {
        console.error('[App] Failed to subscribe to incoming-request:', e);
      }

      // Live refresh: subscribe to each transfer-* event from the Rust core.
      // Event names match CoreEvent::event_type() in
      // core/src/models/events.rs:170-192 and TauriEventSender forwards them
      // via app.emit (tauri_event_sender.rs:46-62). Tauri 2.x has no
      // listenAny in @tauri-apps/api, so we register one listener per name.
      //
      // Per-event handlers capture the arrival timestamp for completion
      // events so history items can show "completed at X" instead of just
      // the original created_at.
      this.eventUnlisteners = [];
      this.sessionEndTimes = new Map();
      const refreshAndRender = async () => {
        await this.refreshTransfers();
        this.render();
      };
      const trackEnd = (event) => {
        const sessionId = event?.payload?.session_id;
        console.log(`[App] Capturing end time for session ${sessionId}`);
        if (sessionId) this.sessionEndTimes.set(sessionId, Date.now());
      };
      const handlers = [
        ['transfer-progress', refreshAndRender],
        ['transfer-completed', async (e) => { trackEnd(e); await refreshAndRender(); }],
        ['transfer-failed', async (e) => { trackEnd(e); await refreshAndRender(); }],
        ['transfer-cancelled', async (e) => { trackEnd(e); await refreshAndRender(); }],
        ['transfer-session-progress', refreshAndRender],
      ];
      for (const [eventName, handler] of handlers) {
        try {
          const unlisten = await listen(eventName, handler);
          this.eventUnlisteners.push(unlisten);
        } catch (e) {
          console.error(`[App] Failed to subscribe to ${eventName}:`, e);
        }
      }
      console.log('[App] Listening for transfer-* events');

      console.log('[App] Initialization complete');
    } catch (err) {
      console.error('[App] Init error:', err);
      this.state.error = err.message || 'Failed to initialize';
    }
  }

  render() {
    if (!this.container) return;

    this.container.innerHTML = `
      <div class="app-container">
        ${this.renderErrorBanner()}
        ${this.renderHeader()}
        ${this.renderMainContent()}
      </div>
    `;

    this.attachEventListeners();
  }

  renderErrorBanner() {
    if (!this.state.error) return '';
    return `
      <div class="error-banner">
        <span>${this.state.error}</span>
        <button class="error-banner-close" data-action="dismiss-error">&times;</button>
      </div>
    `;
  }

  renderHeader() {
    const deviceName = this.state.deviceInfo?.name || 'Loading...';
    const platform = this.state.deviceInfo?.platform || 'unknown';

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
          <span class="platform-badge">${platform}</span>
          <div class="status-indicator">
            <span class="status-dot ${this.state.discoveryRunning ? '' : 'inactive'}"></span>
            <span>${this.state.peers.length} 个设备</span>
          </div>
        </div>
      </header>
    `;
  }

  renderMainContent() {
    return `
      <main class="main-content">
        <div class="left-panel">
          ${this.renderDevicePanel()}
          ${this.renderFilePicker()}
        </div>
        <div class="right-panel">
          <div class="right-panel-stack">
            ${this.renderTransferPanel()}
            ${this.renderHistoryPanel()}
          </div>
        </div>
      </main>
      ${this.renderIncomingRequestModal()}
    `;
  }

  renderIncomingRequestModal() {
    return IncomingRequest({ request: this.state.incomingRequest });
  }

  renderDevicePanel() {
    return `
      <div class="card">
        <div class="card-header">
          <span class="card-title">发现设备</span>
        </div>
        ${this.renderManualIpInput()}
        ${this.renderPeerList()}
      </div>
    `;
  }

  renderManualIpInput() {
    return `
      <div class="manual-ip-input">
        <input type="text" placeholder="输入 IP 地址手动添加设备" id="manual-ip-input" />
        <button class="btn btn-secondary" data-action="add-manual-ip">添加</button>
      </div>
    `;
  }

  renderPeerList() {
    if (this.state.peers.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-state-icon">📡</div>
          <p>暂未发现设备</p>
          <p class="text-sm text-secondary">正在搜索局域网内的设备...</p>
        </div>
      `;
    }

    return `
      <div class="peer-list">
        ${this.state.peers.map(peer => this.renderPeerItem(peer)).join('')}
      </div>
    `;
  }

  renderPeerItem(peer) {
    const isSelected = this.state.selectedPeer?.id === peer.id;
    return `
      <div class="peer-item ${isSelected ? 'selected' : ''}" data-peer-id="${peer.id}">
        <div class="peer-avatar">${peer.name?.charAt(0) || '?'}</div>
        <div class="peer-info">
          <div class="peer-name">${peer.name}</div>
          <div class="peer-address">${peer.host}:${peer.port}</div>
        </div>
        <div class="peer-status"></div>
      </div>
    `;
  }

  renderFilePicker() {
    return `
      <div class="card mt-4">
        <div class="card-header">
          <span class="card-title">选择文件</span>
          ${this.state.selectedFiles.length > 0 ? `
            <button class="btn btn-secondary text-sm" data-action="clear-files">清空</button>
          ` : ''}
        </div>
        ${this.renderFilePickerArea()}
        ${this.renderSelectedFiles()}
        ${this.renderSendButton()}
      </div>
    `;
  }

  renderFilePickerArea() {
    return `
      <div class="file-picker-area" data-action="pick-files">
        <div class="file-picker-icon">📁</div>
        <p class="file-picker-text">点击选择文件或将文件拖拽到此处</p>
      </div>
    `;
  }

  renderSelectedFiles() {
    if (this.state.selectedFiles.length === 0) return '';

    return `
      <div class="selected-files">
        ${this.state.selectedFiles.map((file, index) => `
          <div class="selected-file-item">
            <div class="selected-file-info">
              <div class="selected-file-icon">📄</div>
              <div>
                <div class="selected-file-name">${file.name}</div>
                <div class="selected-file-size">${this.formatFileSize(file.size)}</div>
              </div>
            </div>
            <button class="selected-file-remove" data-action="remove-file" data-index="${index}">&times;</button>
          </div>
        `).join('')}
      </div>
    `;
  }

  renderSendButton() {
    const canSend = this.state.selectedPeer && this.state.selectedFiles.length > 0;
    return `
      <div class="send-button-container">
        <button class="btn btn-primary" data-action="send-files" ${canSend ? '' : 'disabled'}>
          发送到 ${this.state.selectedPeer?.name || '未选择设备'}
        </button>
      </div>
    `;
  }

  renderTransferPanel() {
    return `
      <div class="card">
        <div class="card-header">
          <span class="card-title">传输任务</span>
          <span class="text-sm text-secondary">${this.state.sessions.length} 个会话</span>
        </div>
        ${this.renderSessionList()}
      </div>
    `;
  }

  renderSessionList() {
    if (this.state.sessions.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-state-icon">📤</div>
          <p>暂无传输任务</p>
          <p class="text-sm text-secondary">选择文件和设备开始传输</p>
        </div>
      `;
    }

    return `
      <div class="session-list">
        ${this.state.sessions.map(session => this.renderSessionItem(session)).join('')}
      </div>
    `;
  }

  renderSessionItem(session) {
    const firstFile = session.files?.[0];
    const fileName = firstFile?.name ?? '文件传输';
    const total = session.totalSize ?? 0;
    const transferred = session.transferredSize ?? 0;
    const progress = total > 0
      ? Math.round((transferred / total) * 100)
      : (session.status === 'completed' ? 100 : 0);
    return `
      <div class="session-item">
        <div class="session-info">
          <div class="session-filename">${fileName}</div>
          <div class="session-status">${session.status || '进行中'} ${progress}%</div>
        </div>
        <div class="session-progress">
          <div class="session-progress-bar" style="width: ${progress}%"></div>
        </div>
        <button class="btn btn-secondary text-sm" data-action="cancel-session" data-session-id="${session.id}">
          取消
        </button>
      </div>
    `;
  }

  renderHistoryPanel() {
    return `
      <div class="card">
        <div class="card-header">
          <span class="card-title">传输历史</span>
          <span class="text-sm text-secondary">${this.state.history.length} 条记录</span>
        </div>
        ${this.renderHistoryList()}
      </div>
    `;
  }

  renderHistoryList() {
    if (this.state.history.length === 0) {
      return `
        <div class="empty-state">
          <div class="empty-state-icon">📜</div>
          <p>暂无历史记录</p>
          <p class="text-sm text-secondary">已完成的传输会显示在这里</p>
        </div>
      `;
    }
    return `
      <div class="history-list">
        ${this.state.history.map(item => this.renderHistoryItem(item)).join('')}
      </div>
    `;
  }

  renderHistoryItem(item) {
    const firstFile = item.files?.[0];
    const fileName = firstFile?.name ?? '文件传输';
    const direction = item.direction === 'send' ? '发送' : '接收';
    const status = item.status || 'completed';
    const peer = item.peer?.name ?? '未知设备';
    // Prefer the captured end-event timestamp (set when transfer-completed/
    // failed/cancelled fired); fall back to session created_at for sessions
    // that ended before the app started (or whose event we missed).
    const endTime = this.sessionEndTimes?.get(item.id);
    const time = endTime
      ? new Date(endTime).toLocaleString('zh-CN', { hour12: false })
      : (item.created_at
        ? new Date(item.created_at * 1000).toLocaleString('zh-CN', { hour12: false })
        : '');
    return `
      <div class="session-item history-item" data-session-id="${item.id}">
        <div class="session-info">
          <div class="session-filename">${fileName}</div>
          <div class="session-status">${direction} · ${peer} · ${time}</div>
        </div>
        <div class="history-item-actions">
          <span class="status-badge status-badge-${status}">${this.statusLabel(status)}</span>
        </div>
      </div>
    `;
  }

  statusLabel(status) {
    return {
      completed: '完成',
      failed: '失败',
      cancelled: '取消',
    }[status] ?? status;
  }

  formatFileSize(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  attachEventListeners() {
    // Dismiss error
    const dismissBtn = this.container.querySelector('[data-action="dismiss-error"]');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', () => {
        this.state.error = null;
        this.render();
      });
    }

    // Manual IP input
    const addBtn = this.container.querySelector('[data-action="add-manual-ip"]');
    if (addBtn) {
      addBtn.addEventListener('click', () => this.handleAddManualIp());
    }

    // Peer selection
    this.container.querySelectorAll('.peer-item').forEach(item => {
      item.addEventListener('click', () => {
        const peerId = item.dataset.peerId;
        const peer = this.state.peers.find(p => p.id === peerId);
        this.state.selectedPeer = peer;
        this.render();
      });
    });

    // File picker
    const filePicker = this.container.querySelector('[data-action="pick-files"]');
    if (filePicker) {
      filePicker.addEventListener('click', () => this.handlePickFiles());
    }

    // Clear files
    const clearBtn = this.container.querySelector('[data-action="clear-files"]');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        this.state.selectedFiles = [];
        this.render();
      });
    }

    // Remove file
    this.container.querySelectorAll('[data-action="remove-file"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const index = parseInt(btn.dataset.index);
        this.state.selectedFiles.splice(index, 1);
        this.render();
      });
    });

    // Send files
    const sendBtn = this.container.querySelector('[data-action="send-files"]');
    if (sendBtn) {
      sendBtn.addEventListener('click', () => this.handleSendFiles());
    }

    // Cancel session
    this.container.querySelectorAll('[data-action="cancel-session"]').forEach(btn => {
      btn.addEventListener('click', () => this.handleCancelSession(btn.dataset.sessionId));
    });

    // Incoming request: accept
    const acceptBtn = this.container.querySelector('[data-action="accept-request"]');
    if (acceptBtn) {
      acceptBtn.addEventListener('click', () => this.handleAcceptIncoming(acceptBtn.dataset.requestId));
    }

    // Incoming request: reject
    const rejectBtn = this.container.querySelector('[data-action="reject-request"]');
    if (rejectBtn) {
      rejectBtn.addEventListener('click', () => this.handleRejectIncoming(rejectBtn.dataset.requestId));
    }
  }

  async handleAcceptIncoming(requestId) {
    if (!requestId) return;
    try {
      await api.transfer.accept(requestId);
    } catch (err) {
      this.state.error = err.message || 'Failed to accept transfer';
    }
    this.state.incomingRequest = null;
    this.render();
  }

  async handleRejectIncoming(requestId) {
    if (!requestId) return;
    try {
      await api.transfer.reject(requestId);
    } catch (err) {
      this.state.error = err.message || 'Failed to reject transfer';
    }
    this.state.incomingRequest = null;
    this.render();
  }

  async handleAddManualIp() {
    const input = this.container.querySelector('#manual-ip-input');
    const ip = input?.value?.trim();
    if (!ip) return;

    // Create a peer from IP
    const peer = {
      id: `manual-${ip}`,
      name: `设备 (${ip})`,
      host: ip,
      port: 53317,
    };

    this.state.peers.push(peer);
    this.render();
  }

  async handlePickFiles() {
    try {
      const files = await api.storage.pickFiles();
      if (files && files.length > 0) {
        this.state.selectedFiles = [...this.state.selectedFiles, ...files];
        this.render();
      }
    } catch (err) {
      this.state.error = err.message || 'Failed to pick files';
      this.render();
    }
  }

  async handleSendFiles() {
    if (!this.state.selectedPeer || this.state.selectedFiles.length === 0) return;

    try {
      await api.transfer.send(this.state.selectedPeer, this.state.selectedFiles);
      this.state.selectedFiles = [];
      await this.refreshTransfers();
      this.render();
    } catch (err) {
      this.state.error = err.message || 'Failed to send files';
      this.render();
    }
  }

  async handleCancelSession(sessionId) {
    try {
      await api.transfer.cancel(sessionId);
    } catch (err) {
      this.state.error = err.message || 'Failed to cancel transfer';
      this.render();
    }
  }

  async refreshTransfers() {
    const allSessions = await api.transfer.getSessions();
    allSessions.sort((a, b) => (b.created_at || 0) - (a.created_at || 0)); // Newest first
    console.log('[App] Fetched sessions:', allSessions);
    this.state.sessions = allSessions.filter(s => s.status === 'pending' || s.status === 'inprogress');
    this.state.history = allSessions.filter(s =>
      s.status === 'completed' || s.status === 'failed' || s.status === 'cancelled'
    );
  }
}

// Export singleton instance
export const app = new App();