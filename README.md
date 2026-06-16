# LocalSend - 内网文件传输

基于 **共享 Rust 核心** 的跨端内网文件传输应用。桌面端使用 Tauri + React，移动端使用 Expo + React Native，底层共享同一份 Rust 业务逻辑核心。

> 📖 **详细技术方案请参阅 [技术设计文档](./docs/technical-design.md)**

---

## 核心架构

### 架构理念

**一套 Rust 核心 + 两套壳**：桌面端和移动端不是两个独立产品，而是同一个 Rust 核心外面套了两个不同的平台适配层。

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              UI 层                                           │
│  ┌─────────────────────────────┐     ┌─────────────────────────────┐       │
│  │    桌面端：Tauri + React     │     │    移动端：Expo + RN         │       │
│  │    React Native Web         │     │    NativeWind               │       │
│  └─────────────────────────────┘     └─────────────────────────────┘       │
└─────────────────────────────┬───────────────────────────────────────────────┘
                              │
┌─────────────────────────────▼───────────────────────────────────────────────┐
│                           平台适配层                                         │
│  ┌─────────────────────────────┐     ┌─────────────────────────────┐       │
│  │    Tauri IPC                │     │    UniFFI + JSI             │       │
│  │    #[tauri::command]        │     │    Turbo Module             │       │
│  └─────────────────────────────┘     └─────────────────────────────┘       │
└─────────────────────────────┬───────────────────────────────────────────────┘
                              │
┌─────────────────────────────▼───────────────────────────────────────────────┐
│                         共享 Rust 核心 (localsend-core)                      │
│                                                                              │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │    核心业务模块                                                       │   │
│  │    - DiscoveryCore    设备发现（UDP 广播 + HTTP ping）               │   │
│  │    - TransferCore     文件传输（协议、分片、进度、断点续传）           │   │
│  │    - SessionManager   会话状态机                                      │   │
│  │    - SecurityPolicy   安全策略（配对、校验）                           │   │
│  │    - StorageCore      文件存储                                        │   │
│  │    - EventDispatcher  事件分发                                        │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
│                                                                              │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │    平台能力 Trait 注入                                                │   │
│  │    - PlatformCapabilities    平台基础能力                             │   │
│  │    - FilePicker              文件选择能力                             │   │
│  │    - EventSender             事件发送能力                             │   │
│  │    - SessionStore            会话持久化能力                           │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 核心优势

| 维度 | 传统方案 | LocalSend 方案 |
|------|----------|----------------|
| 代码复用 | 桌面/移动各写一遍 | 共享 Rust 核心，80%+ 复用 |
| 行为一致性 | 两套实现，手动同步 | 同一核心，自动一致 |
| 类型安全 | 手动维护 | ts-rs 自动生成 |
| 移动端性能 | JS Bridge 开销 | UniFFI JSI 直调 |
| 维护成本 | 高 | 低 |

---

## 技术栈

### 共享核心 (Rust)

| 技术 | 版本 | 用途 |
|------|------|------|
| **Rust** | 1.95+ | 核心业务逻辑 |
| **tokio** | 1.x | 异步运行时 |
| **axum** | 0.8 | HTTP 服务器 |
| **socket2** | 0.5 | UDP 广播 |
| **ts-rs** | 10.x | TypeScript 类型生成 |
| **uniffi** | 0.29 | 移动端 FFI 绑定 |

### 桌面端

| 技术 | 版本 | 用途 |
|------|------|------|
| **Tauri** | 2.x | 桌面应用框架 |
| **React** | 19.x | UI 框架 |
| **React Native Web** | 0.21 | 跨平台组件 |
| **TypeScript** | 5.8 | 类型安全 |

### 移动端

| 技术 | 版本 | 用途 |
|------|------|------|
| **Expo** | 54.x | 跨平台开发框架 |
| **React Native** | 0.81.5 | 移动端 UI |
| **NativeWind** | latest | Tailwind CSS 样式 |
| **UniFFI** | 0.29 | Rust 绑定（JSI/Turbo Module） |

---

## 目录结构

```
local_send/
├── src-core/                     # 共享 Rust 核心
│   ├── capabilities/             # 平台能力 trait
│   ├── discovery/                # 设备发现模块
│   ├── transfer/                 # 文件传输模块
│   ├── storage/                  # 文件存储模块
│   ├── security/                 # 安全策略模块
│   ├── events/                   # 事件系统
│   └── models/                   # 数据模型（ts-rs 生成）
│
├── src-tauri/                    # 桌面端适配层
│   ├── commands/                 # Tauri IPC 命令
│   ├── platform/                 # 桌面端 trait 实现
│   └── events/                   # TauriEventSender
│
├── src-uniffi/                   # 移动端适配层
│   ├── platform/                 # 移动端 trait 实现
│   └── events/                   # UniFFIEventSender
│
├── packages/
│   └── localsend-mobile/         # React Native 包
│
├── shared/types/                 # 自动生成的 TypeScript 类型
│
├── app/                          # Expo Router 路由
├── screens/                      # 页面组件
├── components/                   # 可复用组件
├── contexts/                     # React Context
│
└── docs/
    └── technical-design.md       # 技术设计文档
```

---

## 核心模块

### PlatformCapabilities - 平台基础能力

```rust
pub trait PlatformCapabilities: Send + Sync {
    fn get_download_dir(&self) -> PathBuf;
    fn get_app_data_dir(&self) -> PathBuf;
    fn get_device_id(&self) -> Result<String>;
    fn get_device_name(&self) -> String;
    fn get_local_ip(&self) -> Result<IpAddr>;
}
```

### DiscoveryCore - 设备发现

- UDP 广播发现（端口 53318，5 秒周期）
- HTTP ping 验证（端口 53317）
- 设备超时移除（15 秒）

### TransferCore - 文件传输

- 传输协议：`POST /api/send` → `POST /api/upload`
- 会话状态机管理
- 分片传输、进度跟踪
- 断点续传支持

### EventDispatcher - 事件分发

- 设备发现事件：`PeerDiscovered`, `PeerLost`
- 传输事件：`TransferProgress`, `TransferCompleted`
- 接收事件：`IncomingRequest`, `RequestAccepted`

---

## 平台适配

### 桌面端 (Tauri IPC)

- 使用 `#[tauri::command]` 暴露 API
- 通过 `app.emit()` 推送事件
- 实现 `PlatformCapabilities` 等 trait

### 移动端 (UniFFI + JSI)

- 使用 `#[uniffi::export]` 暴露 API
- 通过 callback interface 推送事件
- 实现 `MobileCapabilities` callback

---

## 类型同步

使用 **ts-rs** 自动生成 TypeScript 类型：

```rust
#[derive(Serialize, Deserialize, TS)]
#[ts(export, export_to = "shared/types/generated.ts")]
pub struct PeerDevice {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
}
```

构建时自动生成，前后端类型永远一致。

---

## 快速开始

### 环境准备

```bash
# Rust 环境
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

# Node.js 环境
pnpm install
```

### 桌面端开发

```bash
pnpm dev:tauri
```

### 移动端开发

```bash
pnpm dev          # 开发服务器
pnpm android      # Android
pnpm ios          # iOS
```

---

## 开发脚本

项目提供了一系列自动化脚本来简化开发和测试流程。

### Tauri macOS 构建与测试

```bash
# 完整构建和测试
./scripts/build-and-test-tauri-macos.sh

# 跳过构建，仅运行测试
./scripts/build-and-test-tauri-macos.sh --skip-build

# 详细输出模式
./scripts/build-and-test-tauri-macos.sh --verbose

# 测试后保持应用运行
./scripts/build-and-test-tauri-macos.sh --keep-running
```

**功能：**
- 构建 Tauri macOS 应用（Rust 后端 + 前端）
- 启动应用并等待 HTTP 服务就绪
- 测试 API 端点 (`/api/ping`, `/api/peers`)
- 检查进程状态和内存使用

### Android 构建脚本

```bash
# 构建 Android APK
./scripts/build-android.sh
```

### 测试脚本

| 脚本 | 用途 |
|------|------|
| `build-and-test-tauri-macos.sh` | Tauri macOS 构建和测试 |
| `build-android.sh` | Android APK 构建 |
| `test-macos-client.sh` | macOS 客户端 API 测试 |
| `dev.sh` | 开发环境启动 |

---

## 通信协议

### 端口

| 端口 | 用途 |
|------|------|
| **53317** | HTTP 服务（文件传输、ping） |
| **53318** | UDP 广播（设备发现） |

### API 端点

| 端点 | 方法 | 用途 |
|------|------|------|
| `/api/ping` | GET | 设备信息交换 |
| `/api/send` | POST | 传输元数据协商 |
| `/api/upload/:sessionId` | POST | 文件上传 |

---

## 文档索引

| 文档 | 说明 |
|------|------|
| [技术设计文档](./docs/technical-design.md) | 详细技术方案、事件系统、错误处理、会话管理等 |
| [架构升级计划](/.claude/plans/hazy-knitting-island.md) | 架构演进路线图 |

---

## 开发路线

### 阶段 1：Rust 核心重构
- [ ] 平台能力 Trait 定义
- [ ] 事件系统实现
- [ ] 会话管理器
- [ ] ts-rs 类型生成

### 阶段 2：桌面端迁移
- [ ] Tauri 适配层
- [ ] 桌面端 trait 实现

### 阶段 3：移动端 UniFFI 集成
- [ ] UniFFI 适配层
- [ ] Turbo Module 生成

### 阶段 4：功能完善
- [ ] 断点续传
- [ ] 文件校验
- [ ] 设备配对

---

## 开发规范

### 依赖安装

```bash
npx expo install <package>
```

### 代码规范

```bash
pnpm lint
pnpm test
```

### 架构原则

1. **业务逻辑在 Rust 核心** - TypeScript 只做 UI 编排
2. **平台差异变 trait** - 通过 Trait 注入隔离
3. **类型自动生成** - ts-rs 保持前后端一致
4. **UI 层薄** - 只负责渲染和用户交互

---

## 参考项目

- [SwarmNote](https://juejin.cn/post/7639930076302770216) - 一套 Rust 核心跑通 Tauri + React Native
- [LocalSend](https://localsend.org/) - 原始 LocalSend 项目灵感
