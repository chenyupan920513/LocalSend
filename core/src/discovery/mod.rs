//! Discovery module for peer device discovery.
//!
//! This module implements the device discovery mechanism using:
//! - UDP broadcast for announcing presence on the local network
//! - HTTP ping for verifying peer availability
//!
//! # Architecture
//!
//! ```text
//! ┌─────────────────────────────────────────────────────────────────┐
//! │                      DiscoveryCore                               │
//! │  ┌─────────────────────────────────────────────────────────┐    │
//! │  │                    Broadcast Task                        │    │
//! │  │  - Periodically sends UDP announce messages              │    │
//! │  │  - Listens for incoming broadcasts from other devices    │    │
//! │  └─────────────────────────────────────────────────────────┘    │
//! │  ┌─────────────────────────────────────────────────────────┐    │
//! │  │                    Timeout Task                          │    │
//! │  │  - Monitors peer last_seen timestamps                    │    │
//! │  │  - Removes peers that exceed timeout threshold           │    │
//! │  └─────────────────────────────────────────────────────────┘    │
//! │  ┌─────────────────────────────────────────────────────────┐    │
//! │  │                   Peer Registry                          │    │
//! │  │  - Thread-safe storage of discovered peers               │    │
//! │  │  - Updates last_seen on each announcement/ping           │    │
//! │  └─────────────────────────────────────────────────────────┘    │
//! └─────────────────────────────────────────────────────────────────┘
//! ```

mod udp;
mod http;
mod service;

pub use service::DiscoveryCore;
