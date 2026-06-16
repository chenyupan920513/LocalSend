//! Platform Capability Traits
//!
//! These traits define the interfaces that platform-specific adapters must implement.
//! The core library uses these traits to access platform features without being
//! coupled to any specific platform implementation.

mod platform;
mod file_picker;
mod event_sender;
mod session_store;

pub use platform::PlatformCapabilities;
pub use file_picker::{FilePicker, SelectedFile, FilePickerOptions, FileFilter};
pub use event_sender::EventSender;
pub use session_store::SessionStore;
