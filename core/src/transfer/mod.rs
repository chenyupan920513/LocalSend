//! File Transfer Module
//!
//! This module implements the file transfer functionality for LocalSend.
//! It handles the complete transfer lifecycle including:
//!
//! - Protocol negotiation between sender and receiver
//! - Session state machine management
//! - Chunked file transfer with progress tracking
//! - Pause/resume support
//! - Event dispatching for UI updates
//!
//! # Architecture
//!
//! The transfer module consists of several components:
//!
//! - [`protocol`] - Transfer protocol definitions and HTTP client
//! - [`session`] - Session manager for tracking transfer state
//! - [`chunk_manager`] - Chunk calculation and management
//! - [`service`] - Main TransferCore service
//!
//! # Transfer Flow
//!
//! ## Sending Files
//!
//! 1. User calls `send_files(peer, files)`
//! 2. Create session with `Pending` state
//! 3. Send `POST /api/send` to negotiate transfer
//! 4. Wait for `accepted` response (state: `Negotiating`)
//! 5. If accepted, start uploading files (state: `Transferring`)
//! 6. For each file, upload in chunks to `/api/upload/:sessionId`
//! 7. Emit progress events during transfer
//! 8. On completion, emit `TransferCompleted` event
//!
//! ## Receiving Files
//!
//! 1. HTTP server receives `POST /api/send` request
//! 2. Create incoming request and emit `IncomingRequest` event
//! 3. User calls `accept_request(request_id)`
//! 4. Session transitions to `Negotiating`, then `Transferring`
//! 5. Server receives file chunks and saves them
//! 6. Emit progress events during transfer
//! 7. On completion, emit `TransferCompleted` event

pub mod protocol;
pub mod session;
pub mod chunk_manager;
pub mod service;

pub use protocol::{TransferProtocol, ProtocolError};
pub use session::SessionManager;
pub use chunk_manager::{ChunkManager, Chunk};
pub use service::TransferCore;
