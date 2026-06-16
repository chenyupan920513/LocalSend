// SessionStore adapter
// Trait definition is in lib.rs

use std::sync::Arc;

use ::lscore as core_impl;
use crate::SessionStore;

pub struct SessionStoreAdapter {
    pub inner: Arc<dyn SessionStore>,
}

#[async_trait::async_trait]
impl core_impl::SessionStore for SessionStoreAdapter {
    async fn save_session(&self, session: &core_impl::TransferSession) -> core_impl::Result<()> {
        let json = serde_json::to_string(session).unwrap_or_default();
        self.inner.save_session(session.id.clone(), json);
        Ok(())
    }

    async fn load_session(
        &self,
        id: &str,
    ) -> core_impl::Result<Option<core_impl::TransferSession>> {
        let json = self
            .inner
            .load_session(id.to_string())
            .map_err(|e| core_impl::CoreError::Platform(format!("{:?}", e)))?;
        match json {
            Some(s) => {
                let session: core_impl::TransferSession = serde_json::from_str(&s)
                    .map_err(|e| core_impl::CoreError::Serialization(e.to_string()))?;
                Ok(Some(session))
            }
            None => Ok(None),
        }
    }

    async fn list_pending_sessions(&self) -> core_impl::Result<Vec<core_impl::TransferSession>> {
        let ids = self
            .inner
            .list_sessions()
            .map_err(|e| core_impl::CoreError::Platform(format!("{:?}", e)))?;
        let mut sessions = Vec::new();
        for id in ids {
            if let Some(s) = SessionStoreAdapter::load_session(self, &id).await? {
                sessions.push(s);
            }
        }
        Ok(sessions)
    }

    async fn delete_session(&self, id: &str) -> core_impl::Result<()> {
        self.inner.delete_session(id.to_string());
        Ok(())
    }

    async fn save_checkpoint(
        &self,
        checkpoint: &core_impl::SessionCheckpoint,
    ) -> core_impl::Result<()> {
        let json = serde_json::to_string(checkpoint)
            .map_err(|e| core_impl::CoreError::Serialization(e.to_string()))?;
        self.inner.save_checkpoint(checkpoint.session_id.clone(), json);
        Ok(())
    }

    async fn load_checkpoint(
        &self,
        session_id: &str,
    ) -> core_impl::Result<Option<core_impl::SessionCheckpoint>> {
        let json = self
            .inner
            .load_checkpoint(session_id.to_string())
            .map_err(|e| core_impl::CoreError::Platform(format!("{:?}", e)))?;
        match json {
            Some(s) => {
                let cp: core_impl::SessionCheckpoint = serde_json::from_str(&s)
                    .map_err(|e| core_impl::CoreError::Serialization(e.to_string()))?;
                Ok(Some(cp))
            }
            None => Ok(None),
        }
    }
}
