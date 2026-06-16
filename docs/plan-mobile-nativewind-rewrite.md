# Mobile 端 NativeWind 改造 + 按测试用例重写页面

> 这是 [plan-mobile-nativewind-rewrite](../.claude/plans/docs-test-cases-md-mobile-functional-leaf.md) 的落地版快照，2026-06-10 实施。
> 执行追踪见 [plan-execution-log.md](./plan-execution-log.md)。

## Context

`mobile/src-uniffi/` 提供的 UniFFI 绑定层（`LocalSendCore` / `DiscoveryCore` / `TransferCore` + 4 个 callback）已经能覆盖 `docs/test-cases.md` 里所有 P0/P1 测试用例，Rust 核心逻辑无需改动。

当前 mobile UI 的问题：

1. **NativeWind 半吊子**：`src/tailwind.config.js` 存在并引用 `nativewind/preset`，但 `package.json` 缺包、babel 没挂 `nativewind/babel`、没有 `global.css`，导致代码里 62 处 `className=` 实际是死的。
2. **风格混用**：19 处 `StyleSheet.create` + 62 处 `className=`，新人接手不知道按哪种写。
3. **页面功能残缺**：`PeersScreen` / `TransfersScreen` / `SettingsScreen` 只覆盖了一部分测试用例（TC-SEC 配对/校验没暴露，TC-DIS-002 HTTP ping 入口缺失，TC-SES-003 断点续传入口缺失）。

目标：装好 NativeWind v4（裸 RN CLI，非 Expo），把所有 `StyleSheet` 迁到 `className`，按测试用例重写三个屏幕。

---

## 1. NativeWind v4 安装与配置（裸 RN CLI 配方）

### 1.1 安装包

```bash
cd mobile
yarn add nativewind@^4 react-native-reanimated@^3 react-native-safe-area-context
yarn add -D tailwindcss@^3.4 prettier-plugin-tailwindcss
```

### 1.2 创建 `mobile/global.css`

```css
@tailwind base;
@tailwind components;
@tailwind utilities;
```

### 1.3 `mobile/src/babel.config.js`

保留 `module-resolver` 插件，挂上 `nativewind/babel`，给 RN preset 加 `jsxImportSource: 'nativewind'`：

```js
const path = require('path');

module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      ['module:@react-native/babel-preset', { jsxImportSource: 'nativewind' }],
    ],
    plugins: [
      'nativewind/babel',
      [
        'module-resolver',
        {
          root: [path.resolve(__dirname)],
          extensions: [
            '.macos.js', '.macos.ts', '.macos.tsx',
            '.native.js', '.native.ts', '.native.tsx',
            '.js', '.ts', '.tsx', '.json',
          ],
          alias: { '@': path.resolve(__dirname) },
        },
      ],
    ],
  };
};
```

### 1.4 `mobile/metro.config.js`

在现有 `mergeConfig(defaultConfig, config)` 外面套 `withNativeWind(config, { input: './src/global.css' })`。

### 1.5 `mobile/nativewind-env.d.ts`

```ts
/// <reference types="nativewind/types" />
```

### 1.6 入口引用 global.css

`mobile/src/App.tsx` 顶部加 `import '../global.css';`（global.css 放在 `mobile/src/global.css`，与 babel 同级）。

### 1.7 修正 `mobile/src/tailwind.config.js`

保留 `presets: [require('nativewind/preset')]`，content glob 维持不变（已是相对 src/）。

### 1.8 验证

`App.tsx` 临时加 `<View className="bg-error-DEFAULT p-4"><Text className="text-white">tailwind-ok</Text></View>`，跑 `yarn android` 看到红色块即通过。

---

## 2. StyleSheet → className 全量迁移

规则：
- `StyleSheet.create({ x: { color: '#f00' }})` → `className="text-red-500"`
- 命中 `tailwind.config.js` 里的 brand/accent/success/error/warning 色板直接用，否则用 Tailwind 默认
- 复杂布局（absolute、flex 嵌套）保留 `style={{...}}`

### 2.1 文件清单

| 文件 | 改写策略 |
|------|----------|
| `mobile/src/App.tsx` | Tab 容器改 `flex-1 bg-light-background-root dark:bg-dark-background-root` |
| `mobile/src/screens/PeersScreen.tsx` | 全量重写（见 §3.1） |
| `mobile/src/screens/TransfersScreen.tsx` | 全量重写（见 §3.2） |
| `mobile/src/screens/SettingsScreen.tsx` | 全量重写（见 §3.3） |
| `mobile/src/components/Screen.tsx` | `className="flex-1"` |
| `mobile/src/components/TabBar.tsx` | className 切 tab |
| `mobile/src/components/ThemedText.tsx` | 颜色变体映射到 className |
| `mobile/src/components/ThemedView.tsx` | 颜色变体映射到 className |
| `mobile/src/components/ManualIpInput.tsx` | 重写为 NativeWind 风格 |
| `mobile/src/components/PeerList.tsx` | **删除**（已被 `components/PeerList/` 取代） |
| `mobile/src/components/IncomingRequestList.tsx` | 重写为 className |
| `mobile/src/components/SmartDateInput.tsx` | 重写为 className |
| `mobile/src/components/TransferSessionList.tsx` | 合并进 `components/Transfer/SessionList.tsx` 然后删除 |
| `mobile/src/components/FileList/{FileItem,FileList,FilePreview}.tsx` | className |
| `mobile/src/components/FilePicker/{FileDropZone,FilePickerButton}.tsx` | className |
| `mobile/src/components/Modal/*.tsx`（6 个） | className |
| `mobile/src/components/Permission/*.tsx`（3 个） | className |
| `mobile/src/components/Transfer/ProgressBar.tsx` | 确认无 StyleSheet 残留 |
| `mobile/src/components/Transfer/SessionList.tsx` | 确认 |
| `mobile/src/components/Transfer/TransferHistory.tsx` | 重写为 className |
| `mobile/src/components/PeerList/*.tsx`（3 个） | 重写为 className |

---

## 3. 三个屏幕重写（按测试用例）

所有屏幕只调 `MobileCore`（`mobile/src/features/core/MobileCore.ts`），用 `useReactive`（`mobile/src/hooks/useReactive.ts`）订阅。

### 3.1 `PeersScreen` — 覆盖 TC-DIS

| 测试用例 | UI 落点 |
|----------|---------|
| TC-DIS-001 UDP 广播 | 顶部 status chip 显示「已开启 / 已停止」 |
| TC-DIS-002 HTTP ping | peer 卡片右侧加「🔄 ping」按钮 → `core.discovery.pingPeer()` |
| TC-DIS-003 超时移除 | 订阅 `subscribePeers`，core 已实现 15s 移除 |
| TC-DIS-004 信息更新 | 订阅的 peer.name 变更直接反映 |
| TC-DIS-005 多设备 | 列表渲染 + `peer_count` 角标 |
| TC-DIS-006 跨平台 | peer 卡片图标按 platform 区分 |
| TC-PFM-002 文件选择 | 右下 FAB「发送文件」→ `core.pickFiles()` |
| 手动 IP | 「+ 添加设备」按钮 → `ManualIpInput` modal |
| TC-UI 本机信息 | 顶部「本机」卡片：name / id / host:port |

### 3.2 `TransfersScreen` — 覆盖 TC-TRF + TC-SES + TC-ERR

顶部 SegmentedControl 三段：**接收中** / **活动** / **历史**。

**接收中段**：每条 incoming request 卡片「接受 / 拒绝」按钮 → `core.transfer.acceptRequest()` / `rejectRequest()`。TC-ERR-003 存储不足时弹 ErrorDialog。

**活动段**：每条 active session 卡片：peer + 状态 chip + 进度条 + 文件列表 + 速度 + ETA + ✕ 取消。失败卡片显示「重试」→ `core.transfer.resume()`。TC-TRF-001/002/003/005/006 + TC-SES-002/003/005 全部覆盖。

**历史段**：按 `created_at` 倒序，completed/failed/cancelled 全部。失败条目可「重新发送」。TC-SES-004 覆盖。

### 3.3 `SettingsScreen` — 覆盖 TC-UI + TC-SEC

| 测试用例 | UI 落点 |
|----------|---------|
| TC-UI 设备名 | 输入框 → `core.setAlias()` |
| TC-UI 端口 | 数字输入 → `core.setHttpPort()` |
| TC-DIS-001 启停发现 | 开关 → `discovery.start()/stop()` |
| TC-TRF 启停 HTTP | 开关 → `core.startHttpServer()/stopHttpServer()` |
| **TC-SEC-001 配对** | 开关 → `core.setRequirePairing()` |
| **TC-SEC-002 校验** | 开关 → `core.setVerifyChecksum()` |
| TC-PFM-001 下载目录 | 显示 + 更换 |
| 关于 | 版本号（`getCoreVersion()`） |

### 3.4 错误处理

`useReactive` 增加 `subscribeErrors` 流，`CoreError` → `ErrorDialog` 文案映射（见 plan §3.4 表格）。

### 3.5 需要补的 `MobileCore` 门面方法

- `setAlias(name)` / `setHttpPort(port)` / `setRequirePairing(on)` / `setVerifyChecksum(on)` / `setDownloadDir(path)`
- 背后调 `core.applyConfig(partial)`，若 backend 未暴露，**列入 stub + TODO**，本次先把按钮画上。

---

## 4. 文件清单

### 必改
- `mobile/package.json` — 加 deps
- `mobile/src/babel.config.js` — 加 nativewind/babel
- `mobile/metro.config.js` — 套 withNativeWind
- `mobile/src/global.css` — 新建
- `mobile/nativewind-env.d.ts` — 新建
- `mobile/src/tailwind.config.js` — 修 content glob
- `mobile/src/App.tsx` — 引入 global.css，切到 NativeWind
- 三个屏幕（PeersScreen / TransfersScreen / SettingsScreen）— 重写
- 19 个 component 文件 —— 迁 className

### 删除
- `mobile/src/components/PeerList.tsx`
- `mobile/src/components/TransferSessionList.tsx`

### 视情况改
- `mobile/src/features/core/MobileCore.ts` — 补 setter
- `mobile/src/hooks/useReactive.ts` — 加 subscribeErrors
- `mobile/src/components/Modal/ErrorDialog.tsx` — 加错误文案映射

---

## 5. 验证

### 5.1 NativeWind 编译验证
1. `cd mobile && yarn install`
2. 临时红色块验证 Tailwind className 编译通过
3. `yarn tsc --noEmit`
4. `yarn lint`

### 5.2 测试用例覆盖验证
按 `docs/test-cases.md` 的回归清单逐条手动跑（详见 plan §5.2 表）。

### 5.3 静态检查
- `grep -r "StyleSheet.create" mobile/src --include="*.tsx" --include="*.ts"` 必须返回 0
- `grep -r "from 'react-native'.*StyleSheet" mobile/src` 必须返回 0
