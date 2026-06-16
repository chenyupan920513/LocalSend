//! Data models shared between frontend and backend
//!
//! These models mirror the TypeScript types in types/transfer.ts

use serde::{Deserialize, Serialize};

/// Supported platforms
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Platform {
    Android,
    Ios,
    Macos,
    Windows,
    Web,
}

/// Local device information
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalDevice {
    pub id: String,
    pub name: String,
    pub platform: Platform,
    pub host: String,
    pub port: u16,
}

/// Discovered peer device
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PeerDevice {
    pub id: String,
    pub name: String,
    pub platform: Platform,
    pub host: String,
    pub port: u16,
    pub last_seen: i64,
}

/// File to transfer
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferFile {
    pub id: String,
    pub name: String,
    pub size: u64,
    pub mime_type: String,
    pub path: Option<String>,
    #[serde(default)]
    pub data: Option<String>, // Base64 encoded for IPC
}

/// Transfer session status
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum TransferStatus {
    Pending,
    InProgress,
    Completed,
    Failed,
    Cancelled,
}

/// Transfer session
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferSession {
    pub id: String,
    pub files: Vec<TransferFile>,
    pub total_size: u64,
    pub transferred_size: u64,
    pub status: TransferStatus,
    pub direction: TransferDirection,
    pub peer: PeerDevice,
    pub created_at: i64,
    pub error: Option<String>,
}

/// Transfer direction
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum TransferDirection {
    Send,
    Receive,
}

/// Incoming transfer request
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IncomingTransferRequest {
    pub session_id: String,
    pub peer: PeerDevice,
    pub files: Vec<TransferFile>,
    pub total_size: u64,
    pub created_at: i64,
}

/// Received file record
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReceivedFile {
    pub id: String,
    pub name: String,
    pub size: u64,
    pub path: String,
    pub received_at: i64,
    pub from_peer: String,
}

/// UDP broadcast message
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum BroadcastMessage {
    #[serde(rename = "announce")]
    Announce { device: LocalDevice },
    #[serde(rename = "bye")]
    Bye { device_id: String },
}

/// HTTP ping response
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PingResponse {
    pub device: LocalDevice,
    pub success: bool,
}

/// Send request body
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SendRequest {
    pub session_id: String,
    pub files: Vec<TransferFile>,
    pub total_size: u64,
}

/// Send response
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SendResponse {
    pub accepted: bool,
    pub reason: Option<String>,
}

/// Device info for server initialization
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceInfo {
    pub id: String,
    pub name: String,
    pub platform: Platform,
    pub ip: Option<String>,
}

/// File picker options
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FilePickerOptions {
    pub multiple: bool,
    pub filters: Vec<FileFilter>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileFilter {
    pub name: String,
    pub extensions: Vec<String>,
}

/// Event payloads sent to frontend
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "event", content = "payload")]
pub enum FrontendEvent {
    #[serde(rename = "peer-discovered")]
    PeerDiscovered { peer: PeerDevice },
    #[serde(rename = "peer-lost")]
    PeerLost { peer_id: String },
    #[serde(rename = "incoming-request")]
    IncomingRequest { request: IncomingTransferRequest },
    #[serde(rename = "transfer-progress")]
    TransferProgress {
        session_id: String,
        transferred: u64,
        total: u64,
    },
    #[serde(rename = "transfer-complete")]
    TransferComplete { session_id: String },
    #[serde(rename = "transfer-failed")]
    TransferFailed {
        session_id: String,
        error: String,
    },
}

impl LocalDevice {
    pub fn new(id: String, name: String, platform: Platform, host: String, port: u16) -> Self {
        Self {
            id,
            name,
            platform,
            host,
            port,
        }
    }
}

impl PeerDevice {
    pub fn from_local(device: &LocalDevice) -> Self {
        Self {
            id: device.id.clone(),
            name: device.name.clone(),
            platform: device.platform.clone(),
            host: device.host.clone(),
            port: device.port,
            last_seen: chrono::Utc::now().timestamp(),
        }
    }
}
