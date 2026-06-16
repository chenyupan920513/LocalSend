//! Session Store Trait
//!
//! Defines session persistence capabilities for resume functionality.

use crate::error::Result;
use crate::models::{TransferSession, SessionCheckpoint};

/// Session persistence capability interface.
///
/// This trait enables the core to persist transfer sessions, allowing
/// for:
///
/// - **Resume after restart**: Restore incomplete transfers
/// - **Resume after crash**: Recover transfer state
/// - **Checkpoint support**: Enable chunk-level resume for large files
///
/// # Thread Safety
///
/// All implementations must be `Send + Sync` to allow concurrent access.
///
/// # Desktop Implementation
///
/// Typically uses SQLite or JSON files in the app data directory:
///
/// ```rust,ignore
/// use localsend_core::SessionStore;
/// use std::path::PathBuf;
///
/// pub struct DesktopSessionStore {
///     db_path: PathBuf,
/// }
///
/// impl DesktopSessionStore {
///     pub fn new(app_data_dir: PathBuf) -> Self {
///         Self {
///             db_path: app_data_dir.join("sessions.db"),
///         }
///     }
/// }
/// ```
///
/// # Mobile Implementation
///
/// Uses platform-specific storage:
///
/// - **Android**: Room database or SharedPreferences
/// - **iOS**: Core Data or UserDefaults
///
/// Note: Mobile implementations often need to handle sandbox restrictions
/// and may use the callback pattern through UniFFI.
#[async_trait::async_trait]
pub trait SessionStore: Send + Sync {
    /// Saves a transfer session.
    ///
    /// Should upsert - create if not exists, update if exists.
    ///
    /// # Arguments
    ///
    /// * `session` - The session to save
    ///
    /// # Errors
    ///
    /// Returns an error if the session cannot be persisted.
    async fn save_session(&self, session: &TransferSession) -> Result<()>;

    /// Loads a session by ID.
    ///
    /// # Arguments
    ///
    /// * `id` - Session identifier
    ///
    /// # Returns
    ///
    /// `Some(session)` if found, `None` otherwise.
    ///
    /// # Errors
    ///
    /// Returns an error if the storage cannot be accessed.
    async fn load_session(&self, id: &str) -> Result<Option<TransferSession>>;

    /// Lists all incomplete (pending/in-progress) sessions.
    ///
    /// This is used to restore state after app restart.
    ///
    /// # Returns
    ///
    /// Vector of sessions that have not completed or failed.
    ///
    /// # Errors
    ///
    /// Returns an error if the storage cannot be accessed.
    async fn list_pending_sessions(&self) -> Result<Vec<TransferSession>>;

    /// Deletes a session.
    ///
    /// # Arguments
    ///
    /// * `id` - Session identifier
    ///
    /// # Errors
    ///
    /// Returns an error if the session cannot be deleted.
    async fn delete_session(&self, id: &str) -> Result<()>;

    /// Saves a checkpoint for chunk-level resume.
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
    async fn save_checkpoint(&self, checkpoint: &SessionCheckpoint) -> Result<()>;

    /// Loads the last checkpoint for a session.
    ///
    /// # Arguments
    ///
    /// * `session_id` - Session identifier
    ///
    /// # Returns
    ///
    /// `Some(checkpoint)` if a checkpoint exists, `None` otherwise.
    ///
    /// # Errors
    ///
    /// Returns an error if the storage cannot be accessed.
    async fn load_checkpoint(&self, session_id: &str) -> Result<Option<SessionCheckpoint>>;
}
