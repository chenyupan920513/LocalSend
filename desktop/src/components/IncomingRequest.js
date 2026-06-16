/**
 * IncomingRequest component - modal for incoming file requests.
 *
 * The `request` prop carries the CoreEvent::IncomingRequest payload
 * (mapped by the caller): { requestId, senderName, files }.
 * Accept/reject buttons carry `data-request-id` so the caller can
 * delegate clicks and look up the right `requestId` to send back to
 * the Rust core.
 */
export function IncomingRequest({ request, onAccept, onReject }) {
  if (!request) return '';

  return `
    <div class="incoming-request-overlay">
      <div class="incoming-request">
        <div class="incoming-request-header">
          <div class="incoming-request-icon">📥</div>
          <div>
            <div class="incoming-request-title">收到文件传输请求</div>
            <div class="incoming-request-subtitle">来自 ${request.senderName}</div>
          </div>
        </div>
        <div class="incoming-request-files">
          ${(request.files || []).map(f => `
            <div class="incoming-request-file">
              <span class="file-icon">📄</span>
              <span class="file-name">${f.name}</span>
              <span class="file-size">${formatFileSize(f.size)}</span>
            </div>
          `).join('')}
        </div>
        <div class="incoming-request-actions">
          <button class="btn btn-secondary" data-action="reject-request" data-request-id="${request.requestId}">拒绝</button>
          <button class="btn btn-primary" data-action="accept-request" data-request-id="${request.requestId}">接受</button>
        </div>
      </div>
    </div>
  `;
}

function formatFileSize(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}