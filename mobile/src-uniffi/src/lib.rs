// LocalSend UniFFI Binding Layer (proc-macro mode)
// Bridges Rust core (localsend-core) to mobile (Android/iOS) via UniFFI FFI.

mod wrappers;

use std::sync::OnceLock;
use tokio::runtime::Runtime;

/// Process-wide tokio runtime used to execute the core's async I/O on platforms
/// that do not provide one (Android/iOS). The macOS Tauri client uses its own
/// `tauri::async_runtime` and never enters this runtime.
fn rust_runtime() -> &'static Runtime {
    static R: OnceLock<Runtime> = OnceLock::new();
    R.get_or_init(|| Runtime::new().expect("tokio runtime"))
}

// ==================== Callback Interfaces (MUST be before setup_scaffolding!) ====================

#[uniffi::export(callback_interface)]
pub trait PlatformCapabilities: Send + Sync {
    fn get_download_dir(&self) -> String;
    fn get_app_data_dir(&self) -> String;
    fn get_device_id(&self) -> String;
    fn get_device_name(&self) -> String;
    fn get_local_ip(&self) -> String;
    fn get_platform(&self) -> String;
}

#[uniffi::export(callback_interface)]
pub trait EventCallback: Send + Sync {
    fn on_event(&self, event_json: String);
}

#[uniffi::export(callback_interface)]
pub trait FilePicker: Send + Sync {
    fn pick_files(
        &self,
        options: wrappers::models::FilePickerOptionsInfo,
    ) -> Result<Vec<wrappers::models::SelectedFileInfo>, wrappers::errors::CoreError>;
    fn save_file(
        &self,
        file_path: String,
        dest: String,
    ) -> Result<bool, wrappers::errors::CoreError>;
    fn read_file_chunk(
        &self,
        file_id: String,
        offset: u64,
        length: u64,
    ) -> Result<Vec<u8>, wrappers::errors::CoreError>;
    fn save_received_file(
        &self,
        src_path: String,
        name: String,
        mime_type: String,
    ) -> Result<String, wrappers::errors::CoreError>;
}

#[uniffi::export(callback_interface)]
pub trait SessionStore: Send + Sync {
    fn save_session(&self, session_id: String, session_data: String);
    fn load_session(
        &self,
        session_id: String,
    ) -> Result<Option<String>, wrappers::errors::CoreError>;
    fn list_sessions(&self) -> Result<Vec<String>, wrappers::errors::CoreError>;
    fn delete_session(&self, session_id: String);
    fn save_checkpoint(&self, session_id: String, checkpoint_json: String);
    fn load_checkpoint(
        &self,
        session_id: String,
    ) -> Result<Option<String>, wrappers::errors::CoreError>;
}

// ==================== Other Object types (must be in lib.rs scope for FfiConverterArc) ====================

pub use wrappers::core::LocalSendCore;
pub use wrappers::discovery::DiscoveryCore;
pub use wrappers::transfer::TransferCore;

// ==================== Other re-exports ====================

pub use wrappers::errors::{CoreError, HttpServerError};
pub use wrappers::models::{
    CoreConfigInfo, FilePickerOptionsInfo, LocalDeviceInfo, PeerDeviceInfo,
    SelectedFileInfo, TransferFileInfo, TransferSessionInfo,
};

use ::lscore as core_impl;

/// Returns the core version
#[uniffi::export]
pub fn get_core_version() -> Vec<String> {
    core_impl::get_core_version()
}

/// Returns the default CoreConfig as a CoreConfigInfo.
/// Mobile clients use this as a baseline and overlay user-provided fields.
#[uniffi::export]
pub fn get_default_config() -> wrappers::models::CoreConfigInfo {
    core_impl::CoreConfig::default().into()
}

// ==================== setup_scaffolding! MUST be LAST ====================
// This must come AFTER all #[uniffi::export] declarations
// so the macro can collect them all.
uniffi::setup_scaffolding!();
