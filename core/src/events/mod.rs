//! Event system module
//!
//! This module provides the event dispatcher for sending events from the Rust core
//! to platform adapters (Tauri/UniFFI).

mod dispatcher;

pub use dispatcher::EventDispatcher;
