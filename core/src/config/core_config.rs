//! Core configuration.
//!
//! Provides configuration options for the LocalSend core.

use std::time::Duration;

/// Core configuration.
///
/// This struct contains all configuration options for the LocalSend core.
/// Default values match the original LocalSend protocol.
#[derive(Debug, Clone)]
pub struct CoreConfig {
    // ==================== Discovery Configuration ====================

    /// UDP broadcast port for device discovery.
    ///
    /// Default: 53318
    pub discovery_port: u16,

    /// Interval between UDP broadcast announcements.
    ///
    /// Default: 5 seconds
    pub broadcast_interval: Duration,

    /// Timeout before a peer is considered offline.
    ///
    /// Default: 15 seconds
    pub peer_timeout: Duration,

    // ==================== Transfer Configuration ====================

    /// HTTP server port for file transfer.
    ///
    /// Default: 53317
    pub http_port: u16,

    /// Chunk size for file transfer (bytes).
    ///
    /// Default: 64 KB (65536 bytes)
    pub chunk_size: u64,

    /// Maximum number of concurrent transfers.
    ///
    /// Default: 3
    pub max_concurrent_transfers: usize,

    /// Transfer timeout.
    ///
    /// Default: 5 minutes
    pub transfer_timeout: Duration,

    // ==================== Storage Configuration ====================

    /// Directory name for received files (within download directory).
    ///
    /// Default: "LocalSend"
    pub received_dir_name: String,

    /// Maximum number of transfer history entries to keep.
    ///
    /// Default: 100
    pub max_history_count: usize,

    // ==================== Security Configuration ====================

    /// Whether devices must be paired before transfer.
    ///
    /// Default: false
    pub require_pairing: bool,

    /// Whether to verify file checksums after transfer.
    ///
    /// Default: true
    pub verify_checksum: bool,
}

impl Default for CoreConfig {
    fn default() -> Self {
        Self {
            // Discovery
            discovery_port: 53318,
            broadcast_interval: Duration::from_secs(5),
            peer_timeout: Duration::from_secs(15),

            // Transfer
            http_port: 53317,
            chunk_size: 64 * 1024, // 64 KB
            max_concurrent_transfers: 3,
            transfer_timeout: Duration::from_secs(300), // 5 minutes

            // Storage
            received_dir_name: "LocalSend".to_string(),
            max_history_count: 100,

            // Security
            require_pairing: false,
            verify_checksum: true,
        }
    }
}

impl CoreConfig {
    /// Creates a new configuration with default values.
    pub fn new() -> Self {
        Self::default()
    }

    /// Loads configuration from environment variables.
    ///
    /// Environment variables:
    /// - `LOCALSEND_DISCOVERY_PORT` - UDP discovery port
    /// - `LOCALSEND_HTTP_PORT` - HTTP server port
    /// - `LOCALSEND_CHUNK_SIZE` - Transfer chunk size in bytes
    /// - `LOCALSEND_MAX_CONCURRENT` - Maximum concurrent transfers
    /// - `LOCALSEND_REQUIRE_PAIRING` - Enable pairing requirement ("true"/"false")
    pub fn from_env() -> Self {
        let mut config = Self::default();

        if let Ok(port) = std::env::var("LOCALSEND_DISCOVERY_PORT") {
            if let Ok(port) = port.parse() {
                config.discovery_port = port;
            }
        }

        if let Ok(port) = std::env::var("LOCALSEND_HTTP_PORT") {
            if let Ok(port) = port.parse() {
                config.http_port = port;
            }
        }

        if let Ok(size) = std::env::var("LOCALSEND_CHUNK_SIZE") {
            if let Ok(size) = size.parse() {
                config.chunk_size = size;
            }
        }

        if let Ok(max) = std::env::var("LOCALSEND_MAX_CONCURRENT") {
            if let Ok(max) = max.parse() {
                config.max_concurrent_transfers = max;
            }
        }

        if let Ok(val) = std::env::var("LOCALSEND_REQUIRE_PAIRING") {
            if val.eq_ignore_ascii_case("true") || val == "1" {
                config.require_pairing = true;
            }
        }

        config
    }

    /// Sets the discovery port.
    pub fn with_discovery_port(mut self, port: u16) -> Self {
        self.discovery_port = port;
        self
    }

    /// Sets the HTTP port.
    pub fn with_http_port(mut self, port: u16) -> Self {
        self.http_port = port;
        self
    }

    /// Sets the chunk size.
    pub fn with_chunk_size(mut self, size: u64) -> Self {
        self.chunk_size = size;
        self
    }

    /// Enables or disables pairing requirement.
    pub fn with_require_pairing(mut self, require: bool) -> Self {
        self.require_pairing = require;
        self
    }

    /// Validates the configuration.
    ///
    /// # Errors
    ///
    /// Returns an error if any configuration value is invalid.
    pub fn validate(&self) -> Result<(), String> {
        if self.chunk_size == 0 {
            return Err("chunk_size must be greater than 0".to_string());
        }

        if self.max_concurrent_transfers == 0 {
            return Err("max_concurrent_transfers must be greater than 0".to_string());
        }

        if self.received_dir_name.is_empty() {
            return Err("received_dir_name cannot be empty".to_string());
        }

        Ok(())
    }

    /// Creates a test configuration with random ports to avoid conflicts.
    pub fn test() -> Self {
        use rand::Rng;
        let mut rng = rand::rng();

        // Generate random ports in the ephemeral port range (49152-65535)
        let discovery_port: u16 = rng.random_range(49152..65535);
        let http_port: u16 = rng.random_range(49152..65535);

        Self {
            discovery_port,
            broadcast_interval: Duration::from_millis(100),
            peer_timeout: Duration::from_secs(1),
            http_port,
            chunk_size: 1024,
            max_concurrent_transfers: 1,
            transfer_timeout: Duration::from_secs(5),
            received_dir_name: "LocalSend".to_string(),
            max_history_count: 10,
            require_pairing: false,
            verify_checksum: false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_default_config() {
        let config = CoreConfig::default();
        assert_eq!(config.discovery_port, 53318);
        assert_eq!(config.http_port, 53317);
        assert_eq!(config.chunk_size, 64 * 1024);
        assert!(!config.require_pairing);
        assert!(config.verify_checksum);
    }

    #[test]
    fn test_config_builder() {
        let config = CoreConfig::new()
            .with_discovery_port(12345)
            .with_http_port(8080)
            .with_chunk_size(1024)
            .with_require_pairing(true);

        assert_eq!(config.discovery_port, 12345);
        assert_eq!(config.http_port, 8080);
        assert_eq!(config.chunk_size, 1024);
        assert!(config.require_pairing);
    }

    #[test]
    fn test_config_validation() {
        let mut config = CoreConfig::default();
        assert!(config.validate().is_ok());

        config.chunk_size = 0;
        assert!(config.validate().is_err());

        config.chunk_size = 1024;
        config.max_concurrent_transfers = 0;
        assert!(config.validate().is_err());
    }
}
