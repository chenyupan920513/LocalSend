//! Chunk Manager
//!
//! Handles file chunking for large file transfers.

use serde::{Deserialize, Serialize};

use crate::models::TransferFile;

/// File chunk information.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Chunk {
    /// Chunk index (0-based)
    pub index: u32,
    /// Byte offset in the file
    pub offset: u64,
    /// Chunk size in bytes
    pub size: u64,
    /// Optional chunk hash for verification
    pub hash: Option<String>,
}

impl Chunk {
    /// Creates a new chunk.
    pub fn new(index: u32, offset: u64, size: u64) -> Self {
        Self {
            index,
            offset,
            size,
            hash: None,
        }
    }

    /// Sets the chunk hash.
    pub fn with_hash(mut self, hash: impl Into<String>) -> Self {
        self.hash = Some(hash.into());
        self
    }

    /// Returns the byte range for this chunk.
    pub fn range(&self) -> std::ops::Range<u64> {
        self.offset..self.offset + self.size
    }
}

/// Chunk manager for file transfers.
///
/// Handles:
/// - Calculating chunk boundaries for files
/// - Chunk iteration for streaming transfers
/// - Progress calculation based on chunks
///
/// # Chunking Strategy
///
/// Files are split into fixed-size chunks (default 64KB).
/// The last chunk may be smaller to fit the file size exactly.
///
/// # Example
///
/// ```
/// use localsend_core::transfer::chunk_manager::{ChunkManager, Chunk};
/// use localsend_core::models::TransferFile;
///
/// let manager = ChunkManager::new(65536);
/// let file = TransferFile::new(
///     "file-1".to_string(),
///     "test.bin".to_string(),
///     2500,
///     "application/octet-stream".to_string(),
/// );
/// let chunks = manager.calculate_chunks(&file);
///
/// for chunk in chunks {
///     // Read and send chunk...
/// }
/// ```
#[derive(Clone)]
pub struct ChunkManager {
    /// Default chunk size in bytes
    chunk_size: u64,
}

impl ChunkManager {
    /// Creates a new chunk manager.
    ///
    /// # Arguments
    ///
    /// * `chunk_size` - Size of each chunk in bytes (default: 64KB)
    pub fn new(chunk_size: u64) -> Self {
        Self { chunk_size }
    }

    /// Returns the chunk size.
    pub fn chunk_size(&self) -> u64 {
        self.chunk_size
    }

    /// Calculates all chunks for a file.
    ///
    /// # Arguments
    ///
    /// * `file` - The file to chunk
    ///
    /// # Returns
    ///
    /// A vector of chunk information.
    pub fn calculate_chunks(&self, file: &TransferFile) -> Vec<Chunk> {
        self.calculate_chunks_for_size(file.size)
    }

    /// Calculates all chunks for a given file size.
    ///
    /// # Arguments
    ///
    /// * `file_size` - Size of the file in bytes
    ///
    /// # Returns
    ///
    /// A vector of chunk information.
    pub fn calculate_chunks_for_size(&self, file_size: u64) -> Vec<Chunk> {
        if file_size == 0 {
            return Vec::new();
        }

        let total_chunks = self.total_chunks(file_size);
        let mut chunks = Vec::with_capacity(total_chunks as usize);

        for index in 0..total_chunks {
            let (offset, size) = self.get_chunk_range(index, file_size);
            chunks.push(Chunk::new(index, offset, size));
        }

        chunks
    }

    /// Calculates the total number of chunks for a file size.
    ///
    /// # Arguments
    ///
    /// * `file_size` - File size in bytes
    ///
    /// # Returns
    ///
    /// Number of chunks needed.
    pub fn total_chunks(&self, file_size: u64) -> u32 {
        if file_size == 0 {
            return 0;
        }

        file_size.div_ceil(self.chunk_size) as u32
    }

    /// Gets the byte range for a specific chunk.
    ///
    /// # Arguments
    ///
    /// * `chunk_index` - Zero-based chunk index
    /// * `file_size` - Total file size in bytes
    ///
    /// # Returns
    ///
    /// A tuple of (offset, size).
    ///
    /// # Panics
    ///
    /// Panics if chunk_index is out of bounds.
    pub fn get_chunk_range(&self, chunk_index: u32, file_size: u64) -> (u64, u64) {
        let offset = chunk_index as u64 * self.chunk_size;

        if offset >= file_size {
            panic!("Chunk index {} out of bounds for file size {}", chunk_index, file_size);
        }

        let size = self.chunk_size.min(file_size - offset);
        (offset, size)
    }

    /// Gets a chunk by index.
    ///
    /// # Arguments
    ///
    /// * `chunk_index` - Zero-based chunk index
    /// * `file_size` - Total file size in bytes
    ///
    /// # Returns
    ///
    /// `Some(chunk)` if index is valid, `None` otherwise.
    pub fn get_chunk(&self, chunk_index: u32, file_size: u64) -> Option<Chunk> {
        let offset = chunk_index as u64 * self.chunk_size;

        if offset >= file_size {
            return None;
        }

        let size = self.chunk_size.min(file_size - offset);
        Some(Chunk::new(chunk_index, offset, size))
    }

    /// Calculates the chunk index for a given byte offset.
    ///
    /// # Arguments
    ///
    /// * `offset` - Byte offset in the file
    ///
    /// # Returns
    ///
    /// The chunk index containing this offset.
    pub fn chunk_index_for_offset(&self, offset: u64) -> u32 {
        (offset / self.chunk_size) as u32
    }

    /// Calculates transfer progress from chunk information.
    ///
    /// # Arguments
    ///
    /// * `completed_chunks` - Number of completed chunks
    /// * `total_chunks` - Total number of chunks
    /// * `last_chunk_bytes` - Bytes transferred in the last (incomplete) chunk
    /// * `file_size` - Total file size
    ///
    /// # Returns
    ///
    /// The number of bytes transferred.
    pub fn calculate_transferred(
        &self,
        completed_chunks: u32,
        last_chunk_bytes: u64,
        file_size: u64,
    ) -> u64 {
        let total_chunks = self.total_chunks(file_size);

        if completed_chunks >= total_chunks {
            return file_size;
        }

        let base = completed_chunks as u64 * self.chunk_size;
        base + last_chunk_bytes.min(self.chunk_size)
    }

    /// Calculates the range of chunks for a given byte range.
    ///
    /// Useful for parallel uploads.
    ///
    /// # Arguments
    ///
    /// * `start_offset` - Start byte offset
    /// * `end_offset` - End byte offset (exclusive)
    /// * `file_size` - Total file size
    ///
    /// # Returns
    ///
    /// A range of chunk indices (inclusive start, exclusive end).
    pub fn chunks_for_range(
        &self,
        start_offset: u64,
        end_offset: u64,
        file_size: u64,
    ) -> std::ops::Range<u32> {
        let start_chunk = self.chunk_index_for_offset(start_offset);
        let end_chunk = if end_offset >= file_size {
            self.total_chunks(file_size)
        } else {
            self.chunk_index_for_offset(end_offset) + 1
        };

        start_chunk..end_chunk
    }
}

impl Default for ChunkManager {
    fn default() -> Self {
        Self::new(64 * 1024) // 64KB default
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_test_file(size: u64) -> TransferFile {
        TransferFile::new(
            "file-1".to_string(),
            "test.bin".to_string(),
            size,
            "application/octet-stream".to_string(),
        )
    }

    #[test]
    fn test_chunk_calculation() {
        let manager = ChunkManager::new(1000);

        // File size: 2500 bytes, chunk size: 1000
        // Expected: 3 chunks (1000 + 1000 + 500)
        let file = create_test_file(2500);
        let chunks = manager.calculate_chunks(&file);

        assert_eq!(chunks.len(), 3);
        assert_eq!(chunks[0].offset, 0);
        assert_eq!(chunks[0].size, 1000);
        assert_eq!(chunks[1].offset, 1000);
        assert_eq!(chunks[1].size, 1000);
        assert_eq!(chunks[2].offset, 2000);
        assert_eq!(chunks[2].size, 500);
    }

    #[test]
    fn test_total_chunks() {
        let manager = ChunkManager::new(1000);

        assert_eq!(manager.total_chunks(0), 0);
        assert_eq!(manager.total_chunks(1), 1);
        assert_eq!(manager.total_chunks(999), 1);
        assert_eq!(manager.total_chunks(1000), 1);
        assert_eq!(manager.total_chunks(1001), 2);
        assert_eq!(manager.total_chunks(2000), 2);
        assert_eq!(manager.total_chunks(2001), 3);
    }

    #[test]
    fn test_get_chunk_range() {
        let manager = ChunkManager::new(1000);

        let (offset, size) = manager.get_chunk_range(0, 2500);
        assert_eq!(offset, 0);
        assert_eq!(size, 1000);

        let (offset, size) = manager.get_chunk_range(2, 2500);
        assert_eq!(offset, 2000);
        assert_eq!(size, 500);
    }

    #[test]
    fn test_chunk_index_for_offset() {
        let manager = ChunkManager::new(1000);

        assert_eq!(manager.chunk_index_for_offset(0), 0);
        assert_eq!(manager.chunk_index_for_offset(999), 0);
        assert_eq!(manager.chunk_index_for_offset(1000), 1);
        assert_eq!(manager.chunk_index_for_offset(1999), 1);
        assert_eq!(manager.chunk_index_for_offset(2000), 2);
    }

    #[test]
    fn test_calculate_transferred() {
        let manager = ChunkManager::new(1000);

        // 2 complete chunks + 500 bytes of third chunk
        let transferred = manager.calculate_transferred(2, 500, 2500);
        assert_eq!(transferred, 2500);

        // 1 complete chunk + 200 bytes of second chunk
        let transferred = manager.calculate_transferred(1, 200, 2500);
        assert_eq!(transferred, 1200);
    }

    #[test]
    fn test_chunks_for_range() {
        let manager = ChunkManager::new(1000);

        let range = manager.chunks_for_range(500, 1500, 3000);
        assert_eq!(range, 0..2); // chunks 0 and 1

        let range = manager.chunks_for_range(1000, 2500, 3000);
        assert_eq!(range, 1..3); // chunks 1 and 2
    }

    #[test]
    fn test_empty_file() {
        let manager = ChunkManager::new(1000);
        let file = create_test_file(0);
        let chunks = manager.calculate_chunks(&file);

        assert!(chunks.is_empty());
        assert_eq!(manager.total_chunks(0), 0);
    }

    #[test]
    fn test_chunk_range_method() {
        let chunk = Chunk::new(0, 100, 500);
        let range = chunk.range();

        assert_eq!(range.start, 100);
        assert_eq!(range.end, 600);
    }

    #[test]
    fn test_chunk_with_hash() {
        let chunk = Chunk::new(0, 0, 1000)
            .with_hash("abc123");

        assert_eq!(chunk.hash, Some("abc123".to_string()));
    }
}
