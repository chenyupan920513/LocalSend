//! Error handling for the core library.
//!
//! All errors are consolidated into [`CoreError`], which provides
//! detailed error information and can be easily serialized for IPC.

use thiserror::Error;

/// Core error type for all library operations.
///
/// This error type is designed to:
///
/// - Provide clear, actionable error messages
/// - Support serialization for cross-process communication
/// - Convert from common error types (IO, serialization, etc.)
///
/// # Categories
///
/// ## Network Errors
/// - `Network` - General network failures
/// - `ConnectionRefused` - Target device not accepting connections
/// - `Timeout` - Operation timed out
///
/// ## IO Errors
/// - `Io` - File system errors
/// - `FileNotFound` - Requested file does not exist
/// - `PermissionDenied` - Insufficient permissions
///
/// ## Transfer Errors
/// - `TransferFailed` - Transfer could not complete
/// - `TransferCancelled` - User cancelled the transfer
/// - `ChecksumMismatch` - File integrity check failed
///
/// ## Session Errors
/// - `SessionNotFound` - Referenced session does not exist
/// - `SessionExists` - Attempted to create duplicate session
///
/// ## Platform Errors
/// - `Platform` - Platform-specific error
/// - `Unsupported` - Operation not supported on this platform
///
/// ## Security Errors
/// - `Security` - Security policy violation
/// - `DeviceNotPaired` - Device requires pairing first
#[derive(Debug, Error, Clone)]
pub enum CoreError {
    // ==================== Network Errors ====================
    /// General network error
    #[error("Network error: {0}")]
    Network(String),

    /// Connection was refused by the target
    #[error("Connection refused: {0}:{1}")]
    ConnectionRefused(String, u16),

    /// Operation timed out
    #[error("Timeout: {0}")]
    Timeout(String),

    // ==================== IO Errors ====================
    /// IO error from the file system
    #[error("IO error: {0}")]
    Io(String),

    /// Requested file was not found
    #[error("File not found: {0}")]
    FileNotFound(String),

    /// Permission denied for the operation
    #[error("Permission denied: {0}")]
    PermissionDenied(String),

    // ==================== Transfer Errors ====================
    /// Transfer failed due to an error
    #[error("Transfer failed: {0}")]
    TransferFailed(String),

    /// Transfer was cancelled by user
    #[error("Transfer cancelled: {0}")]
    TransferCancelled(String),

    /// File checksum verification failed
    #[error("Invalid checksum: expected {expected}, got {actual}")]
    ChecksumMismatch {
        expected: String,
        actual: String,
    },

    // ==================== Session Errors ====================
    /// Referenced session does not exist
    #[error("Session not found: {0}")]
    SessionNotFound(String),

    /// Attempted to create a session that already exists
    #[error("Session already exists: {0}")]
    SessionExists(String),

    /// Invalid session state transition
    #[error("Invalid state transition: {0}")]
    InvalidStateTransition(String),

    // ==================== Platform Errors ====================
    /// Platform-specific error
    #[error("Platform error: {0}")]
    Platform(String),

    /// Operation not supported on this platform
    #[error("Unsupported operation: {0}")]
    Unsupported(String),

    // ==================== Security Errors ====================
    /// Security policy violation
    #[error("Security error: {0}")]
    Security(String),

    /// Device is not paired
    #[error("Device not paired: {0}")]
    DeviceNotPaired(String),

    // ==================== Serialization Errors ====================
    /// JSON serialization/deserialization error
    #[error("Serialization error: {0}")]
    Serialization(String),

    // ==================== Storage Errors ====================
    /// Storage operation failed
    #[error("Storage error: {0}")]
    Storage(String),

    // ==================== Discovery Errors ====================
    /// Discovery service is not running
    #[error("Discovery not running")]
    DiscoveryNotRunning,

    /// Discovery service is already running
    #[error("Discovery already running")]
    DiscoveryAlreadyRunning,

    // ==================== Server Errors ====================
    /// Server error
    #[error("Server error: {0}")]
    ServerError(String),

    /// Server is not running
    #[error("Server not running")]
    ServerNotRunning,

    /// Server is already running
    #[error("Server already running")]
    ServerAlreadyRunning,
}

/// Result type alias for core operations.
pub type Result<T> = std::result::Result<T, CoreError>;

// Implement conversion to string for IPC
impl From<CoreError> for String {
    fn from(err: CoreError) -> Self {
        err.to_string()
    }
}

// Implement conversions from external error types
impl From<std::io::Error> for CoreError {
    fn from(err: std::io::Error) -> Self {
        CoreError::Io(err.to_string())
    }
}

impl From<serde_json::Error> for CoreError {
    fn from(err: serde_json::Error) -> Self {
        CoreError::Serialization(err.to_string())
    }
}
