//! Device Pairing Module
//!
//! Manages trusted device pairing for LocalSend.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use tokio::sync::RwLock;

use crate::error::{CoreError, Result};
use crate::models::PeerDevice;

/// Paired device information.
///
/// Represents a device that has been paired with this device.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PairedDevice {
    /// Device ID
    pub id: String,

    /// Device name
    pub name: String,

    /// Platform
    pub platform: crate::models::Platform,

    /// IP address or hostname
    pub host: String,

    /// When the device was paired
    pub paired_at: i64,

    /// Optional shared secret for encrypted transfers
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shared_secret: Option<String>,

    /// Whether this device is currently online
    #[serde(skip)]
    pub is_online: bool,
}

impl From<&PeerDevice> for PairedDevice {
    fn from(peer: &PeerDevice) -> Self {
        Self {
            id: peer.id.clone(),
            name: peer.name.clone(),
            platform: peer.platform,
            host: peer.host.clone(),
            paired_at: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs() as i64,
            shared_secret: None,
            is_online: true,
        }
    }
}

/// Pairing request state.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PairingState {
    /// No pairing in progress
    None,

    /// Pairing request sent, waiting for approval
    Pending {
        peer_id: String,
        pin: String,
        expires_at: i64, // Unix timestamp
    },

    /// Pairing approved
    Approved {
        peer_id: String,
        shared_secret: Option<String>,
    },

    /// Pairing rejected
    Rejected {
        peer_id: String,
        reason: Option<String>,
    },
}

/// Pairing request for display to user.
#[derive(Debug, Clone)]
pub struct PairingRequest {
    /// Request ID
    pub id: String,

    /// Device requesting pairing
    pub peer: PeerDevice,

    /// PIN for verification (if required)
    pub pin: Option<String>,

    /// When the request expires
    pub expires_at: i64,
}

/// Pairing manager for device trust.
///
/// Manages the pairing lifecycle:
/// 1. Initiate pairing with a peer
/// 2. Peer approves/rejects with PIN verification
/// 3. Shared secret is exchanged
/// 4. Device is added to trusted list
///
/// # Example
///
/// ```rust,ignore
/// let manager = PairingManager::new();
///
/// // Initiate pairing
/// let pin = manager.initiate_pairing(&peer).await?;
///
/// // Wait for approval...
///
/// // Check status
/// if manager.is_paired(&peer.id) {
///     println!("Device paired!");
/// }
/// ```
pub struct PairingManager {
    /// Paired devices (device_id -> PairedDevice)
    paired_devices: Arc<RwLock<HashMap<String, PairedDevice>>>,

    /// Current pairing state
    pairing_state: Arc<RwLock<PairingState>>,

    /// Pending pairing requests
    pending_requests: Arc<RwLock<HashMap<String, PairingRequest>>>,

    /// Pairing timeout in seconds
    pairing_timeout: u64,
}

impl PairingManager {
    /// Creates a new pairing manager.
    pub fn new() -> Self {
        Self {
            paired_devices: Arc::new(RwLock::new(HashMap::new())),
            pairing_state: Arc::new(RwLock::new(PairingState::None)),
            pending_requests: Arc::new(RwLock::new(HashMap::new())),
            pairing_timeout: 300, // 5 minutes
        }
    }

    /// Creates a pairing manager with custom timeout.
    pub fn with_timeout(timeout_seconds: u64) -> Self {
        Self {
            paired_devices: Arc::new(RwLock::new(HashMap::new())),
            pairing_state: Arc::new(RwLock::new(PairingState::None)),
            pending_requests: Arc::new(RwLock::new(HashMap::new())),
            pairing_timeout: timeout_seconds,
        }
    }

    /// Initiates pairing with a peer.
    ///
    /// # Arguments
    ///
    /// * `peer` - The peer device to pair with
    ///
    /// # Returns
    ///
    /// A PIN code for verification.
    pub async fn initiate_pairing(&self, peer: &PeerDevice) -> Result<String> {
        let mut state = self.pairing_state.write().await;

        // Generate PIN
        let pin = crate::security::SecurityPolicy::generate_pin();

        let expires_at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64 + self.pairing_timeout as i64;

        *state = PairingState::Pending {
            peer_id: peer.id.clone(),
            pin: pin.clone(),
            expires_at,
        };

        // Create pending request
        let request = PairingRequest {
            id: uuid::Uuid::new_v4().to_string(),
            peer: peer.clone(),
            pin: Some(pin.clone()),
            expires_at,
        };

        let mut requests = self.pending_requests.write().await;
        requests.insert(request.id.clone(), request);

        Ok(pin)
    }

    /// Approves a pairing request.
    ///
    /// # Arguments
    ///
    /// * `request_id` - The pairing request ID
    /// * `pin` - The PIN provided by the peer
    ///
    /// # Returns
    ///
    /// `Ok(())` if the PIN is correct and pairing is approved.
    pub async fn approve_pairing(&self, request_id: &str, pin: &str) -> Result<()> {
        let mut requests = self.pending_requests.write().await;

        let request = requests
            .get(request_id)
            .ok_or_else(|| CoreError::Security("Pairing request not found".to_string()))?;

        // Verify PIN
        if let Some(expected_pin) = &request.pin {
            if !crate::security::SecurityPolicy::validate_pin(pin, expected_pin) {
                return Err(CoreError::Security("Invalid PIN".to_string()));
            }
        }

        // Generate shared secret
        let shared_secret = Some(uuid::Uuid::new_v4().to_string());

        // Add to paired devices
        let mut paired = self.paired_devices.write().await;
        let paired_device: PairedDevice = (&request.peer).into();
        paired.insert(paired_device.id.clone(), paired_device);

        // Update state
        let mut state = self.pairing_state.write().await;
        *state = PairingState::Approved {
            peer_id: request.peer.id.clone(),
            shared_secret: shared_secret.clone(),
        };

        // Remove request
        requests.remove(request_id);

        Ok(())
    }

    /// Rejects a pairing request.
    ///
    /// # Arguments
    ///
    /// * `request_id` - The pairing request ID
    /// * `reason` - Optional rejection reason
    pub async fn reject_pairing(&self, request_id: &str, reason: Option<String>) -> Result<()> {
        let mut requests = self.pending_requests.write().await;

        let request = requests
            .remove(request_id)
            .ok_or_else(|| CoreError::Security("Pairing request not found".to_string()))?;

        // Update state
        let mut state = self.pairing_state.write().await;
        *state = PairingState::Rejected {
            peer_id: request.peer.id,
            reason,
        };

        Ok(())
    }

    /// Checks if a device is paired.
    ///
    /// # Arguments
    ///
    /// * `device_id` - Device ID to check
    ///
    /// # Returns
    ///
    /// `true` if the device is paired.
    pub async fn is_paired(&self, device_id: &str) -> bool {
        let paired = self.paired_devices.read().await;
        paired.contains_key(device_id)
    }

    /// Gets a paired device by ID.
    pub async fn get_paired_device(&self, device_id: &str) -> Option<PairedDevice> {
        let paired = self.paired_devices.read().await;
        paired.get(device_id).cloned()
    }

    /// Lists all paired devices.
    pub async fn list_paired_devices(&self) -> Vec<PairedDevice> {
        let paired = self.paired_devices.read().await;
        paired.values().cloned().collect()
    }

    /// Removes a paired device (unpair).
    pub async fn unpair(&self, device_id: &str) -> Result<()> {
        let mut paired = self.paired_devices.write().await;
        if paired.remove(device_id).is_none() {
            return Err(CoreError::Security(
                format!("Device {} is not paired", device_id)
            ));
        }
        Ok(())
    }

    /// Gets the current pairing state.
    pub async fn get_pairing_state(&self) -> PairingState {
        let state = self.pairing_state.read().await;
        state.clone()
    }

    /// Gets pending pairing requests.
    pub async fn get_pending_requests(&self) -> Vec<PairingRequest> {
        let requests = self.pending_requests.read().await;
        requests.values().cloned().collect()
    }

    /// Clears expired pairing requests.
    pub async fn clear_expired_requests(&self) -> usize {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64;

        let mut requests = self.pending_requests.write().await;
        let before = requests.len();

        requests.retain(|_, req| req.expires_at > now);

        before - requests.len()
    }

    /// Clears all paired devices.
    pub async fn clear_all(&self) -> Result<()> {
        let mut paired = self.paired_devices.write().await;
        paired.clear();
        Ok(())
    }
}

impl Default for PairingManager {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Platform;

    fn create_test_peer(id: &str) -> PeerDevice {
        PeerDevice {
            id: id.to_string(),
            name: format!("Peer {}", id),
            platform: Platform::Macos,
            host: "127.0.0.1".to_string(),
            port: 53317,
            last_seen: 0,
        }
    }

    #[tokio::test]
    async fn test_initiate_pairing() {
        let manager = PairingManager::new();
        let peer = create_test_peer("peer-1");

        let pin = manager.initiate_pairing(&peer).await.unwrap();
        assert_eq!(pin.len(), 4);

        let state = manager.get_pairing_state().await;
        assert!(matches!(state, PairingState::Pending { .. }));
    }

    #[tokio::test]
    async fn test_approve_pairing() {
        let manager = PairingManager::new();
        let peer = create_test_peer("peer-1");

        let pin = manager.initiate_pairing(&peer).await.unwrap();

        // Get the request ID
        let requests = manager.get_pending_requests().await;
        assert_eq!(requests.len(), 1);
        let request_id = requests[0].id.clone();

        // Approve with correct PIN
        assert!(manager.approve_pairing(&request_id, &pin).await.is_ok());

        // Check paired
        assert!(manager.is_paired("peer-1").await);

        let state = manager.get_pairing_state().await;
        assert!(matches!(state, PairingState::Approved { .. }));
    }

    #[tokio::test]
    async fn test_reject_pairing() {
        let manager = PairingManager::new();
        let peer = create_test_peer("peer-1");

        manager.initiate_pairing(&peer).await.unwrap();

        let requests = manager.get_pending_requests().await;
        let request_id = requests[0].id.clone();

        manager.reject_pairing(&request_id, Some("Not now".to_string())).await.unwrap();

        assert!(!manager.is_paired("peer-1").await);

        let state = manager.get_pairing_state().await;
        assert!(matches!(state, PairingState::Rejected { .. }));
    }

    #[tokio::test]
    async fn test_unpair() {
        let manager = PairingManager::new();
        let peer = create_test_peer("peer-1");

        let pin = manager.initiate_pairing(&peer).await.unwrap();
        let requests = manager.get_pending_requests().await;
        let request_id = requests[0].id.clone();
        manager.approve_pairing(&request_id, &pin).await.unwrap();

        assert!(manager.is_paired("peer-1").await);

        manager.unpair("peer-1").await.unwrap();
        assert!(!manager.is_paired("peer-1").await);
    }

    #[tokio::test]
    async fn test_list_paired() {
        let manager = PairingManager::new();

        for i in 1..=3 {
            let peer = create_test_peer(&format!("peer-{}", i));
            let pin = manager.initiate_pairing(&peer).await.unwrap();
            let requests = manager.get_pending_requests().await;
            let request_id = requests[0].id.clone();
            manager.approve_pairing(&request_id, &pin).await.unwrap();
        }

        let paired = manager.list_paired_devices().await;
        assert_eq!(paired.len(), 3);
    }

    #[tokio::test]
    async fn test_pairing_request_expiry() {
        let manager = PairingManager::with_timeout(1); // 1 second timeout
        let peer = create_test_peer("peer-1");

        manager.initiate_pairing(&peer).await.unwrap();

        // Wait for expiry
        tokio::time::sleep(tokio::time::Duration::from_secs(2)).await;

        let cleared = manager.clear_expired_requests().await;
        assert_eq!(cleared, 1);

        let requests = manager.get_pending_requests().await;
        assert!(requests.is_empty());
    }
}
