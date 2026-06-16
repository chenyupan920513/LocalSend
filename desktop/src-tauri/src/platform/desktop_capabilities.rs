//! Desktop Platform Capabilities Implementation
//!
//! Provides platform-specific information for desktop platforms (macOS, Windows, Linux)
//! using Tauri's APIs and standard Rust libraries.

use localsend_core::{PlatformCapabilities, Platform, Result};
use std::net::IpAddr;
use std::path::PathBuf;
use std::fs;
use tauri::{AppHandle, Manager};
use tracing::{debug, warn};

/// Desktop platform capabilities implementation.
///
/// Provides platform-specific functionality for desktop platforms
/// using Tauri's application handle for accessing system APIs.
pub struct DesktopCapabilities {
    app_handle: AppHandle,
    /// Cached device ID for performance
    device_id: std::sync::OnceLock<String>,
}

impl DesktopCapabilities {
    /// Creates a new DesktopCapabilities instance.
    ///
    /// # Arguments
    ///
    /// * `app_handle` - Tauri application handle for accessing system APIs
    pub fn new(app_handle: AppHandle) -> Self {
        Self {
            app_handle,
            device_id: std::sync::OnceLock::new(),
        }
    }

    /// Gets the current platform.
    pub fn get_current_platform(&self) -> Platform {
        #[cfg(target_os = "macos")]
        {
            Platform::Macos
        }

        #[cfg(target_os = "windows")]
        {
            Platform::Windows
        }

        #[cfg(target_os = "linux")]
        {
            Platform::Linux
        }

        #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
        {
            Platform::Macos
        }
    }

    fn get_device_name_impl(&self) -> String {
        hostname::get()
            .map(|h| h.to_string_lossy().to_string())
            .unwrap_or_else(|_| {
                // Fallback to platform-specific default
                match self.get_current_platform() {
                    Platform::Macos => "Mac".to_string(),
                    Platform::Windows => "PC".to_string(),
                    Platform::Linux => "Linux".to_string(),
                    Platform::Android => "Android".to_string(),
                    Platform::Ios => "iOS".to_string(),
                    Platform::Web => "Web".to_string(),
                }
            })
    }

    fn get_local_ip_impl(&self) -> std::result::Result<IpAddr, localsend_core::CoreError> {
        local_ip_address::local_ip()
            .map_err(|e| localsend_core::CoreError::Network(format!("Failed to get local IP: {}", e)))
    }

    /// Generates a device info summary for debugging.
    pub fn get_device_info(&self) -> crate::models::DeviceInfo {
        crate::models::DeviceInfo {
            id: self.get_device_id().unwrap_or_else(|_| "unknown".to_string()),
            name: self.get_device_name(),
            platform: crate::models::Platform::Macos,
            ip: self.get_local_ip().ok().map(|ip| ip.to_string()),
        }
    }
}

/// Platform capabilities trait implementation for localsend-core.
impl PlatformCapabilities for DesktopCapabilities {
    /// Returns the default directory for saving received files.
    fn get_download_dir(&self) -> PathBuf {
        dirs::download_dir()
            .unwrap_or_else(|| std::env::temp_dir())
            .join("LocalSend")
    }

    /// Returns the application data directory.
    fn get_app_data_dir(&self) -> PathBuf {
        self.app_handle
            .path()
            .app_data_dir()
            .unwrap_or_else(|_| std::env::temp_dir().join("localsend"))
    }

    /// Returns a persistent unique identifier for this device.
    fn get_device_id(&self) -> Result<String> {
        // Use cached value if available
        if let Some(id) = self.device_id.get() {
            return Ok(id.clone());
        }

        let app_data_dir = self.get_app_data_dir();
        let device_id_path = app_data_dir.join("device_id");

        // Try to read existing device ID
        if device_id_path.exists() {
            if let Ok(id) = fs::read_to_string(&device_id_path) {
                let id = id.trim().to_string();
                let _ = self.device_id.set(id.clone());
                debug!("Loaded existing device ID: {}", id);
                return Ok(id);
            }
        }

        // Generate new device ID
        let id = uuid::Uuid::new_v4().to_string();

        // Ensure app data directory exists
        if let Err(e) = fs::create_dir_all(&app_data_dir) {
            warn!("Failed to create app data directory: {}", e);
        }

        // Persist the new ID
        if let Err(e) = fs::write(&device_id_path, &id) {
            warn!("Failed to persist device ID: {}", e);
        }

        let _ = self.device_id.set(id.clone());
        debug!("Generated new device ID: {}", id);
        Ok(id)
    }

    /// Returns a human-readable name for this device.
    fn get_device_name(&self) -> String {
        self.get_device_name_impl()
    }

    /// Returns the local IP address of this device.
    fn get_local_ip(&self) -> Result<IpAddr> {
        self.get_local_ip_impl()
    }

    /// Returns the platform type for this device.
    fn get_platform(&self) -> Platform {
        self.get_current_platform()
    }
}

