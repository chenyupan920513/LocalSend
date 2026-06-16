//! Core events for the event system.
//!
//! Events are emitted from the Rust core to the frontend UI layer
//! through the [`EventSender`](crate::capabilities::EventSender) trait.

use serde::{Deserialize, Serialize};

use super::{PeerDevice, TransferFile};

/// Core event types.
///
/// All events that can be emitted from the Rust core to the frontend.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum CoreEvent {
    // ==================== Device Discovery Events ====================

    /// A new peer device was discovered.
    #[serde(rename = "peer-discovered")]
    PeerDiscovered {
        /// The discovered peer device
        peer: PeerDevice,
    },

    /// A peer device went offline or timed out.
    #[serde(rename = "peer-lost")]
    PeerLost {
        /// The ID of the lost peer
        peer_id: String,
    },

    /// A peer device's information was updated.
    #[serde(rename = "peer-updated")]
    PeerUpdated {
        /// The updated peer device
        peer: PeerDevice,
    },

    // ==================== Transfer Events ====================

    /// Transfer progress update.
    #[serde(rename = "transfer-progress")]
    TransferProgress {
        /// Session identifier
        session_id: String,
        /// Current file index
        file_index: u64,
        /// Bytes transferred so far
        transferred: u64,
        /// Total bytes to transfer
        total: u64,
        /// Transfer speed in bytes per second
        speed_bps: Option<u64>,
        /// Estimated time remaining in seconds
        eta_seconds: Option<u64>,
    },

    /// Transfer completed successfully.
    #[serde(rename = "transfer-completed")]
    TransferCompleted {
        /// Session identifier
        session_id: String,
    },

    /// Transfer failed with an error.
    #[serde(rename = "transfer-failed")]
    TransferFailed {
        /// Session identifier
        session_id: String,
        /// Error message
        error: String,
    },

    /// Transfer was cancelled by user.
    #[serde(rename = "transfer-cancelled")]
    TransferCancelled {
        /// Session identifier
        session_id: String,
    },

    /// Overall session progress update (across all files).
    #[serde(rename = "transfer-session-progress")]
    TransferSessionProgress {
        /// Session identifier
        session_id: String,
        /// Bytes transferred so far across all files
        transferred: u64,
        /// Total bytes to transfer across all files
        total: u64,
        /// Transfer speed in bytes per second
        speed_bps: Option<u64>,
        /// Estimated time remaining in seconds
        eta_seconds: Option<u64>,
    },

    // ==================== Incoming Request Events ====================

    /// Received an incoming file transfer request.
    #[serde(rename = "incoming-request")]
    IncomingRequest {
        /// Unique request identifier
        request_id: String,
        /// Sending peer device
        peer: PeerDevice,
        /// Files to receive
        files: Vec<TransferFile>,
        /// Total size of all files
        total_size: u64,
    },

    /// Transfer request was accepted by the receiver.
    #[serde(rename = "request-accepted")]
    RequestAccepted {
        /// Request identifier
        request_id: String,
    },

    /// Transfer request was rejected by the receiver.
    #[serde(rename = "request-rejected")]
    RequestRejected {
        /// Request identifier
        request_id: String,
        /// Rejection reason if provided
        reason: Option<String>,
    },

    // ==================== Server Events ====================

    /// HTTP server started.
    #[serde(rename = "server-started")]
    ServerStarted {
        /// Server port
        port: u16,
    },

    /// HTTP server stopped.
    #[serde(rename = "server-stopped")]
    ServerStopped,

    /// Discovery service started.
    #[serde(rename = "discovery-started")]
    DiscoveryStarted,

    /// Discovery service stopped.
    #[serde(rename = "discovery-stopped")]
    DiscoveryStopped,

    // ==================== System Events ====================

    /// Core service started.
    #[serde(rename = "core-started")]
    CoreStarted {
        /// Local device ID
        device_id: String,
    },

    /// Core service stopped.
    #[serde(rename = "core-stopped")]
    CoreStopped,

    /// Generic error event.
    #[serde(rename = "error")]
    Error {
        /// Error message
        message: String,
    },
}

impl CoreEvent {
    /// Returns a human-readable event type name.
    pub fn event_type(&self) -> &'static str {
        match self {
            CoreEvent::PeerDiscovered { .. } => "peer-discovered",
            CoreEvent::PeerLost { .. } => "peer-lost",
            CoreEvent::PeerUpdated { .. } => "peer-updated",
            CoreEvent::TransferProgress { .. } => "transfer-progress",
            CoreEvent::TransferCompleted { .. } => "transfer-completed",
            CoreEvent::TransferFailed { .. } => "transfer-failed",
            CoreEvent::TransferCancelled { .. } => "transfer-cancelled",
            CoreEvent::TransferSessionProgress { .. } => "transfer-session-progress",
            CoreEvent::IncomingRequest { .. } => "incoming-request",
            CoreEvent::RequestAccepted { .. } => "request-accepted",
            CoreEvent::RequestRejected { .. } => "request-rejected",
            CoreEvent::ServerStarted { .. } => "server-started",
            CoreEvent::ServerStopped => "server-stopped",
            CoreEvent::DiscoveryStarted => "discovery-started",
            CoreEvent::DiscoveryStopped => "discovery-stopped",
            CoreEvent::CoreStarted { .. } => "core-started",
            CoreEvent::CoreStopped => "core-stopped",
            CoreEvent::Error { .. } => "error",
        }
    }

    /// Returns the session ID if this event is related to a transfer session.
    pub fn session_id(&self) -> Option<&str> {
        match self {
            CoreEvent::TransferProgress { session_id, .. }
            | CoreEvent::TransferCompleted { session_id, .. }
            | CoreEvent::TransferFailed { session_id, .. }
            | CoreEvent::TransferCancelled { session_id, .. }
            | CoreEvent::TransferSessionProgress { session_id, .. } => Some(session_id),
            CoreEvent::IncomingRequest { request_id, .. }
            | CoreEvent::RequestAccepted { request_id, .. }
            | CoreEvent::RequestRejected { request_id, .. } => Some(request_id),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Platform;

    fn create_test_peer() -> PeerDevice {
        PeerDevice {
            id: "test-peer".to_string(),
            name: "Test Peer".to_string(),
            platform: Platform::Macos,
            host: "192.168.1.100".to_string(),
            port: 53317,
            last_seen: 0,
        }
    }

    #[test]
    fn test_event_type() {
        let peer = create_test_peer();
        let event = CoreEvent::PeerDiscovered { peer };
        assert_eq!(event.event_type(), "peer-discovered");
    }

    #[test]
    fn test_session_id_extraction() {
        let progress_event = CoreEvent::TransferProgress {
            session_id: "session-1".to_string(),
            file_index: 0,
            transferred: 100,
            total: 1000,
            speed_bps: None,
            eta_seconds: None,
        };
        assert_eq!(progress_event.session_id(), Some("session-1"));

        let peer_event = CoreEvent::PeerDiscovered {
            peer: create_test_peer(),
        };
        assert_eq!(peer_event.session_id(), None);
    }

    #[test]
    fn test_event_serialization() {
        let event = CoreEvent::TransferCompleted {
            session_id: "session-123".to_string(),
        };
        let json = serde_json::to_string(&event).unwrap();
        assert!(json.contains("transfer-completed"));
        assert!(json.contains("session-123"));
    }
}
