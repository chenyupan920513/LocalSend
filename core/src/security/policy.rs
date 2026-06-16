//! Security Policy Implementation
//!
//! Defines and enforces security policies for LocalSend transfers.

use crate::error::{CoreError, Result};
use crate::models::{PeerDevice, Platform};

/// Security policy configuration.
///
/// Controls all security-related behavior in LocalSend.
#[derive(Debug, Clone)]
pub struct SecurityPolicy {
    /// Whether device pairing is required before transfers.
    ///
    /// When enabled, devices must be paired before any file transfer
    /// can take place. Pairing creates a trusted relationship.
    pub require_pairing: bool,

    /// Whether to verify file checksums after transfer.
    ///
    /// When enabled, the receiver will calculate the checksum of
    /// received files and compare with the sender's checksum.
    pub verify_checksum: bool,

    /// Whether to require PIN verification for incoming transfers.
    ///
    /// When enabled, a PIN will be generated for each incoming
    /// transfer request, and the sender must provide the correct PIN.
    pub require_pin: bool,

    /// Whether to encrypt file data during transfer.
    ///
    /// When enabled, file data is encrypted before sending and
    /// decrypted after receiving. Requires pairing for key exchange.
    pub encrypt_transfers: bool,

    /// Allowed platforms for incoming transfers.
    ///
    /// If set, only devices from these platforms can send files.
    /// If empty, all platforms are allowed.
    pub allowed_platforms: Vec<Platform>,

    /// Whether to auto-accept transfers from paired devices.
    pub auto_accept_paired: bool,

    /// Maximum file size allowed for transfer (in bytes).
    ///
    /// Set to `None` for no limit.
    pub max_file_size: Option<u64>,

    /// Maximum number of files per transfer.
    ///
    /// Set to `None` for no limit.
    pub max_files_per_transfer: Option<usize>,
}

impl Default for SecurityPolicy {
    fn default() -> Self {
        Self {
            require_pairing: false,
            verify_checksum: true,
            require_pin: false,
            encrypt_transfers: false,
            allowed_platforms: Vec::new(), // all allowed
            auto_accept_paired: true,
            max_file_size: None,
            max_files_per_transfer: None,
        }
    }
}

impl SecurityPolicy {
    /// Creates a new security policy from CoreConfig.
    pub fn from_config(config: &crate::config::CoreConfig) -> Self {
        Self {
            require_pairing: config.require_pairing,
            verify_checksum: config.verify_checksum,
            ..Default::default()
        }
    }

    /// Creates a new security policy with default values.
    pub fn new() -> Self {
        Self::default()
    }

    /// Sets whether pairing is required.
    pub fn with_require_pairing(mut self, require: bool) -> Self {
        self.require_pairing = require;
        self
    }

    /// Sets whether checksum verification is enabled.
    pub fn with_verify_checksum(mut self, verify: bool) -> Self {
        self.verify_checksum = verify;
        self
    }

    /// Sets whether PIN verification is required.
    pub fn with_require_pin(mut self, require: bool) -> Self {
        self.require_pin = require;
        self
    }

    /// Sets whether transfers should be encrypted.
    pub fn with_encrypt_transfers(mut self, encrypt: bool) -> Self {
        self.encrypt_transfers = encrypt;
        self
    }

    /// Sets the allowed platforms.
    pub fn with_allowed_platforms(mut self, platforms: Vec<Platform>) -> Self {
        self.allowed_platforms = platforms;
        self
    }

    /// Sets whether to auto-accept from paired devices.
    pub fn with_auto_accept_paired(mut self, auto: bool) -> Self {
        self.auto_accept_paired = auto;
        self
    }

    /// Sets the maximum file size.
    pub fn with_max_file_size(mut self, size: Option<u64>) -> Self {
        self.max_file_size = size;
        self
    }

    /// Sets the maximum files per transfer.
    pub fn with_max_files_per_transfer(mut self, max: Option<usize>) -> Self {
        self.max_files_per_transfer = max;
        self
    }

    /// Checks if a peer is allowed to connect based on platform.
    ///
    /// # Arguments
    ///
    /// * `peer` - The peer device to check
    ///
    /// # Returns
    ///
    /// `Ok(())` if allowed, `Err(...)` if not allowed.
    pub fn check_platform_allowed(&self, peer: &PeerDevice) -> Result<()> {
        if !self.allowed_platforms.is_empty() && !self.allowed_platforms.contains(&peer.platform) {
            return Err(CoreError::Security(format!(
                "Platform {:?} is not allowed",
                peer.platform
            )));
        }
        Ok(())
    }

    /// Checks if a transfer request is allowed.
    ///
    /// Validates:
    /// - Platform is allowed
    /// - File size limits
    /// - File count limits
    /// - Device is paired (if pairing is required)
    ///
    /// # Arguments
    ///
    /// * `peer` - The sending peer
    /// * `files` - Files to transfer
    /// * `is_paired` - Whether the device is paired
    ///
    /// # Returns
    ///
    /// `Ok(())` if the transfer is allowed.
    pub fn check_transfer_allowed(
        &self,
        peer: &PeerDevice,
        files: &[crate::models::TransferFile],
        is_paired: bool,
    ) -> Result<()> {
        // Check platform
        self.check_platform_allowed(peer)?;

        // Check pairing
        if self.require_pairing && !is_paired {
            return Err(CoreError::DeviceNotPaired(peer.id.clone()));
        }

        // Check file count
        if let Some(max_files) = self.max_files_per_transfer {
            if files.len() > max_files {
                return Err(CoreError::Security(format!(
                    "Too many files: {} (max {})",
                    files.len(),
                    max_files
                )));
            }
        }

        // Check file sizes
        if let Some(max_size) = self.max_file_size {
            for file in files {
                if file.size > max_size {
                    return Err(CoreError::Security(format!(
                        "File {} exceeds maximum size: {} > {}",
                        file.name, file.size, max_size
                    )));
                }
            }
        }

        Ok(())
    }

    /// Verifies a file checksum.
    ///
    /// # Arguments
    ///
    /// * `data` - File content
    /// * `expected` - Expected checksum (hex string)
    ///
    /// # Returns
    ///
    /// `Ok(())` if checksum matches, `Err(...)` otherwise.
    pub fn verify_checksum(&self, data: &[u8], expected: &str) -> Result<()> {
        if !self.verify_checksum {
            return Ok(());
        }

        let actual = Self::calculate_checksum(data);
        if actual != expected {
            return Err(CoreError::ChecksumMismatch {
                expected: expected.to_string(),
                actual,
            });
        }

        Ok(())
    }

    /// Calculates SHA-256 checksum of data.
    ///
    /// # Arguments
    ///
    /// * `data` - Data to checksum
    ///
    /// # Returns
    ///
    /// Hex-encoded SHA-256 hash.
    pub fn calculate_checksum(data: &[u8]) -> String {
        use sha2::{Digest, Sha256};
        let mut hasher = Sha256::new();
        hasher.update(data);
        let result = hasher.finalize();
        hex::encode(result)
    }

    /// Generates a random PIN for transfer verification.
    ///
    /// # Returns
    ///
    /// A 4-digit PIN string.
    pub fn generate_pin() -> String {
        format!("{:04}", rand::random_range(0..10000))
    }

    /// Validates a PIN.
    ///
    /// # Arguments
    ///
    /// * `provided` - PIN provided by the user
    /// * `expected` - Expected PIN
    ///
    /// # Returns
    ///
    /// `true` if the PIN matches.
    pub fn validate_pin(provided: &str, expected: &str) -> bool {
        // Constant-time comparison to prevent timing attacks
        use subtle::ConstantTimeEq;
        provided.as_bytes().ct_eq(expected.as_bytes()).into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Platform;

    fn create_test_peer(id: &str, platform: Platform) -> crate::models::PeerDevice {
        crate::models::PeerDevice {
            id: id.to_string(),
            name: format!("Peer {}", id),
            platform,
            host: "127.0.0.1".to_string(),
            port: 53317,
            last_seen: 0,
        }
    }

    #[test]
    fn test_default_policy() {
        let policy = SecurityPolicy::default();
        assert!(!policy.require_pairing);
        assert!(policy.verify_checksum);
        assert!(!policy.require_pin);
        assert!(!policy.encrypt_transfers);
        assert!(policy.auto_accept_paired);
        assert!(policy.allowed_platforms.is_empty());
    }

    #[test]
    fn test_policy_builder() {
        let policy = SecurityPolicy::new()
            .with_require_pairing(true)
            .with_verify_checksum(false)
            .with_require_pin(true)
            .with_max_file_size(Some(1024 * 1024)) // 1MB
            .with_max_files_per_transfer(Some(10));

        assert!(policy.require_pairing);
        assert!(!policy.verify_checksum);
        assert!(policy.require_pin);
        assert_eq!(policy.max_file_size, Some(1024 * 1024));
        assert_eq!(policy.max_files_per_transfer, Some(10));
    }

    #[test]
    fn test_platform_check() {
        let policy = SecurityPolicy::new()
            .with_allowed_platforms(vec![Platform::Macos, Platform::Windows]);

        let mac_peer = create_test_peer("peer-1", Platform::Macos);
        let android_peer = create_test_peer("peer-2", Platform::Android);

        assert!(policy.check_platform_allowed(&mac_peer).is_ok());
        assert!(policy.check_platform_allowed(&android_peer).is_err());
    }

    #[test]
    fn test_transfer_allowed_no_restrictions() {
        let policy = SecurityPolicy::default();
        let peer = create_test_peer("peer-1", Platform::Macos);
        let files = vec![crate::models::TransferFile::new(
            "f1".to_string(),
            "test.txt".to_string(),
            100,
            "text/plain".to_string(),
        )];

        assert!(policy.check_transfer_allowed(&peer, &files, false).is_ok());
    }

    #[test]
    fn test_transfer_blocked_by_pairing() {
        let policy = SecurityPolicy::new().with_require_pairing(true);
        let peer = create_test_peer("peer-1", Platform::Macos);
        let files = vec![];

        // Not paired -> should fail
        assert!(policy.check_transfer_allowed(&peer, &files, false).is_err());

        // Paired -> should succeed
        assert!(policy.check_transfer_allowed(&peer, &files, true).is_ok());
    }

    #[test]
    fn test_checksum_verification() {
        let policy = SecurityPolicy::new().with_verify_checksum(true);
        let data = b"Hello, World!";

        let checksum = SecurityPolicy::calculate_checksum(data);
        assert!(policy.verify_checksum(data, &checksum).is_ok());

        // Wrong checksum
        assert!(policy.verify_checksum(data, "wronghash").is_err());
    }

    #[test]
    fn test_checksum_disabled() {
        let policy = SecurityPolicy::new().with_verify_checksum(false);
        let data = b"Hello, World!";

        // Should pass even with wrong checksum when disabled
        assert!(policy.verify_checksum(data, "wronghash").is_ok());
    }

    #[test]
    fn test_generate_pin() {
        let pin = SecurityPolicy::generate_pin();
        assert_eq!(pin.len(), 4);
        assert!(pin.chars().all(|c| c.is_ascii_digit()));
    }

    #[test]
    fn test_validate_pin() {
        let pin = "1234";
        assert!(SecurityPolicy::validate_pin("1234", pin));
        assert!(!SecurityPolicy::validate_pin("5678", pin));
    }

    #[test]
    fn test_file_size_limit() {
        let policy = SecurityPolicy::new().with_max_file_size(Some(1000));
        let peer = create_test_peer("peer-1", Platform::Macos);

        let small_file = vec![crate::models::TransferFile::new(
            "f1".to_string(),
            "small.txt".to_string(),
            500,
            "text/plain".to_string(),
        )];
        assert!(policy.check_transfer_allowed(&peer, &small_file, false).is_ok());

        let large_file = vec![crate::models::TransferFile::new(
            "f1".to_string(),
            "large.txt".to_string(),
            2000,
            "text/plain".to_string(),
        )];
        assert!(policy.check_transfer_allowed(&peer, &large_file, false).is_err());
    }
}
