//! LocalSend Desktop Library
//!
//! This library provides the Tauri desktop platform adapter for LocalSend.
//! It implements the core capability traits and provides IPC commands.

pub mod commands;
pub mod models;
pub mod platform;
pub mod services;

// Re-export platform implementations for external use
pub use platform::{DesktopCapabilities, DesktopFilePicker, DesktopSessionStore, TauriEventSender};

// Re-export models for IPC type conversions
pub use localsend_core::PlatformCapabilities;

use commands::{discovery, network, server, storage, transfer};
use std::sync::Arc;
use tauri::Manager;
use tokio::sync::RwLock;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use localsend_core::{LocalSendCore, CoreConfig};

/// Run the LocalSend desktop application.
pub fn run() {
    // Initialize logging
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new(
            std::env::var("RUST_LOG").unwrap_or_else(|_| "info".into()),
        ))
        .with(tracing_subscriber::fmt::layer())
        .init();

    tracing::info!("Starting LocalSend Desktop...");

    // Build Tauri application
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            // Discovery commands
            discovery::start_discovery,
            discovery::stop_discovery,
            discovery::get_peers,
            discovery::is_discovery_running,
            discovery::add_mock_peer,
            discovery::remove_mock_peer,
            // Transfer commands
            transfer::send_files,
            transfer::cancel_transfer,
            transfer::get_sessions,
            transfer::get_session,
            transfer::accept_request,
            transfer::reject_request,
            transfer::simulate_incoming_request,
            // Server commands
            server::start_server,
            server::stop_server,
            server::is_server_running,
            // Storage commands
            storage::get_received_files,
            storage::clear_received_files,
            storage::pick_files,
            storage::save_file,
            // Network commands
            network::get_device_info,
            network::get_local_ip,
            network::get_device_name,
            network::get_platform,
        ])
        .setup(|app| {
            let app_handle = app.handle().clone();

            // Create platform capabilities
            let capabilities = Arc::new(DesktopCapabilities::new(app_handle.clone()));

            // Get app data directory for session store
            let app_data_dir = capabilities.get_app_data_dir();

            // Create event sender. The core's `with_event_sender` builds its
            // own `EventDispatcher` internally — we just need to hand it the
            // `Arc<dyn EventSender>`.
            let event_sender = Arc::new(TauriEventSender::new(app_handle.clone()));

            // Create file picker
            let file_picker: Option<Arc<dyn localsend_core::FilePicker>> =
                Some(Arc::new(DesktopFilePicker::<tauri::Wry>::new(app_handle.clone(), capabilities.clone())));

            // Create session store
            let session_store: Option<Arc<dyn localsend_core::SessionStore>> =
                Some(Arc::new(DesktopSessionStore::new(app_data_dir)));

            // Create core configuration
            let config = CoreConfig::default();

            // CRITICAL: must use `with_event_sender` (5-arg) not `with_services`
            // (4-arg). The latter injects a `NopEventSender` internally
            // (`core/src/lib.rs:144`), so every `IncomingRequest` event the
            // HTTP server emits is silently dropped and the UI never sees it
            // — `/api/send` would block forever on `response_rx`. The mobile
            // adapter does the same wiring at
            // `mobile/src-uniffi/src/wrappers/core.rs:74`.
            let core = LocalSendCore::with_event_sender(
                capabilities,
                config,
                event_sender,
                session_store,
                file_picker,
            );

            // Store core in app state
            app.manage(Arc::new(RwLock::new(core)));

            // Initialize the core and start HTTP server
            let core_arc: Arc<RwLock<LocalSendCore>> = app.state::<Arc<RwLock<LocalSendCore>>>().inner().clone();
            tauri::async_runtime::spawn(async move {
                // Initialize core
                {
                    let core = core_arc.write().await;
                    if let Err(e) = core.initialize().await {
                        tracing::error!("Failed to initialize core: {}", e);
                        return;
                    }
                    tracing::info!("LocalSend Core initialized successfully");

                    // Start discovery
                    if let Err(e) = core.discovery().start().await {
                        tracing::error!("Failed to start discovery: {}", e);
                    } else {
                        tracing::info!("Discovery started successfully");
                    }
                }

                // Start HTTP server using core
                if let Err(e) = core_arc.read().await.start_http_server(None).await {
                    tracing::error!("Failed to start HTTP server: {}", e);
                } else {
                    tracing::info!("HTTP server started on port 53317");
                }
            });

            tracing::info!("LocalSend Desktop initialized successfully");

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                tracing::info!("Window close requested, shutting down services...");
                let app = window.app_handle();

                // Clone handles for async block
                let core_state = app.state::<Arc<RwLock<LocalSendCore>>>().inner().clone();

                tauri::async_runtime::spawn(async move {
                    // Stop discovery
                    if let Err(e) = core_state.read().await.discovery().stop().await {
                        tracing::error!("Failed to stop discovery: {}", e);
                    } else {
                        tracing::info!("Discovery stopped");
                    }

                    // Stop HTTP server via core
                    if let Err(e) = core_state.read().await.stop_http_server().await {
                        tracing::error!("Failed to stop HTTP server: {}", e);
                    } else {
                        tracing::info!("HTTP server stopped");
                    }
                });
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
