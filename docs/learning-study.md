# LocalSend 项目学习笔记

> 一份给新成员的入门指南：从架构到底层实现，从一行命令到一个能跑的 APK。

---

## 0. 一句话概括

**LocalSend = 一份 Rust 业务核心 + 两套平台壳（桌面 Tauri / 移动 RN）**。
同一个 Rust 核心被 `lscore` 链接两次：桌面端是 `liblocalsend_core.so/.dylib`，移动端是 `libcore_adapter.so`（通过 UniFFI 暴露给 Kotlin/JS）。

任何"为什么桌面能跑、移动不能"的疑问，99% 都在 Rust 核心里就能找到答案；剩下 1% 在平台适配层（Kotlin / Swift / Tauri IPC）。

---

## 1. 技术栈速览

### 1.1 共享核心（`core/`）

| 类别 | 技术 | 用途 |
|---|---|---|
| 语言 | Rust 1.95+ | 业务逻辑、协议、并发、文件 I/O |
| 异步运行时 | tokio 1.x (full) | UDP 广播、TCP 服务、文件流 |
| HTTP 服务 | axum 0.8 | `/api/send`、`/api/upload` 等 |
| 序列化 | serde + serde_json | 协议消息、状态机 |
| 错误处理 | thiserror | 错误码统一 |
| 跨平台 trait | async-trait | `PlatformCapabilities`、`FilePicker` 等 |
| 单元测试 | tokio-test | 异步测试 |

### 1.2 移动端 UniFFI 绑定层（`mobile/src-uniffi/`）

| 类别 | 技术 | 用途 |
|---|---|---|
| UniFFI | 0.31 (proc-macro 模式) | Rust ↔ Kotlin 自动绑定 |
| Tokio | 1.x (rt-multi-thread) | 移动端没运行时，绑定层提供一个 |
| 静态/动态库 | cdylib + staticlib | 产出 `.so`/`.a` |

> **关键名字**：crate 名是 `core-adapter`，但产出的 `.so` 叫 `libcore_adapter.so`（不是 `liblocalsend_mobile.so`，写错过！）。
> Rust 核心本身叫 `localsend-core` → 产出 `liblocalsend_core.so`。

### 1.3 移动端应用层（`mobile/`）

| 类别 | 技术 | 用途 |
|---|---|---|
| 框架 | Expo 54.x + React Native 0.81.5 | UI + 跨端 |
| 样式 | NativeWind (Tailwind) | 类 RN 的 utility 样式 |
| 状态 | React Context + Hooks | `MobileCoreContext` 单例 |
| Bridge | RN 0.81 bridgeless | 通过 JSI 直接调 UniFFI |
| 存储（用户态） | SAF (`ACTION_OPEN_DOCUMENT_TREE`) | 用户自选保存目录 |
| Android 最低 | API 24 (minSdk 24, targetSdk 35) | 覆盖 99% 设备 |

### 1.4 桌面端（`desktop/` + `desktop/src-tauri/`）

| 类别 | 技术 | 用途 |
|---|---|---|
| 框架 | Tauri 2.x | 窗口/菜单/系统集成 |
| UI | React 19.x + RN-Web 0.21 | 复用部分移动端组件 |
| 桥 | Tauri `#[command]` + IPC | Rust ↔ TS 双向调用 |
| Rust 端 | 与移动端共用 `lscore` | 通过 `tauri::async_runtime` 跑 tokio |

---

## 2. 分层架构（自下而上）

### 2.1 鸟瞰图

```
┌─────────────────────────────────────────────────────────────────────┐
│  UI 层                                                              │
│  ┌────────────────────────┐        ┌────────────────────────┐       │
│  │ desktop/src/ (RN-Web)  │        │ mobile/src/  (RN)      │       │
│  │ - PeersScreen          │        │ - App.tsx / Tabs       │       │
│  │ - TransfersScreen      │        │ - PeersScreen etc.     │       │
│  │ - SettingsScreen       │        │ - MobileCoreContext    │       │
│  └──────────┬─────────────┘        └──────────┬─────────────┘       │
│             │ Tauri IPC                       │ JSI / UniFFI         │
├─────────────▼─────────────────────────────────▼─────────────────────┤
│  平台桥接层                                                          │
│  ┌────────────────────────┐        ┌────────────────────────┐       │
│  │ desktop/src-tauri/     │        │ mobile/src-uniffi/     │       │
│  │  - tauri::command      │        │  - #[uniffi::export]   │       │
│  │  - 实现 PlatformCaps   │        │  - 实现 PlatformCaps   │       │
│  │  - DesktopEventSender  │        │  - AndroidEventCallback│       │
│  └──────────┬─────────────┘        └──────────┬─────────────┘       │
│             │                                  │                     │
│             │   ┌────────────────────────────┐ │                     │
│             └──▶│ core/src/   (lscore)       │◀┘                     │
│                 │ 共享 Rust 业务核心          │                       │
│                 │  - capabilities/            │                       │
│                 │  - discovery/               │                       │
│                 │  - transfer/                │                       │
│                 │  - http_server/             │                       │
│                 │  - events/                  │                       │
│                 │  - storage/                 │                       │
│                 │  - security/                │                       │
│                 │  - models/                  │                       │
│                 └────────────────────────────┘                       │
└─────────────────────────────────────────────────────────────────────┘
```

### 2.2 各层职责（一句话版）

| 层 | 路径 | 职责 | 关键 Trait/类型 |
|---|---|---|---|
| UI 渲染 | `mobile/src/screens/`, `desktop/src/` | 把数据塞进视图，捕获点击 | 无（纯组件） |
| 应用编排 | `mobile/src/features/core/MobileCore.ts` | 把 RN 的回调转换成 native 调用，再把事件回灌给 UI | `MobileCore`, `MobileCoreProvider` |
| 桥接 | `mobile/src-uniffi/`, `mobile/android/.../LocalSendMobileModule.kt` | 把 JS/Kotlin 的 API 翻译成对 core 的调用 | `LocalSendCore`, `LocalSendMobileModule` |
| 平台能力 | `mobile/android/.../bridge/*` | 实现核心需要的"平台能做什么" | `AndroidFilePicker`, `AndroidPlatformCapabilities`, `AndroidEventCallback`, `AndroidSessionStore` |
| 业务核心 | `core/src/` | UDP 发现、HTTP 协议、状态机、文件 I/O、事件分发 | `LocalSendCore`, `DiscoveryCore`, `HttpServer`, `TransferCore` |

### 2.3 关键 Trait 接口（必须熟读）

`core/src/capabilities/` 下的 4 个 trait 是平台层的"必填项"——任何新的目标平台（Tauri 桌面、Android、iOS）都必须实现它们：

```rust
// core/src/capabilities/platform.rs
pub trait PlatformCapabilities: Send + Sync {
    fn get_download_dir(&self) -> PathBuf;   // 默认下载目录
    fn get_app_data_dir(&self) -> PathBuf;   // 应用私有目录（放 cache、prefs）
    fn get_device_id(&self) -> Result<String>;
    fn get_device_name(&self) -> String;
    fn get_local_ip(&self) -> Result<IpAddr>;
}

// core/src/capabilities/file_picker.rs
pub trait FilePicker: Send + Sync {
    async fn pick_files(&self, opts) -> Result<Vec<SelectedFile>>;
    async fn save_file(&self, file: &TransferFile, dest: &Path) -> Result<PathBuf>;
    async fn read_file_chunk(&self, id: &str, offset: u64, len: u64) -> Result<Vec<u8>>;
    async fn save_received_file(&self, src: &Path, name: &str, mime: &str) -> Result<String>;
}

// core/src/events/dispatcher.rs
pub trait EventSender: Send + Sync {
    fn send(&self, event: CoreEvent) -> Result<()>;
}

// core/src/storage/session.rs（或类似）
pub trait SessionStore: Send + Sync {
    async fn save_session(&self, ...) -> Result<()>;
    async fn load_session(&self, ...) -> Result<Option<...>>;
    ...
}
```

> **设计哲学**：核心永远不直接打开 `File::create` 或 `ContentResolver`。所有 I/O 都通过 trait 委托给平台层。
> 这就是为什么 SAF 改动只动 Kotlin，不用改 Rust。

### 2.4 文件流在系统里走过的路径

这是新人最容易迷的地方——一个文件从发送方到接收方经历了什么：

```
[发送方] curl /api/send (POST JSON 元数据)
   │
   ▼
[core/http_server/server.rs] send_handler
   ├─> 解析请求，存 pending_requests
   ├─> 通过 EventSender 抛 IncomingRequest 事件
   │     └─> AndroidEventCallback.on_event(json)  ──►  emit "LocalSendCoreEvent"
   │           └─> React Native DeviceEventEmitter  ──►  MobileCoreContext.handleCoreEvent
   │                 └─> JS 显示"接收/拒绝"模态
   ├─> 等 oneshot channel 收到 JS 的 accept/reject
   └─> 响应 send_handler  → {"accepted": true}

[发送方] curl /api/upload/:sessionId (multipart, file body)
   │
   ▼
[core/http_server/server.rs] upload_handler
   ├─> 创建临时文件 <app_data_dir>/incoming/<uuid>.tmp
   ├─> 边读 multipart 边写临时文件
   ├─> 写完调 picker.save_received_file(temp_path, name, mime)
   │     │
   │     └─> AndroidFilePicker.saveReceivedFile()
   │           ├─ 读 SharedPreferences "saf_tree_uri"
   │           ├─ 如果有：DocumentFile.fromTreeUri().createFile().openOutputStream().copyTo()
   │           └─ 如果没有：写到 <external>/Download/LocalSend/ 兜底
   └─> 删 temp，返回最终路径

[接收方 JS] 通过 getSessions() 轮询（或事件）看到 completed
```

**核心要点**：
- Rust 永远只写"临时文件 + 通过 trait 通知平台层放最终位置"。
- 这样 Rust 不需要知道 SAF、不需要知道 content:// URI、不需要权限。
- 如果 trait 平台实现崩了，Rust 兜底走 `download_dir + rename`。

### 2.5 事件流

```
Rust Core ──event──▶ EventSender (trait) ──▶ Platform 适配
   │                                              │
   │ CoreEvent (enum, 10+ variants)              │  AndroidEventCallback
   │ - PeerDiscovered/PeerLost                    │  └─ emit JSON to ReactEventEmitter
   │ - IncomingRequest                            │     "LocalSendCoreEvent"
   │ - TransferProgress/Completed/Failed          │
   │ - ServerStarted/Stopped                      │  Tauri (桌面)
   │ - ErrorEvent                                 │  └─ app.emit("event-name", payload)
   └                                              │
                                                  ▼
                                          JS 端 subscribeCoreEvents()
                                          └─ MobileCoreContext.handleCoreEvent
                                             └─ setState 触发 UI 重渲染
```

事件 JSON 的所有字段在 `core/src/events/mod.rs` 的 `CoreEvent` 上有定义（用 ts-rs 也会生成 TS 类型，但目前是手写的）。

---

## 3. 关键代码地图

```
core/src/
├── lib.rs                          ── LocalSendCore 主结构，构造/start/stop
├── capabilities/
│   ├── platform.rs                 ── PlatformCapabilities trait
│   ├── file_picker.rs              ── FilePicker trait + 接收文件流程
│   ├── session_store.rs            ── SessionStore trait
│   └── mod.rs
├── config/core_config.rs           ── CoreConfig + 全部可调参数
├── discovery/
│   ├── service.rs                  ── UDP 广播 + HTTP ping
│   └── ...
├── transfer/
│   ├── service.rs                  ── TransferCore（发送方逻辑）
│   ├── protocol.rs                 ── /api/send, /api/upload 客户端封装
│   └── state_machine.rs            ── 会话状态机（Pending/Accepted/Transferring/...）
├── http_server/server.rs           ── axum 路由 + 接收方 upload_handler
├── events/
│   ├── dispatcher.rs               ── EventSender trait + EventDispatcher
│   └── mod.rs                      ── CoreEvent enum
├── storage/                        ── 收到的文件元数据持久化
├── security/                       ── 配对、checksum
└── models/                         ── DTO（用 ts-rs 自动生成 TS 类型）

mobile/src-uniffi/src/
├── lib.rs                          ── UniFFI callback trait 定义 + setup_scaffolding!
└── wrappers/
    ├── core.rs                     ── LocalSendCore 的 UniFFI Object wrapper
    ├── capabilities.rs             ── PlatformCapabilities adapter
    ├── file_picker.rs              ── FilePicker adapter
    ├── events.rs                   ── EventSender adapter (回调转 CoreEvent)
    ├── session_store.rs            ── SessionStore adapter
    ├── transfer.rs / discovery.rs  ── 业务子模块的 wrapper
    └── models.rs                   ── DTO 转换

mobile/android/app/src/main/java/com/localsend/app/
├── MainActivity.kt                 ── SAF folder picker + ReactActivity
├── MainApplication.kt              ── RN 入口
├── LocalSendMobileModule.kt        ── 暴露给 JS 的所有 @ReactMethod
├── LocalSendMobilePackage.kt       ── RN Package 注册
└── bridge/
    ├── AndroidPlatformCapabilities.kt ── get_download_dir/get_app_data_dir/...
    ├── AndroidFilePicker.kt           ── SAF 写入 + fallback
    ├── AndroidEventCallback.kt        ── CoreEvent → RN DeviceEventEmitter
    ├── AndroidSessionStore.kt         ── 共享内存中存会话
    └── (SAFPreferences object 也在 AndroidFilePicker.kt 末尾)

mobile/src/
├── App.tsx                         ── 根组件 + StorageFolderGate
├── features/core/
│   ├── MobileCore.ts               ── 封装 native 调用，向上暴露 Peers/Sessions 等
│   └── native.ts                   ── NativeModules.LocalSendMobile 的 TS 包装
├── contexts/
│   └── MobileCoreContext.tsx       ── React Context 单例
├── screens/                        ── PeersScreen / TransfersScreen / SettingsScreen
└── components/                     ── 通用 UI
```

---

## 4. 构建（Build）

### 4.1 前置依赖

| 工具 | 版本 | 备注 |
|---|---|---|
| Rust toolchain | 1.95+ | `rustup default stable` |
| Rust Android targets | 4 个 | `rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android` |
| cargo-ndk | latest | `cargo install cargo-ndk` |
| Node | 20+ | LTS 即可 |
| pnpm | 9+ | 包管理（用 npm 也行） |
| JDK | 21 | `brew install --cask zulu@21` |
| Android SDK | API 24+, Build Tools 35 | 通过 Android Studio 装 |
| Android NDK | 27+ | SDK 里勾选 NDK 装 |
| adb | latest | `brew install android-commandlinetools` |

> **环境变量**（写在 `~/.zshrc`）：
> ```bash
> export ANDROID_HOME="$HOME/Library/Android/sdk"
> export JAVA_HOME="/Library/Java/JavaVirtualMachines/jdk-21.jdk/Contents/Home"
> export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
> ```

### 4.2 首次安装

```bash
cd /Users/chenyupan/workspace/local_send
pnpm install                 # 安装根 + 工作区依赖
```

### 4.3 构建命令速查

| 想要... | 命令 | 备注 |
|---|---|---|
| 完整构建 + 安装 + 启动（推荐） | `./scripts/dev-android.sh` | 默认 arm64 debug |
| 只改 Rust，重编 .so | `./scripts/dev-android.sh --rust-only` | 不动 APK |
| 不重编 Rust，重打 APK | `./scripts/dev-android.sh --no-build` | 节省时间 |
| 强制全部清空重建 | `./scripts/dev-android.sh --rebuild` | 慎用，删 target/ |
| 装完跟随 logcat | `./scripts/dev-android.sh --logcat` | 启动后自动 `tail` |
| 出 release 包 | `./scripts/dev-android.sh --release` | 需要签名 |
| 改架构 | `./scripts/dev-android.sh --arch=armeabi-v7a` | arm64/x86_64/armeabi-v7a |
| 桌面 macOS | `./scripts/build-and-test-tauri-macos.sh` | 跑全流程 + 烟测 |

### 4.4 dev-android.sh 内部都干了什么

```bash
# 1. 用 cargo-ndk 编 Rust 核心 + 绑定层
(cd mobile/src-uniffi && cargo ndk -t arm64-v8a -P 21 build)
#    产物: mobile/src-uniffi/target/aarch64-linux-android/debug/libcore_adapter.so
#    依赖: 也会重新编 lscore → liblocalsend_core.so

# 2. 把 .so 拷到 jniLibs
cp libcore_adapter.so mobile/android/app/src/main/jniLibs/arm64-v8a/
cp liblocalsend_core.so mobile/android/app/src/main/jniLibs/arm64-v8a/

# 3. Gradle 打 APK（自动跑 RN bundle + Metro + Hermes）
(cd mobile/android && ./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a)

# 4. adb install -r
# 5. am start com.localsend.app/.MainActivity
```

### 4.5 单独构建各部分

```bash
# 纯 Rust（移动端）
cd mobile/src-uniffi
cargo ndk -t arm64-v8a -P 21 -o target/ndk-out build --release
# 产物在 target/ndk-out/arm64-v8a/{libcore_adapter.so,liblocalsend_core.so}

# 纯 Rust（桌面端）
cd desktop/src-tauri
cargo build
# 产物: target/debug/liblocalsend_desktop.dylib（macOS）

# 纯 APK（不编 Rust）
cd mobile/android
./gradlew :app:assembleDebug
# 产物: app/build/outputs/apk/debug/app-debug.apk
```

### 4.6 ⚠️ 大坑：jniLibs 必须手同步

`dev-android.sh` 配 `-PreactNativeArchitectures=arm64-v8a` 不会自动更新 jniLibs（脚本自己拷贝的）。如果你跑 `cargo build` 没用 `cargo ndk`、或者改完 Rust 直接跑 gradle，**APK 里打包的可能是 3 天前的 .so**。

症状：
- logcat 看不到 `AndroidFilePicker` 的日志（picker 走的是旧代码）
- 改 Rust 文件 → 改完没生效
- APK 体积突然变成 100+MB（说明打包了错误的 universal build）

解药：任何时候改完 Rust，**至少跑一次**：
```bash
cd mobile/src-uniffi
cargo ndk -t arm64-v8a -P 21 build
cp target/aarch64-linux-android/debug/libcore_adapter.so \
   ../android/app/src/main/jniLibs/arm64-v8a/
```

---

## 5. 安装 & 启动

### 5.1 准备设备

```bash
adb devices                           # 确认设备已连
adb shell getprop ro.product.model    # 看机型
adb shell getprop ro.build.version.sdk # 看 Android API level
```

### 5.2 三种装法

```bash
# A. 一键（推荐）
./scripts/dev-android.sh

# B. 手动
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n com.localsend.app/.MainActivity

# C. 多设备
adb -s <serial> install -r ...
```

### 5.3 权限

**Android 11+** 关键变化：项目**不再**请求 `MANAGE_EXTERNAL_STORAGE` 和 `WRITE_EXTERNAL_STORAGE`。
所有写入都通过用户自选的 SAF 文件夹（`content://com.android.externalstorage.documents/tree/...`）。

安装后：
1. App 启动 → 弹出 `StorageFolderGate` 全屏模态
2. 用户点"选择文件夹" → 系统 `ACTION_OPEN_DOCUMENT_TREE` 选目录
3. 选完后 URI 写 SharedPreferences `localsend_saf.xml`
4. 以后所有接收文件都写到这里

**完全无需任何运行时权限弹窗**——SAF 拿到的 URI 本身就带授权。

### 5.4 跑起来后访问的服务

设备启动后会在 `0.0.0.0:53317` 监听 HTTP，桌面或另一台设备可通过局域网访问：

```bash
# 设备信息
curl http://<device-ip>:53317/api/ping

# 发起一次传输
curl -X POST http://<device-ip>:53317/api/send \
  -H 'Content-Type: application/json' \
  -d '{"session_id":"s1","device_id":"tester","device_name":"curl", \
       "files":[{"id":"f1","name":"hello.txt","size":13, \
                 "mime_type":"text/plain","sha256":"<hash>"}], \
       "total_size":13}'

curl -X POST http://<device-ip>:53317/api/upload/s1 \
  -F "fileId=f1" -F "fileName=hello.txt" -F "fileSize=13" \
  -F "file=@./hello.txt"
```

---

## 6. 调试（Debug）

### 6.1 日志分层

| 来源 | 怎么看 |
|---|---|
| Rust 核心（用 `tracing`） | `adb logcat -s lscore:V` 或 `RUST_LOG=info` 重编 |
| UniFFI 桥 | `adb logcat -s core_adapter:V` |
| Kotlin/Java | `adb logcat -s AndroidFilePicker:V AndroidPlatformCapabilities:V MainActivity:V ReactNativeJS:V` |
| RN/JS | `adb logcat -s ReactNativeJS:V`（生产用 Hermes，所有 console.log 走这里） |
| 系统 | `adb logcat` 全开，但有大量噪音 |

**推荐组合**（已写在 `dev-android.sh --logcat`）：
```bash
adb logcat -v color "LocalSend:V" "LocalSendMobile:V" "LocalSendCore:V" \
              "AndroidRuntime:E" "*:S"
```

### 6.2 Rust 加日志的姿势

```rust
// 1. 函数顶部加 trace / info / warn
tracing::info!("Starting HTTP server on port {}", self.port);

// 2. 调试时临时开
RUST_LOG=debug cargo ndk -t arm64-v8a -P 21 build
# 然后把 .so 拷到 jniLibs（见 §4.6）
```

> 移动端用 `tracing-subscriber` 默认只输出 error 级；要全开需要在 `core/src/lib.rs` 加 `tracing_subscriber::fmt().with_env_filter(...).init()`。
> 目前代码里没接，临时调试可以直接 `eprintln!()`（走 Android logcat 的 stderr 通道）。

### 6.3 Kotlin 加日志的姿势

```kotlin
import android.util.Log
private const val TAG = "AndroidFilePicker"
Log.w(TAG, "tree not writable, falling back")
// → adb logcat -s AndroidFilePicker:W
```

**关键提示**：
- RN bridgeless 模式下，**所有 Kotlin 代码**仍在 RN 进程内，TAG 用自定义就好。
- `Log.i` / `Log.w` / `Log.e` 在 release build 也会输出（没被 ProGuard 剥掉）。
- 如果改了 Kotlin 看不到日志生效，确认是不是 Gradle 缓存：
  ```bash
  cd mobile/android && ./gradlew :app:compileDebugKotlin --rerun-tasks
  ```

### 6.4 JS 加日志的姿势

```ts
// App.tsx、MobileCore.ts 等
console.log('[MyTag]', someValue);
// → adb logcat -s ReactNativeJS:V | grep MyTag
```

或者在 Chrome DevTools 远程调试（RN 0.81 bridgeless 默认开启）：
- 启动 Metro：`cd mobile && pnpm start`
- 设备摇一摇 → "Open Debugger" → Chrome 打开 `chrome://inspect`

### 6.5 排查问题的命令清单

```bash
# 1. 看应用是否在跑
adb shell pidof com.localsend.app

# 2. 看 app 所有日志（最常用）
adb logcat --pid=$(adb shell pidof com.localsend.app | tr -d '\r')

# 3. 抓 HTTP 服务的端口
adb shell netstat -tlnp 2>/dev/null | grep 53317
# 或
adb shell ss -tlnp | grep 53317

# 4. 跨设备测试（如果桌面端是 Tauri，可同时跑两台）
# 设备 A: 启动 app，提供 192.168.x.x:53317
# 设备 B: 通过 PeersScreen 看到 A → 选文件 → 发送

# 5. UI 抓 dump
adb shell uiautomator dump /sdcard/dump.xml && adb pull /sdcard/dump.xml
# 然后 grep text= / content-desc=

# 6. 模拟点击
adb shell input tap <x> <y>
# 模拟文本输入
adb shell input text "hello"

# 7. 模拟滑屏
adb shell input swipe 100 500 100 1000 300

# 8. 模拟按键
adb shell input keyevent KEYCODE_BACK
adb shell input keyevent KEYCODE_HOME

# 9. 看 SAF treeUri 当前值
adb shell run-as com.localsend.app cat /data/data/com.localsend.app/shared_prefs/localsend_saf.xml
```

### 6.6 设备上"打不开"/"卡死"等异常时的标准动作

```bash
# 1. 看 ANR / Crash
adb logcat -d | grep -E "FATAL|AndroidRuntime|ANR " | head

# 2. 强制停掉重启
adb shell am force-stop com.localsend.app
adb shell am start -n com.localsend.app/.MainActivity

# 3. 清空所有数据（重置 SAF 选择 + RN bundle）
adb shell pm clear com.localsend.app

# 4. 卸载重装
adb uninstall com.localsend.app
adb install mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

### 6.7 网络/抓包

```bash
# 抓 Rust HTTP 服务的请求（如果有 root）
adb shell tcpdump -i any -w /sdcard/cap.pcap port 53317
# 然后用 Wireshark 打开

# 桌面端跑 tcpdump
sudo tcpdump -i en0 -w cap.pcap port 53317
```

---

## 7. 端到端验收：把 1GB 文件传到手机

这条流水线几乎覆盖了所有层的协作（Rust HTTP、SAF、平台桥、事件回传）。建议每次大改后跑一次。

```bash
# 0. 准备
ls /tmp/1gb.bin 2>/dev/null || dd if=/dev/urandom of=/tmp/1gb.bin bs=1m count=1024
SHA=$(shasum -a 256 /tmp/1gb.bin | awk '{print $1}')

# 1. 拿到设备 IP
adb shell ip route get 1.1.1.1 2>/dev/null | awk '{print $7; exit}'  # wlan0
# 或
adb shell ifconfig wlan0 | grep 'inet ' | awk '{print $2}'

# 2. 三步：send → upload → 拉回来校验
SESSION="e2e-$(date +%s)"
TARGET="http://<DEVICE_IP>:53317"

curl -sS -X POST "$TARGET/api/send" -H 'Content-Type: application/json' -d "{
  \"session_id\":\"$SESSION\",
  \"device_id\":\"tester\",
  \"device_name\":\"E2E\",
  \"files\":[{\"id\":\"f1\",\"name\":\"1gb.bin\",\"size\":1073741824,
            \"mime_type\":\"application/octet-stream\",\"sha256\":\"$SHA\"}],
  \"total_size\":1073741824
}"

curl -sS -X POST "$TARGET/api/upload/$SESSION" \
  -F "fileId=f1" -F "fileName=1gb.bin" -F "fileSize=1073741824" \
  -F "file=@/tmp/1gb.bin"

# 3. 拉回校验
adb pull /storage/emulated/0/Download/LocalSend/1gb.bin /tmp/recv.bin
shasum -a 256 /tmp/recv.bin /tmp/1gb.bin
# 两行 SHA 必须完全相同
```

预期：1GB 在 ~20-30s 完成（~40MB/s），SHA 完全一致。

---

## 8. 常见改动路径速查

| 我想... | 改哪 | 重编 |
|---|---|---|
| 加一个 HTTP 端点 | `core/src/http_server/server.rs`（`Router::new().route`） | `dev-android.sh --rust-only` |
| 改发现协议 | `core/src/discovery/service.rs` | `dev-android.sh --rust-only` |
| 加一个 DTO 字段 | `core/src/models/*.rs`（+ 重新生成 ts-rs 类型） | `dev-android.sh --rust-only` |
| 改 UI | `mobile/src/screens/*.tsx` | Metro 热重载，或 `--no-build` |
| 加一个平台能力 | `core/src/capabilities/*` trait + `mobile/src-uniffi/src/wrappers/*` + `mobile/android/.../bridge/*` | `dev-android.sh` |
| 改 Android 权限 | `mobile/android/app/src/main/AndroidManifest.xml` | `./gradlew :app:assembleDebug` |
| 改 JS 端配置默认值 | `mobile/src/features/core/MobileCore.ts` 里的 `defaultMobileCoreConfig` | Metro 热重载 |
| 加 JS 调 native 的新方法 | `LocalSendMobileModule.kt`（@ReactMethod） + `mobile/src/features/core/native.ts` + `MobileCore.ts` | 全编 |

---

## 9. 容易踩的坑

1. **改了 Rust 不生效**：90% 是 jniLibs 没同步（见 §4.6）。永远先确认：
   ```bash
   stat -f '%Sm %N' mobile/src-uniffi/target/aarch64-linux-android/debug/libcore_adapter.so
   stat -f '%Sm %N' mobile/android/app/src/main/jniLibs/arm64-v8a/libcore_adapter.so
   ```
   后者必须不早于前者。

2. **APK 突然变成 100+MB**：通常是 Gradle 把多个 ABI 的 .so 都打进去了。强制单架构：
   ```bash
   ./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a
   ```

3. **`adb logcat` 全是华为/小米系统噪音**：用 `--pid` 过滤自己 app 的日志：
   ```bash
   adb logcat --pid=$(adb shell pidof com.localsend.app | tr -d '\r')
   ```

4. **SAF 选完文件夹收不到文件**：
   - 确认 picker 真返回了：`adb logcat -s AndroidFilePicker:V` 应该看到 `saveReceivedFile called` + `treeUri=...`
   - 确认 treeUri 没失效（被用户删除/卸载）：用 `run-as` 查 `localsend_saf.xml`
   - 确认 Rust 代码用了对的 trait：见 `core/src/http_server/server.rs::upload_handler`

5. **R8/ProGuard 在 release 下炸**：目前项目 release build 关闭了 minify（`android.enableMinifyInReleaseBuilds=false`），先别开。

6. **iOS 没在测**：iOS 的 SAF 等价物是 `UIDocumentPickerViewController`，但目前 Kotlin 桥和 RN 配置主要面向 Android。iOS 真要跑需要补：
   - `mobile/ios/Podfile`（UniFFI 的 iOS 绑定）
   - `mobile/src-uniffi/.../IOSFilePicker.swift`

7. **Tokio runtime 冲突**：移动端的 `core_adapter` 库自己起了 tokio runtime（`OnceLock`）；如果你在自己代码里 `#[tokio::main]`，会起两个 → 端口绑定冲突。统一用 `run_on_runtime` 或 `block_on`。

---

## 10. 推荐阅读顺序

如果你是新人，按这个顺序读代码最省力：

1. `README.md`（10 分钟）：了解产品形态
2. `core/src/lib.rs`（30 分钟）：理解 `LocalSendCore` 是怎么把各模块串起来的
3. `core/src/capabilities/*.rs`（20 分钟）：4 个 trait 是平台适配的契约
4. `core/src/http_server/server.rs`（30 分钟）：接收方核心路径
5. `mobile/src-uniffi/src/lib.rs`（10 分钟）：UniFFI 怎么暴露 trait
6. `mobile/android/.../bridge/AndroidFilePicker.kt`（15 分钟）：SAF 落地的具体写法
7. `mobile/src/features/core/MobileCore.ts`（15 分钟）：JS 端如何把 native API 包装成响应式 API
8. `mobile/App.tsx` + `mobile/src/contexts/MobileCoreContext.tsx`（10 分钟）：RN 启动流程
9. `desktop/src-tauri/src/` 下对应文件（30 分钟）：对照看桌面怎么实现同一套 trait

总计 ~3 小时。读完你应该能：
- 解释清楚一个文件从发送方到接收方经历了哪些函数调用
- 说出 4 个核心 trait 的方法签名
- 知道改一行 Rust 后需要跑哪几条命令才能在设备上看到效果
- 自己加一个新的 HTTP 端点 / 平台能力 / UI 页面
