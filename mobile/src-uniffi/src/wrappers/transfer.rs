// TransferCore Object wrapper

use std::sync::Arc;

use ::lscore as core_impl;
use crate::wrappers::errors::{CoreError, HttpServerError};
use crate::wrappers::models::{PeerDeviceInfo, TransferFileInfo, TransferSessionInfo};
use crate::wrappers::runtime::run_on_runtime;

#[derive(uniffi::Object)]
pub struct TransferCore {
    pub inner: Arc<core_impl::LocalSendCore>,
}

#[uniffi::export(async_runtime = "tokio")]
impl TransferCore {
    pub async fn send_files(
        &self,
        peer: &PeerDeviceInfo,
        files: Vec<TransferFileInfo>,
    ) -> Result<String, CoreError> {
        let inner = self.inner.clone();
        let core_peer: core_impl::PeerDevice = peer.clone().into();
        let core_files: Vec<core_impl::TransferFile> = files.into_iter().map(Into::into).collect();
        run_on_runtime(async move {
            inner
                .transfer()
                .send_files(core_peer, core_files)
                .await
                .map_err(Into::into)
        })
        .await
    }

    pub async fn cancel(&self, session_id: String) -> Result<(), CoreError> {
        let inner = self.inner.clone();
        run_on_runtime(async move { inner.transfer().cancel(&session_id).await.map_err(Into::into) })
            .await
    }

    pub async fn accept_request(&self, request_id: String) -> Result<(), HttpServerError> {
        let inner = self.inner.clone();
        run_on_runtime(async move {
            inner
                .accept_http_request(&request_id)
                .await
                .map_err(Into::into)
        })
        .await
    }

    pub async fn reject_request(
        &self,
        request_id: String,
        reason: Option<String>,
    ) -> Result<(), HttpServerError> {
        let inner = self.inner.clone();
        run_on_runtime(async move {
            inner
                .reject_http_request(&request_id, reason.as_deref())
                .await
                .map_err(Into::into)
        })
        .await
    }

    pub async fn get_all_sessions(&self) -> Vec<TransferSessionInfo> {
        let inner = self.inner.clone();
        run_on_runtime(async move {
            inner
                .transfer()
                .get_all_sessions()
                .await
                .into_iter()
                .map(Into::into)
                .collect::<Vec<_>>()
        })
        .await
    }

    pub async fn get_session(&self, id: String) -> Option<TransferSessionInfo> {
        let inner = self.inner.clone();
        run_on_runtime(async move { inner.transfer().get_session(&id).await.map(|s| s.into()) })
            .await
    }

    pub async fn get_active_sessions(&self) -> Vec<TransferSessionInfo> {
        let inner = self.inner.clone();
        run_on_runtime(async move {
            inner
                .transfer()
                .get_active_sessions()
                .await
                .into_iter()
                .map(Into::into)
                .collect::<Vec<_>>()
        })
        .await
    }

    pub async fn pause(&self, session_id: String) -> Result<(), CoreError> {
        let inner = self.inner.clone();
        run_on_runtime(async move { inner.transfer().pause(&session_id).await.map_err(Into::into) })
            .await
    }

    pub async fn resume(&self, session_id: String) -> Result<(), CoreError> {
        let inner = self.inner.clone();
        run_on_runtime(async move { inner.transfer().resume(&session_id).await.map_err(Into::into) })
            .await
    }

    pub async fn delete_session(&self, session_id: String) -> Result<(), CoreError> {
        let inner = self.inner.clone();
        run_on_runtime(async move {
            inner
                .transfer()
                .delete_session(&session_id)
                .await
                .map_err(Into::into)
        })
        .await
    }

    pub async fn restore_sessions(&self) -> Result<Vec<TransferSessionInfo>, CoreError> {
        let inner = self.inner.clone();
        run_on_runtime(async move {
            inner
                .transfer()
                .restore_sessions()
                .await
                .map(|sessions| sessions.into_iter().map(Into::into).collect::<Vec<_>>())
                .map_err(Into::into)
        })
        .await
    }
}
