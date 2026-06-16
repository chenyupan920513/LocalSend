//! HTTP Server Service
//!
//! Handles file transfer via HTTP on port 53317

use crate::models::{
    DeviceInfo, IncomingTransferRequest, LocalDevice, PeerDevice, Platform, ReceivedFile,
    SendRequest, SendResponse, TransferSession,
};
use axum::{
    extract::{Path, State},
    http::{Method, StatusCode},
    response::{IntoResponse, Json},
    routing::{get, post},
    Router,
};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use thiserror::Error;
use tokio::sync::{broadcast, oneshot, RwLock};
use tower_http::cors::{Any, CorsLayer};
use tracing::{error, info, warn};

const HTTP_PORT: u16 = 53317;

#[derive(Error, Debug)]
pub enum ServerError {
    #[error("IO error: {0}")]
    IoError(#[from] std::io::Error),
    #[error("Already running")]
    AlreadyRunning,
    #[error("Not running")]
    NotRunning,
    #[error("Session not found: {0}")]
    SessionNotFound(String),
    #[error("Invalid request: {0}")]
    InvalidRequest(String),
}

/// Server state shared with request handlers
pub struct ServerState {
    pub device_info: DeviceInfo,
    pub pending_requests: Arc<RwLock<HashMap<String, PendingRequest>>>,
    pub active_sessions: Arc<RwLock<HashMap<String, TransferSession>>>,
    pub event_tx: broadcast::Sender<ServerEvent>,
}

/// Pending transfer request waiting for user action
pub struct PendingRequest {
    pub request: IncomingTransferRequest,
    pub response_tx: oneshot::Sender<SendResponse>,
}

/// Event emitted by HTTP server
#[derive(Debug, Clone)]
pub enum ServerEvent {
    IncomingRequest(IncomingTransferRequest),
    TransferProgress {
        session_id: String,
        transferred: u64,
        total: u64,
    },
    TransferComplete(String), // session_id
    TransferFailed {
        session_id: String,
        error: String,
    },
}

pub struct HttpServer {
    port: u16,
    running: Arc<AtomicBool>,
    state: Option<Arc<ServerState>>,
    cancel_tx: Option<oneshot::Sender<()>>,
    event_tx: broadcast::Sender<ServerEvent>,
}

impl HttpServer {
    pub fn new() -> Self {
        let (event_tx, _) = broadcast::channel(100);
        Self {
            port: HTTP_PORT,
            running: Arc::new(AtomicBool::new(false)),
            state: None,
            cancel_tx: None,
            event_tx,
        }
    }

    /// Start HTTP server
    pub async fn start(&mut self, device_info: DeviceInfo) -> Result<(), ServerError> {
        if self.running.load(Ordering::SeqCst) {
            return Err(ServerError::AlreadyRunning);
        }

        info!("Starting HTTP server on port {}", self.port);

        let state = Arc::new(ServerState {
            device_info,
            pending_requests: Arc::new(RwLock::new(HashMap::new())),
            active_sessions: Arc::new(RwLock::new(HashMap::new())),
            event_tx: self.event_tx.clone(),
        });
        self.state = Some(state.clone());

        // Build router
        let app = Router::new()
            .route("/api/ping", get(ping_handler))
            .route("/api/send", post(send_handler))
            .route("/api/upload/{session_id}", post(upload_handler))
            .layer(
                CorsLayer::new()
                    .allow_origin(Any)
                    .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
                    .allow_headers(Any),
            )
            .with_state(state);

        let addr = SocketAddr::from(([0, 0, 0, 0], self.port));
        let listener = tokio::net::TcpListener::bind(addr).await?;

        self.running.store(true, Ordering::SeqCst);

        let (cancel_tx, cancel_rx) = oneshot::channel();
        self.cancel_tx = Some(cancel_tx);

        let running = self.running.clone();

        tokio::spawn(async move {
            info!("HTTP server listening on {}", addr);

            let server = axum::serve(listener, app);

            tokio::select! {
                result = server => {
                    if let Err(e) = result {
                        error!("HTTP server error: {}", e);
                    }
                }
                _ = cancel_rx => {
                    info!("HTTP server cancelled");
                }
            }

            running.store(false, Ordering::SeqCst);
            info!("HTTP server stopped");
        });

        info!("HTTP server started successfully");
        Ok(())
    }

    /// Stop HTTP server
    pub async fn stop(&mut self) -> Result<(), ServerError> {
        if !self.running.load(Ordering::SeqCst) {
            return Err(ServerError::NotRunning);
        }

        info!("Stopping HTTP server");

        if let Some(tx) = self.cancel_tx.take() {
            let _ = tx.send(());
        }

        self.running.store(false, Ordering::SeqCst);
        self.state = None;

        info!("HTTP server stopped successfully");
        Ok(())
    }

    /// Accept an incoming transfer request
    pub async fn accept_transfer(&self, session_id: &str) -> Result<(), ServerError> {
        let state = self.state.as_ref().ok_or(ServerError::NotRunning)?;

        let mut pending = state.pending_requests.write().await;
        if let Some(pending_req) = pending.remove(session_id) {
            let response = SendResponse {
                accepted: true,
                reason: None,
            };
            let _ = pending_req.response_tx.send(response);
            info!("Accepted transfer: {}", session_id);
        }

        Ok(())
    }

    /// Reject an incoming transfer request
    pub async fn reject_transfer(&self, session_id: &str, reason: Option<&str>) -> Result<(), ServerError> {
        let state = self.state.as_ref().ok_or(ServerError::NotRunning)?;

        let mut pending = state.pending_requests.write().await;
        if let Some(pending_req) = pending.remove(session_id) {
            let response = SendResponse {
                accepted: false,
                reason: reason.map(|s| s.to_string()),
            };
            let _ = pending_req.response_tx.send(response);
            info!("Rejected transfer: {}", session_id);
        }

        Ok(())
    }

    /// Check if server is running
    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }

    /// Subscribe to server events
    pub fn subscribe(&self) -> broadcast::Receiver<ServerEvent> {
        self.event_tx.subscribe()
    }
}

impl Default for HttpServer {
    fn default() -> Self {
        Self::new()
    }
}

// ============================================================================
// HTTP Handlers
// ============================================================================

/// GET /api/ping - Device discovery ping
async fn ping_handler(State(state): State<Arc<ServerState>>) -> impl IntoResponse {
    let device = LocalDevice::new(
        state.device_info.id.clone(),
        state.device_info.name.clone(),
        state.device_info.platform.clone(),
        "0.0.0.0".to_string(), // Will be filled by requester
        HTTP_PORT,
    );

    Json(serde_json::json!({
        "device": device,
        "success": true
    }))
}

/// POST /api/send - Request to send files
async fn send_handler(
    State(state): State<Arc<ServerState>>,
    Json(request): Json<SendRequest>,
) -> impl IntoResponse {
    info!("Received send request for session: {}", request.session_id);

    // Create a pending request with response channel
    let (response_tx, response_rx) = oneshot::channel();

    let incoming_request = IncomingTransferRequest {
        session_id: request.session_id.clone(),
        peer: PeerDevice {
            id: "unknown".to_string(),
            name: "Unknown".to_string(),
            platform: Platform::Web,
            host: "0.0.0.0".to_string(),
            port: HTTP_PORT,
            last_seen: chrono::Utc::now().timestamp(),
        },
        files: request.files,
        total_size: request.total_size,
        created_at: chrono::Utc::now().timestamp(),
    };

    // Notify frontend about incoming request
    let _ = state.event_tx.send(ServerEvent::IncomingRequest(incoming_request.clone()));

    // Store pending request
    state.pending_requests.write().await.insert(
        request.session_id.clone(),
        PendingRequest {
            request: incoming_request,
            response_tx,
        },
    );

    // Wait for user response (accept/reject)
    match response_rx.await {
        Ok(response) => {
            if response.accepted {
                info!("Transfer request accepted: {}", request.session_id);
            } else {
                info!("Transfer request rejected: {}", request.session_id);
            }
            Json(response)
        }
        Err(_) => {
            warn!("Transfer request cancelled: {}", request.session_id);
            Json(SendResponse {
                accepted: false,
                reason: Some("Request cancelled".to_string()),
            })
        }
    }
}

/// POST /api/upload/:session_id - Upload files
async fn upload_handler(
    State(state): State<Arc<ServerState>>,
    Path(session_id): Path<String>,
    mut multipart: axum::extract::Multipart,
) -> impl IntoResponse {
    info!("Received upload for session: {}", session_id);

    // Get downloads directory
    let downloads_dir = dirs::download_dir()
        .unwrap_or_else(|| std::env::temp_dir())
        .join("LocalSend");

    if let Err(e) = tokio::fs::create_dir_all(&downloads_dir).await {
        error!("Failed to create downloads directory: {}", e);
        return StatusCode::INTERNAL_SERVER_ERROR;
    }

    let mut received_files = Vec::new();

    while let Some(mut field) = multipart.next_field().await.ok().flatten() {
        let file_name = field
            .file_name()
            .map(|s| s.to_string())
            .unwrap_or_else(|| "unknown".to_string());

        let file_path = downloads_dir.join(&file_name);

        match save_multipart_file(&mut field, &file_path).await {
            Ok(size) => {
                info!("Saved file: {} ({} bytes)", file_name, size);
                received_files.push(ReceivedFile {
                    id: uuid::Uuid::new_v4().to_string(),
                    name: file_name,
                    size,
                    path: file_path.to_string_lossy().to_string(),
                    received_at: chrono::Utc::now().timestamp(),
                    from_peer: "unknown".to_string(),
                });
            }
            Err(e) => {
                error!("Failed to save file {}: {}", file_name, e);
            }
        }
    }

    // Notify frontend about completion
    let _ = state.event_tx.send(ServerEvent::TransferComplete(session_id));

    StatusCode::OK
}

async fn save_multipart_file(
    field: &mut axum::extract::multipart::Field<'_>,
    path: &std::path::Path,
) -> Result<u64, std::io::Error> {
    use tokio::io::AsyncWriteExt;

    let mut file = tokio::fs::File::create(path).await?;
    let mut total_size = 0u64;

    while let Some(chunk) = field.chunk().await.map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))? {
        file.write_all(&chunk).await?;
        total_size += chunk.len() as u64;
    }

    file.flush().await?;
    Ok(total_size)
}

impl Drop for HttpServer {
    fn drop(&mut self) {
        self.running.store(false, Ordering::SeqCst);
    }
}
