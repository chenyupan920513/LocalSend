# LocalSend 桥接架构：JS ↔ Kotlin ↔ UniFFI ↔ Rust core

> 本文档讲**代码层面**的桥接实现，跟 `docs/technical-design.md` 互补。读完那篇再来读这篇。

## 0. 架构总览

LocalSend 移动端有 4 层：

```
┌────────────────────────────────────────────────────────┐
│  JS (React Native + TypeScript)                         │  mobile/src/
│  ─ MobileCore.ts  高层 facade                            │
│  ─ native.ts     JS↔Native 桥                           │
└─────────────────────┬──────────────────────────────────┘
                      │ NativeModules.LocalSendMobile.*()
┌─────────────────────▼──────────────────────────────────┐
│  Kotlin (React Native bridge)                           │  mobile/android/app/.../com/localsend/app/
│  ─ LocalSendMobileModule.kt  @ReactMethod 入口          │
│  ─ bridge/Android*Callback.kt  UniFFI callback 实现     │
└─────────────────────┬──────────────────────────────────┘
                      │ UniFFI 生成的 facade
┌─────────────────────▼──────────────────────────────────┐
│  UniFFI 生成的 Kotlin binding                            │  mobile/generated/.../core_adapter.kt
│  (uniffi 0.31 proc-macro 模式 → 自动生成 ~3000 行)       │
└─────────────────────┬──────────────────────────────────┘
                      │ FFI over JNI / JSI
┌─────────────────────▼──────────────────────────────────┐
│  UniFFI Rust adapter + 真实 core                         │
│  ─ mobile/src-uniffi/src/wrappers/*  Rust 适配层          │
│  ─ core/src/...  真正的业务逻辑                          │
└────────────────────────────────────────────────────────┘
```

`sendFiles` 这个业务调用会穿过所有 4 层。事件反向流动时也走同样 4 层（只是方向反过来）。

---

## 1. 业务逻辑代码路径 —— 以 `sendFiles` 为例

`sendFiles` 是 "向某 peer 发送一组文件" 的入口。从 JS 一路下沉到 Rust core。

### 1.1 JS 调用点

**`mobile/src/features/core/native.ts`**

```ts
// L136 — TS interface
sendFiles(peer: NativePeerDevice, files: NativeTransferFile[]): Promise<string>;

// L178-179 — 桥接到 NativeModules
sendFiles: (peer, files) => getNative().sendFiles(peer, files),
//                  ↑ getNative() 返回 NativeModules.LocalSendMobile
```

**`mobile/src/features/core/MobileCore.ts:380-397`** —— 高层 facade，做类型转换后调 native：

```ts
async sendFiles(peer: AppPeerDevice, files: AppTransferFile[]): Promise<string> {
  const nativePeer: NativePeerDevice = { id: peer.id, name: peer.name, ... };
  const nativeFiles: NativeTransferFile[] = files.map((f) => ({ ... }));
  return LocalSendNative.sendFiles(nativePeer, nativeFiles);
}
```

### 1.2 Kotlin `@ReactMethod`

**`mobile/android/.../com/localsend/app/LocalSendMobileModule.kt:258-273`**

```kotlin
@ReactMethod
fun sendFiles(peer: ReadableMap, files: ReadableArray, promise: Promise) {
    scope.launch {
        try {
            val c = core ?: throw IllegalStateException("core not initialized")
            val corePeer = peerFromMap(peer)         // RN WritableMap → UniFFI PeerDeviceInfo
            val coreFiles = filesFromArray(files)    // RN WritableArray → List<TransferFileInfo>
            val sessionId = c.transfer().sendFiles(corePeer, coreFiles)
            promise.resolve(sessionId)
        } catch (e: CoreException) {
            promise.reject(toErrorCode(e), e.message, e)
        }
    }
}
```

注意 `c` 是 **`LocalSendCore` 的实例** —— 这个类不是用户写的，是 UniFFI 生成的（§1.3）。`core.transfer()` 返回 `TransferCore` 对象，也是 UniFFI 生成的。

**`buildCore` 构造 core 的地方**（`LocalSendMobileModule.kt:338-350`）：

```kotlin
val cfg = LocalSendCoreConfig(...)
val caps = AndroidPlatformCapabilities(reactContext, deviceId, deviceName)
val eventCb = AndroidEventCallback(reactContext)
val picker = AndroidFilePicker(reactContext)
val store = AndroidSessionStore(reactContext)
return LocalSendCore(cfg, caps, eventCb, picker, store)   // ← UniFFI 生成的构造器
//                  ↑ 4 个 callback 实现（native → Rust trait）
```

### 1.3 UniFFI 生成的 Kotlin（codegen 输出）

**`mobile/generated/mobile-bindings/uniffi/core_adapter/core_adapter.kt`**

UniFFI 工具链根据 `mobile/src-uniffi/src/lib.rs` 的 `#[uniffi::export]` 注解自动生成。下面这些代码是**生成**的，开发者**不写**：

接口声明（`L2688`）：
```kotlin
public interface TransferCoreInterface {
    suspend fun `sendFiles`(`peer`: PeerDeviceInfo, `files`: List<TransferFileInfo>): kotlin.String
}
```

FFI trampoline（`L3007-3023`）：
```kotlin
override suspend fun `sendFiles`(`peer`, `files`) = uniffiRustCallAsync(
    callWithHandle { uniffiHandle ->
        UniffiLib.uniffi_core_adapter_fn_method_transfercore_send_files(
            uniffiHandle,
            FfiConverterTypePeerDeviceInfo.lower(peer),       // Kotlin 对象 → RustBuffer
            FfiConverterSequenceTypeTransferFileInfo.lower(files),
        )
    },
    { f, cb, cont -> UniffiLib.ffi_core_adapter_rust_future_poll_rust_buffer(f, cb, cont) },
    { f, cont    -> UniffiLib.ffi_core_adapter_rust_future_complete_rust_buffer(f, cont) },
    // ↑ 异步三件套：poll / complete / free，由 UniFFI async_runtime="tokio" 自动生成
)
```

外部 C-ABI 声明（`L1006`）：
```kotlin
external fun uniffi_core_adapter_fn_method_transfercore_send_files(
    ptr: Long, peer: RustBuffer.ByValue, files: RustBuffer.ByValue, ...
): Long
//   ↑ JNI extern，UniFFI 编译时由 uniffi-bindgen 生成的 C ABI
```

### 1.4 UniFFI Rust adapter

**`mobile/src-uniffi/src/wrappers/transfer.rs:10-33`**

```rust
#[derive(uniffi::Object)]
pub struct TransferCore {
    pub inner: Arc<core_impl::LocalSendCore>,    // 持真实 core 的句柄
}

#[uniffi::export(async_runtime = "tokio")]
impl TransferCore {
    pub async fn send_files(
        &self,
        peer: &PeerDeviceInfo,
        files: Vec<TransferFileInfo>,
    ) -> Result<String, CoreError> {
        // 1. 转换：UniFFI 自己的 PeerDeviceInfo → 真实 core 的 PeerDevice
        let core_peer: core_impl::PeerDevice = peer.clone().into();
        let core_files: Vec<core_impl::TransferFile> = files.into_iter().map(Into::into).collect();

        // 2. 跑在 tokio runtime 上（UniFFI 的 async_runtime="tokio"）
        run_on_runtime(async move {
            self.inner.transfer().send_files(core_peer, core_files).await
            //                              ↑ ↑ ↑ 这一行最终触达真实 core
        }).await
    }
}
```

`wrappers/core.rs:22-89` 的 `LocalSendCore::new` 把 4 个 UniFFI callback 包装回**真实 core 的 trait**（详见 §2）：

```rust
let caps: Arc<dyn core_impl::PlatformCapabilities> = Arc::new(PlatformCapsAdapter { inner: capabilities });
let sender: Arc<dyn core_impl::EventSender>           = Arc::new(EventSenderAdapter { inner: event_callback });
let picker_core: Arc<dyn core_impl::FilePicker>       = Arc::new(FilePickerAdapter { inner: file_picker });
let store_core: Arc<dyn core_impl::SessionStore>      = Arc::new(SessionStoreAdapter { inner: session_store });

let inner = Arc::new(core_impl::LocalSendCore::with_event_sender(
    caps, core_config, sender, Some(store_core), Some(picker_core.clone()),
));
```

### 1.5 真实 Rust core

**`core/src/transfer/service.rs:198-281`**

```rust
pub async fn send_files(
    &self,
    peer: PeerDevice,
    files: Vec<TransferFile>,
) -> Result<String> {
    let session_id = Uuid::new_v4().to_string();
    let session = TransferSession::new(
        session_id.clone(), files.clone(),
        TransferDirection::Send, peer.clone(),
    );
    self.session_manager.create(session).await?;   // 创建 session + 保存到 SessionStore
    //                                                       ↑
    //                          这里会 emit CoreEvent::TransferProgress 等等
    //                          （详见 §3）

    tokio::spawn(async move {
        let protocol = TransferProtocol::new(timeout);
        // 1. 发 send_request（HTTP POST /api/send）
        // 2. 调 execute_send_transfer（service.rs:285）流式传文件
        // 3. 每个 chunk 发 TransferProgress，最终发 TransferCompleted
    });

    Ok(session_id)
}
```

### 1.6 实现原理：UniFFI proc-macro 做了什么

UniFFI 0.31 + `uniffi = { features = ["tokio"] }` 的 **proc-macro 模式**：

| 阶段 | 谁 | 做什么 |
|------|------|------|
| 1. 声明 | Rust 开发者 | 写 `#[uniffi::export] impl TransferCore { fn send_files(...) }` |
| 2. 编译期 codegen | `uniffi` proc-macro | 给每个 export 的方法生成：<br>① C-ABI extern 声明（Rust 端）<br>② Rust 端 trampoline 函数（参数 lift/lower + 调真实函数）<br>③ 异步 future 的 poll/complete/free 三件套（如果 `async_runtime` 启用）<br>④ Kotlin binding 文件（用 `uniffi-bindgen` 单独跑也行，本项目用 proc-macro 内嵌生成） |
| 3. 运行时 | JNI | Kotlin 调 `uniffi_core_adapter_fn_method_transfercore_send_files` → C ABI → Rust trampoline → 真实函数 |
| 4. 参数序列化 | FfiConverter | `PeerDeviceInfo` ↔ `RustBuffer`（自定义二进制格式） |

**关键点**：
- `#[uniffi::export(async_runtime = "tokio")]` 让 async 方法自动适配 Rust 的 tokio runtime，避免阻塞 FFI 线程
- 每个方法生成**两份胶水**：Rust 端（trampoline）+ Kotlin 端（uniffi-bindgen），开发者**都不写**
- `uniffi-setup_scaffolding!()`（`lib.rs:107`）注册所有 export 的元信息

---

## 2. Native 怎么实现 Rust trait —— UniFFI callback 模式

上面看到 core 需要 4 个 callback：`PlatformCapabilities`、`EventSender`、`FilePicker`、`SessionStore`。它们都是**真实 core 的 Rust trait**。问题是：Kotlin 怎么"实现"一个 Rust trait？

答案：UniFFi 的 `#[uniffi::export(callback_interface)]` 双向桥接。

### 2.1 Rust 端：声明 callback trait

**`mobile/src-uniffi/src/lib.rs`**

```rust
// L29-32 — 事件 callback
#[uniffi::export(callback_interface)]
pub trait EventCallback {
    fn on_event(&self, event_json: String);    // ← 单个 String 参数（UniFFI 限制）
}

// L34-57 — 文件选择
#[uniffi::export(callback_interface)]
pub trait FilePicker {
    fn save_received_file(&self, src_path: String, name: String, mime: Option<String>) -> String;
    // ...
}

// L59-73 — session 持久化
#[uniffi::export(callback_interface)]
pub trait SessionStore {
    fn save_session(&self, session_id: String, session_data: String);
    fn load_session(&self, session_id: String) -> Option<String>;
    fn list_sessions(&self) -> Vec<String>;
    // ...
}

// L19-27 — 平台能力
#[uniffi::export(callback_interface)]
pub trait PlatformCapabilities: Send + Sync {
    fn get_download_dir(&self) -> String;
    fn get_app_data_dir(&self) -> String;
    // ...
}
```

### 2.2 UniFFI 自动生成 Kotlin interface

每个 `#[uniffi::export(callback_interface)]` 都会在生成的 `core_adapter.kt` 里产生一个 Kotlin interface：

```kotlin
// auto-generated, in mobile/generated/.../core_adapter.kt
interface PlatformCapabilities {
    fun getDownloadDir(): String
    fun getAppDataDir(): String
    fun getDeviceId(): String
    fun getDeviceName(): String
    fun getLocalIp(): String
    fun getPlatform(): String
}
```

Kotlin 端实现这个 interface 就行。

### 2.3 Kotlin 端：实现这个 interface

**`mobile/android/.../bridge/AndroidPlatformCapabilities.kt:22-39`**

```kotlin
class AndroidPlatformCapabilities(
    private val context: Context,
    private val deviceId: String,
    private val deviceName: String,
) : PlatformCapabilities {
    override fun getDownloadDir(): String {
        val privateDir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
            ?: context.filesDir
        return File(privateDir, "LocalSend").apply { mkdirs() }.absolutePath
    }
    override fun getAppDataDir(): String = context.filesDir.absolutePath
    override fun getDeviceId(): String = deviceId
    override fun getDeviceName(): String = deviceName
    override fun getLocalIp(): String = "0.0.0.0"  // 占位，core 自己会用 socket 拿
    override fun getPlatform(): String = "android"
}
```

类似的：
- **`AndroidEventCallback.kt`** 实现 `EventCallback`（转发到 `RCTDeviceEventEmitter`）
- **`AndroidSessionStore.kt`** 实现 `SessionStore`（用 SharedPreferences 持久化）
- **`AndroidFilePicker.kt`** 实现 `FilePicker`（用 ContentResolver 操作 SAF/公共目录）

### 2.4 Rust 端：把 Kotlin 实现包回真实 core 的 trait

**`mobile/src-uniffi/src/wrappers/capabilities.rs:11-43`**

```rust
pub struct PlatformCapsAdapterImpl {
    pub inner: Arc<dyn PlatformCapabilities>,   // ← UniFFI callback（Kotlin 实现）
}

impl core_impl::PlatformCapabilities for PlatformCapsAdapterImpl {
    fn get_download_dir(&self) -> PathBuf {
        PathBuf::from(self.inner.get_download_dir())   // ← 跨 FFI 调到 Kotlin
    }
    fn get_device_id(&self) -> core_impl::Result<String> {
        Ok(self.inner.get_device_id())
    }
    fn get_platform(&self) -> core_impl::Platform {
        match self.inner.get_platform().to_lowercase().as_str() {
            "android" => core_impl::Platform::Android,
            "ios"     => core_impl::Platform::Ios,
            _         => core_impl::Platform::Unknown,
        }
    }
    // ...
}
```

关键：**两个 trait 同名但不同**：
- `core_impl::PlatformCapabilities` —— **真实 core** 定义的纯 Rust trait（路径 `core/src/capabilities/platform.rs`）
- `PlatformCapabilities` —— UniFFI 生成的、给 Kotlin 实现的 trait（路径 `mobile/src-uniffi/src/lib.rs`）

Adapter 是连接两者的胶水。

### 2.5 实现原理：UniFFI 怎么跨 FFI 调用 callback

```
真实 core: core_impl::PlatformCapabilities (Rust trait)
    ↑ impl by
    │
    │   PlatformCapsAdapterImpl { inner: Arc<dyn PlatformCapabilities> }
    │       ↑ 在 fn get_download_dir() 里调 self.inner.get_download_dir()
    │       │
    │       │ UniFFI FFI trampoline:
    │       │ 1. 序列化返回值（String → RustBuffer）
    │       │ 2. JNI 调到 Kotlin AndroidPlatformCapabilities.getDownloadDir()
    │       │ 3. Kotlin 返回 String
    │       │ 4. Rust 端 lift RustBuffer → String
    │       ↓
    │   PlatformCapabilities (UniFFI 生成的 Kotlin interface)
    │       ↑ impl by
    │       │
    │       AndroidPlatformCapabilities.kt
    │
    └── 最后真实 core 调 platform.get_download_dir() 时 → Kotlin 调 Android API
```

每次 Rust 调 callback，UniFFI 都做一次 FFI 往返（Kotlin 这边同步阻塞）。**callback 不是 trampoline，是真的 IPC**。所以 callback 接口的方法**不能太频繁**或**太大**。

### 2.6 三个 callback 的完整对照

| Rust trait（真实 core）| UniFFI trait (Kotlin 实现) | Kotlin 实现 | Adapter |
|---|---|---|---|
| `core::PlatformCapabilities` | `PlatformCapabilities` | `AndroidPlatformCapabilities.kt` | `PlatformCapsAdapterImpl` |
| `core::EventSender` | `EventCallback` | `AndroidEventCallback.kt` | `EventSenderAdapter` |
| `core::FilePicker` | `FilePicker` | `AndroidFilePicker.kt` | `FilePickerAdapter` |
| `core::SessionStore` | `SessionStore` | `AndroidSessionStore.kt` | `SessionStoreAdapter` |

每个都是同样的 4 件套结构：**Rust trait 声明 → UniFFI export → Kotlin impl → Adapter 包装回 Rust trait**。

---

## 3. 业务事件 emit 和 receive —— 反向流

Rust 怎么把"传输进度 50%"这种事件告诉 JS？

### 3.1 Rust core 调 `EventSender::send(CoreEvent)`

**`core/src/capabilities/event_sender.rs:72-100`**

```rust
pub trait EventSender: Send + Sync {
    fn send(&self, event: CoreEvent);
    fn send_delayed(&self, event: CoreEvent, delay_ms: u64);
}
```

**`core/src/transfer/service.rs:331, 382, 398, 409`** —— 真实 core 在传输各阶段 emit 事件：

```rust
self.event_dispatcher.emit(CoreEvent::TransferProgress {
    session_id, file_id,
    transferred, total,
    speed_bps, eta_seconds,
});
```

### 3.2 `EventSenderAdapter` 序列化 + 跨 FFI

**`mobile/src-uniffi/src/wrappers/events.rs:10-27`**

```rust
pub struct EventSenderAdapter {
    pub inner: Arc<dyn EventCallback>,   // ← UniFFI 生成的 Kotlin interface
}

impl core_impl::EventSender for EventSenderAdapter {
    fn send(&self, event: core_impl::CoreEvent) {
        // 把 CoreEvent 整个序列化成 JSON 字符串
        let json = serde_json::to_string(&event).unwrap_or_default();
        // ↓ 跨 FFI 调到 Kotlin
        self.inner.on_event(json);
    }

    fn send_delayed(&self, event: core_impl::CoreEvent, delay_ms: u64) {
        let cb = self.inner.clone();
        let json = serde_json::to_string(&event).unwrap_or_default();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(delay_ms)).await;
            cb.on_event(json);
        });
    }
}
```

### 3.3 Kotlin `AndroidEventCallback.onEvent`

**`mobile/android/.../bridge/AndroidEventCallback.kt:14-27`**

```kotlin
class AndroidEventCallback(
    private val reactContext: ReactApplicationContext,
) : EventCallback {
    override fun onEvent(eventJson: String) {
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(EVENT_NAME, eventJson)   // ← "LocalSendCoreEvent"
    }
    companion object { const val EVENT_NAME = "LocalSendCoreEvent" }
}
```

### 3.4 JS 订阅 + 分发

**`mobile/src/features/core/native.ts:255-267`**

```ts
export async function subscribeCoreEvents(
  listener: CoreEventListener,
): Promise<EmitterSubscription> {
  const eventName = await LocalSendNative.getEventName();
  return DeviceEventEmitter.addListener(eventName, (raw: string) => {
    try {
      const parsed = JSON.parse(raw) as NativeCoreEvent;
      listener(parsed);
    } catch (err) { ... }
  });
}
```

**`MobileCore.ts:556+`** —— `handleCoreEvent` 按事件类型分发：

```ts
private handleCoreEvent(event: NativeCoreEvent) {
  switch (event.type) {
    case 'transfer-progress':
      // 更新 sessionsMap 的 progress
      this.sessionsMap.set(event.sessionId, { ...current, progress: ... });
      this.notifySessions();
      break;
    case 'transfer-completed':
      // 标记完成
      this.sessionsMap.set(event.sessionId, { ...current, status: 'completed' });
      this.notifySessions();
      break;
    case 'transfer-failed':
      this.sessionsMap.set(event.sessionId, { ...current, status: 'failed', error: event.error });
      this.notifySessions();
      break;
    // ...
  }
}
```

`notifySessions` 通知所有 `subscribeSessions` 订阅者（用 `useSyncExternalStore` 接到 React 渲染周期）。

### 3.5 实现原理：为什么走 JSON 字符串？

UniFFI callback interface 的限制：**方法签名只能含 UniFFI 支持的简单类型**（`String`、基本类型、UniFFi 自定义 struct/enum）。`CoreEvent` 是个大的 Rust enum（17 个变体），用 proc-macro 全套序列化是能做到但很重。

**当前选择**：
- 回调方法只接 `event_json: String` 一个参数
- Rust 端 `serde_json::to_string(&event)` 把整个 enum 序列化成 JSON
- Kotlin 端把 JSON 当不透明 blob 转发到 `RCTDeviceEventEmitter`
- JS 端 `JSON.parse` 后自己按 `type` 字段分发

**代价**：
- 每次事件都要 JSON 序列化/反序列化（~几十 µs）
- 没有编译期类型检查（type 字段是字符串，错了只在运行时发现）

**好处**：
- 简单，加新事件类型不用改 FFI
- UniFFi 0.31 的 callback interface 限制下这是最务实的方案

---

## 4. `sendFile` 完整往返追踪

把 §1 和 §3 串起来看一次完整的往返。

### 4.1 正向：JS 发起 `sendFiles`

```
[1] MobileCore.sendFiles(peer, files)
      mobile/src/features/core/MobileCore.ts:380
[2] LocalSendNative.sendFiles(nativePeer, nativeFiles)
      mobile/src/features/core/native.ts:178
[3] NativeModules.LocalSendMobile.sendFiles(...) — RN bridge
[4] LocalSendMobileModule.sendFiles @ Kotlin
      mobile/android/.../LocalSendMobileModule.kt:258
[5] c.transfer().sendFiles(corePeer, coreFiles)
      generated/core_adapter.kt:3007 (FFI trampoline)
[6] TransferCore.send_files @ UniFFI Rust adapter
      mobile/src-uniffi/src/wrappers/transfer.rs:25
[7] inner.transfer().send_files(core_peer, core_files)
      core/src/transfer/service.rs:198
[8] session_manager.create(session)   // 创建并持久化
[9] tokio::spawn(protocol.send_request → execute_send_transfer)
[10] return Ok(session_id)  ← JS 收到 session_id（同步）
```

### 4.2 反向：Rust 在传文件过程中 emit 事件

```
[A] execute_send_transfer 每传一个 chunk
    core/src/transfer/service.rs:331 / 382
    event_dispatcher.emit(TransferProgress { ... })
[B] EventDispatcher → EventSender::send
    core/src/capabilities/event_sender.rs
[C] EventSenderAdapter::send
    mobile/src-uniffi/src/wrappers/events.rs:15
    serde_json::to_string(&event) → inner.on_event(json)
[D] EventCallback::on_event (跨 FFI)
[E] AndroidEventCallback.onEvent
    mobile/android/.../AndroidEventCallback.kt:18
    RCTDeviceEventEmitter.emit("LocalSendCoreEvent", json)
[F] JS DeviceEventEmitter.addListener 收到
    mobile/src/features/core/native.ts:259
    JSON.parse(raw) → listener(parsed)
[G] MobileCore.handleCoreEvent
    mobile/src/features/core/MobileCore.ts:556
    case 'transfer-progress': 更新 sessionsMap + notifySessions
[H] useSyncExternalStore 唤醒 useSessions 订阅者
[I] TransfersScreen 重渲染（下一帧）
```

全程 9 步穿透 4 层，**单次 emit 一次 FFI 往返 + 一次 JSON 序列化**。

### 4.3 失败路径

如果 [9] 失败：
```
TransferFailed { session_id, error: "..." }   // service.rs:256, 265, 272
   ↓ (跟上面 [B]-[I] 同样的链)
case 'transfer-failed':  status: 'failed', error: '...'
```

### 4.4 桌面端的等价物

桌面端用 Tauri 不用 UniFFi，但**业务逻辑 Rust core 是同一份**：

- **JS 入口**：`invoke('send_files', { peer, files })`（`desktop/src/api/transfer.ts:8`）
- **Tauri command**：`#[tauri::command] fn send_files(...)`（`desktop/src-tauri/src/commands/transfer.rs`）
- **真实 core**：`state.read().await.transfer().send_files(peer, files).await`
- **事件**：`TauriEventSender` 用 `app_handle.emit("transfer-progress", &event)`（`desktop/src-tauri/src/platform/tauri_event_sender.rs`）
- **JS 订阅**：`listen('transfer-progress', ...)`（`desktop/src/App.js`）

**底层是同一份 `core/src/transfer/service.rs`**，Tauri 和 UniFFI 只是不同的 FFI 适配层。

---

## 5. 关键文件清单

| 路径 | 角色 |
|------|------|
| `mobile/src/features/core/native.ts` | JS ↔ Native 桥（mobile） |
| `mobile/src/features/core/MobileCore.ts` | 高层 facade |
| `mobile/android/.../LocalSendMobileModule.kt` | RN `@ReactMethod` 入口 |
| `mobile/android/.../bridge/Android*Callback.kt` | 4 个 UniFFI callback 的 Kotlin 实现 |
| `mobile/generated/.../core_adapter.kt` | UniFFI 自动生成（~3000 行） |
| `mobile/src-uniffi/src/lib.rs` | UniFFI export 声明 |
| `mobile/src-uniffi/src/wrappers/*.rs` | UniFFI Rust adapter（capabilities / events / file_picker / session_store） |
| `core/src/capabilities/*.rs` | 真实 core 的 trait 定义 |
| `core/src/transfer/service.rs` | 传输主逻辑（含 `send_files`、事件 emit） |
| `core/src/models/events.rs` | `CoreEvent` enum 定义 |
| `desktop/src/api/transfer.ts` | 桌面端 JS invoke 包装 |
| `desktop/src-tauri/src/commands/transfer.rs` | 桌面端 Tauri command |
| `desktop/src-tauri/src/platform/tauri_event_sender.rs` | 桌面端事件转发 |

---

## 6. 阅读建议

按这个顺序读，最高效：

1. 先读本文档 §1 一次（5 分钟），理解 4 层架构
2. 打开 `native.ts` + `LocalSendMobileModule.kt` + `wrappers/transfer.rs` + `service.rs` 对照看（10 分钟）
3. 读 §2 理解 callback 模式（5 分钟）
4. 读 §3 理解事件流（5 分钟）
5. 读 §4 看完整往返（3 分钟）

加起来 ~30 分钟就能上手改这块代码。
