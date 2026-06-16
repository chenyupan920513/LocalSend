//! Transfer commands
//!
//! Tauri IPC commands for file transfer functionality
//!
//! CRITICAL: `accept_request` / `reject_request` MUST go through
//! `core.accept_http_request` / `core.reject_http_request`. The
//! `core.transfer().accept_request` / `.reject_request` methods only mutate
//! `TransferCore` state and emit a `RequestAccepted` / `RequestRejected` event
//! — they do NOT unblock the HTTP server's `response_tx`, so the sender's
//! `/api/send` would still hang even after the user clicks Accept in the UI.
//! The HTTP-server-level methods (`core/src/lib.rs:274, 286`) resolve the
//! oneshot channel that `send_handler` is awaiting.

use crate::models::{PeerDevice, Platform, TransferFile, TransferSession, TransferStatus, TransferDirection};
use std::sync::Arc;
use tauri::State;
use tokio::sync::RwLock;

use localsend_core::LocalSendCore;
use localsend_core::models::PeerDevice as CorePeerDevice;
use localsend_core::models::TransferFile as CoreTransferFile;
use localsend_core::models::Platform as CorePlatform;

/// Convert tauri PeerDevice to core PeerDevice
fn to_core_peer(peer: PeerDevice) -> CorePeerDevice {
    CorePeerDevice {
        id: peer.id,
        name: peer.name,
        platform: match peer.platform {
            Platform::Android => CorePlatform::Android,
            Platform::Ios => CorePlatform::Ios,
            Platform::Macos => CorePlatform::Macos,
            Platform::Windows => CorePlatform::Windows,
            Platform::Web => CorePlatform::Web,
        },
        host: peer.host,
        port: peer.port,
        last_seen: peer.last_seen,
    }
}

/// Convert tauri TransferFile to core TransferFile
fn to_core_file(file: TransferFile) -> CoreTransferFile {
    CoreTransferFile {
        id: file.id,
        name: file.name,
        size: file.size,
        mime_type: file.mime_type,
        path: file.path,
        data: file.data,
        checksum: None,
    }
}

/// Convert core TransferSession to tauri TransferSession
fn from_core_session(session: localsend_core::models::TransferSession) -> TransferSession {
    TransferSession {
        id: session.id,
        files: session.files.into_iter().map(|f| TransferFile {
            id: f.id,
            name: f.name,
            size: f.size,
            mime_type: f.mime_type,
            path: f.path,
            data: f.data,
        }).collect(),
        total_size: session.total_size,
        transferred_size: session.transferred_size,
        status: match session.status {
            localsend_core::models::TransferStatus::Pending => TransferStatus::Pending,
            localsend_core::models::TransferStatus::InProgress => TransferStatus::InProgress,
            localsend_core::models::TransferStatus::Completed => TransferStatus::Completed,
            localsend_core::models::TransferStatus::Failed => TransferStatus::Failed,
            localsend_core::models::TransferStatus::Cancelled => TransferStatus::Cancelled,
        },
        direction: match session.direction {
            localsend_core::models::TransferDirection::Send => TransferDirection::Send,
            localsend_core::models::TransferDirection::Receive => TransferDirection::Receive,
        },
        peer: PeerDevice {
            id: session.peer.id,
            name: session.peer.name,
            platform: match session.peer.platform {
                CorePlatform::Android => Platform::Android,
                CorePlatform::Ios => Platform::Ios,
                CorePlatform::Macos => Platform::Macos,
                CorePlatform::Windows => Platform::Windows,
                CorePlatform::Linux => Platform::Macos, // Map Linux to Macos for now
                CorePlatform::Web => Platform::Web,
            },
            host: session.peer.host,
            port: session.peer.port,
            last_seen: session.peer.last_seen,
        },
        created_at: session.created_at,
        error: session.error,
    }
}

/// Send files to a peer
#[tauri::command]
pub async fn send_files(
    peer: PeerDevice,
    files: Vec<TransferFile>,
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<String, String> {
    let core = state.read().await;
    let core_peer = to_core_peer(peer);
    let core_files: Vec<CoreTransferFile> = files.into_iter().map(to_core_file).collect();

    core.transfer()
        .send_files(core_peer, core_files)
        .await
        .map_err(|e| e.to_string())
}

/// Cancel an ongoing transfer
#[tauri::command]
pub async fn cancel_transfer(
    session_id: String,
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<(), String> {
    let core = state.read().await;
    core.transfer()
        .cancel(&session_id)
        .await
        .map_err(|e| e.to_string())
}

/// Get all transfer sessions
#[tauri::command]
pub async fn get_sessions(
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<Vec<TransferSession>, String> {
    let core = state.read().await;
    let sessions = core.transfer().get_all_sessions().await;
    Ok(sessions.into_iter().map(from_core_session).collect())
}

/// Get a specific transfer session
#[tauri::command]
pub async fn get_session(
    session_id: String,
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<Option<TransferSession>, String> {
    let core = state.read().await;
    let session = core.transfer().get_session(&session_id).await;
    Ok(session.map(from_core_session))
}

/// Accept an incoming transfer request
#[tauri::command]
pub async fn accept_request(
    request_id: String,
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<(), String> {
    let core = state.read().await;
    core.accept_http_request(&request_id)
        .await
        .map_err(|e| e.to_string())
}

/// Reject an incoming transfer request
#[tauri::command]
pub async fn reject_request(
    request_id: String,
    reason: Option<String>,
    state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<(), String> {
    let core = state.read().await;
    core.reject_http_request(&request_id, reason.as_deref())
        .await
        .map_err(|e| e.to_string())
}

/// Simulate an incoming request (for testing)
#[tauri::command]
pub async fn simulate_incoming_request(
    _peer: PeerDevice,
    _files: Vec<TransferFile>,
    _state: State<'_, Arc<RwLock<LocalSendCore>>>,
) -> Result<(), String> {
    // Note: The real core doesn't support simulating incoming requests directly
    // This would need to be implemented via a test helper or HTTP server mock
    tracing::warn!("simulate_incoming_request not implemented with real core");
    Ok(())
}
