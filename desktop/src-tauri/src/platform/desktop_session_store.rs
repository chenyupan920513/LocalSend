//! Desktop Session Store Implementation

use localsend_core::capabilities::SessionStore;
use localsend_core::error::Result;
use localsend_core::models::{SessionCheckpoint, TransferSession};
use std::path::PathBuf;
use tokio::fs;
use tokio::io::AsyncWriteExt;
use tracing::debug;

pub struct DesktopSessionStore {
    sessions_dir: PathBuf,
    checkpoints_dir: PathBuf,
}

impl DesktopSessionStore {
    pub fn new(app_data_dir: PathBuf) -> Self {
        let sessions_dir = app_data_dir.join("sessions");
        let checkpoints_dir = app_data_dir.join("checkpoints");
        Self { sessions_dir, checkpoints_dir }
    }

    async fn initialize(&self) -> Result<()> {
        fs::create_dir_all(&self.sessions_dir).await?;
        fs::create_dir_all(&self.checkpoints_dir).await?;
        Ok(())
    }

    fn session_path(&self, id: &str) -> PathBuf {
        self.sessions_dir.join(format!("{}.json", id))
    }

    fn checkpoint_path(&self, session_id: &str) -> PathBuf {
        self.checkpoints_dir.join(format!("{}.json", session_id))
    }
}

#[async_trait::async_trait]
impl SessionStore for DesktopSessionStore {
    async fn save_session(&self, session: &TransferSession) -> Result<()> {
        self.initialize().await?;
        let path = self.session_path(&session.id);
        let json = serde_json::to_string_pretty(session)
            .map_err(|e| localsend_core::CoreError::Serialization(e.to_string()))?;
        let temp_path = path.with_extension("tmp");
        let mut file = fs::File::create(&temp_path).await?;
        file.write_all(json.as_bytes()).await?;
        file.sync_all().await?;
        drop(file);
        fs::rename(&temp_path, &path).await?;
        debug!("Saved session: {}", session.id);
        Ok(())
    }

    async fn load_session(&self, id: &str) -> Result<Option<TransferSession>> {
        let path = self.session_path(id);
        if !path.exists() { return Ok(None); }
        let json = fs::read_to_string(&path).await?;
        let session: TransferSession = serde_json::from_str(&json)
            .map_err(|e| localsend_core::CoreError::Serialization(e.to_string()))?;
        debug!("Loaded session: {}", id);
        Ok(Some(session))
    }

    async fn list_pending_sessions(&self) -> Result<Vec<TransferSession>> {
        self.initialize().await?;
        let mut sessions = Vec::new();
        let mut entries = fs::read_dir(&self.sessions_dir).await?;
        while let Some(entry) = entries.next_entry().await? {
            let path = entry.path();
            if path.extension().map(|e| e == "json").unwrap_or(false) {
                if let Ok(json) = fs::read_to_string(&path).await {
                    if let Ok(session) = serde_json::from_str::<TransferSession>(&json) {
                        sessions.push(session);
                    }
                }
            }
        }
        debug!("Found {} pending sessions", sessions.len());
        Ok(sessions)
    }

    async fn delete_session(&self, id: &str) -> Result<()> {
        let path = self.session_path(id);
        if path.exists() { fs::remove_file(&path).await?; }
        let checkpoint_path = self.checkpoint_path(id);
        if checkpoint_path.exists() { fs::remove_file(&checkpoint_path).await?; }
        debug!("Deleted session: {}", id);
        Ok(())
    }

    async fn save_checkpoint(&self, checkpoint: &SessionCheckpoint) -> Result<()> {
        self.initialize().await?;
        let path = self.checkpoint_path(&checkpoint.session_id);
        let json = serde_json::to_string_pretty(checkpoint)
            .map_err(|e| localsend_core::CoreError::Serialization(e.to_string()))?;
        let temp_path = path.with_extension("tmp");
        let mut file = fs::File::create(&temp_path).await?;
        file.write_all(json.as_bytes()).await?;
        file.sync_all().await?;
        drop(file);
        fs::rename(&temp_path, &path).await?;
        debug!("Saved checkpoint for session: {}", checkpoint.session_id);
        Ok(())
    }

    async fn load_checkpoint(&self, session_id: &str) -> Result<Option<SessionCheckpoint>> {
        let path = self.checkpoint_path(session_id);
        if !path.exists() { return Ok(None); }
        let json = fs::read_to_string(&path).await?;
        let checkpoint: SessionCheckpoint = serde_json::from_str(&json)
            .map_err(|e| localsend_core::CoreError::Serialization(e.to_string()))?;
        debug!("Loaded checkpoint for session: {}", session_id);
        Ok(Some(checkpoint))
    }
}
