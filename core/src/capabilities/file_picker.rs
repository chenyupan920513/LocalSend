//! File Picker Trait
//!
//! Defines file selection and reading capabilities.

use std::path::{Path, PathBuf};
use serde::{Deserialize, Serialize};
use crate::error::Result;
use crate::models::TransferFile;

/// Information about a selected file.
///
/// Represents a file that the user has selected through the platform's
/// file picker interface.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SelectedFile {
    /// Unique identifier for this file within the selection context
    pub id: String,
    /// Full path to the file on the filesystem
    pub path: PathBuf,
    /// Display name (filename without path)
    pub name: String,
    /// File size in bytes
    pub size: u64,
    /// MIME type if known
    pub mime_type: Option<String>,
}

/// Options for file picker dialogs.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct FilePickerOptions {
    /// Allow selecting multiple files
    pub multiple: bool,
    /// File type filters for the picker dialog
    pub filters: Vec<FileFilter>,
}

/// File type filter for picker dialogs.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileFilter {
    /// Display name for the filter (e.g., "Images")
    pub name: String,
    /// File extensions to include (e.g., ["jpg", "png"])
    pub extensions: Vec<String>,
}

/// File selection and reading capabilities.
///
/// This trait handles file picker interactions, which vary significantly
/// between platforms:
///
/// - **Desktop**: Native file dialogs
/// - **Android**: Storage Access Framework (SAF) with content:// URIs
/// - **iOS**: Document picker with sandbox restrictions
///
/// # Thread Safety
///
/// All implementations must be `Send + Sync` to allow async operations.
///
/// # Example Usage
///
/// ```rust,ignore
/// let picker = platform.file_picker();
///
/// // Pick files
/// let files = picker.pick_files(FilePickerOptions {
///     multiple: true,
///     filters: vec![FileFilter {
///         name: "Images".to_string(),
///         extensions: vec!["jpg".to_string(), "png".to_string()],
///     }],
/// }).await?;
///
/// // Read chunks for transfer
/// for file in &files {
///     let chunk = picker.read_file_chunk(&file.id, 0, 65536).await?;
///     // send chunk...
/// }
/// ```
#[async_trait::async_trait]
pub trait FilePicker: Send + Sync {
    /// Opens a file picker dialog and returns selected files.
    ///
    /// # Arguments
    ///
    /// * `options` - Picker configuration (single/multiple, filters)
    ///
    /// # Returns
    ///
    /// A vector of selected file information. Empty if user cancelled.
    ///
    /// # Errors
    ///
    /// Returns an error if the picker cannot be opened or if access is denied.
    async fn pick_files(&self, options: FilePickerOptions) -> Result<Vec<SelectedFile>>;

    /// Saves a received file to the specified destination.
    ///
    /// This is used when receiving files. The platform adapter handles
    /// writing to the appropriate location.
    ///
    /// # Arguments
    ///
    /// * `file` - The received file metadata
    /// * `dest` - Destination path
    ///
    /// # Returns
    ///
    /// The actual path where the file was saved.
    ///
    /// # Errors
    ///
    /// Returns an error if the file cannot be written.
    async fn save_file(&self, file: &TransferFile, dest: &Path) -> Result<PathBuf>;

    /// Reads a chunk of file content for transmission.
    ///
    /// This method enables streaming large files without loading them
    /// entirely into memory.
    ///
    /// # Arguments
    ///
    /// * `file_id` - Identifier of the file to read
    /// * `offset` - Byte offset to start reading from
    /// * `length` - Maximum number of bytes to read
    ///
    /// # Returns
    ///
    /// The file content as bytes. May be shorter than requested if
    /// the end of file is reached.
    ///
    /// # Errors
    ///
    /// Returns an error if the file cannot be read or the offset is invalid.
    async fn read_file_chunk(&self, file_id: &str, offset: u64, length: u64) -> Result<Vec<u8>>;

    /// Persists a received file from a temp location to the platform's final location.
    ///
    /// The HTTP upload handler streams chunks to a temp file in app-private storage,
    /// then asks the platform layer to put it in its final user-visible location.
    /// On Android the platform implementation may copy `src_path` to a SAF tree URI
    /// (returning a `content://` URI). On desktop it typically moves the file to
    /// the configured downloads directory.
    ///
    /// # Arguments
    ///
    /// * `src_path` - Temp file the core has already finished writing
    /// * `name` - User-visible filename to use at the destination
    /// * `mime_type` - MIME type, used by SAF to choose document type
    ///
    /// # Returns
    ///
    /// The final location as a string. Format is platform-specific: a filesystem
    /// path on desktop, a filesystem path or `content://` URI on Android.
    ///
    /// # Errors
    ///
    /// Returns an error if the file cannot be persisted.
    async fn save_received_file(&self, src_path: &Path, name: &str, mime_type: &str) -> Result<String>;
}
