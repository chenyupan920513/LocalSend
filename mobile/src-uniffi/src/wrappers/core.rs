// LocalSendCore Object wrapper

use std::path::PathBuf;
use std::sync::Arc;

use ::lscore as core_impl;
use crate::rust_runtime;
use crate::wrappers::capabilities::PlatformCapsAdapterImpl as PlatformCapsAdapter;
use crate::wrappers::discovery::DiscoveryCore;
use crate::wrappers::errors::{CoreError, HttpServerError};
use crate::wrappers::events::EventSenderAdapter;
use crate::wrappers::file_picker::FilePickerAdapter;
use crate::wrappers::models::{
    CoreConfigInfo, FilePickerOptionsInfo, SelectedFileInfo, TransferFileInfo,
};
use crate::wrappers::runtime::run_on_runtime;
use crate::wrappers::session_store::SessionStoreAdapter;
use crate::wrappers::transfer::TransferCore;
use crate::{EventCallback, FilePicker, PlatformCapabilities, SessionStore};

#[derive(uniffi::Object)]
pub struct LocalSendCore {
    inner: Arc<core_impl::LocalSendCore>,
    discovery: Arc<DiscoveryCore>,
    transfer: Arc<TransferCore>,
    file_picker_core: Arc<dyn core_impl::FilePicker>,
}

#[uniffi::export(async_runtime = "tokio")]
impl LocalSendCore {
    #[uniffi::constructor]
    pub fn new(
        config: CoreConfigInfo,
        capabilities: Box<dyn PlatformCapabilities>,
        event_callback: Box<dyn EventCallback>,
        file_picker: Box<dyn FilePicker>,
        session_store: Box<dyn SessionStore>,
    ) -> Arc<Self> {
        // Eagerly install the tokio runtime so the first async call doesn't
        // pay initialization latency and the dependency is explicit.
        let _ = rust_runtime();

        // Android only: install a tracing→logcat bridge. Without this the 30+
        // `tracing::info!` calls scattered through `core/` are silent on
        // device. try_init() is required: RN reload re-enters `new`, and a
        // second `.init()` would panic. The `core` string is the logcat TAG.
        #[cfg(target_os = "android")]
        {
            use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};
            let _ = tracing_subscriber::registry()
                .with(
                    EnvFilter::try_from_default_env()
                        .unwrap_or_else(|_| EnvFilter::new("info")),
                )
                .with(tracing_android::layer("core").unwrap())
                .try_init();
        }

        let capabilities: Arc<dyn PlatformCapabilities> = Arc::from(capabilities);
        let event_callback: Arc<dyn EventCallback> = Arc::from(event_callback);
        let file_picker: Arc<dyn FilePicker> = Arc::from(file_picker);
        let session_store: Arc<dyn SessionStore> = Arc::from(session_store);

        let caps: Arc<dyn core_impl::PlatformCapabilities> =
            Arc::new(PlatformCapsAdapter { inner: capabilities });
        let sender: Arc<dyn core_impl::EventSender> =
            Arc::new(EventSenderAdapter { inner: event_callback });
        let picker_core: Arc<dyn core_impl::FilePicker> =
            Arc::new(FilePickerAdapter { inner: file_picker });
        let store_core: Arc<dyn core_impl::SessionStore> =
            Arc::new(SessionStoreAdapter { inner: session_store });

        let core_config: core_impl::CoreConfig = config.into();
        let inner = Arc::new(core_impl::LocalSendCore::with_event_sender(
            caps,
            core_config,
            sender,
            Some(store_core),
            Some(picker_core.clone()),
        ));
        let discovery = Arc::new(DiscoveryCore { inner: inner.clone() });
        let transfer = Arc::new(TransferCore { inner: inner.clone() });
        Arc::new(Self {
            inner,
            discovery,
            transfer,
            file_picker_core: picker_core,
        })
    }

    pub async fn initialize(&self) -> Result<(), CoreError> {
        let inner = self.inner.clone();
        run_on_runtime(async move { inner.initialize().await.map_err(Into::into) }).await
    }

    pub async fn shutdown(&self) -> Result<(), CoreError> {
        let inner = self.inner.clone();
        run_on_runtime(async move { inner.shutdown().await.map_err(Into::into) }).await
    }

    pub fn discovery(&self) -> Arc<DiscoveryCore> {
        self.discovery.clone()
    }

    pub fn transfer(&self) -> Arc<TransferCore> {
        self.transfer.clone()
    }

    pub async fn start_http_server(&self) -> Result<(), HttpServerError> {
        let inner = self.inner.clone();
        let picker = self.file_picker_core.clone();
        run_on_runtime(async move {
            inner
                .start_http_server(Some(picker))
                .await
                .map_err(Into::into)
        })
        .await
    }

    pub async fn stop_http_server(&self) -> Result<(), HttpServerError> {
        let inner = self.inner.clone();
        run_on_runtime(async move { inner.stop_http_server().await.map_err(Into::into) }).await
    }

    pub fn get_config(&self) -> CoreConfigInfo {
        self.inner.config().clone().into()
    }

    pub async fn pick_files(
        &self,
        options: Option<FilePickerOptionsInfo>,
    ) -> Result<Vec<SelectedFileInfo>, CoreError> {
        let inner = self.inner.clone();
        let core_opts = options
            .map(|o| o.into())
            .unwrap_or(core_impl::FilePickerOptions {
                multiple: true,
                filters: vec![],
            });
        run_on_runtime(async move {
            let files = inner.pick_files(core_opts).await?;
            Ok::<_, CoreError>(files.into_iter().map(Into::into).collect())
        })
        .await
    }

    pub async fn save_file(
        &self,
        file: TransferFileInfo,
        dest: String,
    ) -> Result<String, CoreError> {
        let inner = self.inner.clone();
        let core_file: core_impl::TransferFile = file.into();
        let dest_path = PathBuf::from(dest);
        run_on_runtime(async move {
            let saved = inner.save_file(&core_file, &dest_path).await?;
            Ok::<_, CoreError>(saved.to_string_lossy().to_string())
        })
        .await
    }
}
