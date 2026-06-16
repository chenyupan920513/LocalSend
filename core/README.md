# LocalSend Core

Shared Rust business logic for LocalSend cross-platform file transfer.

## Architecture

```
┌──────────────────────────────────────────────────────────────┐
│                      Upper Layers                             │
│   ┌─────────────────────┐     ┌─────────────────────┐      │
│   │  desktop/src-tauri/ │     │  mobile/generated/  │      │
│   │  (implements traits)│     │  (implements traits)│      │
│   └─────────┬───────────┘     └──────────┬──────────┘      │
└─────────────┼────────────────────────────┼─────────────────┘
              │                             │
┌─────────────▼────────────────────────────▼─────────────────┐
│                      core/                                   │
│                                                             │
│   ┌─────────────────────────────────────────────────────┐   │
│   │            Trait Interfaces (capabilities/)          │   │
│   │  PlatformCapabilities  FilePicker                   │   │
│   │  EventSender           SessionStore                 │   │
│   └─────────────────────────────────────────────────────┘   │
│                                                             │
│   ┌─────────────────────────────────────────────────────┐   │
│   │            Business Logic Modules                    │   │
│   │  discovery/  transfer/  storage/  security/          │   │
│   └─────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

## Platform Interface

Core defines 4 traits that platform adapters must implement:

### 1. PlatformCapabilities

Basic platform information.

```rust
pub trait PlatformCapabilities: Send + Sync {
    fn get_download_dir(&self) -> PathBuf;
    fn get_app_data_dir(&self) -> PathBuf;
    fn get_device_id(&self) -> Result<String>;
    fn get_device_name(&self) -> String;
    fn get_local_ip(&self) -> Result<IpAddr>;
}
```

**Used by:** Discovery, HTTP server, file storage

---

### 2. EventSender

Push events from Rust core to frontend UI.

```rust
pub trait EventSender: Send + Sync {
    fn send(&self, event: CoreEvent);
    fn send_delayed(&self, event: CoreEvent, delay_ms: u64);
}
```

**Events sent:**
- `PeerDiscovered`, `PeerLost`, `PeerUpdated` — device discovery
- `TransferProgress`, `TransferCompleted`, `TransferFailed`, `TransferCancelled` — transfer progress
- `IncomingRequest`, `RequestAccepted`, `RequestRejected` — incoming transfers
- `ServerStarted`, `ServerStopped`, `DiscoveryStarted`, `DiscoveryStopped` — service lifecycle
- `CoreStarted`, `CoreStopped` — core lifecycle

**Desktop implementation:** Tauri's `app.emit()` event system
**Mobile implementation:** UniFFI callback interface

---

### 3. FilePicker

File selection and chunked reading.

```rust
pub trait FilePicker: Send + Sync {
    async fn pick_files(&self, options: FilePickerOptions) -> Result<Vec<SelectedFile>>;
    async fn save_file(&self, file: &TransferFile, dest: &Path) -> Result<PathBuf>;
    async fn read_file_chunk(&self, file_id: &str, offset: u64, length: u64) -> Result<Vec<u8>>;
}
```

**Used by:** Transfer module (sending files)

**Platform behavior:**
- **Desktop:** Native file dialogs, direct filesystem access
- **Android:** Storage Access Framework (SAF) with content:// URIs
- **iOS:** Document picker with sandbox restrictions

---

### 4. SessionStore

Transfer session persistence for resume.

```rust
pub trait SessionStore: Send + Sync {
    async fn save_session(&self, session: &TransferSession) -> Result<()>;
    async fn load_session(&self, id: &str) -> Result<Option<TransferSession>>;
    async fn list_pending_sessions(&self) -> Result<Vec<TransferSession>>;
    async fn delete_session(&self, id: &str) -> Result<()>;
    async fn save_checkpoint(&self, checkpoint: &SessionCheckpoint) -> Result<()>;
    async fn load_checkpoint(&self, session_id: &str) -> Result<Option<SessionCheckpoint>>;
}
```

**Used by:** Transfer module (session restore)

**Platform storage:**
- **Desktop:** SQLite or JSON files in app data directory
- **Mobile:** Room database (Android), Core Data/UserDefaults (iOS)

---

## Core Modules

| Module | Responsibility |
|-------|----------------|
| `discovery/` | UDP broadcast discovery, HTTP ping |
| `transfer/` | File transfer protocol, session management |
| `http_server/` | HTTP server for transfer requests |
| `storage/` | Received file storage |
| `security/` | Pairing, authentication |
| `events/` | Event dispatcher |
| `models/` | Data structures |

## Usage

```rust
use localsend_core::{LocalSendCore, CoreConfig, EventDispatcher};
use std::sync::Arc;

// Platform adapter implements the traits
let capabilities = Arc::new(DesktopCapabilities::new());
let event_sender = Arc::new(TauriEventSender::new(app_handle()));
let session_store = Arc::new(DesktopSessionStore::new(...));
let file_picker = Arc::new(DesktopFilePicker::new(...));

// Create core with platform implementations
let core = LocalSendCore::with_event_sender(
    capabilities,
    CoreConfig::default(),
    event_sender,
    Some(session_store),
    Some(file_picker),
);

// Start services
core.discovery().start().await?;
```

## Dependencies

- **Async runtime:** tokio
- **HTTP:** axum, tower-http
- **Serialization:** serde, serde_json