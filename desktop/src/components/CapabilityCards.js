/**
 * CapabilityCards component - displays app features
 */
export function CapabilityCards() {
  const features = [
    { icon: '📱', title: '跨端连接', desc: '支持桌面端与移动端互传' },
    { icon: '📡', title: '局域网发现', desc: '自动发现同网络设备' },
    { icon: '📁', title: '文件传输', desc: '支持任意文件和文件夹' },
    { icon: '🔒', title: '传输安全', desc: '本地网络加密传输' },
  ];

  return `
    <div class="card mt-4">
      <div class="card-header">
        <span class="card-title">功能特性</span>
      </div>
      <div class="capability-cards">
        ${features.map(f => `
          <div class="capability-card">
            <div class="capability-icon">${f.icon}</div>
            <div class="capability-info">
              <div class="capability-title">${f.title}</div>
              <div class="capability-desc">${f.desc}</div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}