//! Tauri IPC commands module
//!
//! This module provides all Tauri IPC commands for the LocalSend desktop application.

pub mod discovery;
pub mod network;
pub mod server;
pub mod storage;
pub mod transfer;

// Re-export commonly used types
#[allow(unused_imports)]
pub use discovery::*;
#[allow(unused_imports)]
pub use network::*;
#[allow(unused_imports)]
pub use server::*;
#[allow(unused_imports)]
pub use storage::*;
#[allow(unused_imports)]
pub use transfer::*;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{Platform, PeerDevice, TransferFile};

    #[test]
    fn test_platform_conversion() {
        // Test that platform conversions work correctly
        let platforms = vec![
            Platform::Android,
            Platform::Ios,
            Platform::Macos,
            Platform::Windows,
            Platform::Web,
        ];

        for platform in platforms {
            // Just verify the enum values can be created and matched
            let _ = match platform {
                Platform::Android => "android",
                Platform::Ios => "ios",
                Platform::Macos => "macos",
                Platform::Windows => "windows",
                Platform::Web => "web",
            };
        }
    }

    #[test]
    fn test_peer_device_creation() {
        let peer = PeerDevice {
            id: "test-id".to_string(),
            name: "Test Device".to_string(),
            platform: Platform::Macos,
            host: "192.168.1.100".to_string(),
            port: 53317,
            last_seen: chrono::Utc::now().timestamp(),
        };

        assert_eq!(peer.id, "test-id");
        assert_eq!(peer.name, "Test Device");
        assert_eq!(peer.port, 53317);
    }

    #[test]
    fn test_transfer_file_creation() {
        let file = TransferFile {
            id: "file-1".to_string(),
            name: "test.txt".to_string(),
            size: 1024,
            mime_type: "text/plain".to_string(),
            path: Some("/tmp/test.txt".to_string()),
            data: None,
        };

        assert_eq!(file.name, "test.txt");
        assert_eq!(file.size, 1024);
    }
}
