# LocalSend 技术方案文档

> 本文档详细描述 LocalSend 的技术实现方案，包括核心架构设计、事件系统、数据持久化、错误处理等实现细节。

---

## 一、核心架构

### 1.1 架构概览

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              UI 层                                           │
│  ┌─────────────────────────────┐     ┌─────────────────────────────┐       │
│  │    桌面端：Tauri + React     │     │    移动端：RN         │       │
│  └─────────────────────────────┘     └─────────────────────────────┘       │
└─────────────────────────────┬───────────────────────────────────────────────┘
                              │
┌─────────────────────────────▼───────────────────────────────────────────────┐
│                           平台适配层                                          │
│  ┌─────────────────────────────┐     ┌─────────────────────────────┐        │
│  │    Tauri IPC                │     │    UniFFI                   │        │
│  │    #[tauri::command]        │     │                             │        │
│  └─────────────────────────────┘     └─────────────────────────────┘        │
└─────────────────────────────┬───────────────────────────────────────────────┘
                              │
┌─────────────────────────────▼───────────────────────────────────────────────┐
│                         共享 Rust 核心 (localsend-core)                      │
│                                                                              │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │    LocalSendCore                                                      │   │
│  │    ├── DiscoveryCore      设备发现                                    │   │
│  │    ├── TransferCore       文件传输                                    │   │
│  │    ├── StorageCore        文件存储                                    │   │
│  │    ├── SecurityPolicy     安全策略                                    │   │
│  │    └── EventDispatcher    事件分发                                    │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
│                                                                              │
│  ┌─────────────────────────────────────────────────────────────────────┐   │
│  │    平台能力注入 (Trait)                                               │   │
│  │    ├── PlatformCapabilities    平台基础能力                           │   │
│  │    ├── FilePicker              文件选择能力                           │   │
│  │    ├── EventSender             事件发送能力                           │   │
│  │    └── SessionStore            会话持久化能力                         │   │
│  └─────────────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 1.2 目录结构

```
src-core/                          # 共享 Rust 核心
├── Cargo.toml
├── src/
│   ├── lib.rs                     # 核心入口，LocalSendCore
│   │
│   ├── config/                    # 配置管理
│   │   ├── mod.rs
│   │   └── core_config.rs         # CoreConfig
│   │
│   ├── capabilities/              # 平台能力 trait
│   │   ├── mod.rs
│   │   ├── platform.rs            # PlatformCapabilities
│   │   ├── file_picker.rs         # FilePicker
│   │   ├── event_sender.rs        # EventSender
│   │   └── session_store.rs       # SessionStore
│   │
│   ├── discovery/                 # 设备发现模块
│   │   ├── mod.rs
│   │   ├── udp.rs                 # UDP 广播
│   │   ├── http.rs                # HTTP ping
│   │   └── service.rs             # DiscoveryCore
│   │
│   ├── transfer/                  # 文件传输模块
│   │   ├── mod.rs
│   │   ├── protocol.rs            # 传输协议
│   │   ├── session.rs             # SessionManager
│   │   ├── chunk_manager.rs       # 分片管理
│   │   └── service.rs             # TransferCore
│   │
│   ├── storage/                   # 文件存储模块
│   │   ├── mod.rs
│   │   └── service.rs             # StorageCore
│   │
│   ├── security/                  # 安全策略模块
│   │   ├── mod.rs
│   │   ├── policy.rs              # SecurityPolicy
│   │   └── pairing.rs             # 设备配对
│   │
│   ├── events/                    # 事件系统
│   │   ├── mod.rs
│   │   ├── dispatcher.rs          # EventDispatcher
│   │   └── event.rs               # CoreEvent 枚举
│   │
│   ├── error/                     # 错误处理
│   │   ├── mod.rs
│   │   └── core_error.rs          # CoreError
│   │
│   └── models/                    # 数据模型（ts-rs 生成）
│       ├── mod.rs
│       ├── device.rs              # PeerDevice, LocalDevice
│       ├── transfer.rs            # TransferFile, TransferSession
│       └── session.rs             # Session, SessionStatus
│
├── src-tauri/                     # 桌面端适配层
│   ├── Cargo.toml
│   ├── src/
│   │   ├── main.rs
│   │   ├── commands/              # Tauri IPC 命令
│   │   ├── platform/              # 桌面端 trait 实现
│   │   └── events/                # TauriEventSender
│   └── tauri.conf.json
│
├── src-uniffi/                    # 移动端适配层
│   ├── Cargo.toml
│   ├── src/
│   │   ├── lib.rs                 # UniFFI 导出
│   │   ├── platform/              # 移动端 trait 实现
│   │   └── events/                # UniFFIEventSender
│   └── uniffi.toml
│
└── shared/types/                  # 自动生成的 TypeScript 类型
    └── generated.ts
```

---

## 二、平台能力 Trait 设计

### 2.1 PlatformCapabilities - 基础能力

```rust
// src-core/src/capabilities/platform.rs

use std::net::IpAddr;
use std::path::PathBuf;
use crate::error::Result;

/// 平台基础能力接口
pub trait PlatformCapabilities: Send + Sync {
    /// 获取下载目录
    fn get_download_dir(&self) -> PathBuf;
    
    /// 获取应用数据目录
    fn get_app_data_dir(&self) -> PathBuf;
    
    /// 获取设备唯一 ID（持久化）
    fn get_device_id(&self) -> Result<String>;
    
    /// 获取设备名称
    fn get_device_name(&self) -> String;
    
    /// 获取本地 IP 地址
    fn get_local_ip(&self) -> Result<IpAddr>;
}
```

### 2.2 FilePicker - 文件选择能力

```rust
// src-core/src/capabilities/file_picker.rs

use std::path::PathBuf;
use crate::error::Result;
use crate::models::TransferFile;

/// 选中的文件信息
pub struct SelectedFile {
    pub id: String,
    pub path: PathBuf,
    pub name: String,
    pub size: u64,
    pub mime_type: Option<String>,
}

/// 文件选择能力接口
/// 
/// 移动端实现较复杂，涉及权限、SAF、content:// URI 等，
/// 因此单独抽离为独立 trait
pub trait FilePicker: Send + Sync {
    /// 打开文件选择器
    async fn pick_files(&self, multiple: bool) -> Result<Vec<SelectedFile>>;
    
    /// 保存文件到指定路径
    async fn save_file(&self, file: &TransferFile, dest: &PathBuf) -> Result<PathBuf>;
    
    /// 读取文件内容（用于传输）
    async fn read_file_chunk(&self, file_id: &str, offset: u64, length: u64) -> Result<Vec<u8>>;
}
```

### 2.3 EventSender - 事件发送能力

```rust
// src-core/src/capabilities/event_sender.rs

use crate::events::CoreEvent;

/// 事件发送能力接口
/// 
/// 用于 Rust 核心向前端推送事件
pub trait EventSender: Send + Sync {
    /// 发送事件到前端
    fn send(&self, event: CoreEvent);
    
    /// 发送事件到前端（带延迟，用于批量更新）
    fn send_delayed(&self, event: CoreEvent, delay_ms: u64);
}
```

### 2.4 SessionStore - 会话持久化能力

```rust
// src-core/src/capabilities/session_store.rs

use crate::error::Result;
use crate::models::{TransferSession, SessionCheckpoint};

/// 会话持久化能力接口
/// 
/// 用于断点续传和应用重启恢复
pub trait SessionStore: Send + Sync {
    /// 保存会话
    async fn save_session(&self, session: &TransferSession) -> Result<()>;
    
    /// 加载会话
    async fn load_session(&self, id: &str) -> Result<Option<TransferSession>>;
    
    /// 列出所有未完成会话
    async fn list_pending_sessions(&self) -> Result<Vec<TransferSession>>;
    
    /// 删除会话
    async fn delete_session(&self, id: &str) -> Result<()>;
    
    /// 保存检查点（用于断点续传）
    async fn save_checkpoint(&self, checkpoint: &SessionCheckpoint) -> Result<()>;
    
    /// 加载检查点
    async fn load_checkpoint(&self, session_id: &str) -> Result<Option<SessionCheckpoint>>;
}
```

---

## 三、事件系统设计

### 3.1 事件类型定义

```rust
// src-core/src/events/event.rs

use serde::{Deserialize, Serialize};
use ts_rs::TS;
use crate::models::{PeerDevice, TransferFile};

/// 核心事件枚举
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub enum CoreEvent {
    // ==================== 设备发现事件 ====================
    
    /// 发现新设备
    PeerDiscovered { peer: PeerDevice },
    
    /// 设备离线
    PeerLost { peer_id: String },
    
    /// 设备信息更新
    PeerUpdated { peer: PeerDevice },
    
    // ==================== 传输事件 ====================
    
    /// 传输进度更新
    TransferProgress {
        session_id: String,
        file_index: usize,
        transferred: u64,
        total: u64,
        speed_bps: u64,
        eta_seconds: u64,
    },
    
    /// 传输完成
    TransferCompleted {
        session_id: String,
    },
    
    /// 传输失败
    TransferFailed {
        session_id: String,
        error: String,
    },
    
    /// 传输取消
    TransferCancelled {
        session_id: String,
    },
    
    // ==================== 接收事件 ====================
    
    /// 收到传入请求
    IncomingRequest {
        request_id: String,
        peer: PeerDevice,
        files: Vec<TransferFile>,
        total_size: u64,
    },
    
    /// 请求被接受
    RequestAccepted {
        request_id: String,
    },
    
    /// 请求被拒绝
    RequestRejected {
        request_id: String,
        reason: Option<String>,
    },
    
    // ==================== 系统事件 ====================
    
    /// 核心启动完成
    CoreStarted { device_id: String },
    
    /// 核心停止
    CoreStopped,
    
    /// 错误事件
    Error { message: String },
}
```

### 3.2 事件分发器

```rust
// src-core/src/events/dispatcher.rs

use std::sync::Arc;
use crate::capabilities::EventSender;
use crate::events::CoreEvent;

/// 事件分发器
/// 
/// 内部使用，负责将事件发送到平台适配层
pub struct EventDispatcher {
    sender: Arc<dyn EventSender>,
    enabled: std::sync::atomic::AtomicBool,
}

impl EventDispatcher {
    pub fn new(sender: Arc<dyn EventSender>) -> Self {
        Self {
            sender,
            enabled: std::sync::atomic::AtomicBool::new(true),
        }
    }
    
    /// 发送事件
    pub fn emit(&self, event: CoreEvent) {
        if self.enabled.load(std::sync::atomic::Ordering::Relaxed) {
            self.sender.send(event);
        }
    }
    
    /// 发送进度事件（带节流）
    pub fn emit_progress(&self, event: CoreEvent, last_emit_time: &mut std::time::Instant) {
        const MIN_INTERVAL_MS: u64 = 100; // 最小发送间隔
        
        let now = std::time::Instant::now();
        let elapsed = now.duration_since(*last_emit_time).as_millis() as u64;
        
        if elapsed >= MIN_INTERVAL_MS {
            self.emit(event);
            *last_emit_time = now;
        }
    }
    
    /// 暂停事件发送
    pub fn pause(&self) {
        self.enabled.store(false, std::sync::atomic::Ordering::Relaxed);
    }
    
    /// 恢复事件发送
    pub fn resume(&self) {
        self.enabled.store(true, std::sync::atomic::Ordering::Relaxed);
    }
}
```

### 3.3 桌面端事件实现

```rust
// src-tauri/src/events/tauri_event_sender.rs

use tauri::AppHandle;
use localsend_core::{EventSender, CoreEvent};
use serde_json::to_value;

pub struct TauriEventSender {
    app_handle: AppHandle,
}

impl TauriEventSender {
    pub fn new(app_handle: AppHandle) -> Self {
        Self { app_handle }
    }
}

impl EventSender for TauriEventSender {
    fn send(&self, event: CoreEvent) {
        let event_name = match &event {
            CoreEvent::PeerDiscovered { .. } => "peer-discovered",
            CoreEvent::PeerLost { .. } => "peer-lost",
            CoreEvent::TransferProgress { .. } => "transfer-progress",
            CoreEvent::TransferCompleted { .. } => "transfer-completed",
            CoreEvent::TransferFailed { .. } => "transfer-failed",
            CoreEvent::IncomingRequest { .. } => "incoming-request",
            _ => "core-event",
        };
        
        if let Ok(payload) = to_value(&event) {
            self.app_handle.emit(event_name, payload).ok();
        }
    }
    
    fn send_delayed(&self, event: CoreEvent, delay_ms: u64) {
        let app_handle = self.app_handle.clone();
        tokio::spawn(async move {
            tokio::time::sleep(tokio::time::Duration::from_millis(delay_ms)).await;
            
            let event_name = "core-event";
            if let Ok(payload) = to_value(&event) {
                app_handle.emit(event_name, payload).ok();
            }
        });
    }
}
```

### 3.4 移动端事件实现

```rust
// src-uniffi/src/events/uniffi_event_sender.rs

use uniffi;
use localsend_core::{EventSender, CoreEvent};

/// 事件回调接口（由 TypeScript 实现）
#[uniffi::export(callback_interface)]
pub trait EventCallback: Send + Sync {
    fn on_event(&self, event: CoreEvent);
}

/// UniFFI 事件发送器
pub struct UniFFIEventSender {
    callback: Box<dyn EventCallback>,
}

impl UniFFIEventSender {
    pub fn new(callback: Box<dyn EventCallback>) -> Self {
        Self { callback }
    }
}

impl EventSender for UniFFIEventSender {
    fn send(&self, event: CoreEvent) {
        self.callback.on_event(event);
    }
    
    fn send_delayed(&self, event: CoreEvent, delay_ms: u64) {
        let callback = self.callback.clone();
        tokio::spawn(async move {
            tokio::time::sleep(tokio::time::Duration::from_millis(delay_ms)).await;
            callback.on_event(event);
        });
    }
}
```

---

## 四、错误处理设计

### 4.1 统一错误类型

```rust
// src-core/src/error/core_error.rs

use thiserror::Error;

/// 核心错误类型
#[derive(Debug, Error)]
pub enum CoreError {
    // ==================== 网络错误 ====================
    #[error("Network error: {0}")]
    Network(String),
    
    #[error("Connection refused: {0}:{1}")]
    ConnectionRefused(String, u16),
    
    #[error("Timeout: {0}")]
    Timeout(String),
    
    // ==================== IO 错误 ====================
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
    
    #[error("File not found: {0}")]
    FileNotFound(String),
    
    #[error("Permission denied: {0}")]
    PermissionDenied(String),
    
    // ==================== 传输错误 ====================
    #[error("Transfer failed: {0}")]
    TransferFailed(String),
    
    #[error("Transfer cancelled: {0}")]
    TransferCancelled(String),
    
    #[error("Invalid checksum: expected {expected}, got {actual}")]
    ChecksumMismatch { expected: String, actual: String },
    
    // ==================== 会话错误 ====================
    #[error("Session not found: {0}")]
    SessionNotFound(String),
    
    #[error("Session already exists: {0}")]
    SessionExists(String),
    
    // ==================== 平台错误 ====================
    #[error("Platform error: {0}")]
    Platform(String),
    
    #[error("Unsupported operation: {0}")]
    Unsupported(String),
    
    // ==================== 安全错误 ====================
    #[error("Security error: {0}")]
    Security(String),
    
    #[error("Device not paired: {0}")]
    DeviceNotPaired(String),
    
    // ==================== 序列化错误 ====================
    #[error("Serialization error: {0}")]
    Serialization(#[from] serde_json::Error),
}

pub type Result<T> = std::result::Result<T, CoreError>;
```

### 4.2 错误转换

```rust
// 桌面端错误转换
impl From<CoreError> for String {
    fn from(err: CoreError) -> Self {
        err.to_string()
    }
}

// Tauri 命令中的错误处理
#[tauri::command]
async fn send_files(/* ... */) -> Result<String, String> {
    state.transfer().send_files(peer, files).await
        .map_err(|e| e.to_string())
}
```

---

## 五、配置管理

### 5.1 核心配置

```rust
// src-core/src/config/core_config.rs

use std::time::Duration;

/// 核心配置
#[derive(Debug, Clone)]
pub struct CoreConfig {
    // ==================== 发现配置 ====================
    /// UDP 广播端口
    pub discovery_port: u16,
    
    /// 广播间隔
    pub broadcast_interval: Duration,
    
    /// 设备超时时间
    pub peer_timeout: Duration,
    
    // ==================== 传输配置 ====================
    /// HTTP 服务端口
    pub http_port: u16,
    
    /// 分片大小（字节）
    pub chunk_size: u64,
    
    /// 最大并发传输数
    pub max_concurrent_transfers: usize,
    
    /// 传输超时
    pub transfer_timeout: Duration,
    
    // ==================== 存储配置 ====================
    /// 接收文件保存目录名
    pub received_dir_name: String,
    
    /// 最大保存历史数
    pub max_history_count: usize,
    
    // ==================== 安全配置 ====================
    /// 是否需要配对
    pub require_pairing: bool,
    
    /// 是否校验文件
    pub verify_checksum: bool,
}

impl Default for CoreConfig {
    fn default() -> Self {
        Self {
            discovery_port: 53318,
            broadcast_interval: Duration::from_secs(5),
            peer_timeout: Duration::from_secs(15),
            
            http_port: 53317,
            chunk_size: 64 * 1024, // 64KB
            max_concurrent_transfers: 3,
            transfer_timeout: Duration::from_secs(300),
            
            received_dir_name: "LocalSend".to_string(),
            max_history_count: 100,
            
            require_pairing: false,
            verify_checksum: true,
        }
    }
}

impl CoreConfig {
    /// 从环境变量加载
    pub fn from_env() -> Self {
        let mut config = Self::default();
        
        if let Ok(port) = std::env::var("LOCALSEND_DISCOVERY_PORT") {
            config.discovery_port = port.parse().unwrap_or(53318);
        }
        
        if let Ok(port) = std::env::var("LOCALSEND_HTTP_PORT") {
            config.http_port = port.parse().unwrap_or(53317);
        }
        
        config
    }
}
```

---

## 六、会话状态机

### 6.1 状态定义

```rust
// src-core/src/transfer/session.rs

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// 会话状态
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub enum SessionState {
    /// 等待接受
    Pending,
    
    /// 协商中
    Negotiating,
    
    /// 传输中
    Transferring,
    
    /// 暂停
    Paused,
    
    /// 已完成
    Completed,
    
    /// 已失败
    Failed,
    
    /// 已取消
    Cancelled,
}

/// 状态转换
impl SessionState {
    pub fn can_transition_to(&self, next: SessionState) -> bool {
        use SessionState::*;
        
        match self {
            Pending => matches!(next, Negotiating | Cancelled),
            Negotiating => matches!(next, Transferring | Failed | Cancelled),
            Transferring => matches!(next, Completed | Failed | Cancelled | Paused),
            Paused => matches!(next, Transferring | Cancelled),
            Completed | Failed | Cancelled => false,
        }
    }
}
```

### 6.2 会话管理器

```rust
// src-core/src/transfer/session_manager.rs

use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;
use crate::models::TransferSession;
use crate::error::{CoreError, Result};

/// 会话管理器
pub struct SessionManager {
    sessions: Arc<RwLock<HashMap<String, TransferSession>>>,
    store: Option<Arc<dyn SessionStore>>,
}

impl SessionManager {
    pub fn new(store: Option<Arc<dyn SessionStore>>) -> Self {
        Self {
            sessions: Arc::new(RwLock::new(HashMap::new())),
            store,
        }
    }
    
    /// 创建新会话
    pub async fn create(&self, session: TransferSession) -> Result<()> {
        let mut sessions = self.sessions.write().await;
        
        if sessions.contains_key(&session.id) {
            return Err(CoreError::SessionExists(session.id.clone()));
        }
        
        // 持久化
        if let Some(store) = &self.store {
            store.save_session(&session).await?;
        }
        
        sessions.insert(session.id.clone(), session);
        Ok(())
    }
    
    /// 获取会话
    pub async fn get(&self, id: &str) -> Result<Option<TransferSession>> {
        let sessions = self.sessions.read().await;
        Ok(sessions.get(id).cloned())
    }
    
    /// 更新会话状态
    pub async fn update_state(&self, id: &str, state: SessionState) -> Result<()> {
        let mut sessions = self.sessions.write().await;
        
        let session = sessions.get_mut(id)
            .ok_or_else(|| CoreError::SessionNotFound(id.to_string()))?;
        
        if !session.state.can_transition_to(state) {
            return Err(CoreError::TransferFailed(
                format!("Invalid state transition: {:?} -> {:?}", session.state, state)
            ));
        }
        
        session.state = state;
        session.updated_at = chrono::Utc::now().timestamp();
        
        // 持久化
        if let Some(store) = &self.store {
            store.save_session(session).await?;
        }
        
        Ok(())
    }
    
    /// 更新传输进度
    pub async fn update_progress(
        &self, 
        id: &str, 
        transferred: u64,
    ) -> Result<()> {
        let mut sessions = self.sessions.write().await;
        
        let session = sessions.get_mut(id)
            .ok_or_else(|| CoreError::SessionNotFound(id.to_string()))?;
        
        session.transferred_size = transferred;
        session.progress = if session.total_size > 0 {
            transferred as f32 / session.total_size as f32
        } else {
            0.0
        };
        
        Ok(())
    }
    
    /// 列出所有会话
    pub async fn list_all(&self) -> Vec<TransferSession> {
        let sessions = self.sessions.read().await;
        sessions.values().cloned().collect()
    }
    
    /// 删除会话
    pub async fn delete(&self, id: &str) -> Result<()> {
        let mut sessions = self.sessions.write().await;
        
        if sessions.remove(id).is_some() {
            if let Some(store) = &self.store {
                store.delete_session(id).await?;
            }
        }
        
        Ok(())
    }
    
    /// 从持久化恢复
    pub async fn restore(&self) -> Result<()> {
        if let Some(store) = &self.store {
            let pending = store.list_pending_sessions().await?;
            let mut sessions = self.sessions.write().await;
            
            for session in pending {
                sessions.insert(session.id.clone(), session);
            }
        }
        
        Ok(())
    }
}
```

---

## 七、分片传输协议

### 7.1 分片管理器

```rust
// src-core/src/transfer/chunk_manager.rs

use crate::error::Result;
use crate::models::TransferFile;

/// 分片信息
#[derive(Debug, Clone)]
pub struct Chunk {
    pub index: u32,
    pub offset: u64,
    pub size: u64,
    pub hash: Option<String>,
}

/// 分片管理器
pub struct ChunkManager {
    chunk_size: u64,
}

impl ChunkManager {
    pub fn new(chunk_size: u64) -> Self {
        Self { chunk_size }
    }
    
    /// 计算文件分片
    pub fn calculate_chunks(&self, file: &TransferFile) -> Vec<Chunk> {
        let mut chunks = Vec::new();
        let mut offset = 0u64;
        let mut index = 0u32;
        
        while offset < file.size {
            let remaining = file.size - offset;
            let chunk_size = self.chunk_size.min(remaining);
            
            chunks.push(Chunk {
                index,
                offset,
                size: chunk_size,
                hash: None,
            });
            
            offset += chunk_size;
            index += 1;
        }
        
        chunks
    }
    
    /// 计算总分片数
    pub fn total_chunks(&self, file_size: u64) -> u32 {
        ((file_size + self.chunk_size - 1) / self.chunk_size) as u32
    }
    
    /// 获取分片范围
    pub fn get_chunk_range(&self, chunk_index: u32, file_size: u64) -> (u64, u64) {
        let offset = chunk_index as u64 * self.chunk_size;
        let size = self.chunk_size.min(file_size - offset);
        (offset, size)
    }
}
```

### 7.2 断点续传支持

```rust
// src-core/src/models/session.rs

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// 会话检查点（用于断点续传）
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SessionCheckpoint {
    pub session_id: String,
    pub file_index: usize,
    pub chunk_index: u32,
    pub transferred: u64,
    pub created_at: i64,
}

impl SessionCheckpoint {
    pub fn new(session_id: String) -> Self {
        Self {
            session_id,
            file_index: 0,
            chunk_index: 0,
            transferred: 0,
            created_at: chrono::Utc::now().timestamp(),
        }
    }
}
```

---

## 八、桌面端实现细节

### 8.1 Tauri Commands 完整示例

```rust
// src-tauri/src/commands/mod.rs

pub mod discovery;
pub mod transfer;
pub mod storage;

// src-tauri/src/commands/transfer.rs

use tauri::State;
use localsend_core::{LocalSendCore, PeerDevice, TransferFile, CoreError};

#[tauri::command]
pub async fn send_files(
    peer: PeerDevice,
    files: Vec<TransferFile>,
    state: State<'_, Arc<LocalSendCore>>,
) -> Result<String, String> {
    state.transfer()
        .send_files(peer, files)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cancel_transfer(
    session_id: String,
    state: State<'_, Arc<LocalSendCore>>,
) -> Result<(), String> {
    state.transfer()
        .cancel(&session_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_sessions(
    state: State<'_, Arc<LocalSendCore>>,
) -> Result<Vec<TransferSession>, String> {
    Ok(state.transfer().get_all_sessions().await)
}

#[tauri::command]
pub async fn accept_request(
    request_id: String,
    state: State<'_, Arc<LocalSendCore>>,
) -> Result<(), String> {
    state.transfer()
        .accept_request(&request_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn reject_request(
    request_id: String,
    reason: Option<String>,
    state: State<'_, Arc<LocalSendCore>>,
) -> Result<(), String> {
    state.transfer()
        .reject_request(&request_id, reason)
        .await
        .map_err(|e| e.to_string())
}
```

### 8.2 桌面端平台能力实现

```rust
// src-tauri/src/platform/desktop_capabilities.rs

use std::path::PathBuf;
use std::net::IpAddr;
use localsend_core::{PlatformCapabilities, Result, CoreError};

pub struct DesktopCapabilities {
    app_handle: tauri::AppHandle,
}

impl DesktopCapabilities {
    pub fn new(app_handle: tauri::AppHandle) -> Self {
        Self { app_handle }
    }
}

impl PlatformCapabilities for DesktopCapabilities {
    fn get_download_dir(&self) -> PathBuf {
        dirs::download_dir()
            .unwrap_or_else(|| std::env::temp_dir())
            .join("LocalSend")
    }
    
    fn get_app_data_dir(&self) -> PathBuf {
        tauri::api::path::app_data_dir(&self.app_handle.config())
            .unwrap_or_else(|| std::env::temp_dir())
    }
    
    fn get_device_id(&self) -> Result<String> {
        // 尝试从存储中获取
        let store_path = self.get_app_data_dir().join("device_id");
        
        if store_path.exists() {
            if let Ok(id) = std::fs::read_to_string(&store_path) {
                return Ok(id.trim().to_string());
            }
        }
        
        // 生成新 ID
        let id = uuid::Uuid::new_v4().to_string();
        std::fs::create_dir_all(store_path.parent().unwrap()).ok();
        std::fs::write(&store_path, &id).ok();
        
        Ok(id)
    }
    
    fn get_device_name(&self) -> String {
        hostname::get()
            .map(|h| h.to_string_lossy().to_string())
            .unwrap_or_else(|_| "Desktop".to_string())
    }
    
    fn get_local_ip(&self) -> Result<IpAddr> {
        local_ip_address::local_ip()
            .map_err(|e| CoreError::Network(e.to_string()))
    }
}
```

---

## 九、移动端实现细节

### 9.1 UniFFI 完整导出

```rust
// src-uniffi/src/lib.rs

use uniffi;
use localsend_core::{
    LocalSendCore, CoreConfig, CoreEvent,
    PeerDevice, TransferFile, TransferSession,
    PlatformCapabilities, FilePicker, EventSender, SessionStore,
};
use std::sync::Arc;

mod platform;
mod events;

pub use platform::MobileCapabilities;
pub use events::EventCallback;

/// 移动端核心包装
#[derive(uniffi::Object)]
pub struct MobileCore {
    inner: Arc<LocalSendCore>,
    event_callback: Option<Arc<dyn EventCallback>>,
}

#[uniffi::export(async_runtime = "tokio")]
impl MobileCore {
    /// 创建移动端核心实例
    #[uniffi::constructor]
    pub fn new(
        capabilities: Box<dyn MobileCapabilities>,
        config: Option<CoreConfig>,
    ) -> Arc<Self> {
        let config = config.unwrap_or_default();
        let core = LocalSendCore::new(
            Arc::new(platform::MobileCapabilitiesAdapter::new(capabilities)),
            config,
        );
        
        Arc::new(Self {
            inner: Arc::new(core),
            event_callback: None,
        })
    }
    
    /// 设置事件回调
    pub fn set_event_callback(&mut self, callback: Arc<dyn EventCallback>) {
        self.event_callback = Some(callback);
    }
    
    // ==================== 设备发现 ====================
    
    pub async fn start_discovery(&self) -> Result<(), String> {
        self.inner.discovery().start().await.map_err(|e| e.to_string())
    }
    
    pub async fn stop_discovery(&self) -> Result<(), String> {
        self.inner.discovery().stop().await.map_err(|e| e.to_string())
    }
    
    pub async fn get_peers(&self) -> Vec<PeerDevice> {
        self.inner.discovery().get_peers().await
    }
    
    // ==================== 文件传输 ====================
    
    pub async fn send_files(
        &self,
        peer: PeerDevice,
        files: Vec<TransferFile>,
    ) -> Result<String, String> {
        self.inner.transfer().send_files(peer, files).await
            .map_err(|e| e.to_string())
    }
    
    pub async fn cancel_transfer(&self, session_id: String) -> Result<(), String> {
        self.inner.transfer().cancel(&session_id).await
            .map_err(|e| e.to_string())
    }
    
    pub async fn get_sessions(&self) -> Vec<TransferSession> {
        self.inner.transfer().get_all_sessions().await
    }
    
    // ==================== 接收管理 ====================
    
    pub async fn accept_request(&self, request_id: String) -> Result<(), String> {
        self.inner.transfer().accept_request(&request_id).await
            .map_err(|e| e.to_string())
    }
    
    pub async fn reject_request(
        &self,
        request_id: String,
        reason: Option<String>,
    ) -> Result<(), String> {
        self.inner.transfer().reject_request(&request_id, reason).await
            .map_err(|e| e.to_string())
    }
}

uniffi::setup_scaffolding!();
```

### 9.2 React Native 集成示例

```typescript
// packages/localsend-mobile/src/index.ts

import { MobileCore, CoreEvent, PeerDevice, TransferFile } from './generated';

export type { CoreEvent, PeerDevice, TransferFile, TransferSession };

export class LocalSendMobile {
  private core: MobileCore;
  private eventHandlers: Map<string, Set<(event: CoreEvent) => void>> = new Map();
  
  constructor(capabilities: MobileCapabilities) {
    this.core = new MobileCore(capabilities);
    this.setupEventForwarding();
  }
  
  private setupEventForwarding() {
    this.core.setEventCallback({
      onEvent: (event: CoreEvent) => {
        const eventType = this.getEventType(event);
        const handlers = this.eventHandlers.get(eventType);
        if (handlers) {
          handlers.forEach(handler => handler(event));
        }
      }
    });
  }
  
  private getEventType(event: CoreEvent): string {
    if ('PeerDiscovered' in event) return 'peer-discovered';
    if ('PeerLost' in event) return 'peer-lost';
    if ('TransferProgress' in event) return 'transfer-progress';
    if ('TransferCompleted' in event) return 'transfer-completed';
    if ('IncomingRequest' in event) return 'incoming-request';
    return 'unknown';
  }
  
  // ==================== 事件订阅 ====================
  
  on(event: string, handler: (event: CoreEvent) => void): () => void {
    if (!this.eventHandlers.has(event)) {
      this.eventHandlers.set(event, new Set());
    }
    this.eventHandlers.get(event)!.add(handler);
    
    return () => {
      this.eventHandlers.get(event)?.delete(handler);
    };
  }
  
  // ==================== 设备发现 ====================
  
  async startDiscovery(): Promise<void> {
    await this.core.startDiscovery();
  }
  
  async stopDiscovery(): Promise<void> {
    await this.core.stopDiscovery();
  }
  
  async getPeers(): Promise<PeerDevice[]> {
    return await this.core.getPeers();
  }
  
  // ==================== 文件传输 ====================
  
  async sendFiles(peer: PeerDevice, files: TransferFile[]): Promise<string> {
    return await this.core.sendFiles(peer, files);
  }
  
  async cancelTransfer(sessionId: string): Promise<void> {
    await this.core.cancelTransfer(sessionId);
  }
  
  async getSessions(): Promise<TransferSession[]> {
    return await this.core.getSessions();
  }
  
  // ==================== 接收管理 ====================
  
  async acceptRequest(requestId: string): Promise<void> {
    await this.core.acceptRequest(requestId);
  }
  
  async rejectRequest(requestId: string, reason?: string): Promise<void> {
    await this.core.rejectRequest(requestId, reason ?? null);
  }
}

// 使用示例
import { LocalSendMobile } from 'localsend-mobile';
import * as FileSystem from 'expo-file-system';
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import * as Network from 'expo-network';

const localsend = new LocalSendMobile({
  getDownloadDir: () => FileSystem.documentDirectory + 'downloads',
  getAppDataDir: () => FileSystem.documentDirectory,
  getDeviceId: () => Application.androidId ?? Device.osBuildId ?? 'unknown',
  getDeviceName: () => Device.deviceName ?? 'Mobile',
  getLocalIp: async () => {
    const info = await Network.getNetworkStateAsync();
    return info.ipAddress ?? '0.0.0.0';
  },
});

// 订阅事件
const unsubscribe = localsend.on('peer-discovered', (event) => {
  console.log('Found peer:', event);
});

// 启动发现
await localsend.startDiscovery();
```

---

## 十、构建与发布

### 10.1 构建脚本

```bash
# 构建所有组件
./scripts/build.sh

#!/bin/bash
set -e

echo "Building localsend-core..."
cd src-core
cargo build --release

echo "Generating TypeScript types..."
cargo test --features ts-rs

echo "Building desktop (Tauri)..."
cd ../src-tauri
cargo tauri build

echo "Building mobile bindings..."
cd ../src-uniffi
cargo build --release
cargo run --bin uniffi-bindgen generate --library ../target/release/liblocalsend_mobile.dylib --language kotlin --out-dir ../packages/localsend-mobile/android
cargo run --bin uniffi-bindgen generate --library ../target/release/liblocalsend_mobile.dylib --language swift --out-dir ../packages/localsend-mobile/ios

echo "Build complete!"
```

### 10.2 CI/CD 配置

```yaml
# .github/workflows/build.yml
name: Build

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  build-core:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions-rust-lang/setup-rust-toolchain@v1
      - run: cd src-core && cargo build --release
      - run: cd src-core && cargo test
      
  build-desktop:
    needs: build-core
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions-rust-lang/setup-rust-toolchain@v1
      - uses: tauri-apps/tauri-action@v0
        with:
          tagName: ${{ github.ref_name }}
          releaseName: 'LocalSend ${{ github.ref_name }}'
          
  build-mobile:
    needs: build-core
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions-rust-lang/setup-rust-toolchain@v1
      - run: cd src-uniffi && cargo build --release
      # Android
      - run: cargo install uniffi-bindgen
      - run: uniffi-bindgen generate ...
      # iOS
      - run: uniffi-bindgen generate ...
```

---

## 十一、测试策略

### 11.1 单元测试

```rust
// src-core/src/discovery/service_test.rs

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::test;
    
    #[test]
    async fn test_discovery_start_stop() {
        let mut discovery = DiscoveryCore::new(mock_capabilities());
        
        assert!(!discovery.is_running());
        
        discovery.start().await.unwrap();
        assert!(discovery.is_running());
        
        discovery.stop().await.unwrap();
        assert!(!discovery.is_running());
    }
}
```

### 11.2 集成测试

```rust
// tests/integration_test.rs

#[tokio::test]
async fn test_full_transfer_flow() {
    // 启动两个核心实例
    let core_a = create_test_core("device-a");
    let core_b = create_test_core("device-b");
    
    // 启动发现
    core_a.discovery().start().await.unwrap();
    core_b.discovery().start().await.unwrap();
    
    // 等待互相发现
    tokio::time::sleep(Duration::from_secs(2)).await;
    
    let peers_a = core_a.discovery().get_peers().await;
    assert!(!peers_a.is_empty());
    
    // 测试传输...
}
```

---

## 十二、性能优化

### 12.1 传输优化

- 使用零拷贝传输
- 并行分片上传
- 压缩传输（可选）

### 12.2 内存优化

- 流式处理大文件
- 限制内存缓冲区大小
- 及时释放已完成会话

### 12.3 电池优化（移动端）

- 降低广播频率（后台时）
- 批量发送事件
- 使用 WorkManager 处理后台任务
