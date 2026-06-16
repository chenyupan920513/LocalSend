// DiscoveryCore Object wrapper

use std::sync::Arc;

use ::lscore as core_impl;
use crate::wrappers::errors::CoreError;
use crate::wrappers::models::{LocalDeviceInfo, PeerDeviceInfo};
use crate::wrappers::runtime::run_on_runtime;

#[derive(uniffi::Object)]
pub struct DiscoveryCore {
    pub inner: Arc<core_impl::LocalSendCore>,
}

#[uniffi::export(async_runtime = "tokio")]
impl DiscoveryCore {
    pub async fn start(&self) -> Result<(), CoreError> {
        let inner = self.inner.clone();
        run_on_runtime(async move { inner.discovery().start().await.map_err(Into::into) }).await
    }

    pub async fn stop(&self) -> Result<(), CoreError> {
        let inner = self.inner.clone();
        run_on_runtime(async move { inner.discovery().stop().await.map_err(Into::into) }).await
    }

    pub async fn get_peers(&self) -> Vec<PeerDeviceInfo> {
        let inner = self.inner.clone();
        run_on_runtime(async move {
            inner
                .discovery()
                .get_peers()
                .await
                .into_iter()
                .map(Into::into)
                .collect::<Vec<_>>()
        })
        .await
    }

    pub async fn get_local_device(&self) -> Result<LocalDeviceInfo, CoreError> {
        let inner = self.inner.clone();
        run_on_runtime(async move {
            let d = inner.discovery().get_local_device().await?;
            Ok::<_, CoreError>(d.into())
        })
        .await
    }

    pub fn is_running(&self) -> bool {
        self.inner.discovery().is_running()
    }

    pub async fn ping_peer(&self, peer: &PeerDeviceInfo) -> Result<bool, CoreError> {
        let inner = self.inner.clone();
        let core_peer: core_impl::PeerDevice = peer.clone().into();
        run_on_runtime(async move {
            inner.discovery().ping_peer(&core_peer).await.map_err(Into::into)
        })
        .await
    }

    pub async fn clear_peers(&self) {
        let inner = self.inner.clone();
        run_on_runtime(async move { inner.discovery().clear_peers().await }).await
    }

    pub async fn announce_now(&self) -> Result<(), CoreError> {
        let inner = self.inner.clone();
        run_on_runtime(async move { inner.discovery().announce_now().await.map_err(Into::into) })
            .await
    }

    pub async fn peer_count(&self) -> u64 {
        let inner = self.inner.clone();
        run_on_runtime(async move { inner.discovery().peer_count().await as u64 }).await
    }

    pub async fn get_peer(&self, id: String) -> Option<PeerDeviceInfo> {
        let inner = self.inner.clone();
        run_on_runtime(async move { inner.discovery().get_peer(&id).await.map(|p| p.into()) })
            .await
    }
}
