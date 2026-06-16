//! Security Policy Module
//!
//! This module implements security policies for LocalSend, including:
//!
//! - Device pairing and trust management
//! - Pin verification for transfer approval
//! - Checksum verification for file integrity
//! - Encryption support for secure transfers
//!
//! # Security Layers
//!
//! ```text
//! ┌─────────────────────────────────────────────────────────┐
//! │                    SecurityPolicy                      │
//! │  ┌─────────────────────────────────────────────────┐  │
//! │  │                   Pairing                        │  │
//! │  │  - Device pairing management                    │  │
//! │  │  - Trust store (persistent)                    │  │
//! │  │  - Pairing request/approval flow               │  │
//! │  └─────────────────────────────────────────────────┘  │
//! │  ┌─────────────────────────────────────────────────┐  │
//! │  │                  Verification                    │  │
//! │  │  - PIN verification for transfers              │  │
//! │  │  - Checksum validation after transfer         │  │
//! │  └─────────────────────────────────────────────────┘  │
//! │  ┌─────────────────────────────────────────────────┐  │
//! │  │                  Encryption                     │  │
//! │  │  - Optional AES encryption for transfers       │  │
//! │  │  - Key exchange via pairing                  │  │
//! │  └─────────────────────────────────────────────────┘  │
//! └─────────────────────────────────────────────────────────┘
//! ```

mod policy;
mod pairing;

pub use policy::SecurityPolicy;
pub use pairing::{PairingManager, PairedDevice, PairingRequest, PairingState};
