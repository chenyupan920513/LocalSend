//! Desktop File Picker Implementation
//!
//! Implements the FilePicker trait for desktop platforms using
//! Tauri's dialog plugin for file selection dialogs.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, Runtime};
use tokio::sync::RwLock;
use tracing::{debug, warn};

// Use localsend-core types
use localsend_core::{
    capabilities::{FilePicker, FilePickerOptions, FileFilter, SelectedFile, PlatformCapabilities},
    models::TransferFile,
    error::Result,
};

/// Error type for file picker operations.
#[derive(Debug, thiserror::Error)]
pub enum FilePickerError {
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),

    #[error("File not found: {0}")]
    FileNotFound(String),

    #[error("Permission denied: {0}")]
    PermissionDenied(String),

    #[error("Dialog cancelled")]
    Cancelled,

    #[error("Platform error: {0}")]
    Platform(String),
}

/// Options for file picker dialogs (desktop-specific extension).
#[derive(Debug, Clone, Default)]
pub struct DesktopFilePickerOptions {
    /// Allow selecting multiple files
    pub multiple: bool,
    /// File type filters (name, extensions)
    pub filters: Vec<(String, Vec<String>)>,
    /// Default directory to open
    pub default_path: Option<PathBuf>,
}

/// Desktop file picker implementation.
///
/// Uses Tauri's dialog plugin to provide native file selection dialogs.
/// Supports both single and multiple file selection, as well as file saving.
///
/// # Example
///
/// ```rust,ignore
/// use crate::platform::DesktopFilePicker;
///
/// let picker = DesktopFilePicker::new(app_handle);
///
/// // Pick files
/// let files = picker.pick_files(FilePickerOptions {
///     multiple: true,
///     filters: vec![("Images".to_string(), vec!["jpg".to_string(), "png".to_string()])],
/// }).await?;
///
/// // Read chunks for transfer
/// let chunk = picker.read_file_chunk(&files[0].id, 0, 65536).await?;
/// ```
pub struct DesktopFilePicker<R: Runtime> {
    app_handle: AppHandle<R>,
    /// Cache of selected files for reading chunks
    selected_files: Arc<RwLock<Vec<SelectedFile>>>,
    /// Platform capabilities (for resolving the user's download directory)
    capabilities: Arc<dyn PlatformCapabilities>,
}

impl<R: Runtime> DesktopFilePicker<R> {
    /// Creates a new DesktopFilePicker.
    ///
    /// # Arguments
    ///
    /// * `app_handle` - Tauri application handle for dialog access
    /// * `capabilities` - Platform capabilities for resolving the download dir
    pub fn new(
        app_handle: AppHandle<R>,
        capabilities: Arc<dyn PlatformCapabilities>,
    ) -> Self {
        Self {
            app_handle,
            selected_files: Arc::new(RwLock::new(Vec::new())),
            capabilities,
        }
    }

    /// Opens a file picker dialog with desktop-specific options.
    ///
    /// This is an async operation that shows a native file dialog.
    /// Returns an empty vector if the user cancels the dialog.
    ///
    /// # Arguments
    ///
    /// * `options` - Desktop picker configuration
    ///
    /// # Returns
    ///
    /// A vector of selected file information. Empty if user cancelled.
    pub async fn pick_files_desktop(&self, options: DesktopFilePickerOptions) -> std::result::Result<Vec<SelectedFile>, FilePickerError> {
        use tauri_plugin_dialog::DialogExt;

        debug!("Opening file picker dialog (multiple: {})", options.multiple);

        // Build the dialog
        let mut builder = self.app_handle.dialog().file();

        // Add filters
        for (name, extensions) in &options.filters {
            let ext_refs: Vec<&str> = extensions.iter().map(|s| s.as_str()).collect();
            builder = builder.add_filter(name, &ext_refs);
        }

        // Set default path if provided
        if let Some(path) = &options.default_path {
            builder = builder.set_directory(path);
        }

        // Show the dialog and block on result
        let result = if options.multiple {
            builder.blocking_pick_files()
        } else {
            builder.blocking_pick_file().map(|p| vec![p])
        };

        match result {
            Some(paths) => {
                // Convert FilePath list to PathBuf list
                let path_bufs: Vec<PathBuf> = paths
                    .into_iter()
                    .filter_map(|fp| fp.into_path().ok())
                    .collect();

                self.process_selected_paths(path_bufs).await
            }
            None => {
                debug!("File picker cancelled by user");
                Ok(Vec::new())
            }
        }
    }

    /// Processes selected file paths into SelectedFile structures.
    async fn process_selected_paths(&self, paths: Vec<PathBuf>) -> std::result::Result<Vec<SelectedFile>, FilePickerError> {
        let mut selected = Vec::new();
        let mut cache = self.selected_files.write().await;

        for path in paths {
            match self.create_selected_file(&path) {
                Ok(file) => {
                    cache.push(file.clone());
                    selected.push(file);
                }
                Err(e) => {
                    warn!("Failed to process file {:?}: {}", path, e);
                }
            }
        }

        debug!("Selected {} files", selected.len());
        Ok(selected)
    }

    /// Creates a SelectedFile from a path.
    fn create_selected_file(&self, path: &PathBuf) -> std::result::Result<SelectedFile, FilePickerError> {
        let metadata = std::fs::metadata(path).map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                FilePickerError::FileNotFound(path.display().to_string())
            } else if e.kind() == std::io::ErrorKind::PermissionDenied {
                FilePickerError::PermissionDenied(path.display().to_string())
            } else {
                FilePickerError::Io(e)
            }
        })?;

        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "unknown".to_string());

        let mime_type = mime_guess::from_path(path).first().map(|m| m.to_string());

        Ok(SelectedFile {
            id: uuid::Uuid::new_v4().to_string(),
            path: path.clone(),
            name,
            size: metadata.len(),
            mime_type,
        })
    }

    /// Saves a received file to the specified destination.
    ///
    /// Opens a save dialog to let the user choose the destination.
    ///
    /// # Arguments
    ///
    /// * `file` - The received file metadata
    /// * `default_name` - Default filename for the save dialog
    ///
    /// # Returns
    ///
    /// The actual path where the file was saved, or None if cancelled.
    pub async fn save_file_dialog(
        &self,
        file: &TransferFile,
        default_name: Option<&str>,
    ) -> Result<Option<PathBuf>> {
        use tauri_plugin_dialog::DialogExt;

        debug!("Opening save file dialog for: {}", file.name);

        let mut builder = self.app_handle.dialog().file();

        builder = builder.set_file_name(default_name.unwrap_or(&file.name));

        let result = builder.blocking_save_file();

        match result {
            Some(save_path) => {
                let path = save_path.into_path().map_err(|e| {
                    to_core_error(FilePickerError::Platform(format!("Invalid path: {}", e)))
                })?;
                debug!("User selected save path: {:?}", path);
                Ok(Some(path))
            }
            _ => {
                debug!("Save dialog cancelled");
                Ok(None)
            }
        }
    }

    /// Saves a received file to a specific path.
    ///
    /// # Arguments
    ///
    /// * `file` - The received file metadata
    /// * `dest` - Destination path
    ///
    /// # Returns
    ///
    /// The actual path where the file was saved.
    pub async fn save_file(&self, file: &TransferFile, dest: &PathBuf) -> Result<PathBuf> {
        debug!("Saving file {} to {:?}", file.name, dest);

        // Ensure parent directory exists
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent).map_err(|e| to_core_error(FilePickerError::Io(e)))?;
        }

        // For now, create a placeholder file
        // In production, the actual file data would come from the transfer
        if let Some(data) = &file.data {
            // If base64 data is provided, decode and write
            use base64::{engine::general_purpose, Engine as _};
            let decoded = general_purpose::STANDARD
                .decode(data)
                .map_err(|e| to_core_error(FilePickerError::Platform(format!("Base64 decode error: {}", e))))?;
            std::fs::write(dest, decoded).map_err(|e| to_core_error(FilePickerError::Io(e)))?;
        } else {
            // Create empty file as placeholder
            std::fs::write(dest, "").map_err(|e| to_core_error(FilePickerError::Io(e)))?;
        }

        debug!("File saved successfully: {:?}", dest);
        Ok(dest.clone())
    }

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
    pub async fn read_file_chunk(&self, file_id: &str, offset: u64, length: u64) -> Result<Vec<u8>> {
        let cache = self.selected_files.read().await;

        // Find the file by ID
        let file = cache
            .iter()
            .find(|f| f.id == file_id)
            .ok_or_else(|| {
                to_core_error(FilePickerError::FileNotFound(format!("File ID not in cache: {}", file_id)))
            })?;

        debug!(
            "Reading chunk from {} (offset: {}, length: {})",
            file.name, offset, length
        );

        // Open and seek to offset
        use std::io::{Read, Seek, SeekFrom};
        let mut handle = std::fs::File::open(&file.path).map_err(|e| to_core_error(FilePickerError::Io(e)))?;

        handle.seek(SeekFrom::Start(offset)).map_err(|e| to_core_error(FilePickerError::Io(e)))?;

        // Read up to length bytes
        let mut buffer = vec![0u8; length as usize];
        let bytes_read = handle.read(&mut buffer).map_err(|e| to_core_error(FilePickerError::Io(e)))?;
        buffer.truncate(bytes_read);

        debug!("Read {} bytes", bytes_read);
        Ok(buffer)
    }

    /// Reads the entire content of a selected file.
    ///
    /// # Arguments
    ///
    /// * `file_id` - Identifier of the file to read
    ///
    /// # Returns
    ///
    /// The entire file content as bytes.
    pub async fn read_file(&self, file_id: &str) -> Result<Vec<u8>> {
        let cache = self.selected_files.read().await;

        let file = cache
            .iter()
            .find(|f| f.id == file_id)
            .ok_or_else(|| {
                to_core_error(FilePickerError::FileNotFound(format!("File ID not in cache: {}", file_id)))
            })?;

        debug!("Reading entire file: {}", file.name);
        std::fs::read(&file.path).map_err(|e| to_core_error(FilePickerError::Io(e)))
    }

    /// Clears the file cache.
    pub async fn clear_cache(&self) {
        let mut cache = self.selected_files.write().await;
        cache.clear();
        debug!("File picker cache cleared");
    }

    /// Gets the list of cached selected files.
    pub async fn get_cached_files(&self) -> Vec<SelectedFile> {
        self.selected_files.read().await.clone()
    }

    /// Picks a directory using the file dialog.
    ///
    /// # Returns
    ///
    /// The selected directory path, or None if cancelled.
    pub async fn pick_directory(&self) -> Result<Option<PathBuf>> {
        use tauri_plugin_dialog::DialogExt;

        debug!("Opening directory picker dialog");

        let result = self.app_handle.dialog().file().blocking_pick_folder();

        match result {
            Some(tauri_plugin_dialog::FilePath::Path(path)) => {
                debug!("Selected directory: {:?}", path);
                Ok(Some(path))
            }
            _ => {
                debug!("Directory picker cancelled");
                Ok(None)
            }
        }
    }
}

// Implement Send + Sync for thread safety
unsafe impl<R: Runtime> Send for DesktopFilePicker<R> {}
unsafe impl<R: Runtime> Sync for DesktopFilePicker<R> {}

/// Convert FilePickerError to CoreError
fn to_core_error(e: FilePickerError) -> localsend_core::CoreError {
    match e {
        FilePickerError::Io(err) => localsend_core::CoreError::Storage(format!("IO error: {}", err)),
        FilePickerError::FileNotFound(path) => localsend_core::CoreError::Storage(format!("File not found: {}", path)),
        FilePickerError::PermissionDenied(path) => localsend_core::CoreError::Storage(format!("Permission denied: {}", path)),
        FilePickerError::Cancelled => localsend_core::CoreError::Storage("Dialog cancelled".to_string()),
        FilePickerError::Platform(msg) => localsend_core::CoreError::Storage(format!("Platform error: {}", msg)),
    }
}

/// Convert core FileFilter to desktop format
fn convert_filters(filters: &[FileFilter]) -> Vec<(String, Vec<String>)> {
    filters
        .iter()
        .map(|f| (f.name.clone(), f.extensions.clone()))
        .collect()
}

#[async_trait::async_trait]
impl<R: Runtime> FilePicker for DesktopFilePicker<R> {
    async fn pick_files(&self, options: FilePickerOptions) -> Result<Vec<SelectedFile>> {
        let desktop_options = DesktopFilePickerOptions {
            multiple: options.multiple,
            filters: convert_filters(&options.filters),
            default_path: None,
        };

        self.pick_files_desktop(desktop_options)
            .await
            .map_err(to_core_error)
    }

    async fn save_file(&self, file: &TransferFile, dest: &Path) -> Result<PathBuf> {
        debug!("Saving file {} to {:?}", file.name, dest);

        // Ensure parent directory exists
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent).map_err(|e| to_core_error(FilePickerError::Io(e)))?;
        }

        // Write file data if provided
        if let Some(data) = &file.data {
            // If base64 data is provided, decode and write
            use base64::{engine::general_purpose, Engine as _};
            let decoded = general_purpose::STANDARD
                .decode(data)
                .map_err(|e| localsend_core::CoreError::Storage(format!("Base64 decode error: {}", e)))?;
            std::fs::write(dest, decoded).map_err(|e| to_core_error(FilePickerError::Io(e)))?;
        } else {
            // Create empty file as placeholder
            std::fs::write(dest, &[]).map_err(|e| to_core_error(FilePickerError::Io(e)))?;
        }

        debug!("File saved successfully: {:?}", dest);
        Ok(dest.to_path_buf())
    }

    async fn read_file_chunk(&self, file_id: &str, offset: u64, length: u64) -> Result<Vec<u8>> {
        // First, try to find by ID in cache
        {
            let cache = self.selected_files.read().await;
            if let Some(file) = cache.iter().find(|f| f.id == file_id) {
                debug!(
                    "Reading chunk from cached file {} (offset: {}, length: {})",
                    file.name, offset, length
                );
                use std::io::{Read, Seek, SeekFrom};
                let mut handle = std::fs::File::open(&file.path)
                    .map_err(|e| to_core_error(FilePickerError::Io(e)))?;
                handle.seek(SeekFrom::Start(offset))
                    .map_err(|e| to_core_error(FilePickerError::Io(e)))?;
                let mut buffer = vec![0u8; length as usize];
                let bytes_read = handle.read(&mut buffer)
                    .map_err(|e| to_core_error(FilePickerError::Io(e)))?;
                buffer.truncate(bytes_read);
                debug!("Read {} bytes from cache", bytes_read);
                return Ok(buffer);
            }

            // Fallback: try to find by path (when execute_send_transfer passes path instead of id)
            if let Some(path) = cache.iter().find(|f| f.path.to_string_lossy() == file_id) {
                debug!(
                    "Reading chunk from cached file by path {} (offset: {}, length: {})",
                    path.name, offset, length
                );
                use std::io::{Read, Seek, SeekFrom};
                let mut handle = std::fs::File::open(&path.path)
                    .map_err(|e| to_core_error(FilePickerError::Io(e)))?;
                handle.seek(SeekFrom::Start(offset))
                    .map_err(|e| to_core_error(FilePickerError::Io(e)))?;
                let mut buffer = vec![0u8; length as usize];
                let bytes_read = handle.read(&mut buffer)
                    .map_err(|e| to_core_error(FilePickerError::Io(e)))?;
                buffer.truncate(bytes_read);
                debug!("Read {} bytes from cache (path lookup)", bytes_read);
                return Ok(buffer);
            }
        }

        // Fallback: try to read directly from file_id as a path
        let path = PathBuf::from(file_id);
        if path.exists() {
            debug!(
                "Reading chunk from file_id as path {:?} (offset: {}, length: {})",
                path, offset, length
            );
            use std::io::{Read, Seek, SeekFrom};
            let mut handle = std::fs::File::open(&path)
                .map_err(|e| to_core_error(FilePickerError::Io(e)))?;
            handle.seek(SeekFrom::Start(offset))
                .map_err(|e| to_core_error(FilePickerError::Io(e)))?;
            let mut buffer = vec![0u8; length as usize];
            let bytes_read = handle.read(&mut buffer)
                .map_err(|e| to_core_error(FilePickerError::Io(e)))?;
            buffer.truncate(bytes_read);
            debug!("Read {} bytes from path", bytes_read);
            return Ok(buffer);
        }

        Err(to_core_error(FilePickerError::FileNotFound(format!(
            "File not found: {} (not in cache and path doesn't exist)",
            file_id
        ))))
    }

    async fn save_received_file(&self, src_path: &Path, name: &str, _mime_type: &str) -> Result<String> {
        debug!("Saving received file {} from {:?}", name, src_path);

        // Default desktop policy: move the temp file into the platform's downloads
        // directory under its user-visible name.
        let downloads_dir = self.capabilities.get_download_dir();
        std::fs::create_dir_all(&downloads_dir)
            .map_err(|e| to_core_error(FilePickerError::Io(e)))?;
        let dest = downloads_dir.join(name);

        // Try rename first (cheap, same filesystem); fall back to copy+remove.
        if tokio::fs::rename(src_path, &dest).await.is_err() {
            tokio::fs::copy(src_path, &dest)
                .await
                .map_err(|e| to_core_error(FilePickerError::Io(e)))?;
            let _ = tokio::fs::remove_file(src_path).await;
        }

        debug!("Received file saved to {:?}", dest);
        Ok(dest.to_string_lossy().into_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_selected_file_creation() {
        let file = SelectedFile {
            id: "test-id".to_string(),
            path: PathBuf::from("/tmp/test.txt"),
            name: "test.txt".to_string(),
            size: 1024,
            mime_type: Some("text/plain".to_string()),
        };

        assert_eq!(file.id, "test-id");
        assert_eq!(file.name, "test.txt");
        assert_eq!(file.size, 1024);
    }

    #[test]
    fn test_file_picker_options() {
        let options = FilePickerOptions {
            multiple: true,
            filters: vec![FileFilter {
                name: "Images".to_string(),
                extensions: vec!["jpg".to_string(), "png".to_string()],
            }],
        };

        assert!(options.multiple);
        assert_eq!(options.filters.len(), 1);
    }
}
