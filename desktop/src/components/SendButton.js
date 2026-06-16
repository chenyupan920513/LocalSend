/**
 * SendButton component - triggers file transfer
 */
export function SendButton({ targetPeer, fileCount, disabled, onClick }) {
  const targetName = targetPeer?.name || '未选择设备';
  return `
    <div class="send-button-container">
      <button class="btn btn-primary" data-action="send-files" ${disabled ? 'disabled' : ''}>
        发送到 ${targetName}
        ${fileCount > 0 ? ` (${fileCount} 个文件)` : ''}
      </button>
    </div>
  `;
}