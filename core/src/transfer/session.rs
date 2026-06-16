//! Session Manager
//!
//! Manages transfer sessions with state machine transitions and persistence.

use std::collections::HashMap;
use std::sync::Arc;

use tokio::sync::RwLock;

use crate::capabilities::SessionStore;
use crate::error::{CoreError, Result};
use crate::models::{TransferSession, SessionState, SessionCheckpoint};

/// Session manager for tracking and persisting transfer sessions.
///
/// The session manager maintains all active transfer sessions and handles:
///
/// - Session creation and retrieval
/// - State machine transitions with validation
/// - Progress tracking
/// - Persistence for resume functionality
///
/// # Thread Safety
///
/// All operations are async and use read-write locks for concurrent access.
/// Multiple readers can access sessions simultaneously, but writes are exclusive.
///
/// # Persistence
///
/// If a `SessionStore` is provided, sessions are automatically persisted
/// on creation and state changes. This enables:
///
/// - Resume after app restart
/// - Recovery from crashes
/// - Checkpoint-based resume for interrupted transfers
#[derive(Clone)]
pub struct SessionManager {
    /// Active sessions
    sessions: Arc<RwLock<HashMap<String, TransferSession>>>,
    /// Optional persistence layer
    store: Option<Arc<dyn SessionStore>>,
    /// Checkpoints for resume
    checkpoints: Arc<RwLock<HashMap<String, SessionCheckpoint>>>,
}

impl SessionManager {
    /// Creates a new session manager.
    ///
    /// # Arguments
    ///
    /// * `store` - Optional session store for persistence
    pub fn new(store: Option<Arc<dyn SessionStore>>) -> Self {
        Self {
            sessions: Arc::new(RwLock::new(HashMap::new())),
            store,
            checkpoints: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    /// Creates a new session.
    ///
    /// # Arguments
    ///
    /// * `session` - The session to create
    ///
    /// # Errors
    ///
    /// Returns `SessionExists` if a session with the same ID already exists.
    pub async fn create(&self, session: TransferSession) -> Result<()> {
        let mut sessions = self.sessions.write().await;

        if sessions.contains_key(&session.id) {
            return Err(CoreError::SessionExists(session.id.clone()));
        }

        // Persist if store is available
        if let Some(store) = &self.store {
            store.save_session(&session).await?;
        }

        sessions.insert(session.id.clone(), session);
        Ok(())
    }

    /// Retrieves a session by ID.
    ///
    /// # Arguments
    ///
    /// * `id` - Session identifier
    ///
    /// # Returns
    ///
    /// `Some(session)` if found, `None` otherwise.
    pub async fn get(&self, id: &str) -> Option<TransferSession> {
        let sessions = self.sessions.read().await;
        sessions.get(id).cloned()
    }

    /// Updates a session's state.
    ///
    /// Validates that the transition is allowed by the state machine.
    ///
    /// # Arguments
    ///
    /// * `id` - Session identifier
    /// * `new_state` - Target state
    ///
    /// # Errors
    ///
    /// Returns `SessionNotFound` if session doesn't exist.
    /// Returns `InvalidStateTransition` if transition is not allowed.
    pub async fn update_state(&self, id: &str, new_state: SessionState) -> Result<()> {
        let mut sessions = self.sessions.write().await;

        let session = sessions
            .get_mut(id)
            .ok_or_else(|| CoreError::SessionNotFound(id.to_string()))?;

        if !session.state.can_transition_to(new_state) {
            return Err(CoreError::InvalidStateTransition(format!(
                "{:?} -> {:?}",
                session.state, new_state
            )));
        }

        session.state = new_state;
        session.updated_at = chrono::Utc::now().timestamp();

        // Update status to match state
        session.status = match new_state {
            SessionState::Pending => crate::models::TransferStatus::Pending,
            SessionState::Negotiating => crate::models::TransferStatus::Pending,
            SessionState::Transferring => crate::models::TransferStatus::InProgress,
            SessionState::Paused => crate::models::TransferStatus::InProgress,
            SessionState::Completed => crate::models::TransferStatus::Completed,
            SessionState::Failed => crate::models::TransferStatus::Failed,
            SessionState::Cancelled => crate::models::TransferStatus::Cancelled,
        };

        // Persist if store is available
        if let Some(store) = &self.store {
            store.save_session(session).await?;
        }

        Ok(())
    }

    /// Updates transfer progress.
    ///
    /// # Arguments
    ///
    /// * `id` - Session identifier
    /// * `transferred` - Bytes transferred so far
    ///
    /// # Errors
    ///
    /// Returns `SessionNotFound` if session doesn't exist.
    pub async fn update_progress(&self, id: &str, transferred: u64) -> Result<()> {
        let mut sessions = self.sessions.write().await;

        let session = sessions
            .get_mut(id)
            .ok_or_else(|| CoreError::SessionNotFound(id.to_string()))?;

        session.update_progress(transferred);

        Ok(())
    }

    /// Marks a session as completed.
    pub async fn complete(&self, id: &str) -> Result<()> {
        let mut sessions = self.sessions.write().await;

        let session = sessions
            .get_mut(id)
            .ok_or_else(|| CoreError::SessionNotFound(id.to_string()))?;

        session.complete();

        // Persist if store is available
        if let Some(store) = &self.store {
            store.save_session(session).await?;
        }

        Ok(())
    }

    /// Marks a session as failed.
    pub async fn fail(&self, id: &str, error: impl Into<String>) -> Result<()> {
        let mut sessions = self.sessions.write().await;

        let session = sessions
            .get_mut(id)
            .ok_or_else(|| CoreError::SessionNotFound(id.to_string()))?;

        session.fail(error);

        // Persist if store is available
        if let Some(store) = &self.store {
            store.save_session(session).await?;
        }

        Ok(())
    }

    /// Marks a session as cancelled.
    pub async fn cancel(&self, id: &str) -> Result<()> {
        let mut sessions = self.sessions.write().await;

        let session = sessions
            .get_mut(id)
            .ok_or_else(|| CoreError::SessionNotFound(id.to_string()))?;

        session.cancel();

        // Persist if store is available
        if let Some(store) = &self.store {
            store.save_session(session).await?;
        }

        Ok(())
    }

    /// Lists all sessions.
    pub async fn list_all(&self) -> Vec<TransferSession> {
        let sessions = self.sessions.read().await;
        sessions.values().cloned().collect()
    }

    /// Lists active (non-terminal) sessions.
    pub async fn list_active(&self) -> Vec<TransferSession> {
        let sessions = self.sessions.read().await;
        sessions
            .values()
            .filter(|s| !s.state.is_terminal())
            .cloned()
            .collect()
    }

    /// Deletes a session.
    ///
    /// # Arguments
    ///
    /// * `id` - Session identifier
    pub async fn delete(&self, id: &str) -> Result<()> {
        let mut sessions = self.sessions.write().await;

        if sessions.remove(id).is_some() {
            // Also remove from store
            if let Some(store) = &self.store {
                store.delete_session(id).await?;
            }
            // Remove checkpoint
            let mut checkpoints = self.checkpoints.write().await;
            checkpoints.remove(id);
        }

        Ok(())
    }

    /// Saves a checkpoint for resume.
    ///
    /// # Arguments
    ///
    /// * `checkpoint` - Checkpoint data
    pub async fn save_checkpoint(&self, checkpoint: SessionCheckpoint) -> Result<()> {
        let session_id = checkpoint.session_id.clone();

        // Save to memory
        let mut checkpoints = self.checkpoints.write().await;
        checkpoints.insert(session_id.clone(), checkpoint.clone());

        // Persist if store is available
        if let Some(store) = &self.store {
            store.save_checkpoint(&checkpoint).await?;
        }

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
    /// `Some(checkpoint)` if exists, `None` otherwise.
    pub async fn load_checkpoint(&self, session_id: &str) -> Option<SessionCheckpoint> {
        // Try memory first
        {
            let checkpoints = self.checkpoints.read().await;
            if let Some(checkpoint) = checkpoints.get(session_id) {
                return Some(checkpoint.clone());
            }
        }

        // Try store
        if let Some(store) = &self.store {
            if let Ok(Some(checkpoint)) = store.load_checkpoint(session_id).await {
                // Cache in memory
                let mut checkpoints = self.checkpoints.write().await;
                checkpoints.insert(session_id.to_string(), checkpoint.clone());
                return Some(checkpoint);
            }
        }

        None
    }

    /// Restores sessions from persistence.
    ///
    /// Should be called on startup to recover interrupted transfers.
    pub async fn restore(&self) -> Result<Vec<TransferSession>> {
        let Some(store) = &self.store else {
            return Ok(Vec::new());
        };

        let pending = store.list_pending_sessions().await?;
        let mut sessions = self.sessions.write().await;

        let restored: Vec<TransferSession> = pending
            .into_iter()
            .map(|session| {
                // Reset in-progress sessions to pending
                let mut session = session;
                if session.state == SessionState::Transferring {
                    session.state = SessionState::Pending;
                    session.status = crate::models::TransferStatus::Pending;
                }
                sessions.insert(session.id.clone(), session.clone());
                session
            })
            .collect();

        Ok(restored)
    }

    /// Clears all sessions (for testing).
    #[cfg(test)]
    pub async fn clear(&self) {
        let mut sessions = self.sessions.write().await;
        sessions.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{PeerDevice, TransferFile, TransferDirection, TransferStatus, Platform};

    fn create_test_session(id: &str) -> TransferSession {
        let peer = PeerDevice {
            id: "peer".to_string(),
            name: "Test Peer".to_string(),
            platform: Platform::Macos,
            host: "127.0.0.1".to_string(),
            port: 53317,
            last_seen: 0,
        };

        TransferSession::new(
            id.to_string(),
            vec![TransferFile::new(
                "file-1".to_string(),
                "test.txt".to_string(),
                1000,
                "text/plain".to_string(),
            )],
            TransferDirection::Send,
            peer,
        )
    }

    #[tokio::test]
    async fn test_create_and_get_session() {
        let manager = SessionManager::new(None);
        let session = create_test_session("session-1");

        manager.create(session.clone()).await.unwrap();
        let retrieved = manager.get("session-1").await;

        assert!(retrieved.is_some());
        assert_eq!(retrieved.unwrap().id, "session-1");
    }

    #[tokio::test]
    async fn test_duplicate_session() {
        let manager = SessionManager::new(None);
        let session = create_test_session("session-1");

        manager.create(session.clone()).await.unwrap();
        let result = manager.create(session).await;

        assert!(result.is_err());
    }

    #[tokio::test]
    async fn test_state_transition() {
        let manager = SessionManager::new(None);
        let session = create_test_session("session-1");

        manager.create(session).await.unwrap();

        // Valid transition: Pending -> Negotiating
        manager.update_state("session-1", SessionState::Negotiating).await.unwrap();
        let session = manager.get("session-1").await.unwrap();
        assert_eq!(session.state, SessionState::Negotiating);

        // Valid transition: Negotiating -> Transferring
        manager.update_state("session-1", SessionState::Transferring).await.unwrap();
        let session = manager.get("session-1").await.unwrap();
        assert_eq!(session.state, SessionState::Transferring);

        // Invalid transition: Transferring -> Pending
        let result = manager.update_state("session-1", SessionState::Pending).await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn test_progress_update() {
        let manager = SessionManager::new(None);
        let session = create_test_session("session-1");

        manager.create(session).await.unwrap();
        manager.update_progress("session-1", 500).await.unwrap();

        let session = manager.get("session-1").await.unwrap();
        assert_eq!(session.transferred_size, 500);
        assert!((session.progress() - 0.5).abs() < 0.01);
    }

    #[tokio::test]
    async fn test_complete_and_cancel() {
        let manager = SessionManager::new(None);
        let session = create_test_session("session-1");

        manager.create(session).await.unwrap();
        manager.update_state("session-1", SessionState::Negotiating).await.unwrap();
        manager.update_state("session-1", SessionState::Transferring).await.unwrap();
        manager.complete("session-1").await.unwrap();

        let session = manager.get("session-1").await.unwrap();
        assert_eq!(session.status, TransferStatus::Completed);
        assert!(session.state.is_terminal());
    }

    #[tokio::test]
    async fn test_checkpoint() {
        let manager = SessionManager::new(None);

        let checkpoint = SessionCheckpoint {
            session_id: "session-1".to_string(),
            file_index: 0,
            chunk_index: 5,
            transferred: 5000,
            created_at: chrono::Utc::now().timestamp(),
        };

        manager.save_checkpoint(checkpoint.clone()).await.unwrap();
        let loaded = manager.load_checkpoint("session-1").await;

        assert!(loaded.is_some());
        let loaded = loaded.unwrap();
        assert_eq!(loaded.chunk_index, 5);
        assert_eq!(loaded.transferred, 5000);
    }

    #[tokio::test]
    async fn test_list_active() {
        let manager = SessionManager::new(None);

        // Create two sessions
        manager.create(create_test_session("session-1")).await.unwrap();
        manager.create(create_test_session("session-2")).await.unwrap();

        // Complete one
        manager.update_state("session-1", SessionState::Negotiating).await.unwrap();
        manager.update_state("session-1", SessionState::Transferring).await.unwrap();
        manager.complete("session-1").await.unwrap();

        let active = manager.list_active().await;
        assert_eq!(active.len(), 1);
        assert_eq!(active[0].id, "session-2");
    }
}
