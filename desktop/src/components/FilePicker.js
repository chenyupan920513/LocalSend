/**
 * FilePicker component - file selection area
 */
export function FilePicker({ onPick }) {
  return `
    <div class="file-picker-area" data-action="pick-files">
      <div class="file-picker-icon">📁</div>
      <p class="file-picker-text">点击选择文件或将文件拖拽到此处</p>
    </div>
  `;
}