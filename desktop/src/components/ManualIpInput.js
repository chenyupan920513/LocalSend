/**
 * ManualIpInput component - for manually adding a peer by IP
 */
export function ManualIpInput({ onAdd }) {
  return `
    <div class="manual-ip-input">
      <input type="text" placeholder="输入 IP 地址手动添加设备" id="manual-ip-input" />
      <button class="btn btn-secondary" data-action="add-manual-ip">添加</button>
    </div>
  `;
}