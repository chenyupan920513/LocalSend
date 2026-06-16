//! Mock Core for frontend development
//!
//! Simulates the Rust core functionality for development and testing purposes.
//! This allows frontend development without needing the actual localsend-core crate.

use crate::models::{
    FrontendEvent, IncomingTransferRequest, LocalDevice, PeerDevice, Platform,
    ReceivedFile, TransferDirection, TransferFile, TransferSession, TransferStatus,
};
use std::collections::HashMap;
use std::net::IpAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Runtime};
use tokio::sync::{broadcast, Mutex, RwLock};
use tracing::{debug, info, warn};

/// Core configuration
#[derive(Debug, Clone)]
pub struct CoreConfig {
    pub discovery_port: u16,
    pub http_port: u16,
    pub broadcast_interval_secs: u64,
    pub peer_timeout_secs: i64,
}

impl Default for CoreConfig {
    fn default() -> Self {
        Self {
            discovery_port: 53318,
            http_port: 53317,
            broadcast_interval_secs: 5,
            peer_timeout_secs: 15,
        }
    }
}

/// Mock LocalSend Core
///
/// Provides a mock implementation of the core functionality for development.
/// Simulates device discovery, file transfer, and event emission.
pub struct MockLocalSendCore {
    config: CoreConfig,
    device: LocalDevice,
    peers: Arc<RwLock<HashMap<String, PeerDevice>>>,
    sessions: Arc<RwLock<HashMap<String, TransferSession>>>,
    pending_requests: Arc<RwLock<HashMap<String, IncomingTransferRequest>>>,
    received_files: Arc<Mutex<Vec<ReceivedFile>>>,
    event_tx: broadcast::Sender<CoreEvent>,
    discovery_running: Arc<AtomicBool>,
    transfer_speed: AtomicU64, // bytes per second for simulation
}

/// Internal core events
#[derive(Debug, Clone)]
pub enum CoreEvent {
    PeerDiscovered(PeerDevice),
    PeerLost(String),
    IncomingRequest(IncomingTransferRequest),
    TransferProgress {
        session_id: String,
        transferred: u64,
        total: u64,
    },
    TransferCompleted(String),
    TransferFailed {
        session_id: String,
        error: String,
    },
}

impl MockLocalSendCore {
    /// Create a new mock core instance
    pub fn new(config: CoreConfig) -> Self {
        let (event_tx, _) = broadcast::channel(100);

        // Create a simulated local device
        let device = LocalDevice::new(
            uuid::Uuid::new_v4().to_string(),
            hostname::get()
                .map(|h| h.to_string_lossy().to_string())
                .unwrap_or_else(|_| "Mock Device".to_string()),
            Platform::Macos,
            "127.0.0.1".to_string(),
            config.http_port,
        );

        Self {
            config,
            device,
            peers: Arc::new(RwLock::new(HashMap::new())),
            sessions: Arc::new(RwLock::new(HashMap::new())),
            pending_requests: Arc::new(RwLock::new(HashMap::new())),
            received_files: Arc::new(Mutex::new(Vec::new())),
            event_tx,
            discovery_running: Arc::new(AtomicBool::new(false)),
            transfer_speed: AtomicU64::new(1024 * 1024), // 1 MB/s default
        }
    }

    /// Create with a specific device
    pub fn with_device(config: CoreConfig, device: LocalDevice) -> Self {
        let (event_tx, _) = broadcast::channel(100);
        Self {
            config,
            device,
            peers: Arc::new(RwLock::new(HashMap::new())),
            sessions: Arc::new(RwLock::new(HashMap::new())),
            pending_requests: Arc::new(RwLock::new(HashMap::new())),
            received_files: Arc::new(Mutex::new(Vec::new())),
            event_tx,
            discovery_running: Arc::new(AtomicBool::new(false)),
            transfer_speed: AtomicU64::new(1024 * 1024),
        }
    }

    // =========================================================================
    // Discovery API
    // =========================================================================

    /// Start discovery service (mock: simulates finding peers)
    pub async fn start_discovery(&self) -> Result<(), String> {
        if self.discovery_running.swap(true, Ordering::SeqCst) {
            return Err("Discovery already running".to_string());
        }

        info!("Mock discovery started");

        // In mock mode, we simulate finding peers periodically
        let peers = self.peers.clone();
        let event_tx = self.event_tx.clone();
        let running = self.discovery_running.clone();
        let local_device_id = self.device.id.clone();

        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(5));

            while running.load(Ordering::SeqCst) {
                interval.tick().await;

                // Simulate discovering mock peers
                // In real implementation, this would be UDP broadcast
                debug!("Mock discovery tick");
            }
        });

        Ok(())
    }

    /// Stop discovery service
    pub async fn stop_discovery(&self) -> Result<(), String> {
        if !self.discovery_running.swap(false, Ordering::SeqCst) {
            return Err("Discovery not running".to_string());
        }

        info!("Mock discovery stopped");
        Ok(())
    }

    /// Check if discovery is running
    pub fn is_discovery_running(&self) -> bool {
        self.discovery_running.load(Ordering::SeqCst)
    }

    /// Get all discovered peers
    pub async fn get_peers(&self) -> Vec<PeerDevice> {
        self.peers.read().await.values().cloned().collect()
    }

    /// Add a mock peer (for testing)
    pub async fn add_mock_peer(&self, peer: PeerDevice) {
        let mut peers = self.peers.write().await;
        let is_new = !peers.contains_key(&peer.id);
        peers.insert(peer.id.clone(), peer.clone());

        if is_new {
            let _ = self.event_tx.send(CoreEvent::PeerDiscovered(peer));
        }
    }

    /// Remove a mock peer
    pub async fn remove_mock_peer(&self, peer_id: &str) {
        let mut peers = self.peers.write().await;
        if peers.remove(peer_id).is_some() {
            let _ = self.event_tx.send(CoreEvent::PeerLost(peer_id.to_string()));
        }
    }

    // =========================================================================
    // Transfer API
    // =========================================================================

    /// Send files to a peer (mock: simulates transfer)
    pub async fn send_files(
        &self,
        peer: PeerDevice,
        files: Vec<TransferFile>,
    ) -> Result<String, String> {
        let session_id = uuid::Uuid::new_v4().to_string();
        let total_size: u64 = files.iter().map(|f| f.size).sum();

        // Create session
        let session = TransferSession {
            id: session_id.clone(),
            files: files.clone(),
            total_size,
            transferred_size: 0,
            status: TransferStatus::Pending,
            direction: TransferDirection::Send,
            peer: peer.clone(),
            created_at: chrono::Utc::now().timestamp(),
            error: None,
        };

        self.sessions.write().await.insert(session_id.clone(), session);

        // Simulate transfer progress
        let sessions = self.sessions.clone();
        let event_tx = self.event_tx.clone();
        let speed = self.transfer_speed.load(Ordering::Relaxed);

        tokio::spawn(async move {
            // Simulate negotiation delay
            tokio::time::sleep(Duration::from_millis(500)).await;

            // Update to in progress
            if let Some(s) = sessions.write().await.get_mut(&session_id) {
                s.status = TransferStatus::InProgress;
            }

            let mut transferred = 0u64;
            let chunk_size = speed / 10; // Update 10 times per second

            while transferred < total_size {
                tokio::time::sleep(Duration::from_millis(100)).await;

                transferred = (transferred + chunk_size).min(total_size);

                // Update session
                if let Some(s) = sessions.write().await.get_mut(&session_id) {
                    s.transferred_size = transferred;
                }

                // Emit progress event
                let _ = event_tx.send(CoreEvent::TransferProgress {
                    session_id: session_id.clone(),
                    transferred,
                    total: total_size,
                });
            }

            // Complete
            if let Some(s) = sessions.write().await.get_mut(&session_id) {
                s.status = TransferStatus::Completed;
            }

            let _ = event_tx.send(CoreEvent::TransferCompleted(session_id.clone()));
        });

        Ok(session_id)
    }

    /// Cancel a transfer
    pub async fn cancel_transfer(&self, session_id: &str) -> Result<(), String> {
        let mut sessions = self.sessions.write().await;

        if let Some(session) = sessions.get_mut(session_id) {
            session.status = TransferStatus::Cancelled;
            info!("Transfer cancelled: {}", session_id);
            Ok(())
        } else {
            Err(format!("Session not found: {}", session_id))
        }
    }

    /// Get all sessions
    pub async fn get_sessions(&self) -> Vec<TransferSession> {
        self.sessions.read().await.values().cloned().collect()
    }

    /// Get a specific session
    pub async fn get_session(&self, session_id: &str) -> Option<TransferSession> {
        self.sessions.read().await.get(session_id).cloned()
    }

    // =========================================================================
    // Receive API
    // =========================================================================

    /// Accept an incoming request
    pub async fn accept_request(&self, request_id: &str) -> Result<(), String> {
        let mut pending = self.pending_requests.write().await;

        if let Some(request) = pending.remove(request_id) {
            // Create a session for receiving
            let session = TransferSession {
                id: request.session_id.clone(),
                files: request.files.clone(),
                total_size: request.total_size,
                transferred_size: 0,
                status: TransferStatus::InProgress,
                direction: TransferDirection::Receive,
                peer: request.peer.clone(),
                created_at: chrono::Utc::now().timestamp(),
                error: None,
            };

            self.sessions.write().await.insert(request.session_id.clone(), session.clone());

            // Simulate receiving
            let sessions = self.sessions.clone();
            let event_tx = self.event_tx.clone();
            let received_files = self.received_files.clone();
            let total_size = request.total_size;
            let files = request.files;
            let peer_id = request.peer.id;

            tokio::spawn(async move {
                let speed = 1024 * 1024; // 1 MB/s
                let mut transferred = 0u64;
                let chunk_size = speed / 10;

                while transferred < total_size {
                    tokio::time::sleep(Duration::from_millis(100)).await;

                    transferred = (transferred + chunk_size).min(total_size);

                    if let Some(s) = sessions.write().await.get_mut(&session.id) {
                        s.transferred_size = transferred;
                    }

                    let _ = event_tx.send(CoreEvent::TransferProgress {
                        session_id: session.id.clone(),
                        transferred,
                        total: total_size,
                    });
                }

                // Save mock received files
                let mut saved_files = received_files.lock().await;
                for file in files {
                    saved_files.push(ReceivedFile {
                        id: uuid::Uuid::new_v4().to_string(),
                        name: file.name,
                        size: file.size,
                        path: format!("/tmp/localsend/{}", file.name),
                        received_at: chrono::Utc::now().timestamp(),
                        from_peer: peer_id.clone(),
                    });
                }

                // Complete
                if let Some(s) = sessions.write().await.get_mut(&session.id) {
                    s.status = TransferStatus::Completed;
                }

                let _ = event_tx.send(CoreEvent::TransferCompleted(session.id));
            });

            Ok(())
        } else {
            Err(format!("Request not found: {}", request_id))
        }
    }

    /// Reject an incoming request
    pub async fn reject_request(&self, request_id: &str, reason: Option<String>) -> Result<(), String> {
        let mut pending = self.pending_requests.write().await;

        if pending.remove(request_id).is_some() {
            info!("Request rejected: {} ({:?})", request_id, reason);
            Ok(())
        } else {
            Err(format!("Request not found: {}", request_id))
        }
    }

    /// Simulate an incoming request (for testing)
    pub async fn simulate_incoming_request(&self, peer: PeerDevice, files: Vec<TransferFile>) {
        let request_id = uuid::Uuid::new_v4().to_string();
        let total_size: u64 = files.iter().map(|f| f.size).sum();

        let request = IncomingTransferRequest {
            session_id: request_id.clone(),
            peer,
            files,
            total_size,
            created_at: chrono::Utc::now().timestamp(),
        };

        self.pending_requests.write().await.insert(request_id.clone(), request.clone());
        let _ = self.event_tx.send(CoreEvent::IncomingRequest(request));
    }

    // =========================================================================
    // Storage API
    // =========================================================================

    /// Get received files
    pub async fn get_received_files(&self) -> Vec<ReceivedFile> {
        self.received_files.lock().await.clone()
    }

    /// Clear received files history
    pub async fn clear_received_files(&self) {
        self.received_files.lock().await.clear();
    }

    // =========================================================================
    // Device Info
    // =========================================================================

    /// Get local device info
    pub fn get_device(&self) -> &LocalDevice {
        &self.device
    }

    /// Set simulated transfer speed (bytes per second)
    pub fn set_transfer_speed(&self, speed: u64) {
        self.transfer_speed.store(speed, Ordering::Relaxed);
    }

    // =========================================================================
    // Event System
    // =========================================================================

    /// Subscribe to core events
    pub fn subscribe(&self) -> broadcast::Receiver<CoreEvent> {
        self.event_tx.subscribe()
    }
}

/// Event sender that forwards core events to Tauri frontend
pub struct TauriEventSender<R: Runtime> {
    app_handle: AppHandle<R>,
}

impl<R: Runtime> TauriEventSender<R> {
    pub fn new(app_handle: AppHandle<R>) -> Self {
        Self { app_handle }
    }

    /// Send a core event to the frontend
    pub fn send(&self, event: CoreEvent) {
        let frontend_event = match event {
            CoreEvent::PeerDiscovered(peer) => FrontendEvent::PeerDiscovered { peer },
            CoreEvent::PeerLost(peer_id) => FrontendEvent::PeerLost { peer_id },
            CoreEvent::IncomingRequest(request) => FrontendEvent::IncomingRequest { request },
            CoreEvent::TransferProgress { session_id, transferred, total } => {
                FrontendEvent::TransferProgress {
                    session_id,
                    transferred,
                    total,
                }
            }
            CoreEvent::TransferCompleted(session_id) => FrontendEvent::TransferComplete { session_id },
            CoreEvent::TransferFailed { session_id, error } => FrontendEvent::TransferFailed {
                session_id,
                error,
            },
        };

        // Determine event name
        let event_name = match &frontend_event {
            FrontendEvent::PeerDiscovered { .. } => "peer-discovered",
            FrontendEvent::PeerLost { .. } => "peer-lost",
            FrontendEvent::IncomingRequest { .. } => "incoming-request",
            FrontendEvent::TransferProgress { .. } => "transfer-progress",
            FrontendEvent::TransferComplete { .. } => "transfer-complete",
            FrontendEvent::TransferFailed { .. } => "transfer-failed",
        };

        if let Err(e) = self.app_handle.emit(event_name, &frontend_event) {
            warn!("Failed to emit event {}: {}", event_name, e);
        }
    }
}

impl<R: Runtime> Clone for TauriEventSender<R> {
    fn clone(&self) -> Self {
        Self {
            app_handle: self.app_handle.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_mock_core_creation() {
        let core = MockLocalSendCore::new(CoreConfig::default());
        assert!(!core.is_discovery_running());
    }

    #[tokio::test]
    async fn test_discovery_start_stop() {
        let core = MockLocalSendCore::new(CoreConfig::default());

        core.start_discovery().await.unwrap();
        assert!(core.is_discovery_running());

        core.stop_discovery().await.unwrap();
        assert!(!core.is_discovery_running());
    }

    #[tokio::test]
    async fn test_add_mock_peer() {
        let core = MockLocalSendCore::new(CoreConfig::default());

        let peer = PeerDevice {
            id: "test-peer".to_string(),
            name: "Test Peer".to_string(),
            platform: Platform::Macos,
            host: "192.168.1.100".to_string(),
            port: 53317,
            last_seen: chrono::Utc::now().timestamp(),
        };

        core.add_mock_peer(peer.clone()).await;

        let peers = core.get_peers().await;
        assert_eq!(peers.len(), 1);
        assert_eq!(peers[0].id, "test-peer");
    }

    #[tokio::test]
    async fn test_send_files() {
        let core = MockLocalSendCore::new(CoreConfig::default());

        let peer = PeerDevice {
            id: "test-peer".to_string(),
            name: "Test Peer".to_string(),
            platform: Platform::Macos,
            host: "192.168.1.100".to_string(),
            port: 53317,
            last_seen: chrono::Utc::now().timestamp(),
        };

        let files = vec![TransferFile {
            id: "file-1".to_string(),
            name: "test.txt".to_string(),
            size: 1024,
            mime_type: "text/plain".to_string(),
            path: Some("/tmp/test.txt".to_string()),
            data: None,
        }];

        let session_id = core.send_files(peer, files).await.unwrap();
        assert!(!session_id.is_empty());

        let sessions = core.get_sessions().await;
        assert_eq!(sessions.len(), 1);
    }
}
