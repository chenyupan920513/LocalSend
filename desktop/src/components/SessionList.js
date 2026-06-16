/**
 * SessionList component - displays active transfer sessions
 */
export function SessionList({ sessions = [], onCancel }) {
  if (sessions.length === 0) {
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
      ${sessions.map(session => SessionItem({ session, onCancel })).join('')}
    </div>
  `;
}

function SessionItem({ session, onCancel }) {
  const progress = session.progress || 0;
  return `
    <div class="session-item">
      <div class="session-info">
        <div class="session-filename">${session.fileName || '文件传输'}</div>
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