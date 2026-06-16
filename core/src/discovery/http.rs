//! HTTP ping implementation for peer verification.
//!
//! Provides HTTP-based peer discovery and verification using the
//! LocalSend protocol (GET /api/ping).

use std::time::Duration;

use serde_json;

use crate::error::{CoreError, Result};
use crate::models::{LocalDevice, PeerDevice, PingResponse};

/// HTTP pinger for verifying peer availability.
///
/// Uses simple HTTP requests to verify that a peer is still reachable
/// and to get updated device information.
pub struct HttpPinger {
    /// HTTP client timeout
    timeout: Duration,
}

impl HttpPinger {
    /// Creates a new HTTP pinger with the specified timeout.
    pub fn new(timeout: Duration) -> Self {
        Self { timeout }
    }

    /// Pings a peer device to verify availability.
    ///
    /// # Arguments
    ///
    /// * `peer` - The peer to ping
    ///
    /// # Returns
    ///
    /// Returns `Ok(PingResponse)` if the peer responds successfully.
    /// Returns an error if the peer is unreachable or the response is invalid.
    ///
    /// # Example
    ///
    /// ```rust,ignore
    /// let pinger = HttpPinger::new(Duration::from_secs(5));
    /// let response = pinger.ping(&peer).await?;
    /// println!("Peer is alive: {}", response.device.name);
    /// ```
    pub async fn ping(&self, peer: &PeerDevice) -> Result<PingResponse> {
        let url = peer.ping_url();

        // Create a simple HTTP client
        let client = reqwest::Client::builder()
            .timeout(self.timeout)
            .build()
            .map_err(|e| CoreError::Network(format!("Failed to create HTTP client: {}", e)))?;

        let response = client
            .get(&url)
            .send()
            .await
            .map_err(|e| CoreError::Network(format!("Ping failed: {}", e)))?;

        if !response.status().is_success() {
            return Err(CoreError::Network(format!(
                "Ping returned status {}",
                response.status()
            )));
        }

        let ping_response: PingResponse = response
            .json()
            .await
            .map_err(|e| CoreError::Network(format!("Failed to parse ping response: {}", e)))?;

        Ok(ping_response)
    }

    /// Verifies that a peer is reachable.
    ///
    /// This is a simpler version of `ping` that just checks connectivity
    /// without parsing the full response.
    #[allow(dead_code)]
    pub async fn is_reachable(&self, peer: &PeerDevice) -> bool {
        let url = peer.ping_url();

        let client = match reqwest::Client::builder()
            .timeout(self.timeout)
            .build()
        {
            Ok(c) => c,
            Err(_) => return false,
        };

        match client.get(&url).send().await {
            Ok(response) => response.status().is_success(),
            Err(_) => false,
        }
    }
}

/// Parses a ping response from raw bytes.
///
/// Useful when processing responses from an embedded HTTP server.
#[allow(dead_code)]
pub fn parse_ping_response(data: &[u8]) -> Result<PingResponse> {
    serde_json::from_slice(data).map_err(|e: serde_json::Error| CoreError::Serialization(e.to_string()))
}

/// Creates a ping response for the local device.
///
/// Useful when implementing an HTTP server that responds to pings.
#[allow(dead_code)]
pub fn create_ping_response(device: &LocalDevice) -> Result<Vec<u8>> {
    let response = PingResponse {
        device: device.clone(),
        success: true,
    };
    serde_json::to_vec(&response).map_err(|e: serde_json::Error| CoreError::Serialization(e.to_string()))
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
            host: "192.168.1.101".to_string(),
            port: 53317,
            last_seen: 0,
        }
    }

    fn create_test_device() -> LocalDevice {
        LocalDevice::new(
            "test-device-id".to_string(),
            "Test Device".to_string(),
            Platform::Macos,
            "192.168.1.100".to_string(),
            53317,
        )
    }

    #[test]
    fn test_create_ping_response() {
        let device = create_test_device();
        let response = create_ping_response(&device).unwrap();
        assert!(!response.is_empty());

        let parsed: PingResponse = serde_json::from_slice(&response).unwrap();
        assert!(parsed.success);
        assert_eq!(parsed.device.id, "test-device-id");
    }

    #[test]
    fn test_parse_ping_response() {
        let device = create_test_device();
        let response = create_ping_response(&device).unwrap();
        let parsed = parse_ping_response(&response).unwrap();

        assert!(parsed.success);
        assert_eq!(parsed.device.id, device.id);
    }

    #[tokio::test]
    async fn test_ping_unreachable_peer() {
        let pinger = HttpPinger::new(Duration::from_millis(100));
        let peer = create_test_peer();

        // Should fail because no server is running
        let result = pinger.ping(&peer).await;
        assert!(result.is_err());
    }
}
