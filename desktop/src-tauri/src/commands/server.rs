//! Server commands
//!
//! Tauri IPC commands for HTTP server management

use std::sync::Arc;
use tauri::State;
use tokio::sync::RwLock;

use localsend_core::LocalSendCore;

/// Start the HTTP server for receiving files
#[tauri::command]
pub async fn start_server(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<(), String> {
    // Note: The real core doesn't have a separate HTTP server start/stop
    // The HTTP server is typically managed by the platform adapter
    // For now, we just ensure discovery is running
    let is_running = {
        let core = state.read().await;
        core.discovery().is_running()
    };
    if !is_running {
        let core = state.write().await;
        core.discovery()
            .start()
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Stop the HTTP server
#[tauri::command]
pub async fn stop_server(
    _state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<(), String> {
    // Note: The real core doesn't have a separate HTTP server stop
    tracing::info!("Server stop requested (handled by discovery lifecycle)");
    Ok(())
}

/// Check if server is running
#[tauri::command]
pub async fn is_server_running(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<bool, String> {
    let core = state.read().await;
    // For now, use discovery running state as proxy
    Ok(core.discovery().is_running())
}
