//! Transfer Protocol
//!
//! Defines the transfer protocol for LocalSend file transfers.
//! Handles HTTP communication between sender and receiver.

use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio_util::io::ReaderStream;

use crate::error::CoreError;
use crate::models::{PeerDevice, TransferFile, SendRequest, SendResponse};

/// Protocol-specific errors.
#[derive(Debug, Error)]
pub enum ProtocolError {
    /// HTTP request failed
    #[error("HTTP request failed: {0}")]
    HttpError(#[from] reqwest::Error),

    /// I/O error (e.g. opening the source file for streaming upload)
    #[error("I/O error: {0}")]
    IoError(#[from] std::io::Error),

    /// Invalid response from peer
    #[error("Invalid response: {0}")]
    InvalidResponse(String),

    /// Transfer rejected by peer
    #[error("Transfer rejected: {0}")]
    Rejected(String),

    /// Connection timeout
    #[error("Connection timeout")]
    Timeout,

    /// Network unreachable
    #[error("Network unreachable: {0}")]
    NetworkUnreachable(String),
}

impl From<ProtocolError> for CoreError {
    fn from(err: ProtocolError) -> Self {
        match err {
            ProtocolError::HttpError(e) => CoreError::Network(e.to_string()),
            ProtocolError::IoError(e) => CoreError::TransferFailed(format!("I/O error: {}", e)),
            ProtocolError::Timeout => CoreError::Timeout("Connection timed out".to_string()),
            ProtocolError::NetworkUnreachable(msg) => CoreError::Network(msg),
            ProtocolError::InvalidResponse(msg) => CoreError::TransferFailed(msg),
            ProtocolError::Rejected(reason) => CoreError::TransferFailed(reason),
        }
    }
}

/// Upload progress callback.
pub type ProgressCallback = Arc<dyn Fn(u64, u64) + Send + Sync>;

/// Transfer protocol handler.
///
/// Handles HTTP communication with peer devices for file transfers.
/// Uses the LocalSend protocol:
///
/// - `POST /api/send` - Negotiate transfer (send metadata)
/// - `POST /api/upload/:sessionId` - Upload file chunks
pub struct TransferProtocol {
    client: Client,
}

impl TransferProtocol {
    /// Creates a new transfer protocol handler.
    pub fn new(timeout: Duration) -> Self {
        let client = Client::builder()
            .timeout(timeout)
            .connect_timeout(Duration::from_secs(10))
            .build()
            .expect("Failed to create HTTP client");

        Self { client }
    }

    /// Sends a transfer request to a peer.
    ///
    /// This is the first step in the transfer protocol.
    /// The peer will receive an `IncomingRequest` event and
    /// must respond with accept or reject.
    ///
    /// # Arguments
    ///
    /// * `peer` - Target peer device
    /// * `session_id` - Unique session identifier
    /// * `files` - Files to transfer
    /// * `device_id` - Our device ID
    /// * `device_name` - Our device name
    ///
    /// # Returns
    ///
    /// `Ok(true)` if accepted, `Ok(false)` if rejected.
    ///
    /// # Errors
    ///
    /// Returns an error if the request fails or times out.
    pub async fn send_request(
        &self,
        peer: &PeerDevice,
        session_id: &str,
        files: &[TransferFile],
        device_id: &str,
        device_name: &str,
    ) -> std::result::Result<bool, ProtocolError> {
        let total_size: u64 = files.iter().map(|f| f.size).sum();

        let request = SendRequest {
            session_id: session_id.to_string(),
            device_id: device_id.to_string(),
            device_name: device_name.to_string(),
            files: files.to_vec(),
            total_size,
        };

        let url = format!("{}/api/send", peer.http_url());

        let response = self.client
            .post(&url)
            .json(&request)
            .send()
            .await?;

        if !response.status().is_success() {
            return Err(ProtocolError::InvalidResponse(
                format!("HTTP {}", response.status())
            ));
        }

        let send_response: SendResponse = response
            .json()
            .await
            .map_err(|e| ProtocolError::InvalidResponse(e.to_string()))?;

        if send_response.accepted {
            Ok(true)
        } else {
            Err(ProtocolError::Rejected(
                send_response.reason.unwrap_or_else(|| "Rejected by peer".to_string())
            ))
        }
    }

    /// Uploads a file to a peer.
    ///
    /// Streams the file from `file_path` directly to the peer's HTTP server as
    /// multipart form data, calling `progress` with `(transferred, total)` as
    /// bytes flow (throttled to ~10 Hz to avoid flooding the UI).
    pub async fn upload_file(
        &self,
        peer: &PeerDevice,
        session_id: &str,
        file: &TransferFile,
        file_path: &Path,
        progress: Option<ProgressCallback>,
    ) -> std::result::Result<(), ProtocolError> {
        let url = format!(
            "{}/api/upload/{}",
            peer.http_url(),
            session_id
        );

        // Report initial progress (0 bytes)
        if let Some(ref cb) = progress {
            cb(0, file.size);
        }

        // Open the file and wrap it in a counting stream so the progress
        // callback fires as reqwest pulls bytes off disk.
        let tokio_file = tokio::fs::File::open(file_path)
            .await
            .map_err(ProtocolError::IoError)?;
        let file_size = file.size;
        let counter = Arc::new(AtomicU64::new(0));
        // Throttle: only call the progress callback when at least 100ms has
        // passed since the previous emit, OR at the very end.
        let last_emit = Arc::new(Mutex::new(Instant::now() - Duration::from_millis(200)));
        let started_at = Instant::now();

        let counter_stream = counter.clone();
        let last_emit_stream = last_emit.clone();
        let progress_stream = progress.clone();

        let counted_stream = ReaderStream::new(tokio_file).map(move |result| {
            if let Ok(ref bytes) = result {
                let n = bytes.len() as u64;
                let now = counter_stream.fetch_add(n, Ordering::Relaxed) + n;
                if let Some(cb) = &progress_stream {
                    let mut last = last_emit_stream.lock().expect("last_emit mutex poisoned");
                    if last.elapsed() >= Duration::from_millis(100) {
                        let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
                        let speed = (now as f64 / elapsed) as u64;
                        let eta = if speed > 0 {
                            file_size.saturating_sub(now) / speed
                        } else {
                            u64::MAX
                        };
                        cb(now, file_size);
                        // Pass speed + eta as the trailing args; service.rs
                        // re-derives them, so we just keep the signature clean.
                        let _ = eta;
                        *last = Instant::now();
                    }
                }
            }
            result
        });

        // io::Error is convertible to Box<dyn StdError>, which is what
        // Body::wrap_stream requires for S::Error, so no type-lifting needed.
        let body = reqwest::Body::wrap_stream(counted_stream);
        let part = reqwest::multipart::Part::stream(body)
            .file_name(file.name.clone())
            .mime_str(&file.mime_type)
            .unwrap_or_else(|_| {
                reqwest::multipart::Part::text(String::new()).file_name(file.name.clone())
            });

        let form = reqwest::multipart::Form::new()
            .part("file", part)
            .text("fileId", file.id.clone())
            .text("fileName", file.name.clone())
            .text("fileSize", file.size.to_string());

        let response = self.client
            .post(&url)
            .multipart(form)
            .send()
            .await?;

        if !response.status().is_success() {
            return Err(ProtocolError::InvalidResponse(
                format!("Upload failed: HTTP {}", response.status())
            ));
        }

        // Report final progress (100%) — bypass the throttle so the UI sees completion.
        if let Some(cb) = progress {
            cb(file.size, file.size);
        }

        Ok(())
    }

    /// Fallback path for files embedded as base64 in the SendRequest (no on-disk path).
    /// Kept as a separate method so the streaming path stays simple.
    pub async fn upload_file_bytes(
        &self,
        peer: &PeerDevice,
        session_id: &str,
        file: &TransferFile,
        data: Vec<u8>,
        progress: Option<ProgressCallback>,
    ) -> std::result::Result<(), ProtocolError> {
        let url = format!(
            "{}/api/upload/{}",
            peer.http_url(),
            session_id
        );

        if let Some(ref cb) = progress {
            cb(0, file.size);
        }

        let part = reqwest::multipart::Part::bytes(data)
            .file_name(file.name.clone())
            .mime_str(&file.mime_type)
            .unwrap_or_else(|_| reqwest::multipart::Part::bytes(Vec::new()));

        let form = reqwest::multipart::Form::new()
            .part("file", part)
            .text("fileId", file.id.clone())
            .text("fileName", file.name.clone())
            .text("fileSize", file.size.to_string());

        let response = self.client
            .post(&url)
            .multipart(form)
            .send()
            .await?;

        if !response.status().is_success() {
            return Err(ProtocolError::InvalidResponse(
                format!("Upload failed: HTTP {}", response.status())
            ));
        }

        if let Some(cb) = progress {
            cb(file.size, file.size);
        }

        Ok(())
    }

    /// Uploads a file chunk to a peer.
    ///
    /// For chunked transfers of large files.
    #[allow(clippy::too_many_arguments)]
    ///
    /// # Arguments
    ///
    /// * `peer` - Target peer device
    /// * `session_id` - Session identifier
    /// * `file` - File metadata
    /// * `chunk_index` - Index of this chunk
    /// * `offset` - Byte offset in the file
    /// * `data` - Chunk content
    /// * `progress` - Optional progress callback
    ///
    /// # Returns
    ///
    /// `Ok(())` on successful chunk upload.
    pub async fn upload_chunk(
        &self,
        peer: &PeerDevice,
        session_id: &str,
        file: &TransferFile,
        chunk_index: u32,
        offset: u64,
        data: Vec<u8>,
        progress: Option<ProgressCallback>,
    ) -> std::result::Result<(), ProtocolError> {
        let url = format!(
            "{}/api/upload/{}/chunk",
            peer.http_url(),
            session_id
        );

        let chunk_size = data.len() as u64;

        // Create chunk metadata
        let metadata = ChunkMetadata {
            file_id: file.id.clone(),
            chunk_index,
            offset,
            size: chunk_size,
        };

        let part = reqwest::multipart::Part::bytes(data)
            .file_name(format!("chunk_{}", chunk_index))
            .mime_str("application/octet-stream")
            .unwrap();

        let form = reqwest::multipart::Form::new()
            .part("chunk", part)
            .text("metadata", serde_json::to_string(&metadata).unwrap());

        let response = self.client
            .post(&url)
            .multipart(form)
            .send()
            .await?;

        if !response.status().is_success() {
            return Err(ProtocolError::InvalidResponse(
                format!("Chunk upload failed: HTTP {}", response.status())
            ));
        }

        // Report progress
        if let Some(cb) = progress {
            cb(offset + chunk_size, file.size);
        }

        Ok(())
    }

    /// Checks if a peer is reachable.
    ///
    /// Sends a ping request to verify connectivity.
    pub async fn ping_peer(&self, peer: &PeerDevice) -> std::result::Result<bool, ProtocolError> {
        let url = peer.ping_url();

        let response = self.client
            .get(&url)
            .send()
            .await?;

        Ok(response.status().is_success())
    }
}

/// Metadata for a file chunk.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChunkMetadata {
    /// File identifier
    pub file_id: String,
    /// Chunk index
    pub chunk_index: u32,
    /// Byte offset in file
    pub offset: u64,
    /// Chunk size in bytes
    pub size: u64,
}

/// Default implementation for tests.
impl Default for TransferProtocol {
    fn default() -> Self {
        Self::new(Duration::from_secs(300))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_chunk_metadata_serialization() {
        let metadata = ChunkMetadata {
            file_id: "file-1".to_string(),
            chunk_index: 0,
            offset: 0,
            size: 1024,
        };

        let json = serde_json::to_string(&metadata).unwrap();
        assert!(json.contains("file-1"));
        assert!(json.contains("chunk_index"));
    }
}
