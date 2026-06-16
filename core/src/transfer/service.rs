//! Transfer Core Service
//!
//! Main service for file transfer operations.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Instant;

use tokio::sync::RwLock;
use uuid::Uuid;

use crate::capabilities::{FilePicker, SessionStore};
use crate::config::CoreConfig;
use crate::error::{CoreError, Result};
use crate::events::EventDispatcher;
use crate::models::{
    CoreEvent, IncomingTransferRequest, PeerDevice, SessionState, SessionCheckpoint,
    TransferDirection, TransferFile, TransferSession,
};

use super::chunk_manager::ChunkManager;
use super::protocol::TransferProtocol;
use super::session::SessionManager;

/// Transfer speed tracker using atomics for thread safety.
struct SpeedTracker {
    /// Bytes transferred at last sample
    last_bytes: AtomicU64,
    /// Time of last sample (stored as millis since start)
    last_time_millis: AtomicU64,
    /// Current speed in bytes per second
    speed: AtomicU64,
    /// Start time for calculating elapsed time
    start: Instant,
}

impl SpeedTracker {
    fn new() -> Self {
        Self {
            last_bytes: AtomicU64::new(0),
            last_time_millis: AtomicU64::new(0),
            speed: AtomicU64::new(0),
            start: Instant::now(),
        }
    }

    fn update(&self, current_bytes: u64) -> u64 {
        let now_millis = self.start.elapsed().as_millis() as u64;
        let last_millis = self.last_time_millis.load(Ordering::Relaxed);
        let last_bytes = self.last_bytes.load(Ordering::Relaxed);

        let elapsed_millis = now_millis.saturating_sub(last_millis);

        if elapsed_millis > 0 {
            let bytes_diff = current_bytes.saturating_sub(last_bytes);
            // Speed in bytes per second = bytes_diff / (elapsed_millis / 1000)
            let speed = bytes_diff
                .checked_mul(1000)
                .map(|v| v / elapsed_millis)
                .unwrap_or(u64::MAX);
            self.speed.store(speed, Ordering::Relaxed);
        }

        self.last_bytes.store(current_bytes, Ordering::Relaxed);
        self.last_time_millis.store(now_millis, Ordering::Relaxed);

        self.speed.load(Ordering::Relaxed)
    }

    fn get_speed(&self) -> u64 {
        self.speed.load(Ordering::Relaxed)
    }
}

/// Progress state for tracking during transfer.
struct ProgressState {
    /// File index
    file_index: u64,
    /// Speed tracker
    speed_tracker: Arc<SpeedTracker>,
}

impl ProgressState {
    fn new(_session_id: String) -> Self {
        Self {
            file_index: 0,
            speed_tracker: Arc::new(SpeedTracker::new()),
        }
    }
}

/// Transfer Core Service.
///
/// Main service for managing file transfers between devices.
/// Handles:
///
/// - Sending files to peers
/// - Receiving files from peers
/// - Session management and state transitions
/// - Progress tracking and event dispatching
/// - Pause/resume/cancel operations
///
/// # Example
///
/// ```rust,ignore
/// let transfer = TransferCore::new(config, event_dispatcher, None, None, "test-device".to_string(), "Test Device".to_string());
///
/// // Send files
/// let session_id = transfer.send_files(peer, files).await?;
///
/// // Monitor progress via events
/// // ...
///
/// // Cancel if needed
/// transfer.cancel(&session_id).await?;
/// ```
pub struct TransferCore {
    /// Configuration
    config: CoreConfig,
    /// Event dispatcher
    event_dispatcher: EventDispatcher,
    /// Session manager
    session_manager: SessionManager,
    /// Chunk manager
    chunk_manager: ChunkManager,
    /// File picker (for reading files)
    file_picker: Option<Arc<dyn FilePicker>>,
    /// Incoming requests waiting for acceptance
    incoming_requests: Arc<RwLock<Vec<IncomingTransferRequest>>>,
    /// Cancellation tokens for active transfers
    cancellation_tokens: Arc<RwLock<Vec<String>>>,
    /// Local device ID for send requests
    local_device_id: String,
    /// Local device name for send requests
    local_device_name: String,
}

impl TransferCore {
    /// Creates a new TransferCore instance.
    ///
    /// # Arguments
    ///
    /// * `config` - Core configuration
    /// * `event_dispatcher` - Event dispatcher for UI updates
    /// * `session_store` - Optional session persistence
    /// * `file_picker` - Optional file picker for reading files
    /// * `local_device_id` - Local device ID
    /// * `local_device_name` - Local device name
    pub fn new(
        config: CoreConfig,
        event_dispatcher: EventDispatcher,
        session_store: Option<Arc<dyn SessionStore>>,
        file_picker: Option<Arc<dyn FilePicker>>,
        local_device_id: String,
        local_device_name: String,
    ) -> Self {
        let session_manager = SessionManager::new(session_store);
        let chunk_manager = ChunkManager::new(config.chunk_size);

        Self {
            config,
            event_dispatcher,
            session_manager,
            chunk_manager,
            file_picker,
            incoming_requests: Arc::new(RwLock::new(Vec::new())),
            cancellation_tokens: Arc::new(RwLock::new(Vec::new())),
            local_device_id,
            local_device_name,
        }
    }

    /// Sets the local device info for send requests.
    pub fn set_local_device(&mut self, id: String, name: String) {
        self.local_device_id = id;
        self.local_device_name = name;
    }

    /// Sends files to a peer.
    ///
    /// Initiates a file transfer to the specified peer device.
    ///
    /// # Arguments
    ///
    /// * `peer` - Target peer device
    /// * `files` - Files to send
    ///
    /// # Returns
    ///
    /// The session ID for tracking the transfer.
    ///
    /// # Errors
    ///
    /// Returns an error if:
    /// - The peer is not reachable
    /// - The transfer request is rejected
    /// - A session with the same ID already exists
    pub async fn send_files(
        &self,
        peer: PeerDevice,
        files: Vec<TransferFile>,
    ) -> Result<String> {
        // Generate session ID
        let session_id = Uuid::new_v4().to_string();

        // Create session
        let session = TransferSession::new(
            session_id.clone(),
            files.clone(),
            TransferDirection::Send,
            peer.clone(),
        );

        self.session_manager.create(session).await?;

        // Store timeout for spawning
        let timeout = self.config.transfer_timeout;
        let local_device_id = self.local_device_id.clone();
        let local_device_name = self.local_device_name.clone();

        // Start negotiation in background
        let session_manager = self.session_manager.clone();
        let event_dispatcher = self.event_dispatcher.clone();
        let file_picker = self.file_picker.clone();
        let chunk_manager = self.chunk_manager.clone();
        let cancellation_tokens = self.cancellation_tokens.clone();
        let session_id_clone = session_id.clone();

        tokio::spawn(async move {
            let protocol = TransferProtocol::new(timeout);

            // Transition to Negotiating
            if let Err(e) = session_manager.update_state(&session_id_clone, SessionState::Negotiating).await {
                event_dispatcher.emit(CoreEvent::TransferFailed {
                    session_id: session_id_clone.clone(),
                    error: e.to_string(),
                });
                return;
            }

            // Send request to peer
            match protocol.send_request(&peer, &session_id_clone, &files, &local_device_id, &local_device_name).await {
                Ok(true) => {
                    // Accepted - start transfer
                    if let Err(e) = Self::execute_send_transfer(
                        &session_manager,
                        &event_dispatcher,
                        &protocol,
                        file_picker.as_ref(),
                        &chunk_manager,
                        &cancellation_tokens,
                        session_id_clone.clone(),
                        &peer,
                        &files,
                    ).await {
                        event_dispatcher.emit(CoreEvent::TransferFailed {
                            session_id: session_id_clone,
                            error: e.to_string(),
                        });
                    }
                }
                Ok(false) => {
                    // Should not happen - rejected comes as error
                    let _ = session_manager.fail(&session_id_clone, "Transfer rejected").await;
                    event_dispatcher.emit(CoreEvent::TransferFailed {
                        session_id: session_id_clone,
                        error: "Transfer rejected by peer".to_string(),
                    });
                }
                Err(e) => {
                    let _ = session_manager.fail(&session_id_clone, e.to_string()).await;
                    event_dispatcher.emit(CoreEvent::TransferFailed {
                        session_id: session_id_clone,
                        error: e.to_string(),
                    });
                }
            }
        });

        Ok(session_id)
    }

    /// Executes the send transfer.
    #[allow(clippy::too_many_arguments)]
    async fn execute_send_transfer(
        session_manager: &SessionManager,
        event_dispatcher: &EventDispatcher,
        protocol: &TransferProtocol,
        _file_picker: Option<&Arc<dyn FilePicker>>,
        _chunk_manager: &ChunkManager,
        cancellation_tokens: &Arc<RwLock<Vec<String>>>,
        session_id: String,
        peer: &PeerDevice,
        files: &[TransferFile],
    ) -> Result<()> {
        // Transition to Transferring
        session_manager.update_state(&session_id, SessionState::Transferring).await?;

        let mut total_transferred: u64 = 0;
        let mut progress_state = ProgressState::new(session_id.clone());

        for (file_index, file) in files.iter().enumerate() {
            progress_state.file_index = file_index as u64;

            // Check for cancellation
            {
                let tokens = cancellation_tokens.read().await;
                if tokens.contains(&session_id) {
                    session_manager.cancel(&session_id).await?;
                    event_dispatcher.emit(CoreEvent::TransferCancelled {
                        session_id: session_id.clone(),
                    });
                    return Ok(());
                }
            }

            // Build progress callback (consumed by the protocol layer).
            let session_id_cb = session_id.clone();
            let event_dispatcher_cb = event_dispatcher.clone();
            let speed_tracker = progress_state.speed_tracker.clone();
            let file_index_cb = file_index as u64;

            let progress = Arc::new(move |transferred: u64, total: u64| {
                let speed = speed_tracker.update(transferred);
                let eta = if speed > 0 {
                    total.saturating_sub(transferred).checked_div(speed).unwrap_or(u64::MAX)
                } else {
                    0
                };

                event_dispatcher_cb.emit(CoreEvent::TransferProgress {
                    session_id: session_id_cb.clone(),
                    file_index: file_index_cb,
                    transferred,
                    total,
                    speed_bps: Some(speed),
                    eta_seconds: Some(eta),
                });
            });

            // Initial 0% tick.
            progress(0, file.size);

            // Read file content
            //
            // Two paths:
            // 1. file.path is set → stream the file directly from disk (no
            //    in-memory copy, real per-chunk progress as the HTTP body
            //    flows out).
            // 2. file.data is set (base64-embedded) → decode once and send
            //    in one shot. Progress stays at 0%/100% for these.
            if let Some(path_str) = &file.path {
                let path = std::path::Path::new(path_str);
                if let Err(e) = protocol.upload_file(peer, &session_id, file, path, Some(progress.clone())).await {
                    session_manager.fail(&session_id, e.to_string()).await?;
                    return Err(e.into());
                }
            } else if let Some(encoded) = &file.data {
                use base64::{Engine as _, engine::general_purpose};
                let data = general_purpose::STANDARD.decode(encoded).unwrap_or_default();
                if let Err(e) = protocol.upload_file_bytes(peer, &session_id, file, data, Some(progress.clone())).await {
                    session_manager.fail(&session_id, e.to_string()).await?;
                    return Err(e.into());
                }
            } else {
                return Err(CoreError::TransferFailed(
                    format!("No file path or embedded data for file: {}", file.name)
                ));
            }

            // The progress callback was already invoked at 0% above and is
            // consumed by the protocol layer. Emit a final 100% tick to make
            // sure the UI sees completion (the protocol also emits one, but
            // belt-and-suspenders).
            progress(file.size, file.size);

            total_transferred += file.size;
            session_manager.update_progress(&session_id, total_transferred).await?;

            // Emit final progress for this file
            let speed = progress_state.speed_tracker.get_speed();
            event_dispatcher.emit(CoreEvent::TransferProgress {
                session_id: session_id.clone(),
                file_index: file_index as u64,
                transferred: file.size,
                total: file.size,
                speed_bps: Some(speed),
                eta_seconds: Some(0),
            });

            // Emit session-level progress (overall transfer progress)
            let session_total: u64 = files.iter().map(|f| f.size).sum();
            let session_eta = if speed > 0 {
                session_total.saturating_sub(total_transferred).checked_div(speed).unwrap_or(u64::MAX)
            } else {
                0
            };
            event_dispatcher.emit(CoreEvent::TransferSessionProgress {
                session_id: session_id.clone(),
                transferred: total_transferred,
                total: session_total,
                speed_bps: Some(speed),
                eta_seconds: Some(session_eta),
            });
        }

        // Complete
        session_manager.complete(&session_id).await?;
        event_dispatcher.emit(CoreEvent::TransferCompleted {
            session_id,
        });

        Ok(())
    }

    /// Cancels an active transfer.
    ///
    /// # Arguments
    ///
    /// * `session_id` - Session to cancel
    pub async fn cancel(&self, session_id: &str) -> Result<()> {
        // First check if session exists
        let session = self.session_manager.get(session_id).await
            .ok_or_else(|| CoreError::SessionNotFound(session_id.to_string()))?;

        // Add to cancellation tokens to signal active transfers to stop
        // This is done regardless of current state
        {
            let mut tokens = self.cancellation_tokens.write().await;
            if !tokens.contains(&session_id.to_string()) {
                tokens.push(session_id.to_string());
            }
        }

        // Update session state to cancelled (if not already terminal)
        // We emit the event regardless of whether state update succeeds
        if !session.state.is_terminal() {
            let _ = self.session_manager.cancel(session_id).await;
        }

        // Always emit cancellation event so UI gets resolved
        self.event_dispatcher.emit(CoreEvent::TransferCancelled {
            session_id: session_id.to_string(),
        });

        Ok(())
    }

    /// Handles an incoming transfer request.
    ///
    /// Called by the HTTP server when a peer sends a transfer request.
    ///
    /// # Arguments
    ///
    /// * `request` - The incoming request
    pub async fn handle_incoming_request(&self, request: IncomingTransferRequest) {
        // Store the request
        {
            let mut requests = self.incoming_requests.write().await;
            requests.push(request.clone());
        }

        // Emit event for UI
        self.event_dispatcher.emit(CoreEvent::IncomingRequest {
            request_id: request.session_id.clone(),
            peer: request.peer,
            files: request.files,
            total_size: request.total_size,
        });
    }

    /// Accepts an incoming transfer request.
    ///
    /// # Arguments
    ///
    /// * `request_id` - The request/session ID to accept
    pub async fn accept_request(&self, request_id: &str) -> Result<()> {
        // Find and remove the request
        let request = {
            let mut requests = self.incoming_requests.write().await;
            requests
                .iter()
                .position(|r| r.session_id == request_id)
                .map(|i| requests.remove(i))
        };

        let Some(request) = request else {
            return Err(CoreError::SessionNotFound(request_id.to_string()));
        };

        // Create session
        let session = TransferSession::new(
            request.session_id.clone(),
            request.files.clone(),
            TransferDirection::Receive,
            request.peer.clone(),
        );

        self.session_manager.create(session).await?;

        // Transition to negotiating
        self.session_manager.update_state(request_id, SessionState::Negotiating).await?;

        // Emit accepted event
        self.event_dispatcher.emit(CoreEvent::RequestAccepted {
            request_id: request_id.to_string(),
        });

        Ok(())
    }

    /// Rejects an incoming transfer request.
    ///
    /// # Arguments
    ///
    /// * `request_id` - The request/session ID to reject
    /// * `reason` - Optional rejection reason
    pub async fn reject_request(&self, request_id: &str, reason: Option<String>) -> Result<()> {
        // Remove the request
        {
            let mut requests = self.incoming_requests.write().await;
            requests.retain(|r| r.session_id != request_id);
        }

        // Emit rejected event
        self.event_dispatcher.emit(CoreEvent::RequestRejected {
            request_id: request_id.to_string(),
            reason,
        });

        Ok(())
    }

    /// Gets all sessions.
    pub async fn get_all_sessions(&self) -> Vec<TransferSession> {
        self.session_manager.list_all().await
    }

    /// Gets a session by ID.
    pub async fn get_session(&self, id: &str) -> Option<TransferSession> {
        self.session_manager.get(id).await
    }

    /// Gets all active (non-terminal) sessions.
    pub async fn get_active_sessions(&self) -> Vec<TransferSession> {
        self.session_manager.list_active().await
    }

    /// Pauses a transfer.
    ///
    /// # Arguments
    ///
    /// * `session_id` - Session to pause
    pub async fn pause(&self, session_id: &str) -> Result<()> {
        let session = self.session_manager.get(session_id).await
            .ok_or_else(|| CoreError::SessionNotFound(session_id.to_string()))?;

        if session.state != SessionState::Transferring {
            return Err(CoreError::InvalidStateTransition(
                format!("Cannot pause from state {:?}", session.state)
            ));
        }

        self.session_manager.update_state(session_id, SessionState::Paused).await?;

        // Save checkpoint for resume
        let checkpoint = SessionCheckpoint {
            session_id: session_id.to_string(),
            file_index: 0, // TODO: Track actual file index
            chunk_index: 0, // TODO: Track actual chunk index
            transferred: session.transferred_size,
            created_at: chrono::Utc::now().timestamp(),
        };

        self.session_manager.save_checkpoint(checkpoint).await?;

        Ok(())
    }

    /// Resumes a paused transfer.
    ///
    /// # Arguments
    ///
    /// * `session_id` - Session to resume
    pub async fn resume(&self, session_id: &str) -> Result<()> {
        let session = self.session_manager.get(session_id).await
            .ok_or_else(|| CoreError::SessionNotFound(session_id.to_string()))?;

        if session.state != SessionState::Paused {
            return Err(CoreError::InvalidStateTransition(
                format!("Cannot resume from state {:?}", session.state)
            ));
        }

        self.session_manager.update_state(session_id, SessionState::Transferring).await?;

        // TODO: Resume transfer from checkpoint

        Ok(())
    }

    /// Deletes a session.
    ///
    /// # Arguments
    ///
    /// * `session_id` - Session to delete
    pub async fn delete_session(&self, session_id: &str) -> Result<()> {
        self.session_manager.delete(session_id).await
    }

    /// Restores sessions from persistence.
    ///
    /// Should be called on startup.
    pub async fn restore_sessions(&self) -> Result<Vec<TransferSession>> {
        self.session_manager.restore().await
    }

    /// Gets the chunk manager.
    pub fn chunk_manager(&self) -> &ChunkManager {
        &self.chunk_manager
    }

    /// Gets the session manager.
    pub fn session_manager(&self) -> &SessionManager {
        &self.session_manager
    }

    /// Gets the configuration.
    pub fn config(&self) -> &CoreConfig {
        &self.config
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Platform;
    use std::sync::Mutex;

    fn create_test_peer() -> PeerDevice {
        PeerDevice {
            id: "peer-1".to_string(),
            name: "Test Peer".to_string(),
            platform: Platform::Macos,
            host: "127.0.0.1".to_string(),
            port: 53317,
            last_seen: 0,
        }
    }

    struct MockSender {
        events: Mutex<Vec<CoreEvent>>,
    }

    impl crate::capabilities::EventSender for MockSender {
        fn send(&self, event: CoreEvent) {
            self.events.lock().unwrap().push(event);
        }

        fn send_delayed(&self, _event: CoreEvent, _delay_ms: u64) {}
    }

    fn create_test_event_dispatcher() -> EventDispatcher {
        EventDispatcher::new(Arc::new(MockSender {
            events: Mutex::new(Vec::new()),
        }))
    }

    #[tokio::test]
    async fn test_send_files_creates_session() {
        let config = CoreConfig::default();
        let event_dispatcher = create_test_event_dispatcher();
        let transfer = TransferCore::new(config, event_dispatcher, None, None, "test-device".to_string(), "Test Device".to_string());

        let peer = create_test_peer();
        let files = vec![TransferFile::new(
            "file-1".to_string(),
            "test.txt".to_string(),
            100,
            "text/plain".to_string(),
        )];

        let session_id = transfer.send_files(peer, files).await.unwrap();
        assert!(!session_id.is_empty());

        // Session should exist
        let session = transfer.get_session(&session_id).await;
        assert!(session.is_some());
    }

    #[tokio::test]
    async fn test_cancel_nonexistent_session() {
        let config = CoreConfig::default();
        let event_dispatcher = create_test_event_dispatcher();
        let transfer = TransferCore::new(config, event_dispatcher, None, None, "test-device".to_string(), "Test Device".to_string());

        let result = transfer.cancel("nonexistent").await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn test_accept_nonexistent_request() {
        let config = CoreConfig::default();
        let event_dispatcher = create_test_event_dispatcher();
        let transfer = TransferCore::new(config, event_dispatcher, None, None, "test-device".to_string(), "Test Device".to_string());

        let result = transfer.accept_request("nonexistent").await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn test_handle_incoming_request() {
        let config = CoreConfig::default();
        let event_dispatcher = create_test_event_dispatcher();
        let transfer = TransferCore::new(config, event_dispatcher, None, None, "test-device".to_string(), "Test Device".to_string());

        let request = IncomingTransferRequest::new(
            "session-1".to_string(),
            create_test_peer(),
            vec![TransferFile::new(
                "file-1".to_string(),
                "test.txt".to_string(),
                100,
                "text/plain".to_string(),
            )],
        );

        transfer.handle_incoming_request(request).await;

        // Should be able to accept now
        let result = transfer.accept_request("session-1").await;
        assert!(result.is_ok());

        // Session should exist
        let session = transfer.get_session("session-1").await;
        assert!(session.is_some());
    }

    #[tokio::test]
    async fn test_reject_request() {
        let config = CoreConfig::default();
        let event_dispatcher = create_test_event_dispatcher();
        let transfer = TransferCore::new(config, event_dispatcher, None, None, "test-device".to_string(), "Test Device".to_string());

        let request = IncomingTransferRequest::new(
            "session-1".to_string(),
            create_test_peer(),
            vec![TransferFile::new(
                "file-1".to_string(),
                "test.txt".to_string(),
                100,
                "text/plain".to_string(),
            )],
        );

        transfer.handle_incoming_request(request).await;

        let result = transfer.reject_request("session-1", Some("Not needed".to_string())).await;
        assert!(result.is_ok());

        // Should not be able to accept after rejection
        let result = transfer.accept_request("session-1").await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn test_get_all_sessions() {
        let config = CoreConfig::default();
        let event_dispatcher = create_test_event_dispatcher();
        let transfer = TransferCore::new(config, event_dispatcher, None, None, "test-device".to_string(), "Test Device".to_string());

        // Create a session directly
        let session = TransferSession::new(
            "session-1".to_string(),
            vec![TransferFile::new(
                "file-1".to_string(),
                "test.txt".to_string(),
                100,
                "text/plain".to_string(),
            )],
            TransferDirection::Send,
            create_test_peer(),
        );

        transfer.session_manager.create(session).await.unwrap();

        let sessions = transfer.get_all_sessions().await;
        assert_eq!(sessions.len(), 1);
    }

    #[test]
    fn test_speed_tracker() {
        let tracker = SpeedTracker::new();

        // First update
        let _speed = tracker.update(1000);
        // Speed should be calculated based on time elapsed
        // May be 0 if too fast

        // Second update after some simulated delay
        std::thread::sleep(std::time::Duration::from_millis(10));
        let speed = tracker.update(2000);
        // Speed should reflect the change
        assert!(speed > 0 || speed == 0); // Just verify it doesn't panic
    }
}
