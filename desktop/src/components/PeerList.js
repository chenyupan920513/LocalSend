/**
 * PeerList component - displays discovered peers
 */
export function PeerList({ peers = [], selectedPeer = null, onSelect }) {
  if (peers.length === 0) {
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
      ${peers.map(peer => PeerItem({ peer, selectedPeer, onSelect })).join('')}
    </div>
  `;
}

function PeerItem({ peer, selectedPeer, onSelect }) {
  const isSelected = selectedPeer?.id === peer.id;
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