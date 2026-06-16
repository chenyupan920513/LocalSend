// EventSender adapter
// Trait definition (EventCallback) is in lib.rs

use std::sync::Arc;
use std::time::Duration;

use ::lscore as core_impl;
use crate::EventCallback;

pub struct EventSenderAdapter {
    pub inner: Arc<dyn EventCallback>,
}

impl core_impl::EventSender for EventSenderAdapter {
    fn send(&self, event: core_impl::CoreEvent) {
        let json = serde_json::to_string(&event).unwrap_or_default();
        self.inner.on_event(json);
    }
    fn send_delayed(&self, event: core_impl::CoreEvent, delay_ms: u64) {
        let cb = self.inner.clone();
        let json = serde_json::to_string(&event).unwrap_or_default();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(delay_ms)).await;
            cb.on_event(json);
        });
    }
}
