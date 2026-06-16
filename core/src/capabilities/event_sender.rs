//! Event Sender Trait
//!
//! Defines the interface for sending events from Rust core to frontend.

use crate::models::CoreEvent;

/// Event sending capability interface.
///
/// This trait enables the Rust core to push events to the frontend UI layer.
/// Platform adapters implement this to bridge events through their specific
/// IPC mechanisms.
///
/// # Thread Safety
///
/// All implementations must be `Send + Sync` to allow events to be sent
/// from any async task.
///
/// # Desktop Implementation (Tauri)
///
/// Uses Tauri's event system:
///
/// ```rust,ignore
/// use tauri::AppHandle;
/// use localsend_core::{EventSender, CoreEvent};
///
/// pub struct TauriEventSender {
///     app_handle: AppHandle,
/// }
///
/// impl EventSender for TauriEventSender {
///     fn send(&self, event: CoreEvent) {
///         let event_name = match &event {
///             CoreEvent::PeerDiscovered { .. } => "peer-discovered",
///             CoreEvent::TransferProgress { .. } => "transfer-progress",
///             // ...
///         };
///         self.app_handle.emit(event_name, &event).ok();
///     }
///
///     fn send_delayed(&self, event: CoreEvent, delay_ms: u64) {
///         let app = self.app_handle.clone();
///         tokio::spawn(async move {
///             tokio::time::sleep(Duration::from_millis(delay_ms)).await;
///             app.emit("core-event", &event).ok();
///         });
///     }
/// }
/// ```
///
/// # Mobile Implementation (UniFFI)
///
/// Uses a callback interface:
///
/// ```rust,ignore
/// use localsend_core::{EventSender, CoreEvent};
///
/// #[uniffi::export(callback_interface)]
/// pub trait EventCallback: Send + Sync {
///     fn on_event(&self, event: CoreEvent);
/// }
///
/// pub struct UniFFIEventSender {
///     callback: Box<dyn EventCallback>,
/// }
///
/// impl EventSender for UniFFIEventSender {
///     fn send(&self, event: CoreEvent) {
///         self.callback.on_event(event);
///     }
/// }
/// ```
pub trait EventSender: Send + Sync {
    /// Sends an event to the frontend immediately.
    ///
    /// # Arguments
    ///
    /// * `event` - The event to send
    ///
    /// # Note
    ///
    /// This method should not block. If the event cannot be sent,
    /// it should be silently ignored or logged.
    fn send(&self, event: CoreEvent);

    /// Sends an event to the frontend after a delay.
    ///
    /// This is useful for batching UI updates, such as throttling
    /// progress events during large file transfers.
    ///
    /// # Arguments
    ///
    /// * `event` - The event to send
    /// * `delay_ms` - Delay in milliseconds before sending
    ///
    /// # Note
    ///
    /// The implementation should spawn an async task for the delay
    /// rather than blocking the current thread.
    fn send_delayed(&self, event: CoreEvent, delay_ms: u64);
}
