//! Discovery commands
//!
//! Tauri IPC commands for device discovery functionality

use crate::models::{PeerDevice, Platform};
use std::sync::Arc;
use tauri::State;
use tokio::sync::RwLock;

use localsend_core::LocalSendCore;

/// Start device discovery service
#[tauri::command]
pub async fn start_discovery(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<(), String> {
    let core = state.read().await;
    core.discovery()
        .start()
        .await
        .map_err(|e| format!("Failed to start discovery: {}", e))
}

/// Stop device discovery service
#[tauri::command]
pub async fn stop_discovery(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<(), String> {
    let core = state.read().await;
    core.discovery()
        .stop()
        .await
        .map_err(|e| format!("Failed to stop discovery: {}", e))
}

/// Get all discovered peer devices
#[tauri::command]
pub async fn get_peers(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<Vec<PeerDevice>, String> {
    let core = state.read().await;
    let core_peers = core.discovery().get_peers().await;

    // Convert core PeerDevice to tauri PeerDevice
    let peers: Vec<PeerDevice> = core_peers
        .into_iter()
        .map(|p| PeerDevice {
            id: p.id,
            name: p.name,
            platform: match p.platform {
                localsend_core::models::Platform::Android => Platform::Android,
                localsend_core::models::Platform::Ios => Platform::Ios,
                localsend_core::models::Platform::Macos => Platform::Macos,
                localsend_core::models::Platform::Windows => Platform::Windows,
                localsend_core::models::Platform::Linux => Platform::Macos, // Map Linux to Macos for now
                localsend_core::models::Platform::Web => Platform::Web,
            },
            host: p.host,
            port: p.port,
            last_seen: p.last_seen,
        })
        .collect();

    Ok(peers)
}

/// Check if discovery is running
#[tauri::command]
pub async fn is_discovery_running(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<bool, String> {
    let core = state.read().await;
    Ok(core.discovery().is_running())
}

/// Add a mock peer for testing (only available in development)
#[tauri::command]
pub async fn add_mock_peer(
    name: String,
    platform: Platform,
    host: String,
    _state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<PeerDevice, String> {
    // Note: The real core doesn't support mock peers directly
    // This would need to be implemented via a test helper
    tracing::warn!("add_mock_peer not implemented with real core");

    let peer = PeerDevice {
        id: uuid::Uuid::new_v4().to_string(),
        name,
        platform,
        host,
        port: 53317,
        last_seen: chrono::Utc::now().timestamp(),
    };

    Ok(peer)
}

/// Remove a mock peer
#[tauri::command]
pub async fn remove_mock_peer(
    _peer_id: String,
    _state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<(), String> {
    // Note: The real core doesn't support mock peers directly
    tracing::warn!("remove_mock_peer not implemented with real core");
    Ok(())
}
