//! Platform-specific implementations for desktop (Tauri).
//!
//! This module provides implementations of the core capability traits
//! for the desktop platform using Tauri's APIs.

mod desktop_capabilities;
mod desktop_file_picker;
mod desktop_session_store;
mod tauri_event_sender;

pub use desktop_capabilities::DesktopCapabilities;
pub use desktop_file_picker::DesktopFilePicker;
pub use desktop_session_store::DesktopSessionStore;
pub use tauri_event_sender::TauriEventSender;
