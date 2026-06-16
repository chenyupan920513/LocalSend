/**
 * FilePreview component - displays selected files
 */
export function FilePreview({ files = [], onRemove }) {
  if (files.length === 0) return '';

  return `
    <div class="file-preview-grid">
      ${files.map((file, index) => `
        <div class="file-preview-item" data-index="${index}">
          ${file.thumbnail ? `<img src="${file.thumbnail}" alt="${file.name}" />` : `
            <div class="file-icon">📄</div>
          `}
          <button class="file-preview-remove" data-action="remove-file" data-index="${index}">&times;</button>
        </div>
      `).join('')}
    </div>
  `;
}

/**
 * SelectedFiles component - list of selected files
 */
export function SelectedFiles({ files = [], onRemove, onClear }) {
  if (files.length === 0) return '';

  return `
    <div class="selected-files">
      ${files.map((file, index) => `
        <div class="selected-file-item">
          <div class="selected-file-info">
            <div class="selected-file-icon">📄</div>
            <div>
              <div class="selected-file-name">${file.name}</div>
              <div class="selected-file-size">${formatFileSize(file.size)}</div>
            </div>
          </div>
          <button class="selected-file-remove" data-action="remove-file" data-index="${index}">&times;</button>
        </div>
      `).join('')}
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