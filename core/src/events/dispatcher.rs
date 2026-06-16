//! Event Dispatcher
//!
//! Responsible for dispatching events from the core to platform adapters.
//! Supports throttling for high-frequency events like transfer progress.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Instant;

use crate::capabilities::EventSender;
use crate::models::CoreEvent;

/// Minimum interval for progress events (in milliseconds)
const MIN_PROGRESS_INTERVAL_MS: u64 = 100;

/// Event Dispatcher
///
/// Dispatches events from the Rust core to platform adapters.
/// Supports:
/// - Event throttling for high-frequency updates
/// - Pause/resume for batch operations
#[derive(Clone)]
pub struct EventDispatcher {
    sender: Arc<dyn EventSender>,
    enabled: Arc<AtomicBool>,
}

impl EventDispatcher {
    /// Create a new event dispatcher
    pub fn new(sender: Arc<dyn EventSender>) -> Self {
        Self {
            sender,
            enabled: Arc::new(AtomicBool::new(true)),
        }
    }

    /// Emit an event immediately
    pub fn emit(&self, event: CoreEvent) {
        if self.enabled.load(Ordering::Relaxed) {
            self.sender.send(event);
        }
    }

    /// Emit a progress event with throttling
    ///
    /// Only emits if enough time has passed since the last emit.
    /// This prevents flooding the UI with too many progress updates.
    pub fn emit_progress(&self, event: CoreEvent, last_emit_time: &mut Instant) -> bool {
        let now = Instant::now();
        let elapsed = now.duration_since(*last_emit_time).as_millis() as u64;

        if elapsed >= MIN_PROGRESS_INTERVAL_MS {
            self.emit(event);
            *last_emit_time = now;
            true
        } else {
            false
        }
    }

    /// Emit an event with a delay
    ///
    /// Useful for batch updates or deferred notifications.
    pub fn emit_delayed(&self, event: CoreEvent, delay_ms: u64) {
        if self.enabled.load(Ordering::Relaxed) {
            self.sender.send_delayed(event, delay_ms);
        }
    }

    /// Pause event dispatching
    ///
    /// All subsequent emit calls will be ignored until resume is called.
    pub fn pause(&self) {
        self.enabled.store(false, Ordering::Relaxed);
    }

    /// Resume event dispatching
    pub fn resume(&self) {
        self.enabled.store(true, Ordering::Relaxed);
    }

    /// Check if dispatching is enabled
    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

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

    impl EventSender for MockEventSender {
        fn send(&self, event: CoreEvent) {
            self.events.lock().unwrap().push(event);
        }

        fn send_delayed(&self, _event: CoreEvent, _delay_ms: u64) {
            // For testing, we don't implement delay
        }
    }

    #[test]
    fn test_emit_event() {
        let sender = Arc::new(MockEventSender::new());
        let dispatcher = EventDispatcher::new(sender.clone());

        let event = CoreEvent::CoreStarted {
            device_id: "test".to_string(),
        };
        dispatcher.emit(event.clone());

        let events = sender.get_events();
        assert_eq!(events.len(), 1);
    }

    #[test]
    fn test_pause_resume() {
        let sender = Arc::new(MockEventSender::new());
        let dispatcher = EventDispatcher::new(sender.clone());

        dispatcher.pause();
        assert!(!dispatcher.is_enabled());

        let event = CoreEvent::CoreStarted {
            device_id: "test".to_string(),
        };
        dispatcher.emit(event);

        assert!(sender.get_events().is_empty());

        dispatcher.resume();
        assert!(dispatcher.is_enabled());

        dispatcher.emit(CoreEvent::CoreStopped);
        assert_eq!(sender.get_events().len(), 1);
    }

    #[test]
    fn test_emit_progress_throttling() {
        let sender = Arc::new(MockEventSender::new());
        let dispatcher = EventDispatcher::new(sender.clone());

        // Initialize last_emit to a time in the past so first emit succeeds
        let mut last_emit = Instant::now() - std::time::Duration::from_millis(200);

        // First emit should succeed
        let result = dispatcher.emit_progress(
            CoreEvent::TransferProgress {
                session_id: "test".to_string(),
                file_index: 0,
                transferred: 100,
                total: 1000,
                speed_bps: Some(1000),
                eta_seconds: Some(10),
            },
            &mut last_emit,
        );
        assert!(result);

        // Immediate second emit should be throttled
        let result = dispatcher.emit_progress(
            CoreEvent::TransferProgress {
                session_id: "test".to_string(),
                file_index: 0,
                transferred: 200,
                total: 1000,
                speed_bps: Some(1000),
                eta_seconds: Some(9),
            },
            &mut last_emit,
        );
        assert!(!result);
    }
}
