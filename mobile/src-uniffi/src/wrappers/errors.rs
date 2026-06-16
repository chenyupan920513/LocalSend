// Error wrappers - all 26 CoreError variants + HttpServerError

use ::lscore as core_impl;

#[derive(uniffi::Enum, Clone, Debug, thiserror::Error)]
pub enum CoreError {
    #[error("Network: {0}")]
    Network(String),
    #[error("Connection refused: {0}:{1}")]
    ConnectionRefused(String, u16),
    #[error("Timeout: {0}")]
    Timeout(String),
    #[error("IO: {0}")]
    Io(String),
    #[error("File not found: {0}")]
    FileNotFound(String),
    #[error("Permission denied: {0}")]
    PermissionDenied(String),
    #[error("Transfer failed: {0}")]
    TransferFailed(String),
    #[error("Transfer cancelled: {0}")]
    TransferCancelled(String),
    #[error("Checksum mismatch: expected {expected}, got {actual}")]
    ChecksumMismatch { expected: String, actual: String },
    #[error("Session not found: {0}")]
    SessionNotFound(String),
    #[error("Session exists: {0}")]
    SessionExists(String),
    #[error("Invalid state transition: {0}")]
    InvalidStateTransition(String),
    #[error("Platform: {0}")]
    Platform(String),
    #[error("Unsupported: {0}")]
    Unsupported(String),
    #[error("Security: {0}")]
    Security(String),
    #[error("Device not paired: {0}")]
    DeviceNotPaired(String),
    #[error("Serialization: {0}")]
    Serialization(String),
    #[error("Storage: {0}")]
    Storage(String),
    #[error("Discovery not running")]
    DiscoveryNotRunning,
    #[error("Discovery already running")]
    DiscoveryAlreadyRunning,
    #[error("Server error: {0}")]
    ServerError(String),
    #[error("Server not running")]
    ServerNotRunning,
    #[error("Server already running")]
    ServerAlreadyRunning,
}

impl From<core_impl::CoreError> for CoreError {
    fn from(e: core_impl::CoreError) -> Self {
        match e {
            core_impl::CoreError::Network(s) => Self::Network(s),
            core_impl::CoreError::ConnectionRefused(s, p) => Self::ConnectionRefused(s, p),
            core_impl::CoreError::Timeout(s) => Self::Timeout(s),
            core_impl::CoreError::Io(s) => Self::Io(s),
            core_impl::CoreError::FileNotFound(s) => Self::FileNotFound(s),
            core_impl::CoreError::PermissionDenied(s) => Self::PermissionDenied(s),
            core_impl::CoreError::TransferFailed(s) => Self::TransferFailed(s),
            core_impl::CoreError::TransferCancelled(s) => Self::TransferCancelled(s),
            core_impl::CoreError::ChecksumMismatch { expected, actual } => {
                Self::ChecksumMismatch { expected, actual }
            }
            core_impl::CoreError::SessionNotFound(s) => Self::SessionNotFound(s),
            core_impl::CoreError::SessionExists(s) => Self::SessionExists(s),
            core_impl::CoreError::InvalidStateTransition(s) => Self::InvalidStateTransition(s),
            core_impl::CoreError::Platform(s) => Self::Platform(s),
            core_impl::CoreError::Unsupported(s) => Self::Unsupported(s),
            core_impl::CoreError::Security(s) => Self::Security(s),
            core_impl::CoreError::DeviceNotPaired(s) => Self::DeviceNotPaired(s),
            core_impl::CoreError::Serialization(s) => Self::Serialization(s),
            core_impl::CoreError::Storage(s) => Self::Storage(s),
            core_impl::CoreError::DiscoveryNotRunning => Self::DiscoveryNotRunning,
            core_impl::CoreError::DiscoveryAlreadyRunning => Self::DiscoveryAlreadyRunning,
            core_impl::CoreError::ServerError(s) => Self::ServerError(s),
            core_impl::CoreError::ServerNotRunning => Self::ServerNotRunning,
            core_impl::CoreError::ServerAlreadyRunning => Self::ServerAlreadyRunning,
        }
    }
}

#[derive(uniffi::Enum, Clone, Debug, thiserror::Error)]
pub enum HttpServerError {
    #[error("Generic: {0}")]
    Generic(String),
    #[error("Already running")]
    AlreadyRunning,
    #[error("Not running")]
    NotRunning,
    #[error("Request not found: {0}")]
    RequestNotFound(String),
    #[error("Invalid request: {0}")]
    InvalidRequest(String),
}

impl From<core_impl::HttpServerError> for HttpServerError {
    fn from(e: core_impl::HttpServerError) -> Self {
        match e {
            core_impl::HttpServerError::IoError(io) => Self::Generic(io.to_string()),
            core_impl::HttpServerError::AlreadyRunning => Self::AlreadyRunning,
            core_impl::HttpServerError::NotRunning => Self::NotRunning,
            core_impl::HttpServerError::RequestNotFound(s) => Self::RequestNotFound(s),
            core_impl::HttpServerError::InvalidRequest(s) => Self::InvalidRequest(s),
        }
    }
}
