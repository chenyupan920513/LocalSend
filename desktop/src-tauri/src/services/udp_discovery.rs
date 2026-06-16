//! UDP Discovery Service
//!
//! Handles device discovery via UDP broadcast on port 53318

use crate::models::{BroadcastMessage, LocalDevice, PeerDevice};
use socket2::{Domain, Protocol, Socket, Type};
use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use thiserror::Error;
use tokio::net::UdpSocket;
use tokio::sync::{broadcast, RwLock};
use tokio::time::interval;
use tracing::{debug, error, info, warn};

const BROADCAST_PORT: u16 = 53318;
const BROADCAST_INTERVAL_SECS: u64 = 5;
const PEER_TIMEOUT_SECS: i64 = 15;

#[derive(Error, Debug)]
pub enum DiscoveryError {
    #[error("Socket error: {0}")]
    SocketError(#[from] std::io::Error),
    #[error("Serialization error: {0}")]
    SerializationError(#[from] serde_json::Error),
    #[error("Already running")]
    AlreadyRunning,
    #[error("Not running")]
    NotRunning,
}

/// Event emitted by UDP discovery
#[derive(Debug, Clone)]
pub enum DiscoveryEvent {
    PeerDiscovered(PeerDevice),
    PeerLost(String), // peer_id
}

pub struct UdpDiscovery {
    local_device: LocalDevice,
    peers: Arc<RwLock<HashMap<String, PeerDevice>>>,
    running: Arc<AtomicBool>,
    event_tx: broadcast::Sender<DiscoveryEvent>,
    cancel_tx: Option<tokio::sync::oneshot::Sender<()>>,
}

impl UdpDiscovery {
    pub fn new(local_device: LocalDevice) -> Self {
        let (event_tx, _) = broadcast::channel(100);
        Self {
            local_device,
            peers: Arc::new(RwLock::new(HashMap::new())),
            running: Arc::new(AtomicBool::new(false)),
            event_tx,
            cancel_tx: None,
        }
    }

    /// Start UDP discovery service
    pub async fn start(&mut self) -> Result<(), DiscoveryError> {
        if self.running.load(Ordering::SeqCst) {
            return Err(DiscoveryError::AlreadyRunning);
        }

        info!("Starting UDP discovery on port {}", BROADCAST_PORT);

        // Create UDP sockets (one for receive, one for broadcast)
        let receive_socket = self.create_broadcast_socket()?;
        let broadcast_socket = self.create_broadcast_socket()?;

        self.running.store(true, Ordering::SeqCst);

        let (cancel_tx, mut cancel_rx) = tokio::sync::oneshot::channel();
        self.cancel_tx = Some(cancel_tx);

        let peers = self.peers.clone();
        let local_device = self.local_device.clone();
        let running = self.running.clone();
        let event_tx = self.event_tx.clone();
        let broadcast_running = running.clone();
        let broadcast_local = local_device.clone();
        tokio::spawn(async move {
            let mut interval = interval(Duration::from_secs(BROADCAST_INTERVAL_SECS));
            let message = BroadcastMessage::Announce {
                device: broadcast_local.clone(),
            };
            let data = match serde_json::to_vec(&message) {
                Ok(d) => d,
                Err(e) => {
                    error!("Failed to serialize broadcast message: {}", e);
                    return;
                }
            };

            let broadcast_addr = SocketAddrV4::new(Ipv4Addr::new(255, 255, 255, 255), BROADCAST_PORT);

            while broadcast_running.load(Ordering::SeqCst) {
                interval.tick().await;

                if let Err(e) = broadcast_socket.send_to(&data, broadcast_addr).await {
                    warn!("Failed to send broadcast: {}", e);
                }
                debug!("Sent broadcast announcement");
            }
        });

        // Spawn receive task
        tokio::spawn(async move {
            let mut buf = [0u8; 4096];
            let mut cleanup_interval = interval(Duration::from_secs(1));

            loop {
                tokio::select! {
                    _ = &mut cancel_rx => {
                        info!("UDP discovery cancelled");
                        break;
                    }

                    result = receive_socket.recv_from(&mut buf) => {
                        match result {
                            Ok((len, addr)) => {
                                if let Ok(message) = serde_json::from_slice::<BroadcastMessage>(&buf[..len]) {
                                    Self::handle_message(
                                        message,
                                        addr,
                                        &local_device,
                                        &peers,
                                        &event_tx,
                                    ).await;
                                }
                            }
                            Err(e) => {
                                warn!("Error receiving UDP packet: {}", e);
                            }
                        }
                    }

                    _ = cleanup_interval.tick() => {
                        Self::cleanup_stale_peers(&peers, &event_tx).await;
                    }
                }
            }

            running.store(false, Ordering::SeqCst);
            info!("UDP discovery stopped");
        });

        info!("UDP discovery started successfully");
        Ok(())
    }

    /// Stop UDP discovery service
    pub async fn stop(&mut self) -> Result<(), DiscoveryError> {
        if !self.running.load(Ordering::SeqCst) {
            return Err(DiscoveryError::NotRunning);
        }

        info!("Stopping UDP discovery");

        // Send bye message before stopping
        if let Some(socket) = self.create_broadcast_socket().ok() {
            let message = BroadcastMessage::Bye {
                device_id: self.local_device.id.clone(),
            };
            if let Ok(data) = serde_json::to_vec(&message) {
                let broadcast_addr: std::net::SocketAddr = SocketAddrV4::new(Ipv4Addr::new(255, 255, 255, 255), BROADCAST_PORT).into();
                let _ = socket.send_to(&data, &broadcast_addr).await;
            }
        }

        // Cancel the receive task
        if let Some(tx) = self.cancel_tx.take() {
            let _ = tx.send(());
        }

        self.peers.write().await.clear();
        self.running.store(false, Ordering::SeqCst);

        info!("UDP discovery stopped successfully");
        Ok(())
    }

    /// Get discovered peers
    pub async fn get_peers(&self) -> Vec<PeerDevice> {
        self.peers.read().await.values().cloned().collect()
    }

    /// Subscribe to discovery events
    pub fn subscribe(&self) -> broadcast::Receiver<DiscoveryEvent> {
        self.event_tx.subscribe()
    }

    /// Check if discovery is running
    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }

    fn create_broadcast_socket(&self) -> Result<UdpSocket, DiscoveryError> {
        let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;

        // Enable broadcast
        socket.set_broadcast(true)?;
        socket.set_reuse_address(true)?;

        // Bind to the broadcast port
        let addr = SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, BROADCAST_PORT);
        socket.bind(&addr.into())?;

        // Set non-blocking for async use
        socket.set_nonblocking(true)?;

        // Convert socket2::Socket -> std::net::UdpSocket -> tokio::net::UdpSocket
        let std_socket: std::net::UdpSocket = socket.into();
        let tokio_socket = UdpSocket::from_std(std_socket)?;

        Ok(tokio_socket)
    }

    async fn handle_message(
        message: BroadcastMessage,
        _addr: SocketAddr,
        local_device: &LocalDevice,
        peers: &Arc<RwLock<HashMap<String, PeerDevice>>>,
        event_tx: &broadcast::Sender<DiscoveryEvent>,
    ) {
        match message {
            BroadcastMessage::Announce { device } => {
                // Ignore our own broadcasts
                if device.id == local_device.id {
                    return;
                }

                let mut peers = peers.write().await;

                let is_new = !peers.contains_key(&device.id);
                let peer = PeerDevice::from_local(&device);

                peers.insert(peer.id.clone(), peer.clone());

                if is_new {
                    info!("Discovered new peer: {} ({})", peer.name, peer.host);
                    let _ = event_tx.send(DiscoveryEvent::PeerDiscovered(peer));
                } else {
                    debug!("Updated peer: {}", peer.name);
                }
            }
            BroadcastMessage::Bye { device_id } => {
                let mut peers = peers.write().await;
                if peers.remove(&device_id).is_some() {
                    info!("Peer left: {}", device_id);
                    let _ = event_tx.send(DiscoveryEvent::PeerLost(device_id));
                }
            }
        }
    }

    async fn cleanup_stale_peers(
        peers: &Arc<RwLock<HashMap<String, PeerDevice>>>,
        event_tx: &broadcast::Sender<DiscoveryEvent>,
    ) {
        let now = chrono::Utc::now().timestamp();
        let mut peers = peers.write().await;

        let stale_peers: Vec<String> = peers
            .iter()
            .filter(|(_, peer)| now - peer.last_seen > PEER_TIMEOUT_SECS)
            .map(|(id, _)| id.clone())
            .collect();

        for peer_id in stale_peers {
            if peers.remove(&peer_id).is_some() {
                warn!("Peer timeout: {}", peer_id);
                let _ = event_tx.send(DiscoveryEvent::PeerLost(peer_id));
            }
        }
    }
}

impl Drop for UdpDiscovery {
    fn drop(&mut self) {
        self.running.store(false, Ordering::SeqCst);
    }
}
