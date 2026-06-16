//! LocalSend Core Library
//!
//! This is the shared Rust core that powers both desktop (Tauri) and mobile (Expo/React Native)
//! versions of LocalSend. The architecture follows the principle of "one Rust core, two shells":
//!
//! - **Desktop**: Tauri IPC bindings (`desktop/src-tauri/`)
//! - **Mobile**: UniFFI + JSI bindings (`mobile/generated/`)
//!
//! ## Core Concepts
//!
//! ### Platform Capabilities (Traits)
//!
//! The core does not directly access platform-specific features. Instead, it defines
//! traits that must be implemented by platform adapters:
//!
//! - [`PlatformCapabilities`] - Basic platform info (device ID, name, IP, directories)
//! - [`FilePicker`] - File selection and chunked reading
//! - [`EventSender`] - Event dispatching to the frontend
//! - [`SessionStore`] - Session persistence for resume functionality
//!
//! ### Data Models
//!
//! All data models implement serde for serialization, enabling platform adapters to convert to their language-specific types.
//!
//! ### Error Handling
//!
//! All errors are consolidated into [`CoreError`], which provides detailed error
//! information and can be easily serialized for IPC.

pub mod capabilities;
pub mod config;
pub mod discovery;
pub mod error;
pub mod events;
pub mod http_server;
pub mod models;
pub mod security;
pub mod storage;
pub mod transfer;

/// Returns the core library version as a list of numeric components.
pub fn get_core_version() -> Vec<String> {
    vec![
        env!("CARGO_PKG_VERSION_MAJOR").to_string(),
        env!("CARGO_PKG_VERSION_MINOR").to_string(),
        env!("CARGO_PKG_VERSION_PATCH").to_string(),
    ]
}

// Re-export commonly used types
pub use capabilities::{
    EventSender, FilePicker, PlatformCapabilities, SessionStore,
    SelectedFile, FilePickerOptions, FileFilter,
};
pub use config::CoreConfig;
pub use discovery::DiscoveryCore;
pub use error::{CoreError, Result};
pub use events::EventDispatcher;
pub use models::{
    CoreEvent, DeviceInfo, LocalDevice, PeerDevice, Platform,
    TransferDirection, TransferFile, TransferSession, TransferStatus,
    SessionState, SessionCheckpoint, IncomingTransferRequest,
    BroadcastMessage, PingResponse, SendRequest, SendResponse, ReceivedFile,
};
pub use security::{SecurityPolicy, PairingManager, PairedDevice, PairingRequest, PairingState};
pub use storage::StorageCore;
pub use http_server::{HttpServer, HttpServerError};
pub use transfer::{
    TransferCore, SessionManager, ChunkManager, Chunk,
    TransferProtocol, ProtocolError,
};

use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::sync::Mutex;

/// The main LocalSend core instance.
///
/// This is the primary entry point for platform adapters (Tauri/UniFFI).
/// It assembles all the core modules into a single, easy-to-use struct.
///
/// # Example
///
/// ```rust,ignore
/// use localsend_core::{LocalSendCore, CoreConfig, EventDispatcher};
/// use std::sync::Arc;
///
/// let config = CoreConfig::default();
/// let event_dispatcher = EventDispatcher::new(event_sender);
/// let capabilities = Arc::new(platform_capabilities);
///
/// let core = LocalSendCore::new(capabilities, config);
///
/// // Start services
/// core.discovery().start().await?;
///
/// // Send files
/// let session_id = core.transfer().send_files(peer, files).await?;
/// ```
pub struct LocalSendCore {
    config: CoreConfig,
    event_dispatcher: EventDispatcher,
    discovery: DiscoveryCore,
    transfer: TransferCore,
    storage: StorageCore,
    security: SecurityPolicy,
    pairing: PairingManager,
    http_server: Mutex<HttpServer>,
    file_picker: Option<Arc<dyn FilePicker>>,
    capabilities: Arc<dyn PlatformCapabilities>,
}

impl LocalSendCore {
    /// Creates a new LocalSendCore instance.
    ///
    /// # Arguments
    ///
    /// * `capabilities` - Platform-specific capabilities
    /// * `config` - Core configuration
    pub fn new(
        capabilities: Arc<dyn PlatformCapabilities>,
        config: CoreConfig,
    ) -> Self {
        Self::with_services(capabilities, config, None, None)
    }

    /// Creates a new LocalSendCore with optional services.
    ///
    /// # Arguments
    ///
    /// * `capabilities` - Platform-specific capabilities
    /// * `config` - Core configuration
    /// * `session_store` - Optional session persistence
    /// * `file_picker` - Optional file picker
    pub fn with_services(
        capabilities: Arc<dyn PlatformCapabilities>,
        config: CoreConfig,
        session_store: Option<Arc<dyn SessionStore>>,
        file_picker: Option<Arc<dyn FilePicker>>,
    ) -> Self {
        let event_dispatcher = EventDispatcher::new(
            // Note: event_sender must be provided by platform adapter
            // This will be set separately after construction
            Arc::new(crate::nop_sender::NopEventSender),
        );

        let device_id = capabilities.get_device_id().expect("Failed to get device ID");
        let device_name = capabilities.get_device_name();

        let discovery = DiscoveryCore::new(
            config.clone(),
            event_dispatcher.clone(),
            capabilities.clone(),
        );

        let transfer = TransferCore::new(
            config.clone(),
            event_dispatcher.clone(),
            session_store,
            file_picker.clone(),
            device_id.clone(),
            device_name.clone(),
        );

        let download_dir = capabilities.get_download_dir();
        let storage = StorageCore::with_config(
            download_dir,
            &config.received_dir_name,
            config.max_history_count,
        );

        let security = SecurityPolicy::from_config(&config);

        let pairing = PairingManager::new();

        let http_server = Mutex::new(HttpServer::new());

        Self {
            config,
            event_dispatcher,
            discovery,
            transfer,
            storage,
            security,
            pairing,
            http_server,
            file_picker,
            capabilities,
        }
    }

    /// Creates a new LocalSendCore with custom event sender.
    ///
    /// This is useful for mobile adapters (UniFFI) that need to set the event
    /// callback after construction.
    ///
    /// # Arguments
    ///
    /// * `capabilities` - Platform-specific capabilities
    /// * `config` - Core configuration
    /// * `event_sender` - Custom event sender for dispatching events to frontend
    /// * `session_store` - Optional session persistence
    /// * `file_picker` - Optional file picker
    pub fn with_event_sender(
        capabilities: Arc<dyn PlatformCapabilities>,
        config: CoreConfig,
        event_sender: Arc<dyn EventSender>,
        session_store: Option<Arc<dyn SessionStore>>,
        file_picker: Option<Arc<dyn FilePicker>>,
    ) -> Self {
        let event_dispatcher = EventDispatcher::new(event_sender);

        let device_id = capabilities.get_device_id().expect("Failed to get device ID");
        let device_name = capabilities.get_device_name();

        let discovery = DiscoveryCore::new(
            config.clone(),
            event_dispatcher.clone(),
            capabilities.clone(),
        );

        let transfer = TransferCore::new(
            config.clone(),
            event_dispatcher.clone(),
            session_store,
            file_picker.clone(),
            device_id.clone(),
            device_name.clone(),
        );

        let download_dir = capabilities.get_download_dir();
        let storage = StorageCore::with_config(
            download_dir,
            &config.received_dir_name,
            config.max_history_count,
        );

        let security = SecurityPolicy::from_config(&config);

        let pairing = PairingManager::new();

        let http_server = Mutex::new(HttpServer::new());

        Self {
            config,
            event_dispatcher,
            discovery,
            transfer,
            storage,
            security,
            pairing,
            http_server,
            file_picker,
            capabilities,
        }
    }

    /// Returns the discovery module.
    pub fn discovery(&self) -> &DiscoveryCore {
        &self.discovery
    }

    /// Returns the transfer module.
    pub fn transfer(&self) -> &TransferCore {
        &self.transfer
    }

    /// Returns the storage module.
    pub fn storage(&self) -> &StorageCore {
        &self.storage
    }

    /// Accept an incoming transfer request that arrived via the HTTP server.
    pub async fn accept_http_request(
        &self,
        request_id: &str,
    ) -> std::result::Result<(), HttpServerError> {
        self.http_server
            .lock()
            .await
            .accept_request(request_id)
            .await
    }

    /// Reject an incoming transfer request that arrived via the HTTP server.
    pub async fn reject_http_request(
        &self,
        request_id: &str,
        reason: Option<&str>,
    ) -> std::result::Result<(), HttpServerError> {
        self.http_server
            .lock()
            .await
            .reject_request(request_id, reason)
            .await
    }

    /// Returns the security policy.
    pub fn security(&self) -> &SecurityPolicy {
        &self.security
    }

    /// Returns the pairing manager.
    pub fn pairing(&self) -> &PairingManager {
        &self.pairing
    }

    /// Returns the configuration.
    pub fn config(&self) -> &CoreConfig {
        &self.config
    }

    /// Returns the event dispatcher.
    pub fn event_dispatcher(&self) -> &EventDispatcher {
        &self.event_dispatcher
    }

    /// Returns the platform capabilities.
    pub fn capabilities(&self) -> &dyn PlatformCapabilities {
        &*self.capabilities
    }

    /// Picks files using the platform's file picker.
    ///
    /// This method delegates to the injected FilePicker trait implementation.
    ///
    /// # Arguments
    ///
    /// * `options` - File picker configuration (multiple selection, filters)
    ///
    /// # Returns
    ///
    /// A vector of selected files, or an error if no file picker is configured
    /// or the picker fails.
    pub async fn pick_files(&self, options: FilePickerOptions) -> Result<Vec<SelectedFile>> {
        let picker = self.file_picker
            .as_ref()
            .ok_or_else(|| CoreError::Platform("No file picker configured".into()))?;

        picker.pick_files(options).await
    }

    /// Saves a file to a destination using the platform's file picker.
    ///
    /// This delegates to the injected FilePicker trait implementation.
    ///
    /// # Arguments
    ///
    /// * `file` - The file to save (with metadata)
    /// * `dest` - Destination path
    ///
    /// # Returns
    ///
    /// The actual path where the file was saved.
    pub async fn save_file(&self, file: &TransferFile, dest: &Path) -> Result<PathBuf> {
        let picker = self.file_picker
            .as_ref()
            .ok_or_else(|| CoreError::Platform("No file picker configured".into()))?;

        picker.save_file(file, dest).await
    }

    /// Starts the HTTP server for file transfers.
    ///
    /// The HTTP server listens on port 53317 and handles incoming
    /// transfer requests and file uploads.
    ///
    /// # Arguments
    ///
    /// * `file_picker` - Optional file picker for saving received files
    pub async fn start_http_server(
        &self,
        file_picker: Option<Arc<dyn FilePicker>>,
    ) -> std::result::Result<(), HttpServerError> {
        let local_device = self.discovery.get_local_device().await
            .map_err(|e| HttpServerError::InvalidRequest(e.to_string()))?;
        let mut server = self.http_server.lock().await;
        // Pass the SessionManager so the receive side of the HTTP server
        // can persist accept/complete/fail events for the history panel.
        // Without this, accepted transfers never reach the SessionStore and
        // the receive history stays empty across restarts.
        server
            .start(
                local_device,
                file_picker,
                self.event_dispatcher.clone(),
                self.capabilities.clone(),
                Arc::new(self.transfer.session_manager().clone()),
            )
            .await
    }

    /// Stops the HTTP server.
    pub async fn stop_http_server(&self) -> std::result::Result<(), HttpServerError> {
        let mut server = self.http_server.lock().await;
        server.stop().await
    }

    /// Initializes all services.
    ///
    /// This should be called after setting the event sender.
    pub async fn initialize(&self) -> Result<()> {
        // Initialize storage
        self.storage.initialize().await?;

        // Restore sessions if available
        let restored = self.transfer.restore_sessions().await?;
        if !restored.is_empty() {
            tracing::info!("Restored {} sessions", restored.len());
        }

        // Emit started event
        let device_id = self.discovery.get_local_device().await?.id;
        self.event_dispatcher.emit(CoreEvent::CoreStarted { device_id });

        Ok(())
    }

    /// Shuts down all services.
    pub async fn shutdown(&self) -> Result<()> {
        // Note: In a real implementation, discovery would need to be wrapped in Arc<Mutex<>>
        // or have a separate shutdown method. For now, we skip dynamic shutdown.

        // Emit stopped event
        self.event_dispatcher.emit(CoreEvent::CoreStopped);

        Ok(())
    }
}

// Add NopEventSender for initial construction
mod nop_sender {
    use crate::capabilities::EventSender;
    use crate::models::CoreEvent;

    /// No-op event sender for initial construction.
    /// Platform adapters should replace this with a real implementation.
    pub struct NopEventSender;

    impl EventSender for NopEventSender {
        fn send(&self, _event: CoreEvent) {
            // No-op
        }

        fn send_delayed(&self, _event: CoreEvent, _delay_ms: u64) {
            // No-op
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::capabilities::{FileFilter, FilePicker, FilePickerOptions, SelectedFile};
    use std::path::PathBuf;
    use std::sync::Mutex;

    /// Mock FilePicker for testing pick_files flow
    struct MockFilePicker {
        files: Mutex<Vec<SelectedFile>>,
    }

    impl MockFilePicker {
        fn new(files: Vec<SelectedFile>) -> Self {
            Self {
                files: Mutex::new(files),
            }
        }
    }

    #[async_trait::async_trait]
    impl FilePicker for MockFilePicker {
        async fn pick_files(&self, options: FilePickerOptions) -> crate::error::Result<Vec<SelectedFile>> {
            let files = self.files.lock().unwrap();
            // Simulate filter behavior - return all files for test
            let _ = options;
            Ok(files.clone())
        }

        async fn save_file(
            &self,
            _file: &crate::models::TransferFile,
            _dest: &std::path::Path,
        ) -> crate::error::Result<PathBuf> {
            Ok(PathBuf::from("/fake/save/path"))
        }

        async fn read_file_chunk(
            &self,
            _file_id: &str,
            _offset: u64,
            _length: u64,
        ) -> crate::error::Result<Vec<u8>> {
            Ok(vec![0u8; 64])
        }

        async fn save_received_file(
            &self,
            _src_path: &std::path::Path,
            _name: &str,
            _mime_type: &str,
        ) -> crate::error::Result<String> {
            Ok(String::from("/fake/saved/path"))
        }
    }

    /// Mock PlatformCapabilities for testing
    struct MockCapabilities;

    // Required by async_trait for Send bounds
    unsafe impl Send for MockCapabilities {}
    unsafe impl Sync for MockCapabilities {}

    impl PlatformCapabilities for MockCapabilities {
        fn get_download_dir(&self) -> PathBuf {
            PathBuf::from("/tmp/downloads")
        }

        fn get_app_data_dir(&self) -> PathBuf {
            PathBuf::from("/tmp/app_data")
        }

        fn get_device_id(&self) -> crate::error::Result<String> {
            Ok("test-device-id".to_string())
        }

        fn get_device_name(&self) -> String {
            "Test Device".to_string()
        }

        fn get_local_ip(&self) -> crate::error::Result<std::net::IpAddr> {
            Ok("127.0.0.1".parse().unwrap())
        }

        fn get_platform(&self) -> crate::models::Platform {
            crate::models::Platform::Macos
        }
    }

    /// Mock EventSender for testing
    struct MockEventSender {
        events: Mutex<Vec<crate::models::CoreEvent>>,
    }

    impl crate::capabilities::EventSender for MockEventSender {
        fn send(&self, event: crate::models::CoreEvent) {
            self.events.lock().unwrap().push(event);
        }

        fn send_delayed(&self, _event: crate::models::CoreEvent, _delay_ms: u64) {}
    }

    #[tokio::test]
    async fn test_pick_files_with_mock_picker() {
        // Create mock files
        let mock_files = vec![
            SelectedFile {
                id: "file-1".to_string(),
                path: PathBuf::from("/tmp/test1.txt"),
                name: "test1.txt".to_string(),
                size: 1024,
                mime_type: Some("text/plain".to_string()),
            },
            SelectedFile {
                id: "file-2".to_string(),
                path: PathBuf::from("/tmp/test2.txt"),
                name: "test2.txt".to_string(),
                size: 2048,
                mime_type: Some("text/plain".to_string()),
            },
        ];

        let file_picker: Arc<dyn FilePicker> = Arc::new(MockFilePicker::new(mock_files));
        let capabilities: Arc<dyn PlatformCapabilities> = Arc::new(MockCapabilities);
        let event_sender = Arc::new(MockEventSender {
            events: Mutex::new(Vec::new()),
        });

        let core = LocalSendCore::with_event_sender(
            capabilities,
            CoreConfig::default(),
            event_sender,
            None,
            Some(file_picker),
        );

        let options = FilePickerOptions {
            multiple: true,
            filters: vec![],
        };

        let result = core.pick_files(options).await;
        assert!(result.is_ok());

        let files = result.unwrap();
        assert_eq!(files.len(), 2);
        assert_eq!(files[0].name, "test1.txt");
        assert_eq!(files[1].name, "test2.txt");
    }

    #[tokio::test]
    async fn test_pick_files_without_file_picker_returns_error() {
        let capabilities: Arc<dyn PlatformCapabilities> = Arc::new(MockCapabilities);
        let event_sender = Arc::new(MockEventSender {
            events: Mutex::new(Vec::new()),
        });

        // Create core WITHOUT file_picker
        let core = LocalSendCore::with_event_sender(
            capabilities,
            CoreConfig::default(),
            event_sender,
            None,
            None, // No file picker
        );

        let options = FilePickerOptions {
            multiple: true,
            filters: vec![],
        };

        let result = core.pick_files(options).await;
        assert!(result.is_err());

        let err = result.unwrap_err();
        assert!(matches!(err, CoreError::Platform(_)));
    }

    #[tokio::test]
    async fn test_pick_files_with_filters() {
        // Create mock files
        let mock_files = vec![
            SelectedFile {
                id: "file-1".to_string(),
                path: PathBuf::from("/tmp/test1.jpg"),
                name: "test1.jpg".to_string(),
                size: 1024,
                mime_type: Some("image/jpeg".to_string()),
            },
            SelectedFile {
                id: "file-2".to_string(),
                path: PathBuf::from("/tmp/test2.png"),
                name: "test2.png".to_string(),
                size: 2048,
                mime_type: Some("image/png".to_string()),
            },
        ];

        let file_picker: Arc<dyn FilePicker> = Arc::new(MockFilePicker::new(mock_files));
        let capabilities: Arc<dyn PlatformCapabilities> = Arc::new(MockCapabilities);
        let event_sender = Arc::new(MockEventSender {
            events: Mutex::new(Vec::new()),
        });

        let core = LocalSendCore::with_event_sender(
            capabilities,
            CoreConfig::default(),
            event_sender,
            None,
            Some(file_picker),
        );

        let options = FilePickerOptions {
            multiple: true,
            filters: vec![FileFilter {
                name: "Images".to_string(),
                extensions: vec!["jpg".to_string(), "png".to_string()],
            }],
        };

        let result = core.pick_files(options).await;
        assert!(result.is_ok());

        let files = result.unwrap();
        assert_eq!(files.len(), 2);
    }
}
