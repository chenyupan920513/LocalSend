//! Transfer-related data models.
//!
//! Models for file transfer sessions and related data.

use serde::{Deserialize, Serialize};

use super::PeerDevice;

/// File to transfer.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferFile {
    /// Unique identifier for this file within a session
    pub id: String,
    /// File name (without path)
    pub name: String,
    /// File size in bytes
    pub size: u64,
    /// MIME type
    pub mime_type: String,
    /// Local file path (for sending)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// Base64-encoded file data (for small files)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<String>,
    /// File checksum (for integrity verification)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checksum: Option<String>,
}

impl TransferFile {
    /// Creates a new transfer file.
    pub fn new(id: String, name: String, size: u64, mime_type: String) -> Self {
        Self {
            id,
            name,
            size,
            mime_type,
            path: None,
            data: None,
            checksum: None,
        }
    }

    /// Sets the local file path.
    pub fn with_path(mut self, path: impl Into<String>) -> Self {
        self.path = Some(path.into());
        self
    }

    /// Sets the base64-encoded data.
    pub fn with_data(mut self, data: impl Into<String>) -> Self {
        self.data = Some(data.into());
        self
    }

    /// Sets the checksum.
    pub fn with_checksum(mut self, checksum: impl Into<String>) -> Self {
        self.checksum = Some(checksum.into());
        self
    }
}

/// Transfer status.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TransferStatus {
    /// Waiting to start
    Pending,
    /// Currently transferring
    InProgress,
    /// Transfer completed successfully
    Completed,
    /// Transfer failed
    Failed,
    /// Transfer cancelled by user
    Cancelled,
}

/// Transfer direction.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TransferDirection {
    /// Sending files to a peer
    Send,
    /// Receiving files from a peer
    Receive,
}

/// Session state for state machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SessionState {
    /// Waiting for acceptance
    Pending,
    /// Negotiating transfer details
    Negotiating,
    /// Transfer in progress
    Transferring,
    /// Transfer paused
    Paused,
    /// Transfer completed
    Completed,
    /// Transfer failed
    Failed,
    /// Transfer cancelled
    Cancelled,
}

impl SessionState {
    /// Checks if this state can transition to the target state.
    pub fn can_transition_to(&self, next: SessionState) -> bool {
        use SessionState::*;

        match self {
            Pending => matches!(next, Negotiating | Cancelled),
            Negotiating => matches!(next, Transferring | Failed | Cancelled),
            Transferring => matches!(next, Completed | Failed | Cancelled | Paused),
            Paused => matches!(next, Transferring | Cancelled),
            Completed | Failed | Cancelled => false,
        }
    }

    /// Returns true if the session is in a terminal state.
    pub fn is_terminal(&self) -> bool {
        matches!(
            self,
            SessionState::Completed | SessionState::Failed | SessionState::Cancelled
        )
    }
}

/// Transfer session.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferSession {
    /// Unique session identifier
    pub id: String,
    /// Files in this transfer
    pub files: Vec<TransferFile>,
    /// Total size in bytes
    pub total_size: u64,
    /// Bytes transferred so far
    pub transferred_size: u64,
    /// Current status
    pub status: TransferStatus,
    /// Current state (for state machine)
    pub state: SessionState,
    /// Transfer direction
    pub direction: TransferDirection,
    /// Remote peer
    pub peer: PeerDevice,
    /// Creation timestamp (Unix epoch)
    pub created_at: i64,
    /// Last update timestamp (Unix epoch)
    pub updated_at: i64,
    /// Error message if failed
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

impl TransferSession {
    /// Creates a new transfer session.
    pub fn new(
        id: String,
        files: Vec<TransferFile>,
        direction: TransferDirection,
        peer: PeerDevice,
    ) -> Self {
        let now = chrono::Utc::now().timestamp();
        let total_size = files.iter().map(|f| f.size).sum();

        Self {
            id,
            files,
            total_size,
            transferred_size: 0,
            status: TransferStatus::Pending,
            state: SessionState::Pending,
            direction,
            peer,
            created_at: now,
            updated_at: now,
            error: None,
        }
    }

    /// Returns the progress as a percentage (0.0 to 1.0).
    pub fn progress(&self) -> f32 {
        if self.total_size == 0 {
            return 0.0;
        }
        self.transferred_size as f32 / self.total_size as f32
    }

    /// Returns true if the session is pending.
    pub fn is_pending(&self) -> bool {
        matches!(
            self.state,
            SessionState::Pending | SessionState::Negotiating
        ) || matches!(self.status, TransferStatus::Pending | TransferStatus::InProgress)
    }

    /// Updates the transferred size.
    pub fn update_progress(&mut self, transferred: u64) {
        self.transferred_size = transferred;
        self.updated_at = chrono::Utc::now().timestamp();
    }

    /// Marks the session as in progress.
    pub fn start(&mut self) {
        self.status = TransferStatus::InProgress;
        self.state = SessionState::Transferring;
        self.updated_at = chrono::Utc::now().timestamp();
    }

    /// Marks the session as completed.
    pub fn complete(&mut self) {
        self.status = TransferStatus::Completed;
        self.state = SessionState::Completed;
        self.transferred_size = self.total_size;
        self.updated_at = chrono::Utc::now().timestamp();
    }

    /// Marks the session as failed.
    pub fn fail(&mut self, error: impl Into<String>) {
        self.status = TransferStatus::Failed;
        self.state = SessionState::Failed;
        self.error = Some(error.into());
        self.updated_at = chrono::Utc::now().timestamp();
    }

    /// Marks the session as cancelled.
    pub fn cancel(&mut self) {
        self.status = TransferStatus::Cancelled;
        self.state = SessionState::Cancelled;
        self.updated_at = chrono::Utc::now().timestamp();
    }
}

/// Checkpoint for resume functionality.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionCheckpoint {
    /// Session identifier
    pub session_id: String,
    /// Current file index in the file list
    pub file_index: u64,
    /// Current chunk index within the file
    pub chunk_index: u32,
    /// Bytes transferred in current file
    pub transferred: u64,
    /// Checkpoint creation timestamp
    pub created_at: i64,
}

impl SessionCheckpoint {
    /// Creates a new checkpoint for a session.
    pub fn new(session_id: String) -> Self {
        Self {
            session_id,
            file_index: 0,
            chunk_index: 0,
            transferred: 0,
            created_at: chrono::Utc::now().timestamp(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IncomingTransferRequest {
    pub session_id: String,
    pub peer: PeerDevice,
    pub files: Vec<TransferFile>,
    pub total_size: u64,
    pub created_at: i64,
}

impl IncomingTransferRequest {
    /// Creates a new incoming transfer request.
    pub fn new(session_id: String, peer: PeerDevice, files: Vec<TransferFile>) -> Self {
        let total_size = files.iter().map(|f| f.size).sum();
        Self {
            session_id,
            peer,
            files,
            total_size,
            created_at: chrono::Utc::now().timestamp(),
        }
    }

    /// Returns the number of files.
    pub fn file_count(&self) -> usize {
        self.files.len()
    }
}

/// Received file record.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReceivedFile {
    /// File identifier
    pub id: String,
    /// File name
    pub name: String,
    /// File size
    pub size: u64,
    /// Local storage path
    pub path: String,
    /// Reception timestamp
    pub received_at: i64,
    /// Source peer ID
    pub from_peer: String,
}

/// UDP broadcast message.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum BroadcastMessage {
    /// Device announcement
    #[serde(rename = "announce")]
    Announce { device: super::LocalDevice },

    /// Device leaving
    #[serde(rename = "bye")]
    Bye { device_id: String },
}

/// HTTP ping response.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PingResponse {
    /// Device information
    pub device: super::LocalDevice,
    /// Ping successful
    pub success: bool,
}

/// Send request body.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SendRequest {
    /// Device ID of the sender
    pub device_id: String,
    /// Device name of the sender
    pub device_name: String,
    /// Session identifier
    pub session_id: String,
    /// Files to send
    pub files: Vec<TransferFile>,
    /// Total size in bytes
    pub total_size: u64,
}

/// Send response.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SendResponse {
    /// Whether the request was accepted
    pub accepted: bool,
    /// Rejection reason if not accepted
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Platform;

    #[test]
    fn test_session_state_transitions() {
        use SessionState::*;

        assert!(Pending.can_transition_to(Negotiating));
        assert!(Pending.can_transition_to(Cancelled));
        assert!(!Pending.can_transition_to(Transferring));

        assert!(Negotiating.can_transition_to(Transferring));
        assert!(Negotiating.can_transition_to(Failed));

        assert!(Transferring.can_transition_to(Completed));
        assert!(Transferring.can_transition_to(Paused));
        assert!(!Transferring.can_transition_to(Pending));

        assert!(!Completed.can_transition_to(Pending));
        assert!(Completed.is_terminal());
    }

    #[test]
    fn test_transfer_session_progress() {
        let peer = PeerDevice {
            id: "peer".to_string(),
            name: "Peer".to_string(),
            platform: Platform::Macos,
            host: "127.0.0.1".to_string(),
            port: 53317,
            last_seen: 0,
        };

        let session = TransferSession::new(
            "session-1".to_string(),
            vec![
                TransferFile::new("f1".to_string(), "file1.txt".to_string(), 100, "text/plain".to_string()),
                TransferFile::new("f2".to_string(), "file2.txt".to_string(), 200, "text/plain".to_string()),
            ],
            TransferDirection::Send,
            peer,
        );

        assert_eq!(session.total_size, 300);
        assert_eq!(session.progress(), 0.0);
        assert!(session.is_pending());
    }
}
