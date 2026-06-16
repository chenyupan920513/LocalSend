// PlatformCapabilities adapter
// Trait definition is in lib.rs (for FfiConverterArc generation)

use std::path::PathBuf;
use std::sync::Arc;

use ::lscore as core_impl;
use crate::PlatformCapabilities;

/// Adapter: wraps mobile callback and implements core trait
pub struct PlatformCapsAdapterImpl {
    pub inner: Arc<dyn PlatformCapabilities>,
}

impl core_impl::PlatformCapabilities for PlatformCapsAdapterImpl {
    fn get_download_dir(&self) -> PathBuf {
        PathBuf::from(self.inner.get_download_dir())
    }
    fn get_app_data_dir(&self) -> PathBuf {
        PathBuf::from(self.inner.get_app_data_dir())
    }
    fn get_device_id(&self) -> core_impl::Result<String> {
        Ok(self.inner.get_device_id())
    }
    fn get_device_name(&self) -> String {
        self.inner.get_device_name()
    }
    fn get_local_ip(&self) -> core_impl::Result<std::net::IpAddr> {
        self.inner.get_local_ip().parse()
            .map_err(|e| core_impl::CoreError::Platform(format!("Invalid IP: {}", e)))
    }
    fn get_platform(&self) -> core_impl::Platform {
        match self.inner.get_platform().to_lowercase().as_str() {
            "android" => core_impl::Platform::Android,
            "ios" => core_impl::Platform::Ios,
            "macos" => core_impl::Platform::Macos,
            "windows" => core_impl::Platform::Windows,
            "linux" => core_impl::Platform::Linux,
            "web" => core_impl::Platform::Web,
            _ => core_impl::Platform::Android,
        }
    }
}
