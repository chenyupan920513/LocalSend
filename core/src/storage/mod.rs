//! File Storage Module
//!
//! This module provides file storage management for LocalSend, handling:
//!
//! - **Received files**: Storing incoming files in the download directory
//! - **Unique filenames**: Automatic conflict resolution when files exist
//! - **Checkpoints**: Persisting transfer progress for resume functionality
//! - **History**: Tracking received files for UI display
//!
//! # Architecture
//!
//! ```text
//! StorageCore
//! ├── download_dir/           # Root for received files
//! │   └── LocalSend/          # Configurable subdirectory
//! │       ├── file1.txt
//! │       ├── file1 (1).txt   # Auto-renamed on conflict
//! │       └── ...
//! ├── checkpoints/            # Transfer checkpoints (JSON)
//! │   ├── session-abc.json
//! │   └── ...
//! └── history.json            # Received files history
//! ```
//!
//! # Thread Safety
//!
//! All operations are thread-safe. The implementation uses async file I/O
//! and interior mutability for concurrent access.

mod service;

pub use service::StorageCore;
