//! Platform Capabilities Trait
//!
//! Defines basic platform-specific capabilities required by the core.

use std::net::IpAddr;
use std::path::PathBuf;
use crate::error::Result;
use crate::models::Platform;

/// Platform basic capabilities interface.
///
/// This trait provides essential platform information and must be implemented
/// by platform adapters (Tauri for desktop, UniFFI for mobile).
///
/// # Thread Safety
///
/// All implementations must be `Send + Sync` to allow sharing across async tasks.
///
/// # Example Implementation (Desktop)
///
/// ```rust,ignore
/// use localsend_core::PlatformCapabilities;
/// use std::path::PathBuf;
/// use std::net::IpAddr;
///
/// pub struct DesktopCapabilities {
///     app_handle: tauri::AppHandle,
/// }
///
/// impl PlatformCapabilities for DesktopCapabilities {
///     fn get_download_dir(&self) -> PathBuf {
///         dirs::download_dir()
///             .unwrap_or_else(|| std::env::temp_dir())
///             .join("LocalSend")
///     }
///
///     fn get_device_name(&self) -> String {
///         hostname::get()
///             .map(|h| h.to_string_lossy().to_string())
///             .unwrap_or_else(|_| "Desktop".to_string())
///     }
///
///     // ... other methods
/// }
/// ```
pub trait PlatformCapabilities: Send + Sync {
    /// Returns the default directory for saving received files.
    ///
    /// # Platform-specific behavior
    ///
    /// - **Desktop**: Typically `~/Downloads/LocalSend/`
    /// - **Android**: External storage Downloads directory
    /// - **iOS**: App's Documents directory
    fn get_download_dir(&self) -> PathBuf;

    /// Returns the application data directory for storing config and cache.
    ///
    /// # Platform-specific behavior
    ///
    /// - **Desktop**: Platform-specific app data directory
    /// - **Mobile**: App's sandbox Documents directory
    fn get_app_data_dir(&self) -> PathBuf;

    /// Returns a persistent unique identifier for this device.
    ///
    /// The ID should be generated once and persisted across app restarts.
    /// It is used to identify this device to other peers.
    ///
    /// # Persistence
    ///
    /// Implementations should store this ID in `get_app_data_dir()/device_id`.
    ///
    /// # Errors
    ///
    /// Returns an error if the ID cannot be generated or persisted.
    fn get_device_id(&self) -> Result<String>;

    /// Returns a human-readable name for this device.
    ///
    /// # Platform-specific behavior
    ///
    /// - **Desktop**: Hostname
    /// - **Mobile**: Device name from system settings
    fn get_device_name(&self) -> String;

    /// Returns the local IP address of this device.
    ///
    /// This is used for device discovery and direct file transfer.
    ///
    /// # Errors
    ///
    /// Returns an error if no network interface is available.
    fn get_local_ip(&self) -> Result<IpAddr>;

    /// Returns the platform type for this device.
    fn get_platform(&self) -> Platform;
}
