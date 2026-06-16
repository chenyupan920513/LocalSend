//! Device-related data models.
//!
//! Models for representing devices in the LocalSend network.

use serde::{Deserialize, Serialize};

/// Supported platforms.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Platform {
    /// Android mobile devices
    Android,
    /// iOS mobile devices
    Ios,
    /// macOS desktop
    Macos,
    /// Windows desktop
    Windows,
    /// Linux desktop
    Linux,
    /// Web browser
    Web,
}

impl Platform {
    /// Returns true if this is a mobile platform.
    pub fn is_mobile(&self) -> bool {
        matches!(self, Platform::Android | Platform::Ios)
    }

    /// Returns true if this is a desktop platform.
    pub fn is_desktop(&self) -> bool {
        matches!(self, Platform::Macos | Platform::Windows | Platform::Linux)
    }

    /// Returns a human-readable name for the platform.
    pub fn display_name(&self) -> &'static str {
        match self {
            Platform::Android => "Android",
            Platform::Ios => "iOS",
            Platform::Macos => "macOS",
            Platform::Windows => "Windows",
            Platform::Linux => "Linux",
            Platform::Web => "Web",
        }
    }
}

impl std::fmt::Display for Platform {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.display_name())
    }
}

/// Local device information.
///
/// Represents the device running this instance of LocalSend.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalDevice {
    /// Unique identifier for this device
    pub id: String,
    /// Human-readable device name
    pub name: String,
    /// Platform type
    pub platform: Platform,
    /// IP address or hostname
    pub host: String,
    /// HTTP server port
    pub port: u16,
}

impl LocalDevice {
    /// Creates a new local device.
    pub fn new(id: String, name: String, platform: Platform, host: String, port: u16) -> Self {
        Self {
            id,
            name,
            platform,
            host,
            port,
        }
    }

    /// Returns the HTTP URL for this device.
    pub fn http_url(&self) -> String {
        format!("http://{}:{}", self.host, self.port)
    }

    /// Converts to a peer device representation.
    pub fn to_peer(&self) -> PeerDevice {
        PeerDevice::from_local(self)
    }
}

/// Discovered peer device.
///
/// Represents another device on the network that has been discovered
/// via UDP broadcast or HTTP ping.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PeerDevice {
    /// Unique identifier for the peer
    pub id: String,
    /// Human-readable device name
    pub name: String,
    /// Platform type
    pub platform: Platform,
    /// IP address or hostname
    pub host: String,
    /// HTTP server port
    pub port: u16,
    /// Unix timestamp of last discovery/announcement
    pub last_seen: i64,
}

impl PeerDevice {
    /// Creates a peer device from a local device.
    pub fn from_local(device: &LocalDevice) -> Self {
        Self {
            id: device.id.clone(),
            name: device.name.clone(),
            platform: device.platform,
            host: device.host.clone(),
            port: device.port,
            last_seen: chrono::Utc::now().timestamp(),
        }
    }

    /// Updates the last seen timestamp.
    pub fn touch(&mut self) {
        self.last_seen = chrono::Utc::now().timestamp();
    }

    /// Returns the HTTP URL for this peer.
    pub fn http_url(&self) -> String {
        format!("http://{}:{}", self.host, self.port)
    }

    /// Returns the ping endpoint URL.
    pub fn ping_url(&self) -> String {
        format!("{}/api/ping", self.http_url())
    }

    /// Returns the send endpoint URL.
    pub fn send_url(&self) -> String {
        format!("{}/api/send", self.http_url())
    }
}

/// Device info for server initialization.
///
/// Minimal device information needed to start the local server.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceInfo {
    /// Device unique identifier
    pub id: String,
    /// Device name
    pub name: String,
    /// Platform type
    pub platform: Platform,
}

impl DeviceInfo {
    /// Creates device info from a local device.
    pub fn from_device(device: &LocalDevice) -> Self {
        Self {
            id: device.id.clone(),
            name: device.name.clone(),
            platform: device.platform,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_platform_is_mobile() {
        assert!(Platform::Android.is_mobile());
        assert!(Platform::Ios.is_mobile());
        assert!(!Platform::Macos.is_mobile());
        assert!(!Platform::Windows.is_mobile());
    }

    #[test]
    fn test_platform_is_desktop() {
        assert!(Platform::Macos.is_desktop());
        assert!(Platform::Windows.is_desktop());
        assert!(Platform::Linux.is_desktop());
        assert!(!Platform::Android.is_desktop());
        assert!(!Platform::Ios.is_desktop());
    }

    #[test]
    fn test_local_device_http_url() {
        let device = LocalDevice::new(
            "test-id".to_string(),
            "Test Device".to_string(),
            Platform::Macos,
            "192.168.1.100".to_string(),
            53317,
        );
        assert_eq!(device.http_url(), "http://192.168.1.100:53317");
    }

    #[test]
    fn test_peer_device_urls() {
        let peer = PeerDevice {
            id: "peer-id".to_string(),
            name: "Peer Device".to_string(),
            platform: Platform::Windows,
            host: "192.168.1.101".to_string(),
            port: 53317,
            last_seen: 0,
        };
        assert_eq!(peer.ping_url(), "http://192.168.1.101:53317/api/ping");
        assert_eq!(peer.send_url(), "http://192.168.1.101:53317/api/send");
    }
}
