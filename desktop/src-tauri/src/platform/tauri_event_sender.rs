//! Tauri Event Sender Implementation
//!
//! Implements the EventSender trait for Tauri, forwarding events from
//! the Rust core to the frontend using Tauri's event system.

use localsend_core::models::CoreEvent;
use localsend_core::capabilities::EventSender;
use tauri::{AppHandle, Emitter, Runtime};
use tracing::{debug, warn};

/// Tauri event sender implementation.
///
/// Forwards events from the Rust core to the Tauri frontend using
/// Tauri's built-in event system. Implements the EventSender trait
/// from localsend-core.
///
/// # Example
///
/// ```rust,ignore
/// use crate::platform::TauriEventSender;
/// use localsend_core::models::CoreEvent;
///
/// let sender = Arc::new(TauriEventSender::new(app_handle));
///
/// // Send event immediately
/// sender.send(CoreEvent::PeerDiscovered { peer });
///
/// // Send with delay (for throttling)
/// sender.send_delayed(CoreEvent::TransferProgress { ... }, 100);
/// ```
pub struct TauriEventSender<R: Runtime> {
    app_handle: AppHandle<R>,
}

impl<R: Runtime> TauriEventSender<R> {
    /// Creates a new TauriEventSender.
    ///
    /// # Arguments
    ///
    /// * `app_handle` - Tauri application handle for emitting events
    pub fn new(app_handle: AppHandle<R>) -> Self {
        Self { app_handle }
    }

    /// Returns the event type name for the given CoreEvent.
    fn event_name(event: &CoreEvent) -> &'static str {
        event.event_type()
    }

    /// Emits an event to all frontend windows.
    ///
    /// # Arguments
    ///
    /// * `event` - The event to send
    fn emit_event(&self, event: CoreEvent) {
        let event_name = Self::event_name(&event);
        debug!("Emitting event: {}", event_name);

        if let Err(e) = self.app_handle.emit(event_name, &event) {
            warn!("Failed to emit event '{}': {}", event_name, e);
        }
    }
}

impl<R: Runtime> EventSender for TauriEventSender<R> {
    fn send(&self, event: CoreEvent) {
        self.emit_event(event);
    }

    fn send_delayed(&self, event: CoreEvent, delay_ms: u64) {
        let app_handle = self.app_handle.clone();

        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
            let event_name = event.event_type();
            if let Err(e) = app_handle.emit(event_name, &event) {
                warn!("Failed to emit delayed event '{}': {}", event_name, e);
            }
        });
    }
}

impl<R: Runtime> Clone for TauriEventSender<R> {
    fn clone(&self) -> Self {
        Self {
            app_handle: self.app_handle.clone(),
        }
    }
}

// Implement Send + Sync for thread safety
unsafe impl<R: Runtime> Send for TauriEventSender<R> {}
unsafe impl<R: Runtime> Sync for TauriEventSender<R> {}

#[cfg(test)]
mod tests {
    use super::*;
    use localsend_core::models::{PeerDevice, Platform};

    #[test]
    fn test_event_name() {
        let peer = PeerDevice {
            id: "test".to_string(),
            name: "Test".to_string(),
            platform: Platform::Macos,
            host: "127.0.0.1".to_string(),
            port: 53317,
            last_seen: 0,
        };

        let event = CoreEvent::PeerDiscovered { peer };
        assert_eq!(TauriEventSender::<tauri::Wry>::event_name(&event), "peer-discovered");

        let event = CoreEvent::TransferProgress {
            session_id: "test".to_string(),
            file_index: 0,
            transferred: 100,
            total: 1000,
            speed_bps: Some(1000),
            eta_seconds: Some(10),
        };
        assert_eq!(TauriEventSender::<tauri::Wry>::event_name(&event), "transfer-progress");
    }
}
