//! UDP broadcast implementation for device discovery.
//!
//! Handles sending and receiving UDP broadcast messages on the local network.

use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, UdpSocket};
use std::io;

use serde_json;

use crate::error::{CoreError, Result};
use crate::models::{BroadcastMessage, LocalDevice};

/// UDP broadcaster for device discovery.
///
/// Sends periodic announce messages and listens for peer announcements.
pub struct UdpBroadcaster {
    /// UDP socket for broadcasting
    socket: UdpSocket,
    /// Broadcast address (e.g., 255.255.255.255:53318)
    broadcast_addr: SocketAddrV4,
    /// Local device info to announce
    local_device: LocalDevice,
}

impl UdpBroadcaster {
    /// Creates a new UDP broadcaster.
    ///
    /// # Arguments
    ///
    /// * `port` - UDP port for discovery (default: 53318)
    /// * `local_device` - Local device information to broadcast
    ///
    /// # Errors
    ///
    /// Returns an error if the socket cannot be created or bound.
    pub fn new(port: u16, local_device: LocalDevice) -> Result<Self> {
        // Create UDP socket
        let socket = UdpSocket::bind(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, port))
            .map_err(|e| CoreError::Network(format!("Failed to bind UDP socket: {}", e)))?;

        // Enable broadcast
        socket
            .set_broadcast(true)
            .map_err(|e| CoreError::Network(format!("Failed to enable broadcast: {}", e)))?;

        // Set non-blocking mode for async polling
        socket
            .set_nonblocking(true)
            .map_err(|e| CoreError::Network(format!("Failed to set non-blocking: {}", e)))?;

        let broadcast_addr = SocketAddrV4::new(Ipv4Addr::BROADCAST, port);

        Ok(Self {
            socket,
            broadcast_addr,
            local_device,
        })
    }

    /// Sends an announce broadcast message.
    ///
    /// This should be called periodically to announce this device's presence.
    pub fn send_announce(&self) -> Result<()> {
        let message = BroadcastMessage::Announce {
            device: self.local_device.clone(),
        };

        let payload = serde_json::to_vec(&message)?;

        self.socket
            .send_to(&payload, self.broadcast_addr)
            .map_err(|e| CoreError::Network(format!("Failed to send broadcast: {}", e)))?;

        Ok(())
    }

    /// Sends a bye message when leaving the network.
    pub fn send_bye(&self) -> Result<()> {
        let message = BroadcastMessage::Bye {
            device_id: self.local_device.id.clone(),
        };

        let payload = serde_json::to_vec(&message)?;

        self.socket
            .send_to(&payload, self.broadcast_addr)
            .map_err(|e| CoreError::Network(format!("Failed to send bye: {}", e)))?;

        Ok(())
    }

    /// Tries to receive a broadcast message (non-blocking).
    ///
    /// Returns `Ok(None)` if no message is available.
    /// Returns `Ok(Some((message, source)))` if a message was received.
    pub fn try_recv(&self) -> Result<Option<(BroadcastMessage, SocketAddr)>> {
        let mut buf = [0u8; 4096];

        match self.socket.recv_from(&mut buf) {
            Ok((len, addr)) => {
                let payload = &buf[..len];
                match serde_json::from_slice::<BroadcastMessage>(payload) {
                    Ok(message) => Ok(Some((message, addr))),
                    Err(e) => {
                        // Invalid message format, ignore but log
                        tracing::debug!("Failed to parse broadcast message: {}", e);
                        Ok(None)
                    }
                }
            }
            Err(ref e) if e.kind() == io::ErrorKind::WouldBlock => {
                // No message available
                Ok(None)
            }
            Err(e) => {
                Err(CoreError::Network(format!("Failed to receive broadcast: {}", e)))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Platform;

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
    fn test_broadcaster_creation() {
        let device = create_test_device();
        let broadcaster = UdpBroadcaster::new(53318, device);
        assert!(broadcaster.is_ok());
    }

    #[test]
    fn test_send_announce() {
        let device = create_test_device();
        let broadcaster = UdpBroadcaster::new(53319, device).unwrap();
        let result = broadcaster.send_announce();
        assert!(result.is_ok());
    }

    #[test]
    fn test_send_bye() {
        let device = create_test_device();
        let broadcaster = UdpBroadcaster::new(53320, device).unwrap();
        let result = broadcaster.send_bye();
        assert!(result.is_ok());
    }
}
