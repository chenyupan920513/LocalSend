# macOS 客户端自动化测试教程

本项目的 macOS 客户端测试分为两层：**集成测试**（Jest，在 Node.js 中运行）和 **E2E 测试**（Shell 脚本，在真实 macOS 应用上运行）。

---

## 目录

- [快速开始](#快速开始)
- [集成测试](#集成测试)
  - [运行方式](#运行方式)
  - [测试覆盖范围](#测试覆盖范围)
  - [测试文件结构](#测试文件结构)
  - [编写新测试](#编写新测试)
- [E2E 测试](#e2e-测试)
  - [运行方式](#运行方式-1)
  - [执行流程](#执行流程)
  - [参数说明](#参数说明)
  - [输出解读](#输出解读)
- [共享测试工具库](#共享测试工具库)
  - [工厂函数](#工厂函数)
  - [Mock 配置](#mock-配置)
  - [HTTP 请求构建器](#http-请求构建器)
  - [异步工具](#异步工具)
- [Mock 注意事项](#mock-注意事项)
- [常见问题](#常见问题)

---

## 快速开始

```bash
# 安装依赖
pnpm install

# 运行 macOS 集成测试（最快，不需要启动应用）
pnpm test:macos

# 运行全量单元测试
pnpm test:ci

# 运行 E2E 测试（需要 Xcode 构建环境）
pnpm test:macos:e2e

# 集成测试 + E2E 一步到位
pnpm test:macos:all
```

---

## 集成测试

### 运行方式

| 命令 | 说明 |
|------|------|
| `pnpm test:macos` | 仅运行 macOS 集成测试（42 个用例） |
| `pnpm test:ci` | 运行全量 192 个测试用例（包含 macOS 集成测试） |
| `npx jest features/__tests__/macos-integration.test.ts --verbose` | 运行并显示每个用例名称 |

### 测试覆盖范围

集成测试文件：`features/__tests__/macos-integration.test.ts`

| 测试组 | 用例数 | 覆盖内容 |
|--------|--------|----------|
| macOS Platform Detection | 3 | 平台识别、桌面判断、能力声明 |
| DesktopStorageAdapter | 9 | 文件选择（正常/取消/多文件/缺失字段/异常）、文件保存（Downloads/特殊字符/失败回退） |
| StorageService - macOS Platform | 2 | 适配器工厂、方法委托 |
| HttpServerAdapter - HTTP 路由 | 7 | 生命周期、ping/send/CORS/404、回调触发、状态清理 |
| TransferServer - 集成 | 2 | 接受/拒绝请求 |
| HttpTransferAdapter - 发送 | 4 | 会话创建、多会话、接受、取消 |
| DiscoveryService - macOS | 3 | 启动/停止、初始设备列表、添加设备 |
| SecurityService - macOS | 5 | 默认策略、校验、连接许可、宽松/严格模式 |
| Full Transfer Flow | 2 | 完整发送→接收→接受/拒绝流程 |
| Multipart Upload | 1 | multipart/form-data 解析与文件保存 |
| Static Checks | 3 | 平台、适配器、能力静态验证 |
| Concurrent Connections | 2 | 顺序请求、异常请求容错 |

### 测试文件结构

```text
features/__tests__/macos-integration.test.ts
├── Mocks 区域（jest.mock 必须在 import 之前）
│   ├── react-native         → Platform.OS = 'macos'
│   ├── expo-file-system     → 路径常量 + 异步方法
│   ├── expo-file-system/legacy → HttpServerAdapter 使用的旧版 API
│   ├── react-native-tcp-socket → null（模拟不可用→仿真模式）
│   ├── (global).FileSystem  → HttpServerAdapter 全局引用
│   ├── expo-document-picker → 文件选择器
│   ├── expo-device          → 设备信息
│   └── expo-secure-store    → 安全存储
│
├── Imports 区域（在所有 mock 之后）
│
├── 辅助函数
│   ├── makePeer / makeFile / makeSession → 测试数据工厂
│   ├── createMockSocket → 模拟 TCP socket（事件驱动）
│   ├── buildHttpGet / buildHttpPost / buildHttpOptions → 构造原始 HTTP 请求
│   └── parseResponse → 解析 HTTP 响应
│
└── 测试组 × 12（每个 describe 一组独立功能）
```

### 编写新测试

**1. 在 `macos-integration.test.ts` 中添加新的 describe 块：**

```typescript
describe('新功能 - macOS', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // 初始化测试对象
  });

  it('测试场景描述', async () => {
    // Arrange — 用 makePeer/makeFile 构造测试数据
    const peer = makePeer({ host: '192.168.1.200' });

    // Act — 调用业务方法
    const result = await someService.doSomething(peer);

    // Assert — 验证结果
    expect(result.status).toBe('completed');
  });
});
```

**2. 如果需要测试 HTTP 服务路由，用 mock socket：**

```typescript
it('测试新的 API 路由', async () => {
  await adapter.start(53317);

  // 构造 HTTP 请求
  const socket = createMockSocket(buildHttpPost('/api/new-endpoint', { key: 'value' }));

  // 注入到 adapter
  (adapter as any).handleConnection(socket);

  // 等待异步处理
  await new Promise((r) => setTimeout(r, 100));

  // 检查写入的响应
  const response = parseResponse(socket.written.join(''));
  expect(response.statusCode).toBe(200);

  await adapter.stop();
});
```

**3. 如果需要测试 multipart 上传：**

```typescript
import { buildHttpUpload } from '@/scripts/test-helpers/macos-test-utils';

const uploadRequest = buildHttpUpload('session-123', 'file.txt', 'file content');
const socket = createMockSocket(uploadRequest);
(adapter as any).handleConnection(socket);
```

---

## E2E 测试

### 运行方式

| 命令 | 说明 |
|------|------|
| `pnpm test:macos:e2e` | 完整流程：构建 → 启动 → API 测试 → 静态检查 → 清理 |
| `pnpm test:macos:e2e -- --skip-build` | 跳过构建，仅测试 API（应用需已构建） |
| `pnpm test:macos:e2e -- --verbose` | 显示详细输出（含 API 响应内容） |
| `bash scripts/test-macos-e2e.sh --help` | 查看帮助 |

### 执行流程

```
Step 1: 构建 macOS应用
  └─ xcodebuild → expo-app.app

Step 2: 启动应用
  └─ open expo-app.app → 轮询 /api/ping 直到 200（最长 30 秒）

Step 3: HTTP API 测试
  ├─ GET  /api/ping     → 验证 id/name/platform 字段
  ├─ OPTIONS /api/send  → 验证 CORS 预检返回 204
  ├─ POST /api/send     → 验证返回 sessionId
  ├─ POST /api/upload   → 验证 multipart 文件上传
  └─ GET  /api/unknown  → 验证返回 404

Step 4: Entitlements 检查
  ├─ network.client       → 出站网络
  ├─ network.server       → 入站网络（HTTP 服务器监听）
  ├─ files.user-selected.read-write → 写入接收文件
  └─ app-sandbox          → 沙箱启用

Step 5: Info.plist 检查
  ├─ NSAllowsArbitraryLoads → 允许 HTTP 局域网通信
  └─ RCTNewArchEnabled      → 新架构启用

Step 6: 清理
  └─ pkill expo-app + 清理 Metro 进程
```

### 参数说明

| 参数 | 说明 |
|------|------|
| `--skip-build` | 跳过 xcodebuild 构建步骤，适用于应用已构建或正在调试 |
| `--verbose` | 显示 xcodebuild 完整输出和 API 响应内容 |
| `--help` | 显示帮助信息 |

### 输出解读

```
============================================
  Step 3: HTTP API 测试
============================================

--- 3.1 GET /api/ping ---
  ✓ PASS: Ping 返回设备信息 (id, name, platform)

--- 3.2 OPTIONS /api/send (CORS) ---
  ✓ PASS: CORS 预检返回 204

--- 3.3 POST /api/send (文件元数据) ---
  ✓ PASS: Send 返回 sessionId: session-1747...

============================================
  测试报告
============================================
  总计: 12
  通过: 10
  失败: 2

失败详情:
  ✗ network.server entitlement: 缺少入站网络权限，HTTP 服务器可能无法在沙箱内监听端口
  ✗ files.user-selected.read-write: 缺少文件写入权限，保存接收文件可能失败
```

- `✓ PASS` — 测试通过
- `✗ FAIL` — 测试失败，附失败原因
- `⊘ SKIP` — 测试跳过（附跳过原因）

**退出码**：全部通过返回 `0`，有失败返回 `1`。

---

## 共享测试工具库

文件：`scripts/test-helpers/macos-test-utils.ts`

### 工厂函数

所有工厂函数支持 `overrides` 参数覆盖默认值：

```typescript
import { makePeer, makeFile, makeSession, makeLocalDevice, makeIncomingRequest } from '@/scripts/test-helpers/macos-test-utils';

// 使用默认值
const peer = makePeer();
// → { id: 'peer-1', name: 'Test MacBook', host: '192.168.1.100', port: 53317, platform: 'macos', ... }

// 覆盖部分字段
const remotePeer = makePeer({ host: '192.168.1.200', name: 'Remote iMac' });

const file = makeFile({ name: 'photo.jpg', size: 2048000, mimeType: 'image/jpeg' });
const session = makeSession({ status: 'transferring', progress: 50 });
const device = makeLocalDevice({ name: 'Mac Mini' });
const request = makeIncomingRequest({ peerName: 'Sender' });
```

### Mock 配置

预置的 macOS 平台 mock 对象，可直接用于 `jest.mock`：

```typescript
import { macosReactNativeMock, macosFileSystemMock, macosDocumentPickerMock } from '@/scripts/test-helpers/macos-test-utils';

jest.mock('react-native', () => macosReactNativeMock);
jest.mock('expo-file-system', () => macosFileSystemMock);
jest.mock('expo-document-picker', () => macosDocumentPickerMock);
```

可用对象：

| 导出名 | 对应模块 | 说明 |
|--------|----------|------|
| `macosReactNativeMock` | react-native | Platform.OS='macos' + StyleSheet + Dimensions |
| `macosFileSystemMock` | expo-file-system | 路径常量 + 全部异步方法 |
| `macosDocumentPickerMock` | expo-document-picker | getDocumentAsync |
| `macosDeviceMock` | expo-device | 设备名 + 型号 |
| `macosSecureStoreMock` | expo-secure-store | set/get/delete |

**模拟 TCP 服务器**（用于测试真实 socket 行为，而非仿真模式）：

```typescript
import { createMockTcpServer } from '@/scripts/test-helpers/macos-test-utils';

const { mockTcpSocket, simulateRequest } = createMockTcpServer();

// 替换全局 TcpSocket
jest.mock('react-native-tcp-socket', () => mockTcpSocket);

// 模拟客户端请求
const socket = simulateRequest(buildHttpGet('/api/ping'));
```

### HTTP 请求构建器

构造原始 HTTP/1.1 请求 Buffer，用于测试 `HttpServerAdapter.handleConnection`：

```typescript
import { buildHttpGet, buildHttpPost, buildHttpUpload, buildHttpOptions } from '@/scripts/test-helpers/macos-test-utils';

// GET 请求
const getRequest = buildHttpGet('/api/ping');

// POST JSON 请求
const postRequest = buildHttpPost('/api/send', {
  deviceId: 'test-device',
  deviceName: 'Test',
  files: [{ id: 'f1', name: 'test.txt', size: 100 }],
});

// POST multipart 上传
const uploadRequest = buildHttpUpload(
  'session-abc',     // sessionId
  'photo.jpg',       // 文件名
  Buffer.from('...') // 文件内容（支持 string 或 Buffer）
);

// OPTIONS CORS 预检
const optionsRequest = buildHttpOptions('/api/send');
```

**响应解析器**：

```typescript
import { parseHttpResponse } from '@/scripts/test-helpers/macos-test-utils';

const parsed = parseHttpResponse(socket.written.join(''));
// → { statusCode: 200, statusText: 'OK', headers: { ... }, body: '{"id":"..."}' }
```

### 异步工具

```typescript
import { waitFor } from '@/scripts/test-helpers/macos-test-utils';

// 轮询等待条件成立（默认超时 5s，间隔 50ms）
await waitFor(() => adapter.isRunning());

// 自定义超时
await waitFor(() => peers.length > 0, { timeout: 10000, interval: 200 });
```

---

## Mock 注意事项

### 为什么需要 `(global as any).FileSystem`？

`HttpServerAdapter.ts` 中直接使用 `FileSystem.documentDirectory` 而没有 import 语句（运行时由 React Native 全局注入）。在 Jest 环境中此全局变量不存在，需手动设置：

```typescript
(global as any).FileSystem = {
  documentDirectory: 'file:///Users/test/Documents/Expo/',
  cacheDirectory: 'file:///Users/test/Library/Caches/Expo/',
  downloadDirectory: 'file:///Users/test/Downloads/',
};
```

### 为什么需要同时 mock `expo-file-system` 和 `expo-file-system/legacy`？

`HttpServerAdapter.ts` 同时使用了两个入口：

```typescript
import { EncodingType } from 'expo-file-system';              // 新版 API
import { writeAsStringAsync, ... } from 'expo-file-system/legacy';  // 旧版 API
```

Jest 对子路径 `expo-file-system/legacy` 的 mock 与主模块 `expo-file-system` 互不影响，需要分别设置。

### `react-native-tcp-socket` mock 为 null 的含义

当 `react-native-tcp-socket` 不可用时，`HttpServerAdapter` 进入**仿真模式**（`running = true` 但不监听端口）。测试中 mock 为 `null` 即模拟此场景。

如需测试真实 TCP 行为，使用 `createMockTcpServer()` 代替。

### Mock 顺序

Jest 的 `jest.mock()` 调用会被提升（hoisted）到文件顶部，不受代码位置影响。但以下规则需注意：

1. `jest.mock()` 必须在 `import` 之前（代码风格，实际会被 hoist）
2. `(global as any).FileSystem = ...` 不受 hoist，需放在 mock 区域之后、import 之前
3. 使用 `jest.fn()` 的 mock 工厂函数不能引用外部变量（除非变量也是 `jest.fn()`）

---

## 常见问题

### Q: 运行 `pnpm test:macos` 报 `__fbBatchedBridgeConfig is not set`

缺少必要的 mock。确保测试文件顶部 mock 了以下模块：

```typescript
jest.mock('expo-file-system/legacy', () => ({ ... }));
jest.mock('react-native-tcp-socket', () => null);
(global as any).FileSystem = { documentDirectory: '...' };
```

### Q: E2E 测试启动应用超时

1. 确认 Metro 开发服务器在运行（`lsof -i :8081`）
2. 确认 Xcode 项目已通过 `pod install` 安装依赖（`cd macos && pod install`）
3. 确认 `expo-app.entitlements` 包含 `network.server` 权限
4. 尝试先手动构建一次：`open macos/expo-app.xcodeproj`，在 Xcode 中 Run

### Q: E2E 测试报告 entitlements 缺失

当前 `expo-app.entitlements` 缺少以下权限，会导致部分功能在沙箱环境下异常：

| 缺失权限 | 影响 |
|----------|------|
| `com.apple.security.network.server` | HTTP 服务器无法监听端口，无法接收文件 |
| `com.apple.security.files.user-selected.read-write` | 无法保存接收文件到本地 |

修复方法：编辑 `macos/expo-app-macOS/expo-app.entitlements`，添加对应权限。

### Q: 如何只运行某个测试组？

```bash
# 运行名称匹配的测试组
npx jest features/__tests__/macos-integration.test.ts -t "DesktopStorageAdapter"

# 运行单个测试用例
npx jest features/__tests__/macos-integration.test.ts -t "opens native macOS file picker"
```

### Q: 测试超时或卡住

集成测试中 `createMockSocket` 使用 `process.nextTick` 触发数据事件，等待 100ms 即可。如果涉及多步异步操作，适当增加等待时间：

```typescript
await new Promise((r) => setTimeout(r, 200));
```

E2E 脚本中可调整 `TIMEOUT_START`（应用启动等待，默认 30s）和 `TIMEOUT_REQUEST`（HTTP 请求超时，默认 10s）。

### Q: 如何为其他平台编写类似测试？

复制 `macos-integration.test.ts`，修改以下内容：

1. `jest.mock('react-native', ...)` 中 `Platform.OS` 改为目标平台
2. 替换平台特定的适配器（如 `DesktopStorageAdapter` → `MobileStorageAdapter`）
3. 调整 mock 工厂中的设备数据
4. 创建对应的 E2E 脚本（参考 `test-web-to-android.sh`）
