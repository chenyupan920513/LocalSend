//! HTTP Server Implementation
//!
//! Core HTTP server for handling file transfer requests.

use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::{
    extract::{DefaultBodyLimit, Path, State},
    http::{Method, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Router,
};
use tokio::io::AsyncWriteExt;
use tokio::sync::{oneshot, RwLock};
use tower_http::cors::{Any, CorsLayer};

use crate::capabilities::{FilePicker, PlatformCapabilities};
use crate::events::EventDispatcher;
use crate::models::{
    CoreEvent, IncomingTransferRequest, LocalDevice, PeerDevice, Platform,
    ReceivedFile, SendRequest, SendResponse, TransferDirection, TransferFile, TransferSession,
};
use crate::transfer::SessionManager;

const HTTP_PORT: u16 = 53317;

/// HTTP Server errors
#[derive(Debug, thiserror::Error)]
pub enum HttpServerError {
    #[error("IO error: {0}")]
    IoError(#[from] std::io::Error),
    #[error("Already running")]
    AlreadyRunning,
    #[error("Not running")]
    NotRunning,
    #[error("Request not found: {0}")]
    RequestNotFound(String),
    #[error("Invalid request: {0}")]
    InvalidRequest(String),
}

/// HTTP Server state shared across request handlers
pub struct ServerState {
    /// Local device information
    pub local_device: LocalDevice,
    /// Pending transfer requests waiting for user action
    pub pending_requests: Arc<RwLock<Vec<IncomingTransferRequest>>>,
    /// Per-session file metadata, keyed by session_id. Populated when /api/send
    /// arrives; consumed by /api/upload to know the expected file size (so we
    /// can report progress as a percentage). Cleared on upload finish or reject.
    pub session_files: Arc<RwLock<HashMap<String, Vec<TransferFile>>>>,
    /// File picker for saving received files. Used by `upload_handler` to
    /// hand off the streamed temp file to the platform layer for placement
    /// at the user-visible destination (e.g. SAF content URI on Android).
    pub file_picker: Option<Arc<dyn FilePicker>>,
    /// Event dispatcher for sending events
    pub event_dispatcher: EventDispatcher,
    /// Platform capabilities (used for the platform's download dir on receive)
    pub capabilities: Arc<dyn PlatformCapabilities>,
    /// Response senders for pending requests
    response_txs: Arc<RwLock<HashMap<String, oneshot::Sender<SendResponse>>>>,
    /// Session manager for persisting received sessions to the SessionStore.
    /// The HTTP server side of the receive flow runs entirely outside
    /// `TransferCore` (senders POST `/api/send` + `/api/upload` directly), so
    /// without this hookup the receiver never calls `SessionManager::create`
    /// and the receive history panel stays empty across restarts.
    pub session_manager: Arc<SessionManager>,
}

/// HTTP Server for file transfers
pub struct HttpServer {
    port: u16,
    running: Arc<AtomicBool>,
    state: Option<Arc<ServerState>>,
    cancel_tx: Option<oneshot::Sender<()>>,
}

impl HttpServer {
    /// Creates a new HTTP server instance
    pub fn new() -> Self {
        Self {
            port: HTTP_PORT,
            running: Arc::new(AtomicBool::new(false)),
            state: None,
            cancel_tx: None,
        }
    }

    /// Starts the HTTP server
    pub async fn start(
        &mut self,
        local_device: LocalDevice,
        file_picker: Option<Arc<dyn FilePicker>>,
        event_dispatcher: EventDispatcher,
        capabilities: Arc<dyn PlatformCapabilities>,
        session_manager: Arc<SessionManager>,
    ) -> std::result::Result<(), HttpServerError> {
        if self.running.load(Ordering::SeqCst) {
            return Err(HttpServerError::AlreadyRunning);
        }

        tracing::info!("Starting HTTP server on port {}", self.port);

        let state = Arc::new(ServerState {
            local_device: local_device.clone(),
            pending_requests: Arc::new(RwLock::new(Vec::new())),
            session_files: Arc::new(RwLock::new(HashMap::new())),
            file_picker,
            event_dispatcher,
            capabilities,
            response_txs: Arc::new(RwLock::new(HashMap::new())),
            session_manager,
        });
        self.state = Some(state.clone());

        // Build router
        let app = Router::new()
            .route("/api/ping", get(ping_handler))
            .route("/api/send", post(send_handler))
            .route(
                "/api/upload/{session_id}",
                post(upload_handler).layer(DefaultBodyLimit::max(4 * 1024 * 1024 * 1024)),
            )
            .layer(
                CorsLayer::new()
                    .allow_origin(Any)
                    .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
                    .allow_headers(Any),
            )
            .with_state(state.clone());

        let addr = SocketAddr::from(([0, 0, 0, 0], self.port));
        let socket = tokio::net::TcpSocket::new_v4()?;
        // Allow rebinding the port while it is still in TIME_WAIT after a
        // previous shutdown. Without this, a fast JS reload (which drops
        // and recreates the HttpServer) hits EADDRINUSE for ~1-4 minutes
        // and the new instance can never come up.
        socket.set_reuseaddr(true)?;
        socket.bind(addr)?;
        let listener = socket.listen(32)?;

        self.running.store(true, Ordering::SeqCst);

        let (cancel_tx, cancel_rx) = oneshot::channel();
        self.cancel_tx = Some(cancel_tx);

        let running = self.running.clone();
        let state_for_event = state.clone();

        // Spawn server task
        tokio::spawn(async move {
            tracing::info!("HTTP server listening on {}", addr);

            let server = axum::serve(listener, app,);

            tokio::select! {
                result = server => {
                    if let Err(e) = result {
                        tracing::error!("HTTP server error: {}", e);
                    }
                }
                _ = cancel_rx => {
                    tracing::info!("HTTP server cancelled");
                }
            }

            running.store(false, Ordering::SeqCst);

            // Emit server stopped event
            state_for_event.event_dispatcher.emit(CoreEvent::ServerStopped);

            tracing::info!("HTTP server stopped");
        });

        // Emit server started event
        state.event_dispatcher.emit(CoreEvent::ServerStarted { port: self.port });

        tracing::info!("HTTP server started successfully");
        Ok(())
    }

    /// Stops the HTTP server
    pub async fn stop(&mut self) -> std::result::Result<(), HttpServerError> {
        if !self.running.load(Ordering::SeqCst) {
            return Err(HttpServerError::NotRunning);
        }

        tracing::info!("Stopping HTTP server");

        if let Some(tx) = self.cancel_tx.take() {
            let _ = tx.send(());
        }

        self.running.store(false, Ordering::SeqCst);
        self.state = None;

        tracing::info!("HTTP server stopped successfully");
        Ok(())
    }

    /// Accept an incoming transfer request
    pub async fn accept_request(&self, request_id: &str) -> std::result::Result<(), HttpServerError> {
        let state = self.state.as_ref().ok_or(HttpServerError::NotRunning)?;

        // Pull the pending request out *before* unblocking the sender so we
        // can build a TransferSession for the receive history. The HTTP
        // server side of the receive flow never goes through TransferCore,
        // so this is the only place that gets to register the receive
        // session with SessionManager.
        let accepted_request = {
            let mut pending = state.pending_requests.write().await;
            pending
                .iter()
                .position(|r| r.session_id == request_id)
                .map(|pos| pending.remove(pos))
        };

        if let Some(req) = accepted_request {
            // Preserve the original `created_at` from when /api/send arrived
            // (so the history panel shows when the transfer was offered,
            // not when the user clicked Accept).
            let now = chrono::Utc::now().timestamp();
            let session = TransferSession {
                id: req.session_id.clone(),
                files: req.files,
                total_size: req.total_size,
                transferred_size: 0,
                status: crate::models::TransferStatus::Pending,
                state: crate::models::SessionState::Pending,
                direction: TransferDirection::Receive,
                peer: req.peer,
                created_at: req.created_at,
                updated_at: now,
                error: None,
            };
            if let Err(e) = state.session_manager.create(session).await {
                tracing::error!(
                    "Failed to persist accepted receive session {}: {}",
                    req.session_id, e
                );
            }
        }

        let mut txs = state.response_txs.write().await;
        if let Some(tx) = txs.remove(request_id) {
            let response = SendResponse {
                accepted: true,
                reason: None,
            };
            let _ = tx.send(response);
            tracing::info!("Accepted transfer: {}", request_id);
        }

        Ok(())
    }

    /// Reject an incoming transfer request
    pub async fn reject_request(&self, request_id: &str, reason: Option<&str>) -> std::result::Result<(), HttpServerError> {
        let state = self.state.as_ref().ok_or(HttpServerError::NotRunning)?;

        let mut pending = state.pending_requests.write().await;
        if let Some(pos) = pending.iter().position(|r| r.session_id == request_id) {
            pending.remove(pos);
        }

        // A rejected transfer never uploads, so the file metadata is no longer needed.
        state.session_files.write().await.remove(request_id);

        let mut txs = state.response_txs.write().await;
        if let Some(tx) = txs.remove(request_id) {
            let response = SendResponse {
                accepted: false,
                reason: reason.map(|s| s.to_string()),
            };
            let _ = tx.send(response);
            tracing::info!("Rejected transfer: {}", request_id);
        }

        Ok(())
    }

    /// Check if server is running
    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }
}

impl Default for HttpServer {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for HttpServer {
    fn drop(&mut self) {
        self.running.store(false, Ordering::SeqCst);
    }
}

// ============================================================================
// HTTP Request Handlers
// ============================================================================

/// GET /api/ping - Device discovery ping
async fn ping_handler(State(state): State<Arc<ServerState>>) -> impl IntoResponse {
    let device = LocalDevice::new(
        state.local_device.id.clone(),
        state.local_device.name.clone(),
        state.local_device.platform,
        "0.0.0.0".to_string(),
        HTTP_PORT,
    );

    (StatusCode::OK, axum::Json(serde_json::json!({
        "device": device,
        "success": true
    })))
}

/// POST /api/send - Request to send files
async fn send_handler(
    State(state): State<Arc<ServerState>>,
    axum::Json(request): axum::Json<SendRequest>,
) -> impl IntoResponse {
    tracing::info!("Received send request for session: {}", request.session_id);

    // Create response channel
    let (response_tx, response_rx) = oneshot::channel();

    let incoming_request = IncomingTransferRequest {
        session_id: request.session_id.clone(),
        peer: PeerDevice {
            id: request.device_id.clone(),
            name: request.device_name.clone(),
            platform: Platform::Web,
            host: "0.0.0.0".to_string(),
            port: HTTP_PORT,
            last_seen: chrono::Utc::now().timestamp(),
        },
        files: request.files.clone(),
        total_size: request.total_size,
        created_at: chrono::Utc::now().timestamp(),
    };

    // Store response sender
    state.response_txs.write().await.insert(
        request.session_id.clone(),
        response_tx,
    );

    // Store file metadata so /api/upload can look up expected sizes for progress.
    state.session_files.write().await.insert(
        request.session_id.clone(),
        request.files.clone(),
    );

    // Store pending request
    state.pending_requests.write().await.push(incoming_request.clone());

    // Emit incoming request event
    state.event_dispatcher.emit(CoreEvent::IncomingRequest {
        request_id: request.session_id.clone(),
        peer: incoming_request.peer.clone(),
        files: request.files,
        total_size: request.total_size,
    });

    // Wait for user response (accept/reject)
    match response_rx.await {
        Ok(response) => {
            if response.accepted {
                tracing::info!("Transfer request accepted: {}", request.session_id);
            } else {
                tracing::info!("Transfer request rejected: {}", request.session_id);
            }
            (StatusCode::OK, axum::Json(response))
        }
        Err(_) => {
            tracing::warn!("Transfer request cancelled: {}", request.session_id);
            (StatusCode::OK, axum::Json(SendResponse {
                accepted: false,
                reason: Some("Request cancelled".to_string()),
            }))
        }
    }
}

/// POST /api/upload/:session_id - Upload files
///
/// Streams each multipart field directly to disk instead of buffering in memory,
/// emitting `TransferProgress` events throttled to ~10/s so the UI can show a
/// real progress bar. The `fileId`/`fileName`/`fileSize` text fields sent by
/// the peer are read and discarded.
async fn upload_handler(
    State(state): State<Arc<ServerState>>,
    Path(session_id): Path<String>,
    mut multipart: axum::extract::Multipart,
) -> impl IntoResponse {
    tracing::info!("Received upload for session: {}", session_id);

    let downloads_dir = state.capabilities.get_download_dir();
    let _ = tokio::fs::create_dir_all(&downloads_dir).await;

    // Stream to a temp file in app_data_dir first, then hand off to the
    // platform layer (via `save_received_file`) for placement at the final
    // destination. On Android with SAF the platform writes to a content://
    // URI; on desktop it moves to the downloads dir. If no file picker is
    // configured (e.g. server-only setup) we fall back to a direct rename.
    let app_data_dir = state.capabilities.get_app_data_dir();
    let incoming_dir = app_data_dir.join("incoming");
    let _ = tokio::fs::create_dir_all(&incoming_dir).await;

    // Look up the expected files for this session. Required for progress %.
    let expected_files = state
        .session_files
        .read()
        .await
        .get(&session_id)
        .cloned();
    let expected_files = match expected_files {
        Some(f) => f,
        None => {
            tracing::error!("No pending file metadata for session {}", session_id);
            // Mirror the session state to the history so the receive side
            // doesn't leave a Pending row that never resolves.
            let _ = state
                .session_manager
                .fail(&session_id, "No pending file metadata")
                .await;
            return StatusCode::NOT_FOUND;
        }
    };

    let mut received_files = Vec::new();
    let mut file_index: u64 = 0;

    while let Ok(Some(mut field)) = multipart.next_field().await {
        // Skip the text fields the sender attaches alongside the file part.
        if field.name() != Some("file") {
            // Drain so multipart parsing advances.
            while let Ok(Some(_)) = field.chunk().await {}
            continue;
        }

        let upload_file_name = field
            .file_name()
            .map(|s| s.to_string())
            .unwrap_or_else(|| "unknown".to_string());
        let mime_type = field
            .content_type()
            .map(|m| m.to_string())
            .unwrap_or_else(|| "application/octet-stream".to_string());
        let expected_size = expected_files
            .iter()
            .find(|f| f.name == upload_file_name)
            .map(|f| f.size)
            .unwrap_or(0);

        let temp_name = format!("{}.tmp", uuid::Uuid::new_v4());
        let temp_path = incoming_dir.join(&temp_name);
        let mut file = match tokio::fs::File::create(&temp_path).await {
            Ok(f) => f,
            Err(e) => {
                tracing::error!("Failed to create temp {}: {}", temp_path.display(), e);
                continue;
            }
        };

        let started_at = Instant::now();
        // Backdate so the first chunk always emits progress.
        let mut last_emit = Instant::now() - Duration::from_millis(200);
        let mut transferred: u64 = 0;

        // Initial 0% emit.
        state.event_dispatcher.emit(CoreEvent::TransferProgress {
            session_id: session_id.clone(),
            file_index,
            transferred: 0,
            total: expected_size,
            speed_bps: Some(0),
            eta_seconds: None,
        });

        loop {
            match field.chunk().await {
                Ok(Some(chunk)) => {
                    if let Err(e) = file.write_all(&chunk).await {
                        tracing::error!("Write to {} failed: {}", temp_path.display(), e);
                        break;
                    }
                    transferred += chunk.len() as u64;
                    let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
                    let speed = (transferred as f64 / elapsed) as u64;
                    let eta = if speed > 0 {
                        Some(expected_size.saturating_sub(transferred) / speed)
                    } else {
                        None
                    };
                    state.event_dispatcher.emit_progress(
                        CoreEvent::TransferProgress {
                            session_id: session_id.clone(),
                            file_index,
                            transferred,
                            total: expected_size,
                            speed_bps: Some(speed),
                            eta_seconds: eta,
                        },
                        &mut last_emit,
                    );
                }
                Ok(None) => break,
                Err(e) => {
                    tracing::error!("Error reading chunk for {}: {}", upload_file_name, e);
                    break;
                }
            }
        }

        if let Err(e) = file.flush().await {
            tracing::error!("Flush {} failed: {}", temp_path.display(), e);
        }
        drop(file);

        // Hand off to the platform layer for placement. The picker returns the
        // final user-visible path/URI string. If no picker is configured, fall
        // back to renaming the temp into the platform's download dir directly.
        let final_path = if let Some(picker) = state.file_picker.as_ref() {
            match picker
                .save_received_file(&temp_path, &upload_file_name, &mime_type)
                .await
            {
                Ok(p) => p,
                Err(e) => {
                    tracing::error!(
                        "save_received_file failed for {}: {} — falling back to temp path",
                        upload_file_name, e
                    );
                    temp_path.to_string_lossy().into_owned()
                }
            }
        } else {
            let dest = downloads_dir.join(&upload_file_name);
            match tokio::fs::rename(&temp_path, &dest).await {
                Ok(()) => dest.to_string_lossy().into_owned(),
                Err(e) => {
                    tracing::error!(
                        "Fallback rename {} → {} failed: {} — keeping temp",
                        temp_path.display(), dest.display(), e
                    );
                    temp_path.to_string_lossy().into_owned()
                }
            }
        };

        // Best-effort cleanup of the temp file when the picker already moved
        // it (rename/copy). For fallback paths the temp IS the final, so skip.
        if final_path != temp_path.to_string_lossy() {
            let _ = tokio::fs::remove_file(&temp_path).await;
        }

        // Force a final 100% emit (unthrottled).
        let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
        let speed = (transferred as f64 / elapsed) as u64;
        state.event_dispatcher.emit(CoreEvent::TransferProgress {
            session_id: session_id.clone(),
            file_index,
            transferred: expected_size,
            total: expected_size,
            speed_bps: Some(speed),
            eta_seconds: Some(0),
        });

        tracing::info!(
            "Saved {} ({} bytes) via streaming to {}",
            upload_file_name, transferred, final_path
        );
        received_files.push(ReceivedFile {
            id: uuid::Uuid::new_v4().to_string(),
            name: upload_file_name,
            size: transferred,
            path: final_path,
            received_at: chrono::Utc::now().timestamp(),
            from_peer: session_id.clone(),
        });
        file_index += 1;
    }

    // The session's metadata is no longer needed once the upload is done.
    state.session_files.write().await.remove(&session_id);

    // Mark the receive session as completed in the SessionManager so it
    // shows up in the history panel and gets persisted to the SessionStore.
    // Failures here are non-fatal for the upload itself but should be logged
    // so the operator can spot SessionStore I/O issues.
    if let Err(e) = state.session_manager.complete(&session_id).await {
        tracing::error!(
            "Failed to mark receive session {} as completed: {}",
            session_id, e
        );
    }

    state.event_dispatcher.emit(CoreEvent::TransferCompleted {
        session_id: session_id.clone(),
    });

    StatusCode::OK
}