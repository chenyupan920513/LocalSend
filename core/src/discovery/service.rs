//! Discovery Core Service.
//!
//! Main service coordinating UDP broadcast and HTTP ping for peer discovery.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::RwLock;
use tokio::time::{interval, sleep};

use crate::capabilities::PlatformCapabilities;
use crate::config::CoreConfig;
use crate::error::{CoreError, Result};
use crate::events::EventDispatcher;
use crate::models::{BroadcastMessage, CoreEvent, LocalDevice, PeerDevice, Platform};

use super::http::HttpPinger;
use super::udp::UdpBroadcaster;

/// Discovery Core service.
///
/// Manages peer discovery through UDP broadcast announcements and
/// HTTP ping verification. Maintains a registry of discovered peers
/// and emits events when peers are discovered or lost.
///
/// # Example
///
/// ```rust,ignore
/// use localsend_core::{DiscoveryCore, CoreConfig, EventDispatcher};
///
/// let config = CoreConfig::default();
/// let event_dispatcher = EventDispatcher::new(event_sender);
/// let capabilities = Arc::new(platform_capabilities);
///
/// let mut discovery = DiscoveryCore::new(config, event_dispatcher, capabilities);
///
/// // Start discovery
/// discovery.start().await?;
///
/// // Get discovered peers
/// let peers = discovery.get_peers().await;
///
/// // Stop discovery
/// discovery.stop().await?;
/// ```
pub struct DiscoveryCore {
    /// Configuration
    config: CoreConfig,

    /// Event dispatcher for emitting events
    event_dispatcher: EventDispatcher,

    /// Platform capabilities
    capabilities: Arc<dyn PlatformCapabilities>,

    /// Discovered peers (device_id -> PeerDevice)
    peers: Arc<RwLock<HashMap<String, PeerDevice>>>,

    /// UDP broadcaster
    broadcaster: RwLock<Option<Arc<UdpBroadcaster>>>,

    /// HTTP pinger
    pinger: HttpPinger,

    /// Running state
    running: AtomicBool,

    /// Cancellation token for stopping tasks
    cancel_token: RwLock<tokio_util::sync::CancellationToken>,

    /// Local device info (cached)
    local_device: RwLock<Option<LocalDevice>>,
}

impl DiscoveryCore {
    /// Creates a new DiscoveryCore instance.
    ///
    /// # Arguments
    ///
    /// * `config` - Core configuration
    /// * `event_dispatcher` - Event dispatcher for emitting events
    /// * `capabilities` - Platform capabilities
    pub fn new(
        config: CoreConfig,
        event_dispatcher: EventDispatcher,
        capabilities: Arc<dyn PlatformCapabilities>,
    ) -> Self {
        let pinger = HttpPinger::new(config.transfer_timeout);

        Self {
            config,
            event_dispatcher,
            capabilities,
            peers: Arc::new(RwLock::new(HashMap::new())),
            broadcaster: RwLock::new(None),
            pinger,
            running: AtomicBool::new(false),
            cancel_token: RwLock::new(tokio_util::sync::CancellationToken::new()),
            local_device: RwLock::new(None),
        }
    }

    /// Gets the local device information.
    pub async fn get_local_device(&self) -> Result<LocalDevice> {
        let guard = self.local_device.read().await;
        if let Some(ref device) = *guard {
            return Ok(device.clone());
        }
        drop(guard);

        // Build local device info
        let id = self.capabilities.get_device_id()?;
        let name = self.capabilities.get_device_name();
        let ip = self.capabilities.get_local_ip()?;
        let platform = self.detect_platform();

        let device = LocalDevice::new(
            id,
            name,
            platform,
            ip.to_string(),
            self.config.http_port,
        );

        // Cache it
        let mut guard = self.local_device.write().await;
        *guard = Some(device.clone());

        Ok(device)
    }

    /// Detects the current platform.
    fn detect_platform(&self) -> Platform {
        #[cfg(target_os = "macos")]
        {
            Platform::Macos
        }
        #[cfg(target_os = "windows")]
        {
            Platform::Windows
        }
        #[cfg(target_os = "linux")]
        {
            Platform::Linux
        }
        #[cfg(target_os = "android")]
        {
            Platform::Android
        }
        #[cfg(target_os = "ios")]
        {
            Platform::Ios
        }
        #[cfg(not(any(
            target_os = "macos",
            target_os = "windows",
            target_os = "linux",
            target_os = "android",
            target_os = "ios"
        )))]
        {
            Platform::Web
        }
    }

    /// Starts the discovery service.
    ///
    /// This will:
    /// 1. Initialize the UDP broadcaster
    /// 2. Start periodic broadcast announcements
    /// 3. Start listening for peer announcements
    /// 4. Start the peer timeout monitor
    ///
    /// # Errors
    ///
    /// Returns an error if the UDP socket cannot be created or bound.
    pub async fn start(&self) -> Result<()> {
        if self.running.load(Ordering::Relaxed) {
            return Err(CoreError::DiscoveryAlreadyRunning);
        }

        // Get local device info
        let local_device = self.get_local_device().await?;

        // Create UDP broadcaster
        let broadcaster = UdpBroadcaster::new(self.config.discovery_port, local_device.clone())?;
        let broadcaster = Arc::new(broadcaster);
        {
            let mut guard = self.broadcaster.write().await;
            *guard = Some(broadcaster.clone());
        }

        // Mark as running
        self.running.store(true, Ordering::Relaxed);

        // Create new cancellation token
        let new_token = tokio_util::sync::CancellationToken::new();
        let cancel_token = new_token.clone();
        {
            let mut guard = self.cancel_token.write().await;
            *guard = new_token;
        }

        // Start broadcast task
        let broadcaster_clone = broadcaster.clone();
        let cancel_token_clone = cancel_token.clone();
        let interval_duration = self.config.broadcast_interval;
        tokio::spawn(async move {
            let mut timer = interval(interval_duration);
            timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);

            loop {
                tokio::select! {
                    _ = cancel_token_clone.cancelled() => {
                        tracing::debug!("Broadcast task cancelled");
                        break;
                    }
                    _ = timer.tick() => {
                        if let Err(e) = broadcaster_clone.send_announce() {
                            tracing::warn!("Failed to send broadcast: {}", e);
                        }
                    }
                }
            }
        });

        // Start receive task
        let peers = self.peers.clone();
        let broadcaster_recv = broadcaster.clone();
        let event_dispatcher = self.event_dispatcher.clone();
        let local_device_id = local_device.id.clone();
        let cancel_token_clone = cancel_token.clone();
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = cancel_token_clone.cancelled() => {
                        tracing::debug!("Receive task cancelled");
                        break;
                    }
                    result = async {
                        // Small sleep to prevent busy loop in non-blocking mode
                        sleep(Duration::from_millis(10)).await;
                        broadcaster_recv.try_recv()
                    } => {
                        match result {
                            Ok(Some((message, _addr))) => {
                                Self::handle_broadcast_message(
                                    &message,
                                    &local_device_id,
                                    &peers,
                                    &event_dispatcher,
                                ).await;
                            }
                            Ok(None) => {
                                // No message available, continue
                            }
                            Err(e) => {
                                tracing::debug!("Error receiving broadcast: {}", e);
                            }
                        }
                    }
                }
            }
        });

        // Start timeout monitor task
        let peers_clone = self.peers.clone();
        let event_dispatcher_clone = self.event_dispatcher.clone();
        let timeout_duration = self.config.peer_timeout;
        let cancel_token_clone = cancel_token.clone();
        tokio::spawn(async move {
            let mut timer = interval(Duration::from_secs(1));
            timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);

            loop {
                tokio::select! {
                    _ = cancel_token_clone.cancelled() => {
                        tracing::debug!("Timeout monitor task cancelled");
                        break;
                    }
                    _ = timer.tick() => {
                        Self::check_peer_timeouts(
                            &peers_clone,
                            &event_dispatcher_clone,
                            timeout_duration,
                        ).await;
                    }
                }
            }
        });

        // Emit discovery started event
        self.event_dispatcher.emit(CoreEvent::DiscoveryStarted);

        // Send initial announce
        broadcaster.send_announce()?;

        tracing::info!("Discovery service started on port {}", self.config.discovery_port);

        Ok(())
    }

    /// Handles an incoming broadcast message.
    async fn handle_broadcast_message(
        message: &BroadcastMessage,
        local_device_id: &str,
        peers: &Arc<RwLock<HashMap<String, PeerDevice>>>,
        event_dispatcher: &EventDispatcher,
    ) {
        match message {
            BroadcastMessage::Announce { device } => {
                // Ignore our own announcements
                if device.id == local_device_id {
                    return;
                }

                let mut peers_guard = peers.write().await;
                let now = chrono::Utc::now().timestamp();

                if let Some(existing) = peers_guard.get_mut(&device.id) {
                    // Update existing peer
                    existing.last_seen = now;
                    existing.name = device.name.clone();
                    existing.host = device.host.clone();
                    existing.port = device.port;
                    tracing::debug!("Updated peer: {} ({})", existing.name, existing.host);
                } else {
                    // New peer discovered
                    let peer = PeerDevice {
                        id: device.id.clone(),
                        name: device.name.clone(),
                        platform: device.platform,
                        host: device.host.clone(),
                        port: device.port,
                        last_seen: now,
                    };

                    tracing::info!("Discovered new peer: {} ({})", peer.name, peer.host);
                    peers_guard.insert(peer.id.clone(), peer.clone());

                    // Emit event
                    event_dispatcher.emit(CoreEvent::PeerDiscovered { peer });
                }
            }
            BroadcastMessage::Bye { device_id } => {
                // Ignore if it's our own bye
                if device_id == local_device_id {
                    return;
                }

                let mut peers_guard = peers.write().await;
                if peers_guard.remove(device_id).is_some() {
                    tracing::info!("Peer left: {}", device_id);
                    event_dispatcher.emit(CoreEvent::PeerLost {
                        peer_id: device_id.clone(),
                    });
                }
            }
        }
    }

    /// Checks for peer timeouts and removes stale peers.
    async fn check_peer_timeouts(
        peers: &Arc<RwLock<HashMap<String, PeerDevice>>>,
        event_dispatcher: &EventDispatcher,
        timeout: Duration,
    ) {
        let now = chrono::Utc::now().timestamp();
        let timeout_secs = timeout.as_secs() as i64;

        let mut peers_guard = peers.write().await;
        let timed_out: Vec<(String, String)> = peers_guard
            .iter()
            .filter(|(_, peer)| now - peer.last_seen > timeout_secs)
            .map(|(_, peer)| (peer.id.clone(), peer.name.clone()))
            .collect();

        for (peer_id, peer_name) in timed_out {
            peers_guard.remove(&peer_id);
            tracing::info!("Peer timed out: {} ({})", peer_name, peer_id);
            event_dispatcher.emit(CoreEvent::PeerLost { peer_id });
        }
    }

    /// Stops the discovery service.
    ///
    /// This will:
    /// 1. Send a bye message to announce departure
    /// 2. Cancel all running tasks
    /// 3. Clear the peer list
    pub async fn stop(&self) -> Result<()> {
        if !self.running.load(Ordering::Relaxed) {
            return Err(CoreError::DiscoveryNotRunning);
        }

        // Send bye message
        {
            let broadcaster_guard = self.broadcaster.read().await;
            if let Some(ref broadcaster) = *broadcaster_guard {
                let _ = broadcaster.send_bye();
            }
        }

        // Cancel all tasks
        {
            let guard = self.cancel_token.read().await;
            guard.cancel();
        }

        // Mark as not running
        self.running.store(false, Ordering::Relaxed);

        // Clear broadcaster
        {
            let mut broadcaster_guard = self.broadcaster.write().await;
            *broadcaster_guard = None;
        }

        // Clear peer list
        let mut peers = self.peers.write().await;
        peers.clear();

        // Emit discovery stopped event
        self.event_dispatcher.emit(CoreEvent::DiscoveryStopped);

        tracing::info!("Discovery service stopped");

        Ok(())
    }

    /// Returns all discovered peers.
    pub async fn get_peers(&self) -> Vec<PeerDevice> {
        let peers = self.peers.read().await;
        peers.values().cloned().collect()
    }

    /// Returns a specific peer by ID.
    pub async fn get_peer(&self, id: &str) -> Option<PeerDevice> {
        let peers = self.peers.read().await;
        peers.get(id).cloned()
    }

    /// Returns the number of discovered peers.
    pub async fn peer_count(&self) -> usize {
        let peers = self.peers.read().await;
        peers.len()
    }

    /// Returns true if the discovery service is running.
    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::Relaxed)
    }

    /// Manually pings a peer to verify availability.
    ///
    /// This can be used to verify a peer is still reachable before
    /// initiating a transfer.
    pub async fn ping_peer(&self, peer: &PeerDevice) -> Result<bool> {
        match self.pinger.ping(peer).await {
            Ok(response) => {
                // Update peer info from response
                let mut peers = self.peers.write().await;
                if let Some(existing) = peers.get_mut(&peer.id) {
                    existing.last_seen = chrono::Utc::now().timestamp();
                    existing.name = response.device.name;
                    existing.host = response.device.host;
                    existing.port = response.device.port;
                }
                Ok(true)
            }
            Err(e) => {
                tracing::debug!("Ping failed for peer {}: {}", peer.id, e);
                Ok(false)
            }
        }
    }

    /// Clears all discovered peers.
    ///
    /// Does not emit PeerLost events.
    pub async fn clear_peers(&self) {
        let mut peers = self.peers.write().await;
        peers.clear();
    }

    /// Forces a broadcast announcement now.
    ///
    /// Useful for announcing presence immediately after a user action.
    pub async fn announce_now(&self) -> Result<()> {
        let broadcaster_guard = self.broadcaster.read().await;
        if let Some(ref broadcaster) = *broadcaster_guard {
            broadcaster.send_announce()
        } else {
            Err(CoreError::DiscoveryNotRunning)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    struct MockCapabilities {
        device_id: String,
        device_name: String,
        local_ip: std::net::IpAddr,
    }

    impl MockCapabilities {
        fn new() -> Self {
            Self {
                device_id: "test-device-id".to_string(),
                device_name: "Test Device".to_string(),
                local_ip: "127.0.0.1".parse().unwrap(),
            }
        }
    }

    impl PlatformCapabilities for MockCapabilities {
        fn get_download_dir(&self) -> std::path::PathBuf {
            std::env::temp_dir().join("localsend-test")
        }

        fn get_app_data_dir(&self) -> std::path::PathBuf {
            std::env::temp_dir().join("localsend-test-data")
        }

        fn get_device_id(&self) -> Result<String> {
            Ok(self.device_id.clone())
        }

        fn get_device_name(&self) -> String {
            self.device_name.clone()
        }

        fn get_local_ip(&self) -> Result<std::net::IpAddr> {
            Ok(self.local_ip)
        }

        fn get_platform(&self) -> Platform {
            Platform::Macos
        }
    }

    struct MockEventSender {
        events: Mutex<Vec<CoreEvent>>,
    }

    impl MockEventSender {
        fn new() -> Self {
            Self {
                events: Mutex::new(Vec::new()),
            }
        }

        fn get_events(&self) -> Vec<CoreEvent> {
            self.events.lock().unwrap().clone()
        }
    }

    impl crate::capabilities::EventSender for MockEventSender {
        fn send(&self, event: CoreEvent) {
            self.events.lock().unwrap().push(event);
        }

        fn send_delayed(&self, _event: CoreEvent, _delay_ms: u64) {}
    }

    #[tokio::test]
    async fn test_discovery_creation() {
        let config = CoreConfig::default();
        let sender = Arc::new(MockEventSender::new());
        let dispatcher = EventDispatcher::new(sender);
        let capabilities = Arc::new(MockCapabilities::new());

        let discovery = DiscoveryCore::new(config, dispatcher, capabilities);
        assert!(!discovery.is_running());
    }

    #[tokio::test]
    async fn test_discovery_start_stop() {
        let config = CoreConfig::test();
        let sender = Arc::new(MockEventSender::new());
        let dispatcher = EventDispatcher::new(sender.clone());
        let capabilities = Arc::new(MockCapabilities::new());

        let discovery = DiscoveryCore::new(config, dispatcher, capabilities);

        // Start
        discovery.start().await.unwrap();
        assert!(discovery.is_running());

        // Give it a moment to start
        sleep(Duration::from_millis(100)).await;

        // Stop
        discovery.stop().await.unwrap();
        assert!(!discovery.is_running());

        // Check for DiscoveryStarted and DiscoveryStopped events
        let events = sender.get_events();
        assert!(events.iter().any(|e| matches!(e, CoreEvent::DiscoveryStarted)));
        assert!(events.iter().any(|e| matches!(e, CoreEvent::DiscoveryStopped)));
    }

    #[tokio::test]
    async fn test_get_peers_empty() {
        let config = CoreConfig::default();
        let sender = Arc::new(MockEventSender::new());
        let dispatcher = EventDispatcher::new(sender);
        let capabilities = Arc::new(MockCapabilities::new());

        let discovery = DiscoveryCore::new(config, dispatcher, capabilities);

        let peers = discovery.get_peers().await;
        assert!(peers.is_empty());
    }

    #[tokio::test]
    async fn test_double_start_fails() {
        let config = CoreConfig::test();
        let sender = Arc::new(MockEventSender::new());
        let dispatcher = EventDispatcher::new(sender);
        let capabilities = Arc::new(MockCapabilities::new());

        let discovery = DiscoveryCore::new(config, dispatcher, capabilities);

        discovery.start().await.unwrap();
        let result = discovery.start().await;
        assert!(result.is_err());

        discovery.stop().await.unwrap();
    }

    #[tokio::test]
    async fn test_stop_without_start_fails() {
        let config = CoreConfig::default();
        let sender = Arc::new(MockEventSender::new());
        let dispatcher = EventDispatcher::new(sender);
        let capabilities = Arc::new(MockCapabilities::new());

        let discovery = DiscoveryCore::new(config, dispatcher, capabilities);

        let result = discovery.stop().await;
        assert!(result.is_err());
    }
}
