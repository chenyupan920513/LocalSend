//! Network commands
//!
//! Tauri IPC commands for network and device information

use crate::models::{LocalDevice, Platform};
use std::sync::Arc;
use tauri::State;
use tokio::sync::RwLock;

use localsend_core::LocalSendCore;

/// Get local device information
#[tauri::command]
pub async fn get_device_info(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<LocalDevice, String> {
    let core = state.read().await;
    let device = core.discovery()
        .get_local_device()
        .await
        .map_err(|e| e.to_string())?;

    Ok(LocalDevice {
        id: device.id,
        name: device.name,
        platform: match device.platform {
            localsend_core::models::Platform::Android => Platform::Android,
            localsend_core::models::Platform::Ios => Platform::Ios,
            localsend_core::models::Platform::Macos => Platform::Macos,
            localsend_core::models::Platform::Windows => Platform::Windows,
            localsend_core::models::Platform::Linux => Platform::Macos, // Map Linux to Macos for now
            localsend_core::models::Platform::Web => Platform::Web,
        },
        host: device.host,
        port: device.port,
    })
}

/// Get local IP address
#[tauri::command]
pub async fn get_local_ip(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<String, String> {
    let core = state.read().await;
    core.capabilities()
        .get_local_ip()
        .map(|ip| ip.to_string())
        .map_err(|e| e.to_string())
}

/// Get device name
#[tauri::command]
pub async fn get_device_name(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<String, String> {
    let core = state.read().await;
    Ok(core.capabilities().get_device_name())
}

/// Get platform type
#[tauri::command]
pub async fn get_platform(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<Platform, String> {
    let core = state.read().await;
    let platform = core.capabilities().get_platform();
    let platform = match platform {
        localsend_core::models::Platform::Android => Platform::Android,
        localsend_core::models::Platform::Ios => Platform::Ios,
        localsend_core::models::Platform::Macos => Platform::Macos,
        localsend_core::models::Platform::Windows => Platform::Windows,
        localsend_core::models::Platform::Linux => Platform::Macos, // Map Linux to Macos for now
        localsend_core::models::Platform::Web => Platform::Web,
    };
    Ok(platform)
}
