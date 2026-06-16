//! Data models shared between frontend and backend.
//!
//! All models implement serde for serialization, allowing platform adapters to convert to language-specific types.

mod device;
mod transfer;
mod events;

pub use device::{Platform, PeerDevice, LocalDevice, DeviceInfo};
pub use transfer::{
    TransferFile, TransferSession, TransferStatus, TransferDirection,
    SessionState, SessionCheckpoint, IncomingTransferRequest,
    BroadcastMessage, PingResponse, SendRequest, SendResponse, ReceivedFile,
};
pub use events::CoreEvent;
