//! StorageCore Implementation
//!
//! Provides file storage management for received files, checkpoints,
//! and transfer history.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::fs;
use tokio::io::AsyncWriteExt;
use tokio::sync::RwLock;

use crate::error::{CoreError, Result};
use crate::models::{ReceivedFile, SessionCheckpoint};

/// Maximum number of history entries to keep in memory.
const DEFAULT_MAX_HISTORY: usize = 100;

/// StorageCore manages file storage for the LocalSend application.
///
/// # Responsibilities
///
/// - Store received files in the download directory
/// - Generate unique filenames to avoid overwriting existing files
/// - Persist checkpoints for transfer resume functionality
/// - Track received file history
///
/// # Thread Safety
///
/// All public methods are thread-safe and can be called concurrently.
/// The implementation uses async I/O and `RwLock` for interior mutability.
///
/// # Example
///
/// ```rust,ignore
/// use localsend_core::storage::StorageCore;
/// use std::path::PathBuf;
///
/// let storage = StorageCore::new(PathBuf::from("/path/to/downloads"));
///
/// // Save a received file
/// let path = storage.save_file("document.pdf", &data).await?;
///
/// // List received files
/// let files = storage.list_received_files().await;
/// ```
pub struct StorageCore {
    /// Root directory for received files.
    download_dir: PathBuf,

    /// Directory for checkpoint files.
    checkpoint_dir: PathBuf,

    /// Path to the history file.
    history_path: PathBuf,

    /// Maximum number of history entries to keep.
    max_history: usize,

    /// In-memory cache of received files.
    history: Arc<RwLock<Vec<ReceivedFile>>>,
}

impl StorageCore {
    /// Creates a new StorageCore instance.
    ///
    /// This constructor initializes directories if they don't exist,
    /// and loads existing history from disk.
    ///
    /// # Arguments
    ///
    /// * `download_dir` - Root directory for received files
    ///
    /// # Example
    ///
    /// ```rust,ignore
    /// let storage = StorageCore::new(PathBuf::from("/home/user/Downloads"));
    /// ```
    pub fn new(download_dir: PathBuf) -> Self {
        let checkpoint_dir = download_dir.join(".localsend").join("checkpoints");
        let history_path = download_dir.join(".localsend").join("history.json");

        Self {
            download_dir,
            checkpoint_dir,
            history_path,
            max_history: DEFAULT_MAX_HISTORY,
            history: Arc::new(RwLock::new(Vec::new())),
        }
    }

    /// Creates a StorageCore with custom configuration.
    ///
    /// # Arguments
    ///
    /// * `download_dir` - Root directory for received files
    /// * `received_dir_name` - Subdirectory name for received files
    /// * `max_history` - Maximum number of history entries
    pub fn with_config(download_dir: PathBuf, received_dir_name: &str, max_history: usize) -> Self {
        let download_dir = download_dir.join(received_dir_name);
        let checkpoint_dir = download_dir.join(".localsend").join("checkpoints");
        let history_path = download_dir.join(".localsend").join("history.json");

        Self {
            download_dir,
            checkpoint_dir,
            history_path,
            max_history,
            history: Arc::new(RwLock::new(Vec::new())),
        }
    }

    /// Initializes the storage directories.
    ///
    /// This method creates all necessary directories if they don't exist.
    /// It should be called before any storage operations.
    ///
    /// # Errors
    ///
    /// Returns an error if directories cannot be created.
    pub async fn initialize(&self) -> Result<()> {
        // Create download directory
        fs::create_dir_all(&self.download_dir).await?;

        // Create checkpoint directory
        fs::create_dir_all(&self.checkpoint_dir).await?;

        // Create parent directory for history
        if let Some(parent) = self.history_path.parent() {
            fs::create_dir_all(parent).await?;
        }

        // Load existing history
        self.load_history_from_disk().await?;

        Ok(())
    }

    /// Saves a file to the download directory.
    ///
    /// If a file with the same name already exists, a unique name is generated
    /// by appending a counter (e.g., "file (1).txt", "file (2).txt").
    ///
    /// # Arguments
    ///
    /// * `name` - Desired file name
    /// * `data` - File contents as bytes
    ///
    /// # Returns
    ///
    /// The path where the file was saved.
    ///
    /// # Errors
    ///
    /// Returns an error if the file cannot be written.
    ///
    /// # Example
    ///
    /// ```rust,ignore
    /// let data = b"Hello, World!";
    /// let path = storage.save_file("hello.txt", data).await?;
    /// ```
    pub async fn save_file(&self, name: &str, data: &[u8]) -> Result<PathBuf> {
        let unique_name = self.generate_unique_filename(name).await?;
        let file_path = self.download_dir.join(&unique_name);

        // Create parent directories if needed (for nested paths)
        if let Some(parent) = file_path.parent() {
            fs::create_dir_all(parent).await?;
        }

        // Write file atomically using a temp file
        let temp_path = file_path.with_extension("tmp");
        let mut file = fs::File::create(&temp_path).await?;
        file.write_all(data).await?;
        file.sync_all().await?;
        drop(file);

        // Rename temp file to final name (atomic on most filesystems)
        fs::rename(&temp_path, &file_path).await?;

        Ok(file_path)
    }

    /// Saves a file with additional metadata for history tracking.
    ///
    /// This is the preferred method for saving received files as it
    /// automatically records the file in the history.
    ///
    /// # Arguments
    ///
    /// * `name` - Desired file name
    /// * `data` - File contents as bytes
    /// * `size` - File size in bytes
    /// * `from_peer` - ID of the sending peer
    ///
    /// # Returns
    ///
    /// The `ReceivedFile` record with the saved path.
    pub async fn save_received_file(
        &self,
        name: &str,
        data: &[u8],
        size: u64,
        from_peer: &str,
    ) -> Result<ReceivedFile> {
        let path = self.save_file(name, data).await?;
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(name)
            .to_string();

        let received_file = ReceivedFile {
            id: uuid::Uuid::new_v4().to_string(),
            name: file_name,
            size,
            path: path.to_string_lossy().to_string(),
            received_at: chrono::Utc::now().timestamp(),
            from_peer: from_peer.to_string(),
        };

        // Add to history
        self.add_to_history(received_file.clone()).await?;

        Ok(received_file)
    }

    /// Creates a file writer for streaming large files.
    ///
    /// Returns a handle that can be used to write data in chunks.
    /// This is more memory-efficient for large files.
    ///
    /// # Arguments
    ///
    /// * `name` - Desired file name
    /// * `expected_size` - Expected total size (for pre-allocation)
    ///
    /// # Returns
    ///
    /// A `FileWriter` that can be used to write chunks.
    pub async fn create_writer(
        &self,
        name: &str,
        expected_size: u64,
    ) -> Result<FileWriter> {
        let unique_name = self.generate_unique_filename(name).await?;
        let file_path = self.download_dir.join(&unique_name);

        // Create parent directories if needed
        if let Some(parent) = file_path.parent() {
            fs::create_dir_all(parent).await?;
        }

        let file = fs::File::create(&file_path).await?;

        // Pre-allocate space on supported platforms
        #[cfg(unix)]
        {
            let _ = file.set_len(expected_size).await;
        }

        Ok(FileWriter {
            file,
            path: file_path,
            written: 0,
        })
    }

    /// Generates a unique filename if the target already exists.
    ///
    /// # Arguments
    ///
    /// * `name` - Original file name
    ///
    /// # Returns
    ///
    /// A unique file name that doesn't conflict with existing files.
    async fn generate_unique_filename(&self, name: &str) -> Result<String> {
        let path = self.download_dir.join(name);

        if !path.exists() {
            return Ok(name.to_string());
        }

        // Split name and extension
        let (stem, ext) = self.split_filename(name);

        // Find a unique name
        let mut counter = 1;
        loop {
            let new_name = if ext.is_empty() {
                format!("{} ({})", stem, counter)
            } else {
                format!("{} ({}).{}", stem, counter, ext)
            };

            let new_path = self.download_dir.join(&new_name);
            if !new_path.exists() {
                return Ok(new_name);
            }

            counter += 1;

            // Safety limit
            if counter > 10000 {
                return Err(CoreError::TransferFailed(
                    "Could not generate unique filename".to_string(),
                ));
            }
        }
    }

    /// Splits a filename into stem and extension.
    ///
    /// # Examples
    ///
    /// - `"file.txt"` -> `("file", "txt")`
    /// - `"file.tar.gz"` -> `("file.tar", "gz")`
    /// - `"file"` -> `("file", "")`
    fn split_filename(&self, name: &str) -> (String, String) {
        let path = Path::new(name);
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(name)
            .to_string();

        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();

        (stem, ext)
    }

    /// Saves a checkpoint for resume functionality.
    ///
    /// Checkpoints track the exact position within a file transfer,
    /// enabling fine-grained resume after interruption.
    ///
    /// # Arguments
    ///
    /// * `checkpoint` - The checkpoint data to save
    ///
    /// # Errors
    ///
    /// Returns an error if the checkpoint cannot be persisted.
    pub async fn save_checkpoint(&self, checkpoint: &SessionCheckpoint) -> Result<()> {
        let filename = format!("{}.json", checkpoint.session_id);
        let path = self.checkpoint_dir.join(&filename);

        let json = serde_json::to_string_pretty(checkpoint)?;
        fs::write(&path, json).await?;

        Ok(())
    }

    /// Loads a checkpoint for a session.
    ///
    /// # Arguments
    ///
    /// * `session_id` - Session identifier
    ///
    /// # Returns
    ///
    /// `Some(checkpoint)` if found, `None` otherwise.
    pub async fn load_checkpoint(&self, session_id: &str) -> Result<Option<SessionCheckpoint>> {
        let filename = format!("{}.json", session_id);
        let path = self.checkpoint_dir.join(&filename);

        if !path.exists() {
            return Ok(None);
        }

        let json = fs::read_to_string(&path).await?;
        let checkpoint: SessionCheckpoint = serde_json::from_str(&json)?;

        Ok(Some(checkpoint))
    }

    /// Deletes a checkpoint after transfer completes.
    ///
    /// # Arguments
    ///
    /// * `session_id` - Session identifier
    pub async fn delete_checkpoint(&self, session_id: &str) -> Result<()> {
        let filename = format!("{}.json", session_id);
        let path = self.checkpoint_dir.join(&filename);

        if path.exists() {
            fs::remove_file(&path).await?;
        }

        Ok(())
    }

    /// Lists all received files from history.
    ///
    /// Returns files in reverse chronological order (most recent first).
    pub async fn list_received_files(&self) -> Vec<ReceivedFile> {
        let history = self.history.read().await;
        history.clone()
    }

    /// Clears all received file history.
    ///
    /// This only clears the history records, not the actual files.
    /// To delete files, use `clear_received_files()`.
    pub async fn clear_history(&self) -> Result<()> {
        {
            let mut history = self.history.write().await;
            history.clear();
        } // Release write lock here

        // Persist empty history
        self.save_history_to_disk().await?;

        Ok(())
    }

    /// Clears all received files and history.
    ///
    /// This deletes all files in the download directory and clears history.
    /// Use with caution!
    pub async fn clear_received_files(&self) -> Result<()> {
        // Delete all files in download directory
        let mut entries = fs::read_dir(&self.download_dir).await?;

        while let Some(entry) = entries.next_entry().await? {
            let path = entry.path();
            if path.is_file() || path.is_dir() {
                // Skip hidden files/directories (like .localsend)
                if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                    if !name.starts_with('.') {
                        if path.is_dir() {
                            fs::remove_dir_all(&path).await?;
                        } else {
                            fs::remove_file(&path).await?;
                        }
                    }
                }
            }
        }

        // Clear history
        self.clear_history().await?;

        Ok(())
    }

    /// Gets the download directory path.
    pub fn download_dir(&self) -> &Path {
        &self.download_dir
    }

    /// Gets the total size of all received files.
    pub async fn total_storage_used(&self) -> Result<u64> {
        let mut total = 0u64;
        let mut entries = fs::read_dir(&self.download_dir).await?;

        while let Some(entry) = entries.next_entry().await? {
            let path = entry.path();
            if path.is_file() {
                if let Ok(metadata) = fs::metadata(&path).await {
                    total += metadata.len();
                }
            }
        }

        Ok(total)
    }

    /// Adds a file to the history.
    async fn add_to_history(&self, file: ReceivedFile) -> Result<()> {
        let mut history = self.history.write().await;

        // Insert at beginning (most recent first)
        history.insert(0, file);

        // Trim to max size
        while history.len() > self.max_history {
            history.pop();
        }

        // Persist to disk
        drop(history);
        self.save_history_to_disk().await?;

        Ok(())
    }

    /// Loads history from disk.
    async fn load_history_from_disk(&self) -> Result<()> {
        if !self.history_path.exists() {
            return Ok(());
        }

        let json = match fs::read_to_string(&self.history_path).await {
            Ok(j) => j,
            Err(_) => return Ok(()), // Ignore errors reading history
        };

        let files: Vec<ReceivedFile> = match serde_json::from_str(&json) {
            Ok(f) => f,
            Err(_) => return Ok(()), // Ignore malformed history
        };

        let mut history = self.history.write().await;
        *history = files;

        Ok(())
    }

    /// Saves history to disk.
    async fn save_history_to_disk(&self) -> Result<()> {
        let history = self.history.read().await;
        let json = serde_json::to_string_pretty(&*history)?;

        // Write atomically using temp file
        let temp_path = self.history_path.with_extension("tmp");
        fs::write(&temp_path, &json).await?;
        fs::rename(&temp_path, &self.history_path).await?;

        Ok(())
    }
}

/// A writer for streaming large files.
///
/// Use this for memory-efficient file writing when receiving
/// large files that shouldn't be loaded entirely into memory.
pub struct FileWriter {
    file: fs::File,
    path: PathBuf,
    written: u64,
}

impl FileWriter {
    /// Writes a chunk of data to the file.
    ///
    /// # Arguments
    ///
    /// * `chunk` - Data chunk to write
    pub async fn write_chunk(&mut self, chunk: &[u8]) -> Result<()> {
        use tokio::io::AsyncWriteExt;
        self.file.write_all(chunk).await?;
        self.written += chunk.len() as u64;
        Ok(())
    }

    /// Flushes pending data to disk.
    pub async fn flush(&mut self) -> Result<()> {
        use tokio::io::AsyncWriteExt;
        self.file.flush().await?;
        Ok(())
    }

    /// Finalizes the file and returns the path.
    ///
    /// This syncs all data to disk, truncates to actual size, and closes the file.
    pub async fn finalize(self) -> Result<PathBuf> {
        // Truncate to actual written size if pre-allocated
        self.file.set_len(self.written).await?;
        self.file.sync_all().await?;
        Ok(self.path)
    }

    /// Returns the number of bytes written so far.
    pub fn bytes_written(&self) -> u64 {
        self.written
    }

    /// Returns the file path.
    pub fn path(&self) -> &Path {
        &self.path
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    use tokio::test;

    #[test]
    async fn test_new_storage_core() {
        let dir = tempdir().unwrap();
        let storage = StorageCore::with_config(
            dir.path().to_path_buf(),
            "LocalSend",
            DEFAULT_MAX_HISTORY,
        );

        assert!(storage.download_dir.ends_with("LocalSend"));
    }

    #[test]
    async fn test_initialize_creates_directories() {
        let dir = tempdir().unwrap();
        let storage = StorageCore::new(dir.path().to_path_buf());

        storage.initialize().await.unwrap();

        assert!(storage.download_dir.exists());
        assert!(storage.checkpoint_dir.exists());
    }

    #[test]
    async fn test_save_file() {
        let dir = tempdir().unwrap();
        let storage = StorageCore::new(dir.path().to_path_buf());
        storage.initialize().await.unwrap();

        let data = b"Hello, World!";
        let path = storage.save_file("test.txt", data).await.unwrap();

        assert!(path.exists());
        assert!(path.to_str().unwrap().ends_with("test.txt"));

        // Verify content
        let content = fs::read_to_string(&path).await.unwrap();
        assert_eq!(content, "Hello, World!");
    }

    #[test]
    async fn test_save_file_unique_names() {
        let dir = tempdir().unwrap();
        let storage = StorageCore::new(dir.path().to_path_buf());
        storage.initialize().await.unwrap();

        // Save same filename twice
        let path1 = storage.save_file("test.txt", b"first").await.unwrap();
        let path2 = storage.save_file("test.txt", b"second").await.unwrap();

        // Both should exist with different names
        assert!(path1.exists());
        assert!(path2.exists());
        assert_ne!(path1, path2);
        assert!(path2.to_str().unwrap().contains("(1)"));
    }

    #[test]
    async fn test_checkpoint_save_load() {
        let dir = tempdir().unwrap();
        let storage = StorageCore::new(dir.path().to_path_buf());
        storage.initialize().await.unwrap();

        let checkpoint = SessionCheckpoint::new("session-123".to_string());
        storage.save_checkpoint(&checkpoint).await.unwrap();

        let loaded = storage
            .load_checkpoint("session-123")
            .await
            .unwrap()
            .unwrap();

        assert_eq!(loaded.session_id, "session-123");
        assert_eq!(loaded.file_index, 0);
        assert_eq!(loaded.chunk_index, 0);
    }

    #[test]
    async fn test_checkpoint_not_found() {
        let dir = tempdir().unwrap();
        let storage = StorageCore::new(dir.path().to_path_buf());
        storage.initialize().await.unwrap();

        let loaded = storage.load_checkpoint("nonexistent").await.unwrap();
        assert!(loaded.is_none());
    }

    #[test]
    async fn test_delete_checkpoint() {
        let dir = tempdir().unwrap();
        let storage = StorageCore::new(dir.path().to_path_buf());
        storage.initialize().await.unwrap();

        let checkpoint = SessionCheckpoint::new("session-456".to_string());
        storage.save_checkpoint(&checkpoint).await.unwrap();

        storage.delete_checkpoint("session-456").await.unwrap();

        let loaded = storage.load_checkpoint("session-456").await.unwrap();
        assert!(loaded.is_none());
    }

    #[test]
    async fn test_history() {
        let dir = tempdir().unwrap();
        let storage = StorageCore::new(dir.path().to_path_buf());
        storage.initialize().await.unwrap();

        let _file = storage
            .save_received_file("doc.txt", b"content", 7, "peer-1")
            .await
            .unwrap();

        let history = storage.list_received_files().await;
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].name, "doc.txt");
        assert_eq!(history[0].from_peer, "peer-1");
    }

    #[test]
    async fn test_clear_history() {
        let dir = tempdir().unwrap();
        let storage = StorageCore::new(dir.path().to_path_buf());
        storage.initialize().await.unwrap();

        storage
            .save_received_file("doc.txt", b"content", 7, "peer-1")
            .await
            .unwrap();

        storage.clear_history().await.unwrap();

        let history = storage.list_received_files().await;
        assert!(history.is_empty());
    }

    #[test]
    async fn test_file_writer() {
        let dir = tempdir().unwrap();
        let storage = StorageCore::new(dir.path().to_path_buf());
        storage.initialize().await.unwrap();

        let mut writer = storage.create_writer("large.bin", 100).await.unwrap();

        writer.write_chunk(b"chunk1").await.unwrap();
        writer.write_chunk(b"chunk2").await.unwrap();

        assert_eq!(writer.bytes_written(), 12);

        let path = writer.finalize().await.unwrap();

        let content = fs::read(&path).await.unwrap();
        assert_eq!(content, b"chunk1chunk2");
    }

    #[test]
    async fn test_split_filename() {
        let storage = StorageCore::new(std::path::PathBuf::new());

        assert_eq!(storage.split_filename("file.txt"), ("file".to_string(), "txt".to_string()));
        assert_eq!(storage.split_filename("file.tar.gz"), ("file.tar".to_string(), "gz".to_string()));
        assert_eq!(storage.split_filename("file"), ("file".to_string(), "".to_string()));
        assert_eq!(storage.split_filename(".hidden"), (".hidden".to_string(), "".to_string()));
    }

    #[test]
    async fn test_total_storage_used() {
        let dir = tempdir().unwrap();
        let storage = StorageCore::new(dir.path().to_path_buf());
        storage.initialize().await.unwrap();

        storage.save_file("file1.txt", b"1234567").await.unwrap(); // 7 bytes
        storage.save_file("file2.txt", b"1234").await.unwrap(); // 4 bytes

        let total = storage.total_storage_used().await.unwrap();
        assert_eq!(total, 11);
    }
}
